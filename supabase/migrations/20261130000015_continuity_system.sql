-- 000015 — نظام الاستمرارية: سجل قرارات حي (توسيع pgos_hq_decisions) + سجل حالة حي لكل مشروع/مسار (pgos_track_status)
-- أمر مالك 2026-11-30: اوس نظام الاستمرارية — أي ايجنت يكمل من نفس النقطة. القراءة من قاعدة اوس بس.

-- ١) توسيع سجل القرارات
alter table public.pgos_hq_decisions add column if not exists status text not null default 'active';
alter table public.pgos_hq_decisions add column if not exists scope text;
alter table public.pgos_hq_decisions add column if not exists decided_by text;
alter table public.pgos_hq_decisions add column if not exists supersedes_id text;

-- أمان G1 على سجل القرارات (نمط 000011)
alter table public.pgos_hq_decisions enable row level security;
drop policy if exists owner_read_pgos_hq_decisions on public.pgos_hq_decisions;
create policy owner_read_pgos_hq_decisions on public.pgos_hq_decisions
  for select to authenticated using (auth.uid() = public.pgos_owner_uid());
revoke insert, update, delete, truncate, references, trigger on public.pgos_hq_decisions from authenticated;
grant select on public.pgos_hq_decisions to authenticated;

-- ٢) سجل الحالة الحي لكل مشروع/مسار
create table if not exists public.pgos_track_status (
  id text primary key,
  project_ref text,
  track text not null,
  last_completed text,
  in_progress text,
  blocked_on text,
  next_step text,
  updated_by text,
  updated_at timestamptz not null default now()
);

-- أمان G1 على سجل الحالة (نمط 000011)
alter table public.pgos_track_status enable row level security;
drop policy if exists owner_read_pgos_track_status on public.pgos_track_status;
create policy owner_read_pgos_track_status on public.pgos_track_status
  for select to authenticated using (auth.uid() = public.pgos_owner_uid());
revoke insert, update, delete, truncate, references, trigger on public.pgos_track_status from authenticated;
grant select on public.pgos_track_status to authenticated;
