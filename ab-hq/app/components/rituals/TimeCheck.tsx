"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { captureEntry } from "@/app/(app)/entry-actions";
import type { TimeCaptureResult } from "@/app/(app)/hours-actions";
import TimeCaptureResults from "../TimeCaptureResults";
import { formatHours } from "@/lib/time-entry";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function label(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${m}/${d}`;
}

/**
 * The rituals' time check. With hours on the sheet for the day it's one quiet
 * line; with none, an amber prompt and a time-entry box that logs to that day
 * (same parser and write procedure as ⌘K). `hours` is null when the sheet
 * couldn't be read.
 */
export default function TimeCheck({ date, hours, title }: { date: string; hours: number | null; title: string }) {
  const [open, setOpen] = useState(hours === 0);
  const [text, setText] = useState("");
  const [results, setResults] = useState<TimeCaptureResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [m, d] = date.slice(5).split("-").map(Number);

  function log() {
    const t = text.trim();
    if (!t) return;
    setError(null);
    start(async () => {
      // A date header line puts every line under it on that day.
      const r = await captureEntry(`${m}/${d}:\n${t}`);
      if (r.time) setResults((prev) => [...prev, r.time!]);
      else setError(r.error ?? "That didn't read as time. Each line needs a time in parentheses, like (.4).");
      if (r.ok) setText("");
    });
  }

  const logged = results.reduce((a, r) => a + r.logged.length, 0);
  return (
    <div className={`tck${hours === 0 && logged === 0 ? " is-missing" : ""}`}>
      <div className="tck-line">
        <span className="tck-title">{title}</span>
        {hours === null ? (
          <span className="tck-status">Hours sheet unavailable</span>
        ) : hours > 0 || logged > 0 ? (
          <span className="tck-status is-ok">
            {hours > 0 ? `${formatHours(hours)} h entered for ${label(date)}` : `Logged for ${label(date)}`} ✓
          </span>
        ) : (
          <span className="tck-status is-warn">No time entered for {label(date)}</span>
        )}
        <span className="bl-spacer" />
        <Link href={`/work/time?date=${date}`} className="tc-link">
          Time →
        </Link>
        {!open && (
          <button type="button" className="tc-link" onClick={() => setOpen(true)}>
            + add time
          </button>
        )}
      </div>
      {open && (
        <div className="tck-entry">
          <textarea
            className="drawer-select"
            rows={3}
            placeholder={`One entry per line, for ${label(date)}. e.g. COLA/Does - call with CoCo re Group B (.3); review fact sheets (1.2)`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) log();
            }}
          />
          <div className="tck-actions">
            <span className="tck-hint">Goes to the hours sheet for {label(date)} · ⌘Enter</span>
            <button type="button" className="tc-primary" disabled={busy || !text.trim()} onClick={log}>
              {busy ? "Logging…" : "Log time"}
            </button>
          </div>
          {error && <div className="case-log-error">{error}</div>}
          {results.map((r, i) => (
            <TimeCaptureResults key={i} result={r} />
          ))}
        </div>
      )}
    </div>
  );
}
