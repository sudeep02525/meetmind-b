import { Company, User, Project, Meeting, Task } from "../models/index.js";
import {
  USER_STATUSES,
  PROJECT_STATUSES,
  MEETING_STATUSES,
  TASK_STATUSES,
} from "../constants/enums.js";
import { ApiError } from "../utils/ApiError.js";
import { sanitizeCompany } from "./authService.js";

async function updateMyCompany({ companyId, updates }) {
  const company = await Company.findById(companyId);
  if (!company) {
    throw ApiError.notFound("Company not found.");
  }

  if (updates.name !== undefined) company.name = updates.name;
  if (updates.timezone !== undefined) company.timezone = updates.timezone;
  if (updates.logoUrl !== undefined) company.logoUrl = updates.logoUrl;

  await company.save();
  return { company: sanitizeCompany(company) };
}

async function getCompanyDashboard({ companyId }) {
  const now = new Date();

  const [
    employeesCount,
    projectsCount,
    meetingsCount,
    openTasksCount,
    overdueTasksCount,
    needsReviewMeetings,
    recentMeetingsDocs,
  ] = await Promise.all([
    User.countDocuments({ companyId, status: { $ne: USER_STATUSES.INACTIVE } }),
    Project.countDocuments({ companyId, status: PROJECT_STATUSES.ACTIVE }),
    Meeting.countDocuments({ companyId }),
    Task.countDocuments({ companyId, status: { $ne: TASK_STATUSES.DONE } }),
    Task.countDocuments({
      companyId,
      status: { $ne: TASK_STATUSES.DONE },
      dueDate: { $ne: null, $lt: now },
    }),
    Meeting.find({
      companyId,
      status: { $in: [MEETING_STATUSES.DRAFT_READY, MEETING_STATUSES.IN_REVIEW] },
    })
      .sort({ updatedAt: -1 })
      .limit(10)
      .populate("projectId", "name key")
      .lean(),
    Meeting.find({ companyId })
      .sort({ meetingDate: -1, createdAt: -1 })
      .limit(8)
      .populate("projectId", "name key")
      .lean(),
  ]);

  const recentIds = recentMeetingsDocs.map((m) => m._id);
  const taskCountsAgg = await Task.aggregate([
    { $match: { companyId, meetingId: { $in: recentIds } } },
    { $group: { _id: "$meetingId", count: { $sum: 1 } } },
  ]);
  const taskCountMap = new Map(taskCountsAgg.map((t) => [String(t._id), t.count]));

  const formatMeetingCard = (m) => ({
    _id: String(m._id),
    title: m.title,
    status: m.status,
    meetingDate: m.meetingDate,
    durationSec: m.durationSec || 0,
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
    taskCount: taskCountMap.get(String(m._id)) || 0,
    project: m.projectId
      ? {
          _id: String(m.projectId._id),
          name: m.projectId.name,
          key: m.projectId.key,
        }
      : null,
  });

  const needsReview = needsReviewMeetings.map(formatMeetingCard);
  const recentMeetings = recentMeetingsDocs.map(formatMeetingCard);

  return {
    counts: {
      employees: employeesCount,
      projects: projectsCount,
      meetings: meetingsCount,
      openTasks: openTasksCount,
      overdueTasks: overdueTasksCount,
    },
    employeesCount,
    meetingsCount,
    needsReview,
    pendingReviewMeetings: needsReview,
    recentMeetings,
  };
}


const MOM_TEMPLATE_DEFAULTS = {
  headerText: "",
  footerText: "",
  headerImageUrl: "",
  footerImageUrl: "",
  showEvidence: true,
  showConsent: true,
};

function sanitizeTemplateImage(value) {
  if (value === undefined) return undefined;
  const trimmed = String(value || "").trim();
  if (!trimmed) return "";
  if (
    !trimmed.startsWith("data:image/") &&
    !trimmed.startsWith("http://") &&
    !trimmed.startsWith("https://")
  ) {
    throw ApiError.badRequest("Header/footer image must be a valid image file or URL.");
  }
  if (trimmed.length > 2 * 1024 * 1024) {
    throw ApiError.badRequest("Header/footer image is too large (max ~1.5 MB).");
  }
  return trimmed;
}

function normalizeMomTemplate(company) {
  const saved = company?.momTemplate || {};
  return {
    headerText: saved.headerText || MOM_TEMPLATE_DEFAULTS.headerText,
    footerText: saved.footerText || MOM_TEMPLATE_DEFAULTS.footerText,
    headerImageUrl: saved.headerImageUrl || MOM_TEMPLATE_DEFAULTS.headerImageUrl,
    footerImageUrl: saved.footerImageUrl || MOM_TEMPLATE_DEFAULTS.footerImageUrl,
    showEvidence:
      saved.showEvidence === undefined ? true : Boolean(saved.showEvidence),
    showConsent:
      saved.showConsent === undefined ? true : Boolean(saved.showConsent),
    updatedAt: saved.updatedAt || null,
  };
}

async function getMomTemplate({ companyId }) {
  const company = await Company.findById(companyId).lean();
  if (!company) throw ApiError.notFound("Company not found.");
  return { template: normalizeMomTemplate(company) };
}

async function updateMomTemplate({ companyId, payload, user }) {
  const company = await Company.findById(companyId);
  if (!company) throw ApiError.notFound("Company not found.");

  const current = company.momTemplate || {};
  const nextHeaderImg = sanitizeTemplateImage(payload.headerImageUrl);
  const nextFooterImg = sanitizeTemplateImage(payload.footerImageUrl);

  company.momTemplate = {
    headerText:
      payload.headerText === undefined
        ? current.headerText || ""
        : String(payload.headerText).trim(),
    footerText:
      payload.footerText === undefined
        ? current.footerText || ""
        : String(payload.footerText).trim(),
    headerImageUrl:
      nextHeaderImg === undefined ? current.headerImageUrl || "" : nextHeaderImg,
    footerImageUrl:
      nextFooterImg === undefined ? current.footerImageUrl || "" : nextFooterImg,
    showEvidence:
      payload.showEvidence === undefined
        ? current.showEvidence !== false
        : Boolean(payload.showEvidence),
    showConsent:
      payload.showConsent === undefined
        ? current.showConsent !== false
        : Boolean(payload.showConsent),
    updatedBy: user?._id || null,
    updatedAt: new Date(),
  };
  await company.save();

  return { template: normalizeMomTemplate(company) };
}

export { getMomTemplate, updateMomTemplate, normalizeMomTemplate };

export {
  updateMyCompany,
  getCompanyDashboard,
};
export default {
  updateMyCompany,
  getCompanyDashboard,
  getMomTemplate,
  updateMomTemplate,
  normalizeMomTemplate,
};
