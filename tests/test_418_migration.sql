-- اختبار مهاجرة 000016 (3A-418) على Postgres 16 محلية مؤقتة — بلا لمس لأي قاعدة حيّة.
-- الإعداد: قاعدة scratch + أدوار Supabase + مهاجرة 000005 + دالة pgos_owner_uid (من 000006 §1–2)
--          + بديل auth.uid() محلي (يقرأ request.jwt.claims) — ثم مهاجرة 000016 كاملة.
-- التشغيل (بعد إقلاع الكلاستر المؤقت):
--   psql -h <sock> -p 54399 -U postgres -d pgos418_test -v ON_ERROR_STOP=1 -f tests/test_418_migration.sql
-- الخرج المتوقع: كل سطر check = PASS، وآخر سطر FAILS = 0.

\pset pager off
\echo '== 0) أدوار Supabase =='
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $$;

\echo '== 1) مهاجرة 000005 (جداول M2 — منها pgos_devices) =='
\i supabase/migrations/20261125000005_m2_rest_devices_sprints_production.sql

\echo '== 2) هوية المالك + pgos_owner_uid (من 000006 §1–2) + بديل auth.uid() المحلي =='
UPDATE public.pgos_settings
SET value = '"13fb7434-3bcb-4be7-a106-0c4431e799e1"'::jsonb, updated_at = now()
WHERE key = 'owner_auth_uid';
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
-- سياسة 000006 §3 مقيّدة بـpgos_devices (القاعدة الحية طبّقت 000006 كاملًا؛
-- باقي الجداول الـ21 مش موجودة في قاعدة الاختبار المؤقتة فلا تُستبدل هنا).
DROP POLICY IF EXISTS owner_read_pgos_devices ON public.pgos_devices;
CREATE POLICY owner_read_pgos_devices ON public.pgos_devices
  FOR SELECT TO authenticated USING (auth.uid() = public.pgos_owner_uid());

\echo '== 3) مهاجرة 000016 كاملة =='
\i supabase/migrations/20261201000016_devices_registry.sql

\echo '== 4) فحوص المخطط =='
SELECT 'check: device_name column' AS check,
  CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='pgos_devices' AND column_name='device_name')
  THEN 'PASS' ELSE 'FAIL' END AS result;
SELECT 'check: permission_level column + default full' AS check,
  CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='pgos_devices'
      AND column_name='permission_level' AND column_default = '''full''::text')
  THEN 'PASS' ELSE 'FAIL' END AS result;
SELECT 'check: access log table + RLS' AS check,
  CASE WHEN EXISTS (SELECT 1 FROM information_schema.tables
    WHERE table_schema='public' AND table_name='pgos_device_access_log')
  AND EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname='pgos_device_access_log' AND c.relrowsecurity)
  THEN 'PASS' ELSE 'FAIL' END AS result;
SELECT 'check: owner_read policy on access log' AS check,
  CASE WHEN EXISTS (SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='pgos_device_access_log'
      AND policyname='owner_read_pgos_device_access_log')
  THEN 'PASS' ELSE 'FAIL' END AS result;
-- فحص CHECK يدويًا (متوقع رفض):
\set ON_ERROR_STOP off
INSERT INTO public.pgos_devices (id, public_key, fingerprint, permission_level)
VALUES ('bad-level', 'pub', 'fp-bad', 'admin');
\echo 'check: bad permission_level rejected (expect ERROR above) — manual PASS if error shown'
\set ON_ERROR_STOP on

\echo '== 5) فحوص RPCs — كمالك =='
SET request.jwt.claims = '{"sub":"13fb7434-3bcb-4be7-a106-0c4431e799e1"}';
SELECT 'check: register device (owner)' AS check,
  CASE WHEN (SELECT device_name FROM public.pgos_register_device(
    'dev-a', 'B64PUB_A', 'aaaa-1111', 'لابتوب المالك')) = 'لابتوب المالك'
  THEN 'PASS' ELSE 'FAIL' END AS result;
SELECT 'check: register defaults permission_level=full' AS check,
  CASE WHEN (SELECT permission_level FROM public.pgos_devices WHERE id='dev-a') = 'full'
  THEN 'PASS' ELSE 'FAIL' END AS result;
SELECT public.pgos_record_device_open('dev-a', 'app');
SELECT 'check: record open (owner) + last_open_at set' AS check,
  CASE WHEN (SELECT count(*) FROM public.pgos_device_access_log WHERE device_id='dev-a') = 1
   AND (SELECT last_open_at IS NOT NULL FROM public.pgos_devices WHERE id='dev-a')
  THEN 'PASS' ELSE 'FAIL' END AS result;
SELECT 'check: revoke device (owner)' AS check,
  CASE WHEN (SELECT revoked FROM public.pgos_revoke_device('dev-a')) IS TRUE
  THEN 'PASS' ELSE 'FAIL' END AS result;

\echo '== 6) فحوص RPCs — غير مالك و anon (متوقع 42501) =='
-- غير مالك:
SET request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000000"}';
\set ON_ERROR_STOP off
SELECT public.pgos_register_device('dev-b', 'B64PUB_B', 'bbbb-2222', 'جهاز غريب');
\echo 'check: non-owner register -> 42501 (expect ERROR above)'
SELECT public.pgos_revoke_device('dev-a');
\echo 'check: non-owner revoke -> 42501 (expect ERROR above)'
-- anon (بلا claims):
SET request.jwt.claims = '';
SELECT public.pgos_register_device('dev-c', 'B64PUB_C', 'cccc-3333', 'جهاز anon');
\echo 'check: anon register -> 42501 (expect ERROR above)'
\set ON_ERROR_STOP on

\echo '== 7) فحص RLS — غير مالك يرى صفر صفوف =='
SET request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000000"}';
SET ROLE authenticated;
SELECT 'check: non-owner SELECT access log = 0 rows' AS check,
  CASE WHEN (SELECT count(*) FROM public.pgos_device_access_log) = 0
  THEN 'PASS' ELSE 'FAIL' END AS result;
SELECT 'check: non-owner SELECT devices = 0 rows' AS check,
  CASE WHEN (SELECT count(*) FROM public.pgos_devices) = 0
  THEN 'PASS' ELSE 'FAIL' END AS result;
RESET ROLE;
SET request.jwt.claims = '{"sub":"13fb7434-3bcb-4be7-a106-0c4431e799e1"}';
SET ROLE authenticated;
SELECT 'check: owner SELECT access log = 1 row' AS check,
  CASE WHEN (SELECT count(*) FROM public.pgos_device_access_log) = 1
  THEN 'PASS' ELSE 'FAIL' END AS result;
RESET ROLE;

\echo '== 8) فحص duplicate (متوقع 23505) =='
\set ON_ERROR_STOP off
SELECT public.pgos_register_device('dev-a', 'B64PUB_A2', 'aaaa-1111', 'تكرار');
\echo 'check: duplicate fingerprint -> 23505 (expect ERROR above)'
SELECT public.pgos_revoke_device('dev-nope');
\echo 'check: revoke unknown device -> P0002 (expect ERROR above)'
SELECT public.pgos_record_device_open('dev-a', 'app');
\echo 'check: record open on revoked device -> 42501 (expect ERROR above)'
\set ON_ERROR_STOP on

SELECT 'DONE — count FAIL rows above (must be 0)' AS summary;
