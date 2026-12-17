import express from "express";
import userController from "../controllers/userController.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { authLimiter } from "../middleware/rateLimiters.js";
import { USER_ROLES } from "../constants/enums.js";
import {
  inviteUserSchema,
  acceptInviteSchema,
  updateUserSchema,
  updateMeSchema,
} from "../validators/user.validators.js";

const router = express.Router();

// Public invite acceptance
router.post(
  "/accept-invite",
  authLimiter,
  validate(acceptInviteSchema),
  userController.acceptInvite
);

// Self profile routes MUST come before /:userId
router.get("/me", requireAuth, userController.getMe);
router.patch("/me", requireAuth, validate(updateMeSchema), userController.updateMe);

// Admin & Project Manager team management
router.get(
  "/",
  requireAuth,
  requireRole(USER_ROLES.COMPANY_ADMIN, USER_ROLES.PROJECT_MANAGER),
  userController.listUsers
);
router.post(
  "/invite",
  requireAuth,
  requireRole(USER_ROLES.COMPANY_ADMIN, USER_ROLES.PROJECT_MANAGER),
  validate(inviteUserSchema),
  userController.inviteUser
);
router.post(
  "/:userId/resend-invite",
  requireAuth,
  requireRole(USER_ROLES.COMPANY_ADMIN, USER_ROLES.PROJECT_MANAGER),
  userController.resendInvite
);
router.patch(
  "/:userId",
  requireAuth,
  requireRole(USER_ROLES.COMPANY_ADMIN),
  validate(updateUserSchema),
  userController.updateUser
);
router.delete(
  "/:userId",
  requireAuth,
  requireRole(USER_ROLES.COMPANY_ADMIN),
  userController.deactivateUser
);

export default router;
