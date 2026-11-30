"use client";

import { useState, useTransition } from "react";
import { saveBodyMetrics, type BodyPatch } from "@/app/(app)/life-actions";

export interface MorningBody {
  yesterday: string; // YYYY-MM-DD
  today: string;
  sleepHours: number | null;
  calories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  steps: number | null;
  stepsReady: boolean; // migration 0019 has run
  weightLbs: number | null; // today's
}

type Key = "sleepHours" | "calories" | "proteinG" | "carbsG" | "fatG" | "steps" | "weightLbs";
const YESTERDAY: { key: Key; label: string; unit: string; step: string }[] = [
  { key: "sleepHours", label: "Sleep", unit: "h", step: "0.25" },
  { key: "calories", label: "Calories", unit: "kcal", step: "10" },
  { key: "proteinG", label: "Protein", unit: "g", step: "1" },
  { key: "carbsG", label: "Carbs", unit: "g", step: "1" },
  { key: "fatG", label: "Fat", unit: "g", step: "1" },
  { key: "steps", label: "Steps", unit: "", step: "100" },
];

/**
 * Start of Day's body check-in: yesterday's sleep, food and steps (saved on
 * yesterday's row) and this morning's weight (today's row). Saves on blur.
 */
export default function BodyCard({ body, onError }: { body: MorningBody; onError: (m: string) => void }) {
  const [vals, setVals] = useState<Record<Key, string>>(() => ({
    sleepHours: body.sleepHours?.toString() ?? "",
    calories: body.calories?.toString() ?? "",
    proteinG: body.proteinG?.toString() ?? "",
    carbsG: body.carbsG?.toString() ?? "",
    fatG: body.fatG?.toString() ?? "",
    steps: body.steps?.toString() ?? "",
    weightLbs: body.weightLbs?.toString() ?? "",
  }));
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [, start] = useTransition();

  function save(key: Key) {
    const raw = vals[key].trim();
    const n = raw === "" ? null : Number(raw);
    if (n !== null && (!isFinite(n) || n < 0)) return;
    const date = key === "weightLbs" ? body.today : body.yesterday;
    start(async () => {
      const r = await saveBodyMetrics(date, { [key]: n } as BodyPatch);
      if (!r.ok) onError(r.error ?? "Couldn't save.");
      else setSavedAt(key);
    });
  }

  const field = (f: { key: Key; label: string; unit: string; step: string }, disabled = false) => (
    <label key={f.key} className="bc-field">
      <span className="bc-label">{f.label}</span>
      <span className="bc-input">
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step={f.step}
          className="drawer-select"
          value={vals[f.key]}
          disabled={disabled}
          placeholder={disabled ? "run 0019" : "—"}
          onChange={(e) => setVals((v) => ({ ...v, [f.key]: e.target.value }))}
          onBlur={() => save(f.key)}
        />
        {f.unit && <i>{f.unit}</i>}
      </span>
    </label>
  );

  return (
    <div className="bc-card">
      <div className="bc-row">
        <div className="bc-group">
          <div className="bc-group-label">YESTERDAY</div>
          <div className="bc-fields">{YESTERDAY.map((f) => field(f, f.key === "steps" && !body.stepsReady))}</div>
        </div>
        <div className="bc-group bc-today">
          <div className="bc-group-label">THIS MORNING</div>
          <div className="bc-fields">{field({ key: "weightLbs", label: "Weight", unit: "lb", step: "0.1" })}</div>
        </div>
      </div>
      {savedAt && <div className="bc-saved">Saved ✓</div>}
    </div>
  );
}
