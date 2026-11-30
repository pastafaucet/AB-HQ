"use server";

import { revalidatePath } from "next/cache";
import { getSupabase } from "@/lib/supabase";
import { billingNameFor, proposeBillingNames } from "@/lib/capture-lines";

// "new case: COLA - Espino, billable, tenths" in Capture (Andy, 2026-11-30).
// Only the explicit "new case:" / "new matter:" prefix gets here; a plain task
// line never creates a case. The case is created as typed, status Active, and
// linked to its Clients row: an existing row if one matches (no new row),
// otherwise a new row in the sheet's slash style. A new row needs Billable /
// Non-billable and tenths / quarters; if either is missing, nothing is created
// and the Capture card asks.

export interface NewCaseResult {
  ok: boolean;
  status: "created" | "needs" | "error";
  name: string;
  billingName: string; // the row linked, or the one that would be added
  existingRow?: boolean; // linked to a row already on the Clients tab
  addedRow?: boolean; // a new Clients row was written
  billable?: boolean | null;
  increment?: 0.1 | 0.25 | null;
  caseId?: string;
  warning?: string | null; // created, but something about the sheet needs Andy
  error?: string;
}

export async function createCaseFromCapture(
  name: string,
  billable: boolean | null,
  increment: 0.1 | 0.25 | null,
  raw?: string
): Promise<NewCaseResult> {
  const caseName = name.trim().replace(/\s+/g, " ");
  const base = { name: caseName, billingName: billingNameFor(caseName), billable, increment };
  if (!caseName) return { ...base, ok: false, status: "error", error: "Give the new case a name." };
  const sb = getSupabase();

  // Never a duplicate open case.
  const { data: existing } = await sb.from("matters").select("id,name,status,disposition").ilike("name", caseName);
  const dupe = ((existing ?? []) as { id: string; name: string; status: string | null; disposition: string | null }[]).find(
    (m) => m.name.trim().toLowerCase() === caseName.toLowerCase() && m.status !== "Closed" && !m.disposition
  );
  if (dupe) return { ...base, ok: false, status: "error", caseId: dupe.id, error: `“${dupe.name}” is already an open case.` };

  // Which Clients row does it bill to? An exact match wins and adds no row.
  const { loadClients, loadAliases, addClient, setClientsStatus } = await import("@/lib/hours-sheet");
  const { nearClient } = await import("@/lib/billing-link");
  let clients: Awaited<ReturnType<typeof loadClients>>;
  let aliases: Awaited<ReturnType<typeof loadAliases>>;
  try {
    [clients, aliases] = await Promise.all([loadClients(), loadAliases()]);
  } catch (e) {
    return { ...base, ok: false, status: "error", error: `Couldn't read the Clients tab: ${e instanceof Error ? e.message : e}` };
  }
  const client = caseName.split(/\s+v(?:s)?\.?\s+|\s*\/\s*|\s+[-–—]\s+/i)[0]?.trim() || null;
  const [p] = proposeBillingNames([{ id: "new", name: caseName, client }], clients, aliases);
  const match = p?.proposal ?? null;

  let billingName = match ?? base.billingName;
  let addRow = false;
  if (!match) {
    const exactName = clients.find((c) => c.name.toLowerCase() === billingName.toLowerCase());
    if (exactName) billingName = exactName.name;
    else {
      const near = nearClient(billingName, clients);
      if (near)
        return {
          ...base,
          ok: false,
          status: "error",
          error: `“${billingName}” is close to “${near.name}” on the Clients tab. If it’s the same matter, type the case name to match; nothing was created.`,
        };
      if (billable === null || increment === null) return { ...base, ok: true, status: "needs" };
      addRow = true;
    }
  }

  // Create the case.
  const { data, error } = await sb.from("matters").insert({ name: caseName, client, status: "Active" }).select("id").single();
  if (error || !data) return { ...base, ok: false, status: "error", error: error?.message ?? "Couldn't create the case." };
  const caseId = (data as { id: string }).id;

  // The Clients row: add it (new) or make sure it's Active (existing), then link.
  let warning: string | null = null;
  try {
    if (addRow) await addClient(billingName, billable!, increment!);
    else await setClientsStatus([billingName], true);
  } catch (e) {
    warning = `Case created, but the Clients tab wasn’t updated: ${e instanceof Error ? e.message : e}`;
  }
  if (!warning || !addRow) {
    const { error: linkErr } = await sb.from("matters").update({ billing_name: billingName }).eq("id", caseId);
    if (linkErr) warning = `Case created, but its billing name wasn’t saved (${linkErr.message}).`;
  }

  // Keep the capture itself, filed to the new case.
  if (raw?.trim()) {
    await sb.from("entries").insert({ raw: raw.trim(), kind: "note", status: "filed", matter_id: caseId, routed_by: "manual", summary: `New case: ${caseName}` });
  }

  revalidatePath("/work/cases");
  revalidatePath("/work/inbox");
  const row = clients.find((c) => c.name === billingName);
  return {
    ...base,
    ok: true,
    status: "created",
    caseId,
    billingName,
    existingRow: !addRow,
    addedRow: addRow && !warning,
    billable: addRow ? billable : row?.billable ?? null,
    increment: addRow ? increment : ((row?.increment as 0.1 | 0.25 | undefined) ?? null),
    warning,
  };
}
