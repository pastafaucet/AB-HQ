"use client";

import type { TaskPatch } from "@/app/(app)/task-actions";

/**
 * The four honest choices for an unfinished Top 3 item (Andy, 2026-11-30:
 * nothing drops off silently). Keep holds its Top 3 slot on `keepDate`.
 */
export default function CarryChoices({
  keepDate,
  keepLabel,
  onPatch,
}: {
  keepDate: string;
  keepLabel: string;
  onPatch: (p: TaskPatch) => void;
}) {
  return (
    <div className="ov-chips cc-chips">
      <button type="button" className="ov-chip cc-keep" title="Stays in the Top 3" onClick={() => onPatch({ doDate: keepDate })}>
        {keepLabel}
      </button>
      <label className="ov-chip cc-date" title="Leaves the Top 3, lands on the date you pick">
        NEW DATE
        <input
          type="date"
          className="ov-date"
          value=""
          onChange={(e) => {
            if (e.target.value) onPatch({ doDate: e.target.value, mit: false });
          }}
        />
      </label>
      <button type="button" className="ov-chip" title="Off the calendar, parked in Someday" onClick={() => onPatch({ status: "Someday", doDate: null, mit: false })}>
        SOMEDAY
      </button>
      <button type="button" className="ov-chip" title="Cancelled: kept in history, off every list" onClick={() => onPatch({ status: "Cancelled", mit: false })}>
        DROP
      </button>
    </div>
  );
}
