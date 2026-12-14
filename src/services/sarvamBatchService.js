import fs from "fs";
import path from "path";
import axios from "axios";
import { env } from "../config/env.js";
import { ApiError } from "../utils/ApiError.js";

/**
 * Sarvam Saaras v4 — Batch Speech-to-Text.
 *
 * Why batch: it accepts a full meeting recording (up to 2 hours) and it is the
 * only path that returns speaker diarization, which is what makes "map Speaker 2
 * to Riya" possible. REST is capped at 30 seconds and never diarizes, so it stays
 * as the chunked fallback only.
 *
 * Verified flow (tested against the live API):
 *   1. POST /speech-to-text/job/v1                  -> { job_id }
 *   2. POST /speech-to-text/job/v1/upload-files     -> { upload_urls: { file: { file_url } } }
 *   3. PUT  <presigned url>  with x-ms-blob-type: BlockBlob   <-- required, otherwise the
 *      upload returns 200 but the file is never stored and /start fails with "No files found"
 *   4. POST /speech-to-text/job/v1/{job_id}/start   -> job_state: Pending
 *   5. GET  /speech-to-text/job/v1/{job_id}/status  -> Completed | Failed
 *   6. POST /speech-to-text/job/v1/download-files   -> { download_urls: { file: { file_url } } }
 */

const BASE = "https://api.sarvam.ai";

const PATHS = {
  init: "/speech-to-text/job/v1",
  uploadLinks: "/speech-to-text/job/v1/upload-files",
  start: (jobId) => `/speech-to-text/job/v1/${jobId}/start`,
  status: (jobId) => `/speech-to-text/job/v1/${jobId}/status`,
  downloadLinks: "/speech-to-text/job/v1/download-files",
};

const DONE_STATES = new Set(["completed"]);
const FAILED_STATES = new Set(["failed"]);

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

function mimeFor(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const map = {
    ".wav": "audio/wav",
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".mp4": "video/mp4",
    ".webm": "audio/webm",
    ".ogg": "audio/ogg",
    ".flac": "audio/flac",
    ".aac": "audio/aac",
    ".amr": "audio/amr",
  };
  return map[ext] || "application/octet-stream";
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

/**
 * Ask for a presigned upload URL, then PUT the file to it.
 * The Azure blob header is not optional — without it the PUT answers 200 and
 * stores nothing, and the job later fails with "No files found".
 */
async function uploadFile(jobId, filePath) {
  const fileName = path.basename(filePath);

  let uploadUrl;
  try {
    const { data } = await axios.post(
      `${BASE}${PATHS.uploadLinks}`,
      { job_id: jobId, files: [fileName] },
      { headers: { ...headers(), "content-type": "application/json" }, timeout: 60000 }
    );
    const entry = data.upload_urls?.[fileName] || Object.values(data.upload_urls || {})[0];
    uploadUrl = entry?.file_url;
    if (!uploadUrl) throw new Error("Provider did not return an upload URL.");
  } catch (error) {
    throw wrap(error, "upload-link");
  }

  try {
    const body = await fs.promises.readFile(filePath);
    await axios.put(uploadUrl, body, {
      headers: {
        "x-ms-blob-type": "BlockBlob",
        "content-type": mimeFor(filePath),
        "content-length": body.length,
      },
      maxBodyLength: Infinity,
      timeout: 300000,
    });
  } catch (error) {
    throw wrap(error, "upload-put");
  }

  return fileName;
}

async function startJob(jobId) {
  try {
    const { data } = await axios.post(
      `${BASE}${PATHS.start(jobId)}`,
      {},
      { headers: headers(), timeout: 60000 }
    );
    return data;
  } catch (error) {
    throw wrap(error, "start");
  }
}

async function pollJob(jobId) {
  const startedAt = Date.now();
  let lastState = "unknown";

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

    lastState = String(payload.job_state || payload.status || "").toLowerCase();

    if (DONE_STATES.has(lastState)) return payload;
    if (FAILED_STATES.has(lastState)) {
      console.error("[sarvam-batch] job failed:", JSON.stringify(payload).slice(0, 500));
      throw ApiError.transcriptionFailed(
        "The transcription job failed on the provider side. Try reprocessing."
      );
    }
    await sleep(env.sarvamBatchPollMs);
  }

  console.error("[sarvam-batch] timed out, last state:", lastState);
  throw ApiError.transcriptionFailed(
    "Transcription took too long and was stopped. Try a shorter recording or reprocess."
  );
}

/** Collect the output file names the completed job produced. */
function outputFileNames(statusPayload) {
  const names = [];
  for (const detail of statusPayload.job_details || []) {
    for (const output of detail.outputs || []) {
      if (output.file_name) names.push(output.file_name);
    }
  }
  return names;
}

async function downloadOutputs(jobId, statusPayload) {
  const files = outputFileNames(statusPayload);
  if (!files.length) {
    throw ApiError.transcriptionFailed(
      "The provider finished the job but returned no output files. Try reprocessing."
    );
  }

  let urls;
  try {
    const { data } = await axios.post(
      `${BASE}${PATHS.downloadLinks}`,
      { job_id: jobId, files },
      { headers: { ...headers(), "content-type": "application/json" }, timeout: 60000 }
    );
    urls = data.download_urls || {};
  } catch (error) {
    throw wrap(error, "download-link");
  }

  const payloads = [];
  for (const fileName of files) {
    const entry = urls[fileName] || Object.values(urls)[0];
    if (!entry?.file_url) continue;
    try {
      const { data } = await axios.get(entry.file_url, {
        timeout: 120000,
        responseType: "json",
        transformResponse: [(raw) => raw],
      });
      payloads.push(typeof data === "string" ? JSON.parse(data) : data);
    } catch (error) {
      console.error("[sarvam-batch:download]", fileName, error.message);
    }
  }

  if (!payloads.length) {
    throw ApiError.transcriptionFailed(
      "Could not download the transcript from the provider. Try reprocessing."
    );
  }

  return payloads.length === 1 ? payloads[0] : { files: payloads };
}

/**
 * Pull diarized entries out of the provider payload.
 * Documented shape: { diarized_transcript: { entries: [{ transcript,
 * start_time_seconds, end_time_seconds, speaker_id }] } }
 * Also accepts a flat `segments` list or a plain transcript string.
 */
function extractEntries(payload) {
  const roots = payload?.files ? payload.files : [payload];
  const entries = [];

  for (const rootRaw of roots) {
    const root = rootRaw?.data && !rootRaw.diarized_transcript ? rootRaw.data : rootRaw;

    const diarized = root?.diarized_transcript?.entries;
    if (Array.isArray(diarized) && diarized.length) {
      for (const entry of diarized) {
        entries.push({
          text: String(entry.transcript || entry.text || "").trim(),
          startSec: Number(entry.start_time_seconds ?? entry.start ?? 0),
          endSec: Number(entry.end_time_seconds ?? entry.end ?? 0),
          speakerId: String(entry.speaker_id ?? entry.speaker ?? "0"),
        });
      }
      continue;
    }

    const segments = root?.segments || root?.data?.segments;
    if (Array.isArray(segments) && segments.length) {
      for (const segment of segments) {
        entries.push({
          text: String(segment.text || "").trim(),
          startSec: Number(segment.start ?? 0),
          endSec: Number(segment.end ?? 0),
          speakerId: String(segment.speaker_id ?? segment.speaker ?? "0"),
        });
      }
      continue;
    }

    const plain = root?.transcript || root?.data?.transcript;
    if (typeof plain === "string" && plain.trim()) {
      entries.push({ text: plain.trim(), startSec: 0, endSec: 0, speakerId: "0" });
    }
  }

  return entries;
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
  const output = await downloadOutputs(jobId, statusPayload);

  const entries = extractEntries(output);
  if (!entries.length) {
    throw ApiError.transcriptionFailed(
      "The provider returned an empty transcript. Check the audio and try reprocessing."
    );
  }

  const { segments, speakers } = toSegments(entries);
  const language =
    output?.language_code ||
    output?.data?.language_code ||
    options.languageHint ||
    "unknown";

  return {
    segments,
    speakers,
    language,
    provider: "sarvam-batch",
    raw: { jobId, state: statusPayload.job_state || "Completed" },
    meta: { jobId, mode: env.sarvamSttMode, diarized: speakers.length > 1 },
  };
}

export { transcribe, PATHS, extractEntries, toSegments };
export default { transcribe, PATHS, extractEntries, toSegments };
