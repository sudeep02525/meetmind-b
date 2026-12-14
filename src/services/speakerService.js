import mongoose from "mongoose";
import { Speaker } from "../models/Speaker.js";
import { Transcript } from "../models/Transcript.js";
import { ProjectMember } from "../models/ProjectMember.js";
import { User } from "../models/User.js";
import { ApiError } from "../utils/ApiError.js";

/**
 * Speakers: Sarvam diarization gives labels (SPEAKER_00, SPEAKER_01).
 * A label is never assumed to be an employee — a human maps it to a project
 * member, and until that happens the UI shows "Speaker 1".
 */

async function syncSpeakers({ meeting, speakers }) {
  if (!Array.isArray(speakers) || speakers.length === 0) return [];

  const operations = speakers.map((speaker) => ({
    updateOne: {
      filter: { meetingId: meeting._id, diarizationLabel: speaker.diarizationLabel },
      update: {
        $set: {
          companyId: meeting.companyId,
          speakerId: speaker.speakerId,
          segmentCount: speaker.segmentCount || 0,
        },
        $setOnInsert: { displayName: "", mappedUserId: null },
      },
      upsert: true,
    },
  }));

  await Speaker.bulkWrite(operations, { ordered: false });
  return listSpeakers({ meeting });
}

async function listSpeakers({ meeting }) {
  const speakers = await Speaker.find({ meetingId: meeting._id })
    .populate("mappedUserId", "name email avatarUrl")
    .sort({ speakerId: 1 })
    .lean();

  return speakers.map((speaker) => ({
    speakerId: speaker.speakerId,
    diarizationLabel: speaker.diarizationLabel,
    displayName:
      speaker.mappedUserId?.name || speaker.displayName || labelToName(speaker.diarizationLabel),
    mappedUser: speaker.mappedUserId
      ? {
          _id: speaker.mappedUserId._id,
          name: speaker.mappedUserId.name,
          email: speaker.mappedUserId.email,
          avatarUrl: speaker.mappedUserId.avatarUrl || "",
        }
      : null,
    segmentCount: speaker.segmentCount || 0,
    isMapped: Boolean(speaker.mappedUserId),
  }));
}

function labelToName(label) {
  const match = /(\d+)$/.exec(String(label || ""));
  return match ? `Speaker ${Number(match[1]) + 1}` : "Speaker";
}

/**
 * Map one diarization label to a real project member.
 * Passing mappedUserId: null clears the mapping.
 */
async function mapSpeaker({ meeting, speakerId, mappedUserId, displayName, actor }) {
  const speaker = await Speaker.findOne({ meetingId: meeting._id, speakerId });
  if (!speaker) throw ApiError.notFound("That speaker does not exist on this meeting.");

  if (!mappedUserId) {
    speaker.mappedUserId = null;
    speaker.mappedByName = "";
    speaker.mappedAt = null;
    if (displayName !== undefined) speaker.displayName = String(displayName).trim();
    await speaker.save();
    await syncTranscriptSpeakerNames(meeting._id);
    return { speaker: await serializeSpeaker(speaker) };
  }

  if (!mongoose.isValidObjectId(mappedUserId)) {
    throw ApiError.validation("Please check the highlighted fields.", [
      { field: "mappedUserId", message: "Invalid user id." },
    ]);
  }

  const membership = await ProjectMember.findOne({
    projectId: meeting.projectId,
    userId: mappedUserId,
  }).lean();
  if (!membership) {
    throw ApiError.notProjectMember(
      "That person is not a member of this project, so they cannot be a speaker."
    );
  }

  const member = await User.findOne({ _id: mappedUserId, companyId: meeting.companyId })
    .select("name email")
    .lean();
  if (!member) throw ApiError.notFound("User not found.");

  speaker.mappedUserId = member._id;
  speaker.displayName = member.name;
  speaker.mappedByName = actor?.name || "";
  speaker.mappedAt = new Date();
  await speaker.save();

  await syncTranscriptSpeakerNames(meeting._id);
  return { speaker: await serializeSpeaker(speaker) };
}

async function serializeSpeaker(speaker) {
  const populated = await Speaker.findById(speaker._id)
    .populate("mappedUserId", "name email avatarUrl")
    .lean();
  return {
    speakerId: populated.speakerId,
    diarizationLabel: populated.diarizationLabel,
    displayName:
      populated.mappedUserId?.name ||
      populated.displayName ||
      labelToName(populated.diarizationLabel),
    mappedUser: populated.mappedUserId
      ? { _id: populated.mappedUserId._id, name: populated.mappedUserId.name }
      : null,
    segmentCount: populated.segmentCount || 0,
    isMapped: Boolean(populated.mappedUserId),
  };
}

/** Keep Transcript.speakers (label -> display name) in step with the mapping. */
async function syncTranscriptSpeakerNames(meetingId) {
  const speakers = await Speaker.find({ meetingId })
    .populate("mappedUserId", "name")
    .lean();
  if (!speakers.length) return;

  const map = {};
  for (const speaker of speakers) {
    map[speaker.diarizationLabel] =
      speaker.mappedUserId?.name || speaker.displayName || labelToName(speaker.diarizationLabel);
  }
  await Transcript.updateOne({ meetingId }, { $set: { speakers: map } });
}

/** Used by transcript + evidence responses so the UI never has to guess. */
async function speakerNameMap(meetingId) {
  const speakers = await Speaker.find({ meetingId })
    .populate("mappedUserId", "name")
    .lean();
  const map = {};
  for (const speaker of speakers) {
    map[speaker.diarizationLabel] =
      speaker.mappedUserId?.name || speaker.displayName || labelToName(speaker.diarizationLabel);
  }
  return map;
}

export {
  syncSpeakers,
  listSpeakers,
  mapSpeaker,
  speakerNameMap,
  labelToName,
  syncTranscriptSpeakerNames,
};
export default {
  syncSpeakers,
  listSpeakers,
  mapSpeaker,
  speakerNameMap,
  labelToName,
  syncTranscriptSpeakerNames,
};
