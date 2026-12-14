import fs from "fs";
import path from "path";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { ApiError } from "../utils/ApiError.js";

/**
 * Upload-url flow: the client asks for a one-time upload target, PUTs the audio
 * there, then asks the backend to process it. Without object storage the target
 * is this API itself, authorised by a short-lived signed token instead of a
 * cookie — so a mobile client can upload without juggling sessions.
 */

const TOKEN_PURPOSE = "audio-upload";
const TOKEN_TTL = "30m";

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
    uploadUrl: `/api/v1/meetings/${meeting._id}/audio/upload`,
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
  const absolute = path.isAbsolute(fileKey) ? fileKey : path.resolve(process.cwd(), fileKey);
  await fs.promises.unlink(absolute).catch(() => {});
}

export { createUploadTarget, verifyUploadToken, removeStoredFile };
export default { createUploadTarget, verifyUploadToken, removeStoredFile };
