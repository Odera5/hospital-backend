import assert from "node:assert/strict";
import test from "node:test";
import {
  getDueReminderOffset,
  getReminderTimeText,
  isReminderWithinGracePeriod,
  REMINDER_LATE_GRACE_PERIOD_MS,
  REMINDER_POLL_INTERVAL_MS,
} from "../src/utils/appointmentReminderSchedule.js";

test("short reminder offsets become due within the 15-second scan window", () => {
  const offsets = [5, 3];

  assert.equal(
    getDueReminderOffset({
      offsets,
      remindersSent: [],
      timeUntilAppointmentMs: 5 * 60 * 1000 + REMINDER_POLL_INTERVAL_MS,
    }),
    5,
  );
  assert.equal(
    getDueReminderOffset({
      offsets,
      remindersSent: [5],
      timeUntilAppointmentMs: 3 * 60 * 1000 + REMINDER_POLL_INTERVAL_MS,
    }),
    3,
  );
});

test("reminders are not queued before their scan window or after appointment time", () => {
  assert.equal(
    getDueReminderOffset({
      offsets: [5, 3],
      remindersSent: [],
      timeUntilAppointmentMs: 5 * 60 * 1000 + REMINDER_POLL_INTERVAL_MS + 1,
    }),
    null,
  );
  assert.equal(
    getDueReminderOffset({
      offsets: [5, 3],
      remindersSent: [],
      timeUntilAppointmentMs: 0,
    }),
    null,
  );
});

test("overdue reminders are queued only within the 10-minute grace period", () => {
  assert.equal(
    getDueReminderOffset({
      offsets: [30],
      remindersSent: [],
      timeUntilAppointmentMs: 25 * 60 * 1000,
    }),
    30,
  );
  assert.equal(
    getDueReminderOffset({
      offsets: [30],
      remindersSent: [],
      timeUntilAppointmentMs:
        20 * 60 * 1000 - 1,
    }),
    null,
  );
  assert.equal(
    isReminderWithinGracePeriod({
      offset: 30,
      timeUntilAppointmentMs:
        30 * 60 * 1000 - REMINDER_LATE_GRACE_PERIOD_MS,
    }),
    true,
  );
});

test("reminder copy uses the actual remaining time", () => {
  assert.equal(getReminderTimeText(25), "in 25 minutes");
  assert.equal(getReminderTimeText(60), "in 1 hour");
  assert.equal(getReminderTimeText(61), "in 1 hour and 1 minute");
});
