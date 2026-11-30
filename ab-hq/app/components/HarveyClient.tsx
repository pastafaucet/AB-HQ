"use client";

import { useState, useTransition } from "react";
import { readHarvey, saveHarvey } from "@/app/(app)/harvey-actions";
import type { HarveyItem } from "@/lib/harvey";

interface Draft extends HarveyItem {
  keep: boolean;
  keepTask: boolean;
}

/**
 * Work → Updates: paste the Harvey daily summary, review what it found on each
 * case, keep or fix each item, then save them to the case logs (and tasks).
 */
export default function HarveyClient({ today, compact = false, defaultDate }: { today: string; compact?: boolean; defaultDate?: string }) {
  const [date, setDate] = useState(defaultDate ?? today);
  const [text, setText] = useState("");
  const [items, setItems] = useState<Draft[] | null>(null);
  const [cases, setCases] = useState<{ id: string; name: string }[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [reading, startRead] = useTransition();
  const [saving, startSave] = useTransition();

  function read() {
    setMsg(null);
    startRead(async () => {
      const r = await readHarvey(text, date);
      setCases(r.cases);
      if (!r.ok) {
        setMsg({ ok: false, text: r.error ?? "Couldn't read it." });
        return;
      }
      setItems(r.items.map((i) => ({ ...i, keep: !!i.matterId, keepTask: !!i.task })));
      if (!r.items.length) setMsg({ ok: false, text: "Nothing in it read as a case update." });
    });
  }

  function patch(i: number, p: Partial<Draft>) {
    setItems((prev) => prev?.map((x, j) => (j === i ? { ...x, ...p } : x)) ?? prev);
  }

  const toSave = (items ?? []).filter((i) => i.keep && i.matterId && i.update.trim());
  function save() {
    setMsg(null);
    startSave(async () => {
      const r = await saveHarvey(
        date,
        text,
        toSave.map((i) => ({
          matterId: i.matterId!,
          update: i.update,
          isDecision: i.isDecision,
          task: i.keepTask && i.task?.title.trim() ? i.task : null,
        }))
      );
      if (!r.ok) {
        setMsg({ ok: false, text: r.error ?? "Couldn't save." });
        return;
      }
      const bits = [`${r.logged} update${r.logged === 1 ? "" : "s"} added to case logs`];
      if (r.tasks) bits.push(`${r.tasks} task${r.tasks === 1 ? "" : "s"} made`);
      if (r.skipped) bits.push(`${r.skipped} already there, skipped`);
      setMsg({ ok: true, text: bits.join(" · ") });
      setItems(null);
      setText("");
    });
  }

  const unmatched = (items ?? []).filter((i) => !i.matterId).length;

  const Wrap = compact ? "div" : "section";
  return (
    <Wrap className={compact ? "hv-compact" : "pane"}>
      {!compact && (
      <div className="day-head">
        <div>
          <div className="kicker">WORK</div>
          <h1 className="display-h1">Updates</h1>
        </div>
        <div className="day-head-summary">
          PASTE HARVEY&rsquo;S DAILY SUMMARY
          <br />
          REVIEW · SAVE TO CASE LOGS
        </div>
      </div>
      )}

      {!items && (
        <div className="hv-paste">
          <div className="hv-row">
            <label className="hv-date">
              <span>Summary date</span>
              <input type="date" className="drawer-select" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
          </div>
          <textarea
            className="drawer-select hv-text"
            rows={compact ? 6 : 14}
            placeholder="Paste the Harvey summary here…"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="hv-row">
            <span className="hv-hint">
              Nothing is saved until you review it. Each update lands on its case&rsquo;s log, dated the summary date.
            </span>
            <button type="button" className="tc-primary" disabled={reading || !text.trim()} onClick={read}>
              {reading ? "Reading… (can take a minute)" : "Read summary"}
            </button>
          </div>
        </div>
      )}

      {msg && <div className={msg.ok ? "hv-ok" : "case-log-error"}>{msg.text}</div>}

      {items && items.length > 0 && (
        <>
          <div className="hv-review-note">
            Nothing is logged yet. Check the updates you want, fix any text or case, then click Log. Unchecked ones are
            thrown away.
          </div>
          <div className="hv-bar">
            <span>
              <b>{toSave.length}</b> of {items.length} selected
              {unmatched ? ` · ${unmatched} with no case (pick one to include it)` : ""}
            </span>
            <button
              type="button"
              className="tc-link"
              onClick={() => setItems((prev) => prev?.map((x) => ({ ...x, keep: !!x.matterId })) ?? prev)}
            >
              Select all
            </button>
            <button type="button" className="tc-link" onClick={() => setItems((prev) => prev?.map((x) => ({ ...x, keep: false })) ?? prev)}>
              Select none
            </button>
            <span className="bl-spacer" />
            <button type="button" className="tc-secondary" onClick={() => setItems(null)} disabled={saving}>
              Back to the paste
            </button>
            <button type="button" className="tc-primary" disabled={saving || !toSave.length} onClick={save}>
              {saving
                ? "Logging…"
                : toSave.length
                  ? `Log ${toSave.length} selected${toSave.some((i) => i.keepTask && i.task?.title.trim()) ? ` + ${toSave.filter((i) => i.keepTask && i.task?.title.trim()).length} task${toSave.filter((i) => i.keepTask && i.task?.title.trim()).length === 1 ? "" : "s"}` : ""}`
                  : "Nothing selected"}
            </button>
          </div>
          {items.map((it, i) => (
            <div key={i} className={`hv-item${it.keep ? "" : " is-off"}`}>
              <div className="hv-item-head">
                <label className="hv-keep" title={it.matterId ? "Log this update" : "Pick a case first"}>
                  <input
                    type="checkbox"
                    checked={it.keep}
                    disabled={!it.matterId}
                    onChange={(e) => patch(i, { keep: e.target.checked })}
                  />
                  <span>{it.keep ? "Log" : "Skip"}</span>
                </label>
                <select
                  className="drawer-select hv-case"
                  value={it.matterId ?? ""}
                  onChange={(e) => patch(i, { matterId: e.target.value || null, keep: !!e.target.value })}
                >
                  <option value="">— no case —</option>
                  {cases.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <label className="case-log-check">
                  <input type="checkbox" checked={it.isDecision} onChange={(e) => patch(i, { isDecision: e.target.checked })} />
                  Decision
                </label>
              </div>
              {!it.matterId && (
                <div className="case-log-note">No case matches &ldquo;{it.matterMentioned}&rdquo;.</div>
              )}
              <textarea
                className="drawer-select hv-update"
                rows={2}
                value={it.update}
                onChange={(e) => patch(i, { update: e.target.value })}
              />
              <div className="hv-task">
                <label className="case-log-check">
                  <input
                    type="checkbox"
                    checked={it.keepTask}
                    onChange={(e) =>
                      patch(i, { keepTask: e.target.checked, task: it.task ?? { title: "", dueDate: null } })
                    }
                  />
                  Task
                </label>
                {it.keepTask && (
                  <>
                    <input
                      className="drawer-select hv-task-title"
                      placeholder="What to do"
                      value={it.task?.title ?? ""}
                      onChange={(e) => patch(i, { task: { title: e.target.value, dueDate: it.task?.dueDate ?? null } })}
                    />
                    <input
                      type="date"
                      className="drawer-select hv-task-date"
                      value={it.task?.dueDate ?? ""}
                      onChange={(e) => patch(i, { task: { title: it.task?.title ?? "", dueDate: e.target.value || null } })}
                    />
                  </>
                )}
              </div>
            </div>
          ))}
        </>
      )}
    </Wrap>
  );
}
