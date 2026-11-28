import BillingLinkClient from "@/app/components/BillingLinkClient";
import { getCasesPageData } from "@/lib/queries";
import { loadAliases, loadClients } from "@/lib/hours-sheet";
import { proposeBillingNames } from "@/lib/capture-lines";

export const metadata = { title: "Billing names · AB HQ" };
export const dynamic = "force-dynamic";

/** Link every case to its billing name on the hours sheet, in one pass. */
export default async function BillingLinkPage() {
  const { cases } = await getCasesPageData();
  const open = cases.filter((c) => c.status !== "Closed" && !c.disposition);
  let clientNames: string[] = [];
  let sheetError: string | null = null;
  try {
    clientNames = (await loadClients()).filter((c) => c.active).map((c) => c.name);
  } catch (e) {
    sheetError = e instanceof Error ? e.message : "Couldn't read the Clients tab.";
  }
  const aliases = await loadAliases();
  const proposals = proposeBillingNames(
    open.map((c) => ({ id: c.id, name: c.name, client: c.client || null })),
    clientNames,
    aliases
  );
  const rows = open
    .map((c, i) => ({
      id: c.id,
      name: c.name,
      current: c.billingName ?? null,
      proposal: proposals[i].proposal,
      others: proposals[i].others,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <BillingLinkClient
      rows={rows}
      clientNames={[...clientNames].sort((a, b) => a.localeCompare(b))}
      needsMigration={open.length > 0 && open[0].billingName === undefined}
      sheetError={sheetError}
    />
  );
}
