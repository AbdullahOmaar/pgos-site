-- 20261201000018_weekly_reports.sql
-- 3A-421 (MVP — قرار مدير #303): أرشيف التقارير الأسبوعية المولّدة — صف لكل أسبوع
-- (مفتاح الأسبوع + الحمولة JSONB + وقت التوليد) + RLS مالك-فقط.
-- التسلسل: 000016 ← 000017 ← 000018 (420 اتدمجت قبلها — 50b616be).
-- لا كتابة عميل مباشرة: المولّد (tools/generate_weekly_report.py) يكتب عبر SQL
-- Management API (نفس نمط المزامنة)؛ الواجهة قراءة فقط عبر PostgREST بتوكن المالك.
-- ت4 (ملخص واتساب) + ت5 (الجدولة) مؤجلة مع دفعة أنابيب 420 (ك4) بقرار مدير #303 —
-- نص الملخص يُحفَظ في العمود (summary_text) لكنه يبقى NULL في MVP.

-- 1) جدول الأرشيف — صف واحد لكل أسبوع (week_start = إثنين الأسبوع، Africa/Cairo)
CREATE TABLE IF NOT EXISTS public.pgos_weekly_reports (
    week_start DATE NOT NULL,
    payload JSONB NOT NULL,
    summary_text TEXT,
    generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    generated_by TEXT NOT NULL DEFAULT 'generate_weekly_report.py',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT pgos_weekly_reports_week_start_unique UNIQUE (week_start),
    CONSTRAINT pgos_weekly_reports_payload_is_object CHECK (jsonb_typeof(payload) = 'object')
);
CREATE INDEX IF NOT EXISTS idx_pgos_weekly_reports_week_desc
  ON public.pgos_weekly_reports (week_start DESC);

-- 2) RLS مالك-فقط (نفس نمط pgos_device_access_log في 000016): قراءة للمصادَق
--    المالك عبر سياسة owner_read؛ الكتابة عبر Management API بس — بلا INSERT
--    مباشر من المتصفح أبدًا.
ALTER TABLE public.pgos_weekly_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pgos_weekly_reports FROM anon, public;
GRANT SELECT ON public.pgos_weekly_reports TO authenticated;
GRANT ALL ON public.pgos_weekly_reports TO service_role;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.pgos_weekly_reports FROM authenticated;
DROP POLICY IF EXISTS owner_read_pgos_weekly_reports ON public.pgos_weekly_reports;
CREATE POLICY owner_read_pgos_weekly_reports ON public.pgos_weekly_reports
  FOR SELECT TO authenticated USING (auth.uid() = public.pgos_owner_uid());
