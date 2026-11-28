"use server";

import { revalidatePath } from "next/cache";
import { getSupabase } from "@/lib/supabase";

export interface MatterPatch {
  name?: string;
  client?: string | null;
  status?: string | null;
  caseNumber?: string | null;
  court?: string | null;
  nextDeadline?: string | null; // YYYY-MM-DD
  disposition?: string | null;
  billingName?: string | null; // Clients-tab name on the hours sheet (migration 0018)
}

export interface MatterPersonRow {
  linkId: string;
  personId: string;
  name: string;
  org: string | null;
  role: string;
}

export interface PersonOption {
  id: string;
  name: string;
  org: string | null;
}

function toDb(patch: MatterPatch): Record<string, unknown> {
  const db: Record<string, unknown> = {};
  if (patch.name !== undefined) db.name = patch.name;
  if (patch.client !== undefined) db.client = patch.client;
  if (patch.status !== undefined) db.status = patch.status;
  if (patch.caseNumber !== undefined) db.case_number = patch.caseNumber;
  if (patch.court !== undefined) db.court = patch.court;
  if (patch.nextDeadline !== undefined) db.next_deadline = patch.nextDeadline;
  if (patch.disposition !== undefined) db.disposition = patch.disposition;
  if (patch.billingName !== undefined) db.billing_name = patch.billingName?.trim() || null;
  // Closing stamps closed_at; reopening (or clearing the disposition) clears it.
  if (patch.status !== undefined || patch.disposition !== undefined) {
    if (patch.status === "Closed" || patch.disposition) db.closed_at = new Date().toISOString();
    else db.closed_at = null;
  }
  return db;
}

export async function updateMatter(
  id: string,
  patch: MatterPatch
): Promise<{ ok: boolean; error?: string }> {
  const sb = getSupabase();
  // The drawer saves every field each time, so compare with what's stored to find real changes.
  const before = await sb.from("matters").select("status,disposition,billing_name").eq("id", id).maybeSingle();
  const prev = before.error
    ? null
    : (before.data as { status: string | null; disposition: string | null; billing_name: string | null } | null);
  const db = toDb(patch);
  const wasOpen = prev ? prev.status !== "Closed" && !prev.disposition : null;
  const status = patch.status !== undefined ? patch.status : prev?.status ?? null;
  const disposition = patch.disposition !== undefined ? patch.disposition : prev?.disposition ?? null;
  const isOpen = status !== "Closed" && !disposition;
  // closed_at marks the day it closed, not the last time a closed case was edited.
  if (wasOpen === isOpen) delete db.closed_at;

  const { error } = await sb.from("matters").update(db).eq("id", id);
  if (!error && prev && wasOpen !== null) {
    // The Clients tab follows AB HQ: closing a case retires its row, reopening or linking one makes it Active.
    const billing = patch.billingName !== undefined ? patch.billingName?.trim() || null : prev.billing_name;
    const { retireClientRow, syncClientRows } = await import("@/lib/billing-link");
    if (wasOpen && !isOpen) await retireClientRow(id);
    else if (isOpen && billing && (!wasOpen || billing !== prev.billing_name)) await syncClientRows([billing]);
  }
  revalidatePath("/work/cases");
  return { ok: !error, error: error?.message };
}

export async function createMatter(
  name: string
): Promise<{ ok: boolean; error?: string; id?: string }> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from("matters")
    .insert({ name, status: "Active" })
    .select("id")
    .single();
  if (error || !data) {
    revalidatePath("/work/cases");
    return { ok: false, error: error?.message ?? "Insert failed" };
  }
  const id = (data as { id: string }).id;
  // A new case links itself to its billing name when one Clients row matches exactly.
  const { autoLinkCase } = await import("@/lib/billing-link");
  await autoLinkCase(id);
  revalidatePath("/work/cases");
  return { ok: true, id };
}

export async function listMatterPeople(
  matterId: string
): Promise<{ ok: boolean; error?: string; people: MatterPersonRow[] }> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from("matter_people")
    .select("id,role,person_id,people(id,name,org)")
    .eq("matter_id", matterId)
    .order("created_at", { ascending: true });
  if (error) return { ok: false, error: error.message, people: [] };
  const rows = (data as unknown as {
    id: string;
    role: string;
    person_id: string;
    people: { id: string; name: string; org: string | null } | null;
  }[])
    .filter((r) => r.people)
    .map((r) => ({
      linkId: r.id,
      personId: r.person_id,
      name: r.people!.name,
      org: r.people!.org,
      role: r.role,
    }));
  return { ok: true, people: rows };
}

export async function listAllPeople(): Promise<{
  ok: boolean;
  error?: string;
  people: PersonOption[];
}> {
  const sb = getSupabase();
  const { data, error } = await sb.from("people").select("id,name,org").order("name");
  if (error) return { ok: false, error: error.message, people: [] };
  return { ok: true, people: data as PersonOption[] };
}

/** Attach a person to a matter, creating the person if they're new. */
export async function addPersonToMatter(
  matterId: string,
  name: string,
  org: string | null,
  role: string
): Promise<{ ok: boolean; error?: string; person?: MatterPersonRow }> {
  const sb = getSupabase();
  const cleanName = name.trim();
  if (!cleanName) return { ok: false, error: "Name is required." };
  const cleanOrg = org?.trim() || null;

  // Reuse an existing person on exact name(+org) match, else create.
  let query = sb.from("people").select("id,name,org").ilike("name", cleanName);
  query = cleanOrg ? query.ilike("org", cleanOrg) : query.is("org", null);
  const { data: existing } = await query.limit(1).maybeSingle();

  let person = existing as PersonOption | null;
  if (!person) {
    const { data: created, error: cErr } = await sb
      .from("people")
      .insert({ name: cleanName, org: cleanOrg })
      .select("id,name,org")
      .single();
    if (cErr || !created) return { ok: false, error: cErr?.message ?? "Couldn't create person" };
    person = created as PersonOption;
  }

  const { data: link, error: lErr } = await sb
    .from("matter_people")
    .insert({ matter_id: matterId, person_id: person.id, role })
    .select("id")
    .single();
  if (lErr || !link)
    return { ok: false, error: lErr?.message ?? "Couldn't link person (already added?)" };
  revalidatePath("/work/cases");
  return {
    ok: true,
    person: {
      linkId: (link as { id: string }).id,
      personId: person.id,
      name: person.name,
      org: person.org,
      role,
    },
  };
}

export async function removePersonFromMatter(
  linkId: string
): Promise<{ ok: boolean; error?: string }> {
  const sb = getSupabase();
  const { error } = await sb.from("matter_people").delete().eq("id", linkId);
  revalidatePath("/work/cases");
  return { ok: !error, error: error?.message };
}

// ---------------- billing names (the hours sheet's Clients tab) ----------------

/** The Clients-tab names, for the billing-name picker. */
export async function listBillingNames(): Promise<{ ok: boolean; names: string[]; error?: string }> {
  try {
    const { loadClients } = await import("@/lib/hours-sheet");
    const clients = await loadClients();
    // Inactive rows too: open cases often bill to a row marked Inactive.
    return { ok: true, names: clients.map((c) => c.name).sort((a, b) => a.localeCompare(b)) };
  } catch (e) {
    return { ok: false, names: [], error: e instanceof Error ? e.message : "Couldn't read the Clients tab." };
  }
}

/** A case's billed time, read from the hours sheet by its billing name. */
export async function getCaseBilling(billingName: string) {
  try {
    const { getClientBilling } = await import("@/lib/hours-sheet");
    const { todayISO } = await import("@/lib/task-map");
    return { ok: true as const, billing: await getClientBilling(billingName, todayISO()) };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : "Couldn't read the hours sheet." };
  }
}

/**
 * Save the billing names approved on the link page, in one pass. The Clients
 * tab is updated first (missing names added, Inactive rows set Active); a name
 * that looks like a misspelling of an existing row is not added and its link
 * is not saved, so Andy can fix the spelling.
 */
export async function saveBillingNames(
  links: { caseId: string; billingName: string | null }[]
): Promise<{
  ok: boolean;
  saved: number;
  error?: string;
  added?: string[];
  activated?: number;
  nearMisses?: string[];
  sheetError?: string;
}> {
  const sb = getSupabase();
  const { syncClientRows } = await import("@/lib/billing-link");
  const sync = await syncClientRows(links.map((l) => l.billingName ?? "").filter(Boolean));
  const skip = new Set(sync.nearMisses.map((m) => m.name.toLowerCase()));
  let saved = 0;
  for (const l of links) {
    if (l.billingName && skip.has(l.billingName.trim().toLowerCase())) continue;
    const { error } = await sb
      .from("matters")
      .update({ billing_name: l.billingName?.trim() || null })
      .eq("id", l.caseId);
    if (error) {
      return {
        ok: false,
        saved,
        error: /billing_name/.test(error.message) ? "Run migration 0018 in Supabase first." : error.message,
      };
    }
    saved++;
  }
  revalidatePath("/work/cases");
  return {
    ok: true,
    saved,
    added: sync.added,
    activated: sync.activated,
    nearMisses: sync.nearMisses.map((m) => `${m.name} (did you mean ${m.suggestion}?)`),
    sheetError: sync.error,
  };
}
