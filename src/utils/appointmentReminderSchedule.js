export const REMINDER_POLL_INTERVAL_MS = 15 * 1000;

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
          timeUntilAppointmentMs <=
            offset * 60 * 1000 + REMINDER_POLL_INTERVAL_MS,
      ) ?? null
  );
};
