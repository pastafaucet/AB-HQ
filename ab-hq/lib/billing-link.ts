import "server-only";
import { getSupabase } from "@/lib/supabase";
import { loadAliases, loadClients } from "@/lib/hours-sheet";
import { proposeBillingNames } from "@/lib/capture-lines";

// Keeping cases and billing names linked as new ones appear (2026-11-28):
// a new case links itself when one Clients row matches it exactly, and a new
// Clients row (added from Capture or the Time screen) links itself to the one
// open, unlinked case it matches. Anything less certain is left for Andy, and
// shows in the Cases header as "N WITHOUT A BILLING NAME". Never throws.

/** Link a new case to its Clients row when exactly one matches. Returns the name linked, if any. */
export async function autoLinkCase(caseId: string): Promise<string | null> {
  try {
    const sb = getSupabase();
    const { data } = await sb.from("matters").select("id,name,client,billing_name").eq("id", caseId).maybeSingle();
    const m = data as { id: string; name: string; client: string | null; billing_name: string | null } | null;
    if (!m || m.billing_name) return null;
    const [clients, aliases] = await Promise.all([loadClients(), loadAliases()]);
    const [p] = proposeBillingNames([{ id: m.id, name: m.name, client: m.client }], clients, aliases);
    if (!p?.proposal) return null;
    const { error } = await sb.from("matters").update({ billing_name: p.proposal }).eq("id", m.id).is("billing_name", null);
    return error ? null : p.proposal;
  } catch {
    return null;
  }
}

/** Link a new Clients row to the one open case without a billing name that matches it. */
export async function autoLinkClient(clientName: string): Promise<string | null> {
  try {
    const sb = getSupabase();
    const { data, error } = await sb.from("matters").select("id,name,client,status,disposition").is("billing_name", null);
    if (error) return null;
    const open = ((data ?? []) as { id: string; name: string; client: string | null; status: string | null; disposition: string | null }[])
      .filter((m) => m.status !== "Closed" && !m.disposition);
    const hits = proposeBillingNames(open, [{ name: clientName, active: true, aliases: [] }]).filter((p) => p.proposal);
    if (hits.length !== 1) return null;
    await sb.from("matters").update({ billing_name: clientName }).eq("id", hits[0].caseId).is("billing_name", null);
    return open.find((m) => m.id === hits[0].caseId)?.name ?? null;
  } catch {
    return null;
  }
}
