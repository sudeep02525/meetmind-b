import mongoose from "mongoose";
import { Meeting, Insight, Task, Project, ProjectMember } from "../models/index.js";
import { USER_ROLES, MEETING_STATUSES, DECISION_STATUSES } from "../constants/enums.js";
import { escapeRegex } from "../utils/crypto.js";
import { ApiError } from "../utils/ApiError.js";

async function searchMemory({ user, q, projectId }) {
  const term = String(q || "").trim();
  if (term.length < 2) {
    return { meetings: [], decisions: [], tasks: [] };
  }

  let scopedProjectIds;
  if (projectId) {
    if (!mongoose.Types.ObjectId.isValid(projectId)) {
      throw ApiError.notFound("Project not found.");
    }
    const project = await Project.findOne({
      _id: projectId,
      companyId: user.companyId,
    }).lean();
    if (!project) throw ApiError.notFound("Project not found.");

    if (user.role !== USER_ROLES.COMPANY_ADMIN) {
      const mem = await ProjectMember.findOne({
        projectId: project._id,
        userId: user._id,
      }).lean();
      if (!mem) throw ApiError.projectAccessDenied();
    }
    scopedProjectIds = [project._id];
  } else if (user.role === USER_ROLES.COMPANY_ADMIN) {
    const all = await Project.find({ companyId: user.companyId }).select("_id").lean();
    scopedProjectIds = all.map((p) => p._id);
  } else {
    const mems = await ProjectMember.find({ userId: user._id }).select("projectId").lean();
    scopedProjectIds = mems.map((m) => m.projectId);
  }

  const rx = new RegExp(escapeRegex(term), "i");

  const [meetingsDocs, approvedMeetings, tasksDocs] = await Promise.all([
    Meeting.find({
      companyId: user.companyId,
      projectId: { $in: scopedProjectIds },
      status: MEETING_STATUSES.APPROVED,
      $or: [{ title: rx }, { agenda: rx }],
    })
      .sort({ meetingDate: -1 })
      .limit(8)
      .select("_id title meetingDate projectId")
      .lean(),
    Meeting.find({
      companyId: user.companyId,
      projectId: { $in: scopedProjectIds },
      status: MEETING_STATUSES.APPROVED,
    })
      .select("_id title")
      .lean(),
    Task.find({
      companyId: user.companyId,
      projectId: { $in: scopedProjectIds },
      $or: [{ title: rx }, { code: rx }, { description: rx }],
    })
      .sort({ updatedAt: -1 })
      .limit(8)
      .populate("projectId", "name key")
      .lean(),
  ]);

  const approvedIds = approvedMeetings.map((m) => m._id);
  const insights = approvedIds.length
    ? await Insight.find({
        companyId: user.companyId,
        meetingId: { $in: approvedIds },
        "decisions.text": rx,
      })
        .select("meetingId decisions")
        .lean()
    : [];

  const decisions = [];
  for (const ins of insights) {
    for (const d of ins.decisions || []) {
      if (d.status === DECISION_STATUSES.CONFIRMED && rx.test(d.text)) {
        decisions.push({
          _id: String(d._id),
          text: d.text,
          meetingId: String(ins.meetingId),
        });
      }
      if (decisions.length >= 8) break;
    }
    if (decisions.length >= 8) break;
  }

  return {
    meetings: meetingsDocs.map((m) => ({
      _id: String(m._id),
      title: m.title,
      meetingDate: m.meetingDate,
      projectId: String(m.projectId),
    })),
    decisions,
    tasks: tasksDocs.map((t) => ({
      _id: String(t._id),
      code: t.code,
      title: t.title,
      status: t.status,
      projectId: t.projectId?._id ? String(t.projectId._id) : String(t.projectId),
      project: t.projectId?._id
        ? {
            _id: String(t.projectId._id),
            name: t.projectId.name,
            key: t.projectId.key,
          }
        : null,
    })),
  };
}

export { searchMemory };
export default { searchMemory };
