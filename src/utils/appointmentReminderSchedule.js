export const REMINDER_POLL_INTERVAL_MS = 15 * 1000;
export const REMINDER_LATE_GRACE_PERIOD_MS = 10 * 60 * 1000;

export const isReminderWithinGracePeriod = ({
  offset,
  timeUntilAppointmentMs,
}) =>
  Number.isFinite(timeUntilAppointmentMs) &&
  timeUntilAppointmentMs > 0 &&
  timeUntilAppointmentMs >=
    Number(offset) * 60 * 1000 - REMINDER_LATE_GRACE_PERIOD_MS;

export const getReminderTimeText = (minutesUntilAppointment) => {
  const minutes = Math.max(1, Math.ceil(Number(minutesUntilAppointment)));
  if (minutes < 60) {
    return `in ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  }

  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours < 24) {
    const hourText = `${hours} ${hours === 1 ? "hour" : "hours"}`;
    return remainingMinutes
      ? `in ${hourText} and ${remainingMinutes} ${
          remainingMinutes === 1 ? "minute" : "minutes"
        }`
      : `in ${hourText}`;
  }

  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  const dayText = `${days} ${days === 1 ? "day" : "days"}`;
  return remainingHours
    ? `in ${dayText} and ${remainingHours} ${
        remainingHours === 1 ? "hour" : "hours"
      }`
    : `in ${dayText}`;
};

export const getDueReminderOffset = ({
  offsets,
  remindersSent,
  timeUntilAppointmentMs,
}) => {
  if (!Number.isFinite(timeUntilAppointmentMs) || timeUntilAppointmentMs <= 0) {
    return null;
  }

  const sentOffsets = new Set(
    (Array.isArray(remindersSent) ? remindersSent : []).map(Number),
  );

  return (
    offsets
      .map(Number)
      .filter((offset) => Number.isFinite(offset) && offset > 0)
      .sort((a, b) => b - a)
      .find(
        (offset) =>
          !sentOffsets.has(offset) &&
          isReminderWithinGracePeriod({
            offset,
            timeUntilAppointmentMs,
          }) &&
          timeUntilAppointmentMs <=
            offset * 60 * 1000 + REMINDER_POLL_INTERVAL_MS,
      ) ?? null
  );
};
