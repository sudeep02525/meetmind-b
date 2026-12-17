import fs from "fs";
import path from "path";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { env } from "../config/env.js";
import { ApiError } from "../utils/ApiError.js";

/**
 * Upload-url flow: the client asks for a one-time upload target, PUTs the audio
 * there, then asks the backend to process it. Audio bytes are stored in MongoDB
 * GridFS (keyed as `gridfs:<objectId>`) so every teammate and server instance
 * shares the same recordings.
 */

const TOKEN_PURPOSE = "audio-upload";
const TOKEN_TTL = "30m";
const GRIDFS_PREFIX = "gridfs:";

function getAudioBucket() {
  if (!mongoose.connection?.db) {
    throw ApiError.internal("Database connection is not ready for audio storage.");
  }
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, {
    bucketName: "audio",
  });
}

async function saveFileToGridFS(file) {
  const bucket = getAudioBucket();
  const filename = file.originalname || path.basename(file.path) || "recording.webm";
  const contentType = file.mimetype || "audio/webm";

  const uploadStream = bucket.openUploadStream(filename, {
    contentType,
    metadata: { sizeBytes: file.size || 0 },
  });

  await new Promise((resolve, reject) => {
    const readStream = fs.createReadStream(file.path);
    readStream.on("error", reject);
    uploadStream.on("error", reject);
    uploadStream.on("finish", resolve);
    readStream.pipe(uploadStream);
  });

  await fs.promises.unlink(file.path).catch(() => {});
  return `${GRIDFS_PREFIX}${uploadStream.id.toString()}`;
}

async function materializeAudioFile(fileKey, workDir, originalName = "audio.webm") {
  if (!fileKey) {
    throw new Error("Uploaded audio file reference is missing.");
  }

  if (fileKey.startsWith(GRIDFS_PREFIX)) {
    const idStr = fileKey.slice(GRIDFS_PREFIX.length);
    if (!mongoose.Types.ObjectId.isValid(idStr)) {
      throw new Error("Invalid GridFS audio reference.");
    }
    const bucket = getAudioBucket();
    const id = new mongoose.Types.ObjectId(idStr);
    const fileDoc = await bucket.find({ _id: id }).next();
    if (!fileDoc) {
      throw new Error("Uploaded audio file could not be found in database storage.");
    }

    const ext = path.extname(originalName || fileDoc.filename || "") || ".webm";
    const destPath = path.join(workDir, `source${ext}`);
    await fs.promises.mkdir(workDir, { recursive: true });

    await new Promise((resolve, reject) => {
      const downloadStream = bucket.openDownloadStream(id);
      const writeStream = fs.createWriteStream(destPath);
      downloadStream.on("error", reject);
      writeStream.on("error", reject);
      writeStream.on("finish", resolve);
      downloadStream.pipe(writeStream);
    });
    return destPath;
  }

  if (!fs.existsSync(fileKey)) {
    throw new Error("Uploaded audio file could not be found on disk.");
  }
  return fileKey;
}

async function streamStoredAudio(req, res, { fileKey, mimeType }) {
  if (!fileKey) {
    throw ApiError.notFound("Audio recording not found.");
  }

  const contentType = mimeType || "audio/webm";
  const range = req.headers.range;

  if (fileKey.startsWith(GRIDFS_PREFIX)) {
    const idStr = fileKey.slice(GRIDFS_PREFIX.length);
    if (!mongoose.Types.ObjectId.isValid(idStr)) {
      throw ApiError.notFound("Audio recording not found.");
    }
    const bucket = getAudioBucket();
    const id = new mongoose.Types.ObjectId(idStr);
    const fileDoc = await bucket.find({ _id: id }).next();
    if (!fileDoc) {
      throw ApiError.notFound("Audio recording not found.");
    }

    const totalSize = fileDoc.length;
    const resolvedType = fileDoc.contentType || contentType;
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Content-Type", resolvedType);

    if (range) {
      const match = range.match(/bytes=(\d*)-(\d*)/);
      if (!match) {
        res.status(416).setHeader("Content-Range", `bytes */${totalSize}`).end();
        return;
      }
      const start = match[1] ? Number.parseInt(match[1], 10) : 0;
      const end = match[2]
        ? Math.min(Number.parseInt(match[2], 10), totalSize - 1)
        : totalSize - 1;
      if (start >= totalSize || start > end) {
        res.status(416).setHeader("Content-Range", `bytes */${totalSize}`).end();
        return;
      }
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        "Content-Range": `bytes ${start}-${end}/${totalSize}`,
        "Accept-Ranges": "bytes",
        "Content-Length": chunkSize,
        "Content-Type": resolvedType,
      });
      bucket.openDownloadStream(id, { start, end: end + 1 }).pipe(res);
      return;
    }

    res.writeHead(200, {
      "Content-Length": totalSize,
      "Content-Type": resolvedType,
      "Accept-Ranges": "bytes",
    });
    bucket.openDownloadStream(id).pipe(res);
    return;
  }

  if (!fs.existsSync(fileKey)) {
    throw ApiError.notFound("Audio recording not found.");
  }

  const stat = fs.statSync(fileKey);
  const totalSize = stat.size;
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Content-Type", contentType);

  if (range) {
    const match = range.match(/bytes=(\d*)-(\d*)/);
    if (!match) {
      res.status(416).setHeader("Content-Range", `bytes */${totalSize}`).end();
      return;
    }
    const start = match[1] ? Number.parseInt(match[1], 10) : 0;
    const end = match[2]
      ? Math.min(Number.parseInt(match[2], 10), totalSize - 1)
      : totalSize - 1;
    if (start >= totalSize || start > end) {
      res.status(416).setHeader("Content-Range", `bytes */${totalSize}`).end();
      return;
    }
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${totalSize}`,
      "Accept-Ranges": "bytes",
      "Content-Length": chunkSize,
      "Content-Type": contentType,
    });
    fs.createReadStream(fileKey, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    "Content-Length": totalSize,
    "Content-Type": contentType,
    "Accept-Ranges": "bytes",
  });
  fs.createReadStream(fileKey).pipe(res);
}

function createUploadTarget({ meeting, user }) {
  const token = jwt.sign(
    {
      purpose: TOKEN_PURPOSE,
      meetingId: String(meeting._id),
      companyId: String(meeting.companyId),
      userId: String(user._id),
      nonce: crypto.randomBytes(8).toString("hex"),
    },
    env.jwtAccessSecret,
    { expiresIn: TOKEN_TTL }
  );

  return {
    uploadUrl: `/meetings/${meeting._id}/audio/upload`,
    method: "POST",
    contentType: "multipart/form-data",
    field: "audio",
    token,
    expiresInSec: 30 * 60,
    maxBytes: env.maxUploadMb * 1024 * 1024,
    note:
      "Send the file as multipart/form-data with field 'audio' and header 'x-upload-token: <token>'.",
  };
}

function verifyUploadToken(rawToken) {
  if (!rawToken) {
    throw ApiError.unauthenticated("Upload token is required.");
  }
  try {
    const payload = jwt.verify(rawToken, env.jwtAccessSecret);
    if (payload.purpose !== TOKEN_PURPOSE) {
      throw new Error("wrong purpose");
    }
    return payload;
  } catch {
    throw ApiError.tokenExpired("This upload link has expired. Ask for a new one.");
  }
}

async function removeStoredFile(fileKey) {
  if (!fileKey) return;
  if (fileKey.startsWith(GRIDFS_PREFIX)) {
    const idStr = fileKey.slice(GRIDFS_PREFIX.length);
    if (mongoose.Types.ObjectId.isValid(idStr)) {
      const bucket = getAudioBucket();
      await bucket.delete(new mongoose.Types.ObjectId(idStr)).catch(() => {});
    }
    return;
  }
  const absolute = path.isAbsolute(fileKey) ? fileKey : path.resolve(process.cwd(), fileKey);
  await fs.promises.unlink(absolute).catch(() => {});
}

export {
  saveFileToGridFS,
  materializeAudioFile,
  streamStoredAudio,
  createUploadTarget,
  verifyUploadToken,
  removeStoredFile,
};
export default {
  saveFileToGridFS,
  materializeAudioFile,
  streamStoredAudio,
  createUploadTarget,
  verifyUploadToken,
  removeStoredFile,
};
