import companyService from "../services/companyService.js";
import authService from "../services/authService.js";
import { sendSuccess } from "../utils/apiResponse.js";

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
    user: req.user,
  });
  return sendSuccess(res, 200, "Company dashboard fetched.", data);
}


async function getMomTemplate(req, res) {
  const data = await companyService.getMomTemplate({ companyId: req.user.companyId });
  return sendSuccess(res, 200, "MOM template fetched.", data);
}

async function updateMomTemplate(req, res) {
  const data = await companyService.updateMomTemplate({
    companyId: req.user.companyId,
    payload: req.body || {},
    user: req.user,
  });
  return sendSuccess(res, 200, "MOM template saved.", data);
}

export {
  getMyCompany,
  updateMyCompany,
  getCompanyDashboard,
  getMomTemplate,
  updateMomTemplate,
};
export default {
  getMomTemplate,
  updateMomTemplate,
  getMyCompany,
  updateMyCompany,
  getCompanyDashboard,
};
