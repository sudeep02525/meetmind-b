import { Transcript } from "../models/Transcript.js";
import { Insight } from "../models/Insight.js";
import { ApiError } from "../utils/ApiError.js";
import { speakerNameMap, labelToName } from "./speakerService.js";

/**
 * Evidence: the join between an AI claim and the transcript moment behind it.
 *
 * An evidence id is a segment id ("s12"). The API also accepts
 * "<meetingId>:s12" so a task can carry a globally unique reference.
 * Anything that does not resolve inside this meeting is rejected — never
 * silently dropped, never guessed.
 */

function normalizeEvidenceId(rawId) {
  const value = String(rawId || "").trim();
  if (!value) return "";
  const parts = value.split(":");
  return parts.length > 1 ? parts[parts.length - 1] : value;
}

function segmentsById(segments = []) {
  const map = new Map();
  for (const segment of segments) map.set(segment.segId, segment);
  return map;
}

/** Drop unknown ids; keep the ones that really exist in this transcript. */
function validateSegmentIds(segIds, map) {
  const valid = [];
  const rejected = [];
  for (const segId of segIds || []) {
    const clean = normalizeEvidenceId(segId);
    if (map.has(clean)) valid.push(clean);
    else rejected.push(segId);
  }
  return { valid, rejected };
}

async function getEvidence({ meeting, evidenceId }) {
  const segId = normalizeEvidenceId(evidenceId);
  if (!segId) {
    throw ApiError.validation("Please check the highlighted fields.", [
      { field: "evidenceId", message: "Evidence id is required." },
    ]);
  }

  const transcript = await Transcript.findOne({ meetingId: meeting._id }).lean();
  if (!transcript) {
    throw ApiError.notFound("This meeting has no transcript yet.");
  }

  const segment = (transcript.segments || []).find((item) => item.segId === segId);
  if (!segment) {
    throw ApiError.notFound(
      "That evidence does not belong to this meeting. It may be from an older transcript."
    );
  }

  const names = await speakerNameMap(meeting._id);
  const insights = await Insight.findOne({ meetingId: meeting._id }).lean();

  // which AI claims point at this moment
  const usedBy = [];
  for (const decision of insights?.decisions || []) {
    if ((decision.evidence || []).some((item) => item.segId === segId)) {
      usedBy.push({ kind: "decision", id: String(decision._id), text: decision.text, status: decision.status });
    }
  }
  for (const item of insights?.actionItems || []) {
    if ((item.evidence || []).some((ref) => ref.segId === segId)) {
      usedBy.push({ kind: "actionItem", id: String(item._id), text: item.title, status: item.status });
    }
  }
  for (const question of insights?.openQuestions || []) {
    if ((question.evidence || []).some((ref) => ref.segId === segId)) {
      usedBy.push({ kind: "openQuestion", id: String(question._id), text: question.text });
    }
  }

  return {
    evidenceId: `${meeting._id}:${segId}`,
    segId,
    meetingId: String(meeting._id),
    quote: segment.text,
    startMs: segment.startMs,
    endMs: segment.endMs,
    speaker: segment.speaker,
    speakerName: names[segment.speaker] || labelToName(segment.speaker),
    language: transcript.language || "unknown",
    usedBy,
  };
}

export {
  getEvidence,
  validateSegmentIds,
  segmentsById,
  normalizeEvidenceId,
};
export default {
  getEvidence,
  validateSegmentIds,
  segmentsById,
  normalizeEvidenceId,
};
