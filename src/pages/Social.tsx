import { useEffect, useMemo, useState } from 'react'
import { Card, Chip, EmptyState, ErrorState, LoadingState, PageTitle } from '../components/ui'
import { fmtDate } from '../lib/data'
import { fetchSocialDataset } from '../lib/live/supabase'
import type { SocialDataset } from '../lib/live/types'

/*
 * صفحة «السوشيال» — نظام الجدولة الرسمي (قرار dec-20261205-01):
 * جدول النشر + سجل النشر الفعلي + مخزون الفيديوهات المعتمدة، من جداول
 * pgos_social_* الحية مباشرة (قراءة المالك + الأعضاء). الكتابة والاستيراد
 * بره الصفحة (استيراد شيت «جدول النشر» عند بوس) — هنا العرض الموثوق بس.
 */

const BRANDS: { key: string; label: string; icon: string }[] = [
  { key: 'safina', label: 'سفينة', icon: '⛵' },
  { key: '3a-company', label: 'الشركة 3A', icon: '🏢' },
]

const brandLabel = (b: string) => BRANDS.find((x) => x.key === b)?.label ?? b
const platformLabel = (p: string) => (p === 'facebook' ? 'فيسبوك' : p === 'instagram' ? 'إنستجرام' : p)

type Tab = 'schedule' | 'published' | 'stock'

function ScheduleStatus({ s }: { s: string }) {
  if (s === 'published') return <Chip tone="ok">اتنشر</Chip>
  if (s === 'cancelled') return <Chip tone="warn">اتلغى</Chip>
  return <Chip>مجدول</Chip>
}

function VideoStatus({ s }: { s: string }) {
  if (s === 'published') return <Chip tone="ok">اتنشر</Chip>
  if (s === 'scheduled') return <Chip>مجدول</Chip>
  return <Chip tone="ok">معتمد</Chip>
}

export default function Social() {
  const [phase, setPhase] = useState<'loading' | 'error' | 'ready'>('loading')
  const [data, setData] = useState<SocialDataset | null>(null)
  const [tab, setTab] = useState<Tab>('schedule')

  useEffect(() => {
    let cancelled = false
    fetchSocialDataset()
      .then((d) => {
        if (cancelled) return
        setData(d)
        setPhase('ready')
      })
      .catch(() => {
        if (cancelled) return
        setPhase('error')
      })
    return () => {
      cancelled = true
    }
  }, [])

  const videoById = useMemo(() => {
    const m = new Map<string, { series: string; episode_no: number; title: string }>()
    for (const v of data?.videos ?? []) m.set(v.id, { series: v.series, episode_no: v.episode_no, title: v.title })
    return m
  }, [data])

  if (phase === 'loading') return <LoadingState />
  if (phase === 'error' || !data) {
    return (
      <div>
        <PageTitle title="السوشيال" sub="نظام الجدولة الرسمي — جدول النشر والنشر الفعلي والمخزون" />
        <ErrorState message="بيانات السوشيال مش متاحة من المصدر الحي دلوقتي — اتأكد إنك داخل بحساب المالك أو عضو معتمد وحاول تاني." />
      </div>
    )
  }

  const stockOf = (brand: string) => data.videos.filter((v) => v.brand === brand && v.status !== 'published').length

  return (
    <div>
      <PageTitle title="السوشيال" sub="نظام الجدولة الرسمي — جدول النشر والنشر الفعلي ومخزون الفيديوهات المعتمدة" />

      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        {BRANDS.map((b) => {
          const stock = stockOf(b.key)
          const low = stock < 12
          return (
            <Card key={b.key}>
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-bold">
                  {b.icon} {b.label}
                </span>
                {low ? <Chip tone="warn">المخزون قليل — محتاج تزويد</Chip> : <Chip tone="ok">المخزون كفاية</Chip>}
              </p>
              <p className="mt-1 text-sm text-muted">
                المخزون الجاهز: <span className="font-bold text-foreground">{stock}</span> فيديو · يغطي{' '}
                {(stock / 4).toFixed(1)} يوم نشر (4 في اليوم)
              </p>
            </Card>
          )
        })}
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {(
          [
            { key: 'schedule', label: `جدول النشر (${data.schedule.length})` },
            { key: 'published', label: `النشر الفعلي (${data.publications.length})` },
            { key: 'stock', label: `المخزون المعتمد (${data.videos.length})` },
          ] as { key: Tab; label: string }[]
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold transition active:scale-95 ${
              tab === t.key ? 'bg-primary text-white' : 'bg-soft text-muted'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'schedule' &&
        (data.schedule.length === 0 ? (
          <EmptyState text="لسه مفيش نشر مجدول — الاستيراد الأول من شيت «جدول النشر» (5–30 ديسمبر) بيجهز، وأول ما يدخل هيظهر هنا." />
        ) : (
          <Card>
            <ul>
              {data.schedule.map((r) => {
                const linked = r.video_id ? videoById.get(r.video_id) : undefined
                const series = r.series ?? linked?.series ?? '—'
                const ep = r.episode_no ?? linked?.episode_no
                return (
                  <li key={r.id} className="border-b border-line py-2 last:border-0">
                    <p className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-bold">{fmtDate(r.scheduled_date)}</span>
                      <span className="text-muted" dir="ltr">
                        {r.slot_time.slice(0, 5)}
                      </span>
                      <Chip>{brandLabel(r.brand)}</Chip>
                      <Chip>{platformLabel(r.platform)}</Chip>
                      <ScheduleStatus s={r.status} />
                    </p>
                    <p className="mt-0.5 text-sm leading-relaxed">
                      {series}
                      {ep ? ` — حلقة ${ep}` : ''}
                      {r.caption ? <span className="text-muted"> · {r.caption}</span> : null}
                    </p>
                  </li>
                )
              })}
            </ul>
          </Card>
        ))}

      {tab === 'published' &&
        (data.publications.length === 0 ? (
          <EmptyState text="لسه مفيش حاجة اتنشرت واتسجلت — أي نشر فعلي بيتم بيتسجل هنا بوقته ومنصته ورابطه." />
        ) : (
          <Card>
            <ul>
              {data.publications.map((p) => (
                <li key={p.id} className="border-b border-line py-2 last:border-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-bold">{fmtDate(p.published_at)}</span>
                    <Chip>{brandLabel(p.brand)}</Chip>
                    <Chip>{platformLabel(p.platform)}</Chip>
                    {p.post_url ? (
                      <a className="text-primary underline" href={p.post_url} target="_blank" rel="noreferrer">
                        رابط المنشور
                      </a>
                    ) : null}
                  </p>
                  <p className="mt-0.5 text-sm leading-relaxed">
                    {p.series ?? '—'}
                    {p.episode_no ? ` — حلقة ${p.episode_no}` : ''}
                    {p.caption ? <span className="text-muted"> · {p.caption}</span> : null}
                  </p>
                </li>
              ))}
            </ul>
          </Card>
        ))}

      {tab === 'stock' &&
        (data.videos.length === 0 ? (
          <EmptyState text="لسه مفيش فيديوهات معتمدة مسجلة — أي فيديو معتمد يوصل بيتسجل هنا بسلسلته وحلقته وحالة غلافه." />
        ) : (
          <Card>
            <ul>
              {data.videos.map((v) => (
                <li key={v.id} className="border-b border-line py-2 last:border-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-bold">{v.title}</span>
                    <Chip>{brandLabel(v.brand)}</Chip>
                    <VideoStatus s={v.status} />
                    {v.cover_status === 'ok' ? <Chip tone="ok">الغلاف تمام</Chip> : <Chip tone="warn">الغلاف لسه</Chip>}
                  </p>
                  <p className="mt-0.5 text-sm leading-relaxed text-muted">
                    {v.series} — حلقة {v.episode_no} · وصل {fmtDate(v.received_at)}
                    {v.source ? ` · من ${v.source}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          </Card>
        ))}
    </div>
  )
}
