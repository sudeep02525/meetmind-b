const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { promisify } = require("util");

const execFileAsync = promisify(execFile);

async function probeDurationSec(filePath) {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        filePath,
      ],
      { timeout: 30000 }
    );
    const val = Number.parseFloat(String(stdout).trim());
    if (!Number.isFinite(val) || val < 0) return 0;
    return Math.round(val);
  } catch {
    return 0;
  }
}

async function probeDurationMs(filePath) {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        filePath,
      ],
      { timeout: 30000 }
    );
    const val = Number.parseFloat(String(stdout).trim());
    if (!Number.isFinite(val) || val < 0) return 0;
    return Math.round(val * 1000);
  } catch {
    return 0;
  }
}

/**
 * Converts input audio to 16kHz mono WAV and splits into <= 25s chunks.
 * Returns [{ path, offsetMs, durationMs }] and cleanup helper.
 */
async function splitAudioIntoChunks(inputPath, workDir, chunkSec = 25) {
  await fs.promises.mkdir(workDir, { recursive: true });
  const pattern = path.join(workDir, "chunk_%03d.wav");

  await execFileAsync(
    "ffmpeg",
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

module.exports = {
  probeDurationSec,
  probeDurationMs,
  splitAudioIntoChunks,
};
