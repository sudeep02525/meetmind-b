const express = require("express");
const meetingController = require("../controllers/meetingController");
const { requireAuth, requireRole } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const { aiLimiter } = require("../middleware/rateLimiters");
const { USER_ROLES } = require("../constants/enums");
const {
  updateMeetingMetaSchema,
  updateInsightsSchema,
  approveMeetingSchema,
} = require("../validators/meeting.validators");

const router = express.Router();

router.get("/:meetingId", requireAuth, meetingController.getMeeting);
router.get("/:meetingId/status", requireAuth, meetingController.getMeetingStatus);
router.get("/:meetingId/transcript", requireAuth, meetingController.getTranscript);
router.get("/:meetingId/audio", requireAuth, meetingController.getAudio);
router.get("/:meetingId/mom", requireAuth, meetingController.getMom);
router.get("/:meetingId/mom.pdf", requireAuth, meetingController.getMomPdf);

router.patch(
  "/:meetingId/insights",
  requireAuth,
  validate(updateInsightsSchema),
  meetingController.updateInsights
);
router.post(
  "/:meetingId/approve",
  requireAuth,
  validate(approveMeetingSchema),
  meetingController.approveMeeting
);
router.post(
  "/:meetingId/reprocess",
  requireAuth,
  aiLimiter,
  meetingController.reprocessMeeting
);
router.patch(
  "/:meetingId",
  requireAuth,
  validate(updateMeetingMetaSchema),
  meetingController.updateMeeting
);
router.delete(
  "/:meetingId",
  requireAuth,
  requireRole(USER_ROLES.COMPANY_ADMIN),
  meetingController.deleteMeeting
);

module.exports = router;
