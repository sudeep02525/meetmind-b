import mongoose from "mongoose";
import {
  Project,
  ProjectMember,
  User,
  Meeting,
  Insight,
  Task,
} from "../models/index.js";
import {
  USER_ROLES,
  USER_STATUSES,
  PROJECT_ROLES,
  PROJECT_STATUSES,
  MEETING_STATUSES,
  DECISION_STATUSES,
  TASK_STATUSES,
} from "../constants/enums.js";
import { ApiError } from "../utils/ApiError.js";
import { buildPagination, buildMeta } from "../utils/apiResponse.js";
import { escapeRegex } from "../utils/crypto.js";
import { projectReport } from "./reportService.js";

async function listProjects({ user, query }) {
  const { page, limit, skip } = buildPagination(query);
  const filter = { companyId: user.companyId };

  if (query.status && Object.values(PROJECT_STATUSES).includes(query.status)) {
    filter.status = query.status;
  }

  if (query.search && query.search.trim()) {
    const rx = new RegExp(escapeRegex(query.search.trim()), "i");
    filter.$or = [{ name: rx }, { key: rx }];
  }

  const userMemberships = await ProjectMember.find({ userId: user._id })
    .select("projectId role")
    .lean();
  const myRoleMap = new Map(userMemberships.map((m) => [String(m.projectId), m.role]));

  if (user.role !== USER_ROLES.COMPANY_ADMIN) {
    filter._id = { $in: userMemberships.map((m) => m.projectId) };
  }

  const [projects, total] = await Promise.all([
    Project.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Project.countDocuments(filter),
  ]);

  const projectIds = projects.map((p) => p._id);

  const [memberships, openTasksAgg] = await Promise.all([
    ProjectMember.find({ projectId: { $in: projectIds } })
      .populate("userId", "name email avatarUrl")
      .lean(),
    Task.aggregate([
      {
        $match: {
          companyId: user.companyId,
          projectId: { $in: projectIds },
          status: { $ne: TASK_STATUSES.DONE },
        },
      },
      { $group: { _id: "$projectId", count: { $sum: 1 } } },
    ]),
  ]);

  const openTaskMap = new Map(openTasksAgg.map((t) => [String(t._id), t.count]));
  const membersByProject = new Map();
  for (const m of memberships) {
    const pid = String(m.projectId);
    if (!membersByProject.has(pid)) membersByProject.set(pid, []);
    if (m.userId) {
      membersByProject.get(pid).push({
        _id: String(m.userId._id),
        userId: String(m.userId._id),
        name: m.userId.name,
        avatarUrl: m.userId.avatarUrl || "",
        role: m.role,
      });
    }
  }

  const items = projects.map((p) => {
    const pid = String(p._id);
    const allMembers = membersByProject.get(pid) || [];
    const openTasks = openTaskMap.get(pid) || 0;
    const myRole =
      user.role === USER_ROLES.COMPANY_ADMIN
        ? PROJECT_ROLES.MANAGER
        : myRoleMap.get(pid) || PROJECT_ROLES.MEMBER;

    return {
      _id: pid,
      companyId: String(p.companyId),
      name: p.name,
      key: p.key,
      description: p.description || "",
      status: p.status,
      myRole,
      memberCount: allMembers.length,
      previewMembers: allMembers.slice(0, 5),
      members: allMembers.slice(0, 5),
      openTaskCount: openTasks,
      counts: { openTasks },
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    };
  });

  return {
    items,
    meta: buildMeta(page, limit, total),
  };
}

async function createProject({ user, name, key, description }) {
  const upperKey = key.toUpperCase();
  const existing = await Project.findOne({
    companyId: user.companyId,
    key: upperKey,
  }).lean();

  if (existing) {
    throw ApiError.duplicate("Project key is already in use.", [
      { field: "key", message: `Project key '${upperKey}' already exists.` },
    ]);
  }

  const project = await Project.create({
    companyId: user.companyId,
    name,
    key: upperKey,
    description: description || "",
    createdBy: user._id,
  });

  await ProjectMember.create({
    projectId: project._id,
    userId: user._id,
    role: PROJECT_ROLES.MANAGER,
    addedBy: user._id,
  });

  return {
    project: {
      _id: String(project._id),
      companyId: String(project.companyId),
      name: project.name,
      key: project.key,
      description: project.description,
      status: project.status,
      myRole: PROJECT_ROLES.MANAGER,
      createdAt: project.createdAt,
    },
  };
}

async function getProjectDetail({ project, projectRole }) {
  const now = new Date();
  const [openTasks, overdueTasks, meetingsCount] = await Promise.all([
    Task.countDocuments({ projectId: project._id, status: { $ne: TASK_STATUSES.DONE } }),
    Task.countDocuments({
      projectId: project._id,
      status: { $ne: TASK_STATUSES.DONE },
      dueDate: { $ne: null, $lt: now },
    }),
    Meeting.countDocuments({ projectId: project._id }),
  ]);

  return {
    project: {
      _id: String(project._id),
      companyId: String(project.companyId),
      name: project.name,
      key: project.key,
      description: project.description || "",
      status: project.status,
      myRole: projectRole,
      counts: {
        openTasks,
        overdueTasks,
        meetingsCount,
        meetings: meetingsCount,
      },
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    },
  };
}

async function updateProject({ projectId, companyId, updates }) {
  const project = await Project.findOne({ _id: projectId, companyId });
  if (!project) {
    throw ApiError.notFound("Project not found.");
  }

  if (updates.name !== undefined) project.name = updates.name;
  if (updates.description !== undefined) project.description = updates.description;
  if (updates.status !== undefined) project.status = updates.status;

  await project.save();
  return {
    project: {
      _id: String(project._id),
      companyId: String(project.companyId),
      name: project.name,
      key: project.key,
      description: project.description,
      status: project.status,
    },
  };
}

async function archiveProject({ projectId, companyId }) {
  const project = await Project.findOne({ _id: projectId, companyId });
  if (!project) {
    throw ApiError.notFound("Project not found.");
  }

  const meetingCount = await Meeting.countDocuments({ projectId: project._id });
  if (meetingCount > 0) {
    throw ApiError.invalidState(
      `Cannot archive project because it still has ${meetingCount} meeting(s). Delete the meetings first.`
    );
  }

  project.status = PROJECT_STATUSES.ARCHIVED;
  await project.save();

  return {
    project: {
      _id: String(project._id),
      status: project.status,
    },
  };
}

async function listProjectMembers({ projectId, companyId }) {
  const [memberships, openTasksAgg] = await Promise.all([
    ProjectMember.find({ projectId })
      .populate("userId", "name email avatarUrl role status")
      .sort({ createdAt: 1 })
      .lean(),
    Task.aggregate([
      {
        $match: {
          companyId,
          projectId,
          status: { $ne: TASK_STATUSES.DONE },
        },
      },
      { $group: { _id: "$assigneeId", count: { $sum: 1 } } },
    ]),
  ]);

  const openTaskMap = new Map(openTasksAgg.map((t) => [String(t._id), t.count]));

  const items = memberships
    .filter((m) => m.userId && m.userId.status !== USER_STATUSES.INACTIVE)
    .map((m) => ({
      _id: String(m.userId._id),
      membershipId: String(m._id),
      userId: String(m.userId._id),
      role: m.role,
      name: m.userId.name,
      email: m.userId.email,
      avatarUrl: m.userId.avatarUrl || "",
      user: {
        _id: String(m.userId._id),
        name: m.userId.name,
        email: m.userId.email,
        avatarUrl: m.userId.avatarUrl || "",
      },
      openTaskCount: openTaskMap.get(String(m.userId._id)) || 0,
      createdAt: m.createdAt,
    }));

  return { items };
}

async function addProjectMember({ projectId, companyId, actorId, userId, role }) {
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    throw ApiError.notFound("Employee not found.");
  }

  const targetUser = await User.findOne({ _id: userId, companyId }).lean();
  if (!targetUser) {
    throw ApiError.notFound("Employee not found.");
  }
  if (targetUser.status === USER_STATUSES.INACTIVE) {
    throw ApiError.invalidState("Cannot add an inactive user to a project.");
  }

  const existing = await ProjectMember.findOne({ projectId, userId: targetUser._id });
  if (existing) {
    throw ApiError.duplicate("User is already a member of this project.");
  }

  const membership = await ProjectMember.create({
    projectId,
    userId: targetUser._id,
    role: role || PROJECT_ROLES.MEMBER,
    addedBy: actorId,
  });

  return {
    member: {
      _id: String(targetUser._id),
      userId: String(targetUser._id),
      role: membership.role,
      name: targetUser.name,
      email: targetUser.email,
      avatarUrl: targetUser.avatarUrl || "",
    },
  };
}

async function updateProjectMemberRole({ projectId, userId, role }) {
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    throw ApiError.notFound("Project member not found.");
  }

  const membership = await ProjectMember.findOneAndUpdate(
    { projectId, userId },
    { $set: { role } },
    { returnDocument: "after" }
  ).lean();

  if (!membership) {
    throw ApiError.notFound("Project member not found.");
  }

  return {
    member: {
      userId: String(membership.userId),
      role: membership.role,
    },
  };
}

async function removeProjectMember({ projectId, companyId, userId }) {
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    throw ApiError.notFound("Project member not found.");
  }

  const openTaskCount = await Task.countDocuments({
    companyId,
    projectId,
    assigneeId: userId,
    status: { $ne: TASK_STATUSES.DONE },
  });

  if (openTaskCount > 0) {
    throw ApiError.invalidState(
      `This member still has ${openTaskCount} open task(s) in this project. Reassign their open tasks before removing them.`
    );
  }

  const deleted = await ProjectMember.findOneAndDelete({ projectId, userId });
  if (!deleted) {
    throw ApiError.notFound("Project member not found.");
  }

  return { removed: true };
}

async function getProjectDashboard({ projectId, companyId }) {
  const now = new Date();
  const [openTasks, overdueTasks, meetingsCount, recentMeetingsDocs, approvedMeetings] =
    await Promise.all([
      Task.countDocuments({
        companyId,
        projectId,
        status: { $ne: TASK_STATUSES.DONE },
      }),
      Task.countDocuments({
        companyId,
        projectId,
        status: { $ne: TASK_STATUSES.DONE },
        dueDate: { $ne: null, $lt: now },
      }),
      Meeting.countDocuments({ companyId, projectId }),
      Meeting.find({ companyId, projectId })
        .sort({ meetingDate: -1, createdAt: -1 })
        .limit(6)
        .populate("createdBy", "name avatarUrl")
        .lean(),
      Meeting.find({
        companyId,
        projectId,
        status: MEETING_STATUSES.APPROVED,
      })
        .sort({ approvedAt: -1, meetingDate: -1 })
        .limit(10)
        .select("_id title meetingDate approvedAt")
        .lean(),
    ]);

  const recentIds = recentMeetingsDocs.map((m) => m._id);
  const taskCountsAgg = await Task.aggregate([
    { $match: { companyId, meetingId: { $in: recentIds } } },
    { $group: { _id: "$meetingId", count: { $sum: 1 } } },
  ]);
  const taskCountMap = new Map(taskCountsAgg.map((t) => [String(t._id), t.count]));

  const recentMeetings = recentMeetingsDocs.map((m) => ({
    _id: String(m._id),
    title: m.title,
    meetingDate: m.meetingDate,
    createdAt: m.createdAt,
    durationSec: m.durationSec || 0,
    status: m.status,
    taskCount: taskCountMap.get(String(m._id)) || 0,
    createdBy: m.createdBy
      ? {
          _id: String(m.createdBy._id),
          name: m.createdBy.name,
          avatarUrl: m.createdBy.avatarUrl || "",
        }
      : null,
  }));

  const approvedIds = approvedMeetings.map((m) => m._id);
  const approvedMap = new Map(approvedMeetings.map((m) => [String(m._id), m]));
  const insights = await Insight.find({ companyId, meetingId: { $in: approvedIds } }).lean();

  const latestDecisions = [];
  for (const ins of insights) {
    const m = approvedMap.get(String(ins.meetingId));
    if (!m) continue;
    for (const dec of ins.decisions || []) {
      if (dec.status === DECISION_STATUSES.CONFIRMED) {
        latestDecisions.push({
          _id: String(dec._id),
          text: dec.text,
          meetingId: String(m._id),
          meeting: { _id: String(m._id), title: m.title },
          meetingTitle: m.title,
          meetingDate: m.meetingDate,
          approvedAt: m.approvedAt,
          evidence: dec.evidence || [],
        });
      }
    }
  }

  latestDecisions.sort(
    (a, b) =>
      new Date(b.approvedAt || b.meetingDate || 0) -
      new Date(a.approvedAt || a.meetingDate || 0)
  );

  return {
    counts: {
      openTasks,
      overdueTasks,
      meetingsCount,
      meetings: meetingsCount,
    },
    latestDecisions: latestDecisions.slice(0, 10),
    recentMeetings,
  };
}

async function getProjectReport({ project }) {
  return projectReport({ project });
}

export {
  getProjectReport,
  listProjects,
  createProject,
  getProjectDetail,
  updateProject,
  archiveProject,
  listProjectMembers,
  addProjectMember,
  updateProjectMemberRole,
  removeProjectMember,
  getProjectDashboard,
};
export default {
  getProjectReport,
  listProjects,
  createProject,
  getProjectDetail,
  updateProject,
  archiveProject,
  listProjectMembers,
  addProjectMember,
  updateProjectMemberRole,
  removeProjectMember,
  getProjectDashboard,
};
