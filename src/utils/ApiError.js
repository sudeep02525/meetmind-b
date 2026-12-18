class ApiError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static validation(message = "Please check the highlighted fields.", details = null) {
    return new ApiError(400, "VALIDATION_ERROR", message, details);
  }

  static badRequest(message = "Bad request.", details = null) {
    return new ApiError(400, "VALIDATION_ERROR", message, details);
  }

  static unauthenticated(message = "Authentication required.") {
    return new ApiError(401, "UNAUTHENTICATED", message);
  }

  static tokenExpired(message = "Session expired. Please refresh.") {
    return new ApiError(401, "TOKEN_EXPIRED", message);
  }

  static forbidden(message = "You do not have permission to perform this action.") {
    return new ApiError(403, "FORBIDDEN", message);
  }

  static projectAccessDenied(message = "You are not a member of this project.") {
    return new ApiError(403, "PROJECT_ACCESS_DENIED", message);
  }

  static notFound(message = "Resource not found.") {
    return new ApiError(404, "NOT_FOUND", message);
  }

  static duplicate(message = "Resource already exists.", details = null) {
    return new ApiError(409, "DUPLICATE", message, details);
  }

  static invalidState(message = "Invalid state transition.") {
    return new ApiError(409, "INVALID_STATE", message);
  }

  static audioTooLarge(message = "Audio file exceeds the maximum allowed size.") {
    return new ApiError(413, "AUDIO_TOO_LARGE", message);
  }

  static notProjectMember(message = "Assignee must be a member of this project.") {
    return new ApiError(422, "NOT_PROJECT_MEMBER", message);
  }

  static audioRequired(message = "An audio file is required to create a meeting.") {
    return new ApiError(422, "AUDIO_REQUIRED", message);
  }

  static transcriptionFailed(message = "Audio transcription failed.") {
    return new ApiError(502, "TRANSCRIPTION_FAILED", message);
  }

  static aiExtractionFailed(message = "AI insight extraction failed.") {
    return new ApiError(502, "AI_EXTRACTION_FAILED", message);
  }
}

export { ApiError };
export default { ApiError };
