import assert from "node:assert/strict";
import test from "node:test";
import {
  getDueReminderOffset,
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
