import assert from "node:assert/strict";
import test from "node:test";
import {
  getUnverifiedClinicDeletionAt,
  getUnverifiedClinicDeletionEligibleAt,
  getUnverifiedClinicReminderMilestone,
  isEligibleUnverifiedClinic,
  UNVERIFIED_CLINIC_RETENTION_DAYS,
} from "../src/utils/unverifiedClinicCleanupPolicy.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const registeredAt = new Date("2026-01-01T00:00:00.000Z");
const deletionAt = getUnverifiedClinicDeletionAt(registeredAt);

test("unverified clinic deletion starts 90 days after registration", () => {
  assert.equal(UNVERIFIED_CLINIC_RETENTION_DAYS, 90);
  assert.equal(deletionAt.getTime(), registeredAt.getTime() + 90 * DAY_MS);
});

test("cleanup sends 7-day then 1-day reminders before deletion", () => {
  assert.equal(
    getUnverifiedClinicReminderMilestone({
      createdAt: registeredAt,
      now: new Date(deletionAt.getTime() - 7 * DAY_MS),
    }),
    7,
  );

  const sevenDayReminderSentAt = new Date(
    deletionAt.getTime() - 7 * DAY_MS,
  );
  assert.equal(
    getUnverifiedClinicReminderMilestone({
      createdAt: registeredAt,
      now: new Date(deletionAt.getTime() - DAY_MS),
      sevenDayReminderSentAt,
    }),
    1,
  );
});

test("late notices delay deletion to preserve the full notice periods", () => {
  const sevenDayReminderSentAt = new Date(deletionAt.getTime() + 2 * DAY_MS);
  const oneDayReminderSentAt = new Date(
    sevenDayReminderSentAt.getTime() + 6 * DAY_MS,
  );
  const eligibleAt = getUnverifiedClinicDeletionEligibleAt({
    createdAt: registeredAt,
    sevenDayReminderSentAt,
    oneDayReminderSentAt,
  });

  assert.equal(
    eligibleAt.getTime(),
    oneDayReminderSentAt.getTime() + DAY_MS,
  );
});

test("cleanup eligibility rejects verified, data-bearing, and billed clinics", () => {
  const eligibleClinic = {
    isActive: true,
    users: [{ role: "admin", emailVerified: false }],
    patients: [],
    pendingIntakes: [],
    subscriptionHistory: [],
    paystackSubscriptionCode: null,
  };
  assert.equal(isEligibleUnverifiedClinic(eligibleClinic), true);
  assert.equal(
    isEligibleUnverifiedClinic({
      ...eligibleClinic,
      users: [{ role: "admin", emailVerified: true }],
    }),
    false,
  );
  assert.equal(
    isEligibleUnverifiedClinic({
      ...eligibleClinic,
      patients: [{ id: "patient-1" }],
    }),
    false,
  );
  assert.equal(
    isEligibleUnverifiedClinic({
      ...eligibleClinic,
      paystackSubscriptionCode: "SUB_code",
    }),
    false,
  );
});
