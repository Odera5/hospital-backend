import { prisma } from "../lib/prisma.js";
import { notifyAdminOperationalIssue } from "./platformAlertService.js";
import { sendUnverifiedClinicDeletionReminderEmail } from "./emailVerification.js";
import {
  getUnverifiedClinicDeletionEligibleAt,
  getUnverifiedClinicReminderMilestone,
  isEligibleUnverifiedClinic,
  UNVERIFIED_CLINIC_RETENTION_DAYS,
} from "../utils/unverifiedClinicCleanupPolicy.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000;
const CLEANUP_BATCH_SIZE = 500;

let cleanupIntervalId = null;
let cleanupRunPromise = null;

const getEligibilityWhere = () => ({
  isActive: true,
  users: {
    some: { role: "admin" },
    every: { emailVerified: false },
  },
  patients: { none: {} },
  pendingIntakes: { none: {} },
  subscriptionHistory: { none: {} },
  paystackCustomerCode: null,
  paystackPlanCode: null,
  paystackSubscriptionCode: null,
  paystackSubscriptionStatus: null,
  paystackSubscriptionEmailToken: null,
  paystackAuthorizationCode: null,
  paystackLastReference: null,
  paystackNextPaymentDate: null,
});

const clinicSelect = {
  id: true,
  name: true,
  isActive: true,
  createdAt: true,
  timeZone: true,
  unverifiedDeletion7DayReminderSentAt: true,
  unverifiedDeletion1DayReminderSentAt: true,
  paystackCustomerCode: true,
  paystackPlanCode: true,
  paystackSubscriptionCode: true,
  paystackSubscriptionStatus: true,
  paystackSubscriptionEmailToken: true,
  paystackAuthorizationCode: true,
  paystackLastReference: true,
  paystackNextPaymentDate: true,
  users: {
    select: {
      name: true,
      email: true,
      role: true,
      emailVerified: true,
    },
  },
  patients: { select: { id: true } },
  pendingIntakes: { select: { id: true } },
  subscriptionHistory: { select: { id: true } },
};

const getAdminRecipients = (clinic) =>
  [
    ...new Set(
      clinic.users
        .filter((user) => user.role === "admin" && !user.emailVerified)
        .map((user) => String(user.email || "").trim())
        .filter(Boolean),
    ),
  ];

const getReminderField = (milestone) =>
  milestone === 7
    ? "unverifiedDeletion7DayReminderSentAt"
    : "unverifiedDeletion1DayReminderSentAt";

const deleteClinicIfStillEligible = async (db, clinicId, now) =>
  db.$transaction(async (tx) => {
    const lockedClinics = await tx.$queryRaw`
      SELECT "id"
      FROM "Clinic"
      WHERE "id" = ${clinicId}
      FOR UPDATE
    `;
    if (lockedClinics.length === 0) return false;

    await tx.$queryRaw`
      SELECT "id"
      FROM "User"
      WHERE "clinicId" = ${clinicId}
      FOR UPDATE
    `;
    await tx.$queryRaw`
      SELECT "id"
      FROM "Branch"
      WHERE "clinicId" = ${clinicId}
      FOR UPDATE
    `;

    const clinic = await tx.clinic.findFirst({
      where: {
        id: clinicId,
        ...getEligibilityWhere(),
        createdAt: {
          lte: new Date(
            now.getTime() -
              UNVERIFIED_CLINIC_RETENTION_DAYS * DAY_MS,
          ),
        },
      },
      select: clinicSelect,
    });

    if (!clinic || !isEligibleUnverifiedClinic(clinic)) return false;

    const eligibleAt = getUnverifiedClinicDeletionEligibleAt({
      createdAt: clinic.createdAt,
      sevenDayReminderSentAt: clinic.unverifiedDeletion7DayReminderSentAt,
      oneDayReminderSentAt: clinic.unverifiedDeletion1DayReminderSentAt,
    });
    if (!eligibleAt || now < eligibleAt) return false;

    await tx.clinic.delete({ where: { id: clinic.id } });
    return true;
  });

export const runUnverifiedClinicCleanup = async ({
  now = new Date(),
  db = prisma,
  sendReminder = sendUnverifiedClinicDeletionReminderEmail,
  dryRun = false,
} = {}) => {
  const reminderCutoff = new Date(
    now.getTime() -
      (UNVERIFIED_CLINIC_RETENTION_DAYS - 7) * DAY_MS,
  );
  const clinics = await db.clinic.findMany({
    where: {
      ...getEligibilityWhere(),
      createdAt: { lte: reminderCutoff },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: CLEANUP_BATCH_SIZE,
    select: clinicSelect,
  });

  const summary = {
    scanned: clinics.length,
    remindersSent: 0,
    remindersPlanned: 0,
    deleted: 0,
    deletionsPlanned: 0,
    errors: 0,
  };

  for (const clinic of clinics) {
    if (!isEligibleUnverifiedClinic(clinic)) continue;

    const milestone = getUnverifiedClinicReminderMilestone({
      createdAt: clinic.createdAt,
      now,
      sevenDayReminderSentAt:
        clinic.unverifiedDeletion7DayReminderSentAt,
      oneDayReminderSentAt:
        clinic.unverifiedDeletion1DayReminderSentAt,
    });

    if (milestone) {
      if (dryRun) {
        summary.remindersPlanned += 1;
        console.log(
          `Dry run: would send ${milestone}-day verification reminder for clinic ${clinic.id}.`,
        );
        continue;
      }

      try {
        const recipients = getAdminRecipients(clinic);
        if (recipients.length === 0) {
          throw new Error(
            "No unverified clinic admin email is available for the deletion reminder.",
          );
        }

        await sendReminder({
          clinicId: clinic.id,
          recipients,
          daysUntilDeletion: milestone,
        });

        await db.clinic.updateMany({
          where: {
            id: clinic.id,
            [getReminderField(milestone)]: null,
          },
          data: {
            [getReminderField(milestone)]: new Date(),
          },
        });
        summary.remindersSent += 1;
      } catch (error) {
        summary.errors += 1;
        console.error(
          `Failed to send unverified clinic cleanup reminder for ${clinic.id}:`,
          error,
        );
        void notifyAdminOperationalIssue("unverified clinic cleanup");
      }
      continue;
    }

    const eligibleAt = getUnverifiedClinicDeletionEligibleAt({
      createdAt: clinic.createdAt,
      sevenDayReminderSentAt:
        clinic.unverifiedDeletion7DayReminderSentAt,
      oneDayReminderSentAt:
        clinic.unverifiedDeletion1DayReminderSentAt,
    });
    if (!eligibleAt || now < eligibleAt) continue;

    if (dryRun) {
      summary.deletionsPlanned += 1;
      console.log(
        `Dry run: clinic ${clinic.id} is eligible for unverified account deletion.`,
      );
      continue;
    }

    try {
      const deleted = await deleteClinicIfStillEligible(db, clinic.id, now);
      if (deleted) summary.deleted += 1;
    } catch (error) {
      summary.errors += 1;
      console.error(
        `Failed to delete unverified clinic ${clinic.id}:`,
        error,
      );
      void notifyAdminOperationalIssue("unverified clinic cleanup");
    }
  }

  console.log(
    `Unverified clinic cleanup: scanned ${summary.scanned}, sent ${summary.remindersSent} reminder(s), deleted ${summary.deleted}, errors ${summary.errors}.`,
  );
  return summary;
};

const runCleanup = () => {
  if (cleanupRunPromise) return cleanupRunPromise;

  cleanupRunPromise = runUnverifiedClinicCleanup()
    .catch((error) => {
      console.error("Unverified clinic cleanup worker failed:", error);
      void notifyAdminOperationalIssue("unverified clinic cleanup");
    })
    .finally(() => {
      cleanupRunPromise = null;
    });

  return cleanupRunPromise;
};

export const startUnverifiedClinicCleanupWorker = () => {
  if (cleanupIntervalId) return;

  void runCleanup();
  cleanupIntervalId = setInterval(() => {
    void runCleanup();
  }, CLEANUP_INTERVAL_MS);
  cleanupIntervalId.unref();
  console.log("Unverified clinic cleanup worker started.");
};

export const stopUnverifiedClinicCleanupWorker = async () => {
  if (cleanupIntervalId) {
    clearInterval(cleanupIntervalId);
    cleanupIntervalId = null;
  }

  if (cleanupRunPromise) await cleanupRunPromise;
};
