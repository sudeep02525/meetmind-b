import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const NODE_ENV = process.env.NODE_ENV || "development";
const IS_PROD = NODE_ENV === "production";

const FRONTEND_URL = (process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/+$/, "");
const rawCors = process.env.CORS_ORIGINS || FRONTEND_URL;
const CORS_ORIGINS = Array.from(
  new Set([
    FRONTEND_URL,
    ...rawCors
      .split(",")
      .map((s) => s.trim().replace(/\/+$/, ""))
      .filter(Boolean),
  ])
);

const env = {
  nodeEnv: NODE_ENV,
  isProd: IS_PROD,
  port: Number.parseInt(process.env.PORT || "5000", 10),
  mongodbUri: process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/meetmind",
  jwtAccessSecret:
    process.env.JWT_ACCESS_SECRET || "dev-meetmind-access-secret-change-in-prod",
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET || "dev-meetmind-refresh-secret-change-in-prod",
  jwtAccessTtl: process.env.JWT_ACCESS_TTL || "15m",
  jwtRefreshTtlDays: Number.parseInt(process.env.JWT_REFRESH_TTL_DAYS || "7", 10),
  frontendUrl: FRONTEND_URL,
  corsOrigins: CORS_ORIGINS,
  uploadDir: path.resolve(process.cwd(), process.env.UPLOAD_DIR || "uploads"),
  maxUploadMb: Number.parseInt(process.env.MAX_UPLOAD_MB || "100", 10),
  sarvamApiKey: process.env.SARVAM_API_KEY || "",
  sarvamSttStrategy: (process.env.SARVAM_STT_STRATEGY || "batch").toLowerCase(),
  sarvamSttMode: process.env.SARVAM_STT_MODE || "codemix",
  sarvamNumSpeakers: Number.parseInt(process.env.SARVAM_NUM_SPEAKERS || "0", 10) || 0,
  sarvamBatchPollMs: Number.parseInt(process.env.SARVAM_BATCH_POLL_MS || "3000", 10),
  sarvamBatchTimeoutMs: Number.parseInt(process.env.SARVAM_BATCH_TIMEOUT_MS || "480000", 10),
  aiMaxChunks: Number.parseInt(process.env.AI_MAX_CHUNKS || "40", 10),
  sarvamSttModel: process.env.SARVAM_STT_MODEL || "saaras:v4",
  sarvamLlmModel: process.env.SARVAM_LLM_MODEL || "sarvam-105b",
  cookieSecure:
    process.env.COOKIE_SECURE !== undefined
      ? process.env.COOKIE_SECURE === "true"
      : IS_PROD,
  cookieSameSite: process.env.COOKIE_SAME_SITE || (IS_PROD ? "none" : "lax"),
};

if (IS_PROD && (!process.env.JWT_ACCESS_SECRET || !process.env.JWT_REFRESH_SECRET)) {
  throw new Error("JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be set in production.");
}

export { env };
export default env;
