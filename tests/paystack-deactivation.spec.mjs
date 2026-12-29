import assert from "node:assert/strict";
import test from "node:test";
import { getPaystackDeactivationAction } from "../src/utils/paystackDeactivation.js";

test("clinics without a recurring Paystack subscription need no cancellation", () => {
  assert.equal(getPaystackDeactivationAction({ plan: "PRO" }), "none");
});

test("active subscriptions with credentials must be disabled", () => {
  assert.equal(
    getPaystackDeactivationAction({
      paystackSubscriptionCode: "SUB_code",
      paystackSubscriptionEmailToken: "email-token",
      paystackSubscriptionStatus: "active",
    }),
    "disable",
  );
});

test("active subscriptions without credentials cannot be safely deactivated", () => {
  assert.equal(
    getPaystackDeactivationAction({
      paystackSubscriptionStatus: "active",
    }),
    "missing-details",
  );
});

test("already non-renewing subscriptions do not need another cancellation", () => {
  assert.equal(
    getPaystackDeactivationAction({
      paystackSubscriptionStatus: "non-renewing",
    }),
    "already-stopped",
  );
});
