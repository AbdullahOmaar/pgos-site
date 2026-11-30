-- 000014 — تفعيل RLS على pgos_project_health (ملف رجعي — سجل لما طُبّق حيًا)
-- طُبّقت حيًا 2026-11-29 وملفها فُقد؛ أُعيد تسجيلها هنا 2026-11-30 بقاعدة «أي حيّ يتسجل في git».
-- التحقق من الحالة الحية 2026-11-30: pgos_project_health rowsecurity=true + سياسة owner_read واحدة —
-- والمهاجرة 000011 أنشأت السياسة والمنح من غير أي enable، فالتفعيل هو محتوى 000014 الوحيد الممكن.
-- Idempotent: إعادة التشغيل آمنة (الحالة الحية مطابقة أصلًا).

alter table public.pgos_project_health enable row level security;
