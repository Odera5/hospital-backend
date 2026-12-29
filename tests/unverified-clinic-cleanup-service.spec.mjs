import assert from "node:assert/strict";
import test from "node:test";
import { runUnverifiedClinicCleanup } from "../src/services/unverifiedClinicCleanupService.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const now = new Date("2025-04-01T12:00:00.000Z");

const createEligibleClinic = (createdAt, reminders = {}) => ({
  id: "clinic-1",
  name: "Test Clinic",
  isActive: true,
  createdAt,
  timeZone: "UTC",
  users: [
    {
      name: "Clinic Admin",
      email: "admin@example.com",
      role: "admin",
      emailVerified: false,
    },
  ],
  patients: [],
  pendingIntakes: [],
  subscriptionHistory: [],
  ...reminders,
});

test("sends the due verification reminder and records its send time", async () => {
  const clinic = createEligibleClinic(new Date(now.getTime() - 83 * DAY_MS));
  const updates = [];
  const sent = [];
  const db = {
    clinic: {
      findMany: async () => [clinic],
      updateMany: async (args) => updates.push(args),
    },
  };

  const summary = await runUnverifiedClinicCleanup({
    now,
    db,
    sendReminder: async (args) => sent.push(args),
  });

  assert.equal(summary.remindersSent, 1);
  assert.deepEqual(sent, [
    {
      clinicId: "clinic-1",
      recipients: ["admin@example.com"],
      daysUntilDeletion: 7,
    },
  ]);
  assert.equal(
    updates[0].data.unverifiedDeletion7DayReminderSentAt instanceof Date,
    true,
  );
});

test("deletes only after both reminders have been sent and eligibility is rechecked", async () => {
  const createdAt = new Date(now.getTime() - 90 * DAY_MS);
  const clinic = createEligibleClinic(createdAt, {
    unverifiedDeletion7DayReminderSentAt: new Date(
      createdAt.getTime() + 83 * DAY_MS,
    ),
    unverifiedDeletion1DayReminderSentAt: new Date(
      createdAt.getTime() + 89 * DAY_MS,
    ),
  });
  let deleted = false;
  const tx = {
    $queryRaw: async () => [{ id: clinic.id }],
    clinic: {
      findFirst: async () => clinic,
      delete: async () => {
        deleted = true;
      },
    },
  };
  const db = {
    clinic: { findMany: async () => [clinic] },
    $transaction: async (callback) => callback(tx),
  };

  const summary = await runUnverifiedClinicCleanup({ now, db });

  assert.equal(summary.deleted, 1);
  assert.equal(deleted, true);
});
