import fs from "fs";
import path from "path";
import { env } from "../config/env.js";
import {
  Meeting,
  Company,
  ProjectMember,
  Transcript,
  Insight,
} from "../models/index.js";
import {
  MEETING_STATUSES,
  MEETING_STAGE_META,
  PROJECT_ROLES,
  isProjectLeader,
  NOTIFICATION_TYPES,
} from "../constants/enums.js";
import audioService from "./audioService.js";
import sarvamService from "./sarvamService.js";
import sarvamBatchService from "./sarvamBatchService.js";
import speakerService from "./speakerService.js";
import notificationService from "./notificationService.js";
import uploadService from "./uploadService.js";

const activeJobs = new Set();

async function setMeetingStage(meetingId, status, extra = {}) {
  const meta = MEETING_STAGE_META[status] || { progress: 0, stageMessage: "" };
  await Meeting.updateOne(
    { _id: meetingId },
    {
      $set: {
        status,
        progress: extra.progress ?? meta.progress,
        stageMessage: extra.stageMessage ?? meta.stageMessage,
        ...extra.fields,
      },
    }
  );
}

async function runMeetingPipeline(meetingId) {
  const key = String(meetingId);
  if (activeJobs.has(key)) return;
  activeJobs.add(key);

  const workDir = path.join(env.uploadDir, "tmp", key);

  try {
    const meeting = await Meeting.findById(meetingId);
    if (!meeting) return;

    const company = await Company.findById(meeting.companyId).lean();
    const audioPath = await uploadService.materializeAudioFile(
      meeting.audio?.key,
      workDir,
      meeting.audio?.originalName
    );

    // 1. Transcribing
    await setMeetingStage(meeting._id, MEETING_STATUSES.TRANSCRIBING, { progress: 25 });

    const durationSec = meeting.durationSec || (await audioService.probeDurationSec(audioPath));

    // --- Speech to text -------------------------------------------------
    // Preferred path: Sarvam Batch API. It accepts the whole recording and it
    // is the only path that returns speaker diarization.
    // Fallback: 25-second REST chunks (no diarization) so a provider hiccup
    // never leaves the meeting stuck in "transcribing".
    let sttResult = null;
    let sttStrategy = "chunked";

    if (env.sarvamSttStrategy === "batch") {
      try {
        await setMeetingStage(meeting._id, MEETING_STATUSES.TRANSCRIBING, { progress: 35 });
        sttResult = await sarvamBatchService.transcribe(audioPath, {
          languageHint: meeting.languageHint || "",
          keyterms: meeting.keyterms || [],
        });
        sttStrategy = "batch";
      } catch (batchError) {
        console.warn(
          "[pipeline] batch STT failed, falling back to chunked REST:",
          batchError.message
        );
        sttResult = null;
      }
    }

    if (!sttResult) {
      const chunks = await audioService.splitAudioIntoChunks(audioPath, workDir, 25);

      if (chunks.length === 0) {
        throw new Error("Audio file produced no decodable segments.");
      }

      await setMeetingStage(meeting._id, MEETING_STATUSES.TRANSCRIBING, { progress: 45 });

      sttResult = await sarvamService.transcribeChunks(chunks, {
        languageHint: meeting.languageHint || "",
      });
      sttStrategy = "chunked";
    }

    if (!sttResult.segments || sttResult.segments.length === 0) {
      throw new Error("No speech could be transcribed from the audio.");
    }

    await Transcript.findOneAndUpdate(
      { meetingId: meeting._id },
      {
        $set: {
          meetingId: meeting._id,
          companyId: meeting.companyId,
          language: sttResult.language,
          segments: sttResult.segments,
          fullText: sttResult.fullText,
          provider: sttResult.provider,
          raw: sttResult.raw,
        },
      },
      { upsert: true, returnDocument: "after" }
    );

    // Diarization labels -> Speaker rows a human can map to project members.
    if (Array.isArray(sttResult.speakers) && sttResult.speakers.length) {
      await speakerService.syncSpeakers({ meeting, speakers: sttResult.speakers });
    }

    await setMeetingStage(meeting._id, MEETING_STATUSES.ANALYZING, {
      progress: 65,
      fields: {
        durationSec,
        languageDetected: sttResult.language,
        transcriptReady: true,
        sttStrategy,
      },
    });

    // 2. Extracting Insights
    const memberships = await ProjectMember.find({ projectId: meeting.projectId })
      .populate("userId", "name email")
      .lean();
    const projectMembers = memberships
      .filter((m) => m.userId)
      .map((m) => ({
        userId: m.userId._id,
        name: m.userId.name,
        role: m.role,
      }));

    const extracted = await sarvamService.extractInsights({
      transcript: sttResult,
      meeting,
      company: company || { timezone: "Asia/Kolkata" },
      projectMembers,
    });

    const existingInsight = await Insight.findOne({ meetingId: meeting._id }).select("+history");
    if (existingInsight) {
      const snapshot = {
        version: existingInsight.version,
        summary: existingInsight.summary,
        highlights: existingInsight.highlights,
        decisions: existingInsight.decisions,
        openQuestions: existingInsight.openQuestions,
        actionItems: existingInsight.actionItems,
        model: existingInsight.model,
        generatedAt: existingInsight.generatedAt,
      };
      existingInsight.history = [...(existingInsight.history || []), snapshot].slice(-5);
      existingInsight.version = (existingInsight.version || 1) + 1;
      existingInsight.summary = extracted.summary;
      existingInsight.highlights = extracted.highlights;
      existingInsight.decisions = extracted.decisions;
      existingInsight.openQuestions = extracted.openQuestions;
      existingInsight.actionItems = extracted.actionItems;
      existingInsight.model = extracted.model;
      existingInsight.generatedAt = extracted.generatedAt;
      await existingInsight.save();
    } else {
      await Insight.create({
        meetingId: meeting._id,
        companyId: meeting.companyId,
        version: 1,
        ...extracted,
      });
    }

    await setMeetingStage(meeting._id, MEETING_STATUSES.DRAFT_READY, {
      progress: 100,
      fields: {
        insightsReady: true,
        failureReason: "",
      },
    });

    // Notify project managers that draft is ready for review
    const managerIds = new Set(
      memberships
        .filter((m) => isProjectLeader(m.role) && m.userId)
        .map((m) => String(m.userId._id))
    );
    managerIds.add(String(meeting.createdBy));

    await Promise.all(
      [...managerIds].map((uid) =>
        notificationService.createNotification({
          companyId: meeting.companyId,
          userId: uid,
          type: NOTIFICATION_TYPES.MEETING_READY_FOR_REVIEW,
          title: `Minutes ready: ${meeting.title}`,
          body: "AI extraction finished. Review and approve the draft minutes.",
          link: `/meetings/${meeting._id}/review`,
        })
      )
    );
  } catch (err) {
    const reason = err?.message || "Meeting processing failed.";
    console.error(`[PipelineError] meeting=${key}:`, reason);
    await setMeetingStage(meetingId, MEETING_STATUSES.FAILED, {
      progress: 100,
      stageMessage: reason,
      fields: { failureReason: reason },
    });
  } finally {
    activeJobs.delete(key);
    await fs.promises.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

function enqueueMeetingPipeline(meetingId) {
  setImmediate(() => {
    runMeetingPipeline(meetingId).catch((err) => {
      console.error("[PipelineEnqueueError]", err.message);
    });
  });
}

export {
  runMeetingPipeline,
  enqueueMeetingPipeline,
};
export default {
  runMeetingPipeline,
  enqueueMeetingPipeline,
};
