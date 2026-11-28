"use server";

import { revalidatePath } from "next/cache";
import { getSupabase } from "@/lib/supabase";
import { readHarveySummary, type HarveyItem } from "@/lib/harvey";

async function openCases() {
  const sb = getSupabase();
  const { data } = await sb.from("matters").select("id,name,client,status,disposition");
  const rows = ((data ?? []) as { id: string; name: string; client: string | null; status: string | null; disposition: string | null }[])
    .filter((m) => m.status !== "Closed" && !m.disposition);
  const billing = await sb.from("matters").select("id,billing_name");
  const bn = billing.error
    ? new Map<string, string | null>()
    : new Map(((billing.data ?? []) as { id: string; billing_name: string | null }[]).map((r) => [r.id, r.billing_name]));
  return rows.map((m) => ({ id: m.id, name: m.name, client: m.client, billingName: bn.get(m.id) ?? null }));
}

/** Read a pasted Harvey summary into proposed case updates. Saves nothing. */
export async function readHarvey(
  text: string,
  summaryDate: string
): Promise<{ ok: boolean; items: HarveyItem[]; cases: { id: string; name: string }[]; error?: string }> {
  const t = text.trim();
  const cases = await openCases();
  const list = cases.map((c) => ({ id: c.id, name: c.name })).sort((a, b) => a.name.localeCompare(b.name));
  if (!t) return { ok: false, items: [], cases: list, error: "Paste the summary first." };
  const r = await readHarveySummary(t, summaryDate, cases);
  return { ok: !r.error, items: r.items, cases: list, error: r.error };
}

export interface HarveySaveItem {
  matterId: string;
  update: string;
  isDecision: boolean;
  task: { title: string; dueDate: string | null } | null;
}

/**
 * Save the approved items: each goes on its case's log (dated the summary
 * day), with its task if one was kept. The pasted summary itself is kept in
 * the ledger, as every capture is. Pasting the same summary again doesn't
 * add the same update twice.
 */
export async function saveHarvey(
  summaryDate: string,
  rawSummary: string,
  items: HarveySaveItem[]
): Promise<{ ok: boolean; logged: number; tasks: number; skipped: number; error?: string }> {
  const sb = getSupabase();
  const probe = await sb.from("entries").select("is_decision").limit(1);
  if (probe.error) return { ok: false, logged: 0, tasks: 0, skipped: 0, error: "Run migration 0018 in Supabase first." };

  // The paste itself, once per day's summary.
  const raw = rawSummary.trim();
  const { data: same } = await sb.from("entries").select("id").eq("routed_by", "harvey").eq("raw", raw).limit(1);
  if (!same?.length)
    await sb.from("entries").insert({ raw, kind: "note", status: "filed", routed_by: "harvey", occurred_on: summaryDate });

  const matterIds = [...new Set(items.map((i) => i.matterId))];
  const { data: prior } = await sb
    .from("entries")
    .select("raw,matter_id")
    .eq("routed_by", "harvey")
    .in("matter_id", matterIds.length ? matterIds : ["00000000-0000-0000-0000-000000000000"]);
  const have = new Set(((prior ?? []) as { raw: string; matter_id: string }[]).map((p) => `${p.matter_id}|${p.raw.trim().toLowerCase()}`));

  let logged = 0;
  let tasks = 0;
  let skipped = 0;
  for (const i of items) {
    const text = i.update.trim();
    if (!text || have.has(`${i.matterId}|${text.toLowerCase()}`)) {
      skipped++;
      continue;
    }
    let taskId: string | null = null;
    if (i.task?.title.trim()) {
      const { data: t } = await sb
        .from("tasks")
        .insert({
          title: i.task.title.trim(),
          status: i.task.dueDate ? "To Do" : "Inbox",
          domain: "Work",
          type: "Task",
          priority: 3,
          mit: false,
          do_date: i.task.dueDate,
          matter_id: i.matterId,
        })
        .select("id")
        .single();
      if (t) {
        taskId = (t as { id: string }).id;
        tasks++;
      }
    }
    const { error } = await sb.from("entries").insert({
      raw: text,
      kind: "log",
      status: "filed",
      matter_id: i.matterId,
      task_id: taskId,
      routed_by: "harvey",
      is_decision: i.isDecision,
      occurred_on: summaryDate,
    });
    if (error) return { ok: false, logged, tasks, skipped, error: error.message };
    logged++;
  }
  revalidatePath("/work/cases");
  revalidatePath("/plan/today");
  return { ok: true, logged, tasks, skipped };
}
