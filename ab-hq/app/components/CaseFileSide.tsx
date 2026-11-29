"use client";

import Link from "next/link";
import { useTransition } from "react";
import type { CaseFile } from "@/lib/case-file";
import { createNoteForTarget } from "@/app/(app)/note-actions";
import { PRIORITY_META } from "@/lib/data";
import { openDrawer } from "./drawers/bus";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmt = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${MO[m - 1]} ${d}`;
};

/** The case file's side column: open tasks, people, details. Each item opens its drawer. */
export default function CaseFileSide({ file }: { file: CaseFile }) {
  const { matter, openTasks, people, today } = file;
  const [, start] = useTransition();
  return (
    <aside className="cf-side">
      <div className="cf-box">
        <div className="section-label">
          OPEN TASKS · {openTasks.length}
          <Link className="tc-link cf-box-link" href={`/work/tasks?matter=${matter.id}`}>
            all →
          </Link>
        </div>
        {openTasks.length === 0 && <div className="empty-note">Nothing open.</div>}
        {openTasks.slice(0, 12).map((t) => {
          const pm = PRIORITY_META[t.priority as 1 | 2 | 3 | 4];
          return (
            <button key={t.id} type="button" className="cf-task" onClick={() => openDrawer("task", t.id)}>
              {pm && <span className={`pri ${pm.cls}`}>{pm.label}</span>}
              <span className="cf-task-title">{t.title}</span>
              {t.doDate && <span className={`cf-task-date${t.doDate < today ? " is-late" : ""}`}>{fmt(t.doDate)}</span>}
            </button>
          );
        })}
      </div>

      <div className="cf-box">
        <div className="section-label">PEOPLE · {people.length}</div>
        {people.length === 0 && <div className="empty-note">No one attached. Add people in Edit details.</div>}
        {people.map((p) => (
          <button key={p.personId + p.role} type="button" className="cf-person" onClick={() => openDrawer("person", p.personId)}>
            <span className="person-role">{p.role.toUpperCase()}</span>
            <span className="cf-person-name">{p.name}</span>
            {p.org && <span className="person-org">{p.org}</span>}
          </button>
        ))}
      </div>

      <div className="cf-box">
        <div className="section-label">DETAILS</div>
        <dl className="cf-details">
          <dt>Case no.</dt>
          <dd>{matter.caseNumber ?? "—"}</dd>
          <dt>Court</dt>
          <dd>{matter.court ?? "—"}</dd>
          <dt>Next deadline</dt>
          <dd>{matter.nextDeadline ? `${fmt(matter.nextDeadline)}${matter.deadlineTitle ? ` · ${matter.deadlineTitle}` : ""}` : "—"}</dd>
          <dt>Billing name</dt>
          <dd>{matter.billingName ?? "—"}</dd>
        </dl>
        <div className="cf-side-actions">
          <button type="button" className="tc-secondary" onClick={() => openDrawer("case", matter.id)}>
            Edit details
          </button>
          <button
            type="button"
            className="tc-secondary"
            onClick={() =>
              start(async () => {
                const r = await createNoteForTarget("matter", matter.id);
                if (r.ok && r.id) openDrawer("note", r.id);
              })
            }
          >
            + Note
          </button>
        </div>
      </div>
    </aside>
  );
}
