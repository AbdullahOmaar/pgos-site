-- 000017 — 3A-381 المرحلة 2 (السكيما ودورة الحياة) — الخطوة 2: تسلسل OS-<n> + مراجعة RPCs الباقية
-- وثيقة قرار الأمان docs/SECURITY-DECISION-DYNAMIC-LAYER.md §3/§4/§5 — حكم QA على المرحلة 1 (PR #11)
-- دلتا PASS 2026-12-05 03:18 EET والدمج ec05d7e2؛ الخطوة 1 (000016) اتدمجت 4edf106d واتطبقت حيًا.
-- إضافية وحتمية التكرار (idempotent): يعاد تطبيقها بأمان. لا حذف بيانات ولا تغيير سلوك قائم.
-- التطبيق على القاعدة الحية يستنى حكم QA مستقل على الـPR بتاعها (§8 من الوثيقة) — الملف ده بس هو خطوة البدء.
-- التالي في المرحلة 2: ربط إنشاء المهام الأصلية بالتسلسل في مسارات الايجنتس + المرحلة 3 (المزامنة).

-- ١) تسلسل معرّفات المهام الأصلية (§4): صيغة OS-<n> بلا أي تصادم مع 3A-<n> الخاصة بـLinear.
--    أعلى معرّف حي لحظة الكتابة OS-115 (متحقق حيًا 2026-12-05 11:09 EET) — أرضية أمان 115.
create sequence if not exists public.pgos_native_issue_seq;

-- بذر التسلسل من أعلى معرّف OS-<n> حي لحظة التطبيق؛ لا يرجع للخلف أبدًا
-- (قيم مُنحت ولم تُستعمل بعد لا تُسترد — الفجوات مسموحة، التصادم ممنوع).
do $$
declare
  v_max integer;
  v_cur bigint;
  v_called boolean;
begin
  select coalesce(max(cast(split_part(identifier, '-', 2) as integer)), 0)
    into v_max
    from public.pgos_issues
   where identifier ~ '^OS-[0-9]+$';
  select last_value, is_called into v_cur, v_called
    from public.pgos_native_issue_seq;
  if not v_called or v_cur < v_max then
    perform setval('public.pgos_native_issue_seq', greatest(v_max, 115), true);
  end if;
end $$;

-- منح المعرفات عبر RPC ذرية بنفس نموذج §3: SECURITY DEFINER + بوابة مالك داخل الجسم
-- (نفس صيغة البوابة في الدوال الأربع: auth.uid() null أو غير المالك ← 42501).
-- القناة الخدمية للايجنتس تستعمل nextval مباشرة (مالكة التسلسل عبر postgres)؛
-- المتصفح/المالك يستعمل الـRPC دي؛ الأعضاء (authenticated غير المالك) مرفوضون بالبوابة.
create or replace function public.pgos_next_native_identifier()
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if auth.uid() is null or auth.uid() <> public.pgos_owner_uid() then
    raise exception 'not owner' using errcode = '42501';
  end if;
  return 'OS-' || nextval('public.pgos_native_issue_seq')::text;
end;
$function$;

revoke execute on function public.pgos_next_native_identifier() from public, anon;
grant execute on function public.pgos_next_native_identifier() to authenticated, service_role;

revoke all on sequence public.pgos_native_issue_seq from public, anon;
grant usage, select on sequence public.pgos_native_issue_seq to service_role;

-- ٢) مراجعة RPCs الباقية على نموذج §3 (بعد الخطوة 1 — الدوال الأربع سليمة حيًا):
--    pgos_owner_uid(): سليم أصلًا (postgres/authenticated/service_role، بلا PUBLIC/anon) — بلا تغيير.
--    pgos_can_read(): كان PUBLIC/anon — الدالة مسند (predicate) خالص لسياسات القراءة، لا RPC إجراء؛
--      الإلغاء وحده كان بيحوّل قراءة anon الصامتة (0 صفوف) إلى خطأ «permission denied for function»
--      على الجداول الاجتماعية الثلاثة (مُثبت على scratch PG16 بالتعاريف الحية) — فالإلغاء مربوط
--      بتضييق أدوار السياسات الثلاث من public إلى authenticated: anon يرجع 0 صفوف بصمت كالسابق
--      (بلا سياسة تنطبق عليه أصلًا فالمسند لا يُقيَّم)، والمالك والأعضاء كما هم.
--    لا مستدعٍ آخر للمسند في القاعدة (لا دوال ولا views — متحقق حيًا).
revoke execute on function public.pgos_can_read() from public, anon;
grant execute on function public.pgos_can_read() to authenticated, service_role;

alter policy member_read_pgos_social_schedule on public.pgos_social_schedule to authenticated;
alter policy member_read_pgos_social_publications on public.pgos_social_publications to authenticated;
alter policy member_read_pgos_social_videos on public.pgos_social_videos to authenticated;
