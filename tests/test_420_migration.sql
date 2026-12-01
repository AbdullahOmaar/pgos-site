-- اختبار مهاجرة 000017 (3A-420 MVP) على Postgres 16 محلية مؤقتة — بلا لمس لأي قاعدة حيّة.
-- الإعداد: قاعدة scratch + أدوار Supabase + جدول pgos_settings + دالة pgos_owner_uid
--          (من 000006 §1–2) + بديل auth.uid() محلي (يقرأ request.jwt.claims) — ثم مهاجرة
--          000017 كاملة (مرتين — الثانية تثبت الـidempotency).
-- التشغيل (بعد إقلاع الكلاستر المؤقت):
--   psql -h /var/lib/postgresql -p 54399 -U postgres -d pgos420_test -v ON_ERROR_STOP=1 -f tests/test_420_migration.sql
-- الخرج المتوقع: كل سطر check = PASS، وآخر سطر FAILS = 0.

\pset pager off
\echo '== 0) أدوار Supabase =='
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $$;

\echo '== 1) هوية المالك + pgos_owner_uid (من 000006 §1–2) + بديل auth.uid() المحلي =='
CREATE TABLE IF NOT EXISTS public.pgos_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.pgos_settings (key, value) VALUES
  ('owner_auth_uid', '"13fb7434-3bcb-4be7-a106-0c4431e799e1"'::jsonb)
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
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

\echo '== 2) مهاجرة 000017 كاملة (أول مرة) =='
\i supabase/migrations/20261201000017_integrations_registry.sql

\echo '== 3) فحوص المخطط =='
SELECT 'check: integrations table + RLS' AS check,
  CASE WHEN EXISTS (SELECT 1 FROM information_schema.tables
    WHERE table_schema='public' AND table_name='pgos_integrations')
  AND EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname='pgos_integrations' AND c.relrowsecurity)
  THEN 'PASS' ELSE 'FAIL' END AS result;
SELECT 'check: checks table + RLS' AS check,
  CASE WHEN EXISTS (SELECT 1 FROM information_schema.tables
    WHERE table_schema='public' AND table_name='pgos_integration_checks')
  AND EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname='pgos_integration_checks' AND c.relrowsecurity)
  THEN 'PASS' ELSE 'FAIL' END AS result;
SELECT 'check: owner_read policy on integrations' AS check,
  CASE WHEN EXISTS (SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='pgos_integrations'
      AND policyname='owner_read_pgos_integrations')
  THEN 'PASS' ELSE 'FAIL' END AS result;
SELECT 'check: owner_read policy on checks' AS check,
  CASE WHEN EXISTS (SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='pgos_integration_checks'
      AND policyname='owner_read_pgos_integration_checks')
  THEN 'PASS' ELSE 'FAIL' END AS result;
SELECT 'check: seed = 7 rows' AS check,
  CASE WHEN (SELECT count(*) FROM public.pgos_integrations) = 7
  THEN 'PASS' ELSE 'FAIL' END AS result;
SELECT 'check: vercel seeded blocked (platform state, not a defect)' AS check,
  CASE WHEN (SELECT status FROM public.pgos_integrations WHERE id='vercel') = 'blocked'
  THEN 'PASS' ELSE 'FAIL' END AS result;
SELECT 'check: other six seeded unknown' AS check,
  CASE WHEN (SELECT count(*) FROM public.pgos_integrations WHERE id <> 'vercel' AND status = 'unknown') = 6
  THEN 'PASS' ELSE 'FAIL' END AS result;
SELECT 'check: slack channel config seeded' AS check,
  CASE WHEN (SELECT config->>'channel_id' FROM public.pgos_integrations WHERE id='slack') = 'C0CLCSDNKB4'
  THEN 'PASS' ELSE 'FAIL' END AS result;

\echo '== 4) فحص CHECK يدويًا (متوقع رفض) =='
\set ON_ERROR_STOP off
INSERT INTO public.pgos_integrations (id, platform, status)
VALUES ('bad-status', 'X', 'exploded');
\echo 'check: bad status rejected (expect ERROR above) — manual PASS if error shown'
INSERT INTO public.pgos_integration_checks (integration_id, status, detail)
VALUES ('no-such-integration', 'ok', 'x');
\echo 'check: FK to unknown integration rejected (expect ERROR above) — manual PASS if error shown'
\set ON_ERROR_STOP on

\echo '== 5) فحص RLS — غير مالك يرى صفر صفوف =='
SET request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000000"}';
SET ROLE authenticated;
SELECT 'check: non-owner SELECT integrations = 0 rows' AS check,
  CASE WHEN (SELECT count(*) FROM public.pgos_integrations) = 0
  THEN 'PASS' ELSE 'FAIL' END AS result;
SELECT 'check: non-owner SELECT checks = 0 rows' AS check,
  CASE WHEN (SELECT count(*) FROM public.pgos_integration_checks) = 0
  THEN 'PASS' ELSE 'FAIL' END AS result;
RESET ROLE;
SET request.jwt.claims = '{"sub":"13fb7434-3bcb-4be7-a106-0c4431e799e1"}';
SET ROLE authenticated;
SELECT 'check: owner SELECT integrations = 7 rows' AS check,
  CASE WHEN (SELECT count(*) FROM public.pgos_integrations) = 7
  THEN 'PASS' ELSE 'FAIL' END AS result;
RESET ROLE;

\echo '== 6) كتابة صف فحص + تحديث الحالة (نمط أداة الفحص) =='
INSERT INTO public.pgos_integration_checks (integration_id, status, detail, source)
VALUES ('slack', 'ok', 'api.test 200', 'integration_check.py');
UPDATE public.pgos_integrations
   SET status='ok', last_check_at=now(), updated_at=now() WHERE id='slack';
SELECT 'check: check row written + status updated' AS check,
  CASE WHEN (SELECT count(*) FROM public.pgos_integration_checks WHERE integration_id='slack') = 1
   AND (SELECT status FROM public.pgos_integrations WHERE id='slack') = 'ok'
   AND (SELECT last_check_at IS NOT NULL FROM public.pgos_integrations WHERE id='slack')
  THEN 'PASS' ELSE 'FAIL' END AS result;

\echo '== 7) إعادة تطبيق المهاجرة (idempotency) — البذر لا يكرر ولا يغيّر الحالة =='
\i supabase/migrations/20261201000017_integrations_registry.sql
SELECT 'check: re-apply keeps 7 rows' AS check,
  CASE WHEN (SELECT count(*) FROM public.pgos_integrations) = 7
  THEN 'PASS' ELSE 'FAIL' END AS result;
SELECT 'check: re-apply does not reset slack status to unknown' AS check,
  CASE WHEN (SELECT status FROM public.pgos_integrations WHERE id='slack') = 'ok'
  THEN 'PASS' ELSE 'FAIL' END AS result;
SELECT 'check: re-apply keeps 1 check row' AS check,
  CASE WHEN (SELECT count(*) FROM public.pgos_integration_checks) = 1
  THEN 'PASS' ELSE 'FAIL' END AS result;

SELECT 'DONE — count FAIL rows above (must be 0)' AS summary;
