import WindDownClient from "@/app/components/WindDownClient";
import { getWindDownData } from "@/lib/queries";
import type { Scope } from "@/lib/scope";
import { getEveningExtras } from "@/lib/rituals";

export default async function WindMode({ scope }: { scope: Scope }) {
  const data = await getWindDownData(scope);
  const extras = await getEveningExtras(data.today);
  const dateLabel = new Date(`${data.today}T12:00:00`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  return (
    <WindDownClient
      key={scope}
      today={data.today}
      tomorrow={data.tomorrow}
      dateLabel={dateLabel}
      doneToday={data.doneToday}
      mits={data.mits}
      candidates={data.candidates}
      inboxEntries={data.inboxEntries}
      capturedToday={data.capturedToday}
      matters={data.matters}
      matterOptions={data.matterOptions}
      projects={data.projects}
      onTapForTomorrow={data.onTapForTomorrow}
      reflection={data.reflection}
      entriesReady={data.entriesReady}
      life={data.life}
      initialRunning={data.running}
      mediaTitles={data.mediaTitles}
      todayLog={extras.todayLog}
      timeCheck={extras.timeCheck}
      personalPeople={extras.personalPeople}
      mediaWith={extras.mediaWith}
    />
  );
}
