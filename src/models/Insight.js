import mongoose from "mongoose";
import {
  DECISION_STATUSES,
  ACTION_ITEM_STATUSES,
  TASK_PRIORITIES,
} from "../constants/enums.js";

const evidenceSchema = new mongoose.Schema(
  {
    segId: { type: String, required: true },
    quote: { type: String, default: "" },
    startMs: { type: Number, default: 0 },
    speaker: { type: String, default: "" },
  },
  { _id: false }
);

const highlightSchema = new mongoose.Schema({
  text: { type: String, required: true, trim: true },
  evidence: { type: [evidenceSchema], default: [] },
});

const decisionSchema = new mongoose.Schema({
  text: { type: String, required: true, trim: true },
  status: {
    type: String,
    enum: Object.values(DECISION_STATUSES),
    default: DECISION_STATUSES.DRAFT,
  },
  confidence: { type: Number, min: 0, max: 1, default: 0.7 },
  evidence: { type: [evidenceSchema], default: [] },
});

const openQuestionSchema = new mongoose.Schema({
  text: { type: String, required: true, trim: true },
  status: {
    type: String,
    enum: Object.values(DECISION_STATUSES),
    default: DECISION_STATUSES.DRAFT,
  },
  evidence: { type: [evidenceSchema], default: [] },
});

const actionItemSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  description: { type: String, default: "", trim: true },
  ownerUserId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
  ownerNameRaw: { type: String, default: "", trim: true },
  dueDate: { type: Date, default: null },
  priority: {
    type: String,
    enum: Object.values(TASK_PRIORITIES),
    default: TASK_PRIORITIES.MEDIUM,
  },
  status: {
    type: String,
    enum: Object.values(ACTION_ITEM_STATUSES),
    default: ACTION_ITEM_STATUSES.DRAFT,
  },
  confidence: { type: Number, min: 0, max: 1, default: 0.7 },
  evidence: { type: [evidenceSchema], default: [] },
});

const insightSchema = new mongoose.Schema(
  {
    meetingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Meeting",
      required: true,
      unique: true,
    },
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },
    version: {
      type: Number,
      default: 1,
    },
    summary: {
      type: String,
      maxlength: 1200,
      default: "",
      trim: true,
    },
    highlights: {
      type: [highlightSchema],
      default: [],
    },
    decisions: {
      type: [decisionSchema],
      default: [],
    },
    openQuestions: {
      type: [openQuestionSchema],
      default: [],
    },
    actionItems: {
      type: [actionItemSchema],
      default: [],
    },
    model: {
      type: String,
      default: "",
    },
    generatedAt: {
      type: Date,
      default: Date.now,
    },
    editedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    editedAt: {
      type: Date,
      default: null,
    },
    history: {
      type: [mongoose.Schema.Types.Mixed],
      select: false,
      default: [],
    },
  },
  { timestamps: true }
);

const Insight = mongoose.model("Insight", insightSchema);
export { Insight };
export default { Insight };
