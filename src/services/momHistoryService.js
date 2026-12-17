import { Meeting } from "../models/Meeting.js";
import { Insight } from "../models/Insight.js";
import { ProjectMember } from "../models/ProjectMember.js";
import { Project } from "../models/Project.js";
import { USER_ROLES, MEETING_STATUSES, isCompanyManager } from "../constants/enums.js";
import { buildPagination, buildMeta } from "../utils/apiResponse.js";

/**
 * MOM history — "Generated MOMs" for the member panel.
 * A member sees every meeting of their projects whose minutes were generated,
 * with the counts a person actually scans for (decisions, open questions,
 * action items) and a direct link to the JSON + PDF.
 */

async function accessibleProjectIds(user) {
  if (isCompanyManager(user)) {
    const projects = await Project.find({ companyId: user.companyId })
      .select("_id")
      .lean();
    return projects.map((project) => project._id);
  }

  const memberships = await ProjectMember.find({ userId: user._id })
    .select("projectId")
    .lean();
  return memberships.map((membership) => membership.projectId);
}

async function listMomHistory({ user, query = {} }) {
  const projectIds = await accessibleProjectIds(user);
  if (!projectIds.length) {
    return { items: [], meta: buildMeta(1, 20, 0) };
  }

  const { page, limit, skip } = buildPagination(query);

  const filter = {
    companyId: user.companyId,
    projectId: { $in: projectIds },
    insightsReady: true,
  };

  if (query.projectId && projectIds.some((id) => String(id) === String(query.projectId))) {
    filter.projectId = query.projectId;
  }
  if (query.status && Object.values(MEETING_STATUSES).includes(query.status)) {
    filter.status = query.status;
  }
  if (query.search) {
    filter.title = { $regex: String(query.search).trim(), $options: "i" };
  }

  const [total, meetings] = await Promise.all([
    Meeting.countDocuments(filter),
    Meeting.find(filter)
      .select("title projectId meetingDate status durationSec approvedAt createdAt")
      .sort({ meetingDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  ]);

  const meetingIds = meetings.map((meeting) => meeting._id);
  const [insights, projects] = await Promise.all([
    meetingIds.length
      ? Insight.find({ meetingId: { $in: meetingIds } })
          .select("meetingId summary decisions openQuestions actionItems")
          .lean()
      : [],
    Project.find({ _id: { $in: meetings.map((meeting) => meeting.projectId) } })
      .select("name key")
      .lean(),
  ]);

  const insightByMeeting = new Map(
    insights.map((insight) => [String(insight.meetingId), insight])
  );
  const projectById = new Map(projects.map((project) => [String(project._id), project]));

  const items = meetings.map((meeting) => {
    const insight = insightByMeeting.get(String(meeting._id));
    const project = projectById.get(String(meeting.projectId));
    const decisions = insight?.decisions || [];
    const actionItems = insight?.actionItems || [];

    return {
      meetingId: String(meeting._id),
      title: meeting.title,
      project: project ? { _id: String(project._id), name: project.name, key: project.key } : null,
      meetingDate: meeting.meetingDate,
      durationSec: meeting.durationSec || 0,
      status: meeting.status,
      isApproved: meeting.status === MEETING_STATUSES.APPROVED,
      approvedAt: meeting.approvedAt || null,
      summary: insight?.summary || "",
      counts: {
        decisions: decisions.length,
        confirmedDecisions: decisions.filter((d) => d.status === "confirmed").length,
        openQuestions: (insight?.openQuestions || []).length,
        actionItems: actionItems.length,
        approvedActionItems: actionItems.filter((a) => a.status === "approved").length,
      },
      momUrl: `/api/v1/meetings/${meeting._id}/mom`,
      momPdfUrl: `/api/v1/meetings/${meeting._id}/mom.pdf`,
    };
  });

  return { items, meta: buildMeta(page, limit, total) };
}

export { listMomHistory, accessibleProjectIds };
export default { listMomHistory, accessibleProjectIds };
