const DAY_MS = 24 * 60 * 60 * 1000;

export const UNVERIFIED_CLINIC_RETENTION_DAYS = 90;

export const getUnverifiedClinicDeletionAt = (createdAt) => {
  const createdAtMs = new Date(createdAt).getTime();
  if (!Number.isFinite(createdAtMs)) return null;

  return new Date(
    createdAtMs + UNVERIFIED_CLINIC_RETENTION_DAYS * DAY_MS,
  );
};

export const getUnverifiedClinicReminderMilestone = ({
  createdAt,
  now = new Date(),
  sevenDayReminderSentAt,
  oneDayReminderSentAt,
}) => {
  const deletionAt = getUnverifiedClinicDeletionAt(createdAt);
  const nowMs = new Date(now).getTime();
  if (!deletionAt || !Number.isFinite(nowMs)) return null;

  const sevenDaySentAtMs = sevenDayReminderSentAt
    ? new Date(sevenDayReminderSentAt).getTime()
    : null;
  const oneDaySentAtMs = oneDayReminderSentAt
    ? new Date(oneDayReminderSentAt).getTime()
    : null;

  if (!Number.isFinite(sevenDaySentAtMs) && nowMs >= deletionAt.getTime() - 7 * DAY_MS) {
    return 7;
  }

  if (
    Number.isFinite(sevenDaySentAtMs) &&
    !Number.isFinite(oneDaySentAtMs) &&
    nowMs >=
      Math.max(
        deletionAt.getTime() - DAY_MS,
        sevenDaySentAtMs + 6 * DAY_MS,
      )
  ) {
    return 1;
  }

  return null;
};

export const getUnverifiedClinicDeletionEligibleAt = ({
  createdAt,
  sevenDayReminderSentAt,
  oneDayReminderSentAt,
}) => {
  const deletionAt = getUnverifiedClinicDeletionAt(createdAt);
  const sevenDaySentAtMs = sevenDayReminderSentAt
    ? new Date(sevenDayReminderSentAt).getTime()
    : null;
  const oneDaySentAtMs = oneDayReminderSentAt
    ? new Date(oneDayReminderSentAt).getTime()
    : null;

  if (
    !deletionAt ||
    !Number.isFinite(sevenDaySentAtMs) ||
    !Number.isFinite(oneDaySentAtMs)
  ) {
    return null;
  }

  return new Date(
    Math.max(
      deletionAt.getTime(),
      sevenDaySentAtMs + 7 * DAY_MS,
      oneDaySentAtMs + DAY_MS,
    ),
  );
};

export const isEligibleUnverifiedClinic = (clinic) => {
  const users = Array.isArray(clinic?.users) ? clinic.users : [];
  const paystackFields = [
    clinic?.paystackCustomerCode,
    clinic?.paystackPlanCode,
    clinic?.paystackSubscriptionCode,
    clinic?.paystackSubscriptionStatus,
    clinic?.paystackSubscriptionEmailToken,
    clinic?.paystackAuthorizationCode,
    clinic?.paystackLastReference,
    clinic?.paystackNextPaymentDate,
  ];

  return (
    clinic?.isActive === true &&
    users.length > 0 &&
    users.some((user) => user.role === "admin") &&
    users.every((user) => user.emailVerified === false) &&
    Array.isArray(clinic?.patients) &&
    clinic.patients.length === 0 &&
    Array.isArray(clinic?.pendingIntakes) &&
    clinic.pendingIntakes.length === 0 &&
    Array.isArray(clinic?.subscriptionHistory) &&
    clinic.subscriptionHistory.length === 0 &&
    paystackFields.every((value) => value == null || value === "")
  );
};
