import assert from "node:assert/strict";
import test from "node:test";
import {
  validatePublicIntake,
  validatePatient,
  validatePatientCreate,
} from "../src/middleware/validators.js";
import {
  isValidInternationalPhoneNumber,
} from "../src/utils/contactValidation.js";

const runValidation = async (middlewareStack, body) => {
  const req = { body };
  const res = {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.payload = payload;
      return this;
    },
  };
  let nextCalled = false;

  for (const middleware of middlewareStack) {
    await middleware(req, res, () => {
      nextCalled = true;
    });
    if (res.statusCode >= 400) break;
  }

  return { res, nextCalled };
};

test("phone validation requires valid international E.164 numbers", () => {
  assert.equal(isValidInternationalPhoneNumber("+2348031234567"), true);
  assert.equal(isValidInternationalPhoneNumber("08031234567"), false);
  assert.equal(isValidInternationalPhoneNumber("000"), false);
  assert.equal(isValidInternationalPhoneNumber("0000000000"), false);
  assert.equal(isValidInternationalPhoneNumber("+1 (202) 555-0101"), false);
});

test("new patient creation requires a valid email while patient updates may omit it", async () => {
  const patient = {
    name: "Test Patient",
    age: "25",
    phone: "+2348031234567",
    address: "123 Main Street",
  };

  const createResult = await runValidation(validatePatientCreate, patient);
  assert.equal(createResult.res.statusCode, 400);
  assert.match(createResult.res.payload.message, /Email is required/);

  const invalidEmailResult = await runValidation(validatePatientCreate, {
    ...patient,
    email: "not-an-email",
  });
  assert.equal(invalidEmailResult.res.statusCode, 400);
  assert.match(invalidEmailResult.res.payload.message, /Invalid email address/);

  const updateResult = await runValidation(validatePatient, {
    ...patient,
    phone: "+2348031234567",
  });
  assert.equal(updateResult.res.statusCode, 200);
  assert.equal(updateResult.nextCalled, true);

  const localNumberUpdate = await runValidation(validatePatient, {
    ...patient,
    phone: "08031234567",
  });
  assert.equal(localNumberUpdate.res.statusCode, 400);
});

test("patient creation and public intake reject ages below one year", async () => {
  const patient = {
    name: "Test Patient",
    age: "0",
    email: "patient@example.com",
    phone: "+2348031234567",
    address: "123 Main Street",
  };
  const patientResult = await runValidation(validatePatientCreate, patient);
  assert.equal(patientResult.res.statusCode, 400);
  assert.match(patientResult.res.payload.message, /age must be a whole number between 1 and 150/i);

  const intakeResult = await runValidation(validatePublicIntake, {
    ...patient,
    submissionKey: "31ed315d-d3f5-4a2e-a82d-35a8034527ea",
  });
  assert.equal(intakeResult.res.statusCode, 400);
  assert.match(intakeResult.res.payload.message, /age must be a whole number between 1 and 150/i);
});

test("patient age validation accepts 150 and rejects ages above 150", async () => {
  const patient = {
    name: "Test Patient",
    age: "150",
    email: "patient@example.com",
    phone: "+2348031234567",
    address: "123 Main Street",
  };
  const validInputs = [
    validatePatientCreate,
    validatePatient,
    validatePublicIntake,
  ];

  for (const validation of validInputs) {
    const body = validation === validatePublicIntake
      ? { ...patient, submissionKey: "31ed315d-d3f5-4a2e-a82d-35a8034527ea" }
      : patient;
    const result = await runValidation(validation, body);
    assert.equal(result.res.statusCode, 200);
  }

  const tooOldPatient = { ...patient, age: "151" };
  const invalidInputs = [
    [validatePatientCreate, tooOldPatient],
    [validatePatient, tooOldPatient],
    [
      validatePublicIntake,
      {
        ...tooOldPatient,
        submissionKey: "31ed315d-d3f5-4a2e-a82d-35a8034527ea",
      },
    ],
  ];

  for (const [validation, body] of invalidInputs) {
    const result = await runValidation(validation, body);
    assert.equal(result.res.statusCode, 400);
    assert.match(
      result.res.payload.message,
      /age must be a whole number between 1 and 150/i,
    );
  }
});

test("patient creation, updates, and public intake reject invalid DOB ages", async () => {
  const toDateInputValue = (date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const patient = {
    name: "Test Patient",
    age: "25",
    email: "patient@example.com",
    phone: "+2348031234567",
    address: "123 Main Street",
  };
  const validations = [
    validatePatientCreate,
    validatePatient,
    validatePublicIntake,
  ];

  for (const [dateOfBirth, message] of [
    [toDateInputValue(tomorrow), /date of birth cannot be in the future/i],
    [toDateInputValue(yesterday), /patient must be at least 1 year old/i],
  ]) {
    for (const [index, validation] of validations.entries()) {
      const result = await runValidation(validation, {
        ...patient,
        dateOfBirth,
        ...(index === 2
          ? { submissionKey: "31ed315d-d3f5-4a2e-a82d-35a8034527ea" }
          : {}),
      });

      assert.equal(result.res.statusCode, 400);
      assert.match(result.res.payload.message, message);
    }
  }
});

test("new patient creation rejects a phone number like 000", async () => {
  const result = await runValidation(validatePatientCreate, {
    name: "Test Patient",
    age: "25",
    email: "patient@example.com",
    phone: "000",
    address: "123 Main Street",
  });

  assert.equal(result.res.statusCode, 400);
  assert.match(result.res.payload.message, /valid international phone number/i);
});

test("new patient creation requires a normalized international phone number", async () => {
  const result = await runValidation(validatePatientCreate, {
    name: "Test Patient",
    age: "25",
    email: "patient@example.com",
    phone: "08031234567",
    address: "123 Main Street",
  });

  assert.equal(result.res.statusCode, 400);
  assert.match(result.res.payload.message, /international phone number/i);
});

test("public intake requires a normalized international phone number", async () => {
  const intake = {
    submissionKey: "31ed315d-d3f5-4a2e-a82d-35a8034527ea",
    name: "Test Patient",
    age: "25",
    email: "patient@example.com",
    phone: "08031234567",
    address: "123 Main Street",
  };
  const result = await runValidation(validatePublicIntake, intake);

  assert.equal(result.res.statusCode, 400);
  assert.match(result.res.payload.message, /international phone number/i);
});

test("public intake requires a valid email address", async () => {
  const intake = {
    submissionKey: "31ed315d-d3f5-4a2e-a82d-35a8034527ea",
    name: "Test Patient",
    age: "25",
    phone: "+2348031234567",
    address: "123 Main Street",
  };
  const result = await runValidation(validatePublicIntake, intake);

  assert.equal(result.res.statusCode, 400);
  assert.match(result.res.payload.message, /Email is required/i);
});
