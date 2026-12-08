const meetingService = require("../services/meetingService");
const pdfService = require("../services/pdfService");
const { PROJECT_ROLES } = require("../constants/enums");
const { sendSuccess, sendPaginated } = require("../utils/apiResponse");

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
  const { meeting, project } = await meetingService.resolveAuthorizedMeeting({
    meetingId: req.params.meetingId,
    user: req.user,
  });
  const data = await meetingService.getMeetingDetail({ meeting, project });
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
  const mom = await meetingService.getMeetingMom({ meeting, project });
  return pdfService.streamMomPdf(res, {
    company: req.company,
    project,
    meeting,
    insights: mom.insights,
    attendees: mom.attendees,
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

module.exports = {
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
};
