import fs from "fs";
import path from "path";
import axios from "axios";
import FormData from "form-data";
import { env } from "../config/env.js";
import { ApiError } from "../utils/ApiError.js";

/**
 * Sarvam Saaras v4 — Batch Speech-to-Text.
 *
 * Why batch: it accepts a full meeting recording (up to 2 hours) and it is the
 * only path that returns speaker diarization, which is what makes "map Speaker 2
 * to Riya" possible. The REST endpoint is capped at 30 seconds and never
 * diarizes, so it stays as the chunked fallback only.
 *
 * The flow is job based: initialise -> upload -> start -> poll -> download.
 * The paths live in PATHS below so a version bump is a one-line change.
 */

const BASE = "https://api.sarvam.ai";

const PATHS = {
  init: "/speech-to-text/job/v1",
  upload: (jobId) => `/speech-to-text/job/v1/${jobId}/upload-files`,
  start: (jobId) => `/speech-to-text/job/v1/${jobId}/start`,
  status: (jobId) => `/speech-to-text/job/v1/${jobId}/status`,
  download: (jobId) => `/speech-to-text/job/v1/${jobId}/download-files`,
};

const TERMINAL_OK = new Set(["completed", "succeeded", "success", "done", "finished"]);
const TERMINAL_FAIL = new Set(["failed", "error", "cancelled", "canceled", "timeout"]);

function headers() {
  if (!env.sarvamApiKey) {
    throw ApiError.transcriptionFailed(
      "Sarvam API key is not configured. Set SARVAM_API_KEY in .env."
    );
  }
  return { "api-subscription-key": env.sarvamApiKey };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function wrap(error, step) {
  const status = error.response?.status;
  const providerMessage =
    error.response?.data?.error?.message ||
    error.response?.data?.message ||
    error.message;
  console.error(`[sarvam-batch:${step}]`, status || "-", providerMessage);
  return ApiError.transcriptionFailed(
    step === "init"
      ? "Could not start the transcription job. Try again."
      : "Transcription failed on the provider side. Try reprocessing."
  );
}

async function initJob({ languageHint, numSpeakers, keyterms }) {
  const jobParameters = {
    model: env.sarvamSttModel,
    mode: env.sarvamSttMode,
    with_diarization: true,
    timestamp_granularity: "segment",
  };
  if (languageHint) jobParameters.language_code = languageHint;
  if (numSpeakers > 0) jobParameters.num_speakers = numSpeakers;
  if (Array.isArray(keyterms) && keyterms.length) jobParameters.keyterms = keyterms;

  try {
    const { data } = await axios.post(
      `${BASE}${PATHS.init}`,
      { job_parameters: jobParameters },
      { headers: headers(), timeout: 60000 }
    );
    const jobId = data.job_id || data.jobId || data.id || data?.data?.job_id;
    if (!jobId) throw new Error("Provider did not return a job id.");
    return jobId;
  } catch (error) {
    throw wrap(error, "init");
  }
}

async function uploadFile(jobId, filePath) {
  const form = new FormData();
  form.append("file", fs.createReadStream(filePath));
  try {
    await axios.post(`${BASE}${PATHS.upload(jobId)}`, form, {
      headers: { ...form.getHeaders(), ...headers() },
      maxBodyLength: Infinity,
      maxContentLength: Infinity,
      timeout: 300000,
    });
  } catch (error) {
    throw wrap(error, "upload");
  }
}

async function startJob(jobId) {
  try {
    await axios.post(`${BASE}${PATHS.start(jobId)}`, {}, { headers: headers(), timeout: 60000 });
  } catch (error) {
    throw wrap(error, "start");
  }
}

async function pollJob(jobId) {
  const startedAt = Date.now();
  let lastStatus = "unknown";

  while (Date.now() - startedAt < env.sarvamBatchTimeoutMs) {
    let payload;
    try {
      const { data } = await axios.get(`${BASE}${PATHS.status(jobId)}`, {
        headers: headers(),
        timeout: 60000,
      });
      payload = data;
    } catch (error) {
      throw wrap(error, "status");
    }

    lastStatus = String(
      payload.status || payload.job_status || payload?.data?.status || ""
    ).toLowerCase();

    if (TERMINAL_OK.has(lastStatus)) return payload;
    if (TERMINAL_FAIL.has(lastStatus)) {
      console.error("[sarvam-batch] job failed:", lastStatus, JSON.stringify(payload).slice(0, 400));
      throw ApiError.transcriptionFailed(
        "The transcription job failed on the provider side. Try reprocessing."
      );
    }
    await sleep(env.sarvamBatchPollMs);
  }

  console.error("[sarvam-batch] timed out, last status:", lastStatus);
  throw ApiError.transcriptionFailed(
    "Transcription took too long and was stopped. Try a shorter recording or reprocess."
  );
}

async function downloadOutputs(jobId) {
  try {
    const { data } = await axios.get(`${BASE}${PATHS.download(jobId)}`, {
      headers: headers(),
      timeout: 120000,
      responseType: "json",
    });
    return data;
  } catch (error) {
    throw wrap(error, "download");
  }
}

/**
 * Pull diarized entries out of whatever shape the provider returned.
 * Documented shape: { diarized_transcript: { entries: [{ transcript,
 * start_time_seconds, end_time_seconds, speaker_id }] } }
 * We also accept a flat `segments` list so a REST-shaped payload still works.
 */
function extractEntries(payload) {
  const root = payload?.data && !payload.diarized_transcript ? payload.data : payload;

  const diarized = root?.diarized_transcript?.entries;
  if (Array.isArray(diarized) && diarized.length) {
    return diarized.map((entry) => ({
      text: String(entry.transcript || entry.text || "").trim(),
      startSec: Number(entry.start_time_seconds ?? entry.start ?? 0),
      endSec: Number(entry.end_time_seconds ?? entry.end ?? 0),
      speakerId: String(entry.speaker_id ?? entry.speaker ?? "0"),
    }));
  }

  const segments = root?.segments || root?.data?.segments;
  if (Array.isArray(segments) && segments.length) {
    return segments.map((segment) => ({
      text: String(segment.text || "").trim(),
      startSec: Number(segment.start ?? 0),
      endSec: Number(segment.end ?? 0),
      speakerId: String(segment.speaker_id ?? segment.speaker ?? "0"),
    }));
  }

  const plain = root?.transcript || root?.data?.transcript;
  if (typeof plain === "string" && plain.trim()) {
    return [{ text: plain.trim(), startSec: 0, endSec: 0, speakerId: "0" }];
  }

  return [];
}

function toSegments(entries) {
  const speakers = new Map();

  const segments = entries
    .filter((entry) => entry.text)
    .map((entry, index) => {
      const label = `SPEAKER_${String(entry.speakerId).padStart(2, "0")}`;
      if (!speakers.has(label)) {
        speakers.set(label, {
          diarizationLabel: label,
          speakerId: `spk_${speakers.size + 1}`,
          segmentCount: 0,
        });
      }
      speakers.get(label).segmentCount += 1;

      return {
        segId: `s${index}`,
        index,
        startMs: Math.max(0, Math.round(entry.startSec * 1000)),
        endMs: Math.max(0, Math.round((entry.endSec || entry.startSec) * 1000)),
        speaker: label,
        text: entry.text,
      };
    });

  return { segments, speakers: Array.from(speakers.values()) };
}

async function transcribe(filePath, options = {}) {
  if (!fs.existsSync(filePath)) {
    throw ApiError.transcriptionFailed("The recording file is missing on the server.");
  }

  const jobId = await initJob({
    languageHint: options.languageHint,
    numSpeakers: options.numSpeakers || env.sarvamNumSpeakers,
    keyterms: options.keyterms,
  });

  await uploadFile(jobId, filePath);
  await startJob(jobId);
  const statusPayload = await pollJob(jobId);
  const output = await downloadOutputs(jobId);

  const entries = extractEntries(output);
  if (!entries.length) {
    throw ApiError.transcriptionFailed(
      "The provider returned an empty transcript. Check the audio and try reprocessing."
    );
  }

  const { segments, speakers } = toSegments(entries);
  const language =
    statusPayload?.language_code ||
    output?.language_code ||
    output?.data?.language_code ||
    options.languageHint ||
    "unknown";

  return {
    segments,
    speakers,
    language,
    provider: "sarvam-batch",
    raw: { jobId, status: statusPayload?.status || "completed" },
    meta: { jobId, mode: env.sarvamSttMode, diarized: speakers.length > 1 },
  };
}

export { transcribe, PATHS, extractEntries, toSegments };
export default { transcribe, PATHS, extractEntries, toSegments };
