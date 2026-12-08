const express = require("express");
const userController = require("../controllers/userController");
const { requireAuth, requireRole } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const { authLimiter } = require("../middleware/rateLimiters");
const { USER_ROLES } = require("../constants/enums");
const {
  inviteUserSchema,
  acceptInviteSchema,
  updateUserSchema,
  updateMeSchema,
} = require("../validators/user.validators");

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

// Admin team management
router.get("/", requireAuth, requireRole(USER_ROLES.COMPANY_ADMIN), userController.listUsers);
router.post(
  "/invite",
  requireAuth,
  requireRole(USER_ROLES.COMPANY_ADMIN),
  validate(inviteUserSchema),
  userController.inviteUser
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

module.exports = router;
