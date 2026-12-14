const ERROR_CODES = {
  VALIDATION_ERROR: { code: "VALIDATION_ERROR", status: 400 },
  UNAUTHENTICATED: { code: "UNAUTHENTICATED", status: 401 },
  TOKEN_EXPIRED: { code: "TOKEN_EXPIRED", status: 401 },
  FORBIDDEN: { code: "FORBIDDEN", status: 403 },
  PROJECT_ACCESS_DENIED: { code: "PROJECT_ACCESS_DENIED", status: 403 },
  NOT_FOUND: { code: "NOT_FOUND", status: 404 },
  DUPLICATE: { code: "DUPLICATE", status: 409 },
  INVALID_STATE: { code: "INVALID_STATE", status: 409 },
  AUDIO_TOO_LARGE: { code: "AUDIO_TOO_LARGE", status: 413 },
  NOT_PROJECT_MEMBER: { code: "NOT_PROJECT_MEMBER", status: 422 },
  AUDIO_REQUIRED: { code: "AUDIO_REQUIRED", status: 422 },
  RATE_LIMITED: { code: "RATE_LIMITED", status: 429 },
  TRANSCRIPTION_FAILED: { code: "TRANSCRIPTION_FAILED", status: 502 },
  AI_EXTRACTION_FAILED: { code: "AI_EXTRACTION_FAILED", status: 502 },
  INTERNAL_ERROR: { code: "INTERNAL_ERROR", status: 500 },
};

export { ERROR_CODES };
export default { ERROR_CODES };
