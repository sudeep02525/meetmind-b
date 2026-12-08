const express = require("express");
const companyController = require("../controllers/companyController");
const { requireAuth, requireRole } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const { USER_ROLES } = require("../constants/enums");
const { updateCompanySchema } = require("../validators/company.validators");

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

module.exports = router;
