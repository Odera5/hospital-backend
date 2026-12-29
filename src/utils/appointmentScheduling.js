export const SLOT_MINUTES = 30;
export const DEFAULT_APPOINTMENT_OPENING_TIME = "09:00";
export const DEFAULT_APPOINTMENT_CLOSING_TIME = "17:00";
export const DEFAULT_CLINIC_TIME_ZONE = "Africa/Lagos";
const timeZoneFormatterCache = new Map();

const getTimeZoneFormatter = (timeZone) => {
  if (!timeZoneFormatterCache.has(timeZone)) {
    timeZoneFormatterCache.set(
      timeZone,
      new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      }),
    );
  }

  return timeZoneFormatterCache.get(timeZone);
};

export const parseTimeSlotToMinutes = (value) => {
  if (typeof value !== "string" || !value.includes(":")) return null;

  const [hours, minutes] = value.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;

  return hours * 60 + minutes;
};

export const isValidAppointmentTime = (value) =>
  typeof value === "string" &&
  /^(?:[01]\d|2[0-3]):(?:00|30)$/.test(value);

export const isValidAppointmentTimeZone = (value) => {
  if (typeof value !== "string" || !value.trim()) return false;

  try {
    getTimeZoneFormatter(value.trim());
    return true;
  } catch {
    return false;
  }
};

export const getAppointmentDateRange = (value) => {
  const dateText =
    value instanceof Date
      ? Number.isNaN(value.getTime())
        ? ""
        : value.toISOString().slice(0, 10)
      : String(value || "").trim().slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText);
  if (!match) return null;

  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const start = new Date(Date.UTC(year, month - 1, day));
  if (
    start.getUTCFullYear() !== year ||
    start.getUTCMonth() !== month - 1 ||
    start.getUTCDate() !== day
  ) {
    return null;
  }

  return {
    start,
    end: new Date(start.getTime() + 24 * 60 * 60 * 1000 - 1),
  };
};

export const getAppointmentLocalDateTimeParts = (
  value = new Date(),
  timeZone = DEFAULT_CLINIC_TIME_ZONE,
) => {
  if (
    !(value instanceof Date) ||
    Number.isNaN(value.getTime()) ||
    !isValidAppointmentTimeZone(timeZone)
  ) {
    return null;
  }

  const parts = Object.fromEntries(
    getTimeZoneFormatter(timeZone)
      .formatToParts(value)
      .filter(({ type }) => type !== "literal")
      .map(({ type, value: partValue }) => [type, partValue]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
};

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

export const getAppointmentStartDateTime = (
  appointmentDate,
  timeSlot,
  timeZone = DEFAULT_CLINIC_TIME_ZONE,
) => {
  const dateText =
    appointmentDate instanceof Date
      ? Number.isNaN(appointmentDate.getTime())
        ? ""
        : appointmentDate.toISOString().slice(0, 10)
      : String(appointmentDate || "").trim().slice(0, 10);
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText);
  const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(
    String(timeSlot || "").trim(),
  );
  if (!dateMatch || !timeMatch || !isValidAppointmentTimeZone(timeZone)) {
    return null;
  }

  const [, yearText, monthText, dayText] = dateMatch;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  const targetTime = Date.UTC(
    year,
    month - 1,
    day,
    Number(timeMatch[1]),
    Number(timeMatch[2]),
  );
  const formatter = getTimeZoneFormatter(timeZone);
  let candidateTime = targetTime;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = Object.fromEntries(
      formatter
        .formatToParts(new Date(candidateTime))
        .filter(({ type }) => type !== "literal")
        .map(({ type, value }) => [type, Number(value)]),
    );
    const representedTime = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    );
    const adjustment = targetTime - representedTime;
    if (adjustment === 0) return new Date(candidateTime);
    candidateTime += adjustment;
  }

  return null;
};

export const parseAppointmentDateTime = (
  dateValue,
  timeSlot,
  timeZone = DEFAULT_CLINIC_TIME_ZONE,
) => {
  const dateText = String(dateValue || "").trim();
  const timeText = String(timeSlot || "").trim();
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(dateText) ||
    !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(timeText)
  ) {
    return null;
  }

  const [year, month, day] = dateText.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  const start = getAppointmentStartDateTime(date, timeText, timeZone);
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
