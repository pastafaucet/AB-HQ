import HarveyClient from "@/app/components/HarveyClient";
import { todayISO } from "@/lib/task-map";

export const metadata = { title: "Updates · AB HQ" };
export const dynamic = "force-dynamic";
// Reading a long summary can take a minute or more.
export const maxDuration = 300;

export default function UpdatesPage() {
  return <HarveyClient today={todayISO()} />;
}
