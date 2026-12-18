import multer from "multer";
import { ZodError } from "zod";
import { ApiError } from "../utils/ApiError.js";
import { env } from "../config/env.js";

function notFoundHandler(_req, _res, next) {
  next(ApiError.notFound("Endpoint not found."));
}

function errorHandler(err, _req, res, _next) {
  let status = err.status || 500;
  let code = err.code || "INTERNAL_ERROR";
  let message = err.message || "Something went wrong. Please try again.";
  let details = err.details || null;

  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      status = 413;
      code = "AUDIO_TOO_LARGE";
      message = `Audio file exceeds maximum size of ${env.maxUploadMb}MB.`;
    } else {
      status = 400;
      code = "VALIDATION_ERROR";
      message = err.message || "Invalid file upload.";
    }
  } else if (err.type === "entity.too.large") {
    status = 413;
    code = "VALIDATION_ERROR";
    message = "Uploaded payload is too large (max 10 MB).";
  } else if (err instanceof ZodError) {
    status = 400;
    code = "VALIDATION_ERROR";
    message = "Please check the highlighted fields.";
    details = err.issues.map((i) => ({
      field: i.path.join(".") || "body",
      message: i.message,
    }));
  } else if (err.name === "ValidationError" && err.errors) {
    status = 400;
    code = "VALIDATION_ERROR";
    message = "Please check the highlighted fields.";
    details = Object.entries(err.errors).map(([field, e]) => ({
      field,
      message: e.message,
    }));
  } else if (err.name === "CastError") {
    status = 404;
    code = "NOT_FOUND";
    message = "Resource not found.";
    details = null;
  } else if (err.code === 11000) {
    status = 409;
    code = "DUPLICATE";
    const dupFields = Object.keys(err.keyPattern || {});
    const field = dupFields[dupFields.length - 1] || "resource";
    message = `${field} already exists.`;
    details = [{ field, message }];
  } else if (
    err.type === "entity.parse.failed" ||
    (err instanceof SyntaxError && "body" in err)
  ) {
    // express.json() rejected the payload — that is a client error, not a 500
    status = 400;
    code = "VALIDATION_ERROR";
    message = "Request body is not valid JSON.";
    details = null;
  } else if (err.type === "entity.too.large") {
    status = 413;
    code = "VALIDATION_ERROR";
    message = "Request body is too large.";
    details = null;
  } else if (!(err instanceof ApiError)) {
    if (!env.isProd) {
      console.error("[UnhandledError]", err.name, err.message);
    } else {
      console.error("[UnhandledError]", err.message);
    }
    status = 500;
    code = "INTERNAL_ERROR";
    message = "Internal server error.";
    details = null;
  }

  const payload = {
    success: false,
    message,
    code,
  };

  if (details) {
    payload.details = details;
  }

  return res.status(status).json(payload);
}

export { notFoundHandler, errorHandler };
export default { notFoundHandler, errorHandler };
