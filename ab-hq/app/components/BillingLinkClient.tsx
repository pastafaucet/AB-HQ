"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveBillingNames } from "@/app/(app)/matter-actions";

interface Row {
  id: string;
  name: string;
  current: string | null;
  proposal: string | null;
  others: string[];
}

/**
 * One pass over every open case: each shows its proposed billing name
 * (exact matches only), changeable, and Save writes the checked ones.
 */
export default function BillingLinkClient({
  rows,
  clientNames,
  inactive,
  needsMigration,
  sheetError,
}: {
  rows: Row[];
  clientNames: string[];
  inactive: string[];
  needsMigration: boolean;
  sheetError: string | null;
}) {
  const router = useRouter();
  const [show, setShow] = useState<"todo" | "all">("todo");
  const [pick, setPick] = useState<Record<string, string>>(() =>
    Object.fromEntries(rows.map((r) => [r.id, r.current ?? r.proposal ?? ""]))
  );
  const [checked, setChecked] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(rows.map((r) => [r.id, !r.current && !!r.proposal]))
  );
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();

  const todo = rows.filter((r) => !r.current);
  const list = show === "todo" ? todo : rows;
  const toSave = rows.filter((r) => checked[r.id] && (pick[r.id] || null) !== r.current);
  const proposed = todo.filter((r) => r.proposal).length;

  function save() {
    setMsg(null);
    start(async () => {
      const r = await saveBillingNames(toSave.map((x) => ({ caseId: x.id, billingName: pick[x.id] || null })));
      const bits = r.ok ? [`Saved ${r.saved} billing name${r.saved === 1 ? "" : "s"}`] : [];
      if (r.added?.length) bits.push(`added ${r.added.length} to the Clients tab (${r.added.join(", ")})`);
      if (r.activated) bits.push(`set ${r.activated} Clients row${r.activated === 1 ? "" : "s"} Active`);
      if (r.nearMisses?.length) bits.push(`not added, check the spelling: ${r.nearMisses.join("; ")}`);
      if (r.sheetError) bits.push(`Clients tab not updated: ${r.sheetError}`);
      setMsg({ ok: r.ok && !r.sheetError && !r.nearMisses?.length, text: r.ok ? bits.join(" · ") + "." : r.error ?? "Couldn't save." });
      if (r.ok) router.refresh();
    });
  }

  return (
    <section className="pane">
      <div className="day-head">
        <div>
          <div className="kicker">CASES</div>
          <h1 className="display-h1">Billing names</h1>
        </div>
        <div className="day-head-summary">
          {todo.length} TO LINK · {proposed} PROPOSED

        </div>
      </div>
      <p className="bl-intro">
        Each case&rsquo;s name on the hours sheet&rsquo;s Clients tab, so the case shows its billed time and billing counts as
        activity. Proposals are exact matches only (HOI/Hoag = HOI v. Hoag). Check the ones to save, change any, then Save.
        Cases with no proposal can be picked by hand or left blank. AB HQ decides what&rsquo;s open: on Save, a name
        that isn&rsquo;t on the Clients tab is added there, and a row marked Inactive is set Active. Closing a case later
        marks its row Inactive.
      </p>
      {needsMigration && <div className="case-log-note">Run migration 0018 in Supabase before saving.</div>}
      {sheetError && <div className="case-log-error">{sheetError}</div>}

      <div className="bl-bar">
        <span className="case-log-filter">
          <button type="button" data-on={show === "todo"} onClick={() => setShow("todo")}>
            To link · {todo.length}
          </button>
          <button type="button" data-on={show === "all"} onClick={() => setShow("all")}>
            All · {rows.length}
          </button>
        </span>
        <button
          type="button"
          className="tc-link"
          onClick={() => setChecked((c) => ({ ...c, ...Object.fromEntries(list.map((r) => [r.id, !!pick[r.id]])) }))}
        >
          Check all with a name
        </button>
        <span className="bl-spacer" />
        {msg && <span className={msg.ok ? "bl-ok" : "case-log-error"}>{msg.text}</span>}
        <button type="button" className="tc-primary" disabled={busy || toSave.length === 0} onClick={save}>
          {busy ? "Saving…" : `Save ${toSave.length}`}
        </button>
      </div>

      <datalist id="bl-clients">
        {clientNames.map((n) => (
          <option key={n} value={n}>
            {inactive.includes(n) ? "inactive" : ""}
          </option>
        ))}
      </datalist>
      {list.length === 0 && <div className="empty-note">Every open case has a billing name.</div>}
      {list.map((r) => {
        const v = pick[r.id] ?? "";
        const unknown = v && !clientNames.includes(v);
        return (
          <div key={r.id} className="bl-row">
            <input
              type="checkbox"
              checked={!!checked[r.id]}
              onChange={(e) => setChecked((c) => ({ ...c, [r.id]: e.target.checked }))}
            />
            <span className="bl-case">{r.name}</span>
            <span className="bl-pick">
              <input
                className="drawer-select"
                list="bl-clients"
                placeholder={r.others.length ? `More than one: ${r.others.join(", ")}` : "No match — pick or leave blank"}
                value={v}
                onChange={(e) => {
                  setPick((p) => ({ ...p, [r.id]: e.target.value }));
                  setChecked((c) => ({ ...c, [r.id]: true }));
                }}
              />
              {r.current ? (
                <span className="bl-tag">linked</span>
              ) : r.proposal && v === r.proposal ? (
                <span className="bl-tag is-proposed">proposed</span>
              ) : null}
              {unknown && <span className="bl-tag is-new">new · will be added to the Clients tab</span>}
              {v && inactive.includes(v) && <span className="bl-tag is-new">will be set Active</span>}
            </span>
          </div>
        );
      })}
    </section>
  );
}
