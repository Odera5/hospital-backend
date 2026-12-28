export const SLOT_MINUTES = 30;
export const DEFAULT_APPOINTMENT_OPENING_TIME = "09:00";
export const DEFAULT_APPOINTMENT_CLOSING_TIME = "17:00";

export const parseTimeSlotToMinutes = (value) => {
  if (typeof value !== "string" || !value.includes(":")) return null;

  const [hours, minutes] = value.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;

  return hours * 60 + minutes;
};

export const isValidAppointmentTime = (value) =>
  typeof value === "string" &&
  /^(?:[01]\d|2[0-3]):(?:00|30)$/.test(value);

export const isValidAppointmentHours = (openingTime, closingTime) => {
  if (
    !isValidAppointmentTime(openingTime) ||
    !isValidAppointmentTime(closingTime)
  ) {
    return false;
  }

  return (
    parseTimeSlotToMinutes(closingTime) -
      parseTimeSlotToMinutes(openingTime) >=
    SLOT_MINUTES
  );
};

export const getAppointmentTimeSlots = ({
  openingTime = DEFAULT_APPOINTMENT_OPENING_TIME,
  closingTime = DEFAULT_APPOINTMENT_CLOSING_TIME,
} = {}) => {
  if (!isValidAppointmentHours(openingTime, closingTime)) {
    throw new Error(
      "Clinic appointment hours must use 30-minute increments and include at least one 30-minute slot.",
    );
  }

  const openingMinutes = parseTimeSlotToMinutes(openingTime);
  const closingMinutes = parseTimeSlotToMinutes(closingTime);
  const slots = [];

  for (
    let minutes = openingMinutes;
    minutes + SLOT_MINUTES <= closingMinutes;
    minutes += SLOT_MINUTES
  ) {
    const hours = String(Math.floor(minutes / 60)).padStart(2, "0");
    const slotMinutes = String(minutes % 60).padStart(2, "0");
    slots.push(`${hours}:${slotMinutes}`);
  }

  return slots;
};

const rangesOverlap = (startA, endA, startB, endB) =>
  startA < endB && startB < endA;

export const getAppointmentRange = (timeSlot, duration = SLOT_MINUTES) => {
  const start = parseTimeSlotToMinutes(timeSlot);
  if (start === null) return null;

  const safeDuration = Math.max(SLOT_MINUTES, Number(duration) || SLOT_MINUTES);
  return {
    start,
    end: start + safeDuration,
  };
};

export const getAppointmentStartDateTime = (appointmentDate, timeSlot) => {
  const date = new Date(appointmentDate);
  if (Number.isNaN(date.getTime())) return null;

  const [hours, minutes] = String(timeSlot || "")
    .split(":")
    .map((value) => Number(value));
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;

  date.setHours(hours, minutes, 0, 0);
  return date;
};

export const parseAppointmentDateTime = (dateValue, timeSlot) => {
  const dateText = String(dateValue || "").trim();
  const timeText = String(timeSlot || "").trim();
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(dateText) ||
    !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(timeText)
  ) {
    return null;
  }

  const [year, month, day] = dateText.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }

  date.setHours(0, 0, 0, 0);
  const start = getAppointmentStartDateTime(date, timeText);
  return start ? { date, start } : null;
};

export const isAppointmentDateTimeInFuture = (dateTime, now = new Date()) =>
  dateTime instanceof Date &&
  Number.isFinite(dateTime.getTime()) &&
  dateTime > now;

export const hasAppointmentScheduleChanged = (previous, next) =>
  new Date(previous?.appointmentDate).getTime() !==
    new Date(next?.appointmentDate).getTime() ||
  previous?.timeSlot !== next?.timeSlot ||
  previous?.appointmentType !== next?.appointmentType ||
  Number(previous?.duration) !== Number(next?.duration) ||
  (previous?.dentistId || null) !== (next?.dentistId || null);

export const isSlotAvailableForDuration = (
  slot,
  duration,
  appointments,
  excludedId = null,
  clinicHours = {},
) => {
  const candidateRange = getAppointmentRange(slot, duration);
  if (!candidateRange) return false;

  const workingSlots = getAppointmentTimeSlots(clinicHours);
  const workingDayEnd = parseTimeSlotToMinutes(
    clinicHours.closingTime || DEFAULT_APPOINTMENT_CLOSING_TIME,
  );

  if (!workingSlots.includes(slot) || candidateRange.end > workingDayEnd) {
    return false;
  }

  return !appointments.some((appointment) => {
    if (excludedId && appointment.id === excludedId) return false;
    if (appointment.status === "cancelled") return false;

    const existingRange = getAppointmentRange(
      appointment.timeSlot,
      appointment.duration,
    );

    if (!existingRange) return false;

    return rangesOverlap(
      candidateRange.start,
      candidateRange.end,
      existingRange.start,
      existingRange.end,
    );
  });
};

export const listAvailableSlots = (
  appointments,
  duration,
  excludedId = null,
  clinicHours = {},
) =>
  getAppointmentTimeSlots(clinicHours).filter((slot) =>
    isSlotAvailableForDuration(
      slot,
      duration,
      appointments,
      excludedId,
      clinicHours,
    ),
  );
