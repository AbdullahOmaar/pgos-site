# سجل التكاملات الخارجية — 3A-420 (MVP)

**قرار مدير #301** (2026-12-01): بناء MVP (ك1–ك3 + ك6) — ك4 (خط أنابيب التنبيهات)
+ ك5 (خطة البدائل) مؤجلان لدفعة لاحقة بقرار مدير (نفس نمط تأجيل م5 في 418).

## الجداول (مهاجرة 20261201000017)

- **`pgos_integrations`** (جديد): `id TEXT PK` (معرّف الوصلة — مثال: `slack`) /
  `platform` / `purpose` / `status TEXT NOT NULL DEFAULT 'unknown' CHECK
  (ok, degraded, blocked, down, unknown)` / `owner` / `last_check_at` / `note` /
  `config JSONB NOT NULL DEFAULT '{}'` / `created_at` / `updated_at` + فهرس على
  `status`. RLS مالك-فقط (`owner_read_pgos_integrations`) + SELECT للموثقين +
  ALL لـservice_role.
- **`pgos_integration_checks`** (جديد): `id UUID` / `integration_id TEXT FK →
  pgos_integrations(id) ON DELETE CASCADE` / `checked_at` / `status` (نفس
  القيد) / `detail` / `source` / `created_at` + فهرس على
  `(integration_id, checked_at DESC)`. RLS مالك-فقط
  (`owner_read_pgos_integration_checks`) + نفس المنح.
- **البذر الأولي (7 صفوف — idempotent):** ‏slack (قناة #ops-room ‏`C0CLCSDNKB4`) ·
  whatsapp · linear · github · supabase · **vercel ‏`blocked`** (حالة مسجلة مش عطل —
  ‏DEPLOYMENT_DISABLED 402 لحد 27 ديسمبر) · cloudflare. إعادة التطبيق لا تكرر
  الصفوف ولا تعيد حالة مُحدَّثة لـ'unknown' (مثبت بالاختبار).

## لغة الحالات (موحدة — نفسها في الواجهة والأداة)

| الحالة | معناها |
|---|---|
| `ok` | شغالة |
| `degraded` | شغالة جزئيًا |
| `blocked` | محظورة من المنصة — **حالة مش عطل** (مثال: Vercel 402) |
| `down` | واقعة |
| `unknown` | لسه ما اتفحصتش (أو تعذّر الوصول من بيئة الفحص نفسها) |

## أداة الفحص الدوري (ك3)

`tools/integration_check.py` — يقرأ السجل، يفحص كل وصلة بنقطة فحص عامة **بلا
توكنات**، ويكتب صفًا في سجل الفحوص + يحدّث حالة السجل. الكتابة عبر Management
API SQL (نفس قناة المزامنة/فحص البيئات). `--dry-run` للفحص بلا كتابة،
`--only <id>` لوصلة واحدة.

| الوصلة | نقطة الفحص | حكم النجاح |
|---|---|---|
| slack | ‏GET ‏slack.com/api/api.test | ‏200 → ok |
| github | ‏GET ‏api.github.com/rate_limit | ‏200 → ok · ‏403 → degraded |
| cloudflare | ‏GET ‏api.cloudflare.com/client/v4/ips | ‏200 → ok |
| linear | ‏POST ‏api.linear.app/graphql ‏`{ viewer { id } }` | ‏401 → ok (النقطة بترد = متاحة) |
| supabase | ‏GET ‏{url}/auth/v1/health (من ‏PGOS_SUPABASE_URLS) | بلا إعداد → unknown |
| whatsapp | بلا نقطة عامة | ‏unknown — «القناة يدوية عبر المدير» |
| vercel | بلا نداء — حظر موثق في الـconfig | ‏blocked بتفصيلة الحظر وتاريخ رفعه |

تعذّر الوصول من بيئة الفحص نفسها (مهلة/بروكسي) = ‏`unknown` بتفصيلة صريحة —
مش حكمًا على المنصة.

## الواجهة (ك2)

صفحة «التكاملات» (`/os/integrations` — ‏`src/pages/IntegrationsV2.tsx`):
قراءة حية مالك-فقط (G1) عبر `src/lib/live/` (جلب متسامح — فشل الجدولين لا
يُسقط القراءة الحية كلها) + رابط في ‏AppShell + عدّاد حالات أعلى الصفحة +
آخر فحص لكل وصلة. من اللقطة: حالة فراغ مصممة («متاح من المسار الحي بس»).
مكان ك4–ك5 في الصفحة حالة «قريبًا» مصممة — مش خطأ خام.

## حدود MVP

- الواجهة قراءة فقط — بلا كتابة من المتصفح (كتابة الفحوص من الأداة بس).
- الفحص الدوري لسه مش مجدول بـcron — التشغيل يدوي/مجدول خارجي لحد ما يتسجل
  كـcron مع أول تطبيق حي (بعد الدمج).
- التنبيهات وخطة البدائل (ك4–ك5) خارج MVP بقرار #301.
