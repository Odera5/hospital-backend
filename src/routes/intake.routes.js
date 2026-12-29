import express from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { logAuditEvent } from "../services/auditLog.js";
import { toEncryptedPatientData } from "../utils/patientCrypto.js";
import {
  SLOT_MINUTES,
  getAppointmentDateRange,
  listAvailableSlots,
} from "../utils/appointmentScheduling.js";
import { publicIntakeLimiter } from "../middleware/rateLimit.js";
import {
  hasActiveProAccess,
  getUpgradeRequiredMessage,
} from "../utils/subscriptionAccess.js";
import { validatePublicIntake } from "../middleware/validators.js";

const router = express.Router();

const normalizeText = (value) => (typeof value === "string" ? value.trim() : "");
const formatCardNumber = (sequence) => `P-${String(sequence).padStart(6, "0")}`;
const isSubmissionKeyConflict = (error) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === "P2002" &&
  (Array.isArray(error.meta?.target)
    ? error.meta.target.includes("submissionKey")
    : String(error.meta?.target || "").includes("submissionKey"));

const isPatientCardSequenceConflict = (error) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === "P2002" &&
  Array.isArray(error.meta?.target) &&
  error.meta.target.includes("clinicId") &&
  error.meta.target.includes("cardNumberSequence");

const intakeAccessClinicSelect = {
  id: true,
  name: true,
  country: true,
  logoUrl: true,
  brandColor: true,
  plan: true,
  address: true,
  phone: true,
  intakeEnabled: true,
  intakePublicToken: true,
  subscriptionEnds: true,
  paystackSubscriptionStatus: true,
  paystackNextPaymentDate: true,
  appointmentOpeningTime: true,
  appointmentClosingTime: true,
};

const getActiveBranchForIntake = async ({ clinicId, branchId = "", accessToken = "" }) =>
  prisma.branch.findFirst({
    where: {
      clinicId,
      ...(branchId
        ? { id: branchId }
        : accessToken
          ? { intakePublicToken: accessToken }
          : {}),
      isActive: true,
    },
    select: {
      id: true,
      name: true,
      city: true,
      area: true,
      intakeEnabled: true,
      intakePublicToken: true,
    },
  });

const validateIntakeAccess = (clinic, branch, accessToken) => {
  if (!clinic) {
    return "Clinic not found";
  }

  if (!hasActiveProAccess(clinic)) {
    return getUpgradeRequiredMessage();
  }

  const isEnterprise = clinic.plan === "ENTERPRISE";

  if (isEnterprise) {
    if (!branch) {
      return "This patient intake link is invalid or has been revoked.";
    }

    if (!branch.intakeEnabled) {
      return "This branch has not enabled patient intake access right now.";
    }

    if (!branch.intakePublicToken || !accessToken || accessToken !== branch.intakePublicToken) {
      return "This patient intake link is invalid or has been revoked.";
    }
  } else {
    // Clinic-level for PRO plan
    if (!clinic.intakeEnabled) {
      return "This clinic has not enabled patient intake access right now.";
    }

    if (!clinic.intakePublicToken || !accessToken || accessToken !== clinic.intakePublicToken) {
      return "This patient intake link is invalid or has been revoked.";
    }
  }

  return null;
};

// GET /api/intake/:clinicId - Fetch public details of a clinic for the Intake Form UI
router.get("/:clinicId", async (req, res) => {
  try {
    const { clinicId } = req.params;
    const accessToken = String(req.query?.access || "").trim();
    const requestedBranchId = String(req.query?.branchId || "").trim();
    
    const clinic = await prisma.clinic.findUnique({
      where: { id: clinicId },
      select: intakeAccessClinicSelect,
    });

    const isEnterprise = clinic?.plan === "ENTERPRISE";

    const branch = isEnterprise
      ? await getActiveBranchForIntake({
          clinicId,
          branchId: requestedBranchId,
          accessToken,
        })
      : null;

    const accessError = validateIntakeAccess(clinic, branch, accessToken);
    if (accessError) {
      return res.status(clinic ? 403 : 404).json({ message: accessError });
    }

    const { intakePublicToken, ...publicClinic } = clinic;
    res.json({
      ...publicClinic,
      ...(isEnterprise && branch
        ? {
            branch: {
              id: branch.id,
              name: branch.name,
              city: branch.city,
              area: branch.area,
            },
          }
        : {}),
    });
  } catch (error) {
    console.error("Intake Fetch Error:", error);
    res.status(500).json({ message: "Failed to fetch clinic details" });
  }
});

// GET /api/intake/:clinicId/submission-status - Check whether this form session was submitted
router.get("/:clinicId/submission-status", async (req, res) => {
  try {
    const { clinicId } = req.params;
    const accessToken = String(req.query?.access || "").trim();
    const requestedBranchId = String(req.query?.branchId || "").trim();
    const submissionKey = String(req.query?.submissionId || "").trim();

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(submissionKey)) {
      return res.status(400).json({ message: "A valid submission ID is required" });
    }

    const clinic = await prisma.clinic.findUnique({
      where: { id: clinicId },
      select: intakeAccessClinicSelect,
    });

    const isEnterprise = clinic?.plan === "ENTERPRISE";
    const branch = isEnterprise
      ? await getActiveBranchForIntake({
          clinicId,
          branchId: requestedBranchId,
          accessToken,
        })
      : null;

    const accessError = validateIntakeAccess(clinic, branch, accessToken);
    if (accessError) {
      return res.status(clinic ? 403 : 404).json({ message: accessError });
    }

    const submission = await prisma.pendingIntake.findFirst({
      where: {
        clinicId,
        submissionKey,
        ...(isEnterprise ? { branchId: branch.id } : {}),
      },
      select: { id: true },
    });

    res.json({ submitted: Boolean(submission) });
  } catch (error) {
    console.error("Intake submission status error:", error);
    res.status(500).json({ message: "Failed to verify intake submission status" });
  }
});

// GET /api/intake/:clinicId/available-slots - Fetch public available slots for a clinic
router.get("/:clinicId/available-slots", async (req, res) => {
  try {
    const { clinicId } = req.params;
    const { date, duration } = req.query;
    const accessToken = String(req.query?.access || "").trim();
    const requestedBranchId = String(req.query?.branchId || "").trim();

    if (!date) {
      return res.status(400).json({ message: "Date required" });
    }

    const clinic = await prisma.clinic.findUnique({
      where: { id: clinicId },
      select: intakeAccessClinicSelect,
    });

    const isEnterprise = clinic?.plan === "ENTERPRISE";

    const branch = isEnterprise
      ? await getActiveBranchForIntake({
          clinicId,
          branchId: requestedBranchId,
          accessToken,
        })
      : null;

    const accessError = validateIntakeAccess(clinic, branch, accessToken);
    if (accessError) {
      return res.status(clinic ? 403 : 404).json({ message: accessError });
    }

    const appointmentDateRange = getAppointmentDateRange(date);
    if (!appointmentDateRange) {
      return res.status(400).json({ message: "Invalid date" });
    }

    const booked = await prisma.appointment.findMany({
      where: {
        patient: {
          clinicId,
          isDeleted: false,
          ...(isEnterprise ? { branchId: branch.id } : {}),
        },
        appointmentDate: {
          gte: appointmentDateRange.start,
          lte: appointmentDateRange.end,
        },
        status: { not: "cancelled" },
      },
      select: {
        id: true,
        timeSlot: true,
        duration: true,
        status: true,
      },
    });

    const availableSlots = listAvailableSlots(
      booked,
      Number(duration) || SLOT_MINUTES,
      null,
      {
        openingTime: clinic.appointmentOpeningTime,
        closingTime: clinic.appointmentClosingTime,
      },
    );

    res.json({ availableSlots, date });
  } catch (error) {
    console.error("Intake available slots error:", error);
    res.status(500).json({ message: "Failed to fetch available appointment slots" });
  }
});

// POST /api/intake/:clinicId - Submit a new patient
router.post("/:clinicId", publicIntakeLimiter, validatePublicIntake, async (req, res) => {
  try {
    const { clinicId } = req.params;

    const clinic = await prisma.clinic.findUnique({
      where: { id: clinicId },
      select: intakeAccessClinicSelect,
    });

    const isEnterprise = clinic?.plan === "ENTERPRISE";

    const accessToken = String(req.query?.access || req.body?.access || "").trim();
    const requestedBranchId = String(req.query?.branchId || req.body?.branchId || "").trim();
    const branch = isEnterprise
      ? await getActiveBranchForIntake({
          clinicId,
          branchId: requestedBranchId,
          accessToken,
        })
      : null;

    const accessError = validateIntakeAccess(clinic, branch, accessToken);
    if (accessError) {
      return res.status(clinic ? 403 : 404).json({ message: accessError });
    }

    const submissionKey = normalizeText(req.body?.submissionKey);
    const existingSubmission = await prisma.pendingIntake.findUnique({
      where: { submissionKey },
      select: { clinicId: true, branchId: true },
    });
    if (existingSubmission) {
      if (
        existingSubmission.clinicId === clinicId &&
        (!isEnterprise || existingSubmission.branchId === branch.id)
      ) {
        return res.json({
          message: "This intake form has already been submitted.",
          alreadySubmitted: true,
        });
      }
      return res.status(409).json({ message: "This intake form session is invalid." });
    }

    const name = normalizeText(req.body?.name);
    const age = normalizeText(req.body?.age);
    const gender = normalizeText(req.body?.gender) || "other";
    const phone = normalizeText(req.body?.phone);
    const address = normalizeText(req.body?.address);
    const email = normalizeText(req.body?.email);
    const nextOfKinName = normalizeText(req.body?.nextOfKinName);
    const nextOfKinPhone = normalizeText(req.body?.nextOfKinPhone);
    const nextOfKinRelationship = normalizeText(req.body?.nextOfKinRelationship);
    const nextOfKinAddress = normalizeText(req.body?.nextOfKinAddress);
    const preferredDate = req.body?.preferredDate ? new Date(req.body.preferredDate) : null;
    const dateOfBirth = normalizeText(req.body?.dateOfBirth);
    const occupation = normalizeText(req.body?.occupation);
    const preferredTime = normalizeText(req.body?.preferredTime);

    if (!name || !age) {
      return res.status(400).json({ message: "Name and age are required" });
    }

    let targetBranchId = null;
    if (isEnterprise) {
      targetBranchId = branch.id;
    } else {
      const primaryBranch = await prisma.branch.findFirst({
        where: { clinicId, isPrimary: true },
        select: { id: true },
      });
      if (primaryBranch) {
        targetBranchId = primaryBranch.id;
      } else {
        const anyBranch = await prisma.branch.findFirst({
          where: { clinicId },
          select: { id: true },
        });
        targetBranchId = anyBranch?.id;
      }
    }

    if (!targetBranchId) {
      return res.status(400).json({ message: "No active branch is available for intake." });
    }

    let pendingIntake;
    try {
      pendingIntake = await prisma.pendingIntake.create({
        data: {
          clinicId,
          branchId: targetBranchId,
          name,
          age,
          dateOfBirth,
          gender,
          occupation,
          phone,
          email,
          address,
          nextOfKinName,
          nextOfKinPhone,
          nextOfKinRelationship,
          nextOfKinAddress,
          preferredDate,
          preferredTime,
          submissionKey,
          status: "pending"
        }
      });
    } catch (error) {
      if (!isSubmissionKeyConflict(error)) {
        throw error;
      }

      const submittedIntake = await prisma.pendingIntake.findUnique({
        where: { submissionKey },
        select: { clinicId: true, branchId: true },
      });
      if (
        submittedIntake?.clinicId === clinicId &&
        (!isEnterprise || submittedIntake.branchId === branch.id)
      ) {
        return res.json({
          message: "This intake form has already been submitted.",
          alreadySubmitted: true,
        });
      }
      return res.status(409).json({ message: "This intake form session is invalid." });
    }

    await logAuditEvent(req, {
      action: "pending_intake.create",
      resourceType: "pending_intake",
      resourceId: pendingIntake.id,
      metadata: {
        preferredDate,
        preferredTime,
      },
    });

    res.status(201).json({
      message: "Intake form submitted successfully. Your request is pending approval.",
      alreadySubmitted: false,
    });
  } catch (error) {
    console.error("Intake submission error:", error);
    res.status(500).json({ message: "Failed to submit intake form. Please try again." });
  }
});

export default router;
