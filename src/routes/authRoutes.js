const express = require("express");
const authController = require("../controllers/authController");
const { validate } = require("../middleware/validate");
const { requireAuth } = require("../middleware/auth");
const { authLimiter } = require("../middleware/rateLimiters");
const { registerCompanySchema, loginSchema } = require("../validators/auth.validators");

const router = express.Router();

router.post(
  "/register-company",
  authLimiter,
  validate(registerCompanySchema),
  authController.registerCompany
);
router.post("/login", authLimiter, validate(loginSchema), authController.login);
router.post("/refresh", authController.refresh);
router.post("/logout", authController.logout);
router.get("/me", requireAuth, authController.getMe);

module.exports = router;
