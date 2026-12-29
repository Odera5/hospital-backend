import express from "express";
import { Prisma } from "@prisma/client";
import crypto from "crypto";
import { prisma } from "../lib/prisma.js";
import { logAuditEvent } from "../services/auditLog.js";
import { sendBookingConfirmationEmail } from "../services/appointmentReminderService.js";
import { protect, authorizeRoles } from "../middleware/authorize.js";
import { enforceSubscriptionState } from "../middleware/subscriptionStateGuard.js";
import {
  toDecryptedPatient,
  toEncryptedPatientData,
} from "../utils/patientCrypto.js";
import {
  SLOT_MINUTES,
  getAppointmentDateRange,
  getAppointmentStartDateTime,
  isAppointmentDateTimeInFuture,
  isSlotAvailableForDuration,
  parseAppointmentDateTime,
} from "../utils/appointmentScheduling.js";
import {
  hasReminderAccess,
  getReminderAccessRequiredMessage,
} from "../utils/subscriptionAccess.js";

const router = express.Router();
router.use(protect);
router.use(enforceSubscriptionState({ allowAdminReadOnly: true }));

const formatCardNumber = (sequence) => `P-${String(sequence).padStart(6, "0")}`;

const isPatientCardSequenceConflict = (error) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === "P2002" &&
  Array.isArray(error.meta?.target) &&
  error.meta.target.includes("clinicId") &&
  error.meta.target.includes("cardNumberSequence");

const createAppointmentResponseToken = () =>
  crypto.randomBytes(24).toString("hex");

const isResendConfigured = () =>
  Boolean(process.env.RESEND_API_KEY?.trim() && process.env.EMAIL_FROM?.trim());

const isMailConfigured = () =>
  Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_PORT?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim() &&
      process.env.SMTP_FROM_EMAIL?.trim(),
  );

const isEmailConfigured = () => isResendConfigured() || isMailConfigured();

const isSmsConfigured = () =>
  Boolean(
    process.env.TWILIO_ACCOUNT_SID?.trim() &&
      process.env.TWILIO_AUTH_TOKEN?.trim() &&
      (process.env.TWILIO_MESSAGING_SERVICE_SID?.trim() ||
        process.env.TWILIO_PHONE_NUMBER?.trim()),
  );

const isLikelyE164PhoneNumber = (value) =>
  /^\+[1-9]\d{7,14}$/.test(String(value || "").trim());

const buildReminderUpdate = ({
  clinic,
  patientEmail,
  patientPhone,
  appointmentDate,
  timeSlot,
}) => {
  const hasClinicReminderAccess = hasReminderAccess(clinic);
  const appointmentStart = getAppointmentStartDateTime(
    appointmentDate,
    timeSlot,
    clinic?.timeZone,
  );
  const normalizedPatientEmail = String(patientEmail || "").trim();
  const normalizedPatientPhone = String(patientPhone || "").trim();
  const hasPatientEmail = Boolean(normalizedPatientEmail);
  const hasValidPatientPhone = isLikelyE164PhoneNumber(normalizedPatientPhone);
  const hasReachableContact =
    (isEmailConfigured() && hasPatientEmail) ||
    (isSmsConfigured() && hasValidPatientPhone);
  const canScheduleReminder =
    hasClinicReminderAccess &&
    hasReachableContact &&
    appointmentStart &&
    appointmentStart > new Date();

  return {
    reminderEnabled: canScheduleReminder,
    reminderStatus: canScheduleReminder
      ? "scheduled"
      : !hasClinicReminderAccess
        ? "plan_locked"
        : !hasReachableContact && hasPatientEmail
          ? "no_phone"
          : !hasReachableContact
            ? "no_contact"
            : "disabled",
    reminderLastError: canScheduleReminder
      ? ""
      : !hasClinicReminderAccess
        ? getReminderAccessRequiredMessage()
        : !hasReachableContact
          ? "Patient phone number or email is required for automated reminders."
          : "",
  };
};

// GET /api/pending-intakes - Fetch pending intakes for the clinic
router.get("/", protect, authorizeRoles("admin", "branch_manager", "doctor", "nurse"), async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const skip = (page - 1) * limit;
    const search = req.query.search ? String(req.query.search).trim() : "";

    const whereClause = {
      clinicId: req.user.clinicId,
      branchId: req.user.branchId,
      status: "pending",
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { phone: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const totalCount = await prisma.pendingIntake.count({
      where: whereClause,
    });

    const intakes = await prisma.pendingIntake.findMany({
      where: whereClause,
      skip,
      take: limit,
      orderBy: {
        createdAt: "desc"
      }
    });

    res.json({
      intakes,
      totalCount,
      totalPages: Math.ceil(totalCount / limit),
      currentPage: page,
    });
  } catch (error) {
    console.error("Fetch pending intakes error:", error);
    res.status(500).json({ message: "Failed to fetch pending intakes" });
  }
});

// POST /api/pending-intakes/:id/approve - Approve a pending intake
router.post("/:id/approve", protect, authorizeRoles("admin", "branch_manager", "doctor", "nurse"), async (req, res) => {
  try {
    const { id } = req.params;
    const clinicId = req.user.clinicId;
    const branchId = req.user.branchId;
    const assignedDate = String(req.body?.assignedDate || "").trim();
    const assignedTime = String(req.body?.assignedTime || "").trim();

    if ((assignedDate && !assignedTime) || (!assignedDate && assignedTime)) {
      return res.status(400).json({
        message: "Assigned appointment date and time must be provided together.",
      });
    }

    let assignedSlot = null;
    if (assignedDate && assignedTime) {
      const clinic = await prisma.clinic.findUnique({
        where: { id: clinicId },
        select: { timeZone: true },
      });
      if (!clinic) {
        return res.status(404).json({ message: "Clinic not found." });
      }

      assignedSlot = parseAppointmentDateTime(
        assignedDate,
        assignedTime,
        clinic.timeZone,
      );
      if (!assignedSlot) {
        return res.status(400).json({
          message: "Assigned appointment date or time is invalid.",
        });
      }
      if (!isAppointmentDateTimeInFuture(assignedSlot.start)) {
        return res.status(400).json({
          message: "Assigned appointment date and time must be in the future.",
        });
      }
    }

    let result = null;

    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        result = await prisma.$transaction(async (tx) => {
          const pendingIntake = await tx.pendingIntake.findUnique({
            where: { id },
            include: {
              clinic: {
                select: {
                  id: true,
                  name: true,
                  plan: true,
                  subscriptionEnds: true,
                  paystackSubscriptionStatus: true,
                  paystackNextPaymentDate: true,
                  appointmentOpeningTime: true,
                  appointmentClosingTime: true,
                  timeZone: true,
                },
              },
            },
          });

          if (
            !pendingIntake ||
            pendingIntake.clinicId !== clinicId ||
            pendingIntake.branchId !== branchId ||
            pendingIntake.status !== "pending"
          ) {
            const error = new Error("Pending intake not found or already processed.");
            error.statusCode = 404;
            throw error;
          }

          if (
            assignedSlot &&
            !isAppointmentDateTimeInFuture(assignedSlot.start)
          ) {
            const error = new Error(
              "Assigned appointment date and time must be in the future.",
            );
            error.statusCode = 400;
            throw error;
          }

          const aggregate = await tx.patient.aggregate({
            where: { clinicId },
            _max: { cardNumberSequence: true },
          });

          const nextSequence = (aggregate._max.cardNumberSequence || 0) + 1;

          const createdPatient = await tx.patient.create({
            data: {
              clinicId,
              branchId,
              cardNumberSequence: nextSequence,
              ...toEncryptedPatientData({
                name: pendingIntake.name,
                age: pendingIntake.age,
                dateOfBirth: pendingIntake.dateOfBirth,
                gender: pendingIntake.gender,
                occupation: pendingIntake.occupation,
                phone: pendingIntake.phone,
                address: pendingIntake.address,
                email: pendingIntake.email,
                nextOfKinName: pendingIntake.nextOfKinName,
                nextOfKinPhone: pendingIntake.nextOfKinPhone,
                nextOfKinRelationship: pendingIntake.nextOfKinRelationship,
                nextOfKinAddress: pendingIntake.nextOfKinAddress,
                cardNumber: formatCardNumber(nextSequence),
              }),
            },
          });

          let createdAppointment = null;

          if (assignedDate && assignedTime) {
            const appointmentDateRange = getAppointmentDateRange(assignedDate);
            if (!appointmentDateRange) {
              const error = new Error("Assigned appointment date is invalid.");
              error.statusCode = 400;
              throw error;
            }

            const dayAppointments = await tx.appointment.findMany({
              where: {
                patient: { clinicId, branchId, isDeleted: false },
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

            if (
              !isSlotAvailableForDuration(
                assignedTime,
                SLOT_MINUTES,
                dayAppointments,
                null,
                {
                  openingTime: pendingIntake.clinic.appointmentOpeningTime,
                  closingTime: pendingIntake.clinic.appointmentClosingTime,
                },
              )
            ) {
              const error = new Error(
                "That appointment time is no longer available. Please choose another slot.",
              );
              error.statusCode = 400;
              throw error;
            }

            if (!isAppointmentDateTimeInFuture(assignedSlot?.start)) {
              const error = new Error(
                "Assigned appointment date and time must be in the future.",
              );
              error.statusCode = 400;
              throw error;
            }

            const reminderUpdate = buildReminderUpdate({
              clinic: pendingIntake.clinic,
              patientEmail: pendingIntake.email,
              patientPhone: pendingIntake.phone,
              appointmentDate: assignedDate,
              timeSlot: assignedTime,
            });

            createdAppointment = await tx.appointment.create({
              data: {
                patientId: createdPatient.id,
                appointmentDate: new Date(assignedDate),
                timeSlot: assignedTime,
                appointmentType: "checkup",
                status: "scheduled",
                notes: "Booked via online intake form.",
                patientResponseToken: createAppointmentResponseToken(),
                ...reminderUpdate,
              },
            });
          }

          await tx.pendingIntake.update({
            where: { id },
            data: { status: "approved" },
          });

          return {
            patient: createdPatient,
            appointment: createdAppointment,
            clinicName: pendingIntake.clinic?.name,
          };
        });
        break;
      } catch (error) {
        if (isPatientCardSequenceConflict(error) && attempt < 4) {
          continue;
        }
        throw error;
      }
    }

    if (!result?.patient) {
      throw new Error("Failed to approve intake request.");
    }

    if (result.appointment && isEmailConfigured()) {
      const patient = toDecryptedPatient(result.patient);
      if (patient?.email) {
        sendBookingConfirmationEmail({
          email: patient.email,
          patientName: patient.name,
          clinicName: result.clinicName,
          appointmentDate: result.appointment.appointmentDate,
          timeSlot: result.appointment.timeSlot,
          responseToken: result.appointment.patientResponseToken,
        }).catch((error) => {
          console.error(
            "Failed to send booking confirmation email for approved intake:",
            error,
          );
        });
      }
    }

    await logAuditEvent(req, {
      action: "pending_intake.approve",
      resourceType: "pending_intake",
      resourceId: id,
      metadata: {
        patientId: result.patient.id,
        appointmentCreated: !!result.appointment,
      },
    });

    res.status(200).json({
      message: "Patient registered successfully",
      patient: result.patient,
      appointment: result.appointment,
    });
  } catch (error) {
    console.error("Approve pending intake error:", error);
    res.status(error.statusCode || 500).json({
      message: error.message || "Failed to approve intake request. Please try again.",
    });
  }
});

// DELETE /api/pending-intakes/:id - Reject a pending intake
router.delete("/:id", protect, authorizeRoles("admin", "branch_manager", "doctor", "nurse"), async (req, res) => {
  try {
    const { id } = req.params;
    const clinicId = req.user.clinicId;
    const branchId = req.user.branchId;

    const pendingIntake = await prisma.pendingIntake.findUnique({
      where: { id }
    });

    if (!pendingIntake || pendingIntake.clinicId !== clinicId || pendingIntake.branchId !== branchId || pendingIntake.status !== "pending") {
      return res.status(404).json({ message: "Pending intake not found or already processed." });
    }

    await prisma.pendingIntake.update({
      where: { id },
      data: { status: "rejected" }
    });

    await logAuditEvent(req, {
      action: "pending_intake.reject",
      resourceType: "pending_intake",
      resourceId: id,
      metadata: {
        status: "rejected",
      },
    });

    res.status(200).json({ message: "Intake request rejected successfully" });
  } catch (error) {
    console.error("Reject pending intake error:", error);
    res.status(500).json({ message: "Failed to reject intake request." });
  }
});

export default router;
