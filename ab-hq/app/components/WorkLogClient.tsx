"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { DayLog, LogCase } from "@/lib/day-log";
import { formatHours } from "@/lib/time-entry";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function parts(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d, dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}
function shift(iso: string, n: number): string {
  const { y, m, d } = parts(iso);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
const short = (iso: string) => {
  const p = parts(iso);
  return `${MONTHS[p.m - 1]} ${p.d}`;
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

type Show = "all" | "decisions" | "updates" | "billed";
const SHOWS: { key: Show; label: string }[] = [
  { key: "all", label: "Everything" },
  { key: "decisions", label: "Decisions" },
  { key: "updates", label: "Updates & decisions" },
  { key: "billed", label: "Billed" },
];

/** Work → Log: what happened across every case, day by day. */
export default function WorkLogClient({ log }: { log: DayLog }) {
  const router = useRouter();
  const { from, to, today } = log;
  const [show, setShow] = useState<Show>("all");
  const [q, setQ] = useState("");
  const span = daysBetween(from, to) + 1;
  const go = (f: string, t: string) => router.push(`/work/log?from=${f}&to=${t}`);

  const days = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const hit = (s: string) => terms.every((t) => s.toLowerCase().includes(t));
    return log.days
      .map((d) => ({
        ...d,
        cases: d.cases
          .map((c): LogCase => ({
            ...c,
            items: show === "billed" ? [] : c.items.filter((i) => (show !== "decisions" || i.kind === "decision") && (hit(i.text) || hit(c.name))),
            billed: show === "all" || show === "billed" ? c.billed.filter((b) => hit(b.description) || hit(c.name)) : [],
          }))
          .filter((c) => c.items.length || c.billed.length),
      }))
      .filter((d) => d.cases.length);
  }, [log.days, show, q]);

  const totals = useMemo(() => {
    let decisions = 0, updates = 0;
    for (const d of log.days) for (const c of d.cases) for (const i of c.items) { if (i.kind === "decision") decisions++; else updates++; }
    return { decisions, updates, billed: Math.round(log.days.reduce((a, d) => a + d.billedHours, 0) * 100) / 100 };
  }, [log.days]);

  const label = from === to ? `${DOW[parts(from).dow]}, ${short(from)}` : `${short(from)} – ${short(to)}`;

  return (
    <section className="pane cf-page">
      <div className="cf-head">
        <div>
          <div className="kicker">WORK · LOG</div>
          <h1 className="display-h1">{label}</h1>
          <div className="cf-meta">
            {totals.updates + totals.decisions} logged · {totals.decisions} decision{totals.decisions === 1 ? "" : "s"} · {formatHours(totals.billed)} h billable
          </div>
        </div>
        <div className="wl-nav">
          <button type="button" className="tc-secondary" onClick={() => go(shift(from, -span), shift(to, -span))} title="Earlier">
            ‹
          </button>
          <button type="button" className="tc-secondary" disabled={to >= today} onClick={() => go(shift(from, span), shift(to, span) > today ? today : shift(to, span))} title="Later">
            ›
          </button>
        </div>
      </div>

      <div className="cf-bar wl-bar">
        <span className="case-log-filter">
          <button type="button" data-on={from === today && to === today} onClick={() => go(today, today)}>Today</button>
          <button type="button" data-on={from === shift(today, -1) && to === shift(today, -1)} onClick={() => go(shift(today, -1), shift(today, -1))}>Yesterday</button>
          <button type="button" data-on={to === today && span === 7} onClick={() => go(shift(today, -6), today)}>7 days</button>
          <button type="button" data-on={to === today && span === 30} onClick={() => go(shift(today, -29), today)}>30 days</button>
        </span>
        <span className="wl-range">
          <input type="date" className="drawer-select" value={from} max={to} onChange={(e) => e.target.value && go(e.target.value, to)} />
          <span>to</span>
          <input type="date" className="drawer-select" value={to} max={today} onChange={(e) => e.target.value && go(from, e.target.value)} />
        </span>
      </div>
      <div className="cf-bar">
        <span className="case-log-filter">
          {SHOWS.map((s) => (
            <button key={s.key} type="button" data-on={show === s.key} onClick={() => setShow(s.key)}>
              {s.label}
            </button>
          ))}
        </span>
        <input className="drawer-select cf-search" placeholder="Search these days…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {log.sheetError && <div className="case-log-error">Billed time unavailable: {log.sheetError}</div>}

      {days.length === 0 && (
        <div className="empty-note">
          {q ? "Nothing matches that search." : "Nothing logged or billed in these days. Log from anywhere: ⌘K, then “HOI/Hoag - OC will stipulate”."}
        </div>
      )}

      {days.map((d) => {
        const p = parts(d.date);
        return (
          <div key={d.date} className="wl-day">
            <div className="section-label wl-day-head">
              {DOW[p.dow].toUpperCase()} · {short(d.date).toUpperCase()}
              {d.date === today && <span className="wl-today">TODAY</span>}
              <span className="cf-month-hours">
                {d.cases.length} case{d.cases.length === 1 ? "" : "s"}
                {d.billedHours > 0 && ` · ${formatHours(d.billedHours)} h billable`}
              </span>
            </div>
            {d.cases.map((c) => (
              <div key={c.key} className="wl-case">
                <div className="wl-case-name">
                  {c.caseId ? <Link href={`/work/cases/${c.caseId}`}>{c.name}</Link> : <span title="Billed under this name; no case is linked to it">{c.name}</span>}
                </div>
                <div className="wl-case-body">
                  {c.items.map((i) => (
                    <div key={i.id} className={`wl-item is-${i.kind}`}>
                      <span className={`cf-tag${i.kind === "decision" ? " is-decision" : ""}`}>{i.kind === "decision" ? "◆ DECISION" : "UPDATE"}</span>
                      {i.source === "meeting" && <span className="cf-tag">FROM MEETING</span>}
                      {i.source === "harvey" && <span className="cf-tag">HARVEY</span>}
                      <div className="wl-text">{i.text}</div>
                    </div>
                  ))}
                  {c.billed.map((b, j) => (
                    <div key={j} className="wl-item is-billed">
                      <span className="cf-tag is-billed">
                        {b.billable ? "BILLED" : "NON-BILLABLE"} {formatHours(b.hours)}
                      </span>
                      <div className="wl-text wl-billed">{b.description || "(no description)"}</div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        );
      })}
    </section>
  );
}
