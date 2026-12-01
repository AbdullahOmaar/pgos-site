-- 20261201000017_integrations_registry.sql
-- 3A-420 (MVP — قرار مدير #301): سجل التكاملات الخارجية + سجل فحوص الصحة + بذر أولي.
-- البذر من خطة 3A-420 §1: الوصلات المتفرقة النهاردة (Slack / واتساب / Linear / GitHub /
-- Supabase / Vercel / Cloudflare). ك4 (خط أنابيب التنبيهات) + ك5 (خطة البدائل) مؤجلان
-- بقرار مدير #301 — السجل والفحص بس في MVP. الواجهة قراءة فقط (ك2)؛ الكتابة في
-- سجل الفحوص من أداة الفحص المجدولة (tools/integration_check.py) عبر Management API
-- SQL — نفس قناة المزامنة/فحص البيئات — بلا كتابة جدول مباشرة من المتصفح.
-- قاعدة ملزمة (الخطة §2/§6): حالة المنصة المحظورة تُسجَّل كحالة ('blocked') مش كعطل.

-- 1) سجل التكاملات
CREATE TABLE IF NOT EXISTS public.pgos_integrations (
    id TEXT PRIMARY KEY,
    platform TEXT NOT NULL,
    purpose TEXT,
    status TEXT NOT NULL DEFAULT 'unknown'
      CHECK (status IN ('ok', 'degraded', 'blocked', 'down', 'unknown')),
    owner TEXT,
    last_check_at TIMESTAMPTZ,
    note TEXT,
    config JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pgos_integrations_status
  ON public.pgos_integrations (status);

ALTER TABLE public.pgos_integrations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pgos_integrations FROM anon, public;
GRANT SELECT ON public.pgos_integrations TO authenticated;
GRANT ALL ON public.pgos_integrations TO service_role;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.pgos_integrations FROM authenticated;
DROP POLICY IF EXISTS owner_read_pgos_integrations ON public.pgos_integrations;
CREATE POLICY owner_read_pgos_integrations ON public.pgos_integrations
  FOR SELECT TO authenticated USING (auth.uid() = public.pgos_owner_uid());

-- 2) سجل فحوص الصحة (صف لكل فحص — آخر فحص لكل وصلة هو الحالي)
CREATE TABLE IF NOT EXISTS public.pgos_integration_checks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    integration_id TEXT NOT NULL REFERENCES public.pgos_integrations(id) ON DELETE CASCADE,
    checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    status TEXT NOT NULL
      CHECK (status IN ('ok', 'degraded', 'blocked', 'down', 'unknown')),
    detail TEXT,
    source TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pgos_integration_checks_integration
  ON public.pgos_integration_checks (integration_id, checked_at DESC);

ALTER TABLE public.pgos_integration_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pgos_integration_checks FROM anon, public;
GRANT SELECT ON public.pgos_integration_checks TO authenticated;
GRANT ALL ON public.pgos_integration_checks TO service_role;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.pgos_integration_checks FROM authenticated;
DROP POLICY IF EXISTS owner_read_pgos_integration_checks ON public.pgos_integration_checks;
CREATE POLICY owner_read_pgos_integration_checks ON public.pgos_integration_checks
  FOR SELECT TO authenticated USING (auth.uid() = public.pgos_owner_uid());

-- 3) بذر أولي (idempotent — إعادة التطبيق لا تكرر الصفوف ولا تغيّر حالات مُحدَّثة)
INSERT INTO public.pgos_integrations (id, platform, purpose, status, owner, note, config) VALUES
  ('slack', 'Slack', 'غرفة #ops-room — أرضية الشغل الرئيسية للشركة',
   'unknown', 'المدير', 'بوت Instinct — الإرسال عبر slack_send_message (الـ429 تستنى ~80ث وتعيد)',
   '{"channel_id": "C0CLCSDNKB4"}'::jsonb),
  ('whatsapp', 'واتساب', 'شاتات جانبية — قناة المالك والمدير',
   'unknown', 'المدير', 'لا نقطة فحص عامة — القناة يدوية؛ التسليم الاستباقي من الشات الرئيسي مش مضمون أبدًا',
   '{}'::jsonb),
  ('linear', 'Linear', 'مزامنة البنود كل 30 دقيقة — مصدر إدخال مؤقت (اوس لا يعتمد عليه في العرض)',
   'unknown', 'اوس', 'الكاب المجاني 250 ممتلئ — إنشاء بنود جديدة واقف بانتظار تنظيف المالك',
   '{}'::jsonb),
  ('github', 'GitHub', 'الريبو + PRs + CI — باسم AbdullahOmaar',
   'unknown', 'اوس', NULL,
   '{}'::jsonb),
  ('supabase', 'Supabase', 'قاعدة اوس — مشروعا teacher-app والمشروع الجديد',
   'unknown', 'سند', 'توكن سند على المشروع الجديد بينتهي ~6 ديسمبر',
   '{}'::jsonb),
  ('vercel', 'Vercel', 'استضافة معاينات (حساب Hobby الجديد) — الفريق القديم معطّل',
   'blocked', 'سند', 'DEPLOYMENT_DISABLED 402 — الفريق القديم محظور لحد 27 ديسمبر؛ مشروع pgos محذوف',
   '{"blocked_until": "2026-12-27", "blocked_reason": "DEPLOYMENT_DISABLED 402"}'::jsonb),
  ('cloudflare', 'Cloudflare Pages', 'استضافة pgos-site.pages.dev — رفع لوحة تحكم عبر سند',
   'unknown', 'سند', 'دخول المتصفح محظور — الرفع عبر لوحة المتصفح بس؛ استدعاءات الموصل بتولّد كروت اعتماد',
   '{}'::jsonb)
ON CONFLICT (id) DO NOTHING;
