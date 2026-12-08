const companyService = require("../services/companyService");
const authService = require("../services/authService");
const { sendSuccess } = require("../utils/apiResponse");

async function getMyCompany(req, res) {
  return sendSuccess(res, 200, "Company fetched.", {
    company: authService.sanitizeCompany(req.company),
  });
}

async function updateMyCompany(req, res) {
  const data = await companyService.updateMyCompany({
    companyId: req.user.companyId,
    updates: req.body,
  });
  return sendSuccess(res, 200, "Company settings updated.", data);
}

async function getCompanyDashboard(req, res) {
  const data = await companyService.getCompanyDashboard({
    companyId: req.user.companyId,
  });
  return sendSuccess(res, 200, "Company dashboard fetched.", data);
}

module.exports = {
  getMyCompany,
  updateMyCompany,
  getCompanyDashboard,
};
