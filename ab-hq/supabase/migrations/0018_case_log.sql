-- ============================================================
-- AB HQ — migration 0018 (2026-11-28)
-- The case file: a running log of updates and decisions on each
-- case, its billing name on the hours sheet, and the Harvey
-- daily-summary import.
--   * entries.is_decision: a log entry that records a decision
--   * entries.occurred_on: the day it happened, when that isn't the
--     day it was entered (a Harvey summary covers yesterday's email)
--   * entries.routed_by may be 'meeting' (from a meeting note) or
--     'harvey' (from a Harvey daily summary)
--   * matters.billing_name: the case's row on the hours sheet's
--     Clients tab ("COLA/Does"), so a case can show its billed time
-- Paste & Run (safe to re-run).
-- ============================================================

alter table public.entries add column if not exists is_decision boolean not null default false;
alter table public.entries add column if not exists occurred_on date;

alter table public.entries drop constraint if exists entries_routed_by_check;
alter table public.entries add constraint entries_routed_by_check
  check (routed_by is null or routed_by in ('ai', 'manual', 'hours', 'meeting', 'harvey'));

create index if not exists entries_matter_created_idx on public.entries (matter_id, created_at desc);

alter table public.matters add column if not exists billing_name text;
