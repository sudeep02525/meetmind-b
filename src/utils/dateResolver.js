import { DateTime } from "luxon";

const WEEKDAY_MAP = {
  monday: 1,
  somvar: 1,
  somwar: 1,
  tuesday: 2,
  mangalvar: 2,
  mangalwar: 2,
  wednesday: 3,
  budhvar: 3,
  budhwar: 3,
  thursday: 4,
  guruvar: 4,
  guruwar: 4,
  friday: 5,
  shukravar: 5,
  shukrawar: 5,
  saturday: 6,
  shanivar: 6,
  shaniwar: 6,
  sunday: 7,
  ravivar: 7,
  raviwar: 7,
};

/**
 * Resolves natural-language or ISO due-date phrases against meetingDate in company timezone.
 * Returns ISO string at 18:00 local time (or parsed ISO) or null when unresolvable.
 */
function resolveDueDate(rawDue, meetingDate = new Date(), timezone = "Asia/Kolkata") {
  if (!rawDue || typeof rawDue !== "string") return null;
  const trimmed = rawDue.trim();
  if (!trimmed) return null;

  // 1. Direct ISO date or datetime
  const isoCandidate = DateTime.fromISO(trimmed, { zone: timezone });
  if (isoCandidate.isValid) {
    // If date-only YYYY-MM-DD, default end-of-workday 18:00 in timezone
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return isoCandidate.set({ hour: 18, minute: 0, second: 0, millisecond: 0 }).toUTC().toJSDate();
    }
    return isoCandidate.toUTC().toJSDate();
  }

  const base = DateTime.fromJSDate(new Date(meetingDate), { zone: timezone });
  if (!base.isValid) return null;

  const lower = trimmed.toLowerCase();

  // 2. Relative Hindi / English phrases
  if (lower === "today" || lower === "aaj") {
    return base.set({ hour: 18, minute: 0, second: 0, millisecond: 0 }).toUTC().toJSDate();
  }
  if (lower === "tomorrow" || lower === "kal") {
    return base.plus({ days: 1 }).set({ hour: 18, minute: 0, second: 0, millisecond: 0 }).toUTC().toJSDate();
  }
  if (lower === "day after tomorrow" || lower === "parso" || lower === "parson") {
    return base.plus({ days: 2 }).set({ hour: 18, minute: 0, second: 0, millisecond: 0 }).toUTC().toJSDate();
  }
  if (lower === "next week" || lower === "agle hafte") {
    return base.plus({ weeks: 1 }).set({ hour: 18, minute: 0, second: 0, millisecond: 0 }).toUTC().toJSDate();
  }
  if (lower === "end of week" || lower === "eow") {
    const daysToFri = (5 - base.weekday + 7) % 7;
    return base.plus({ days: daysToFri }).set({ hour: 18, minute: 0, second: 0, millisecond: 0 }).toUTC().toJSDate();
  }

  // 3. Named weekday ("Wednesday", "by Wednesday", "next Monday", "Wednesday tak")
  for (const [name, targetWeekday] of Object.entries(WEEKDAY_MAP)) {
    const regex = new RegExp(`\\b${name}\\b`, "i");
    if (regex.test(lower)) {
      let diff = (targetWeekday - base.weekday + 7) % 7;
      if (diff === 0 || lower.includes("next ")) {
        diff = diff === 0 ? 7 : diff + (lower.includes("next ") && diff < 7 ? 7 : 0);
      }
      return base
        .plus({ days: diff })
        .set({ hour: 18, minute: 0, second: 0, millisecond: 0 })
        .toUTC()
        .toJSDate();
    }
  }

  // 4. Common formats like "10 December", "10 Dec", "10 Dec 2026", "December 10"
  const formats = [
    "d MMMM yyyy",
    "d MMM yyyy",
    "MMMM d yyyy",
    "MMM d yyyy",
    "d MMMM",
    "d MMM",
    "MMMM d",
    "MMM d",
    "d/M/yyyy",
    "d-M-yyyy",
  ];
  for (const fmt of formats) {
    const cleaned = trimmed.replace(/(\d+)(st|nd|rd|th)\b/gi, "$1").replace(/,/g, "");
    const parsed = DateTime.fromFormat(cleaned, fmt, { zone: timezone });
    if (parsed.isValid) {
      let dt = parsed;
      if (!fmt.includes("yyyy")) {
        dt = dt.set({ year: base.year });
        if (dt < base.minus({ days: 1 })) {
          dt = dt.plus({ years: 1 });
        }
      }
      return dt.set({ hour: 18, minute: 0, second: 0, millisecond: 0 }).toUTC().toJSDate();
    }
  }

  return null;
}

export { resolveDueDate };
export default { resolveDueDate };
