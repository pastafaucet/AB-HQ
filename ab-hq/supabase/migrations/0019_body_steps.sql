-- ============================================================
-- AB HQ — migration 0019 (2026-11-30)
-- Steps join the morning body check-in (yesterday's sleep, food and
-- steps; today's weight). Paste & Run (safe to re-run).
-- ============================================================
alter table public.body_metrics add column if not exists steps integer;
