-- 20261201000016_devices_registry.sql
-- 3A-418 (MVP — قرار مدير #274): سجل الأجهزة — اسم + مستوى صلاحية + سجل تدقيق الفتح + RPCs.
-- الأساس: pgos_devices موجود من 000005 (صف واحد حيًا)؛ اللف المتعدد موجود في الخزنة v1.
-- لا كتابة عميل مباشرة: التسجيل/الإلغاء/التدقيق عبر RPCs ذرية SECURITY DEFINER + بوابة مالك
-- (نفس نمط 20261129183000_pgos_action_rpcs.sql). m5 (إنفاذ العرض المحدود) مؤجلة بقرار
-- مدير #274 — العمود يُخزَّن بس بلا إنفاذ في MVP (DEFAULT 'full').

-- 1) عمودا الاسم والصلاحية + فهارس
ALTER TABLE public.pgos_devices
  ADD COLUMN IF NOT EXISTS device_name TEXT,
  ADD COLUMN IF NOT EXISTS permission_level TEXT NOT NULL DEFAULT 'full'
    CHECK (permission_level IN ('full', 'limited'));
CREATE UNIQUE INDEX IF NOT EXISTS idx_pgos_devices_fingerprint_unique
  ON public.pgos_devices (fingerprint) WHERE fingerprint IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pgos_devices_revoked ON public.pgos_devices (revoked);

-- 2) سجل تدقيق فتح المقر (مين فتح إمتى ومن أي جهاز)
CREATE TABLE IF NOT EXISTS public.pgos_device_access_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_id TEXT NOT NULL REFERENCES public.pgos_devices(id) ON DELETE CASCADE,
    opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    surface TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pgos_device_access_log_device
  ON public.pgos_device_access_log (device_id, opened_at DESC);

ALTER TABLE public.pgos_device_access_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pgos_device_access_log FROM anon, public;
GRANT SELECT ON public.pgos_device_access_log TO authenticated;
GRANT ALL ON public.pgos_device_access_log TO service_role;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.pgos_device_access_log FROM authenticated;
DROP POLICY IF EXISTS owner_read_pgos_device_access_log ON public.pgos_device_access_log;
CREATE POLICY owner_read_pgos_device_access_log ON public.pgos_device_access_log
  FOR SELECT TO authenticated USING (auth.uid() = public.pgos_owner_uid());

-- 3) تسجيل جهاز جديد (المفتاح العمومي ييجي من شاشة تفعيل الجهاز الجديد — بلا أسرار أبدًا)
CREATE OR REPLACE FUNCTION public.pgos_register_device(
  p_id text, p_public_key text, p_fingerprint text, p_device_name text)
RETURNS public.pgos_devices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.pgos_devices%rowtype;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> public.pgos_owner_uid() THEN
    RAISE EXCEPTION 'not owner' USING errcode = '42501';
  END IF;
  IF p_id IS NULL OR btrim(p_id) = '' THEN
    RAISE EXCEPTION 'device id required' USING errcode = '22023';
  END IF;
  IF p_public_key IS NULL OR btrim(p_public_key) = '' THEN
    RAISE EXCEPTION 'public key required' USING errcode = '22023';
  END IF;
  IF p_fingerprint IS NULL OR btrim(p_fingerprint) = '' THEN
    RAISE EXCEPTION 'fingerprint required' USING errcode = '22023';
  END IF;
  IF p_device_name IS NULL OR btrim(p_device_name) = '' THEN
    RAISE EXCEPTION 'device name required' USING errcode = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.pgos_devices WHERE id = p_id OR fingerprint = p_fingerprint) THEN
    RAISE EXCEPTION 'device already registered' USING errcode = '23505';
  END IF;
  INSERT INTO public.pgos_devices (id, public_key, fingerprint, device_name, permission_level, registered_at)
  VALUES (p_id, p_public_key, p_fingerprint, btrim(p_device_name), 'full', now())
  RETURNING * INTO v_row;
  RETURN v_row;
END;
$$;

-- 4) إلغاء جهاز (revoked=true — اللقطة الجاية بتتبنى بلا لفّته؛ نسخ اللقطة الموزعة سابقًا
--    لا تُسترد — الحدّ ده موثق في واجهة الإلغاء نفسها)
CREATE OR REPLACE FUNCTION public.pgos_revoke_device(p_device_id text)
RETURNS public.pgos_devices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.pgos_devices%rowtype;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> public.pgos_owner_uid() THEN
    RAISE EXCEPTION 'not owner' USING errcode = '42501';
  END IF;
  UPDATE public.pgos_devices
     SET revoked = true, updated_at = now()
   WHERE id = p_device_id
  RETURNING * INTO v_row;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'device not found: %', p_device_id USING errcode = 'P0002';
  END IF;
  RETURN v_row;
END;
$$;

-- 5) تسجيل فتحة مقر (تُستدعى عند الإقلاع من الجهاز نفسه؛ تحدّث last_open_at)
CREATE OR REPLACE FUNCTION public.pgos_record_device_open(p_device_id text, p_surface text DEFAULT NULL)
RETURNS public.pgos_device_access_log
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.pgos_device_access_log%rowtype;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> public.pgos_owner_uid() THEN
    RAISE EXCEPTION 'not owner' USING errcode = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.pgos_devices WHERE id = p_device_id) THEN
    RAISE EXCEPTION 'device not found: %', p_device_id USING errcode = 'P0002';
  END IF;
  IF EXISTS (SELECT 1 FROM public.pgos_devices WHERE id = p_device_id AND revoked) THEN
    RAISE EXCEPTION 'device revoked' USING errcode = '42501';
  END IF;
  INSERT INTO public.pgos_device_access_log (device_id, surface)
  VALUES (p_device_id, p_surface)
  RETURNING * INTO v_row;
  UPDATE public.pgos_devices
     SET last_open_at = now(), updated_at = now()
   WHERE id = p_device_id;
  RETURN v_row;
END;
$$;

-- 6) التنفيذ للمالك المسجّل دخوله فقط؛ anon ممنوع تمامًا،
--    وغير-المالك يصل للبوابة داخل الدالة فيُرفَض.
REVOKE ALL ON FUNCTION public.pgos_register_device(text, text, text, text) FROM public;
REVOKE ALL ON FUNCTION public.pgos_revoke_device(text) FROM public;
REVOKE ALL ON FUNCTION public.pgos_record_device_open(text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.pgos_register_device(text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pgos_revoke_device(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pgos_record_device_open(text, text) TO authenticated;
