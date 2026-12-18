import fs from "fs";
import meetingService from "../services/meetingService.js";
import speakerService from "../services/speakerService.js";
import uploadService from "../services/uploadService.js";
import audioService from "../services/audioService.js";
import { Meeting } from "../models/Meeting.js";
import { User } from "../models/User.js";
import { Task } from "../models/Task.js";
import { ProjectMember } from "../models/ProjectMember.js";
import { Transcript } from "../models/Transcript.js";
import { Insight } from "../models/Insight.js";
import { ApiError } from "../utils/ApiError.js";
import pdfService from "../services/pdfService.js";
import companyService from "../services/companyService.js";
import {
  PROJECT_ROLES,
  isCompanyAdmin,
  isCompanyManager,
  isProjectLeader,
} from "../constants/enums.js";
import { sendSuccess, sendPaginated } from "../utils/apiResponse.js";

async function createMeeting(req, res) {
  const data = await meetingService.createMeeting({
    project: req.project,
    user: req.user,
    file: req.file,
    body: req.body,
  });
  return sendSuccess(res, 201, "Meeting created. Processing started.", data);
}

async function listProjectMeetings(req, res) {
  const { items, meta } = await meetingService.listProjectMeetings({
    project: req.project,
    companyId: req.user.companyId,
    query: req.query,
  });
  return sendPaginated(res, "Meetings fetched.", items, meta);
}

async function getMeeting(req, res) {
  const { meeting, project, projectRole } = await meetingService.resolveAuthorizedMeeting({
    meetingId: req.params.meetingId,
    user: req.user,
  });
  const data = await meetingService.getMeetingDetail({ meeting, project, projectRole });
  return sendSuccess(res, 200, "Meeting fetched.", data);
}

async function getMeetingStatus(req, res) {
  const { meeting } = await meetingService.resolveAuthorizedMeeting({
    meetingId: req.params.meetingId,
    user: req.user,
  });
  const data = await meetingService.getMeetingStatus({ meeting });
  return sendSuccess(res, 200, "Meeting status fetched.", data);
}

async function getTranscript(req, res) {
  const { meeting } = await meetingService.resolveAuthorizedMeeting({
    meetingId: req.params.meetingId,
    user: req.user,
  });
  const data = await meetingService.getMeetingTranscript({ meeting });
  return sendSuccess(res, 200, "Transcript fetched.", data);
}

async function getAudio(req, res) {
  const { meeting } = await meetingService.resolveAuthorizedMeeting({
    meetingId: req.params.meetingId,
    user: req.user,
  });
  return meetingService.streamMeetingAudio(req, res, meeting);
}

async function getMom(req, res) {
  const { meeting, project } = await meetingService.resolveAuthorizedMeeting({
    meetingId: req.params.meetingId,
    user: req.user,
  });
  const data = await meetingService.getMeetingMom({ meeting, project });
  return sendSuccess(res, 200, "Minutes of Meeting fetched.", data);
}

async function getMomPdf(req, res) {
  const { meeting, project } = await meetingService.resolveAuthorizedMeeting({
    meetingId: req.params.meetingId,
    user: req.user,
  });

  // The official record is the approved one. A draft can still be previewed
  // with ?draft=true, and it is stamped "Draft — not yet approved".
  const allowDraft = String(req.query.draft || "") === "true";
  if (meeting.status !== "approved" && !allowDraft) {
    throw ApiError.invalidState(
      "These minutes are not approved yet. Approve them first, or pass ?draft=true for a preview."
    );
  }

  const [mom, approver, creator, meetingTasks] = await Promise.all([
    meetingService.getMeetingMom({ meeting, project }),
    meeting.approvedBy ? User.findById(meeting.approvedBy).select("name").lean() : null,
    meeting.createdBy ? User.findById(meeting.createdBy).select("name").lean() : null,
    Task.find({ meetingId: meeting._id }).select("actionItemId status code").lean(),
  ]);

  const approvedByName = approver?.name || "";
  const createdByName = creator?.name || "";
  const taskByActionItemId = Object.fromEntries(
    meetingTasks
      .filter((t) => t.actionItemId)
      .map((t) => [String(t.actionItemId), { status: t.status, code: t.code }])
  );

  return pdfService.streamMomPdf(res, {
    company: req.company,
    project,
    meeting,
    insights: mom.insights,
    attendees: mom.attendees,
    taskByActionItemId,
    createdByName,
    approval: {
      isApproved: meeting.status === "approved",
      name: approvedByName,
      at: meeting.approvedAt || null,
    },
    consent: {
      confirmed: Boolean(meeting.consentAccepted),
      at: meeting.consentAcceptedAt || meeting.createdAt || null,
    },
    template: companyService.normalizeMomTemplate(req.company),
  });
}

async function updateInsights(req, res) {
  const { meeting } = await meetingService.resolveAuthorizedMeeting({
    meetingId: req.params.meetingId,
    user: req.user,
    requiredProjectRoles: [PROJECT_ROLES.MANAGER],
  });
  const data = await meetingService.updateInsights({
    meeting,
    user: req.user,
    updates: req.body,
  });
  return sendSuccess(res, 200, "Insights saved.", data);
}

async function approveMeeting(req, res) {
  const { meeting, project } = await meetingService.resolveAuthorizedMeeting({
    meetingId: req.params.meetingId,
    user: req.user,
    requiredProjectRoles: [PROJECT_ROLES.MANAGER],
  });
  const data = await meetingService.approveMeeting({
    meeting,
    project,
    user: req.user,
    body: req.body,
  });
  return sendSuccess(res, 200, "Meeting approved.", data);
}

async function reprocessMeeting(req, res) {
  const { meeting } = await meetingService.resolveAuthorizedMeeting({
    meetingId: req.params.meetingId,
    user: req.user,
    requiredProjectRoles: [PROJECT_ROLES.MANAGER],
  });
  const data = await meetingService.reprocessMeeting({ meeting });
  return sendSuccess(res, 200, "Meeting reprocessing started.", data);
}

async function updateMeeting(req, res) {
  const { meeting } = await meetingService.resolveAuthorizedMeeting({
    meetingId: req.params.meetingId,
    user: req.user,
    requiredProjectRoles: [PROJECT_ROLES.MANAGER],
  });
  const data = await meetingService.updateMeetingMeta({
    meeting,
    updates: req.body,
  });
  return sendSuccess(res, 200, "Meeting updated.", data);
}

async function deleteMeeting(req, res) {
  const { meeting } = await meetingService.resolveAuthorizedMeeting({
    meetingId: req.params.meetingId,
    user: req.user,
  });
  const data = await meetingService.deleteMeeting({ meeting });
  return sendSuccess(res, 200, "Meeting deleted.", data);
}


async function assertCanEditMeeting({ meeting, user }) {
  if (isCompanyAdmin(user)) return;
  const membership = await ProjectMember.findOne({
    projectId: meeting.projectId,
    userId: user._id,
  }).lean();
  if (!membership || (!isCompanyManager(user) && !isProjectLeader(membership.role))) {
    throw ApiError.forbidden("Only a project manager can change this meeting.");
  }
}

async function listSpeakers(req, res) {
  const { meeting } = await meetingService.resolveAuthorizedMeeting({
    meetingId: req.params.meetingId,
    user: req.user,
  });
  const items = await speakerService.listSpeakers({ meeting });
  return sendSuccess(res, 200, "Speakers fetched.", { items });
}

async function mapSpeaker(req, res) {
  const { meeting } = await meetingService.resolveAuthorizedMeeting({
    meetingId: req.params.meetingId,
    user: req.user,
  });
  await assertCanEditMeeting({ meeting, user: req.user });

  const data = await speakerService.mapSpeaker({
    meeting,
    speakerId: req.params.speakerId,
    mappedUserId: req.body.mappedUserId || null,
    displayName: req.body.displayName,
    actor: req.user,
  });
  return sendSuccess(res, 200, "Speaker updated.", data);
}

async function createUploadTarget(req, res) {
  const { meeting } = await meetingService.resolveAuthorizedMeeting({
    meetingId: req.params.meetingId,
    user: req.user,
  });
  const data = uploadService.createUploadTarget({ meeting, user: req.user });
  return sendSuccess(res, 200, "Upload target created.", data);
}

/**
 * Token-authenticated audio upload (no cookie needed), for mobile clients.
 * Verifies the signed token, stores the file, then hands the meeting back to
 * the normal pipeline via POST /meetings/:id/reprocess.
 */
async function attachAudio(req, res) {
  const payload = uploadService.verifyUploadToken(
    req.headers["x-upload-token"] || req.query.token
  );
  if (!req.file) {
    throw ApiError.audioRequired("Attach the audio file as multipart field 'audio'.");
  }
  if (String(payload.meetingId) !== String(req.params.meetingId)) {
    throw ApiError.forbidden("This upload token is for a different meeting.");
  }

  const meeting = await Meeting.findOne({
    _id: payload.meetingId,
    companyId: payload.companyId,
  });
  if (!meeting) throw ApiError.notFound("Meeting not found.");

  const durationSec = await audioService.probeDurationSec(req.file.path);
  const storedKey = await uploadService.saveFileToGridFS(req.file);

  meeting.audio = {
    key: storedKey,
    url: `/meetings/${meeting._id}/audio`,
    mimeType: req.file.mimetype || "audio/webm",
    sizeBytes: req.file.size || 0,
    originalName: req.file.originalname || "recording.webm",
  };
  meeting.durationSec = durationSec;
  meeting.status = "uploaded";
  meeting.progress = 10;
  meeting.stageMessage = "Audio received";
  meeting.failureReason = "";
  await meeting.save();

  return sendSuccess(res, 200, "Audio attached.", {
    meeting: { _id: meeting._id, status: meeting.status, durationSec },
    next: `POST /meetings/${meeting._id}/reprocess`,
  });
}

/** Retention: remove the recording and everything derived from it. */
async function deleteRecording(req, res) {
  const { meeting } = await meetingService.resolveAuthorizedMeeting({
    meetingId: req.params.meetingId,
    user: req.user,
  });
  await assertCanEditMeeting({ meeting, user: req.user });

  await uploadService.removeStoredFile(meeting.audio?.key);

  await Promise.all([
    Transcript.deleteOne({ meetingId: meeting._id }),
    Insight.deleteOne({ meetingId: meeting._id }),
  ]);

  meeting.audio = { key: "", url: "", mimeType: "", sizeBytes: 0, originalName: "" };
  meeting.transcriptReady = false;
  meeting.insightsReady = false;
  meeting.status = "draft";
  meeting.progress = 0;
  meeting.stageMessage = "Recording deleted";
  await meeting.save();

  return sendSuccess(res, 200, "Recording and derived data deleted.", {
    meeting: { _id: meeting._id, status: meeting.status },
  });
}

export {
  createMeeting,
  listProjectMeetings,
  getMeeting,
  getMeetingStatus,
  getTranscript,
  getAudio,
  getMom,
  getMomPdf,
  updateInsights,
  approveMeeting,
  reprocessMeeting,
  updateMeeting,
  deleteMeeting,
  listSpeakers,
  mapSpeaker,
  createUploadTarget,
  attachAudio,
  deleteRecording,
};
export default {
  createMeeting,
  listProjectMeetings,
  getMeeting,
  getMeetingStatus,
  getTranscript,
  getAudio,
  getMom,
  getMomPdf,
  updateInsights,
  approveMeeting,
  reprocessMeeting,
  updateMeeting,
  deleteMeeting,
  listSpeakers,
  mapSpeaker,
  createUploadTarget,
  attachAudio,
  deleteRecording,
};
