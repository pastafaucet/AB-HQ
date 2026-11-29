"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import type { CaseEvent, CaseFile, EventKind } from "@/lib/case-file";
import { addCaseLog, removeLogEntry, setLogDecision } from "@/app/(app)/case-log-actions";
import { formatHours } from "@/lib/time-entry";
import type { CaseRow } from "@/lib/queries";
import { applyChange, openDrawer, useDrawerChanges } from "./drawers/bus";
import CaseFileSide from "./CaseFileSide";

const MONTHS = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function fmtDay(iso: string): { day: string; dow: string } {
  const [y, m, d] = iso.split("-").map(Number);
  return { day: `${MO[m - 1]} ${d}`, dow: DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] };
}

type Filter = "all" | "decision" | "update" | "billed" | "task" | "note";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "decision", label: "Decisions" },
  { key: "update", label: "Updates" },
  { key: "billed", label: "Billed" },
  { key: "task", label: "Tasks done" },
  { key: "note", label: "Notes & meetings" },
];
const PAGE = 200;

function Tag({ e }: { e: CaseEvent }) {
  if (e.kind === "decision") return <span className="cf-tag is-decision">◆ DECISION</span>;
  if (e.kind === "billed") return <span className="cf-tag is-billed">BILLED {formatHours(e.hours ?? 0)}</span>;
  if (e.kind === "task") return <span className="cf-tag is-task">✓ TASK</span>;
  if (e.kind === "note") return <span className="cf-tag is-note">{e.meeting ? "MEETING" : "NOTE"}</span>;
  return <span className="cf-tag">UPDATE</span>;
}

/** The case file: a header, an add box, and the case's whole history as one timeline. */
export default function CaseFileClient({ file }: { file: CaseFile }) {
  const [matter, setMatter] = useState<CaseRow>(file.matter);
  // Edits made in the case drawer (Edit details) show here without a reload.
  useDrawerChanges<CaseRow>("case", (d) => setMatter((m) => applyChange([m], d)[0] ?? m));
  const [events, setEvents] = useState<CaseEvent[]>(file.events);
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [text, setText] = useState("");
  const [decision, setDecision] = useState(false);
  const [date, setDate] = useState(file.today);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const counts = useMemo(() => {
    const c: Record<EventKind, number> = { decision: 0, update: 0, billed: 0, task: 0, note: 0 };
    for (const e of events) c[e.kind]++;
    return c;
  }, [events]);

  const shown = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return events.filter(
      (e) => (filter === "all" || e.kind === filter) && terms.every((t) => e.text.toLowerCase().includes(t))
    );
  }, [events, filter, q]);

  // Group the visible rows by month, with each month's billed hours.
  const groups = useMemo(() => {
    const out: { key: string; label: string; items: CaseEvent[]; hours: number }[] = [];
    for (const e of shown.slice(0, limit)) {
      const key = e.date.slice(0, 7);
      let g = out[out.length - 1];
      if (!g || g.key !== key) {
        const [y, m] = key.split("-").map(Number);
        g = { key, label: `${MONTHS[m - 1]} ${y}`, items: [], hours: 0 };
        out.push(g);
      }
      g.items.push(e);
      if (e.kind === "billed") g.hours += e.hours ?? 0;
    }
    return out;
  }, [shown, limit]);

  function add() {
    const t = text.trim();
    if (!t) return;
    setError(null);
    start(async () => {
      const r = await addCaseLog(matter.id, t, decision, date);
      if (!r.ok || !r.item) {
        setError(r.error ?? "Couldn't add.");
        return;
      }
      const it = r.item;
      const ev: CaseEvent = { id: `log-${it.id}`, date: it.date, kind: it.isDecision ? "decision" : "update", text: it.text, source: "case", logId: it.id };
      setEvents((prev) => [ev, ...prev].sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1)));
      setText("");
      setDecision(false);
      setDate(file.today);
    });
  }

  function toggle(e: CaseEvent) {
    const next: EventKind = e.kind === "decision" ? "update" : "decision";
    setEvents((prev) => prev.map((x) => (x.id === e.id ? { ...x, kind: next } : x)));
    start(async () => {
      const r = await setLogDecision(e.logId!, next === "decision");
      if (!r.ok) {
        setError(r.error ?? "Couldn't change it.");
        setEvents((prev) => prev.map((x) => (x.id === e.id ? e : x)));
      }
    });
  }

  function remove(e: CaseEvent) {
    setEvents((prev) => prev.filter((x) => x.id !== e.id));
    start(async () => {
      const r = await removeLogEntry(e.logId!);
      if (!r.ok) setError(r.error ?? "Couldn't remove.");
    });
  }

  const b = file.billing;
  return (
    <section className="pane cf-page">
      <div className="cf-head">
        <div>
          <div className="kicker">
            <Link href={"/work/cases"} className="cf-crumb">CASES</Link> · CASE FILE
          </div>
          <h1 className="display-h1">{matter.name}</h1>
          <div className="cf-meta">
            {[matter.client, matter.status, matter.nextDeadline ? `next deadline ${fmtDay(matter.nextDeadline).day}` : null]
              .filter(Boolean)
              .join(" · ")}
          </div>
        </div>
        {b && (
          <div className="cf-stats">
            <div><b>{formatHours(b.month)}</b><span>THIS MONTH</span></div>
            <div><b>{formatHours(b.year)}</b><span>THIS YEAR</span></div>
            <div><b>{formatHours(b.total)}</b><span>ALL TIME</span></div>
            <div><b>{b.last ? fmtDay(b.last).day : "—"}</b><span>LAST BILLED</span></div>
          </div>
        )}
      </div>

      <div className="cf-grid">
        <div className="cf-main">
          <div className="cf-add">
            <textarea
              className="drawer-select"
              rows={2}
              placeholder="Add an update, e.g. “OC will stipulate to the continuance.” Tick Decision for a call made."
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) add();
              }}
            />
            <div className="cf-add-row">
              <label className="case-log-check">
                <input type="checkbox" checked={decision} onChange={(e) => setDecision(e.target.checked)} />
                Decision
              </label>
              <input type="date" className="drawer-select cf-add-date" value={date} max={file.today} onChange={(e) => setDate(e.target.value || file.today)} />
              <span className="bl-spacer" />
              <button type="button" className="btn-add" disabled={busy || !text.trim()} onClick={add}>
                Add
              </button>
            </div>
            {error && <div className="case-log-error">{error}</div>}
          </div>

          <div className="cf-bar">
            <span className="case-log-filter">
              {FILTERS.map((f) => (
                <button key={f.key} type="button" data-on={filter === f.key} onClick={() => { setFilter(f.key); setLimit(PAGE); }}>
                  {f.label}
                  {f.key !== "all" ? ` · ${counts[f.key as EventKind]}` : ` · ${events.length}`}
                </button>
              ))}
            </span>
            <input className="drawer-select cf-search" placeholder="Search this case…" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} />
          </div>
          {!matter.billingName && (
            <div className="case-log-note">No billing name yet, so billed time isn&rsquo;t shown. Set it in Edit details.</div>
          )}
          {file.sheetError && <div className="case-log-error">Billed time unavailable: {file.sheetError}</div>}

          {shown.length === 0 && <div className="empty-note">{q ? "Nothing matches that search." : "Nothing here yet."}</div>}
          {groups.map((g) => (
            <div key={g.key} className="cf-month">
              <div className="section-label cf-month-head">
                {g.label} · {g.items.length}
                {g.hours > 0 && <span className="cf-month-hours">{formatHours(Math.round(g.hours * 100) / 100)} h billed</span>}
              </div>
              {g.items.map((e) => {
                const d = fmtDay(e.date);
                const clickable = e.noteId || e.taskId;
                return (
                  <div key={e.id} className={`cf-row is-${e.kind}`}>
                    <span className="cf-date">
                      {d.day}
                      <i>{d.dow}</i>
                    </span>
                    <div className="cf-body">
                      <div className="cf-tags">
                        <Tag e={e} />
                        {e.source === "meeting" && <span className="cf-tag">FROM MEETING</span>}
                        {e.source === "harvey" && <span className="cf-tag">HARVEY</span>}
                      </div>
                      {clickable ? (
                        <button
                          type="button"
                          className="cf-text cf-text-link"
                          onClick={() => (e.noteId ? openDrawer("note", e.noteId) : openDrawer("task", e.taskId!))}
                        >
                          {e.text}
                        </button>
                      ) : (
                        <div className="cf-text">{e.text}</div>
                      )}
                    </div>
                    {e.logId && (
                      <span className="case-log-actions">
                        <button type="button" title={e.kind === "decision" ? "Not a decision" : "Mark as a decision"} data-on={e.kind === "decision"} onClick={() => toggle(e)}>
                          ◆
                        </button>
                        <button type="button" title="Remove from the log" onClick={() => remove(e)}>
                          ✕
                        </button>
                      </span>
                    )}
                    {e.kind === "billed" && (
                      <Link className="cf-day-link" href={`/work/time?date=${e.date}`} title="Open this day on Work → Time">
                        Time →
                      </Link>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
          {shown.length > limit && (
            <button type="button" className="tc-link cf-more" onClick={() => setLimit((l) => l + PAGE)}>
              Show {Math.min(PAGE, shown.length - limit)} more ({shown.length - limit} older)
            </button>
          )}
        </div>
        <CaseFileSide file={{ ...file, matter }} />
      </div>
    </section>
  );
}
