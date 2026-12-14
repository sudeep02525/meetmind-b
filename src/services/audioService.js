import fs from "fs";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import ffmpegStatic from "ffmpeg-static";

const execFileAsync = promisify(execFile);
const FFMPEG_BIN =
  ffmpegStatic && fs.existsSync(ffmpegStatic) ? ffmpegStatic : "ffmpeg";

function parseFfmpegDurationMs(stderr = "") {
  const match = String(stderr).match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/i);
  if (!match) return 0;
  const hours = Number.parseInt(match[1], 10);
  const mins = Number.parseInt(match[2], 10);
  const secs = Number.parseFloat(match[3]);
  if (!Number.isFinite(hours) || !Number.isFinite(mins) || !Number.isFinite(secs)) return 0;
  return Math.round((hours * 3600 + mins * 60 + secs) * 1000);
}

async function probeDurationMs(filePath) {
  const base = path.basename(String(filePath)).toLowerCase();
  if (base.startsWith("chunk_") && base.endsWith(".wav")) {
    try {
      const stat = await fs.promises.stat(filePath);
      if (stat.size > 44) {
        // Split chunks are 16kHz, 16-bit, mono PCM WAV (32000 bytes/sec)
        return Math.round(((stat.size - 44) / 32000) * 1000);
      }
    } catch {
      // Fall through to ffmpeg probe
    }
  }

  try {
    await execFileAsync(FFMPEG_BIN, ["-i", filePath], { timeout: 30000 });
    return 0;
  } catch (err) {
    return parseFfmpegDurationMs(err?.stderr || err?.message || "");
  }
}

async function probeDurationSec(filePath) {
  const ms = await probeDurationMs(filePath);
  return ms > 0 ? Math.round(ms / 1000) : 0;
}

/**
 * Converts input audio to 16kHz mono WAV and splits into <= 25s chunks.
 * Returns [{ path, offsetMs, durationMs }].
 */
async function splitAudioIntoChunks(inputPath, workDir, chunkSec = 25) {
  await fs.promises.mkdir(workDir, { recursive: true });
  const pattern = path.join(workDir, "chunk_%03d.wav");

  await execFileAsync(
    FFMPEG_BIN,
    [
      "-y",
      "-i",
      inputPath,
      "-vn",
      "-ar",
      "16000",
      "-ac",
      "1",
      "-c:a",
      "pcm_s16le",
      "-f",
      "segment",
      "-segment_time",
      String(chunkSec),
      "-reset_timestamps",
      "1",
      pattern,
    ],
    { timeout: 120000 }
  );

  const files = (await fs.promises.readdir(workDir))
    .filter((f) => f.startsWith("chunk_") && f.endsWith(".wav"))
    .sort();

  const chunks = [];
  let offsetMs = 0;

  for (const file of files) {
    const chunkPath = path.join(workDir, file);
    const durationMs = await probeDurationMs(chunkPath);
    chunks.push({
      path: chunkPath,
      offsetMs,
      durationMs: durationMs || chunkSec * 1000,
    });
    offsetMs += durationMs || chunkSec * 1000;
  }

  return chunks;
}

export {
  probeDurationSec,
  probeDurationMs,
  splitAudioIntoChunks,
};
export default {
  probeDurationSec,
  probeDurationMs,
  splitAudioIntoChunks,
};
