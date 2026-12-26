import express from "express";
import { verifyToken } from "../middleware/verifyToken.js";
import { enforceSubscriptionState } from "../middleware/subscriptionStateGuard.js";
import {
  getAllAppointments,
  getAppointment,
  createAppointment,
  updateAppointment,
  deleteAppointment,
  getAvailableSlots,
  getPublicRescheduleSlots,
  respondToAppointment,
} from "../controllers/appointmentController.js";
import { validateAppointmentCreate, validateAppointmentUpdate } from "../middleware/validators.js";

const router = express.Router();

router.post("/respond", respondToAppointment);
router.get("/respond/available-slots", getPublicRescheduleSlots);

// All routes require authentication
router.use(verifyToken);
router.use(enforceSubscriptionState({ allowAdminReadOnly: true }));

// GET routes
router.get("/", getAllAppointments);
router.get("/available-slots", getAvailableSlots);
router.get("/:id", getAppointment);

// POST route
router.post("/", validateAppointmentCreate, createAppointment);

// PUT route
router.put("/:id", validateAppointmentUpdate, updateAppointment);

// DELETE route
router.delete("/:id", deleteAppointment);

export default router;
