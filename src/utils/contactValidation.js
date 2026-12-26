import { parsePhoneNumberFromString } from "libphonenumber-js";

export const isValidInternationalPhoneNumber = (value) => {
  if (typeof value !== "string" || value !== value.trim()) return false;

  const parsed = parsePhoneNumberFromString(value);
  return Boolean(parsed?.isValid() && parsed.number === value);
};
