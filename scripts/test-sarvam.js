// Live check of the Sarvam batch service: init -> upload -> start -> status -> download.
// Usage: SARVAM_API_KEY=... node scripts/test-sarvam.js ./test.wav
import { transcribe } from "../src/services/sarvamBatchService.js";

const file = process.argv[2] || "./test.wav";
const startedAt = Date.now();

try {
  const result = await transcribe(file, { languageHint: "", keyterms: [] });
  console.log("RESULT: ok");
  console.log("  language :", result.language);
  console.log("  provider :", result.provider);
  console.log("  segments :", result.segments.length);
  console.log("  speakers :", result.speakers.length, result.speakers.map((s) => s.diarizationLabel).join(", "));
  console.log("  sample   :", result.segments[0]?.text?.slice(0, 90) || "(empty)");
} catch (error) {
  if (/empty transcript/i.test(error.message)) {
    console.log("RESULT: flow OK — job completed, but the audio had no speech (test tone).");
  } else {
    console.log("RESULT: failed —", error.message);
    process.exitCode = 1;
  }
}
console.log(`  took     : ${Math.round((Date.now() - startedAt) / 1000)}s`);
