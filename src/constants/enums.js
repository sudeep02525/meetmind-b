const USER_ROLES = {
  COMPANY_ADMIN: "company_admin",
  PROJECT_MANAGER: "project_manager",
  MEMBER: "member",
};

const isCompanyAdmin = (user) => user?.role === USER_ROLES.COMPANY_ADMIN;

const isCompanyManager = (user) =>
  user?.role === USER_ROLES.COMPANY_ADMIN || user?.role === USER_ROLES.PROJECT_MANAGER;

const USER_STATUSES = {
  INVITED: "invited",
  ACTIVE: "active",
  INACTIVE: "inactive",
};

const PROJECT_ROLES = {
  ADMIN: "admin",
  MANAGER: "manager",
  MEMBER: "member",
};

const isProjectLeader = (role) =>
  role === PROJECT_ROLES.MANAGER || role === PROJECT_ROLES.ADMIN;

const PROJECT_STATUSES = {
  ACTIVE: "active",
  ARCHIVED: "archived",
};

const MEETING_STATUSES = {
  DRAFT: "draft",
  UPLOADED: "uploaded",
  TRANSCRIBING: "transcribing",
  ANALYZING: "analyzing",
  DRAFT_READY: "draft_ready",
  IN_REVIEW: "in_review",
  APPROVED: "approved",
  FAILED: "failed",
};

// The project guide names the pipeline slightly differently from the API.
// Both are accepted on input; responses always use the internal name.
const MEETING_STATUS_ALIASES = {
  created: "draft",
  uploading: "draft",
  queued: "uploaded",
  transcript_ready: "analyzing",
  review_required: "draft_ready",
  completed: "approved",
  retrying: "transcribing",
};

const MEETING_STAGE_META = {
  uploaded: { progress: 10, stageMessage: "Audio received" },
  transcribing: { progress: 35, stageMessage: "Converting speech to text" },
  analyzing: { progress: 75, stageMessage: "Extracting decisions and action items" },
  draft_ready: { progress: 100, stageMessage: "Draft ready for review" },
  in_review: { progress: 100, stageMessage: "In review" },
  approved: { progress: 100, stageMessage: "Approved" },
  failed: { progress: 100, stageMessage: "Processing failed" },
};

const DECISION_STATUSES = {
  DRAFT: "draft",
  CONFIRMED: "confirmed",
  REJECTED: "rejected",
};

const ACTION_ITEM_STATUSES = {
  DRAFT: "draft",
  APPROVED: "approved",
  REJECTED: "rejected",
};

const TASK_STATUSES = {
  TODO: "todo",
  IN_PROGRESS: "in_progress",
  BLOCKED: "blocked",
  DONE: "done",
};

const TASK_PRIORITIES = {
  LOW: "low",
  MEDIUM: "medium",
  HIGH: "high",
};

const NOTIFICATION_TYPES = {
  TASK_ASSIGNED: "task_assigned",
  TASK_STATUS_CHANGED: "task_status_changed",
  MEETING_READY_FOR_REVIEW: "meeting_ready_for_review",
  MEETING_APPROVED: "meeting_approved",
  DUE_SOON: "due_soon",
  INVITE_ACCEPTED: "invite_accepted",
};

const ALLOWED_AUDIO_EXTENSIONS = new Set([
  ".webm",
  ".wav",
  ".mp3",
  ".m4a",
  ".ogg",
  ".flac",
  ".mp4",
]);

const ALLOWED_AUDIO_MIMES = new Set([
  "audio/webm",
  "video/webm",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/ogg",
  "audio/flac",
  "audio/x-flac",
  "video/mp4",
  "application/octet-stream",
]);

export {
  MEETING_STATUS_ALIASES,
  USER_ROLES,
  isCompanyAdmin,
  isCompanyManager,
  USER_STATUSES,
  PROJECT_ROLES,
  isProjectLeader,
  PROJECT_STATUSES,
  MEETING_STATUSES,
  MEETING_STAGE_META,
  DECISION_STATUSES,
  ACTION_ITEM_STATUSES,
  TASK_STATUSES,
  TASK_PRIORITIES,
  NOTIFICATION_TYPES,
  ALLOWED_AUDIO_EXTENSIONS,
  ALLOWED_AUDIO_MIMES,
};
export default {
  MEETING_STATUS_ALIASES,
  USER_ROLES,
  isCompanyAdmin,
  isCompanyManager,
  USER_STATUSES,
  PROJECT_ROLES,
  isProjectLeader,
  PROJECT_STATUSES,
  MEETING_STATUSES,
  MEETING_STAGE_META,
  DECISION_STATUSES,
  ACTION_ITEM_STATUSES,
  TASK_STATUSES,
  TASK_PRIORITIES,
  NOTIFICATION_TYPES,
  ALLOWED_AUDIO_EXTENSIONS,
  ALLOWED_AUDIO_MIMES,
};
