// Case log helpers (2026-11-28). Pure, client-safe.
//
// A log entry is a row in `entries` filed to a case: an update ("OC says
// they'll stipulate") or a decision ("decided: no opposition to the
// continuance"). Decisions are marked by typing "decided:" (or "decision:")
// in Capture, by the Decision checkbox on the case, or automatically from a
// meeting note's Decisions section.

export interface CaseLogItem {
  id: string;
  text: string; // what Andy typed, cleaned for display
  raw: string;
  isDecision: boolean;
  date: string; // YYYY-MM-DD it happened (occurred_on, else the day it was entered)
  source: "capture" | "case" | "meeting" | "harvey";
}

const DECIDED = /(?:^|[\s:–—-])(?:decided|decision)\s*:\s*/i;

/** "HOI/Hoag decided: no opposition" and "Tia - decision: settle" are decisions. */
export function isDecisionText(raw: string): boolean {
  return DECIDED.test(raw);
}

/**
 * The log line without the parts the case already shows: a leading matter
 * ("HOI/Hoag", "Tia -") and the "decided:" marker. The raw entry is untouched.
 */
export function logDisplay(raw: string): string {
  let t = raw.trim();
  t = t.replace(/^[A-Za-z][\w.&']*(?:\s*\/\s*[A-Za-z0-9][\w.&']*)+\s*(?:[-–—:]\s*)?/, ""); // HOI/Hoag
  const m = t.match(DECIDED);
  if (m && (m.index ?? 0) <= 40) t = t.slice((m.index ?? 0) + m[0].length);
  else t = t.replace(/^[^-–—\n]{1,30}\s[-–—]\s/, (s) => (/\d/.test(s) ? s : "")); // "Tia - "
  t = t.trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : raw;
}
