-- P1-T5 live authz finding (2026-11-29 ~08:3x EET, verified twice with two
-- different throwaway non-owner users): pgos_project_health had its
-- owner-only SELECT policy (owner_read_pgos_project_health) but RLS itself
-- was DISABLED on the table, so the policy was inert and any authenticated
-- user could read all health rows (dashboard KPIs). All other 33 pgos_
-- tables had RLS enabled. This migration enables RLS; the policy already
-- exists, so owner reads are unaffected and non-owner reads return zero rows.
-- Approved by بوس via manager-self-pulse ~09:00 EET.
alter table public.pgos_project_health enable row level security;
