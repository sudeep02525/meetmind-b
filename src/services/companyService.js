import { Company, User, Project, ProjectMember, Meeting, Task } from "../models/index.js";
import {
  USER_STATUSES,
  PROJECT_STATUSES,
  MEETING_STATUSES,
  TASK_STATUSES,
  isCompanyManager,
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

async function getCompanyDashboard({ companyId, user = null }) {
  const now = new Date();
  const isLeader = !user || isCompanyManager(user);

  let scopedProjectIds = null;
  if (!isLeader) {
    const memberships = await ProjectMember.find({ userId: user._id })
      .select("projectId")
      .lean();
    scopedProjectIds = memberships.map((m) => m.projectId);
  }

  const projectFilter = {
    companyId,
    status: PROJECT_STATUSES.ACTIVE,
    ...(scopedProjectIds ? { _id: { $in: scopedProjectIds } } : {}),
  };
  const meetingFilter = {
    companyId,
    ...(scopedProjectIds ? { projectId: { $in: scopedProjectIds } } : {}),
  };
  const taskFilter = {
    companyId,
    ...(scopedProjectIds ? { projectId: { $in: scopedProjectIds } } : {}),
  };

  const [
    employeesCount,
    activeProjects,
    meetingsCount,
    approvedMeetingsCount,
    openTasksCount,
    completedTasksCount,
    overdueTasksCount,
    needsReviewMeetings,
    recentMeetingsDocs,
    meetingsByProjectAgg,
    openTasksByProjectAgg,
    taskStatusAgg,
    employeeTasksAgg,
  ] = await Promise.all([
    User.countDocuments({ companyId, status: { $ne: USER_STATUSES.INACTIVE } }),
    Project.find(projectFilter).select("_id name key").lean(),
    Meeting.countDocuments(meetingFilter),
    Meeting.countDocuments({ ...meetingFilter, status: MEETING_STATUSES.APPROVED }),
    Task.countDocuments({ ...taskFilter, status: { $ne: TASK_STATUSES.DONE } }),
    Task.countDocuments({ ...taskFilter, status: TASK_STATUSES.DONE }),
    Task.countDocuments({
      ...taskFilter,
      status: { $ne: TASK_STATUSES.DONE },
      dueDate: { $ne: null, $lt: now },
    }),
    Meeting.find({
      ...meetingFilter,
      status: { $in: [MEETING_STATUSES.DRAFT_READY, MEETING_STATUSES.IN_REVIEW] },
    })
      .sort({ updatedAt: -1 })
      .limit(10)
      .populate("projectId", "name key")
      .lean(),
    Meeting.find(meetingFilter)
      .sort({ meetingDate: -1, createdAt: -1 })
      .limit(8)
      .populate("projectId", "name key")
      .lean(),
    Meeting.aggregate([
      { $match: meetingFilter },
      {
        $group: {
          _id: "$projectId",
          totalMeetings: { $sum: 1 },
          approvedMeetings: {
            $sum: { $cond: [{ $eq: ["$status", MEETING_STATUSES.APPROVED] }, 1, 0] },
          },
          draftMeetings: {
            $sum: {
              $cond: [
                {
                  $in: [
                    "$status",
                    [MEETING_STATUSES.DRAFT_READY, MEETING_STATUSES.IN_REVIEW],
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },
    ]),
    Task.aggregate([
      { $match: { ...taskFilter, status: { $ne: TASK_STATUSES.DONE } } },
      { $group: { _id: "$projectId", openTasks: { $sum: 1 } } },
    ]),
    Task.aggregate([
      { $match: taskFilter },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    Task.aggregate([
      { $match: { ...taskFilter, assigneeId: { $ne: null } } },
      {
        $group: {
          _id: "$assigneeId",
          totalAssigned: { $sum: 1 },
          completedTasks: {
            $sum: { $cond: [{ $eq: ["$status", TASK_STATUSES.DONE] }, 1, 0] },
          },
          openTasks: {
            $sum: { $cond: [{ $ne: ["$status", TASK_STATUSES.DONE] }, 1, 0] },
          },
          overdueTasks: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $ne: ["$status", TASK_STATUSES.DONE] },
                    { $ne: ["$dueDate", null] },
                    { $lt: ["$dueDate", now] },
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },
      { $sort: { totalAssigned: -1, completedTasks: -1 } },
      { $limit: 10 },
    ]),
  ]);

  const projectsCount = activeProjects.length;
  const recentIds = recentMeetingsDocs.map((m) => m._id);
  const assigneeIds = employeeTasksAgg.map((e) => e._id);

  const [taskCountsAgg, assigneeUsers] = await Promise.all([
    Task.aggregate([
      { $match: { companyId, meetingId: { $in: recentIds } } },
      { $group: { _id: "$meetingId", count: { $sum: 1 } } },
    ]),
    User.find({ _id: { $in: assigneeIds }, companyId })
      .select("name avatarUrl role")
      .lean(),
  ]);

  const taskCountMap = new Map(taskCountsAgg.map((t) => [String(t._id), t.count]));
  const meetingAggMap = new Map(meetingsByProjectAgg.map((m) => [String(m._id), m]));
  const openTasksProjectMap = new Map(
    openTasksByProjectAgg.map((t) => [String(t._id), t.openTasks])
  );
  const userMap = new Map(assigneeUsers.map((u) => [String(u._id), u]));

  const meetingsByProject = activeProjects
    .map((p) => {
      const pid = String(p._id);
      const mAgg = meetingAggMap.get(pid);
      return {
        projectId: pid,
        name: p.name,
        key: p.key,
        totalMeetings: mAgg?.totalMeetings || 0,
        approvedMeetings: mAgg?.approvedMeetings || 0,
        draftMeetings: mAgg?.draftMeetings || 0,
        openTasks: openTasksProjectMap.get(pid) || 0,
      };
    })
    .sort((a, b) => b.totalMeetings - a.totalMeetings || b.openTasks - a.openTasks);

  const employeeTaskStats = employeeTasksAgg
    .map((row) => {
      const uid = String(row._id);
      const u = userMap.get(uid);
      if (!u) return null;
      const completionRate =
        row.totalAssigned > 0
          ? Math.round((row.completedTasks / row.totalAssigned) * 100)
          : 0;
      return {
        userId: uid,
        name: u.name,
        avatarUrl: u.avatarUrl || "",
        role: u.role,
        totalAssigned: row.totalAssigned,
        completedTasks: row.completedTasks,
        openTasks: row.openTasks,
        overdueTasks: row.overdueTasks,
        completionRate,
      };
    })
    .filter(Boolean);

  const taskBreakdown = {
    todo: 0,
    in_progress: 0,
    blocked: 0,
    done: 0,
  };
  for (const row of taskStatusAgg) {
    if (taskBreakdown[row._id] !== undefined) {
      taskBreakdown[row._id] = row.count;
    }
  }

  const mostActiveProject =
    meetingsByProject.find((p) => p.totalMeetings > 0) || meetingsByProject[0] || null;
  const topAssignee = employeeTaskStats[0] || null;
  const topPerformer =
    [...employeeTaskStats]
      .filter((e) => e.completedTasks > 0)
      .sort((a, b) => b.completedTasks - a.completedTasks || b.completionRate - a.completionRate)[0] ||
    null;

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
      approvedMeetings: approvedMeetingsCount,
      openTasks: openTasksCount,
      completedTasks: completedTasksCount,
      overdueTasks: overdueTasksCount,
    },
    employeesCount,
    meetingsCount,
    taskBreakdown,
    meetingsByProject,
    employeeTaskStats,
    highlights: {
      mostActiveProject,
      topAssignee,
      topPerformer,
    },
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
