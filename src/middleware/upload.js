import fs from "fs";
import path from "path";
import multer from "multer";
import { env } from "../config/env.js";
import { ALLOWED_AUDIO_EXTENSIONS, ALLOWED_AUDIO_MIMES } from "../constants/enums.js";
import { ApiError } from "../utils/ApiError.js";
import { generateOpaqueToken } from "../utils/crypto.js";

fs.mkdirSync(env.uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(env.uploadDir, { recursive: true });
    cb(null, env.uploadDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase() || ".webm";
    const safeExt = ALLOWED_AUDIO_EXTENSIONS.has(ext) ? ext : ".webm";
    cb(null, `${Date.now()}-${generateOpaqueToken(8)}${safeExt}`);
  },
});

function fileFilter(_req, file, cb) {
  const ext = path.extname(file.originalname || "").toLowerCase();
  const mime = (file.mimetype || "").toLowerCase().split(";")[0].trim();

  if (ALLOWED_AUDIO_EXTENSIONS.has(ext) || ALLOWED_AUDIO_MIMES.has(mime)) {
    return cb(null, true);
  }

  return cb(
    ApiError.validation("Unsupported audio format. Allowed: webm, wav, mp3, m4a, ogg, flac, mp4.", [
      { field: "audio", message: "Unsupported audio file format." },
    ])
  );
}

const audioUpload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: env.maxUploadMb * 1024 * 1024,
  },
});

export { audioUpload };
export default { audioUpload };
