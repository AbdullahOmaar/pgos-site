import { useEffect, useState } from 'react'
import { Card, Chip, EmptyState, ErrorState, LoadingState, PageTitle } from '../components/ui'
import { fmtDate } from '../lib/data'
import { useOsData } from '../lib/live/provider'
import type { LiveDevice } from '../lib/live/types'
import { b64uDecode, devicePublicInfo, fingerprintOf, loadDeviceKeyPair } from '../lib/vault.mjs'
import { clearSession } from '../lib/live/auth'
import {
  deviceErrorMessage,
  registerDevice,
  revokeDevice,
} from '../lib/live/devices'

/*
 * صفحة «الأجهزة» — سجل إدارة الأجهزة المتعددة (3A-418 MVP — قرار مدير #274):
 * سجل الأجهزة من pgos_devices (حي بس — اللقطة لا تحمله) + تسجيل جهاز جديد
 * (كود تفعيل من شاشة الجهاز الجديد) + إلغاء جهاز + سجل تدقيق الفتح.
 * العرض المحدود (m5) مؤجل بقرار مدير — permission_level تُخزَّن بس بلا إنفاذ،
 * وكل الأجهزة في MVP عرض كامل. حدّ الإلغاء موثق في الواجهة: نسخ اللقطة
 * الموزعة سابقًا لا تُسترد.
 */

function newDeviceId(): string {
  try {
    return crypto.randomUUID()
  } catch {
    return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  }
}

function DeviceRow({
  d,
  isCurrent,
  onRevoke,
  busy,
}: {
  d: LiveDevice
  isCurrent: boolean
  onRevoke: (d: LiveDevice) => void
  busy: boolean
}) {
  return (
    <Card>
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-bold">{d.device_name || 'جهاز بلا اسم'}</span>
        {isCurrent && <Chip tone="info">هذا الجهاز</Chip>}
        {d.revoked ? (
          <Chip tone="bad">ملغي</Chip>
        ) : (
          <Chip tone="ok">مفعّل</Chip>
        )}
        {d.permission_level === 'limited' ? (
          <Chip tone="warn">عرض محدود</Chip>
        ) : (
          <Chip tone="muted">عرض كامل</Chip>
        )}
      </p>
      <dl className="mt-2 space-y-1 text-sm leading-relaxed">
        <div>
          <dt className="inline font-semibold">البصمة: </dt>
          <dd className="inline font-mono text-xs" dir="ltr">
            {d.fingerprint || '—'}
          </dd>
        </div>
        <div>
          <dt className="inline font-semibold">المعرّف: </dt>
          <dd className="inline font-mono text-xs" dir="ltr">
            {d.id}
          </dd>
        </div>
        <div>
          <dt className="inline font-semibold">اتفعّل: </dt>
          <dd className="inline">{fmtDate(d.registered_at)}</dd>
        </div>
        <div>
          <dt className="inline font-semibold">آخر فتح: </dt>
          <dd className="inline">{fmtDate(d.last_open_at)}</dd>
        </div>
      </dl>
      {d.permission_level === 'limited' && (
        <p className="mt-2 text-xs leading-relaxed text-muted">
          إنفاذ العرض المحدود في دفعة لاحقة (م5 مؤجلة بقرار مدير #274) — دلوقتي كل
          الأجهزة عرض كامل.
        </p>
      )}
      {!d.revoked && (
        <button
          type="button"
          onClick={() => onRevoke(d)}
          disabled={busy}
          className="mt-3 rounded-full border border-bad/50 px-4 py-2 text-sm font-semibold text-bad transition active:scale-95 disabled:opacity-50"
        >
          إلغاء الجهاز
        </button>
      )}
    </Card>
  )
}

export default function DevicesV2() {
  const state = useOsData()
  const [currentFp, setCurrentFp] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [pubkey, setPubkey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const pair = await loadDeviceKeyPair()
        if (!pair || !alive) return
        const info = await devicePublicInfo(pair.publicKey)
        if (alive) setCurrentFp(info.fp)
      } catch {
        /* بلا مفتاح محلي — الجهاز ده دخول عادي */
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  if (state.phase === 'loading') return <LoadingState />
  if (state.phase === 'error') return <ErrorState message={state.message} />
  const { devices, deviceAccessLog } = state.data
  if (!devices) {
    return (
      <div>
        <PageTitle
          title="الأجهزة"
          sub="سجل الأجهزة المتعددة وصلاحيات الوصول — مين يقدر يفتح المقر ومن أي جهاز."
        />
        <EmptyState text="سجل الأجهزة متاح من المسار الحي بس — سجّل دخول المالك علشان تشوفه. من اللقطة المشفرة السجل مش متاح." />
      </div>
    )
  }

  const nameById = new Map(devices.map((d) => [d.id, d.device_name || d.id]))
  const log = (deviceAccessLog ?? []).slice(0, 20)

  const submitRegister = async () => {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      if (!name.trim()) throw new Error('name-required')
      const raw = b64uDecode(pubkey.trim())
      if (raw.length !== 65) throw new Error('bad-pubkey')
      const fp = await fingerprintOf(raw)
      await registerDevice({
        id: newDeviceId(),
        publicKey: pubkey.trim(),
        fingerprint: fp,
        deviceName: name.trim(),
      })
      setNotice(`اتسجل «${name.trim()}» — اللقطة الجاية هتتولد مغلّفة ليه (بصمة ${fp}).`)
      setName('')
      setPubkey('')
      setTimeout(() => window.location.reload(), 1500)
    } catch (e) {
      const msg = e instanceof Error ? e.message : ''
      if (msg === 'name-required') setError('اكتب اسم للجهاز الأول (مثال: لابتوب المكتب).')
      else if (msg === 'bad-pubkey')
        setError('الكود مش صالح — انسخ كود التفعيل كامل من شاشة الجهاز الجديد.')
      else setError(deviceErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (d: LiveDevice) => {
    const isCurrent = d.fingerprint === currentFp
    const ok = window.confirm(
      `إلغاء «${d.device_name || d.id}»؟\n` +
        'الجهاز مش هيفتح اللقطات الجاية ولا المسار الحي — لكن نسخ اللقطة اللي اتوزعت عليه قبل كده مش هتتسترجع.\n' +
        (isCurrent ? 'الجهاز ده هو اللي انت فاتح منه دلوقتي — إلغاؤه هيطلّعك منه فورًا.' : ''),
    )
    if (!ok) return
    setBusy(true)
    setError(null)
    try {
      await revokeDevice(d.id)
      if (isCurrent) {
        clearSession()
        window.location.reload()
        return
      }
      setNotice(`اتلغى «${d.device_name || d.id}» — اللقطة الجاية هتتولد بلا لفّته.`)
      setTimeout(() => window.location.reload(), 1500)
    } catch (e) {
      setError(deviceErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageTitle
        title="الأجهزة"
        sub="سجل الأجهزة المتعددة وصلاحيات الوصول — مين يقدر يفتح المقر ومن أي جهاز. (3A-418 — MVP)"
      />

      <Card>
        <h2 className="font-bold">إزاي تفعّل جهازًا جديدًا</h2>
        <ol className="mt-2 list-decimal space-y-1 ps-5 text-sm leading-relaxed">
          <li>
            من الجهاز الجديد: افتح شاشة التفعيل (أيقونة القفل 🔐) وانسخ «كود تفعيل الجهاز».
          </li>
          <li>من هنا (جهاز مفعّل): الصق الكود تحت مع اسم للجهاز ودوس «تسجيل الجهاز».</li>
          <li>
            بعد التسجيل، اللقطة الجاية بتتولد مغلّفة للجهاز الجديد — ولّدها من خط
            الأنابيب (npm run devices:sync ثم npm run data:encrypt).
          </li>
        </ol>
      </Card>

      <Card>
        <h2 className="font-bold">تسجيل جهاز جديد</h2>
        <div className="mt-3 space-y-2.5">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="اسم الجهاز (مثال: لابتوب المكتب)"
            className="w-full rounded-xl border border-border bg-card p-3 text-sm outline-none focus:ring-2 focus:ring-primary"
          />
          <textarea
            value={pubkey}
            onChange={(e) => setPubkey(e.target.value)}
            placeholder="الصق كود تفعيل الجهاز هنا (المفتاح العمومي — مش سرّ)"
            rows={3}
            dir="ltr"
            className="w-full rounded-xl border border-border bg-card p-3 font-mono text-xs outline-none focus:ring-2 focus:ring-primary"
          />
        </div>
        {error && (
          <p className="mt-3 rounded-xl border border-bad/40 bg-bad/10 px-3 py-2.5 text-center text-sm font-medium text-bad">
            {error}
          </p>
        )}
        {notice && (
          <p className="mt-3 rounded-xl border border-primary/40 bg-primary/10 px-3 py-2.5 text-center text-sm font-medium text-primary">
            {notice}
          </p>
        )}
        <button
          type="button"
          onClick={() => void submitRegister()}
          disabled={busy || !name.trim() || !pubkey.trim()}
          className="mt-4 w-full rounded-full bg-primary py-3 font-bold text-white shadow transition active:scale-[0.98] disabled:opacity-60"
        >
          {busy ? 'بنسجّل…' : 'تسجيل الجهاز'}
        </button>
      </Card>

      <section className="space-y-3">
        <h2 className="font-bold">
          الأجهزة المسجلة ({devices.filter((d) => !d.revoked).length} مفعّلة ·{' '}
          {devices.filter((d) => d.revoked).length} ملغاة)
        </h2>
        {devices.length === 0 && <EmptyState text="لسه مفيش أجهزة مسجلة." />}
        {devices.map((d) => (
          <DeviceRow
            key={d.id}
            d={d}
            isCurrent={d.fingerprint === currentFp}
            onRevoke={(dev) => void revoke(dev)}
            busy={busy}
          />
        ))}
      </section>

      <Card>
        <h2 className="font-bold">سجل تدقيق الفتح (آخر 20)</h2>
        {!deviceAccessLog ? (
          <p className="mt-2 text-sm leading-relaxed text-muted">
            سجل التدقيق غير متاح من هذا المصدر — بيتسجل من المسار الحي بس.
          </p>
        ) : log.length === 0 ? (
          <p className="mt-2 text-sm leading-relaxed text-muted">
            لسه مفيش فتحات مسجلة — الفتحة الجاية من جهاز مفعّل هتتسجل هنا.
          </p>
        ) : (
          <ul className="mt-2 space-y-1 text-sm leading-relaxed">
            {log.map((r) => (
              <li key={r.id}>
                • <span className="font-semibold">{nameById.get(r.device_id) ?? r.device_id}</span>
                {' — '}
                {fmtDate(r.opened_at)}
                {r.surface ? ` · ${r.surface}` : ''}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <p className="text-xs leading-relaxed text-muted">
        حدّ الإلغاء: إلغاء جهاز بيمنعه من فتح اللقطات الجاية ومن المسار الحي — لكن
        نسخ اللقطة اللي اتوزعت عليه قبل كده مش هتتسترجع. والكود العمومي للجهاز مش
        سرّ؛ المفتاح الخاص بيفضل على جهازه بس ولا يُرسَل لأي خادم أبدًا.
      </p>
    </div>
  )
}
