import fs from "fs";
import path from "path";
import { z } from "zod";
import { env } from "../config/env.js";
import { resolveDueDate } from "../utils/dateResolver.js";
import { ApiError } from "../utils/ApiError.js";
import {
  DECISION_STATUSES,
  ACTION_ITEM_STATUSES,
  TASK_PRIORITIES,
} from "../constants/enums.js";

const SARVAM_STT_URL = "https://api.sarvam.ai/speech-to-text";
const SARVAM_CHAT_URL = "https://api.sarvam.ai/v1/chat/completions";

const llmInsightOutputSchema = z.object({
  summary: z.string().min(1).max(1200),
  highlights: z
    .array(
      z.object({
        text: z.string().min(1),
        evidenceSegIds: z.array(z.string()).default([]),
      })
    )
    .default([]),
  decisions: z
    .array(
      z.object({
        text: z.string().min(1),
        confidence: z.number().min(0).max(1).optional().default(0.75),
        evidenceSegIds: z.array(z.string()).default([]),
      })
    )
    .default([]),
  openQuestions: z
    .array(
      z.object({
        text: z.string().min(1),
        evidenceSegIds: z.array(z.string()).default([]),
      })
    )
    .default([]),
  actionItems: z
    .array(
      z.object({
        title: z.string().min(1),
        description: z.string().optional().default(""),
        ownerNameRaw: z.string().nullable().optional().default(""),
        dueDateRaw: z.string().nullable().optional().default(null),
        priority: z.enum(["low", "medium", "high"]).optional().default("medium"),
        confidence: z.number().min(0).max(1).optional().default(0.75),
        evidenceSegIds: z.array(z.string()).default([]),
      })
    )
    .default([]),
});

const INSIGHTS_JSON_SCHEMA = {
  name: "meeting_insights",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["summary", "highlights", "decisions", "openQuestions", "actionItems"],
    properties: {
      summary: { type: "string" },
      highlights: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["text", "evidenceSegIds"],
          properties: {
            text: { type: "string" },
            evidenceSegIds: { type: "array", items: { type: "string" } },
          },
        },
      },
      decisions: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["text", "confidence", "evidenceSegIds"],
          properties: {
            text: { type: "string" },
            confidence: { type: "number" },
            evidenceSegIds: { type: "array", items: { type: "string" } },
          },
        },
      },
      openQuestions: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["text", "evidenceSegIds"],
          properties: {
            text: { type: "string" },
            evidenceSegIds: { type: "array", items: { type: "string" } },
          },
        },
      },
      actionItems: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: [
            "title",
            "description",
            "ownerNameRaw",
            "dueDateRaw",
            "priority",
            "confidence",
            "evidenceSegIds",
          ],
          properties: {
            title: { type: "string" },
            description: { type: "string" },
            ownerNameRaw: { type: ["string", "null"] },
            dueDateRaw: { type: ["string", "null"] },
            priority: { type: "string", enum: ["low", "medium", "high"] },
            confidence: { type: "number" },
            evidenceSegIds: { type: "array", items: { type: "string" } },
          },
        },
      },
    },
  },
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callSarvamSttChunk(chunkPath, { languageHint }) {
  if (!env.sarvamApiKey) {
    throw ApiError.transcriptionFailed(
      "Sarvam API key is not configured. Set SARVAM_API_KEY in .env."
    );
  }

  const audioBuffer = await fs.promises.readFile(chunkPath);
  const maxAttempts = 3;
  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const form = new FormData();
      form.append("file", new Blob([audioBuffer], { type: "audio/wav" }), path.basename(chunkPath));
      form.append("model", env.sarvamSttModel);
      form.append("mode", "codemix");
      form.append("timestamp_granularity", "word");
      if (languageHint && languageHint.trim()) {
        form.append("language_code", languageHint.trim());
      }

      const response = await fetch(SARVAM_STT_URL, {
        method: "POST",
        headers: {
          "api-subscription-key": env.sarvamApiKey,
        },
        body: form,
        signal: AbortSignal.timeout(60000),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => "");
        const isRetryable = response.status === 429 || response.status >= 500;
        const msg = `Sarvam STT returned ${response.status}: ${errBody.slice(0, 200)}`;
        if (isRetryable && attempt < maxAttempts) {
          await sleep(800 * attempt);
          continue;
        }
        throw ApiError.transcriptionFailed(msg);
      }

      return await response.json();
    } catch (err) {
      lastError = err;
      if (err instanceof ApiError && attempt >= maxAttempts) {
        throw err;
      }
      if (attempt < maxAttempts) {
        await sleep(800 * attempt);
      }
    }
  }

  throw lastError || ApiError.transcriptionFailed("Sarvam speech-to-text failed.");
}

function extractWordsFromSarvamPayload(data) {
  if (Array.isArray(data?.words) && data.words.length > 0) {
    return data.words
      .map((w) => ({
        text: String(w.text ?? w.word ?? "").trim(),
        startSec: Number(w.start ?? w.start_time ?? 0),
        endSec: Number(w.end ?? w.end_time ?? w.start ?? 0),
      }))
      .filter((w) => w.text.length > 0);
  }

  if (data?.timestamps && Array.isArray(data.timestamps.words)) {
    const wordsArr = data.timestamps.words;
    const starts = data.timestamps.start_time_seconds || [];
    const ends = data.timestamps.end_time_seconds || [];
    return wordsArr
      .map((word, idx) => ({
        text: String(word || "").trim(),
        startSec: Number(starts[idx] ?? 0),
        endSec: Number(ends[idx] ?? starts[idx] ?? 0),
      }))
      .filter((w) => w.text.length > 0);
  }

  return [];
}

/**
 * Transcribes chunked WAV files with Sarvam Saaras v4 and groups words into segments
 * breaking on >= 800ms pause or >= 28 words.
 */
async function transcribeChunks(chunks, { languageHint }) {
  const allWords = [];
  let detectedLanguage = languageHint || "";
  const rawChunks = [];

  for (const chunk of chunks) {
    const data = await callSarvamSttChunk(chunk.path, { languageHint });
    rawChunks.push(data);
    if (!detectedLanguage && data?.language_code) {
      detectedLanguage = data.language_code;
    }

    const words = extractWordsFromSarvamPayload(data);
    if (words.length > 0) {
      for (const w of words) {
        allWords.push({
          text: w.text,
          startMs: Math.round(chunk.offsetMs + w.startSec * 1000),
          endMs: Math.round(chunk.offsetMs + w.endSec * 1000),
        });
      }
    } else if (data?.transcript && String(data.transcript).trim()) {
      // Fallback if word timestamps weren't returned for a chunk
      allWords.push({
        text: String(data.transcript).trim(),
        startMs: chunk.offsetMs,
        endMs: chunk.offsetMs + chunk.durationMs,
        forceBreakAfter: true,
      });
    }
  }

  const segments = [];
  let currentWords = [];
  let segStartMs = 0;
  let segEndMs = 0;

  const flushSegment = () => {
    if (currentWords.length === 0) return;
    const index = segments.length;
    segments.push({
      segId: `s${index}`,
      index,
      startMs: segStartMs,
      endMs: Math.max(segEndMs, segStartMs),
      speaker: "SPEAKER_00",
      text: currentWords.join(" ").replace(/\s+/g, " ").trim(),
    });
    currentWords = [];
  };

  for (let i = 0; i < allWords.length; i += 1) {
    const w = allWords[i];
    if (currentWords.length === 0) {
      segStartMs = w.startMs;
      segEndMs = w.endMs;
      currentWords.push(w.text);
    } else {
      const pauseMs = w.startMs - segEndMs;
      if (pauseMs >= 800 || currentWords.length >= 28) {
        flushSegment();
        segStartMs = w.startMs;
        segEndMs = w.endMs;
        currentWords.push(w.text);
      } else {
        currentWords.push(w.text);
        segEndMs = Math.max(segEndMs, w.endMs);
      }
    }

    if (w.forceBreakAfter) {
      flushSegment();
    }
  }
  flushSegment();

  const fullText = segments.map((s) => s.text).join(" ").trim();

  return {
    language: detectedLanguage || "unknown",
    segments,
    fullText,
    provider: "sarvam-rest",
    raw: rawChunks,
  };
}

function buildSegmentMap(segments) {
  const map = new Map();
  for (const s of segments || []) {
    map.set(s.segId, s);
  }
  return map;
}

function resolveEvidenceFromIds(segIds, segmentMap) {
  const seen = new Set();
  const evidence = [];
  for (const id of segIds || []) {
    const cleanId = String(id || "").trim();
    if (!cleanId || seen.has(cleanId)) continue;
    const seg = segmentMap.get(cleanId);
    if (!seg) continue; // Drop unknown segIds
    seen.add(cleanId);
    evidence.push({
      segId: seg.segId,
      quote: seg.text, // Always derived from stored segment, never trusted from model
      startMs: seg.startMs,
      speaker: seg.speaker || "SPEAKER_00",
    });
  }
  return evidence;
}

function isOwnerMentionedInTranscript(ownerNameRaw, fullTranscriptText) {
  if (!ownerNameRaw || typeof ownerNameRaw !== "string") return false;
  const cleaned = ownerNameRaw.trim().toLowerCase();
  if (!cleaned || ["unassigned", "unknown", "tbd", "none", "team"].includes(cleaned)) {
    return false;
  }
  const haystack = String(fullTranscriptText || "").toLowerCase();
  if (!haystack) return false;
  if (haystack.includes(cleaned)) return true;

  const tokens = cleaned.split(/\s+/).filter((t) => t.length >= 2);
  return tokens.some((token) => {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, "u").test(haystack);
  });
}

function resolveOwnerUserId(ownerNameRaw, projectMembers) {
  if (!ownerNameRaw || typeof ownerNameRaw !== "string") return null;
  const query = ownerNameRaw.trim().toLowerCase();
  if (!query || ["unassigned", "unknown", "tbd", "none", "team"].includes(query)) {
    return null;
  }

  // Exact full-name match
  const exactMatches = projectMembers.filter(
    (m) => m.name && m.name.trim().toLowerCase() === query
  );
  if (exactMatches.length === 1) return exactMatches[0].userId;

  // Unique first-name or substring match
  const partialMatches = projectMembers.filter((m) => {
    const full = (m.name || "").trim().toLowerCase();
    const first = full.split(/\s+/)[0];
    return first === query || full.includes(query);
  });
  if (partialMatches.length === 1) return partialMatches[0].userId;

  return null;
}

async function callSarvamChat(messages) {
  if (!env.sarvamApiKey) {
    throw ApiError.aiExtractionFailed(
      "Sarvam API key is not configured. Set SARVAM_API_KEY in .env."
    );
  }

  const response = await fetch(SARVAM_CHAT_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.sarvamApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: env.sarvamLlmModel,
      messages,
      temperature: 0.2,
      reasoning_effort: "low",
      max_tokens: 4096,
      response_format: {
        type: "json_schema",
        json_schema: INSIGHTS_JSON_SCHEMA,
      },
    }),
    signal: AbortSignal.timeout(90000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw ApiError.aiExtractionFailed(
      `Sarvam LLM returned ${response.status}: ${errText.slice(0, 200)}`
    );
  }

  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  if (!content) {
    throw ApiError.aiExtractionFailed("Sarvam LLM returned an empty response.");
  }

  return content;
}

async function extractInsights({ transcript, meeting, company, projectMembers }) {
  const segmentMap = buildSegmentMap(transcript.segments);
  const memberNames = projectMembers.map((m) => m.name).filter(Boolean);
  const transcriptLines = (transcript.segments || [])
    .map((s) => `[${s.segId}] (${s.speaker}, ${s.startMs}ms): ${s.text}`)
    .join("\n");

  const systemPrompt = [
    "You are Verbexa, a strict factual meeting analyst.",
    "Extract summary, highlights, decisions, openQuestions, and actionItems from the transcript.",
    "NON-NEGOTIABLE RULES:",
    "1. Only use information explicitly present in the transcript. Never invent or infer unstated facts.",
    "2. Every highlight, decision, openQuestion, and actionItem MUST cite at least one real segId from the transcript in evidenceSegIds.",
    "3. Tentative statements (e.g. 'We may launch Friday', 'confirm nahi hai') are openQuestions, NOT decisions. Committed tasks (e.g. 'Riya will finish by Wednesday') are both a decision and an actionItem.",
    "4. ownerNameRaw may ONLY be a person explicitly spoken/named in the transcript text (or null if no person's name was spoken). NEVER guess or pick a name from Project Members if it was not spoken in the transcript.",
    "5. dueDateRaw may ONLY come from what was said (e.g. 'Wednesday', 'kal', '10 December', or null if none).",
    "6. Keep summary concise (3-6 sentences).",
  ].join("\n");

  const userPrompt = [
    `Meeting Title: ${meeting.title}`,
    meeting.agenda ? `Agenda: ${meeting.agenda}` : "",
    `Meeting Date (UTC): ${new Date(meeting.meetingDate).toISOString()}`,
    `Company Timezone: ${company.timezone || "Asia/Kolkata"}`,
    `Project Members: ${memberNames.length > 0 ? memberNames.join(", ") : "None listed"}`,
    "",
    "Transcript:",
    transcriptLines,
  ]
    .filter(Boolean)
    .join("\n");

  const messages = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ];

  let parsedOutput = null;
  let lastValidationErr = null;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const rawContent = await callSarvamChat(messages);
    try {
      const jsonObj = JSON.parse(rawContent);
      const validated = llmInsightOutputSchema.safeParse(jsonObj);
      if (validated.success) {
        parsedOutput = validated.data;
        break;
      }
      lastValidationErr = JSON.stringify(validated.error.issues);
    } catch (e) {
      lastValidationErr = e.message;
    }

    if (attempt === 1) {
      messages.push({ role: "assistant", content: rawContent });
      messages.push({
        role: "user",
        content: `Your JSON failed schema validation with error: ${lastValidationErr}. Fix it and return valid JSON matching the schema.`,
      });
    }
  }

  if (!parsedOutput) {
    throw ApiError.aiExtractionFailed(
      `LLM output could not be validated: ${lastValidationErr || "invalid JSON"}`
    );
  }

  const timezone = company.timezone || "Asia/Kolkata";
  const meetingDate = meeting.meetingDate || new Date();
  const fullTranscriptText = (transcript.segments || []).map((s) => s.text || "").join(" ");

  return {
    summary: parsedOutput.summary.slice(0, 1200),
    highlights: parsedOutput.highlights.map((h) => ({
      text: h.text,
      evidence: resolveEvidenceFromIds(h.evidenceSegIds, segmentMap),
    })),
    decisions: parsedOutput.decisions.map((d) => ({
      text: d.text,
      status: DECISION_STATUSES.DRAFT,
      confidence: d.confidence ?? 0.75,
      evidence: resolveEvidenceFromIds(d.evidenceSegIds, segmentMap),
    })),
    openQuestions: parsedOutput.openQuestions.map((q) => ({
      text: q.text,
      status: DECISION_STATUSES.DRAFT,
      evidence: resolveEvidenceFromIds(q.evidenceSegIds, segmentMap),
    })),
    actionItems: parsedOutput.actionItems.map((a) => {
      const spokenOwner = isOwnerMentionedInTranscript(a.ownerNameRaw, fullTranscriptText)
        ? a.ownerNameRaw
        : "";
      return {
        title: a.title,
        description: a.description || "",
        ownerUserId: resolveOwnerUserId(spokenOwner, projectMembers),
        ownerNameRaw: spokenOwner,
        dueDate: resolveDueDate(a.dueDateRaw, meetingDate, timezone),
        priority: Object.values(TASK_PRIORITIES).includes(a.priority)
          ? a.priority
          : TASK_PRIORITIES.MEDIUM,
        status: ACTION_ITEM_STATUSES.DRAFT,
        confidence: a.confidence ?? 0.75,
        evidence: resolveEvidenceFromIds(a.evidenceSegIds, segmentMap),
      };
    }),
    model: env.sarvamLlmModel,
    generatedAt: new Date(),
  };
}

export {
  transcribeChunks,
  extractInsights,
  resolveEvidenceFromIds,
  buildSegmentMap,
};
export default {
  transcribeChunks,
  extractInsights,
  resolveEvidenceFromIds,
  buildSegmentMap,
};
