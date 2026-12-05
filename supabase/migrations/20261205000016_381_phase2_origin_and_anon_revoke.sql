-- 000016 — 3A-381 المرحلة 2 (السكيما ودورة الحياة) — الخطوة 1: أصل المهام + إلغاء تنفيذ anon عن دوال الإجراءات
-- وثيقة قرار الأمان docs/SECURITY-DECISION-DYNAMIC-LAYER.md §3/§4 — حكم QA على المرحلة 1 (PR #11) دلتا PASS 2026-12-05 03:18 EET والدمج ec05d7e2.
-- إضافية وحتمية التكرار (idempotent): يعاد تطبيقها بأمان. لا حذف بيانات ولا تغيير سلوك قائم.
-- التطبيق على القاعدة الحية يستنى حكم QA مستقل على الـPR بتاعها (§8 من الوثيقة) — الملف ده بس هو خطوة البدء.
-- التالي في المرحلة 2: تسلسل معرّفات OS-<n> الأصلية + مراجعة RPCs الباقية على نموذج §3.

-- ١) أصل المهمة (§4): linear = مرآة من Linear، native = مولودة في اوس (OS-<n>)
alter table public.pgos_issues add column if not exists origin text;

-- تعبئة من المعرّف: OS-* أصلية، والباقي مرآة (3A-* من Linear)
update public.pgos_issues
   set origin = case when identifier like 'OS-%' then 'native' else 'linear' end
 where origin is null;

alter table public.pgos_issues alter column origin set default 'linear';
alter table public.pgos_issues alter column origin set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'pgos_issues_origin_check'
       and conrelid = 'public.pgos_issues'::regclass
  ) then
    alter table public.pgos_issues
      add constraint pgos_issues_origin_check check (origin in ('linear', 'native'));
  end if;
end $$;

create index if not exists idx_pgos_issues_origin on public.pgos_issues (origin);

-- ٢) إلغاء تنفيذ anon عن دوال الإجراءات الأربع (§3 — البوابة الداخلية للمالك موجودة أصلًا في أجسامها،
--    وتدقيق 2026-12-01 أثبت صفر مستدعين anon في أي مسار حي — الإلغاء قابل للرجوع بمنح واحد)
--    تصحيح دلتا QA (حكم CHANGES REQUESTED 7431284661 على PR #12): الدوال مولودة بمنحة PUBLIC
--    فـREVOKE FROM anon وحده لا يلغي التنفيذ — الإلغاء لازم يشمل PUBLIC صراحة (نص §3 حرفيًا).
revoke execute on function public.pgos_change_issue_status(text, text) from public, anon;
revoke execute on function public.pgos_close_defect(text, integer, text) from public, anon;
revoke execute on function public.pgos_record_test_result(text, text, text, text, text) from public, anon;
revoke execute on function public.pgos_resolve_guard_alert(uuid) from public, anon;

grant execute on function public.pgos_change_issue_status(text, text) to authenticated;
grant execute on function public.pgos_close_defect(text, integer, text) to authenticated;
grant execute on function public.pgos_record_test_result(text, text, text, text, text) to authenticated;
grant execute on function public.pgos_resolve_guard_alert(uuid) to authenticated;

-- ٣) تثبيت RLS على pgos_issues (§5 — السياسة owner_read_pgos_issues قائمة من 000006؛ الكتلة دي no-op عليها)
alter table public.pgos_issues enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
     where schemaname = 'public' and tablename = 'pgos_issues'
       and policyname = 'owner_read_pgos_issues'
  ) then
    create policy owner_read_pgos_issues on public.pgos_issues
      for select to authenticated using (auth.uid() = public.pgos_owner_uid());
  end if;
end $$;
