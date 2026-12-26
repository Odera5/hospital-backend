import assert from "node:assert/strict";
import test from "node:test";
import {
  hasAppointmentScheduleChanged,
  isAppointmentDateTimeInFuture,
  listAvailableSlots,
  parseAppointmentDateTime,
} from "../src/utils/appointmentScheduling.js";

test("reschedule date and time must be strictly valid", () => {
  assert.equal(parseAppointmentDateTime("2026-02-30", "10:00"), null);
  assert.equal(parseAppointmentDateTime("2026-12-26", "24:00"), null);
  assert.equal(parseAppointmentDateTime("2026-12-26", "10:60"), null);
});

test("valid reschedule date and time parse to the selected local slot", () => {
  const parsed = parseAppointmentDateTime("2027-01-15", "10:30");

  assert.ok(parsed);
  assert.equal(parsed.date.getFullYear(), 2027);
  assert.equal(parsed.date.getMonth(), 0);
  assert.equal(parsed.date.getDate(), 15);
  assert.equal(parsed.start.getHours(), 10);
  assert.equal(parsed.start.getMinutes(), 30);
});

test("reschedule requests reject times at or before now", () => {
  const now = new Date(2026, 11, 26, 10, 30);
  const past = parseAppointmentDateTime("2026-12-26", "10:00");
  const current = parseAppointmentDateTime("2026-12-26", "10:30");
  const future = parseAppointmentDateTime("2026-12-26", "11:00");

  assert.equal(isAppointmentDateTimeInFuture(past.start, now), false);
  assert.equal(isAppointmentDateTimeInFuture(current.start, now), false);
  assert.equal(isAppointmentDateTimeInFuture(future.start, now), true);
});

test("reschedule times use available 30-minute clinic slots", () => {
  const slots = listAvailableSlots(
    [{ id: "busy", timeSlot: "09:00", duration: 30, status: "scheduled" }],
    30,
    "current",
  );

  assert.equal(slots.includes("09:00"), false);
  assert.equal(slots.includes("09:30"), true);
  assert.equal(slots.includes("16:30"), true);
  assert.equal(slots.includes("17:00"), false);
});

test("appointment schedule changes detect meaningful changes but ignore notes", () => {
  const appointment = {
    appointmentDate: new Date("2027-01-15T00:00:00.000Z"),
    timeSlot: "10:30",
    appointmentType: "checkup",
    duration: 30,
    dentistId: null,
    notes: "Original note",
  };

  assert.equal(hasAppointmentScheduleChanged(appointment, { ...appointment }), false);
  assert.equal(
    hasAppointmentScheduleChanged(appointment, {
      ...appointment,
      appointmentDate: appointment.appointmentDate.toISOString(),
    }),
    false,
  );
  assert.equal(
    hasAppointmentScheduleChanged(appointment, {
      ...appointment,
      notes: "Updated note",
    }),
    false,
  );
  assert.equal(
    hasAppointmentScheduleChanged(appointment, {
      ...appointment,
      timeSlot: "11:00",
    }),
    true,
  );
  assert.equal(
    hasAppointmentScheduleChanged(appointment, {
      ...appointment,
      appointmentDate: new Date("2027-01-16T00:00:00.000Z"),
    }),
    true,
  );
  assert.equal(
    hasAppointmentScheduleChanged(appointment, {
      ...appointment,
      appointmentType: "cleaning",
    }),
    true,
  );
  assert.equal(
    hasAppointmentScheduleChanged(appointment, {
      ...appointment,
      duration: 60,
    }),
    true,
  );
  assert.equal(
    hasAppointmentScheduleChanged(appointment, {
      ...appointment,
      dentistId: "dentist-1",
    }),
    true,
  );
});
