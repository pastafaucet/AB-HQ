import WorkLogClient from "@/app/components/WorkLogClient";
import { getDayLog } from "@/lib/day-log";
import { todayISO } from "@/lib/task-map";

export const metadata = { title: "Log · AB HQ" };
export const dynamic = "force-dynamic";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
function shift(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

/** Work → Log: every case's updates, decisions and billed time, day by day. */
export default async function LogPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const today = todayISO();
  let to = sp.to && ISO.test(sp.to) ? sp.to : today;
  let from = sp.from && ISO.test(sp.from) ? sp.from : shift(to, -6);
  if (from > to) [from, to] = [to, from];
  if (from < shift(to, -92)) from = shift(to, -92); // at most about three months at a time
  const log = await getDayLog(from, to);
  return <WorkLogClient key={`${from}-${to}`} log={log} />;
}
