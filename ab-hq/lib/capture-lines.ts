// Multi-line captures (2026-11-18, Andy's bug report). A capture like
//
//   Please put on calendar today:
//   2:30 pm - COLA/Hernandez meeting with Team re next steps
//   3 pm - HOI/Hoag meet with Clients re Hoag proposal
//   4:30 - RS / Gen - Amazon Meeting
//
// was filed as ONE event with the three lines joined by "; ". Now each line
// that reads as its own item (a leading time, a date, a matter, a bullet)
// becomes its own item. A header line ("Please put on calendar today:",
// "Tomorrow:") sets the date for the lines below it and is not an item.
// Each line's typed matter ("HOI/Hoag", "RS / Gen") is matched on its own,
// by exact rules only; no match is reported, never guessed.
//
// Pure: no I/O, no imports, so it runs under `node --test`.

export interface CaptureMatter {
  id: string;
  name: string;
  client: string | null;
}

export interface CaptureLine {
  line: string; // the line as typed
  header: string | null; // the header line it sits under, if any
  date: string | null; // its own date, else the header's
  time: string | null; // HH:MM from a leading time
  calendar: boolean; // the header asked for the calendar ("put on calendar", "schedule")
  typedMatter: string | null; // "HOI/Hoag" as typed
  matterId: string | null;
  matterName: string | null;
  matterProblem: string | null; // shown to Andy when typedMatter didn't resolve
  title: string; // the line without its time and matter
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

function utc(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function addDays(iso: string, n: number): string {
  const d = utc(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** A date named in the text: today, tomorrow, yesterday, a weekday (next one, today counts), or M/D. */
export function findDate(text: string, today: string): string | null {
  const t = text.toLowerCase();
  if (/\btoday\b|\btonight\b/.test(t)) return today;
  if (/\btomorrow\b|\btmrw\b/.test(t)) return addDays(today, 1);
  if (/\byesterday\b/.test(t)) return addDays(today, -1);
  const md = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (md) {
    const m = Number(md[1]);
    const d = Number(md[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      let y = md[3] ? Number(md[3]) : Number(today.slice(0, 4));
      if (y < 100) y += 2000;
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }
  const wd = t.match(/\b(next\s+)?(sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?\b/);
  if (wd) {
    const idx = WEEKDAYS.findIndex((w) => w.startsWith(wd[2].slice(0, 3)));
    const cur = utc(today).getUTCDay();
    let diff = (idx - cur + 7) % 7;
    if (wd[1] && diff === 0) diff = 7;
    return addDays(today, diff);
  }
  return null;
}

// A leading time: "2:30 pm - ", "3 pm - ", "4:30 - ", "9am ".
const LEAD_TIME = /^(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?|a|p)?\b\s*(?:[-–—:]\s*)?/i;

/**
 * Hour and minute from a leading time. With no am/pm, a working-day reading:
 * 7–11 is morning, 12 and 1–6 are afternoon (so "4:30" is 16:30).
 * A bare number needs am/pm or minutes, so "3 depositions" isn't a time.
 */
export function leadingTime(line: string): { time: string; rest: string } | null {
  const m = line.match(LEAD_TIME);
  if (!m) return null;
  const [, hh, mm, ap] = m;
  if (!mm && !ap) return null;
  let h = Number(hh);
  const min = mm ? Number(mm) : 0;
  if (h < 1 || h > 12 || min > 59) {
    if (!ap && h >= 13 && h <= 23 && mm) {
      // 24-hour "14:30"
    } else return null;
  }
  if (ap) {
    const pm = ap.toLowerCase().startsWith("p");
    if (pm && h < 12) h += 12;
    if (!pm && h === 12) h = 0;
  } else if (h <= 12) {
    if (h === 12 || h <= 6) h = h === 12 ? 12 : h + 12;
  }
  return {
    time: `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`,
    rest: line.slice(m[0].length).trim(),
  };
}

// "HOI/Hoag", "RS / Gen", "COLA/Hernandez" at the start of the text.
// The first part starts with a letter, so a date like "11/20" is never a matter.
const SLASH_MATTER = /^([A-Za-z][\w.&']*(?:\s*\/\s*[A-Za-z0-9][\w.&']*)+)\s*(?:[-–—:]\s*)?/;

// A leading date ("11/20", "Friday", "tomorrow, 11/20") before the time.
const LEAD_DATE =
  /^(?:(?:today|tonight|tomorrow|tmrw|(?:next\s+)?(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?)\b,?\s*)?(?:\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b,?\s*)?(?:at\s+)?/i;

const sepKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/\s+v(?:s)?\.?\s+/g, "|")
    .replace(/\s*[/\-–—]\s*/g, "|")
    .replace(/\s+/g, " ")
    .trim();

// For comparing whole names: also ignores periods and treats separators as spaces,
// so "COLA - B.B." = "COLA/BB" and "Klein/Sonenberg" = "Klein Sonenberg".
const looseKey = (s: string) =>
  sepKey(s)
    .replace(/\./g, "")
    .replace(/\|/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const initials = (s: string) =>
  s
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .toLowerCase();

/**
 * Match a typed matter to a case, by exact rules only:
 * 1. Same words with any separator: "HOI/Hoag" = "HOI v. Hoag", "COLA/Hernandez" = "COLA - Hernandez".
 * 2. "X/Gen" or "X/General": the client's general case, the one named for the client itself
 *    ("RS / Gen" = "Ryan Seacrest": RS is the client's initials or code).
 * Anything else, or more than one candidate, is no match.
 */
export function matchMatter(
  typed: string,
  matters: CaptureMatter[]
): { id: string; name: string } | { problem: string } {
  const key = sepKey(typed);
  const exact = matters.filter((m) => looseKey(m.name) === looseKey(typed));
  if (exact.length === 1) return { id: exact[0].id, name: exact[0].name };
  if (exact.length > 1) return { problem: `"${typed}" matches more than one case` };

  const parts = key.split("|");
  if (parts.length === 2 && (parts[1] === "gen" || parts[1] === "general")) {
    const code = parts[0];
    const general = matters.filter((m) => {
      const standalone = !/\s[-–—]\s|\/|\sv\.?\s/i.test(m.name); // named for the client, not "Client - Case"
      if (!standalone) return false;
      const names = [m.name, m.client ?? ""].filter(Boolean);
      return names.some((n) => n.toLowerCase() === code || initials(n) === code);
    });
    if (general.length === 1) return { id: general[0].id, name: general[0].name };
    if (general.length > 1) return { problem: `"${typed}" matches more than one case` };
  }
  return { problem: `No case matches "${typed}"` };
}

/** Does this line read as an item of its own (not part of a paragraph)? */
function looksLikeItem(line: string, today: string): boolean {
  if (/^\s*(?:[-*•]|\d+[.)])\s+/.test(line)) return true; // bullet or numbered
  const undated = line.replace(LEAD_DATE, "");
  if (leadingTime(undated)) return true;
  if (SLASH_MATTER.test(undated)) return true;
  if (/^\S.{0,40}?\s[-–—]\s\S/.test(line)) return true; // "Tia - call with OC"
  return findDate(line, today) !== null && line.split(/\s+/).length <= 20;
}

/** A header: sets the date for the lines below, isn't an item itself. */
function isHeader(line: string, today: string): boolean {
  if (leadingTime(line) || SLASH_MATTER.test(line)) return false;
  const words = line.split(/\s+/).filter(Boolean).length;
  if (words > 10) return false;
  if (/:\s*$/.test(line)) return true;
  // "Tomorrow" / "Friday 11/20" alone on a line.
  return words <= 3 && findDate(line, today) !== null;
}

const CALENDAR = /\b(calendar|cal|schedule|calender)\b/i;

/**
 * Split a capture into items, or return null when it should stay one entry
 * (a single line, or a paragraph that isn't a list).
 */
export function splitCaptureLines(raw: string, today: string, matters: CaptureMatter[]): CaptureLine[] | null {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;

  const items: CaptureLine[] = [];
  let header: string | null = null;
  let headerDate: string | null = null;
  let calendar = false;
  let nonItems = 0;
  for (const line of lines) {
    if (isHeader(line, today)) {
      header = line;
      headerDate = findDate(line, today) ?? headerDate;
      calendar = CALENDAR.test(line);
      continue;
    }
    if (!looksLikeItem(line, today)) nonItems++;

    let rest = line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").replace(LEAD_DATE, "");
    const lt = leadingTime(rest);
    if (lt) rest = lt.rest;
    let typedMatter: string | null = null;
    let matterId: string | null = null;
    let matterName: string | null = null;
    let matterProblem: string | null = null;
    const sm = rest.match(SLASH_MATTER);
    if (sm) {
      typedMatter = sm[1].trim();
      rest = rest.slice(sm[0].length).trim();
      const hit = matchMatter(typedMatter, matters);
      if ("id" in hit) {
        matterId = hit.id;
        matterName = hit.name;
      } else matterProblem = hit.problem;
    }
    const title = rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : line;
    items.push({
      line,
      header,
      date: findDate(line, today) ?? headerDate,
      time: lt?.time ?? null,
      calendar,
      typedMatter,
      matterId,
      matterName,
      matterProblem,
      title,
    });
  }
  // A pasted paragraph isn't a list: keep it as one entry.
  if (items.length < 2 && !(items.length === 1 && header)) return null;
  if (nonItems > 0) return null;
  return items;
}

/** A typed slash matter at the start of a single capture ("HOI/Hoag decided: …"), after any leading date or time. */
export function leadingSlashMatter(text: string): string | null {
  let rest = text.trim().replace(LEAD_DATE, "");
  const lt = leadingTime(rest);
  if (lt) rest = lt.rest;
  const m = rest.match(SLASH_MATTER);
  return m ? m[1].trim() : null;
}

// Proposing each case's billing name (its row on the hours sheet's Clients
// tab), for Andy to approve in one pass (2026-11-28). The same exact rules as
// a typed matter: "COLA/Hernandez" = "COLA - Hernandez", "HOI/Hoag" = "HOI v.
// Hoag", "RS/General" = the client's own case. One match or no proposal.
export interface BillingProposal {
  caseId: string;
  proposal: string | null;
  others: string[]; // other names that also matched (then no proposal)
}

export interface BillingClient {
  name: string;
  active: boolean;
  aliases: string[]; // the Clients tab's "Also typed as" names
}

export function proposeBillingNames(
  cases: CaptureMatter[],
  clients: BillingClient[],
  aliasTable: { typed: string; canonical: string }[] = []
): BillingProposal[] {
  const byName = new Map(clients.map((c) => [c.name, c]));
  return cases.map((c) => {
    const exact = new Set<string>(); // the Clients name itself matches the case
    const viaAlias = new Set<string>(); // one of its other spellings does
    for (const cl of clients) {
      if ("id" in matchMatter(cl.name, [c])) exact.add(cl.name);
      else if (cl.aliases.some((a) => "id" in matchMatter(a, [c]))) viaAlias.add(cl.name);
    }
    for (const a of aliasTable)
      if (byName.has(a.canonical) && "id" in matchMatter(a.typed, [c]) && !exact.has(a.canonical)) viaAlias.add(a.canonical);
    // An exact name beats an alias; between several, a single Active row wins; otherwise no proposal.
    const pick = (set: Set<string>): string | null => {
      const list = [...set];
      if (list.length === 1) return list[0];
      const active = list.filter((n) => byName.get(n)?.active);
      return active.length === 1 ? active[0] : null;
    };
    const proposal = pick(exact) ?? (exact.size ? null : pick(viaAlias));
    const all = [...exact, ...viaAlias];
    return { caseId: c.id, proposal, others: proposal ? [] : all.length > 1 ? all : [] };
  });
}

/**
 * Capture opened from the Today page (Andy, 2026-11-30): a task with no date
 * of its own lands on today (so it's To Do, not waiting in the Inbox). Only
 * plain tasks; events, logs, notes and decisions keep their own rules, and
 * Capture from any other screen is unchanged.
 */
export function defaultCaptureDate(kind: string, doDate: string | null, onToday: boolean, today: string): string | null {
  return !doDate && onToday && kind === "task" ? today : doDate;
}

// ---------------- "new case:" in Capture (2026-11-30) ----------------

export interface NewCaseParse {
  name: string; // the case name as typed ("COLA - Espino")
  billable: boolean | null; // null = not said
  increment: 0.1 | 0.25 | null; // null = not said
}

/**
 * "new case: COLA - Espino, billable, tenths" (or "new matter:"). A dash or
 * en dash works in place of the colon ("New case - COLA/Zir Cooper, tenths").
 * Only an explicit prefix creates a case; a plain task line never does. The name is
 * everything before the first comma; the rest may say billable / non-billable
 * and tenths / quarters (or 0.1 / 0.25), in any order.
 */
export function parseNewCase(text: string): NewCaseParse | null {
  const m = text.trim().match(/^new\s+(?:case|matter)\s*(?::|[-–—])\s*([\s\S]+)$/i);
  if (!m) return null;
  const [rawName, ...rest] = m[1].split(",");
  const name = rawName.trim().replace(/\s+/g, " ");
  if (!name) return null;
  let billable: boolean | null = null;
  let increment: 0.1 | 0.25 | null = null;
  for (const part of rest.map((p) => p.trim().toLowerCase())) {
    if (/^non[\s-]?billable$/.test(part)) billable = false;
    else if (/^billable$/.test(part)) billable = true;
    else if (/^(tenths?|0?\.1)$/.test(part)) increment = 0.1;
    else if (/^(quarters?|0?\.25)$/.test(part)) increment = 0.25;
  }
  return { name, billable, increment };
}

/** The Clients-tab name for a new case, in the sheet's slash style: "COLA - Espino" → "COLA/Espino". */
export function billingNameFor(caseName: string): string {
  const parts = caseName
    .split(/\s+v(?:s)?\.?\s+|\s*\/\s*|\s+[-–—]\s+/i)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.join("/");
}
