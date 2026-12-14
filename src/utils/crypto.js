import crypto from "crypto";

function sha256(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

function generateOpaqueToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString("hex");
}

function slugify(input) {
  return String(input || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function escapeRegex(str) {
  return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export {
  sha256,
  generateOpaqueToken,
  slugify,
  escapeRegex,
};
export default {
  sha256,
  generateOpaqueToken,
  slugify,
  escapeRegex,
};
