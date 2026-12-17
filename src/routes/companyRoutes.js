import express from "express";
import companyController from "../controllers/companyController.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { USER_ROLES } from "../constants/enums.js";
import { updateCompanySchema } from "../validators/company.validators.js";

const router = express.Router();

router.get("/me", requireAuth, companyController.getMyCompany);
router.patch(
  "/me",
  requireAuth,
  requireRole(USER_ROLES.COMPANY_ADMIN),
  validate(updateCompanySchema),
  companyController.updateMyCompany
);
router.get(
  "/me/dashboard",
  requireAuth,
  requireRole(USER_ROLES.COMPANY_ADMIN),
  companyController.getCompanyDashboard
);

router.get(
  "/me/mom-template",
  requireAuth,
  companyController.getMomTemplate
);
router.patch(
  "/me/mom-template",
  requireAuth,
  requireRole(USER_ROLES.COMPANY_ADMIN),
  companyController.updateMomTemplate
);

export default router;
