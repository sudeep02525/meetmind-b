const fs = require("fs");
const path = require("path");
const multer = require("multer");
const { env } = require("../config/env");
const { ALLOWED_AUDIO_EXTENSIONS, ALLOWED_AUDIO_MIMES } = require("../constants/enums");
const { ApiError } = require("../utils/ApiError");
const { generateOpaqueToken } = require("../utils/crypto");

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

module.exports = { audioUpload };
