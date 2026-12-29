import assert from "node:assert/strict";
import test from "node:test";
import {
  getDueReminderOffset,
  getDueReminderOffsets,
  getReminderTimeText,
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

test("overdue reminders are queued until the appointment starts", () => {
  assert.equal(
    getDueReminderOffset({
      offsets: [25],
      remindersSent: [],
      timeUntilAppointmentMs: 2 * 60 * 1000,
    }),
    25,
  );
  assert.equal(
    getDueReminderOffset({
      offsets: [25],
      remindersSent: [],
      timeUntilAppointmentMs: 0,
    }),
    null,
  );
});

test("one catch-up reminder selects the most recently due unsent offset", () => {
  const dueOffsets = {
    offsets: [25, 10, 5],
    remindersSent: [],
    timeUntilAppointmentMs: 2 * 60 * 1000,
  };

  assert.deepEqual(getDueReminderOffsets(dueOffsets), [5, 10, 25]);
  assert.equal(getDueReminderOffset(dueOffsets), 5);
  assert.deepEqual(
    getDueReminderOffsets({
      ...dueOffsets,
      remindersSent: [5],
      remindersSkipped: [25],
    }),
    [10],
  );
});

test("reminder copy uses the actual remaining time", () => {
  assert.equal(getReminderTimeText(25), "in 25 minutes");
  assert.equal(getReminderTimeText(60), "in 1 hour");
  assert.equal(getReminderTimeText(61), "in 1 hour and 1 minute");
});
