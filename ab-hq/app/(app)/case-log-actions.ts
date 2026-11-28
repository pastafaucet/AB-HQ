"use server";

import { revalidatePath } from "next/cache";
import { getSupabase } from "@/lib/supabase";
import { todayISO } from "@/lib/task-map";
import type { CaseLogItem } from "@/lib/case-log";
import { isDecisionText, logDisplay } from "@/lib/case-log";

// The case log: entries filed to a case that record what happened (kind log
// or note), plus anything marked a decision. Tasks and events live in Tasks;
// billed time lives on the hours sheet. Both stay out of the log.

interface LogRow {
  id: string;
  raw: string;
  summary: string | null;
  kind: string;
  routed_by: string | null;
  created_at: string;
  is_decision?: boolean;
  occurred_on?: string | null;
}

const pacificDay = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date(iso));

function toItem(r: LogRow): CaseLogItem {
  const decision = r.is_decision ?? isDecisionText(r.raw);
  return {
    id: r.id,
    raw: r.raw,
    text: r.routed_by === "meeting" || r.routed_by === "harvey" ? r.raw : logDisplay(r.raw),
    isDecision: decision,
    date: r.occurred_on ?? pacificDay(r.created_at),
    source:
      r.routed_by === "meeting"
        ? "meeting"
        : r.routed_by === "harvey"
          ? "harvey"
          : r.routed_by === "manual"
            ? "case"
            : "capture",
  };
}

/** Whether migration 0018 has run (the log works without it, minus decisions and dates). */
async function hasLogColumns(): Promise<boolean> {
  const { error } = await getSupabase().from("entries").select("is_decision").limit(1);
  return !error;
}

export async function listCaseLog(
  matterId: string
): Promise<{ ok: boolean; items: CaseLogItem[]; needsMigration?: boolean; error?: string }> {
  const sb = getSupabase();
  const full = await hasLogColumns();
  const cols = "id,raw,summary,kind,routed_by,created_at" + (full ? ",is_decision,occurred_on" : "");
  const { data, error } = await sb
    .from("entries")
    .select(cols)
    .eq("matter_id", matterId)
    .neq("status", "dismissed")
    .order("created_at", { ascending: false })
    .limit(300);
  if (error) return { ok: false, items: [], error: error.message };
  const rows = (data ?? []) as unknown as LogRow[];
  const items = rows
    .filter((r) => r.routed_by !== "hours")
    .filter((r) => r.kind === "log" || r.kind === "note" || r.is_decision)
    .map(toItem)
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1));
  return { ok: true, items, needsMigration: !full };
}

/** Add an update or a decision straight from the case. */
export async function addCaseLog(
  matterId: string,
  text: string,
  isDecision: boolean,
  occurredOn?: string | null
): Promise<{ ok: boolean; item?: CaseLogItem; error?: string }> {
  const raw = text.trim();
  if (!raw) return { ok: false, error: "Nothing to add." };
  const sb = getSupabase();
  const full = await hasLogColumns();
  const row: Record<string, unknown> = {
    raw,
    kind: "log",
    status: "filed",
    matter_id: matterId,
    routed_by: "manual",
  };
  if (full) {
    row.is_decision = isDecision || isDecisionText(raw);
    if (occurredOn && occurredOn !== todayISO()) row.occurred_on = occurredOn;
  } else if (isDecision) {
    return { ok: false, error: "Decisions need migration 0018 in Supabase first." };
  }
  const cols = "id,raw,summary,kind,routed_by,created_at" + (full ? ",is_decision,occurred_on" : "");
  const { data, error } = await sb.from("entries").insert(row).select(cols).single();
  if (error || !data) return { ok: false, error: error?.message ?? "Couldn't add." };
  revalidatePath("/work/inbox");
  return { ok: true, item: toItem(data as unknown as LogRow) };
}

export async function setLogDecision(id: string, isDecision: boolean): Promise<{ ok: boolean; error?: string }> {
  const { error } = await getSupabase().from("entries").update({ is_decision: isDecision }).eq("id", id);
  return { ok: !error, error: error ? "Decisions need migration 0018 in Supabase first." : undefined };
}

/** Remove from the log. The raw entry is kept (dismissed), as every capture is. */
export async function removeLogEntry(id: string): Promise<{ ok: boolean; error?: string }> {
  const { error } = await getSupabase().from("entries").update({ status: "dismissed" }).eq("id", id);
  revalidatePath("/work/inbox");
  return { ok: !error, error: error?.message };
}
