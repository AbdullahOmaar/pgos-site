-- اختبار مهاجرة 000018 (3A-421) على Postgres 16 محلية مؤقتة — بلا لمس لأي قاعدة حيّة.
-- الإعداد: قاعدة scratch + أدوار Supabase + دالة pgos_owner_uid + بديل auth.uid()
--          المحلي (يقرأ request.jwt.claims) — ثم مهاجرة 000018 كاملة.
-- التشغيل (بعد إقلاع الكلاستر المؤقت — المنفذ الخاص بـ421 على المنفذ 54401):
--   psql -h /home/hatch/workspace/.scratch-421-pgdata -p 54401 -U postgres -d pgos421_test -v ON_ERROR_STOP=1 -f tests/test_421_migration.sql
-- الخرج المتوقع: كل سطر check = PASS، وآخر سطر FAILS = 0.
-- ملحوظة: الكلاستر بتاع 420 (المنفذ 54399) ملك بانِي 420 — ممنوع لمسه؛ ده كلاستر
-- منفصل تمامًا (54401) عشان التحضيرين يمشوا بالتوازي بلا تداخل.

\pset pager off
\echo '== 0) أدوار Supabase =='
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $$;

\echo '== 1) جدول pgos_settings + هوية المالك + pgos_owner_uid + بديل auth.uid() المحلي =='
CREATE TABLE IF NOT EXISTS public.pgos_settings (
  key TEXT PRIMARY KEY, value JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
INSERT INTO public.pgos_settings (key, value) VALUES ('owner_auth_uid', '"13fb7434-3bcb-4be7-a106-0c4431e799e1"'::jsonb)
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
CREATE OR REPLACE FUNCTION public.pgos_owner_uid() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$ SELECT (value #>> '{}')::uuid FROM public.pgos_settings WHERE key = 'owner_auth_uid' $$;
REVOKE ALL ON FUNCTION public.pgos_owner_uid() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pgos_owner_uid() TO authenticated, anon;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE plpgsql STABLE AS $$
DECLARE j text := current_setting('request.jwt.claims', true);
BEGIN
  IF j IS NULL OR j = '' THEN RETURN NULL; END IF;
  RETURN (j::json->>'sub')::uuid;
END;
$$;

\echo '== 2) مهاجرة 000018 كاملة (مرتين — idempotency) =='
\i supabase/migrations/20261201000018_weekly_reports.sql
\i supabase/migrations/20261201000018_weekly_reports.sql

\echo '== 3) فحوص المخطط =='
SELECT 'check: weekly_reports table + week_start unique' AS check,
  CASE WHEN EXISTS (SELECT 1 FROM information_schema.tables
    WHERE table_schema='public' AND table_name='pgos_weekly_reports')
  AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname='pgos_weekly_reports_week_start_unique')
  THEN 'PASS' ELSE 'FAIL' END AS result;
SELECT 'check: payload jsonb + summary_text nullable + generated_by default' AS check,
  CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='pgos_weekly_reports'
      AND column_name='payload' AND data_type='jsonb')
  AND EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='pgos_weekly_reports'
      AND column_name='summary_text' AND is_nullable='YES')
  AND EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='pgos_weekly_reports'
      AND column_name='generated_by' AND column_default LIKE '%generate_weekly_report.py%')
  THEN 'PASS' ELSE 'FAIL' END AS result;
SELECT 'check: RLS enabled + owner_read policy' AS check,
  CASE WHEN EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname='pgos_weekly_reports' AND c.relrowsecurity)
  AND EXISTS (SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='pgos_weekly_reports'
      AND policyname='owner_read_pgos_weekly_reports')
  THEN 'PASS' ELSE 'FAIL' END AS result;

\echo '== 4) فحص upsert idempotent (نفس الأسبوع مرتين = صف واحد) =='
SET request.jwt.claims = '{"sub":"13fb7434-3bcb-4be7-a106-0c4431e799e1"}';
INSERT INTO public.pgos_weekly_reports (week_start, payload)
VALUES ('2026-11-30', '{"week_start":"2026-11-30","first_report":true,"achievements":[]}'::jsonb)
ON CONFLICT (week_start) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now();
INSERT INTO public.pgos_weekly_reports (week_start, payload)
VALUES ('2026-11-30', '{"week_start":"2026-11-30","first_report":true,"achievements":[],"n":2}'::jsonb)
ON CONFLICT (week_start) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now();
SELECT 'check: upsert same week = 1 row, latest payload wins' AS check,
  CASE WHEN (SELECT count(*) FROM public.pgos_weekly_reports WHERE week_start='2026-11-30') = 1
  AND (SELECT payload->>'n' FROM public.pgos_weekly_reports WHERE week_start='2026-11-30') = '2'
  THEN 'PASS' ELSE 'FAIL' END AS result;
\set ON_ERROR_STOP off
INSERT INTO public.pgos_weekly_reports (week_start, payload)
VALUES ('2026-12-07', '[1,2]'::jsonb);
\echo 'check: array payload -> CHECK violation (expect ERROR above) — manual PASS if error shown'
SELECT 'check: array payload row NOT inserted' AS check,
  CASE WHEN (SELECT count(*) FROM public.pgos_weekly_reports WHERE week_start='2026-12-07') = 0
  THEN 'PASS' ELSE 'FAIL' END AS result;
\set ON_ERROR_STOP on

\echo '== 5) فحص RLS — غير مالك يرى صفر صفوف؛ المالك يرى الصف =='
SET request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000000"}';
SET ROLE authenticated;
SELECT 'check: non-owner SELECT weekly_reports = 0 rows' AS check,
  CASE WHEN (SELECT count(*) FROM public.pgos_weekly_reports) = 0
  THEN 'PASS' ELSE 'FAIL' END AS result;
RESET ROLE;
SET request.jwt.claims = '{"sub":"13fb7434-3bcb-4be7-a106-0c4431e799e1"}';
SET ROLE authenticated;
SELECT 'check: owner SELECT weekly_reports = 1 row' AS check,
  CASE WHEN (SELECT count(*) FROM public.pgos_weekly_reports) = 1
  THEN 'PASS' ELSE 'FAIL' END AS result;
RESET ROLE;
SET request.jwt.claims = '';
SET ROLE authenticated;
SELECT 'check: anon SELECT weekly_reports = 0 rows' AS check,
  CASE WHEN (SELECT count(*) FROM public.pgos_weekly_reports) = 0
  THEN 'PASS' ELSE 'FAIL' END AS result;
RESET ROLE;

SELECT 'DONE — count FAIL rows above (must be 0)' AS summary;
