import { body, query, param, validationResult } from "express-validator";
import {
  checkDisposableEmail,
  validateEmailDomainWithMx,
} from "../utils/disposableEmailBlocker.js";
import { isValidInternationalPhoneNumber } from "../utils/contactValidation.js";
import {
  isValidAppointmentTime,
  isValidAppointmentTimeZone,
} from "../utils/appointmentScheduling.js";

// =========================
// Generic Error Handler
// =========================
export const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    // Return first error for clarity
    return res.status(400).json({ message: errors.array()[0].msg });
  }
  next();
};

// =========================
// Auth / Clinic Validation
// =========================
export const validateClinicRegistration = [
  body("clinicName").trim().notEmpty().withMessage("Clinic name is required"),
  body("clinicEmail")
    .trim()
    .notEmpty()
    .withMessage("Clinic email is required")
    .isEmail()
    .withMessage("Invalid clinic email address")
    .custom(async (value) => {
      const check = await validateEmailDomainWithMx(value);
      if (!check.valid) {
        throw new Error(check.error);
      }
      return true;
    }),
  body("clinicCountry").trim().notEmpty().withMessage("Clinic country is required"),
  body("clinicCity").trim().notEmpty().withMessage("Clinic city is required"),
  body("adminName").trim().notEmpty().withMessage("Admin name is required"),
  body("adminEmail")
    .trim()
    .notEmpty()
    .withMessage("Admin email is required")
    .isEmail()
    .withMessage("Invalid admin email address")
    .custom(async (value) => {
      const check = await validateEmailDomainWithMx(value);
      if (!check.valid) {
        throw new Error(check.error);
      }
      return true;
    }),
  body("password").notEmpty().withMessage("Password is required").isLength({ min: 6 }).withMessage("Password must be at least 6 characters"),
  body("hp_clinic_website")
    .optional()
    .custom((value) => {
      if (value && String(value).trim().length > 0) {
        throw new Error("Automated registration detected. Submission rejected.");
      }
      return true;
    }),
  handleValidationErrors,
];

export const validateSignup = [
  body("name").trim().notEmpty().withMessage("Name is required"),
  body("email").trim().notEmpty().withMessage("Email is required").isEmail().withMessage("Invalid email address"),
  body("password").notEmpty().withMessage("Password is required").isLength({ min: 6 }).withMessage("Password must be at least 6 characters"),
  body("role").optional().isIn(["branch_manager", "doctor", "nurse"]).withMessage("Invalid role"),
  body("canAccessBilling").optional().isBoolean().withMessage("Billing access must be true or false"),
  body("customRoleTitle").optional({ checkFalsy: true }).isString().trim(),
  body("assignedBranchIds").optional().isArray().withMessage("Assigned branches must be an array"),
  body("assignedBranchIds.*").optional().isString().withMessage("Assigned branch IDs must be strings"),
  handleValidationErrors,
];

export const validateLogin = [
  body("email").trim().notEmpty().withMessage("Email is required").isEmail().withMessage("Invalid email address"),
  body("password").notEmpty().withMessage("Password is required"),
  handleValidationErrors,
];

export const validateClinicProfileUpdate = [
  body("clinicName").trim().notEmpty().withMessage("Clinic name is required"),
  body("clinicEmail").trim().notEmpty().withMessage("Clinic email is required").isEmail().withMessage("Invalid clinic email address"),
  body("clinicPhone").optional({ checkFalsy: true }).isString(),
  body("clinicCountry").optional({ checkFalsy: true }).isString(),
  body("clinicCity").optional({ checkFalsy: true }).isString(),
  body("clinicAddress").optional({ checkFalsy: true }).isString(),
  body("contactPerson").optional({ checkFalsy: true }).isString(),
  body("appointmentOpeningTime")
    .optional()
    .custom(isValidAppointmentTime)
    .withMessage("Opening time must use 30-minute increments."),
  body("appointmentClosingTime")
    .optional()
    .custom(isValidAppointmentTime)
    .withMessage("Closing time must use 30-minute increments."),
  body("timeZone")
    .optional()
    .isString()
    .bail()
    .custom(isValidAppointmentTimeZone)
    .withMessage("Enter a valid IANA time zone, such as Africa/Lagos."),
  body("reminderOffsets").optional().isArray(),
  body("reminderOffsets.*").optional().isInt({ min: 1 }),
  handleValidationErrors,
];

export const validateBranchPayload = [
  body("name").trim().notEmpty().withMessage("Branch name is required"),
  body("city").trim().notEmpty().withMessage("Branch city is required"),
  body("area").trim().notEmpty().withMessage("Branch area is required"),
  body("country").optional({ checkFalsy: true }).isString(),
  body("address").optional({ checkFalsy: true }).isString(),
  body("phone").optional({ checkFalsy: true }).isString(),
  body("isActive").optional().isBoolean(),
  handleValidationErrors,
];

// =========================
// Patient validation
// =========================
const validateDateOfBirth = () =>
  body("dateOfBirth")
    .optional({ checkFalsy: true })
    .custom((value) => {
      const dateValue = String(value).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) {
        throw new Error("Date of birth must be a valid date.");
      }

      const [year, month, day] = dateValue.split("-").map(Number);
      const birthDate = new Date(year, month - 1, day);
      if (
        birthDate.getFullYear() !== year ||
        birthDate.getMonth() !== month - 1 ||
        birthDate.getDate() !== day
      ) {
        throw new Error("Date of birth must be a valid date.");
      }

      const today = new Date();
      const todayValue = `${today.getFullYear()}-${String(
        today.getMonth() + 1,
      ).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
      if (dateValue > todayValue) {
        throw new Error("Date of birth cannot be in the future.");
      }

      let age = today.getFullYear() - year;
      const monthDifference = today.getMonth() - (month - 1);
      if (
        monthDifference < 0 ||
        (monthDifference === 0 && today.getDate() < day)
      ) {
        age -= 1;
      }
      if (age < 1) {
        throw new Error("Patient must be at least 1 year old.");
      }

      return true;
    });

const patientValidationRules = ({ requireEmail = false } = {}) => [
  body("name").trim().notEmpty().withMessage("Name is required"),
  body("age").notEmpty().withMessage("Age is required").isInt({ min: 1, max: 150 }).withMessage("Age must be a whole number between 1 and 150"),
  validateDateOfBirth(),
  ...(requireEmail
    ? [
        body("email")
          .trim()
          .notEmpty()
          .withMessage("Email is required")
          .bail()
          .isEmail()
          .withMessage("Invalid email address")
          .normalizeEmail(),
      ]
    : [
        body("email").optional({ checkFalsy: true }).isEmail().withMessage("Invalid email address").normalizeEmail(),
      ]),
  body("gender").optional({ checkFalsy: true }).isIn(["male", "female", "other", "Not specified"]).withMessage("Gender must be male, female, other, or Not specified"),
  body("occupation").optional({ checkFalsy: true }).isString().isLength({ max: 120 }).withMessage("Occupation must be 120 characters or fewer"),
  body("phone")
    .trim()
    .notEmpty()
    .withMessage("Phone number is required")
    .bail()
    .custom((value) => {
      if (!isValidInternationalPhoneNumber(value)) {
        throw new Error(
          "Enter a valid international phone number in +country-code format",
        );
      }
      return true;
    }),
  body("address").trim().notEmpty().withMessage("Address is required").isString().withMessage("Address must be text"),
];

export const validatePatient = [
  ...patientValidationRules(),
  handleValidationErrors,
];

export const validatePatientCreate = [
  ...patientValidationRules({ requireEmail: true }),
  handleValidationErrors,
];

// =========================
// Record validation
// =========================
export const validateRecord = [
  body("title").trim().notEmpty().withMessage("Record title is required"),
  body("description").optional({ checkFalsy: true }).isString().withMessage("Description must be text"),
  handleValidationErrors,
];

// =========================
// Appointment validation
// =========================
export const validateAppointmentCreate = [
  body("patientId").notEmpty().withMessage("Patient ID is required"),
  body("appointmentDate").notEmpty().withMessage("Date is required").isISO8601().withMessage("Invalid date format"),
  body("timeSlot").notEmpty().withMessage("Time is required"),
  body("appointmentType").notEmpty().withMessage("Appointment type is required"),
  body("dentistId").optional({ checkFalsy: true }).isString(),
  handleValidationErrors,
];

export const validateAppointmentUpdate = [
  body("patientId").optional().notEmpty().withMessage("Patient ID cannot be empty if provided"),
  body("appointmentDate").optional().isISO8601().withMessage("Invalid date format"),
  body("timeSlot").optional().notEmpty().withMessage("Time cannot be empty if provided"),
  body("appointmentType").optional().notEmpty().withMessage("Appointment type cannot be empty if provided"),
  body("dentistId").optional({ checkFalsy: true }).isString(),
  body("status").optional().isString(),
  handleValidationErrors,
];

// =========================
// Intake validation
// =========================
export const validatePublicIntake = [
  body("submissionKey").isUUID("4").withMessage("A valid submission key is required"),
  body("name").trim().notEmpty().withMessage("Name is required"),
  body("age").notEmpty().withMessage("Age is required").isInt({ min: 1, max: 150 }).withMessage("Age must be a whole number between 1 and 150"),
  validateDateOfBirth(),
  body("email")
    .trim()
    .notEmpty()
    .withMessage("Email is required")
    .bail()
    .isEmail()
    .withMessage("Invalid email address")
    .normalizeEmail(),
  body("gender").optional({ checkFalsy: true }).isIn(["male", "female", "other", "Not specified"]).withMessage("Gender must be male, female, other, or Not specified"),
  body("occupation").optional({ checkFalsy: true }).isString().isLength({ max: 120 }).withMessage("Occupation must be 120 characters or fewer"),
  body("phone")
    .trim()
    .notEmpty()
    .withMessage("Phone number is required")
    .bail()
    .custom((value) => {
      if (!isValidInternationalPhoneNumber(value)) {
        throw new Error(
          "Enter a valid international phone number in +country-code format",
        );
      }
      return true;
    }),
  body("address").trim().notEmpty().withMessage("Address is required").isString().withMessage("Address must be text"),
  body("preferredDate").optional({ checkFalsy: true }).isISO8601().withMessage("Invalid date format"),
  body("preferredTime").optional({ checkFalsy: true }).isString(),
  handleValidationErrors,
];

// =========================
// Billing validation
// =========================
export const validatePaystackInitialization = [
  body("interval").optional().isIn(["monthly", "annually"]).withMessage("Interval must be monthly or annually"),
  body("plan").optional().isIn(["PRO", "ENTERPRISE"]).withMessage("Plan must be PRO or ENTERPRISE"),
  handleValidationErrors,
];

export const validatePaystackVerify = [
  query("reference").optional({ checkFalsy: true }).isString().withMessage("Reference must be a string"),
  body("reference").optional({ checkFalsy: true }).isString().withMessage("Reference must be a string"),
  handleValidationErrors,
];

// =========================
// Invoice validation
// =========================
export const validateInvoice = [
  body("patientId").notEmpty().withMessage("Patient ID is required"),
  body("items").isArray({ min: 1 }).withMessage("Invoice must have at least one item"),
  body("items.*.description").notEmpty().withMessage("Item description is required"),
  body("items.*.quantity").isInt({ min: 1 }).withMessage("Item quantity must be at least 1"),
  body("items.*.unitPrice").isFloat({ min: 0 }).withMessage("Item unit price cannot be negative"),
  body("dueDate").optional({ checkFalsy: true }).isISO8601().withMessage("Invalid date format"),
  handleValidationErrors,
];
