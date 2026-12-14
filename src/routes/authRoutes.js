import express from "express";
import authController from "../controllers/authController.js";
import { validate } from "../middleware/validate.js";
import { requireAuth } from "../middleware/auth.js";
import { authLimiter } from "../middleware/rateLimiters.js";
import { registerCompanySchema, loginSchema } from "../validators/auth.validators.js";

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

export default router;
