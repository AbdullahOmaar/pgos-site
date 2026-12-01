import { useState } from 'react'
import { Card, Chip, EmptyState, ErrorState, LoadingState, PageTitle } from '../components/ui'
import { fmtDate, fmtDay } from '../lib/data'
import { useOsData } from '../lib/live/provider'
import type { LiveWeeklyReport, WeeklyReportPayload } from '../lib/live/types'

/*
 * صفحة «التقارير الأسبوعية» — أرشيف التقارير المولّدة (3A-421 MVP — قرار مدير #303):
 * كل أسبوع صف في pgos_weekly_reports (مولّد tools/generate_weekly_report.py) —
 * إنجازات المسارات + حركة نسب الفيزات أسبوع-بأسبوع + نتيجة السبرنت +
 * قرارات الأسبوع + قايمة «واقف على المالك».
 * قواعد العرض الملزمة (من خطة التنفيذ): مسار stale يتعلم «بلا تحديث هذا الأسبوع»
 * صراحةً — التقرير ما يكذبش بالإغفال؛ وأول تقرير بلا سابق يعرض حالة «أول تقرير»
 * المصممة بدل صفر مضلّل. ملخص واتساب (ت4) والجدولة (ت5) مؤجلة مع دفعة أنابيب
 * 420 (ك4) بقرار مدير #303 — العمود summary_text يبقى فاضي في MVP.
 */

function deltaChip(delta: number | null): { text: string; tone: 'ok' | 'warn' | 'muted' } {
  if (delta === null || delta === undefined) return { text: 'بلا دلتا', tone: 'muted' }
  if (delta > 0) return { text: `+${delta} نقطة`, tone: 'ok' }
  if (delta < 0) return { text: `${delta} نقطة`, tone: 'warn' }
  return { text: 'بلا تغيير', tone: 'muted' }
}

function ReportView({ report }: { report: LiveWeeklyReport }) {
  const p: WeeklyReportPayload =
    typeof report.payload === 'string' ? (JSON.parse(report.payload) as WeeklyReportPayload) : report.payload
  const s = p.sprint_summary
  return (
    <div className="space-y-4">
      <Card>
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-bold">
            أسبوع {fmtDay(p.week_start)} — {fmtDay(p.week_end)}
          </span>
          {p.first_report && <Chip tone="info">أول تقرير — المقارنة من الأسبوع الجاي</Chip>}
        </p>
        <p className="mt-1 text-sm text-muted">اتولّد {fmtDate(report.generated_at)} · من {report.generated_by}</p>
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          <Chip tone="info">
            السبرنت: {s.done}/{s.total}
            {s.pct !== null ? ` (${s.pct}%)` : ''}
          </Chip>
          <Chip tone="muted">مسارات: {p.achievements.length}</Chip>
          <Chip tone="muted">قرارات الأسبوع: {p.decisions_week.length}</Chip>
          <Chip tone="muted">واقف على المالك: {p.waiting_on_owner.length}</Chip>
        </div>
      </Card>

      <section className="space-y-3">
        <h2 className="font-bold">إنجازات الأسبوع (من صفوف حالة المسارات)</h2>
        {p.achievements.length === 0 ? (
          <EmptyState text="مفيش صفوف حالة مسارات في القاعدة — التقرير فاضي بصدق." />
        ) : (
          p.achievements.map((a, i) => (
            <Card key={`${a.track ?? i}`}>
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-bold">{a.track ?? 'مسار بلا اسم'}</span>
                {a.stale ? (
                  <Chip tone="warn">بلا تحديث هذا الأسبوع</Chip>
                ) : (
                  <Chip tone="ok">محدّث هذا الأسبوع</Chip>
                )}
              </p>
              <dl className="mt-2 space-y-1 text-sm leading-relaxed">
                <div>
                  <dt className="inline font-semibold">آخر منجز: </dt>
                  <dd className="inline">{a.last_completed || '—'}</dd>
                </div>
                <div>
                  <dt className="inline font-semibold">شغال دلوقتي: </dt>
                  <dd className="inline">{a.in_progress || '—'}</dd>
                </div>
                {a.blocked_on ? (
                  <div>
                    <dt className="inline font-semibold">واقف على: </dt>
                    <dd className="inline">{a.blocked_on}</dd>
                  </div>
                ) : null}
                <div>
                  <dt className="inline font-semibold">الخطوة الجاية: </dt>
                  <dd className="inline">{a.next_step || '—'}</dd>
                </div>
              </dl>
            </Card>
          ))
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-bold">حركة نسب الفيزات (أسبوع-بأسبوع)</h2>
        {p.phase_movement.length === 0 ? (
          <EmptyState text="مفيش صفوف صحة مشاريع في القاعدة — الحركة مش محسوبة." />
        ) : (
          p.phase_movement.map((m) => {
            const d = deltaChip(m.weekly_delta_pp)
            return (
              <Card key={m.project_ref}>
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-bold">{m.project_name ?? m.project_ref}</span>
                  {m.phase_label ? <Chip tone="muted">{m.phase_label}</Chip> : null}
                  <Chip tone={d.tone}>{d.text}</Chip>
                </p>
                <p className="mt-2 text-sm leading-relaxed">
                  النسبة: <strong>{m.phase_pct !== null ? `${m.phase_pct}%` : '—'}</strong>
                  {m.phase_pct_week_ago !== null ? ` (الأسبوع اللي فات: ${m.phase_pct_week_ago}%)` : ''}
                  {' · '}بنود دورة الحياة المكتملة: <strong>{m.lifecycle_done_now}</strong>
                  {m.lifecycle_done_delta !== null
                    ? ` (${m.lifecycle_done_delta >= 0 ? '+' : ''}${m.lifecycle_done_delta} عن الأسبوع اللي فات)`
                    : ' (أول تقرير — بلا مقارنة)'}
                </p>
                <p className="mt-1 text-sm leading-relaxed">
                  سبرنت الأسبوع: {m.sprint_done ?? '—'}/{m.sprint_total ?? '—'}
                  {m.sprint_pct !== null ? ` (${m.sprint_pct}%)` : ''}
                  {m.completed_week ? ` · بنود اتقفلت الأسبوع ده: ${m.completed_week}` : ''}
                </p>
              </Card>
            )
          })
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-bold">قرارات الأسبوع</h2>
        {p.decisions_week.length === 0 ? (
          <EmptyState text="مفيش قرارات نافذة بتاريخ الأسبوع ده." />
        ) : (
          <Card>
            <ul className="space-y-1.5 text-sm leading-relaxed">
              {p.decisions_week.map((d, i) => (
                <li key={`${d.heading ?? i}`}>
                  • <span className="font-semibold">{d.heading ?? 'قرار بلا عنوان'}</span>
                  {' — '}
                  {fmtDay(d.effective_date)}
                  {d.decided_by ? ` · ${d.decided_by}` : ''}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-bold">واقف على المالك</h2>
        {p.waiting_on_owner.length === 0 ? (
          <EmptyState text="مفيش حاجة واقفة على المالك الأسبوع ده." />
        ) : (
          <Card>
            <ul className="space-y-1.5 text-sm leading-relaxed">
              {p.waiting_on_owner.map((w, i) => (
                <li key={`${w.track ?? i}`}>
                  • <span className="font-semibold">{w.track ?? 'مسار'}</span> واقف على: {w.blocked_on}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>
    </div>
  )
}

export default function WeeklyReportsV2() {
  const state = useOsData()
  const [selected, setSelected] = useState<string | null>(null)

  if (state.phase === 'loading') return <LoadingState />
  if (state.phase === 'error') return <ErrorState message={state.message} />
  const { weeklyReports } = state.data
  if (!weeklyReports) {
    return (
      <div>
        <PageTitle
          title="التقارير الأسبوعية"
          sub="تقرير أسبوعي مولّد من نفس بيانات القاعدة: إنجازات الأسبوع، حركة نسب الفيزات، نتيجة السبرنت، وقايمة «واقف على المالك»."
        />
        <EmptyState text="أرشيف التقارير متاح من المسار الحي بس — سجّل دخول المالك علشان تشوفه. من اللقطة المشفرة الأرشيف مش متاح." />
      </div>
    )
  }
  if (weeklyReports.length === 0) {
    return (
      <div>
        <PageTitle
          title="التقارير الأسبوعية"
          sub="تقرير أسبوعي مولّد من نفس بيانات القاعدة: إنجازات الأسبوع، حركة نسب الفيزات، نتيجة السبرنت، وقايمة «واقف على المالك»."
        />
        <EmptyState text="لسه مفيش تقارير مولّدة — أول تقرير هيتكتب مع التوليد الأسبوعي (الأرشيف فاضي بصدق، مش خطأ)." />
      </div>
    )
  }

  const current = weeklyReports.find((r) => r.week_start === selected) ?? weeklyReports[0]

  return (
    <div className="space-y-4">
      <PageTitle
        title="التقارير الأسبوعية"
        sub="تقرير أسبوعي مولّد من نفس بيانات القاعدة: إنجازات الأسبوع، حركة نسب الفيزات، نتيجة السبرنت، وقايمة «واقف على المالك». (3A-421 — MVP)"
      />

      {weeklyReports.length > 1 && (
        <Card>
          <h2 className="font-bold">الأرشيف ({weeklyReports.length} أسبوعًا)</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {weeklyReports.map((r) => {
              const p = typeof r.payload === 'string' ? (JSON.parse(r.payload) as WeeklyReportPayload) : r.payload
              const active = r.week_start === current.week_start
              return (
                <button
                  key={r.week_start}
                  type="button"
                  onClick={() => setSelected(r.week_start)}
                  className={`rounded-full border px-3 py-1.5 text-sm font-semibold transition active:scale-95 ${
                    active ? 'border-primary bg-primary text-white' : 'border-border bg-card'
                  }`}
                >
                  {fmtDay(p.week_start)}
                  {p.first_report ? ' · أول تقرير' : ''}
                </button>
              )
            })}
          </div>
        </Card>
      )}

      <ReportView report={current} />

      <p className="text-xs leading-relaxed text-muted">
        مصدر الأرقام: صفوف حالة المسارات + سجل القرارات + صحة المشاريع الأسبوعية + حالات
        دورة الحياة — وقت التوليد، من القاعدة الحية. ملخص واتساب والجدولة الأسبوعية
        في دفعة لاحقة مع أنابيب 420 (قرار مدير #303).
      </p>
    </div>
  )
}
