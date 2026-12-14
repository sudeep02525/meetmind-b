import mongoose from "mongoose";
import { MEETING_STATUSES } from "../constants/enums.js";

const meetingSchema = new mongoose.Schema(
  {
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
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 120,
    },
    agenda: {
      type: String,
      maxlength: 500,
      default: "",
      trim: true,
    },
    meetingDate: {
      type: Date,
      default: Date.now,
    },
    durationSec: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: Object.values(MEETING_STATUSES),
      default: MEETING_STATUSES.UPLOADED,
      index: true,
    },
    stageMessage: {
      type: String,
      default: "Audio received",
    },
    progress: {
      type: Number,
      min: 0,
      max: 100,
      default: 10,
    },
    audio: {
      key: { type: String, default: "" },
      url: { type: String, default: "" },
      mimeType: { type: String, default: "" },
      sizeBytes: { type: Number, default: 0 },
      originalName: { type: String, default: "" },
    },
    languageHint: {
      type: String,
      default: "",
    },
    languageDetected: {
      type: String,
      default: "",
    },
    sttProvider: {
      type: String,
      default: "sarvam-saaras",
    },
    transcriptReady: {
      type: Boolean,
      default: false,
    },
    insightsReady: {
      type: Boolean,
      default: false,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    approvedAt: {
      type: Date,
      default: null,
    },
    consentAccepted: {
      type: Boolean,
      required: true,
      validate: {
        validator: (v) => v === true,
        message: "Recording consent must be accepted.",
      },
    },
    failureReason: {
      type: String,
      default: "",
    },
  },
  { timestamps: true }
);

meetingSchema.index({ companyId: 1, projectId: 1, createdAt: -1 });
meetingSchema.index({ companyId: 1, status: 1 });

const Meeting = mongoose.model("Meeting", meetingSchema);
export { Meeting };
export default { Meeting };
