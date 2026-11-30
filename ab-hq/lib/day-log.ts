import "server-only";
import { getSupabase } from "@/lib/supabase";
import { dayBounds, todayISO } from "@/lib/task-map";
import { getRowsInRange } from "@/lib/hours-sheet";
import { isDecisionText, logDisplay } from "@/lib/case-log";

// The Log view (2026-11-30, Andy: "check the captain's log outside of an
// individual case… see what happened on a given day or days"). Every case's
// updates and decisions in a date range, grouped by day and case, with each
// day's billed time by case from the hours sheet alongside.

export interface LogItem {
  id: string; // entry id
  kind: "update" | "decision";
  text: string;
  source: "capture" | "case" | "meeting" | "harvey";
}

export interface LogBilled {
  hours: number;
  description: string;
  billable: boolean;
}

export interface LogCase {
  key: string; // matter id, or "client:<name>" for billing with no linked case
  caseId: string | null;
  name: string;
  items: LogItem[];
  billed: LogBilled[];
}

export interface LogDay {
  date: string;
  cases: LogCase[];
  billedHours: number; // billable hours that day
}

export interface DayLog {
  from: string;
  to: string;
  today: string;
  days: LogDay[];
  sheetError: string | null;
}

const pacificDay = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date(iso));

export async function getDayLog(from: string, to: string): Promise<DayLog> {
  const sb = getSupabase();
  const startIso = dayBounds(from).startIso;
  const endIso = dayBounds(to).endIso;

  const [entriesRes, mattersRes, billed] = await Promise.all([
    sb
      .from("entries")
      .select("id,raw,kind,routed_by,created_at,is_decision,occurred_on,matter_id")
      .not("matter_id", "is", null)
      .neq("status", "dismissed")
      .or(
        `and(occurred_on.gte.${from},occurred_on.lte.${to}),and(occurred_on.is.null,created_at.gte.${startIso},created_at.lt.${endIso})`
      )
      .order("created_at", { ascending: false })
      .limit(2000),
    sb.from("matters").select("id,name,billing_name"),
    getRowsInRange(from, to).then(
      (rows) => ({ rows, error: null as string | null }),
      (e: unknown) => ({ rows: [] as Awaited<ReturnType<typeof getRowsInRange>>, error: e instanceof Error ? e.message : "Couldn't read the hours sheet." })
    ),
  ]);

  const matters = (mattersRes.data ?? []) as { id: string; name: string; billing_name: string | null }[];
  const nameOf = new Map(matters.map((m) => [m.id, m.name]));
  const caseByBilling = new Map(
    matters.filter((m) => m.billing_name).map((m) => [m.billing_name!.trim().toLowerCase(), m])
  );

  const days = new Map<string, Map<string, LogCase>>();
  const caseFor = (date: string, key: string, caseId: string | null, name: string): LogCase => {
    let d = days.get(date);
    if (!d) days.set(date, (d = new Map()));
    let c = d.get(key);
    if (!c) d.set(key, (c = { key, caseId, name, items: [], billed: [] }));
    return c;
  };

  type Row = { id: string; raw: string; kind: string; routed_by: string | null; created_at: string; is_decision: boolean | null; occurred_on: string | null; matter_id: string };
  for (const r of (entriesRes.data ?? []) as Row[]) {
    if (r.routed_by === "hours") continue;
    const decision = r.is_decision ?? isDecisionText(r.raw);
    if (!(r.kind === "log" || r.kind === "note" || decision)) continue;
    const date = r.occurred_on ?? pacificDay(r.created_at);
    if (date < from || date > to) continue;
    const source = r.routed_by === "meeting" ? "meeting" : r.routed_by === "harvey" ? "harvey" : r.routed_by === "manual" ? "case" : "capture";
    caseFor(date, r.matter_id, r.matter_id, nameOf.get(r.matter_id) ?? "Unknown case").items.push({
      id: r.id,
      kind: decision ? "decision" : "update",
      text: source === "meeting" || source === "harvey" ? r.raw : logDisplay(r.raw),
      source,
    });
  }

  const billableByDay = new Map<string, number>();
  for (const b of billed.rows) {
    const m = caseByBilling.get(b.client.trim().toLowerCase());
    const c = m ? caseFor(b.date, m.id, m.id, m.name) : caseFor(b.date, `client:${b.client}`, null, b.client);
    c.billed.push({ hours: b.hours, description: b.description, billable: b.billable });
    if (b.billable) billableByDay.set(b.date, (billableByDay.get(b.date) ?? 0) + b.hours);
  }

  const out: LogDay[] = [...days.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([date, cs]) => ({
      date,
      billedHours: Math.round((billableByDay.get(date) ?? 0) * 100) / 100,
      // Cases with logged updates first (decisions first among them), then billing-only ones; by name within.
      cases: [...cs.values()].sort((a, b) => {
        const rank = (c: LogCase) => (c.items.some((i) => i.kind === "decision") ? 0 : c.items.length ? 1 : 2);
        return rank(a) - rank(b) || a.name.localeCompare(b.name);
      }),
    }));

  return { from, to, today: todayISO(), days: out, sheetError: billed.error };
}
