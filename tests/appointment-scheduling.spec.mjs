import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_CLINIC_TIME_ZONE,
  getAppointmentDateRange,
  getAppointmentLocalDateTimeParts,
  getAppointmentStartDateTime,
  getAppointmentTimeSlots,
  hasAppointmentScheduleChanged,
  isAppointmentDateTimeInFuture,
  isSlotAvailableForDuration,
  isValidAppointmentHours,
  isValidAppointmentTimeZone,
  listAvailableSlots,
  parseAppointmentDateTime,
} from "../src/utils/appointmentScheduling.js";

test("reschedule date and time must be strictly valid", () => {
  assert.equal(parseAppointmentDateTime("2026-02-30", "10:00"), null);
  assert.equal(parseAppointmentDateTime("2026-12-26", "24:00"), null);
  assert.equal(parseAppointmentDateTime("2026-12-26", "10:60"), null);
});

test("valid reschedule date and time parse in the clinic timezone", () => {
  const parsed = parseAppointmentDateTime("2027-01-15", "10:30");

  assert.ok(parsed);
  assert.equal(parsed.date.toISOString(), "2027-01-15T00:00:00.000Z");
  assert.equal(parsed.start.toISOString(), "2027-01-15T09:30:00.000Z");
  assert.equal(DEFAULT_CLINIC_TIME_ZONE, "Africa/Lagos");
});

test("reschedule requests reject times at or before now", () => {
  const now = new Date("2026-12-26T09:30:00.000Z");
  const past = parseAppointmentDateTime("2026-12-26", "10:00");
  const current = parseAppointmentDateTime("2026-12-26", "10:30");
  const future = parseAppointmentDateTime("2026-12-26", "11:00");

  assert.equal(isAppointmentDateTimeInFuture(past.start, now), false);
  assert.equal(isAppointmentDateTimeInFuture(current.start, now), false);
  assert.equal(isAppointmentDateTimeInFuture(future.start, now), true);
});

test("appointment wall times convert using each clinic timezone", () => {
  assert.equal(
    getAppointmentStartDateTime(
      "2026-12-29",
      "10:00",
      "Africa/Lagos",
    ).toISOString(),
    "2026-12-29T09:00:00.000Z",
  );
  assert.equal(
    getAppointmentStartDateTime(
      "2026-01-15",
      "10:00",
      "America/New_York",
    ).toISOString(),
    "2026-01-15T15:00:00.000Z",
  );
  assert.equal(
    getAppointmentStartDateTime(
      "2026-03-08",
      "02:30",
      "America/New_York",
    ),
    null,
  );
  assert.equal(isValidAppointmentTimeZone("Africa/Lagos"), true);
  assert.equal(isValidAppointmentTimeZone("Invalid/Timezone"), false);
});

test("reminder offsets follow the clinic's local appointment time", () => {
  const appointmentStart = getAppointmentStartDateTime(
    "2026-12-29",
    "10:00",
    "Africa/Lagos",
  );
  const reminderTime = new Date(appointmentStart.getTime() - 24 * 60 * 1000);

  assert.equal(appointmentStart.toISOString(), "2026-12-29T09:00:00.000Z");
  assert.deepEqual(
    getAppointmentLocalDateTimeParts(reminderTime, "Africa/Lagos"),
    { date: "2026-12-29", time: "09:36" },
  );
});

test("appointment date ranges use UTC date-only boundaries", () => {
  const range = getAppointmentDateRange("2026-12-29");

  assert.equal(range.start.toISOString(), "2026-12-29T00:00:00.000Z");
  assert.equal(range.end.toISOString(), "2026-12-29T23:59:59.999Z");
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

test("clinic opening and closing times control offered slots and durations", () => {
  const clinicHours = { openingTime: "10:30", closingTime: "14:00" };

  assert.deepEqual(getAppointmentTimeSlots(clinicHours), [
    "10:30",
    "11:00",
    "11:30",
    "12:00",
    "12:30",
    "13:00",
    "13:30",
  ]);
  assert.equal(isValidAppointmentHours("10:00", "10:30"), true);
  assert.equal(isValidAppointmentHours("10:00", "10:15"), false);
  assert.equal(isValidAppointmentHours("14:00", "10:00"), false);
  assert.equal(
    isSlotAvailableForDuration("10:15", 30, [], null, clinicHours),
    false,
  );
  assert.equal(
    isSlotAvailableForDuration("13:30", 60, [], null, clinicHours),
    false,
  );
  assert.equal(
    isSlotAvailableForDuration("13:00", 60, [], null, clinicHours),
    true,
  );
  assert.deepEqual(listAvailableSlots([], 30, null, clinicHours), [
    "10:30",
    "11:00",
    "11:30",
    "12:00",
    "12:30",
    "13:00",
    "13:30",
  ]);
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
