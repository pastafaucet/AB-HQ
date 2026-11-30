import PeopleClient from "@/app/components/PeopleClient";
import { getPeoplePageData } from "@/lib/queries";
import { getScope } from "@/lib/scope-server";

export const metadata = { title: "People · AB HQ" };
export const dynamic = "force-dynamic";

export default async function PeoplePage() {
  const scope = await getScope();
  const { people, matters } = await getPeoplePageData(scope);
  return (
    <PeopleClient
      key={scope}
      people={people}
      matters={matters}
      newDomain={scope === "personal" ? "Personal" : scope === "work" ? "Work" : undefined}
    />
  );
}
