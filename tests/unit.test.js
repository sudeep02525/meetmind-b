import test from "node:test";
import assert from "node:assert/strict";

import { resolveDueDate } from "../src/utils/dateResolver.js";
import {
  normalizeEvidenceId,
  validateSegmentIds,
  segmentsById,
} from "../src/services/evidenceService.js";
import { extractEntries, toSegments } from "../src/services/sarvamBatchService.js";
import { labelToName } from "../src/services/speakerService.js";
import { MEETING_STATUS_ALIASES, MEETING_STATUSES } from "../src/constants/enums.js";

// ---------------------------------------------------------------------------
// Date resolution: the model says "Wednesday", the server decides the date.
// ---------------------------------------------------------------------------
test("resolves a weekday to the next occurrence, never today", () => {
  const monday = new Date("2026-12-14T10:00:00.000Z"); // Monday
  const resolved = resolveDueDate("Wednesday", monday);
  assert.ok(resolved instanceof Date);
  assert.equal(resolved.getDay(), 3); // Wednesday
  assert.ok(resolved > monday);
});

test("resolves Hindi relative words", () => {
  const base = new Date("2026-12-14T10:00:00.000Z");
  const kal = resolveDueDate("kal", base);
  assert.ok(kal instanceof Date);
  assert.equal(kal.getDate(), 15);
});

test("returns null instead of guessing", () => {
  const base = new Date("2026-12-14T10:00:00.000Z");
  assert.equal(resolveDueDate(null, base), null);
  assert.equal(resolveDueDate("", base), null);
  assert.equal(resolveDueDate("someday maybe", base), null);
});

// ---------------------------------------------------------------------------
// Evidence: a claim can only point at a segment of the same meeting.
// ---------------------------------------------------------------------------
test("accepts both s12 and meetingId:s12 forms", () => {
  assert.equal(normalizeEvidenceId("s12"), "s12");
  assert.equal(normalizeEvidenceId("65f1c0ffee:s12"), "s12");
  assert.equal(normalizeEvidenceId("  s7  "), "s7");
});

test("drops unknown segment ids and keeps the valid ones", () => {
  const map = segmentsById([{ segId: "s1" }, { segId: "s2" }]);
  const { valid, rejected } = validateSegmentIds(["s1", "s9", "s2"], map);
  assert.deepEqual(valid, ["s1", "s2"]);
  assert.deepEqual(rejected, ["s9"]);
});

test("builds a lookup keyed by segId", () => {
  const map = segmentsById([{ segId: "s1", text: "a" }, { segId: "s2", text: "b" }]);
  assert.equal(map.size, 2);
  assert.equal(map.get("s2").text, "b");
});

// ---------------------------------------------------------------------------
// Batch STT output normalisation.
// ---------------------------------------------------------------------------
test("reads diarized entries from the documented batch shape", () => {
  const payload = {
    diarized_transcript: {
      entries: [
        { transcript: "Login page almost complete hai.", start_time_seconds: 182.0, end_time_seconds: 191.4, speaker_id: "0" },
        { transcript: "Testing kal se start.", start_time_seconds: 191.5, end_time_seconds: 196.0, speaker_id: "1" },
      ],
    },
  };
  const entries = extractEntries(payload);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].speakerId, "0");
});

test("falls back to a flat transcript when segments are missing", () => {
  const entries = extractEntries({ transcript: "hello world" });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].text, "hello world");
});

test("turns entries into segments with stable ids and speaker counts", () => {
  const { segments, speakers } = toSegments([
    { text: "one", startSec: 0, endSec: 2, speakerId: "0" },
    { text: "two", startSec: 2, endSec: 4, speakerId: "0" },
    { text: "three", startSec: 4, endSec: 6, speakerId: "1" },
  ]);

  assert.deepEqual(segments.map((s) => s.segId), ["s0", "s1", "s2"]);
  assert.equal(segments[0].speaker, "SPEAKER_00");
  assert.equal(segments[2].speaker, "SPEAKER_01");
  assert.equal(segments[1].startMs, 2000);

  assert.equal(speakers.length, 2);
  assert.equal(speakers[0].segmentCount, 2);
  assert.equal(speakers[1].speakerId, "spk_2");
});

// ---------------------------------------------------------------------------
// Speaker labels.
// ---------------------------------------------------------------------------
test("labels read like people, not provider codes", () => {
  assert.equal(labelToName("SPEAKER_00"), "Speaker 1");
  assert.equal(labelToName("SPEAKER_03"), "Speaker 4");
  assert.equal(labelToName(undefined), "Speaker");
});

// ---------------------------------------------------------------------------
// Status vocabulary from the project guide.
// ---------------------------------------------------------------------------
test("guide status names map onto the API names", () => {
  assert.equal(MEETING_STATUS_ALIASES.review_required, MEETING_STATUSES.DRAFT_READY);
  assert.equal(MEETING_STATUS_ALIASES.completed, MEETING_STATUSES.APPROVED);
  assert.equal(MEETING_STATUS_ALIASES.transcript_ready, MEETING_STATUSES.ANALYZING);
});
