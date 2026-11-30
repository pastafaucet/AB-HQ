import Link from "next/link";

export interface TodayLogItem {
  id: string;
  caseId: string | null;
  caseName: string;
  kind: "update" | "decision";
  text: string;
}

/** Wind Down's look at what got logged on cases today, read-only. */
export default function TodayLogCard({ items, today }: { items: TodayLogItem[]; today: string }) {
  return (
    <div className="tlc">
      {items.length === 0 && (
        <div className="empty-note">
          Nothing logged on a case today. Anything worth a line? ⌘K, then &ldquo;HOI/Hoag - …&rdquo;.
        </div>
      )}
      {items.map((i) => (
        <div key={i.id} className="tlc-row">
          <span className="tlc-case">
            {i.caseId ? <Link href={`/work/cases/${i.caseId}`}>{i.caseName}</Link> : i.caseName}
          </span>
          <span className="tlc-text">
            {i.kind === "decision" && <span className="cf-tag is-decision">◆ </span>}
            {i.text}
          </span>
        </div>
      ))}
      <Link href={`/work/log?from=${today}&to=${today}`} className="tc-link tlc-more">
        Open today in the Log →
      </Link>
    </div>
  );
}
