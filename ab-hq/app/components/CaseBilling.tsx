"use client";

import { useEffect, useState } from "react";
import { getCaseBilling, listBillingNames } from "@/app/(app)/matter-actions";
import { formatHours } from "@/lib/time-entry";

type Billing = { month: number; year: number; total: number; last: string | null; recent: { date: string; hours: number }[] };

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmt = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${MO[m - 1]} ${d}`;
};

/** The case's billing name on the hours sheet and its billed time. */
export default function CaseBilling({
  billingName,
  onChange,
}: {
  billingName: string | null | undefined; // undefined: migration 0018 not run
  onChange: (name: string | null) => void;
}) {
  const [names, setNames] = useState<string[] | null>(null);
  const [draft, setDraft] = useState(billingName ?? "");
  // Keyed by name, so a changed name never shows the old name's numbers.
  const [loaded, setLoaded] = useState<{ name: string; billing: Billing } | null>(null);
  const billing = loaded && loaded.name === billingName ? loaded.billing : null;
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listBillingNames().then((r) => setNames(r.names));
  }, []);
  useEffect(() => {
    let live = true;
    if (!billingName) return;
    getCaseBilling(billingName).then((r) => {
      if (!live) return;
      if (r.ok) {
        setLoaded({ name: billingName, billing: r.billing });
        setError(null);
      } else setError(r.error);
    });
    return () => {
      live = false;
    };
  }, [billingName]);

  if (billingName === undefined)
    return (
      <div className="drawer-field">
        <div className="drawer-label">BILLED</div>
        <div className="empty-note">Linking a case to its billing name needs migration 0018 in Supabase.</div>
      </div>
    );

  const known = !draft.trim() || !names || names.includes(draft.trim());
  function commit() {
    const v = draft.trim() || null;
    if (v === (billingName ?? null)) return;
    onChange(v);
  }

  return (
    <div className="drawer-field case-billing">
      <div className="drawer-label">BILLED</div>
      <div className="case-billing-row">
        <input
          className="drawer-select"
          list="billing-names"
          placeholder="Billing name on the hours sheet (e.g. COLA/Does)"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
          }}
        />
        <datalist id="billing-names">
          {(names ?? []).map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      </div>
      {!known && <div className="case-log-note">“{draft.trim()}” isn’t on the Clients tab yet; it will be added when you save.</div>}
      {error && <div className="case-log-error">{error}</div>}
      {billingName && billing && (
        <div className="case-billing-stats">
          <span>
            <b>{formatHours(billing.month)}</b> this month
          </span>
          <span>
            <b>{formatHours(billing.year)}</b> this year
          </span>
          <span>{billing.last ? `last billed ${fmt(billing.last)}` : "never billed"}</span>
        </div>
      )}
      {billingName && billing && billing.recent.length > 0 && (
        <div className="case-billing-recent">
          {billing.recent.map((r) => (
            <a key={r.date} href={`/work/time?date=${r.date}`}>
              {fmt(r.date)} · {formatHours(r.hours)}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
