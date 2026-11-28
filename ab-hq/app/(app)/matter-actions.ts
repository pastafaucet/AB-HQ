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
  const { error } = await sb.from("matters").update(toDb(patch)).eq("id", id);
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

/** Save the billing names approved on the link page, in one pass. */
export async function saveBillingNames(
  links: { caseId: string; billingName: string | null }[]
): Promise<{ ok: boolean; saved: number; error?: string }> {
  const sb = getSupabase();
  let saved = 0;
  for (const l of links) {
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
  return { ok: true, saved };
}
