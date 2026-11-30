"use server";

import { revalidatePath } from "next/cache";
import { getSupabase } from "@/lib/supabase";

export interface PersonPatch {
  name?: string;
  org?: string | null;
  email?: string | null;
  phone?: string | null;
  notes?: string | null;
  domain?: "Work" | "Personal"; // migration 0020
  relationship?: string | null;
  birthday?: string | null;
  anniversary?: string | null;
}

export async function updatePerson(
  id: string,
  patch: PersonPatch
): Promise<{ ok: boolean; error?: string }> {
  const sb = getSupabase();
  const { error } = await sb.from("people").update(patch).eq("id", id);
  revalidatePath("/notes/people");
  return { ok: !error, error: error?.message };
}

export async function createPerson(
  name: string,
  domain?: "Work" | "Personal"
): Promise<{ ok: boolean; error?: string; id?: string }> {
  const sb = getSupabase();
  let { data, error } = await sb.from("people").insert(domain ? { name, domain } : { name }).select("id").single();
  if (error && domain) ({ data, error } = await sb.from("people").insert({ name }).select("id").single()); // before 0020
  revalidatePath("/notes/people");
  if (error || !data) return { ok: false, error: error?.message ?? "Insert failed" };
  return { ok: true, id: (data as { id: string }).id };
}

export async function deletePerson(id: string): Promise<{ ok: boolean; error?: string }> {
  const sb = getSupabase();
  const { error } = await sb.from("people").delete().eq("id", id);
  revalidatePath("/notes/people");
  return { ok: !error, error: error?.message };
}

export async function linkPersonToMatter(
  personId: string,
  matterId: string,
  role: string
): Promise<{ ok: boolean; error?: string; linkId?: string }> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from("matter_people")
    .insert({ matter_id: matterId, person_id: personId, role })
    .select("id")
    .single();
  revalidatePath("/notes/people");
  if (error || !data)
    return { ok: false, error: error?.message ?? "Couldn't link (already added?)" };
  return { ok: true, linkId: (data as { id: string }).id };
}

/** Shows, movies, books and games logged with this person, newest first. */
export async function listMediaWithPerson(
  personId: string
): Promise<{ ok: boolean; items: { id: string; date: string; kind: string; title: string }[] }> {
  const { data, error } = await getSupabase()
    .from("media_log_people")
    .select("media_log(id,date,kind,title)")
    .eq("person_id", personId);
  if (error) return { ok: false, items: [] };
  const items = ((data ?? []) as unknown as { media_log: { id: string; date: string; kind: string; title: string } | null }[])
    .map((r) => r.media_log)
    .filter((m): m is { id: string; date: string; kind: string; title: string } => !!m)
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  return { ok: true, items };
}
