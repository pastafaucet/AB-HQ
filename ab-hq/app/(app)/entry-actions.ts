"use server";

import { revalidatePath } from "next/cache";
import { getSupabase } from "@/lib/supabase";
import type { Entry, EntryKind } from "@/lib/data";
import { routeEntry, hasRoutingKey } from "@/lib/route-entry";
import { todayISO } from "@/lib/task-map";
import { parseQuickAdd } from "@/lib/quick-parse";
import {
  ENTRY_COLUMNS,
  ENTRY_COLUMNS_LEGACY,
  rowToEntry as toEntry,
  splitBillingLine,
  type EntryRowDB,
} from "@/lib/entry-map";
import { hasTimeEntry } from "@/lib/time-entry";
import { defaultCaptureDate, leadingSlashMatter, parseNewCase, matchMatter, splitCaptureLines, type CaptureLine } from "@/lib/capture-lines";
import { isDecisionText } from "@/lib/case-log";
import { captureTime, type TimeCaptureResult } from "./hours-actions";
import { createCaseFromCapture, type NewCaseResult } from "./case-capture-actions";

function revalidate() {
  revalidatePath("/work/inbox");
  revalidatePath("/plan/today");
}

export interface CaptureResult {
  ok: boolean;
  error?: string;
  entry?: Entry;
  // Human-readable routing outcome for the capture toast.
  routedTo?: string | null; // matter/project label, null = unfiled
  madeTask?: string | null; // created task title, if any
  madeDomain?: "Work" | "Personal" | null; // the created task's domain
  label?: string; // precomputed outcome line (used for multi-segment captures)
  time?: TimeCaptureResult; // set when the capture was a time entry for the hours sheet
  taskId?: string | null; // the task or event created, if any
  matterProblem?: string | null; // a typed matter that matched no case ("No case matches …")
  items?: CaptureItem[]; // one per line of a multi-line capture
  newCase?: NewCaseResult; // "new case: …": the case created, or what the card must ask
}

export interface CaptureItem {
  ok: boolean;
  label: string; // what was made, or the error
  problem?: string | null; // shown in amber under the line
  taskId?: string | null; // opens the drawer
}

interface RoutingContext {
  matters: { id: string; name: string; client: string | null }[];
  projects: { id: string; name: string }[];
}

async function captureOne(
  text: string,
  tenths: number | null,
  ctx: RoutingContext,
  line?: CaptureLine, // set for one line of a multi-line capture: its date, time and matter win
  onToday = false // Capture opened from the Today page: a dateless task lands on today
): Promise<CaptureResult> {
  const sb = getSupabase();

  const insertRow: Record<string, unknown> = { raw: text };
  if (tenths) insertRow.billed_tenths = tenths;
  let { data: inserted, error: insErr } = await sb
    .from("entries")
    .insert(insertRow)
    .select(ENTRY_COLUMNS)
    .single();
  if (insErr && tenths) {
    // Pre-0013 — retry without the tenths column, legacy select.
    delete insertRow.billed_tenths;
    ({ data: inserted, error: insErr } = await sb
      .from("entries")
      .insert(insertRow)
      .select(ENTRY_COLUMNS_LEGACY)
      .single());
  }
  if (insErr || !inserted) {
    const hint = insErr?.message?.includes("entries")
      ? "The entries table doesn't exist yet — run migration 0012 in Supabase."
      : insErr?.message;
    return { ok: false, error: hint ?? "Couldn't save." };
  }
  const entry = toEntry(inserted as EntryRowDB);

  const route = await routeEntry(text, todayISO(), ctx.matters, ctx.projects);
  // A single capture that starts with a typed matter ("HOI/Hoag - …") is
  // matched by the same exact rules as a multi-line one; no match, no case.
  let matterProblem: string | null = line?.matterProblem ?? null;
  if (route && !line) {
    const typed = leadingSlashMatter(text);
    if (typed) {
      const hit = matchMatter(typed, ctx.matters);
      if ("id" in hit) route.matterId = hit.id;
      else {
        route.matterId = null;
        matterProblem = hit.problem;
      }
    }
  }
  // "decided:" makes it a decision on the case log, not a to-do.
  const decided = isDecisionText(text);
  if (route && decided) route.kind = "log";
  if (route && line) {
    // The line's own reading wins over the model's: date from the line or its
    // header, time from the line, the typed matter matched by exact rules
    // (a typed matter with no match files no case, never a guess).
    if (line.calendar && (route.kind === "log" || route.kind === "note" || route.kind === "task")) {
      route.kind = "event";
      route.taskType = "Event";
    }
    if (route.kind === "task" || route.kind === "event") {
      route.doDate = line.date ?? route.doDate ?? null;
      route.doTime = line.time ?? route.doTime ?? null;
      if (line.typedMatter) {
        route.matterId = line.matterId;
        route.title = line.matterId ? line.title : `${line.typedMatter} ${line.title}`;
      } else route.title = route.title ?? line.title;
    } else if (line.typedMatter) route.matterId = line.matterId;
  }
  if (!route) {
    return {
      ok: true,
      entry,
      routedTo: null,
      madeTask: null,
      error: hasRoutingKey() ? undefined : "Saved unrouted — AI routing key not configured.",
    };
  }

  // Guardrail: an explicit priority marker (p1–p4) means Andy is assigning
  // work, so it's a task even when the model reads it as a log ("Tuesday
  // AB 218 work on fact sheets p1" was filed as a log on 2026-11-06 and no
  // task appeared). Billed time (tenths) stays a log. The deterministic
  // parser also fills a date, time, or priority the model dropped.
  if (!tenths) {
    const parsed = parseQuickAdd(
      text,
      todayISO(),
      ctx.matters.map((m) => ({ id: m.id, name: m.name, client: m.client ?? undefined })),
      ctx.projects
    );
    if ((route.kind === "log" || route.kind === "note") && parsed.priority) {
      route.kind = parsed.type === "Event" ? "event" : "task";
      route.taskType = route.taskType ?? parsed.type ?? "Task";
      const t = parsed.title || text;
      route.title = route.title ?? t.charAt(0).toUpperCase() + t.slice(1);
    }
    if (route.kind === "task" || route.kind === "event") {
      route.doDate = route.doDate ?? parsed.doDate ?? null;
      route.doTime = route.doTime ?? parsed.doTime ?? null;
      route.priority = route.priority ?? parsed.priority ?? null;
    }
  }
  route.doDate = defaultCaptureDate(route.kind, route.doDate, onToday, todayISO());

  // Derive a task when the entry implies one.
  let taskId: string | null = null;
  let madeTask: string | null = null;
  if ((route.kind === "task" || route.kind === "event") && route.title) {
    const taskRow: Record<string, unknown> = {
      title: route.title,
      status: route.doDate ? "To Do" : "Inbox",
      domain: route.domain,
      type: route.taskType ?? (route.kind === "event" ? "Event" : "Task"),
      priority: route.priority ?? 3,
      mit: false,
      do_date: route.doDate,
      do_time: route.doTime,
      duration_min: route.durationMin,
      matter_id: route.matterId,
      project_id: route.projectId,
    };
    if (route.waitingOn) taskRow.waiting_on = route.waitingOn;
    if (route.recur) taskRow.recur = route.recur;
    if (route.endDate) {
      taskRow.end_date = route.endDate;
      if (route.endTime) taskRow.end_time = route.endTime;
    }
    let { data: t, error: tErr } = await sb.from("tasks").insert(taskRow).select("id").single();
    if (tErr && route.endDate) {
      // Pre-0016: keep the item, lose only the end date.
      delete taskRow.end_date;
      delete taskRow.end_time;
      ({ data: t, error: tErr } = await sb.from("tasks").insert(taskRow).select("id").single());
    }
    if (tErr && (route.waitingOn || route.recur)) {
      // Pre-0012/0014 tasks table — retry without the newer columns.
      delete taskRow.waiting_on;
      delete taskRow.recur;
      ({ data: t, error: tErr } = await sb.from("tasks").insert(taskRow).select("id").single());
    }
    if (!tErr && t) {
      taskId = (t as { id: string }).id;
      // Toast shows what got scheduled, so misreads are caught immediately.
      const bits: string[] = [route.title];
      if (route.doDate) {
        const [, m, d] = route.doDate.split("-").map(Number);
        const MO = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
        let when = route.doDate === todayISO() ? `today, ${MO[m - 1]} ${d}` : `${MO[m - 1]} ${d}`;
        if (route.doTime) {
          const [h, min] = route.doTime.split(":").map(Number);
          const ap = h >= 12 ? "p" : "a";
          const h12 = h % 12 === 0 ? 12 : h % 12;
          when += ` ${h12}${min ? `:${String(min).padStart(2, "0")}` : ""}${ap}`;
        }
        if (route.endDate) {
          const [, em, ed] = route.endDate.split("-").map(Number);
          when += ` – ${MO[em - 1]} ${ed}`;
        }
        bits.push(when);
      }
      if ((route.taskType ?? "") === "Deadline") bits.push("DEADLINE");
      if (route.recur) bits.push("↻ recurring");
      madeTask = bits.join(" · ");
    }
  }

  // Entries with a confident matter (or a derived task) file themselves;
  // the rest wait in the Inbox for a one-click assignment.
  const status = route.matterId || taskId ? "filed" : "inbox";
  const { data: updated } = await sb
    .from("entries")
    .update({
      kind: route.kind,
      status,
      matter_id: route.matterId,
      project_id: route.projectId,
      task_id: taskId,
      summary: route.summary,
      routed_by: "ai",
    })
    .eq("id", entry.id)
    .select(ENTRY_COLUMNS)
    .single();
  // Separate write, so a database without migration 0018 still files the entry.
  if (decided) await sb.from("entries").update({ is_decision: true }).eq("id", entry.id);

  const matterName = route.matterId
    ? ctx.matters.find((m) => m.id === route.matterId)?.name ?? null
    : null;
  return {
    ok: true,
    entry: updated ? toEntry(updated as EntryRowDB) : entry,
    routedTo: matterName,
    madeTask,
    madeDomain: taskId ? route.domain : null,
    taskId,
    matterProblem,
    label: decided
      ? [matterName ? `decision logged on ${matterName}` : "decision saved to Inbox, no case matched", matterProblem]
          .filter(Boolean)
          .join(" · ")
      : undefined,
  };
}

/**
 * The one box. Saves the raw text immediately (capture never loses anything),
 * then routes it. A pasted billing line — "reviewed redlines (.4); emails with
 * CoCo re same (.2); …" — is split into one entry per activity, each with its
 * billed tenths, each routed on its own.
 */
export async function captureEntry(raw: string, opts: { onToday?: boolean } = {}): Promise<CaptureResult> {
  const onToday = !!opts.onToday;
  const clean = raw.trim();
  if (!clean) return { ok: false, error: "Empty entry." };

  // "new case: COLA - Espino, billable, tenths" (or "new matter:") creates a
  // case and links its billing name. Only this explicit prefix ever does.
  const nc = !clean.includes("\n") ? parseNewCase(clean) : null;
  if (nc) {
    const newCase = await createCaseFromCapture(nc.name, nc.billable, nc.increment, clean);
    return { ok: newCase.ok, newCase, error: newCase.ok ? undefined : newCase.error };
  }

  // A time in parentheses makes it a time entry: it goes to the hours sheet
  // (the record), checked before any task/event parsing.
  if (hasTimeEntry(clean)) {
    const time = await captureTime(clean);
    const ok = time.logged.length > 0 || time.pending.length > 0;
    return { ok, time, error: ok ? undefined : time.errors[0] ?? "Couldn't log that time." };
  }
  const sb = getSupabase();

  // Fetch routing context once (open matters + active projects).
  const [mattersRes, projectsRes] = await Promise.all([
    sb.from("matters").select("id,name,client,status,disposition"),
    sb.from("projects").select("id,name,status"),
  ]);
  const ctx: RoutingContext = {
    matters: ((mattersRes.data ?? []) as {
      id: string;
      name: string;
      client: string | null;
      status: string | null;
      disposition: string | null;
    }[]).filter((m) => m.status !== "Closed" && !m.disposition),
    projects: ((projectsRes.data ?? []) as { id: string; name: string; status: string }[]).filter(
      (p) => p.status === "Active"
    ),
  };

  // Several lines, each its own item (a calendar list under "Please put on
  // calendar today:"): one entry and one task/event per line.
  const lines = splitCaptureLines(clean, todayISO(), ctx.matters);
  if (lines) {
    const results = await Promise.all(
      lines.map((l) => captureOne(l.header ? `${l.header}\n${l.line}` : l.line, null, ctx, l, onToday))
    );
    revalidate();
    const items: CaptureItem[] = results.map((r) => ({
      ok: r.ok,
      label: !r.ok
        ? r.error ?? "Couldn't save."
        : r.label ?? [r.madeTask ? r.madeTask : "saved to Inbox, no task made", r.routedTo].filter(Boolean).join(" · "),
      problem: r.matterProblem ? `${r.matterProblem}. Saved with no case; set it in the drawer.` : null,
      taskId: r.taskId ?? null,
    }));
    const made = results.filter((r) => r.taskId).length;
    const problems = results.filter((r) => r.matterProblem).length;
    const bits = [`${made} of ${lines.length} items made`];
    if (problems) bits.push(`${problems} need${problems === 1 ? "s" : ""} a case`);
    return {
      ok: results.some((r) => r.ok),
      error: results.every((r) => !r.ok) ? results[0]?.error : undefined,
      label: bits.join(" · "),
      items,
    };
  }

  const segments = splitBillingLine(clean);
  if (segments.length === 1) {
    const r = await captureOne(segments[0].text, segments[0].tenths, ctx, undefined, onToday);
    if (r.ok && segments[0].tenths) {
      r.label = [
        `.${segments[0].tenths} logged`,
        r.routedTo ? `filed to ${r.routedTo}` : "unfiled — in Quick Drop",
      ].join(" · ");
    }
    revalidate();
    return r;
  }

  const results = await Promise.all(segments.map((s) => captureOne(s.text, s.tenths, ctx, undefined, onToday)));
  revalidate();
  const okCount = results.filter((r) => r.ok).length;
  const totalTenths = segments.reduce((a, s) => a + (s.tenths ?? 0), 0);
  const matterNames = [...new Set(results.map((r) => r.routedTo).filter(Boolean))] as string[];
  const unfiled = results.filter((r) => r.ok && !r.routedTo).length;
  const bits = [`${okCount} entries`, `${(totalTenths / 10).toFixed(1)}h logged`];
  if (matterNames.length) bits.push(`filed to ${matterNames.join(", ")}`);
  if (unfiled) bits.push(`${unfiled} unfiled`);
  return {
    ok: okCount > 0,
    error: okCount === 0 ? results[0]?.error : undefined,
    entry: results.find((r) => r.entry)?.entry,
    routedTo: matterNames[0] ?? null,
    madeTask: null,
    label: bits.join(" · "),
  };
}

/** Open cases for the Capture box's live preview (which case a line will file to). */
export async function listCaptureMatters(): Promise<{ id: string; name: string; client: string | null }[]> {
  const { data } = await getSupabase().from("matters").select("id,name,client,status,disposition");
  return ((data ?? []) as { id: string; name: string; client: string | null; status: string | null; disposition: string | null }[])
    .filter((m) => m.status !== "Closed" && !m.disposition)
    .map(({ id, name, client }) => ({ id, name, client }));
}

export interface EntryPatch {
  kind?: EntryKind;
  status?: Entry["status"];
  matterId?: string | null;
  projectId?: string | null;
  summary?: string | null;
}

export async function updateEntry(
  id: string,
  patch: EntryPatch
): Promise<{ ok: boolean; error?: string }> {
  const sb = getSupabase();
  const db: Record<string, unknown> = { routed_by: "manual" };
  if (patch.kind !== undefined) db.kind = patch.kind;
  if (patch.status !== undefined) db.status = patch.status;
  if (patch.matterId !== undefined) db.matter_id = patch.matterId;
  if (patch.projectId !== undefined) db.project_id = patch.projectId;
  if (patch.summary !== undefined) db.summary = patch.summary;
  const { error } = await sb.from("entries").update(db).eq("id", id);
  revalidate();
  return { ok: !error, error: error?.message };
}

/** Manually promote an entry to a task (for ones the AI left as log/note). */
export async function entryToTask(
  id: string
): Promise<{ ok: boolean; error?: string; taskTitle?: string }> {
  const sb = getSupabase();
  const { data: e, error: eErr } = await sb
    .from("entries")
    .select(ENTRY_COLUMNS)
    .eq("id", id)
    .single();
  if (eErr || !e) return { ok: false, error: eErr?.message ?? "Not found" };
  const entry = e as EntryRowDB;
  const title = (entry.summary ?? entry.raw).slice(0, 200);
  const { data: t, error: tErr } = await sb
    .from("tasks")
    .insert({
      title,
      status: "Inbox",
      domain: "Work",
      type: "Task",
      priority: 3,
      mit: false,
      matter_id: entry.matter_id,
      project_id: entry.project_id,
    })
    .select("id")
    .single();
  if (tErr || !t) return { ok: false, error: tErr?.message ?? "Couldn't create task" };
  await sb
    .from("entries")
    .update({ kind: "task", status: "filed", task_id: (t as { id: string }).id })
    .eq("id", id);
  revalidate();
  return { ok: true, taskTitle: title };
}

export async function deleteEntry(id: string): Promise<{ ok: boolean; error?: string }> {
  const sb = getSupabase();
  const { error } = await sb.from("entries").delete().eq("id", id);
  revalidate();
  return { ok: !error, error: error?.message };
}
