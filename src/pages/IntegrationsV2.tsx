import { Card, Chip, EmptyState, ErrorState, LoadingState, PageTitle } from '../components/ui'
import { fmtDate } from '../lib/data'
import { useOsData } from '../lib/live/provider'
import type { IntegrationStatus, LiveIntegration } from '../lib/live/types'

/*
 * صفحة «التكاملات» — سجل التكاملات الخارجية (3A-420 MVP — قرار مدير #301):
 * سجل الوصلات من pgos_integrations (حي بس — اللقطة لا تحمله) + آخر فحص صحة لكل
 * وصلة من pgos_integration_checks. قراءة فقط في MVP — بلا كتابة من المتصفح.
 * ك4 (خط أنابيب التنبيهات) + ك5 (خطة البدائل) مؤجلان بقرار مدير #301 لدفعة لاحقة —
 * مكانهم في الصفحة حالة «قريبًا» مصممة، مش خطأ خام.
 * قاعدة ملزمة: حالة المنصة المحظورة ('blocked') حالة مش عطل — Vercel 402 لحد
 * 27 ديسمبر مثالًا.
 */

function statusChip(status: IntegrationStatus) {
  switch (status) {
    case 'ok':
      return <Chip tone="ok">شغالة</Chip>
    case 'degraded':
      return <Chip tone="warn">شغالة جزئيًا</Chip>
    case 'blocked':
      return <Chip tone="warn">محظورة من المنصة</Chip>
    case 'down':
      return <Chip tone="bad">واقعة</Chip>
    default:
      return <Chip tone="muted">لسه ما اتفحصتش</Chip>
  }
}

function IntegrationRow({
  integration,
  lastDetail,
}: {
  integration: LiveIntegration
  lastDetail: string | null
}) {
  return (
    <Card>
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-bold">{integration.platform}</span>
        {statusChip(integration.status)}
      </p>
      <dl className="mt-2 space-y-1 text-sm leading-relaxed">
        {integration.purpose && (
          <div>
            <dt className="inline font-semibold">الغرض: </dt>
            <dd className="inline">{integration.purpose}</dd>
          </div>
        )}
        <div>
          <dt className="inline font-semibold">المسؤول: </dt>
          <dd className="inline">{integration.owner || '—'}</dd>
        </div>
        <div>
          <dt className="inline font-semibold">آخر فحص: </dt>
          <dd className="inline">{fmtDate(integration.last_check_at)}</dd>
        </div>
        {lastDetail && (
          <div>
            <dt className="inline font-semibold">نتيجة آخر فحص: </dt>
            <dd className="inline">{lastDetail}</dd>
          </div>
        )}
        {integration.note && (
          <div>
            <dt className="inline font-semibold">ملحوظة: </dt>
            <dd className="inline">{integration.note}</dd>
          </div>
        )}
      </dl>
      {integration.status === 'blocked' && (
        <p className="mt-2 text-xs leading-relaxed text-muted">
          «محظورة من المنصة» حالة مسجلة مش عطل في الوصلة — الفحص بيسجّلها زي ما هي
          لحد ما الحظر يترفع.
        </p>
      )}
    </Card>
  )
}

export default function IntegrationsV2() {
  const state = useOsData()

  if (state.phase === 'loading') return <LoadingState />
  if (state.phase === 'error') return <ErrorState message={state.message} />
  const { integrations, integrationChecks } = state.data
  if (!integrations) {
    return (
      <div>
        <PageTitle
          title="التكاملات"
          sub="سجل التكاملات الخارجية — كل وصلة وحالتها وآخر فحص ليها."
        />
        <EmptyState text="سجل التكاملات متاح من المسار الحي بس — سجّل دخول المالك علشان تشوفه. من اللقطة المشفرة السجل مش متاح." />
      </div>
    )
  }

  // القائمة جاية مرتبة checked_at تنازليًا — أول صف لكل وصلة هو أحدث فحص ليها.
  const lastCheckById = new Map<string, string | null>()
  for (const c of integrationChecks ?? []) {
    if (!lastCheckById.has(c.integration_id)) {
      lastCheckById.set(c.integration_id, c.detail)
    }
  }
  const counts = (s: IntegrationStatus) => integrations.filter((i) => i.status === s).length

  return (
    <div className="space-y-4">
      <PageTitle
        title="التكاملات"
        sub="سجل التكاملات الخارجية — كل وصلة وحالتها وآخر فحص ليها. (3A-420 — MVP)"
      />

      <Card>
        <p className="text-sm leading-relaxed">
          {integrations.length} وصلات مسجلة · {counts('ok')} شغالة ·{' '}
          {counts('degraded')} شغالة جزئيًا · {counts('blocked')} محظورة من المنصة ·{' '}
          {counts('down')} واقعة · {counts('unknown')} لسه ما اتفحصتش
        </p>
        <p className="mt-2 text-xs leading-relaxed text-muted">
          الفحص الدوري (tools/integration_check.py) بيفحص كل وصلة حرجة وبيكتب النتيجة
          في سجل الفحوص — و«محظورة من المنصة» بتتسجل كحالة مش كعطل.
        </p>
      </Card>

      <section className="space-y-3">
        {integrations.length === 0 && <EmptyState text="لسه مفيش تكاملات مسجلة." />}
        {integrations.map((i) => (
          <IntegrationRow
            key={i.id}
            integration={i}
            lastDetail={lastCheckById.get(i.id) ?? null}
          />
        ))}
      </section>

      <Card>
        <h2 className="font-bold">خط أنابيب التنبيهات وخطة البدائل — قريبًا</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          إرسال التنبيهات لـ#ops-room (بمنع تكرار وحدود إزعاج) وخريطة القنوات الاحتياطية
          عند سقوط أي وصلة — في دفعة لاحقة بقرار مدير (ك4–ك5 مؤجلان — قرار #301).
          التنبيهات النهاردة يدوية (نبضات المدير + بلاغات الحالة).
        </p>
      </Card>

      <p className="text-xs leading-relaxed text-muted">
        السجل قراءة مالك-فقط (G1) — والكتابة في سجل الفحوص من أداة الفحص المجدولة بس،
        بلا كتابة جدول مباشرة من المتصفح.
      </p>
    </div>
  )
}
