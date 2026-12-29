import assert from "node:assert/strict";
import test from "node:test";
import { getResendIdempotencyKey } from "../src/utils/resendIdempotency.js";

test("Resend retry keys stay stable for the same notification and payload", () => {
  const requestBody = JSON.stringify({ subject: "Reminder", text: "Tomorrow" });

  assert.equal(
    getResendIdempotencyKey("notification-1", requestBody),
    getResendIdempotencyKey("notification-1", requestBody),
  );
});

test("Resend keys differ when notification payloads differ", () => {
  const originalKey = getResendIdempotencyKey(
    "notification-1",
    JSON.stringify({ subject: "Reminder", text: "Tomorrow" }),
  );
  const changedPayloadKey = getResendIdempotencyKey(
    "notification-1",
    JSON.stringify({ subject: "Reminder", text: "Today" }),
  );
  const otherNotificationKey = getResendIdempotencyKey(
    "notification-2",
    JSON.stringify({ subject: "Reminder", text: "Tomorrow" }),
  );

  assert.notEqual(changedPayloadKey, originalKey);
  assert.notEqual(otherNotificationKey, originalKey);
});
