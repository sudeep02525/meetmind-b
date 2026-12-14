import mongoose from "mongoose";
import { TASK_STATUSES, TASK_PRIORITIES } from "../constants/enums.js";

const taskEvidenceSchema = new mongoose.Schema(
  {
    segId: { type: String, required: true },
    quote: { type: String, default: "" },
    startMs: { type: Number, default: 0 },
    speaker: { type: String, default: "" },
  },
  { _id: false }
);

const taskCommentSchema = new mongoose.Schema(
  {
    authorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    authorName: { type: String, default: "" },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
  },
  { timestamps: true }
);

const taskSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      trim: true,
    },
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true,
      index: true,
    },
    meetingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Meeting",
      default: null,
    },
    actionItemId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 160,
    },
    description: {
      type: String,
      maxlength: 1000,
      default: "",
      trim: true,
    },
    assigneeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    dueDate: {
      type: Date,
      default: null,
    },
    priority: {
      type: String,
      enum: Object.values(TASK_PRIORITIES),
      default: TASK_PRIORITIES.MEDIUM,
    },
    status: {
      type: String,
      enum: Object.values(TASK_STATUSES),
      default: TASK_STATUSES.TODO,
      index: true,
    },
    evidence: {
      type: [taskEvidenceSchema],
      default: [],
    },
    comments: {
      type: [taskCommentSchema],
      default: [],
    },
    completedAt: {
      type: Date,
      default: null,
    },
    order: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

taskSchema.index(
  { meetingId: 1, actionItemId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      meetingId: { $type: "objectId" },
      actionItemId: { $type: "objectId" },
    },
  }
);
taskSchema.index({ companyId: 1, projectId: 1, status: 1 });
taskSchema.index({ companyId: 1, assigneeId: 1, status: 1 });
taskSchema.index({ companyId: 1, code: 1 }, { unique: true });

const Task = mongoose.model("Task", taskSchema);
export { Task };
export default { Task };
