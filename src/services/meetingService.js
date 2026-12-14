import fs from "fs";
import mongoose from "mongoose";
import {
  Meeting,
  Project,
  ProjectMember,
  Transcript,
  Insight,
  Task,
  User,
} from "../models/index.js";
import {
  USER_ROLES,
  PROJECT_ROLES,
  MEETING_STATUSES,
  ACTION_ITEM_STATUSES,
  NOTIFICATION_TYPES,
} from "../constants/enums.js";
import { ApiError } from "../utils/ApiError.js";
import { buildPagination, buildMeta } from "../utils/apiResponse.js";
import { escapeRegex } from "../utils/crypto.js";
import audioService from "./audioService.js";
import pipelineService from "./pipelineService.js";
import notificationService from "./notificationService.js";

/**
 * Loads a meeting scoped by companyId and checks the user's project membership/role.
 */
async function resolveAuthorizedMeeting({ meetingId, user, requiredProjectRoles = [] }) {
  if (!mongoose.Types.ObjectId.isValid(meetingId)) {
    throw ApiError.notFound("Meeting not found.");
  }

  const meeting = await Meeting.findOne({
    _id: meetingId,
    companyId: user.companyId,
  });

  if (!meeting) {
    throw ApiError.notFound("Meeting not found.");
  }

  const project = await Project.findOne({
    _id: meeting.projectId,
    companyId: user.companyId,
  }).lean();

  if (!project) {
    throw ApiError.notFound("Meeting project not found.");
  }

  let projectRole = PROJECT_ROLES.MANAGER;
  if (user.role !== USER_ROLES.COMPANY_ADMIN) {
    const membership = await ProjectMember.findOne({
      projectId: project._id,
      userId: user._id,
    }).lean();

    if (!membership) {
      throw ApiError.projectAccessDenied("You are not a member of this project.");
    }
    if (requiredProjectRoles.length > 0 && !requiredProjectRoles.includes(membership.role)) {
      throw ApiError.forbidden("Project manager permissions required.");
    }
    projectRole = membership.role;
  }

  return { meeting, project, projectRole };
}

function formatMeeting(m, project = null, taskCount = undefined) {
  const obj = {
    _id: String(m._id),
    companyId: String(m.companyId),
    projectId: String(m.projectId),
    title: m.title,
    agenda: m.agenda || "",
    meetingDate: m.meetingDate,
    durationSec: m.durationSec || 0,
    status: m.status,
    stageMessage: m.stageMessage || "",
    progress: m.progress ?? 0,
    languageDetected: m.languageDetected || "",
    transcriptReady: Boolean(m.transcriptReady),
    insightsReady: Boolean(m.insightsReady),
    failureReason: m.failureReason || "",
    approvedAt: m.approvedAt || null,
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
  };

  if (taskCount !== undefined) {
    obj.taskCount = taskCount;
  }
  if (project) {
    obj.project = {
      _id: String(project._id),
      name: project.name,
      key: project.key,
    };
  }
  return obj;
}

async function formatInsightsWithOwners(insightDoc) {
  if (!insightDoc) return null;

  const ownerIds = (insightDoc.actionItems || [])
    .map((a) => a.ownerUserId)
    .filter(Boolean);

  const owners = ownerIds.length
    ? await User.find({ _id: { $in: ownerIds } })
        .select("name email avatarUrl")
        .lean()
    : [];
  const ownerMap = new Map(
    owners.map((u) => [
      String(u._id),
      {
        _id: String(u._id),
        name: u.name,
        email: u.email,
        avatarUrl: u.avatarUrl || "",
      },
    ])
  );

  return {
    _id: String(insightDoc._id),
    meetingId: String(insightDoc.meetingId),
    version: insightDoc.version,
    summary: insightDoc.summary || "",
    highlights: (insightDoc.highlights || []).map((h) => ({
      _id: String(h._id),
      text: h.text,
      evidence: h.evidence || [],
    })),
    decisions: (insightDoc.decisions || []).map((d) => ({
      _id: String(d._id),
      text: d.text,
      status: d.status,
      confidence: d.confidence,
      evidence: d.evidence || [],
    })),
    openQuestions: (insightDoc.openQuestions || []).map((q) => ({
      _id: String(q._id),
      text: q.text,
      status: q.status,
      evidence: q.evidence || [],
    })),
    actionItems: (insightDoc.actionItems || []).map((a) => {
      const uid = a.ownerUserId ? String(a.ownerUserId) : null;
      return {
        _id: String(a._id),
        title: a.title,
        description: a.description || "",
        ownerUserId: uid,
        owner: uid ? ownerMap.get(uid) || null : null,
        ownerNameRaw: a.ownerNameRaw || "",
        dueDate: a.dueDate || null,
        priority: a.priority || "medium",
        status: a.status,
        confidence: a.confidence,
        evidence: a.evidence || [],
      };
    }),
    model: insightDoc.model || "",
    generatedAt: insightDoc.generatedAt,
    editedAt: insightDoc.editedAt || null,
  };
}

async function createMeeting({ project, user, file, body }) {
  if (!file) {
    throw ApiError.audioRequired("An audio recording is required.");
  }

  const cleanupFile = async () => {
    if (file?.path) {
      await fs.promises.unlink(file.path).catch(() => {});
    }
  };

  const title = String(body.title || "").trim();
  const agenda = String(body.agenda || "").trim();
  const consent = body.consentAccepted === true || body.consentAccepted === "true";

  const fieldErrors = [];
  if (title.length < 3 || title.length > 120) {
    fieldErrors.push({ field: "title", message: "Title must be 3–120 characters." });
  }
  if (agenda.length > 500) {
    fieldErrors.push({ field: "agenda", message: "Agenda must be at most 500 characters." });
  }
  if (!consent) {
    fieldErrors.push({
      field: "consentAccepted",
      message: "Recording consent must be accepted.",
    });
  }

  let meetingDate = new Date();
  if (body.meetingDate) {
    const parsedDate = new Date(body.meetingDate);
    if (Number.isNaN(parsedDate.getTime())) {
      fieldErrors.push({ field: "meetingDate", message: "Invalid meeting date." });
    } else {
      meetingDate = parsedDate;
    }
  }

  if (fieldErrors.length > 0) {
    await cleanupFile();
    throw ApiError.validation("Please check the highlighted fields.", fieldErrors);
  }

  const durationSec = await audioService.probeDurationSec(file.path);
  const meetingId = new mongoose.Types.ObjectId();

  const meeting = await Meeting.create({
    _id: meetingId,
    companyId: user.companyId,
    projectId: project._id,
    title,
    agenda,
    meetingDate,
    durationSec,
    status: MEETING_STATUSES.UPLOADED,
    stageMessage: "Audio received",
    progress: 10,
    audio: {
      key: file.path,
      url: `/api/v1/meetings/${meetingId}/audio`,
      mimeType: file.mimetype || "audio/webm",
      sizeBytes: file.size || 0,
      originalName: file.originalname || "recording.webm",
    },
    languageHint: String(body.languageHint || "").trim(),
    createdBy: user._id,
    consentAccepted: true,
  });

  pipelineService.enqueueMeetingPipeline(meeting._id);

  const formatted = formatMeeting(meeting, project);
  return {
    _id: formatted._id,
    meeting: formatted,
  };
}

async function listProjectMeetings({ project, companyId, query }) {
  const { page, limit, skip } = buildPagination(query);
  const filter = { companyId, projectId: project._id };

  if (query.status && Object.values(MEETING_STATUSES).includes(query.status)) {
    filter.status = query.status;
  }
  if (query.search && query.search.trim()) {
    filter.title = new RegExp(escapeRegex(query.search.trim()), "i");
  }

  const [meetings, total] = await Promise.all([
    Meeting.find(filter)
      .sort({ meetingDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate("createdBy", "name avatarUrl")
      .lean(),
    Meeting.countDocuments(filter),
  ]);

  const meetingIds = meetings.map((m) => m._id);
  const taskCountsAgg = await Task.aggregate([
    { $match: { companyId, meetingId: { $in: meetingIds } } },
    { $group: { _id: "$meetingId", count: { $sum: 1 } } },
  ]);
  const taskCountMap = new Map(taskCountsAgg.map((t) => [String(t._id), t.count]));

  const items = meetings.map((m) => ({
    ...formatMeeting(m, project, taskCountMap.get(String(m._id)) || 0),
    createdBy: m.createdBy
      ? {
          _id: String(m.createdBy._id),
          name: m.createdBy.name,
          avatarUrl: m.createdBy.avatarUrl || "",
        }
      : null,
  }));

  return {
    items,
    meta: buildMeta(page, limit, total),
  };
}

async function getMeetingDetail({ meeting, project }) {
  const [insightDoc, taskCount] = await Promise.all([
    Insight.findOne({ meetingId: meeting._id }).lean(),
    Task.countDocuments({ meetingId: meeting._id }),
  ]);

  const insights = await formatInsightsWithOwners(insightDoc);
  const formattedMeeting = formatMeeting(meeting, project, taskCount);
  formattedMeeting.insights = insights;

  return {
    meeting: formattedMeeting,
    insights,
  };
}

async function getMeetingStatus({ meeting }) {
  return {
    _id: String(meeting._id),
    status: meeting.status,
    progress: meeting.progress ?? 0,
    stageMessage: meeting.stageMessage || "",
    failureReason: meeting.failureReason || "",
    transcriptReady: Boolean(meeting.transcriptReady),
    insightsReady: Boolean(meeting.insightsReady),
  };
}

async function getMeetingTranscript({ meeting }) {
  const transcript = await Transcript.findOne({ meetingId: meeting._id }).lean();
  if (!transcript) {
    throw ApiError.notFound("Transcript is not ready yet.");
  }

  let speakers = {};
  if (transcript.speakers instanceof Map) {
    speakers = Object.fromEntries(transcript.speakers);
  } else if (transcript.speakers && typeof transcript.speakers === "object") {
    speakers = transcript.speakers;
  }

  return {
    meetingId: String(meeting._id),
    durationSec: meeting.durationSec || 0,
    language: transcript.language || "unknown",
    speakers,
    segments: transcript.segments || [],
  };
}

function streamMeetingAudio(req, res, meeting) {
  const filePath = meeting.audio?.key;
  if (!filePath || !fs.existsSync(filePath)) {
    throw ApiError.notFound("Audio recording not found.");
  }

  const stat = fs.statSync(filePath);
  const totalSize = stat.size;
  const contentType = meeting.audio?.mimeType || "audio/webm";
  const range = req.headers.range;

  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Content-Type", contentType);

  if (range) {
    const match = range.match(/bytes=(\d*)-(\d*)/);
    if (!match) {
      res.status(416).setHeader("Content-Range", `bytes */${totalSize}`).end();
      return;
    }

    const start = match[1] ? Number.parseInt(match[1], 10) : 0;
    const end = match[2]
      ? Math.min(Number.parseInt(match[2], 10), totalSize - 1)
      : totalSize - 1;

    if (start >= totalSize || start > end) {
      res.status(416).setHeader("Content-Range", `bytes */${totalSize}`).end();
      return;
    }

    const chunkSize = end - start + 1;
    res.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${totalSize}`,
      "Accept-Ranges": "bytes",
      "Content-Length": chunkSize,
      "Content-Type": contentType,
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    "Content-Length": totalSize,
    "Content-Type": contentType,
    "Accept-Ranges": "bytes",
  });
  fs.createReadStream(filePath).pipe(res);
}

async function getMeetingMom({ meeting, project }) {
  const [insightDoc, memberships] = await Promise.all([
    Insight.findOne({ meetingId: meeting._id }).lean(),
    ProjectMember.find({ projectId: project._id })
      .populate("userId", "name email avatarUrl")
      .lean(),
  ]);

  if (!insightDoc) {
    throw ApiError.notFound("Minutes of Meeting are not available yet.");
  }

  const insights = await formatInsightsWithOwners(insightDoc);
  const attendees = memberships
    .filter((m) => m.userId)
    .map((m) => ({
      _id: String(m.userId._id),
      name: m.userId.name,
      email: m.userId.email,
      avatarUrl: m.userId.avatarUrl || "",
      role: m.role,
    }));

  return {
    meeting: formatMeeting(meeting, project),
    attendees,
    insights,
    ...insights,
  };
}

async function applyInsightEdits({ insight, meeting, userId, updates }) {
  if (updates.summary !== undefined) {
    insight.summary = updates.summary;
  }

  if (Array.isArray(updates.decisions)) {
    const map = new Map(insight.decisions.map((d) => [String(d._id), d]));
    for (const patch of updates.decisions) {
      const existing = map.get(String(patch._id));
      if (existing) {
        if (patch.text !== undefined) existing.text = patch.text;
        if (patch.status !== undefined) existing.status = patch.status;
      }
    }
  }

  if (Array.isArray(updates.openQuestions)) {
    const map = new Map(insight.openQuestions.map((q) => [String(q._id), q]));
    for (const patch of updates.openQuestions) {
      const existing = map.get(String(patch._id));
      if (existing) {
        if (patch.text !== undefined) existing.text = patch.text;
        if (patch.status !== undefined) existing.status = patch.status;
      }
    }
  }

  if (Array.isArray(updates.actionItems)) {
    const memberships = await ProjectMember.find({ projectId: meeting.projectId })
      .select("userId")
      .lean();
    const validMemberIds = new Set(memberships.map((m) => String(m.userId)));

    const map = new Map(insight.actionItems.map((a) => [String(a._id), a]));
    for (const patch of updates.actionItems) {
      const existing = map.get(String(patch._id));
      if (!existing) continue;

      if (patch.title !== undefined) existing.title = patch.title;
      if (patch.description !== undefined) existing.description = patch.description;
      if (patch.priority !== undefined) existing.priority = patch.priority;
      if (patch.status !== undefined) existing.status = patch.status;

      if (patch.ownerUserId !== undefined) {
        if (!patch.ownerUserId) {
          existing.ownerUserId = null;
        } else {
          if (!validMemberIds.has(String(patch.ownerUserId))) {
            throw ApiError.notProjectMember(
              "Action item owner must be a member of this project."
            );
          }
          existing.ownerUserId = patch.ownerUserId;
        }
      }

      if (patch.dueDate !== undefined) {
        if (!patch.dueDate) {
          existing.dueDate = null;
        } else {
          const d = new Date(patch.dueDate);
          existing.dueDate = Number.isNaN(d.getTime()) ? null : d;
        }
      }
    }
  }

  insight.version = (insight.version || 1) + 1;
  insight.editedBy = userId;
  insight.editedAt = new Date();
  await insight.save();
}

async function updateInsights({ meeting, user, updates }) {
  if (
    ![MEETING_STATUSES.DRAFT_READY, MEETING_STATUSES.IN_REVIEW].includes(meeting.status)
  ) {
    throw ApiError.invalidState(
      "Insights can only be edited while the meeting is in draft_ready or in_review status."
    );
  }

  const insight = await Insight.findOne({ meetingId: meeting._id });
  if (!insight) {
    throw ApiError.notFound("Insights not found for this meeting.");
  }

  await applyInsightEdits({ insight, meeting, userId: user._id, updates });

  if (meeting.status === MEETING_STATUSES.DRAFT_READY) {
    meeting.status = MEETING_STATUSES.IN_REVIEW;
    meeting.stageMessage = "In review";
    meeting.reviewedBy = user._id;
    await meeting.save();
  }

  return {
    meeting: formatMeeting(meeting),
    insights: await formatInsightsWithOwners(insight),
  };
}

async function approveMeeting({ meeting, project, user, body }) {
  const allowed = [
    MEETING_STATUSES.DRAFT_READY,
    MEETING_STATUSES.IN_REVIEW,
    MEETING_STATUSES.APPROVED,
  ];
  if (!allowed.includes(meeting.status)) {
    throw ApiError.invalidState(
      `Cannot approve meeting in '${meeting.status}' state.`
    );
  }

  const insight = await Insight.findOne({ meetingId: meeting._id });
  if (!insight) {
    throw ApiError.notFound("Insights not found for this meeting.");
  }

  const hasEdits =
    body &&
    (body.summary !== undefined ||
      Array.isArray(body.decisions) ||
      Array.isArray(body.actionItems));

  if (hasEdits && meeting.status !== MEETING_STATUSES.APPROVED) {
    await applyInsightEdits({
      insight,
      meeting,
      userId: user._id,
      updates: body,
    });
  }

  if (meeting.status !== MEETING_STATUSES.APPROVED) {
    meeting.status = MEETING_STATUSES.APPROVED;
    meeting.stageMessage = "Approved";
    meeting.progress = 100;
    meeting.approvedBy = user._id;
    meeting.approvedAt = new Date();
    await meeting.save();
  }

  const memberships = await ProjectMember.find({ projectId: project._id })
    .populate("userId", "name avatarUrl")
    .lean();
  const memberMap = new Map(
    memberships
      .filter((m) => m.userId)
      .map((m) => [
        String(m.userId._id),
        { _id: String(m.userId._id), name: m.userId.name, avatarUrl: m.userId.avatarUrl || "" },
      ])
  );

  const tasks = [];
  const skipped = [];

  for (const item of insight.actionItems || []) {
    if (item.status !== ACTION_ITEM_STATUSES.APPROVED) {
      skipped.push({
        _id: String(item._id),
        title: item.title,
        reason:
          item.status === ACTION_ITEM_STATUSES.REJECTED
            ? "Rejected during review"
            : "Not approved",
      });
      continue;
    }

    const ownerId = item.ownerUserId ? String(item.ownerUserId) : null;
    if (!ownerId) {
      skipped.push({
        _id: String(item._id),
        title: item.title,
        reason: "No owner assigned",
      });
      continue;
    }

    const assignee = memberMap.get(ownerId);
    if (!assignee) {
      skipped.push({
        _id: String(item._id),
        title: item.title,
        reason: "Assigned user is not a project member",
      });
      continue;
    }

    // Idempotent check via unique (meetingId, actionItemId)
    let task = await Task.findOne({
      meetingId: meeting._id,
      actionItemId: item._id,
    }).lean();

    if (!task) {
      const updatedProject = await Project.findOneAndUpdate(
        { _id: project._id },
        { $inc: { taskCounter: 1 } },
        { returnDocument: "after" }
      ).lean();

      const code = `${updatedProject.key}-${updatedProject.taskCounter}`;

      try {
        task = await Task.create({
          code,
          companyId: meeting.companyId,
          projectId: project._id,
          meetingId: meeting._id,
          actionItemId: item._id,
          title: item.title.slice(0, 160),
          description: (item.description || "").slice(0, 1000),
          assigneeId: item.ownerUserId,
          createdBy: user._id,
          dueDate: item.dueDate || null,
          priority: item.priority || "medium",
          status: "todo",
          evidence: item.evidence || [],
        });

        await notificationService.createNotification({
          companyId: meeting.companyId,
          userId: item.ownerUserId,
          type: NOTIFICATION_TYPES.TASK_ASSIGNED,
          title: `New task ${code}: ${item.title}`,
          body: `Assigned from meeting "${meeting.title}" in ${project.name}.`,
          link: `/projects/${project._id}/tasks`,
        });
      } catch (err) {
        if (err.code === 11000) {
          task = await Task.findOne({
            meetingId: meeting._id,
            actionItemId: item._id,
          }).lean();
        } else {
          throw err;
        }
      }
    }

    tasks.push({
      _id: String(task._id),
      code: task.code,
      title: task.title,
      status: task.status,
      priority: task.priority,
      dueDate: task.dueDate,
      assignee,
    });
  }

  if (String(meeting.createdBy) !== String(user._id)) {
    await notificationService.createNotification({
      companyId: meeting.companyId,
      userId: meeting.createdBy,
      type: NOTIFICATION_TYPES.MEETING_APPROVED,
      title: `Minutes approved: ${meeting.title}`,
      body: `${tasks.length} task(s) created in ${project.name}.`,
      link: `/meetings/${meeting._id}`,
    });
  }

  return {
    meeting: formatMeeting(meeting, project),
    tasks,
    skipped,
  };
}

async function reprocessMeeting({ meeting }) {
  if (
    [MEETING_STATUSES.TRANSCRIBING, MEETING_STATUSES.ANALYZING].includes(meeting.status)
  ) {
    throw ApiError.invalidState("Meeting is currently being processed.");
  }

  meeting.status = MEETING_STATUSES.UPLOADED;
  meeting.progress = 10;
  meeting.stageMessage = "Re-queuing audio for transcription";
  meeting.failureReason = "";
  await meeting.save();

  pipelineService.enqueueMeetingPipeline(meeting._id);

  return {
    meeting: formatMeeting(meeting),
  };
}

async function updateMeetingMeta({ meeting, updates }) {
  if (updates.title !== undefined) meeting.title = updates.title;
  if (updates.agenda !== undefined) meeting.agenda = updates.agenda;
  if (updates.meetingDate !== undefined) meeting.meetingDate = new Date(updates.meetingDate);
  await meeting.save();

  return {
    meeting: formatMeeting(meeting),
  };
}

async function deleteMeeting({ meeting }) {
  const audioPath = meeting.audio?.key;

  await Promise.all([
    Transcript.deleteOne({ meetingId: meeting._id }),
    Insight.deleteOne({ meetingId: meeting._id }),
    Task.updateMany(
      { meetingId: meeting._id },
      { $set: { meetingId: null, actionItemId: null, evidence: [] } }
    ),
    Meeting.deleteOne({ _id: meeting._id }),
  ]);

  if (audioPath) {
    await fs.promises.unlink(audioPath).catch(() => {});
  }

  return { deleted: true };
}

export {
  resolveAuthorizedMeeting,
  createMeeting,
  listProjectMeetings,
  getMeetingDetail,
  getMeetingStatus,
  getMeetingTranscript,
  streamMeetingAudio,
  getMeetingMom,
  updateInsights,
  approveMeeting,
  reprocessMeeting,
  updateMeetingMeta,
  deleteMeeting,
};
export default {
  resolveAuthorizedMeeting,
  createMeeting,
  listProjectMeetings,
  getMeetingDetail,
  getMeetingStatus,
  getMeetingTranscript,
  streamMeetingAudio,
  getMeetingMom,
  updateInsights,
  approveMeeting,
  reprocessMeeting,
  updateMeetingMeta,
  deleteMeeting,
};
