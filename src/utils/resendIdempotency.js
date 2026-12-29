import { createHash } from "node:crypto";

export const getResendIdempotencyKey = (notificationKey, requestBody) => {
  const digest = createHash("sha256")
    .update(notificationKey)
    .update("\0")
    .update(requestBody)
    .digest("hex");

  return `carechrome-reminder-${digest}`;
};
