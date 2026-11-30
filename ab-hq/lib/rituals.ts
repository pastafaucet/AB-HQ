import "server-only";
import { getSupabase } from "@/lib/supabase";
import { getRowsInRange } from "@/lib/hours-sheet";
import { getDayLog } from "@/lib/day-log";
import type { MorningBody } from "@/app/components/rituals/BodyCard";
import type { TodayLogItem } from "@/app/components/rituals/TodayLogCard";

// The extra pieces the redesigned rituals load (2026-11-30, Andy's markup):
// Start of Day: yesterday's sleep, food and steps plus today's weight, and a
// time check for the previous weekday. Wind Down: today's case log and a time
// check for today (weekdays only). Every piece fails soft.

function shift(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
const dow = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};
export const isWeekday = (iso: string) => dow(iso) !== 0 && dow(iso) !== 6;

/** The weekday before `iso` (Monday → Friday). */
export function previousWeekday(iso: string): string {
  let d = shift(iso, -1);
  while (!isWeekday(d)) d = shift(d, -1);
  return d;
}

async function hoursOn(date: string): Promise<number | null> {
  try {
    const rows = await getRowsInRange(date, date);
    return Math.round(rows.reduce((a, r) => a + r.hours, 0) * 100) / 100;
  } catch {
    return null;
  }
}

export async function getMorningExtras(today: string): Promise<{ body: MorningBody; timeCheck: { date: string; hours: number | null } }> {
  const sb = getSupabase();
  const yesterday = shift(today, -1);
  const timeDate = previousWeekday(today);
  const withSteps = await sb
    .from("body_metrics")
    .select("date,weight_lbs,sleep_hours,calories,protein_g,carbs_g,fat_g,steps")
    .in("date", [yesterday, today]);
  const res = withSteps.error
    ? await sb.from("body_metrics").select("date,weight_lbs,sleep_hours,calories,protein_g,carbs_g,fat_g").in("date", [yesterday, today])
    : withSteps;
  type Row = { date: string; weight_lbs: number | null; sleep_hours: number | null; calories: number | null; protein_g: number | null; carbs_g: number | null; fat_g: number | null; steps?: number | null };
  const rows = (res.data ?? []) as Row[];
  const y = rows.find((r) => r.date === yesterday);
  const t = rows.find((r) => r.date === today);
  return {
    body: {
      yesterday,
      today,
      sleepHours: y?.sleep_hours ?? null,
      calories: y?.calories ?? null,
      proteinG: y?.protein_g ?? null,
      carbsG: y?.carbs_g ?? null,
      fatG: y?.fat_g ?? null,
      steps: y?.steps ?? null,
      stepsReady: !withSteps.error,
      weightLbs: t?.weight_lbs ?? null,
    },
    timeCheck: { date: timeDate, hours: await hoursOn(timeDate) },
  };
}

const REL_ORDER = ["wife", "husband", "partner", "child", "son", "daughter"];

export async function getEveningExtras(today: string): Promise<{
  todayLog: TodayLogItem[];
  timeCheck: { date: string; hours: number | null } | null;
  personalPeople: { id: string; name: string }[];
  mediaWith: Record<string, string[]>;
}> {
  const sb = getSupabase();
  const [log, peopleRes, withRes] = await Promise.all([
    getDayLog(today, today).catch(() => null),
    sb.from("people").select("id,name,relationship").eq("domain", "Personal"),
    sb.from("media_log_people").select("media_id,people(name),media_log!inner(date)").eq("media_log.date", today),
  ]);
  // Family first (in REL_ORDER), then everyone else by name; empty before migration 0020.
  const personalPeople = ((peopleRes.error ? [] : peopleRes.data ?? []) as { id: string; name: string; relationship: string | null }[])
    .sort((a, b) => {
      const ra = REL_ORDER.indexOf((a.relationship ?? "").toLowerCase());
      const rb = REL_ORDER.indexOf((b.relationship ?? "").toLowerCase());
      return (ra < 0 ? 99 : ra) - (rb < 0 ? 99 : rb) || a.name.localeCompare(b.name);
    })
    .map((p) => ({ id: p.id, name: p.name }));
  const mediaWith: Record<string, string[]> = {};
  for (const r of (withRes.error ? [] : withRes.data ?? []) as unknown as { media_id: string; people: { name: string } | null }[]) {
    if (r.people) (mediaWith[r.media_id] ??= []).push(r.people.name);
  }
  const todayLog: TodayLogItem[] = [];
  let hours: number | null = log?.sheetError ? null : 0;
  for (const d of log?.days ?? [])
    for (const c of d.cases) {
      for (const i of c.items) todayLog.push({ id: i.id, caseId: c.caseId, caseName: c.name, kind: i.kind, text: i.text });
      if (hours !== null) for (const b of c.billed) hours += b.hours;
    }
  if (!log) hours = null;
  return {
    personalPeople,
    mediaWith,
    todayLog: todayLog.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "decision" ? -1 : 1)),
    timeCheck: isWeekday(today) ? { date: today, hours: hours === null ? null : Math.round(hours * 100) / 100 } : null,
  };
}
