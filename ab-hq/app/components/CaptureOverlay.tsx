"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { captureEntry, listCaptureMatters, type CaptureItem, type CaptureResult } from "@/app/(app)/entry-actions";
import { openDrawer } from "./drawers/bus";
import { parseQuickAdd } from "@/lib/quick-parse";
import { hasTimeEntry } from "@/lib/time-entry";
import { parseNewCase, splitCaptureLines, billingNameFor, leadingSlashMatter, matchMatter, type CaptureMatter } from "@/lib/capture-lines";
import NewCaseCard from "./NewCaseCard";
import type { NewCaseResult } from "@/app/(app)/case-capture-actions";
import { isDecisionText } from "@/lib/case-log";

function fmt12(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h >= 12 ? "p" : "a"}`;
}
import TimeCaptureResults from "./TimeCaptureResults";
import type { TimeCaptureResult } from "@/app/(app)/hours-actions";
import { currentScope, hiddenByScope } from "@/lib/scope";

function localTodayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

// The one box: opened with ⌘K, the sidebar Capture button, or the header
// search bar, from any page. Type, Enter, done — the entry lands in the
// ledger and AI files it. Other components open it by dispatching the
// "abhq:capture" window event (see openCapture below).

export function openCapture(prefill?: string) {
  window.dispatchEvent(new CustomEvent("abhq:capture", { detail: prefill ?? "" }));
}

interface Sent {
  id: number;
  raw: string;
  state: "pending" | "done" | "error";
  label: string; // routing outcome line
  time?: TimeCaptureResult; // a time entry for the hours sheet
  items?: CaptureItem[]; // one per line of a multi-line capture
  newCase?: NewCaseResult; // "new case: …"
}

export default function CaptureOverlay() {
  const pathname = usePathname() ?? "";
  const onToday = pathname.startsWith("/plan/today");
  const [isOpen, setIsOpen] = useState(false);
  const [text, setText] = useState("");
  const [sent, setSent] = useState<Sent[]>([]);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const nextId = useRef(1);
  // Open cases, loaded once, so the preview can show which case a line files to.
  const [matters, setMatters] = useState<CaptureMatter[]>([]);
  useEffect(() => {
    if (!isOpen || matters.length) return;
    let live = true;
    listCaptureMatters().then((m) => live && setMatters(m)).catch(() => {});
    return () => {
      live = false;
    };
  }, [isOpen, matters.length]);

  const open = useCallback(() => {
    setIsOpen(true);
    setTimeout(() => inputRef.current?.focus(), 30);
  }, []);
  const sentRef = useRef<Sent[]>([]);
  useEffect(() => {
    sentRef.current = sent;
  });
  const close = useCallback(() => {
    // Unconfirmed time cards would vanish with the box; check first.
    const waiting = sentRef.current.some((s) => s.time && s.time.pending.length > 0);
    if (waiting && !window.confirm("A time entry still needs your confirmation. Close anyway? It will wait for you on Work → Time.")) return;
    setIsOpen(false);
    setSent([]);
    setText("");
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        open();
      }
      if (e.key === "Escape" && isOpen) close();
    };
    const onOpenEvent = (e: Event) => {
      const prefill = (e as CustomEvent<string>).detail;
      if (prefill) setText(prefill);
      open();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("abhq:capture", onOpenEvent);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("abhq:capture", onOpenEvent);
    };
  }, [open, close, isOpen]);

  function describe(r: CaptureResult): string {
    if (r.newCase) {
      if (r.newCase.status === "created") return `new case: ${r.newCase.name}`;
      if (r.newCase.status === "needs") return "new case: two questions";
      return "new case not created";
    }
    if (r.time) {
      const bits: string[] = [];
      if (r.time.logged.length) bits.push(`${r.time.logged.length} logged to the hours sheet`);
      if (r.time.pending.length) bits.push(`${r.time.pending.length} need${r.time.pending.length === 1 ? "s" : ""} you`);
      if (!bits.length) bits.push(r.time.errors[0] ?? "nothing logged");
      return bits.join(" · ");
    }
    if (!r.ok) return r.error ?? "Couldn't save.";
    if (r.label) return r.label;
    const bits: string[] = [];
    if (r.routedTo) bits.push(`filed to ${r.routedTo}`);
    if (r.madeTask) bits.push(`task: “${r.madeTask}”`);
    if (bits.length === 0) bits.push(r.error ?? "saved to Inbox — unfiled");
    if (r.matterProblem) bits.push(r.matterProblem);
    const hidden = hiddenByScope(r.madeDomain, currentScope());
    if (hidden) bits.push(hidden);
    return bits.join(" · ");
  }

  function submit() {
    const raw = text.trim();
    if (!raw) return;
    const id = nextId.current++;
    const pending: Sent = { id, raw, state: "pending", label: "routing…" };
    setSent((prev) => [pending, ...prev].slice(0, 5));
    setText("");
    inputRef.current?.focus();
    (async () => {
      // Opened from the Today page: a task with no date lands on today.
      const r = await captureEntry(raw, { onToday: onToday });
      setSent((prev) =>
        prev.map((s) =>
          s.id === id
            ? { ...s, state: (r.ok ? "done" : "error") as Sent["state"], label: describe(r), time: r.time, items: r.items, newCase: r.newCase }
            : s
        )
      );
    })();
  }

  if (!isOpen) return null;
  return (
    <>
      {isOpen && (
        <div className="capture-scrim" onClick={close}>
          <div className="capture-modal" onClick={(e) => e.stopPropagation()}>
            <div className="capture-modal-head">
              <span className="capture-modal-label">CAPTURE</span>
              <span className="capture-modal-hint">
                end with (.2) to log time · paste a whole billing line and it splits · Enter to
                file
              </span>
            </div>
            <textarea
              ref={inputRef}
              className="capture-input"
              placeholder="Depo of Dr. Mehta Sept 15 10a-4p Theberge…"
              rows={2}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
            />
            {!text.trim() && (
              <div className="qp-cheat">
                hearing Theberge 10/30 at 9:30 &nbsp;·&nbsp; oppo due friday p1 &nbsp;·&nbsp;
                every tuesday &nbsp;·&nbsp; AB 218 - review memo (.4) = hours sheet
                &nbsp;·&nbsp; 2-3:30pm &nbsp;·&nbsp; case names auto-file
                <br />
                HOI/Hoag - OC will stipulate = case log &nbsp;·&nbsp; HOI/Hoag decided: no opposition = ◆ decision &nbsp;·&nbsp; new case: COLA - Espino, billable, tenths
              </div>
            )}
            {(() => {
              if (!text.trim()) return null;
              if (hasTimeEntry(text))
                return (
                  <div className="quick-parse-hint">
                    ↳ time entry → hours sheet
                    <span className="capture-modal-hint">
                      {" "}
                      — matter - task (.4); task (.2) · one entry per line (Shift+Enter) · a date at the start of a line sets that line; a date line above (&ldquo;For 11/6:&rdquo;) sets every line under it
                    </span>
                  </div>
                );
              const nc = !text.includes("\n") ? parseNewCase(text.trim()) : null;
              if (nc)
                return (
                  <div className="quick-parse-hint">
                    ↳ new case → Cases, billing name {billingNameFor(nc.name)}
                    <span className="capture-modal-hint">
                      {" "}
                      — {[nc.billable === null ? null : nc.billable ? "billable" : "non-billable", nc.increment === 0.1 ? "tenths" : nc.increment === 0.25 ? "quarters" : null]
                        .filter(Boolean)
                        .join(", ") || "add “, billable, tenths” or it asks if the Clients tab needs a new row"}
                    </span>
                  </div>
                );
              if (isDecisionText(text))
                return (
                  <div className="quick-parse-hint">
                    ↳ ◆ decision → the case&rsquo;s log
                    <span className="capture-modal-hint"> — start with the case (HOI/Hoag decided: …); it won&rsquo;t become a task</span>
                  </div>
                );
              const split = splitCaptureLines(text.trim(), localTodayISO(), matters);
              if (split)
                return (
                  <div className="quick-parse-hint">
                    ↳ {split.length} separate items
                    <span className="capture-modal-hint">
                      {" "}
                      — one per line
                      {split[0].header ? ` · "${split[0].header}" sets the date and isn't an item` : ""}
                      {split.map((l, i) => (
                        <span key={i} className="qp-chip">
                          {" "}
                          · {l.time ? `${fmt12(l.time)} ` : ""}
                          {l.title.length > 28 ? `${l.title.slice(0, 28)}…` : l.title}
                          {l.matterName && <span className="qp-case"> {l.matterName}</span>}
                          {l.typedMatter && !l.matterName && <span className="qp-case is-miss"> no case: {l.typedMatter}</span>}
                        </span>
                      ))}
                    </span>
                  </div>
                );
              const p = parseQuickAdd(
                text.trim(),
                localTodayISO(),
                matters.map((m) => ({ id: m.id, name: m.name, client: m.client ?? undefined }))
              );
              // The case: a typed "COLA/Espino" by the same exact rules Capture uses,
              // else a case name found in the text. Green = matched; amber = typed but no match.
              const typed = leadingSlashMatter(text);
              const hit = typed && matters.length ? matchMatter(typed, matters) : null;
              const caseName = hit && "id" in hit ? hit.name : !typed ? p.matterLabel ?? null : null;
              let title = p.title;
              if (typed && title.toLowerCase().startsWith(typed.toLowerCase()))
                title = title.slice(typed.length).replace(/^\s*[-–—:]\s*/, "");
              return (
                <div className="quick-parse-hint">
                  ↳{" "}
                  {caseName ? (
                    <span className="qp-case" title="Files to this case">{caseName}</span>
                  ) : typed && matters.length ? (
                    <span className="qp-case is-miss" title={hit && "problem" in hit ? hit.problem : ""}>no case matches {typed}</span>
                  ) : null}
                  {title || "…"}
                  {p.type && (
                    <span
                      className="qp-chip"
                      style={{ color: p.type === "Deadline" ? "var(--orange)" : "var(--cyan)" }}
                    >
                      {" "}
                      · {p.type.toUpperCase()}
                    </span>
                  )}
                  {p.dateLabel ? (
                    <span className="qp-chip"> · {p.dateLabel}</span>
                  ) : (
                    onToday && p.type !== "Event" && <span className="qp-chip"> · TODAY</span>
                  )}
                  {p.timeLabel && <span className="qp-chip"> · {p.timeLabel}</span>}
                  {p.durationLabel && (
                    <span className="qp-chip"> · {p.durationLabel}</span>
                  )}
                  {p.priority && (
                    <span className="qp-chip" style={{ color: "var(--p" + p.priority + ")" }}>
                      {" "}
                      · P{p.priority}
                    </span>
                  )}
                  {p.recurLabel && (
                    <span className="qp-chip" style={{ color: "var(--teal)" }}>
                      {" "}
                      · ↻ {p.recurLabel}
                    </span>
                  )}
                  {p.domain === "Personal" && (
                    <span className="qp-chip" style={{ color: "var(--violet)" }}>
                      {" "}
                      · PERSONAL
                    </span>
                  )}{" "}
                  <span className="capture-modal-hint">— AI files the case on Enter</span>
                </div>
              );
            })()}
            {sent.length > 0 && (
              <div className="capture-log">
                {sent.map((s) => (
                  <div key={s.id} className={`capture-log-row is-${s.state}`}>
                    <span className="capture-log-raw">{s.raw}</span>
                    <span className="capture-log-result">
                      {s.state === "pending" ? "⋯ routing" : s.label}
                    </span>
                    {s.time && <TimeCaptureResults result={s.time} />}
                    {s.newCase && <NewCaseCard result={s.newCase} raw={s.raw} />}
                    {s.items && (
                      <div className="capture-items">
                        {s.items.map((it, i) => (
                          <div key={i} className={`capture-item${it.ok ? "" : " is-error"}`}>
                            {it.taskId ? (
                              <button type="button" className="capture-item-label" onClick={() => openDrawer("task", it.taskId!)}>
                                {it.label}
                              </button>
                            ) : (
                              <span className="capture-item-label">{it.label}</span>
                            )}
                            {it.problem && <div className="capture-item-problem">{it.problem}</div>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
