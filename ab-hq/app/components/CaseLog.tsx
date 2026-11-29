"use client";

import { useEffect, useState, useTransition } from "react";
import { addCaseLog, listCaseLog, removeLogEntry, setLogDecision } from "@/app/(app)/case-log-actions";
import type { CaseLogItem } from "@/lib/case-log";

const MO = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
function fmtDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const thisYear = new Date().getFullYear();
  return `${MO[m - 1]} ${d}${y !== thisYear ? ` ’${String(y).slice(2)}` : ""}`;
}
const SOURCE: Record<CaseLogItem["source"], string | null> = {
  capture: null,
  case: null,
  meeting: "MEETING",
  harvey: "HARVEY",
};

/** The case's running log: updates and decisions, newest first, with a box to add one. */
export default function CaseLog({ matterId }: { matterId: string }) {
  const [items, setItems] = useState<CaseLogItem[] | null>(null);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [only, setOnly] = useState<"all" | "decisions">("all");
  const [text, setText] = useState("");
  const [decision, setDecision] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [busy, start] = useTransition();

  useEffect(() => {
    let live = true;
    listCaseLog(matterId).then((r) => {
      if (!live) return;
      setItems(r.items);
      setNeedsMigration(!!r.needsMigration);
      if (!r.ok) setError(r.error ?? "Couldn't load the log.");
    });
    return () => {
      live = false;
    };
  }, [matterId]);

  function add() {
    const t = text.trim();
    if (!t) return;
    setError(null);
    start(async () => {
      const r = await addCaseLog(matterId, t, decision);
      if (r.ok && r.item) {
        setItems((prev) => [r.item!, ...(prev ?? [])]);
        setText("");
        setDecision(false);
      } else setError(r.error ?? "Couldn't add.");
    });
  }

  function toggle(it: CaseLogItem) {
    setItems((prev) => prev?.map((x) => (x.id === it.id ? { ...x, isDecision: !x.isDecision } : x)) ?? prev);
    start(async () => {
      const r = await setLogDecision(it.id, !it.isDecision);
      if (!r.ok) {
        setError(r.error ?? "Couldn't change it.");
        setItems((prev) => prev?.map((x) => (x.id === it.id ? it : x)) ?? prev);
      }
    });
  }

  function remove(it: CaseLogItem) {
    setItems((prev) => prev?.filter((x) => x.id !== it.id) ?? prev);
    start(async () => {
      const r = await removeLogEntry(it.id);
      if (!r.ok) setError(r.error ?? "Couldn't remove.");
    });
  }

  const decisions = items?.filter((i) => i.isDecision).length ?? 0;
  const shown = (items ?? []).filter((i) => only === "all" || i.isDecision);
  const visible = showAll ? shown : shown.slice(0, 12);

  return (
    <div className="drawer-field case-log">
      <div className="drawer-label case-log-head">
        <span>LOG {items && items.length > 0 ? `· ${items.length}` : ""}</span>
        {items && items.length > 0 && (
          <span className="case-log-filter">
            <button type="button" data-on={only === "all"} onClick={() => setOnly("all")}>
              All
            </button>
            <button type="button" data-on={only === "decisions"} onClick={() => setOnly("decisions")}>
              Decisions · {decisions}
            </button>
          </span>
        )}
      </div>

      <div className="case-log-add">
        <textarea
          className="drawer-select"
          rows={2}
          placeholder="Add an update, e.g. “OC will stipulate to the continuance.” Tick Decision for a call made, e.g. “No opposition to the continuance.”"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) add();
          }}
        />
        <div className="case-log-add-row">
          <label className="case-log-check">
            <input type="checkbox" checked={decision} onChange={(e) => setDecision(e.target.checked)} />
            Decision
          </label>
          <button type="button" className="btn-add" disabled={busy || !text.trim()} onClick={add}>
            Add
          </button>
        </div>
      </div>
      {needsMigration && (
        <div className="case-log-note">Decisions and dates need migration 0018 in Supabase.</div>
      )}
      {error && <div className="case-log-error">{error}</div>}

      {items === null && <div className="empty-note">Loading…</div>}
      {items && shown.length === 0 && (
        <div className="empty-note">
          {only === "decisions"
            ? "No decisions logged yet. From anywhere: ⌘K, then “HOI/Hoag decided: no opposition to the continuance”."
            : "Nothing logged yet. From anywhere: ⌘K, then “HOI/Hoag - OC will stipulate” (an update) or “HOI/Hoag decided: …” (a decision)."}
        </div>
      )}
      {visible.map((it) => (
        <div key={it.id} className={`case-log-row${it.isDecision ? " is-decision" : ""}`}>
          <span className="case-log-date">{fmtDay(it.date)}</span>
          <div className="case-log-body">
            {(it.isDecision || SOURCE[it.source]) && (
              <div className="case-log-tags">
                {it.isDecision && <span className="case-log-tag is-decision">◆ DECISION</span>}
                {SOURCE[it.source] && <span className="case-log-tag">{SOURCE[it.source]}</span>}
              </div>
            )}
            <div className="case-log-text">{it.text}</div>
          </div>
          <span className="case-log-actions">
            <button
              type="button"
              title={it.isDecision ? "Not a decision" : "Mark as a decision"}
              data-on={it.isDecision}
              onClick={() => toggle(it)}
            >
              ◆
            </button>
            <button type="button" title="Remove from the log" onClick={() => remove(it)}>
              ✕
            </button>
          </span>
        </div>
      ))}
      {shown.length > 12 && (
        <button type="button" className="tc-link case-log-more" onClick={() => setShowAll((v) => !v)}>
          {showAll ? "Show fewer" : `Show all ${shown.length}`}
        </button>
      )}
    </div>
  );
}
