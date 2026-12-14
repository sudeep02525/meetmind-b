/**
 * Pure helpers for normalizing and validating transcript segment evidence IDs.
 * Supports both bare segment IDs ("s12") and meeting-scoped forms ("<meetingId>:s12").
 */

function normalizeEvidenceId(rawId) {
  const value = String(rawId || "").trim();
  if (!value) return "";
  const parts = value.split(":");
  return parts.length > 1 ? parts[parts.length - 1] : value;
}

function segmentsById(segments = []) {
  const map = new Map();
  for (const segment of segments) map.set(segment.segId, segment);
  return map;
}

/** Drop unknown ids; keep the ones that really exist in this transcript. */
function validateSegmentIds(segIds, map) {
  const valid = [];
  const rejected = [];
  for (const segId of segIds || []) {
    const clean = normalizeEvidenceId(segId);
    if (map.has(clean)) valid.push(clean);
    else rejected.push(segId);
  }
  return { valid, rejected };
}

export { normalizeEvidenceId, segmentsById, validateSegmentIds };
export default { normalizeEvidenceId, segmentsById, validateSegmentIds };
