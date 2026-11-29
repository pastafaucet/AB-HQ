import "server-only";
import { getSupabase } from "@/lib/supabase";
import { todayISO } from "@/lib/task-map";
import { getCasesPageData, type CaseRow } from "@/lib/queries";
import { getClientRows } from "@/lib/hours-sheet";
import { isDecisionText, logDisplay } from "@/lib/case-log";

// The case file (2026-11-29): one page per case with a timeline of
// everything that happened on it: log updates and decisions, every billed
// day with its description from the hours sheet, completed tasks, and linked
// notes (meeting notes among them). Each source fails soft: a sheet error
// shows a note, never an empty page.

export type EventKind = "update" | "decision" | "billed" | "task" | "note";

export interface CaseEvent {
  id: string;
  date: string; // YYYY-MM-DD
  kind: EventKind;
  text: string;
  hours?: number; // billed rows
  source?: "meeting" | "harvey" | "case" | "capture"; // log rows
  logId?: string;
  taskId?: string;
  noteId?: string;
  meeting?: boolean; // a #meeting note
}

export interface CaseFile {
  matter: CaseRow;
  events: CaseEvent[];
  openTasks: { id: string; title: string; doDate: string | null; type: string; priority: number }[];
  people: { personId: string; name: string; org: string | null; role: string }[];
  billing: { month: number; year: number; total: number; last: string | null } | null;
  sheetError: string | null;
  today: string;
}

const pacificDay = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date(iso));
const round2 = (n: number) => Math.round(n * 100) / 100;

export async function getCaseFile(id: string): Promise<CaseFile | null> {
  const sb = getSupabase();
  const today = todayISO();
  const { cases } = await getCasesPageData();
  const matter = cases.find((c) => c.id === id);
  if (!matter) return null;

  const hasLogCols = !(await sb.from("entries").select("is_decision").limit(1)).error;
  const [logRes, doneRes, openRes, notesRes, peopleRes, billedRows] = await Promise.all([
    sb
      .from("entries")
      .select("id,raw,kind,routed_by,created_at" + (hasLogCols ? ",is_decision,occurred_on" : ""))
      .eq("matter_id", id)
      .neq("status", "dismissed")
      .order("created_at", { ascending: false })
      .limit(1000),
    sb.from("tasks").select("id,title,completed_at,type").eq("matter_id", id).eq("status", "Done").limit(1000),
    sb
      .from("tasks")
      .select("id,title,do_date,type,priority,status")
      .eq("matter_id", id)
      .not("status", "in", "(Done,Cancelled)")
      .order("do_date", { ascending: true, nullsFirst: false }),
    sb.from("note_links").select("notes(id,title,body,created_at)").eq("target_type", "matter").eq("target_id", id),
    sb.from("matter_people").select("role,people(id,name,org)").eq("matter_id", id),
    matter.billingName
      ? getClientRows(matter.billingName).then(
          (rows) => ({ rows, error: null as string | null }),
          (e: unknown) => ({ rows: [] as { date: string; hours: number; description: string }[], error: e instanceof Error ? e.message : "Couldn't read the hours sheet." })
        )
      : Promise.resolve({ rows: [] as { date: string; hours: number; description: string }[], error: null as string | null }),
  ]);

  const events: CaseEvent[] = [];

  type LogRow = { id: string; raw: string; kind: string; routed_by: string | null; created_at: string; is_decision?: boolean; occurred_on?: string | null };
  for (const r of ((logRes.data ?? []) as unknown as LogRow[])) {
    if (r.routed_by === "hours") continue;
    const decision = r.is_decision ?? isDecisionText(r.raw);
    if (!(r.kind === "log" || r.kind === "note" || decision)) continue;
    const source = r.routed_by === "meeting" ? "meeting" : r.routed_by === "harvey" ? "harvey" : r.routed_by === "manual" ? "case" : "capture";
    events.push({
      id: `log-${r.id}`,
      date: r.occurred_on ?? pacificDay(r.created_at),
      kind: decision ? "decision" : "update",
      text: source === "meeting" || source === "harvey" ? r.raw : logDisplay(r.raw),
      source,
      logId: r.id,
    });
  }

  for (const t of ((doneRes.data ?? []) as { id: string; title: string; completed_at: string | null; type: string }[])) {
    if (!t.completed_at || t.type === "Event") continue; // a past event isn't work done
    events.push({ id: `task-${t.id}`, date: pacificDay(t.completed_at), kind: "task", text: t.title, taskId: t.id });
  }

  type NoteRow = { notes: { id: string; title: string | null; body: string | null; created_at: string } | null };
  for (const n of ((notesRes.data ?? []) as unknown as NoteRow[])) {
    if (!n.notes) continue;
    const title = n.notes.title ?? n.notes.body?.trim().split("\n")[0]?.slice(0, 80) ?? "Untitled note";
    const dated = title.match(/^(\d{4}-\d{2}-\d{2})\s*·\s*(.*)$/); // meeting notes: "YYYY-MM-DD · title"
    events.push({
      id: `note-${n.notes.id}`,
      date: dated ? dated[1] : pacificDay(n.notes.created_at),
      kind: "note",
      text: dated ? dated[2] : title,
      noteId: n.notes.id,
      meeting: !!dated,
    });
  }

  for (const [i, b] of billedRows.rows.entries()) {
    events.push({ id: `bill-${b.date}-${i}`, date: b.date, kind: "billed", text: b.description || "(no description)", hours: b.hours });
  }

  // Newest first; within a day, decisions and updates above billing and tasks.
  const order: Record<EventKind, number> = { decision: 0, update: 1, note: 2, task: 3, billed: 4 };
  events.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : order[a.kind] - order[b.kind]));

  const month = today.slice(0, 7);
  const year = today.slice(0, 4);
  const billing = matter.billingName
    ? {
        month: round2(billedRows.rows.filter((r) => r.date.startsWith(month)).reduce((a, r) => a + r.hours, 0)),
        year: round2(billedRows.rows.filter((r) => r.date.startsWith(year)).reduce((a, r) => a + r.hours, 0)),
        total: round2(billedRows.rows.reduce((a, r) => a + r.hours, 0)),
        last: billedRows.rows[0]?.date ?? null,
      }
    : null;

  type PersonRow = { role: string; people: { id: string; name: string; org: string | null } | null };
  return {
    matter,
    events,
    openTasks: ((openRes.data ?? []) as { id: string; title: string; do_date: string | null; type: string; priority: number }[]).map((t) => ({
      id: t.id,
      title: t.title,
      doDate: t.do_date,
      type: t.type,
      priority: t.priority,
    })),
    people: ((peopleRes.data ?? []) as unknown as PersonRow[])
      .filter((p) => p.people)
      .map((p) => ({ personId: p.people!.id, name: p.people!.name, org: p.people!.org, role: p.role })),
    billing,
    sheetError: billedRows.error,
    today,
  };
}
