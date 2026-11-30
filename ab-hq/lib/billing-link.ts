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

/**
 * AB HQ decides which cases are open (Andy, 2026-11-28: "all should be active
 * until I move them to closed"), and the Clients tab follows: every billing
 * name linked to an open case is put on the tab if missing and set Active.
 * A new row copies the increment its sibling rows use ("COLA/…" rows bill in
 * tenths), else quarters; it's Billable unless it starts "GW/".
 */
function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export async function syncClientRows(
  names: string[]
): Promise<{ added: string[]; activated: number; nearMisses: { name: string; suggestion: string }[]; error?: string }> {
  const wanted = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  if (!wanted.length) return { added: [], activated: 0, nearMisses: [] };
  try {
    const { addClient, setClientsStatus } = await import("@/lib/hours-sheet");
    const clients = await loadClients();
    const have = new Set(clients.map((c) => c.name.toLowerCase()));
    const added: string[] = [];
    const nearMisses: { name: string; suggestion: string }[] = [];
    for (const n of wanted) {
      if (have.has(n.toLowerCase())) continue;
      // A name one or two letters off an existing row is a typo, not a new matter: don't add a duplicate.
      const close = nearClient(n, clients);
      if (close) {
        nearMisses.push({ name: n, suggestion: close.name });
        continue;
      }
      const prefix = n.includes("/") ? n.split("/")[0].trim().toLowerCase() : null;
      const sibs = prefix ? clients.filter((c) => c.name.toLowerCase().startsWith(prefix + "/")) : [];
      const counts = new Map<number, number>();
      for (const c of sibs) counts.set(c.increment, (counts.get(c.increment) ?? 0) + 1);
      const increment = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0.25;
      await addClient(n, !/^gw\//i.test(n), increment);
      added.push(n);
      have.add(n.toLowerCase());
    }
    const activated = await setClientsStatus(wanted, true);
    return { added, activated, nearMisses };
  } catch (e) {
    return { added: [], activated: 0, nearMisses: [], error: e instanceof Error ? e.message : "Couldn't update the Clients tab." };
  }
}

/** An existing Clients row one or two letters off `name` (a typo, not a new matter), if any. */
export function nearClient<T extends { name: string }>(name: string, clients: T[]): T | undefined {
  const b = squash(name);
  // "COLA/Medrano 1" next to "COLA/Medrano" is a numbered sibling, not a typo.
  const stem = (x: string) => x.replace(/\d+$/, "");
  return clients.find((c) => {
    const a = squash(c.name);
    if (a === b) return true;
    if (/\d$/.test(a) !== /\d$/.test(b) || (/\d$/.test(a) && stem(a) === stem(b))) return false;
    return Math.min(a.length, b.length) >= 6 && editDistance(a, b) <= 2;
  });
}

/** A case was closed: mark its Clients row Inactive, unless another open case still bills to it. */
export async function retireClientRow(caseId: string): Promise<void> {
  try {
    const sb = getSupabase();
    const { data } = await sb.from("matters").select("billing_name").eq("id", caseId).maybeSingle();
    const name = (data as { billing_name: string | null } | null)?.billing_name;
    if (!name) return;
    const { data: others } = await sb
      .from("matters")
      .select("id,status,disposition")
      .eq("billing_name", name)
      .neq("id", caseId);
    const stillOpen = ((others ?? []) as { status: string | null; disposition: string | null }[]).some(
      (m) => m.status !== "Closed" && !m.disposition
    );
    if (stillOpen) return;
    const { setClientsStatus } = await import("@/lib/hours-sheet");
    await setClientsStatus([name], false);
  } catch {
    // The sheet is a mirror here; a failure never blocks closing the case.
  }
}
