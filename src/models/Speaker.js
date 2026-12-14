import mongoose from "mongoose";

/**
 * One row per diarization label inside a meeting.
 * Sarvam returns labels like SPEAKER_00; a human maps each label to a real
 * project member (or leaves it unmapped, which the UI shows as "Speaker 1").
 */
const speakerSchema = new mongoose.Schema(
  {
    meetingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Meeting",
      required: true,
      index: true,
    },
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },
    // raw diarization label from the provider, e.g. "SPEAKER_00"
    diarizationLabel: { type: String, required: true },
    // stable id the API and the UI exchange, e.g. "spk_1"
    speakerId: { type: String, required: true },
    displayName: { type: String, default: "" },
    mappedUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    mappedByName: { type: String, default: "" },
    mappedAt: { type: Date, default: null },
    segmentCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

speakerSchema.index({ meetingId: 1, diarizationLabel: 1 }, { unique: true });
speakerSchema.index({ meetingId: 1, speakerId: 1 }, { unique: true });

const Speaker = mongoose.model("Speaker", speakerSchema);

export { Speaker };
export default { Speaker };
