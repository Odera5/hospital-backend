const STOPPED_SUBSCRIPTION_STATUSES = new Set([
  "cancelled",
  "canceled",
  "completed",
  "disabled",
  "expired",
  "non-renewing",
]);

const ACTIVE_SUBSCRIPTION_STATUSES = new Set(["active", "attention"]);

export const getPaystackDeactivationAction = (clinic) => {
  const status = String(clinic?.paystackSubscriptionStatus || "")
    .trim()
    .toLowerCase();

  if (STOPPED_SUBSCRIPTION_STATUSES.has(status)) {
    return "already-stopped";
  }

  const hasSubscriptionCode = Boolean(
    String(clinic?.paystackSubscriptionCode || "").trim(),
  );
  const hasEmailToken = Boolean(
    String(clinic?.paystackSubscriptionEmailToken || "").trim(),
  );

  if (hasSubscriptionCode && hasEmailToken) {
    return "disable";
  }

  if (
    hasSubscriptionCode ||
    hasEmailToken ||
    ACTIVE_SUBSCRIPTION_STATUSES.has(status)
  ) {
    return "missing-details";
  }

  return "none";
};
