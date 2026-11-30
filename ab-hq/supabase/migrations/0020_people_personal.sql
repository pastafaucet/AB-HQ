-- ============================================================
-- AB HQ — migration 0020 (2026-11-30)
-- People cover Andy's personal life too: each person is Work or
-- Personal, with a relationship and key dates; media entries link to
-- the people Andy watched or played with. Seeds his family and
-- friends (first names for family; edit freely).
-- Paste & Run (safe to re-run).
-- ============================================================

alter table public.people add column if not exists domain text not null default 'Work';
alter table public.people drop constraint if exists people_domain_check;
alter table public.people add constraint people_domain_check check (domain in ('Work', 'Personal'));
alter table public.people add column if not exists relationship text;
alter table public.people add column if not exists birthday date;
alter table public.people add column if not exists anniversary date;

create table if not exists public.media_log_people (
  media_id  uuid not null references public.media_log(id) on delete cascade,
  person_id uuid not null references public.people(id) on delete cascade,
  primary key (media_id, person_id)
);
create index if not exists media_log_people_person_idx on public.media_log_people (person_id);
alter table public.media_log_people enable row level security;

insert into public.people (name, domain, relationship)
select v.name, 'Personal', v.relationship
from (values
  ('Tasha', 'Wife'),
  ('Wilson', 'Child'),
  ('Rowan', 'Child'),
  ('Holden', 'Child'),
  ('Tim Hall', 'Friend'),
  ('Nick Ewbanks', 'Friend'),
  ('Bob Warner', 'Friend'),
  ('Mark Schwartz', 'Friend'),
  ('Bill Gordon', 'Friend')
) as v(name, relationship)
where not exists (select 1 from public.people p where lower(p.name) = lower(v.name));
