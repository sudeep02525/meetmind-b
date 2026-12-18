import mongoose from "mongoose";
import { Task, Project, ProjectMember, Meeting } from "../models/index.js";
import {
  USER_ROLES,
  isCompanyAdmin,
  isCompanyManager,
  PROJECT_ROLES,
  isProjectLeader,
  TASK_STATUSES,
  NOTIFICATION_TYPES,
} from "../constants/enums.js";
import { ApiError } from "../utils/ApiError.js";
import { buildPagination, buildMeta } from "../utils/apiResponse.js";
import { escapeRegex } from "../utils/crypto.js";
import notificationService from "./notificationService.js";

function formatTask(t) {
  const projectObj =
    t.projectId && typeof t.projectId === "object" && t.projectId._id
      ? {
          _id: String(t.projectId._id),
          name: t.projectId.name,
          key: t.projectId.key,
        }
      : null;

  const assigneeObj =
    t.assigneeId && typeof t.assigneeId === "object" && t.assigneeId._id
      ? {
          _id: String(t.assigneeId._id),
          name: t.assigneeId.name,
          avatarUrl: t.assigneeId.avatarUrl || "",
        }
      : null;

  return {
    _id: String(t._id),
    code: t.code,
    companyId: String(t.companyId),
    projectId: projectObj ? projectObj._id : String(t.projectId),
    project: projectObj,
    meetingId: t.meetingId ? String(t.meetingId) : null,
    actionItemId: t.actionItemId ? String(t.actionItemId) : null,
    title: t.title,
    description: t.description || "",
    assigneeId: assigneeObj ? assigneeObj._id : String(t.assigneeId),
    assignee: assigneeObj,
    createdBy: String(t.createdBy),
    dueDate: t.dueDate || null,
    priority: t.priority,
    status: t.status,
    evidence: t.evidence || [],
    completedAt: t.completedAt || null,
    order: t.order || 0,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

async function getAccessibleProjectIds(user) {
  if (user.role === USER_ROLES.COMPANY_ADMIN) {
    const projects = await Project.find({ companyId: user.companyId }).select("_id").lean();
    return projects.map((p) => p._id);
  }
  const memberships = await ProjectMember.find({ userId: user._id })
    .select("projectId")
    .lean();
  return memberships.map((m) => m.projectId);
}

async function resolveTaskAuthorization({ taskId, user }) {
  if (!mongoose.Types.ObjectId.isValid(taskId)) {
    throw ApiError.notFound("Task not found.");
  }

  const task = await Task.findOne({
    _id: taskId,
    companyId: user.companyId,
  });

  if (!task) {
    throw ApiError.notFound("Task not found.");
  }

  let projectRole = PROJECT_ROLES.MANAGER;
  if (!isCompanyAdmin(user)) {
    const membership = await ProjectMember.findOne({
      projectId: task.projectId,
      userId: user._id,
    }).lean();

    if (!membership) {
      throw ApiError.projectAccessDenied("You are not a member of this task's project.");
    }
    projectRole = isCompanyManager(user) ? PROJECT_ROLES.MANAGER : membership.role;
  }

  const isManager =
    isCompanyAdmin(user) || isProjectLeader(projectRole);
  const isAssignee = String(task.assigneeId) === String(user._id);

  return { task, projectRole, isManager, isAssignee };
}

async function listTasks({ user, query }) {
  const { page, limit, skip } = buildPagination(query);
  const filter = { companyId: user.companyId };

  if (query.projectId) {
    if (!mongoose.Types.ObjectId.isValid(query.projectId)) {
      throw ApiError.notFound("Project not found.");
    }
    const project = await Project.findOne({
      _id: query.projectId,
      companyId: user.companyId,
    }).lean();
    if (!project) {
      throw ApiError.notFound("Project not found.");
    }
    if (user.role !== USER_ROLES.COMPANY_ADMIN) {
      const mem = await ProjectMember.findOne({
        projectId: project._id,
        userId: user._id,
      }).lean();
      if (!mem) {
        throw ApiError.projectAccessDenied("You are not a member of this project.");
      }
    }
    filter.projectId = project._id;
  } else if (user.role !== USER_ROLES.COMPANY_ADMIN) {
    if (user.role === USER_ROLES.PROJECT_MANAGER) {
      const projectIds = await getAccessibleProjectIds(user);
      filter.projectId = { $in: projectIds };
    } else {
      const memberships = await ProjectMember.find({ userId: user._id })
        .select("projectId role")
        .lean();
      const accessibleIds = memberships.map((m) => m.projectId);
      const managedIds = memberships
        .filter((m) => isProjectLeader(m.role))
        .map((m) => m.projectId);

      filter.projectId = { $in: accessibleIds };
      if (!query.assigneeId) {
        const visibilityOr =
          managedIds.length > 0
            ? [{ projectId: { $in: managedIds } }, { assigneeId: user._id }]
            : [{ assigneeId: user._id }];
        filter.$and = [...(filter.$and || []), { $or: visibilityOr }];
      }
    }
  }

  if (query.assigneeId) {
    if (query.assigneeId === "me") {
      filter.assigneeId = user._id;
    } else if (mongoose.Types.ObjectId.isValid(query.assigneeId)) {
      filter.assigneeId = new mongoose.Types.ObjectId(query.assigneeId);
    }
  }

  if (query.status && Object.values(TASK_STATUSES).includes(query.status)) {
    filter.status = query.status;
  }

  if (query.priority) {
    filter.priority = query.priority;
  }

  if (query.overdue === "true") {
    filter.status = { $ne: TASK_STATUSES.DONE };
    filter.dueDate = { $ne: null, $lt: new Date() };
  }

  if (query.search && query.search.trim()) {
    const rx = new RegExp(escapeRegex(query.search.trim()), "i");
    filter.$and = [
      ...(filter.$and || []),
      { $or: [{ title: rx }, { code: rx }, { description: rx }] },
    ];
  }

  // Counts across same filter minus status for board columns
  const countMatch = { ...filter };
  delete countMatch.status;

  const sortSpec =
    query.sort === "dueDate"
      ? { dueDate: 1, createdAt: -1 }
      : { createdAt: -1 };

  const [tasks, total, statusAgg] = await Promise.all([
    Task.find(filter)
      .sort(sortSpec)
      .skip(skip)
      .limit(limit)
      .populate("projectId", "name key")
      .populate("assigneeId", "name avatarUrl")
      .lean(),
    Task.countDocuments(filter),
    Task.aggregate([
      { $match: countMatch },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
  ]);

  const counts = {
    todo: 0,
    in_progress: 0,
    blocked: 0,
    done: 0,
  };
  for (const row of statusAgg) {
    if (counts[row._id] !== undefined) {
      counts[row._id] = row.count;
    }
  }

  const meta = {
    ...buildMeta(page, limit, total),
    counts,
  };

  return {
    items: tasks.map(formatTask),
    meta,
  };
}

async function createTask({ project, projectRole, user, body }) {
  if (!mongoose.Types.ObjectId.isValid(body.assigneeId)) {
    throw ApiError.notProjectMember("Assignee must be a member of this project.");
  }

  if (
    !isCompanyAdmin(user) &&
    !isProjectLeader(projectRole) &&
    String(body.assigneeId) !== String(user._id)
  ) {
    throw ApiError.forbidden("Team members can only assign manually created tasks to themselves.");
  }

  const assigneeMembership = await ProjectMember.findOne({
    projectId: project._id,
    userId: body.assigneeId,
  }).lean();

  if (!assigneeMembership) {
    throw ApiError.notProjectMember("Assignee must be a member of this project.");
  }

  const updatedProject = await Project.findOneAndUpdate(
    { _id: project._id },
    { $inc: { taskCounter: 1 } },
    { returnDocument: "after" }
  ).lean();

  const code = `${updatedProject.key}-${updatedProject.taskCounter}`;

  let parsedDue = null;
  if (body.dueDate) {
    const d = new Date(body.dueDate);
    if (Number.isNaN(d.getTime())) {
      throw ApiError.validation("Invalid due date.", [
        { field: "dueDate", message: "Enter a valid due date" },
      ]);
    }
    parsedDue = d;
  }

  const task = await Task.create({
    code,
    companyId: user.companyId,
    projectId: project._id,
    title: body.title,
    description: body.description || "",
    assigneeId: body.assigneeId,
    createdBy: user._id,
    dueDate: parsedDue,
    priority: body.priority || "medium",
    status: TASK_STATUSES.TODO,
  });

  if (String(body.assigneeId) !== String(user._id)) {
    await notificationService.createNotification({
      companyId: user.companyId,
      userId: body.assigneeId,
      type: NOTIFICATION_TYPES.TASK_ASSIGNED,
      title: `New task ${code}: ${task.title}`,
      body: `Assigned to you by ${user.name} in ${project.name}.`,
      link: `/projects/${project._id}/tasks`,
    });
  }

  const populated = await Task.findById(task._id)
    .populate("projectId", "name key")
    .populate("assigneeId", "name avatarUrl")
    .lean();

  return { task: formatTask(populated) };
}

async function getTaskDetail({ taskId, user }) {
  const { task } = await resolveTaskAuthorization({ taskId, user });
  const populated = await Task.findById(task._id)
    .populate("projectId", "name key")
    .populate("assigneeId", "name avatarUrl email")
    .populate("meetingId", "title meetingDate")
    .lean();

  const formatted = formatTask(populated);
  if (populated.meetingId && typeof populated.meetingId === "object") {
    formatted.meeting = {
      _id: String(populated.meetingId._id),
      title: populated.meetingId.title,
      meetingDate: populated.meetingId.meetingDate,
    };
    formatted.meetingId = String(populated.meetingId._id);
  }

  return { task: formatted };
}

async function updateTask({ taskId, user, updates }) {
  const { task, isManager, isAssignee } = await resolveTaskAuthorization({
    taskId,
    user,
  });

  if (!isManager && !isAssignee) {
    throw ApiError.forbidden("You cannot edit this task.");
  }

  const nonStatusKeys = Object.keys(updates).filter((k) => k !== "status");
  if (!isManager && nonStatusKeys.length > 0) {
    throw ApiError.forbidden("Assignees can only update task status.");
  }

  if (updates.title !== undefined) task.title = updates.title;
  if (updates.description !== undefined) task.description = updates.description;
  if (updates.priority !== undefined) task.priority = updates.priority;

  if (updates.dueDate !== undefined) {
    if (!updates.dueDate) {
      task.dueDate = null;
    } else {
      const d = new Date(updates.dueDate);
      if (Number.isNaN(d.getTime())) {
        throw ApiError.validation("Invalid due date.", [
          { field: "dueDate", message: "Invalid due date" },
        ]);
      }
      task.dueDate = d;
    }
  }

  if (updates.assigneeId !== undefined) {
    if (!mongoose.Types.ObjectId.isValid(updates.assigneeId)) {
      throw ApiError.notProjectMember("Assignee must be a member of this project.");
    }
    const mem = await ProjectMember.findOne({
      projectId: task.projectId,
      userId: updates.assigneeId,
    }).lean();
    if (!mem) {
      throw ApiError.notProjectMember("Assignee must be a member of this project.");
    }
    task.assigneeId = updates.assigneeId;
  }

  if (updates.status !== undefined) {
    task.status = updates.status;
    task.completedAt = updates.status === TASK_STATUSES.DONE ? new Date() : null;
  }

  await task.save();

  const populated = await Task.findById(task._id)
    .populate("projectId", "name key")
    .populate("assigneeId", "name avatarUrl")
    .lean();

  return { task: formatTask(populated) };
}

async function patchTaskStatus({ taskId, user, status }) {
  const { task, isManager, isAssignee } = await resolveTaskAuthorization({
    taskId,
    user,
  });

  if (!isManager && !isAssignee) {
    throw ApiError.forbidden("Only the assignee or a project manager can move this task.");
  }

  const previousStatus = task.status;
  task.status = status;
  task.completedAt = status === TASK_STATUSES.DONE ? new Date() : null;
  await task.save();

  if (previousStatus !== status && String(task.createdBy) !== String(user._id)) {
    await notificationService.createNotification({
      companyId: user.companyId,
      userId: task.createdBy,
      type: NOTIFICATION_TYPES.TASK_STATUS_CHANGED,
      title: `${task.code} moved to ${status.replace("_", " ")}`,
      body: `${user.name} updated "${task.title}".`,
      link: `/projects/${task.projectId}/tasks`,
    });
  }

  const populated = await Task.findById(task._id)
    .populate("projectId", "name key")
    .populate("assigneeId", "name avatarUrl")
    .lean();

  return { task: formatTask(populated) };
}

async function deleteTask({ taskId, user }) {
  const { task, isManager } = await resolveTaskAuthorization({ taskId, user });
  if (!isManager) {
    throw ApiError.forbidden("Only project managers or admins can delete tasks.");
  }

  await Task.deleteOne({ _id: task._id });
  return { deleted: true };
}

async function getTaskSummary({ user }) {
  const now = new Date();
  const inSevenDays = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  const projectIds = await getAccessibleProjectIds(user);

  const [myOpenTasks, openTasks, overdueTasks, dueThisWeek, meetingsThisMonth] =
    await Promise.all([
      Task.countDocuments({
        companyId: user.companyId,
        projectId: { $in: projectIds },
        assigneeId: user._id,
        status: { $ne: TASK_STATUSES.DONE },
      }),
      Task.countDocuments({
        companyId: user.companyId,
        projectId: { $in: projectIds },
        status: { $ne: TASK_STATUSES.DONE },
      }),
      Task.countDocuments({
        companyId: user.companyId,
        projectId: { $in: projectIds },
        status: { $ne: TASK_STATUSES.DONE },
        dueDate: { $ne: null, $lt: now },
      }),
      Task.countDocuments({
        companyId: user.companyId,
        projectId: { $in: projectIds },
        assigneeId: user._id,
        status: { $ne: TASK_STATUSES.DONE },
        dueDate: { $gte: now, $lte: inSevenDays },
      }),
      Meeting.countDocuments({
        companyId: user.companyId,
        projectId: { $in: projectIds },
        createdAt: { $gte: startOfMonth },
      }),
    ]);

  return {
    myOpenTasks,
    openTasks,
    overdueTasks,
    dueThisWeek,
    meetingsThisMonth,
  };
}

async function addComment({ taskId, user, body }) {
  const text = String(body?.body ?? body?.text ?? "").trim();
  if (text.length < 1 || text.length > 2000) {
    throw ApiError.validation("Please check the highlighted fields.", [
      { field: "body", message: "Comment must be 1–2000 characters." },
    ]);
  }

  const { task } = await resolveTaskAuthorization({ taskId, user });
  if (!Array.isArray(task.comments)) task.comments = [];

  task.comments.push({
    authorId: user._id,
    authorName: user.name || "",
    body: text,
  });
  await task.save();

  const saved = task.comments[task.comments.length - 1];
  return {
    taskId: String(task._id),
    comment: {
      _id: saved._id,
      author: { _id: saved.authorId, name: saved.authorName },
      body: saved.body,
      createdAt: saved.createdAt,
    },
    commentCount: task.comments.length,
  };
}

export {
  addComment,
  listTasks,
  createTask,
  getTaskDetail,
  updateTask,
  patchTaskStatus,
  deleteTask,
  getTaskSummary,
};
export default {
  addComment,
  listTasks,
  createTask,
  getTaskDetail,
  updateTask,
  patchTaskStatus,
  deleteTask,
  getTaskSummary,
};
