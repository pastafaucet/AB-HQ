"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { createCaseFromCapture, type NewCaseResult } from "@/app/(app)/case-capture-actions";

const incLabel = (i: number | null | undefined) => (i === 0.1 ? "tenths" : i === 0.25 ? "quarters" : null);
const billLabel = (b: boolean | null | undefined) => (b === true ? "Billable" : b === false ? "Non-billable" : null);

/** What "new case: …" created, or the two questions it needs answered first. */
export default function NewCaseCard({ result, raw }: { result: NewCaseResult; raw: string }) {
  const [r, setR] = useState(result);
  const [billable, setBillable] = useState<boolean | null>(result.billable ?? null);
  const [increment, setIncrement] = useState<0.1 | 0.25 | null>(result.increment ?? null);
  const [busy, start] = useTransition();

  function create() {
    start(async () => setR(await createCaseFromCapture(r.name, billable, increment, raw)));
  }

  if (r.status === "created") {
    const terms = [billLabel(r.billable), incLabel(r.increment)].filter(Boolean).join(", ");
    return (
      <div className="capture-items new-case-card">
        <div className="capture-item">
          <Link className="capture-item-label" href={`/work/cases/${r.caseId}`}>
            Created case {r.name} →
          </Link>
        </div>
        <div className="capture-item">
          <span className="capture-item-label">
            {r.addedRow
              ? `Added ${r.billingName} to the Clients tab${terms ? ` (${terms})` : ""} and linked it`
              : r.existingRow
                ? `Linked to ${r.billingName}, already on the Clients tab${terms ? ` (${terms})` : ""}; no new row`
                : `Billing name ${r.billingName}`}
          </span>
        </div>
        {r.warning && <div className="capture-item-problem">{r.warning}</div>}
      </div>
    );
  }

  if (r.status === "error") return <div className="capture-item-problem">{r.error}</div>;

  // "needs": no Clients row matches, so a new one needs both answers.
  return (
    <div className="new-case-card new-case-ask">
      <div className="new-case-q">
        New case <b>{r.name}</b>. {r.billingName} isn&rsquo;t on the Clients tab, so it will be added. Pick both, then Create.
      </div>
      <div className="new-case-choices">
        <span className="case-log-filter">
          <button type="button" data-on={billable === true} onClick={() => setBillable(true)}>Billable</button>
          <button type="button" data-on={billable === false} onClick={() => setBillable(false)}>Non-billable</button>
        </span>
        <span className="case-log-filter">
          <button type="button" data-on={increment === 0.1} onClick={() => setIncrement(0.1)}>Tenths (.1)</button>
          <button type="button" data-on={increment === 0.25} onClick={() => setIncrement(0.25)}>Quarters (.25)</button>
        </span>
        <button type="button" className="btn-add" disabled={busy || billable === null || increment === null} onClick={create}>
          {busy ? "Creating…" : "Create"}
        </button>
      </div>
    </div>
  );
}
