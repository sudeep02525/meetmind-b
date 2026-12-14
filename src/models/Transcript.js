import mongoose from "mongoose";

const segmentSchema = new mongoose.Schema(
  {
    segId: { type: String, required: true },
    index: { type: Number, required: true },
    startMs: { type: Number, required: true },
    endMs: { type: Number, required: true },
    speaker: { type: String, default: "SPEAKER_00" },
    text: { type: String, required: true },
  },
  { _id: false }
);

const transcriptSchema = new mongoose.Schema(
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
    language: {
      type: String,
      default: "unknown",
    },
    speakers: {
      type: Map,
      of: String,
      default: {},
    },
    segments: {
      type: [segmentSchema],
      default: [],
    },
    fullText: {
      type: String,
      default: "",
    },
    provider: {
      type: String,
      enum: ["sarvam-rest", "sarvam-batch", "seed"],
      default: "sarvam-rest",
    },
    raw: {
      type: mongoose.Schema.Types.Mixed,
      select: false,
      default: null,
    },
  },
  { timestamps: true }
);

const Transcript = mongoose.model("Transcript", transcriptSchema);
export { Transcript };
export default { Transcript };
