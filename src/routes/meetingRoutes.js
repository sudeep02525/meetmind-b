import express from "express";
import meetingController from "../controllers/meetingController.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { aiLimiter } from "../middleware/rateLimiters.js";
import { audioUpload } from "../middleware/upload.js";
import { USER_ROLES } from "../constants/enums.js";
import {
  updateMeetingMetaSchema,
  updateInsightsSchema,
  approveMeetingSchema,
} from "../validators/meeting.validators.js";

const router = express.Router();

router.get("/:meetingId", requireAuth, meetingController.getMeeting);
router.get("/:meetingId/status", requireAuth, meetingController.getMeetingStatus);
router.get("/:meetingId/transcript", requireAuth, meetingController.getTranscript);
router.get("/:meetingId/audio", requireAuth, meetingController.getAudio);
router.get("/:meetingId/mom", requireAuth, meetingController.getMom);
router.get("/:meetingId/mom.pdf", requireAuth, meetingController.getMomPdf);

// speakers (diarization labels -> real project members)
router.get("/:meetingId/speakers", requireAuth, meetingController.listSpeakers);
router.patch("/:meetingId/speakers/:speakerId", requireAuth, meetingController.mapSpeaker);

// evidence: one transcript moment, with the claims that cite it
router.get("/:meetingId/evidence/:evidenceId", requireAuth, meetingController.getEvidence);

// upload-url flow (token authorises the upload, no cookie needed)
router.post("/:meetingId/upload-url", requireAuth, meetingController.createUploadTarget);
router.post(
  "/:meetingId/audio/upload",
  audioUpload.single("audio"),
  meetingController.attachAudio
);

// retention: remove the recording and derived data
router.delete("/:meetingId/recording", requireAuth, meetingController.deleteRecording);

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

export default router;
