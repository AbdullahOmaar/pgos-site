import { Card, Chip, EmptyState, ErrorState, LoadingState, PageTitle } from '../components/ui'
import { fmtDate } from '../lib/data'
import { useOsData } from '../lib/live/provider'
import type { LiveDecisionRegister, LiveTrackStatus } from '../lib/live/types'

/*
 * صفحة «الإحاطة» — نظام الاستمرارية (مهاجرة 20261130000015): أي حد يستلم يكمل
 * من نفس النقطة. مصدر وحيد: pgos_hq_decisions (القرارات الملزمة النشطة) +
 * pgos_track_status (حالة كل مسار) عبر useOsData — نفس الجدولين اللي بتقراهم
 * آلية سحب الايجنت (tools/agent_pull.py). قراءة فقط؛ غياب البيانات = حالة
 * «غير متاح» صريحة، مفيش قيم ثابتة.
 */

function DecisionRow({ d }: { d: LiveDecisionRegister }) {
  return (
    <li className="border-b border-line py-2 last:border-0">
      <p className="text-sm leading-relaxed">
        <span className="font-bold">{d.heading}</span>{' '}
        <span className="text-[11px] text-muted">
          [{d.decided_by === 'owner' ? 'مالك' : d.decided_by === 'manager' ? 'مدير' : 'مقر'} · {fmtDate(d.effective_date)}]
        </span>
      </p>
      <p className="mt-0.5 text-sm leading-relaxed text-muted">{d.body}</p>
    </li>
  )
}

function TrackCard({ t }: { t: LiveTrackStatus }) {
  return (
    <Card>
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-bold">{t.track}</span>
        {t.blocked_on ? <Chip tone="warn">واقف</Chip> : <Chip tone="ok">ماشي</Chip>}
        <span className="text-[11px] text-muted">
          آخر تحديث {fmtDate(t.updated_at)}{t.updated_by ? ` · ${t.updated_by}` : ''}
        </span>
      </p>
      <dl className="mt-2 space-y-1 text-sm leading-relaxed">
        <div><dt className="inline font-semibold">آخر منجز: </dt><dd className="inline">{t.last_completed || '—'}</dd></div>
        <div><dt className="inline font-semibold">شغال دلوقتي: </dt><dd className="inline">{t.in_progress || '—'}</dd></div>
        <div><dt className="inline font-semibold">واقف على: </dt><dd className="inline">{t.blocked_on || '—'}</dd></div>
        <div><dt className="inline font-semibold">الخطوة الجاية: </dt><dd className="inline">{t.next_step || '—'}</dd></div>
      </dl>
    </Card>
  )
}

export default function Briefing() {
  const state = useOsData()
  if (state.phase === 'loading') return <LoadingState />
  if (state.phase === 'error') return <ErrorState message={state.message} />
  const { decisionRegister, trackStatus } = state.data
  if (!decisionRegister && !trackStatus) {
    return (
      <div>
        <PageTitle title="الإحاطة" sub="نظام الاستمرارية — حالة المسارات والقرارات الملزمة" />
        <EmptyState text="بيانات الإحاطة غير متاحة من هذا المصدر لسه — الجداول بتتجهز (مهاجرة الاستمرارية)." />
      </div>
    )
  }
  const active = (decisionRegister ?? []).filter((d) => d.status === 'active')
  const ownerRules = active.filter((d) => d.decided_by === 'owner')
  const otherDecisions = active.filter((d) => d.decided_by !== 'owner' && d.category !== 'HQ Log')
  const tracks = trackStatus ?? []
  const waiting = tracks.filter((t) => t.blocked_on)
  return (
    <div className="space-y-4">
      <PageTitle
        title="الإحاطة"
        sub="نظام الاستمرارية: أي حد يستلم أي مسار يكمل من نفس النقطة — الحالة الحية والقرارات الملزمة ومين واقف على مين، من قاعدة اوس بس."
      />
      {ownerRules.length > 0 && (
        <Card>
          <h2 className="font-bold">قواعد المالك الأساسية (ملزمة على الكل)</h2>
          <ul className="mt-1">
            {ownerRules.map((d) => <DecisionRow key={d.id} d={d} />)}
          </ul>
        </Card>
      )}
      {tracks.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-bold">حالة المسارات دلوقتي</h2>
          {tracks.map((t) => <TrackCard key={t.id} t={t} />)}
        </section>
      )}
      {waiting.length > 0 && (
        <Card>
          <h2 className="font-bold">مين واقف على مين</h2>
          <ul className="mt-1 space-y-1 text-sm leading-relaxed">
            {waiting.map((t) => (
              <li key={t.id}>• <span className="font-semibold">{t.track}</span> — واقف على: {t.blocked_on}</li>
            ))}
          </ul>
        </Card>
      )}
      {otherDecisions.length > 0 && (
        <Card>
          <h2 className="font-bold">باقي القرارات النشطة ({otherDecisions.length})</h2>
          <ul className="mt-1">
            {otherDecisions.map((d) => <DecisionRow key={d.id} d={d} />)}
          </ul>
        </Card>
      )}
    </div>
  )
}
