import { useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  createAndSaveDeviceKeyPair,
  devicePublicInfo,
  importDevicePrivateKeyJwk,
  loadDeviceKeyPair,
  type DevicePublicInfo,
} from '../lib/vault.mjs'
import { unlock } from '../lib/unlock'
import { primeSiteData } from '../lib/data'
import {
  captureAuthRedirect,
  clearSession,
  sendPasswordReset,
  signIn,
  updatePassword,
} from '../lib/live/auth'
import { probeLiveAccess } from '../lib/live/supabase'
import VersionLine from './VersionLine'

/*
 * بوابة الخزنة — مكيّفة من شاشة التفعيل في pgos-app (src/App.tsx).
 * عند الإقلاع: إن وُجدت لقطة مشفرة منشورة (/data/snapshot.enc.json)
 * تُعرض شاشات التفعيل/فك التشفير قبل أي صفحة، وبعد الفتح تُحقن البيانات
 * المفكوكة في كاش data.ts (primeSiteData) فتعمل الصفحات الـ16 كما هي.
 * إن لم توجد لقطة مشفرة (تطوير محلي) تُعرض الصفحات مباشرة كما اليوم.
 */

type Gate =
  | { kind: 'loading' }
  | { kind: 'open' }
  | { kind: 'set-password' }
  | { kind: 'no-key' }
  | { kind: 'no-wrap'; info: DevicePublicInfo | null }
  | { kind: 'error'; message: string }

async function currentDeviceInfo(): Promise<DevicePublicInfo | null> {
  try {
    const pair = await loadDeviceKeyPair()
    if (!pair) return null
    return await devicePublicInfo(pair.publicKey)
  } catch {
    return null
  }
}

/** يحسب حالة البوابة من محاولة فتح واحدة — بلا أي setState داخله. */
async function resolveGate(): Promise<Gate> {
  const result = await unlock()
  if (result.status === 'plain' || result.status === 'ok') {
    if (result.status === 'ok') primeSiteData(result.data)
    return { kind: 'open' }
  }
  // الدخول العادي بحساب المالك (قرار المالك 2026-11-30): جلسة حية صالحة شايفة
  // البيانات بتفتح البوابة من غير مفتاح جهاز — اللقطة المشفرة ملاذ أخير بس.
  if (await probeLiveAccess()) return { kind: 'open' }
  if (result.status === 'no-key') return { kind: 'no-key' }
  if (result.status === 'no-wrap') {
    return { kind: 'no-wrap', info: await currentDeviceInfo() }
  }
  return { kind: 'error', message: result.message }
}

function ActivationCodeBox({ info }: { info: DevicePublicInfo }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(info.pub)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      /* النسخ اليدوي من الصندوق متاح دايمًا */
    }
  }
  return (
    <div className="w-full rounded-2xl border border-border bg-card p-4 text-start shadow-sm">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-sm font-bold">كود تفعيل الجهاز</p>
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1 rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-white transition active:scale-95"
        >
          {copied ? 'اتنسخ ✓' : '📋 نسخ الكود'}
        </button>
      </div>
      <p
        dir="ltr"
        className="rounded-lg bg-soft p-2.5 font-mono text-[11px] leading-relaxed break-all text-muted select-all"
      >
        {info.pub}
      </p>
      <p className="mt-2 text-xs text-muted">
        بصمة الجهاز:{' '}
        <span dir="ltr" className="font-mono font-semibold">
          {info.fp}
        </span>
      </p>
    </div>
  )
}

/** نموذج الدخول العادي بحساب المالك — الطريق الأساسي لدخول الموقع (قرار المالك 2026-11-30). */
function LoginForm({ onOpen }: { onOpen: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const submit = async () => {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await signIn(email, password)
      if (await probeLiveAccess()) {
        onOpen()
        return
      }
      clearSession()
      setError('الحساب ده مش حساب المالك — بيانات الشركة مش بتظهر غير لحساب المالك.')
    } catch (e) {
      const msg = e instanceof Error ? e.message : ''
      if (msg.includes('Invalid login credentials'))
        setError('الإيميل أو كلمة السر غلط — راجعهم وجرّب تاني.')
      else if (msg.includes('Email not confirmed'))
        setError('الحساب لسه مش مؤكَّد — افتح إيميل التأكيد الأول.')
      else setError('تعذّر تسجيل الدخول دلوقتي — اتأكد من الاتصال وجرّب تاني.')
    } finally {
      setBusy(false)
    }
  }

  const reset = async () => {
    if (!email.trim()) {
      setError('اكتب إيميلك الأول وبعدين دوس «نسيت كلمة السر».')
      return
    }
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await sendPasswordReset(email)
      setNotice('اتبعت لك إيميل تعيين كلمة السر — افتحه ودوس الرابط اللي فيه، وهترجع هنا تعيّن كلمة سر جديدة بنفسك.')
    } catch {
      setError('تعذّر إرسال إيميل التعيين دلوقتي — جرّب تاني بعد دقيقة.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="w-full rounded-2xl border border-border bg-card p-4 text-start shadow-sm">
      <p className="text-sm font-bold">تسجيل الدخول بحسابك</p>
      <div className="mt-3 space-y-2.5">
        <input
          type="email"
          dir="ltr"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="email@example.com"
          autoComplete="email"
          className="w-full rounded-xl border border-border bg-card p-3 text-sm outline-none focus:ring-2 focus:ring-primary"
        />
        <input
          type="password"
          dir="ltr"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="••••••••"
          autoComplete="current-password"
          className="w-full rounded-xl border border-border bg-card p-3 text-sm outline-none focus:ring-2 focus:ring-primary"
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
        onClick={() => void submit()}
        disabled={busy || !email.trim() || !password}
        className="mt-4 w-full rounded-full bg-primary py-3 font-bold text-white shadow transition active:scale-[0.98] disabled:opacity-60"
      >
        {busy ? 'بنسجّل الدخول…' : 'دخول'}
      </button>
      <button
        type="button"
        onClick={() => void reset()}
        disabled={busy}
        className="mt-2 w-full py-1.5 text-sm font-semibold text-muted transition active:scale-[0.98] disabled:opacity-60"
      >
        نسيت كلمة السر؟ ابعت لي إيميل تعيين
      </button>
    </div>
  )
}

/** تعيين كلمة سر جديدة بعد رابط الاسترداد — الجلسة موجودة من الرابط نفسه. */
function SetPasswordForm({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    if (pw.length < 8) {
      setError('كلمة السر لازم 8 حروف أو أرقام على الأقل.')
      return
    }
    if (pw !== pw2) {
      setError('كلمتا السر مش متطابقين — راجعهم وجرّب تاني.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await updatePassword(pw)
      onDone()
    } catch {
      setError('تعذّر تعيين كلمة السر — ممكن الرابط يكون انتهى؛ اطلب إيميل تعيين جديد من شاشة الدخول.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="w-full rounded-2xl border border-border bg-card p-4 text-start shadow-sm">
      <p className="text-sm font-bold">تعيين كلمة سر جديدة</p>
      <div className="mt-3 space-y-2.5">
        <input
          type="password"
          dir="ltr"
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          placeholder="كلمة السر الجديدة"
          autoComplete="new-password"
          className="w-full rounded-xl border border-border bg-card p-3 text-sm outline-none focus:ring-2 focus:ring-primary"
        />
        <input
          type="password"
          dir="ltr"
          value={pw2}
          onChange={(e) => setPw2(e.target.value)}
          placeholder="تأكيد كلمة السر"
          autoComplete="new-password"
          className="w-full rounded-xl border border-border bg-card p-3 text-sm outline-none focus:ring-2 focus:ring-primary"
        />
      </div>
      {error && (
        <p className="mt-3 rounded-xl border border-bad/40 bg-bad/10 px-3 py-2.5 text-center text-sm font-medium text-bad">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => void submit()}
        disabled={busy || !pw || !pw2}
        className="mt-4 w-full rounded-full bg-primary py-3 font-bold text-white shadow transition active:scale-[0.98] disabled:opacity-60"
      >
        {busy ? 'بنتعيّن…' : 'تعيين كلمة السر ودخول'}
      </button>
    </div>
  )
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col items-center justify-center px-5 py-10">
      {children}
    </div>
  )
}

export default function VaultGate({ children }: { children: ReactNode }) {
  const [gate, setGate] = useState<Gate>({ kind: 'loading' })
  const [busy, setBusy] = useState(false)
  const [createdInfo, setCreatedInfo] = useState<DevicePublicInfo | null>(null)
  const [gateError, setGateError] = useState<string | null>(null)
  const [showRestore, setShowRestore] = useState(false)
  const [showDevice, setShowDevice] = useState(false)
  const [jwkText, setJwkText] = useState('')

  useEffect(() => {
    let alive = true
    void (async () => {
      // رابط إيميل (تعيين/استرداد كلمة سر) بيحمل جلسة في الهاش — نلتقطها الأول،
      // والاسترداد بيوقف على شاشة التعيين قبل أي حاجة تانية.
      const redirectType = await captureAuthRedirect()
      if (!alive) return
      if (redirectType === 'recovery' || redirectType === 'invite') {
        setGate({ kind: 'set-password' })
        return
      }
      const g = await resolveGate()
      if (alive) setGate(g)
    })()
    return () => {
      alive = false
    }
  }, [])

  const retry = useCallback(() => {
    setGate({ kind: 'loading' })
    void resolveGate().then(setGate)
  }, [])

  const activate = async () => {
    setBusy(true)
    setGateError(null)
    try {
      const pair = await createAndSaveDeviceKeyPair()
      setCreatedInfo(await devicePublicInfo(pair.publicKey))
    } catch {
      setGateError('تعذّر إنشاء مفتاح الجهاز على المتصفح ده — جرّب متصفح أحدث.')
    } finally {
      setBusy(false)
    }
  }

  const restore = async () => {
    setBusy(true)
    setGateError(null)
    try {
      const jwk = JSON.parse(jwkText.trim()) as JsonWebKey
      await importDevicePrivateKeyJwk(jwk)
      setGate({ kind: 'loading' })
      setGate(await resolveGate())
    } catch {
      setGateError('المفتاح اللي لزقته مش صالح — اتأكد إنه JWK كامل وجرّب تاني.')
    } finally {
      setBusy(false)
    }
  }

  if (gate.kind === 'open') return <>{children}</>

  // ----- تحميل -----
  if (gate.kind === 'loading') {
    return (
      <Shell>
        <img src="/otto.png" alt="أوتو" className="h-28 w-28 animate-pulse object-contain" />
        <p className="mt-4 font-bold">PGOS — نظام إدارة شركة 3A Automation</p>
        <p className="mt-1 text-sm text-muted">بنفتح اللقطة المشفرة…</p>
        {/* سطر الإصدار على السبلاش — قاعدة مالك ملزمة 2026-11-25 */}
        <VersionLine className="mt-3 text-xs font-bold text-primary" />
      </Shell>
    )
  }

  // ----- خطأ -----
  if (gate.kind === 'error') {
    return (
      <Shell>
        <img src="/otto.png" alt="أوتو" className="h-24 w-24 object-contain" />
        <div className="mt-5 w-full rounded-2xl border border-bad/40 bg-bad/10 p-4 text-center">
          <p className="font-bold text-bad">حصلت مشكلة في فتح اللقطة</p>
          <p className="mt-1 text-sm leading-relaxed text-bad">{gate.message}</p>
        </div>
        <button
          type="button"
          onClick={retry}
          className="mt-4 rounded-full bg-primary px-5 py-2.5 font-semibold text-white shadow transition active:scale-95"
        >
          ↻ إعادة المحاولة
        </button>
        <div className="mt-6 w-full">
          <LoginForm onOpen={() => setGate({ kind: 'open' })} />
        </div>
      </Shell>
    )
  }

  // ----- تعيين كلمة سر (من رابط إيميل الاسترداد/الدعوة) -----
  if (gate.kind === 'set-password') {
    return (
      <Shell>
        <img src="/otto.png" alt="أوتو — ماسكوت 3A Automation" className="h-28 w-28 object-contain" />
        <h1 className="mt-4 text-center text-xl font-bold">
          PGOS — نظام إدارة شركة 3A Automation
        </h1>
        <VersionLine className="mt-2 text-center text-xs font-bold text-primary" />
        <p className="mt-2 max-w-sm text-center text-sm leading-relaxed text-muted">
          وصلت من رابط الإيميل — عيّن كلمة سر جديدة لحسابك وبعدها هتدخل على طول.
        </p>
        <div className="mt-6 w-full">
          <SetPasswordForm
            onDone={() => {
              setGate({ kind: 'loading' })
              void resolveGate().then(setGate)
            }}
          />
        </div>
      </Shell>
    )
  }

  // ----- لا مفتاح: الدخول العادي أولًا، والتفعيل المحلي بديل مطوي -----
  if (gate.kind === 'no-key') {
    return (
      <Shell>
        <img
          src="/otto.png"
          alt="أوتو — ماسكوت 3A Automation"
          className="h-28 w-28 object-contain"
        />
        <h1 className="mt-4 text-center text-xl font-bold">
          PGOS — نظام إدارة شركة 3A Automation
        </h1>
        {/* سطر الإصدار على شاشة التفعيل — قاعدة مالك ملزمة 2026-11-25 */}
        <VersionLine className="mt-2 text-center text-xs font-bold text-primary" />
        <p className="mt-2 max-w-sm text-center text-sm leading-relaxed text-muted">
          سجّل دخولك بحسابك علشان تشوف بيانات الشركة حية من قاعدة البيانات — بيانات
          الشركة مش بتظهر غير لحساب المالك.
        </p>

        <div className="mt-6 w-full">
          <LoginForm onOpen={() => setGate({ kind: 'open' })} />
        </div>

        {gateError && (
          <p className="mt-4 w-full rounded-xl border border-bad/40 bg-bad/10 px-3 py-2.5 text-center text-sm font-medium text-bad">
            {gateError}
          </p>
        )}

        <button
          type="button"
          onClick={() => setShowDevice((s) => !s)}
          className="mt-8 flex w-full items-center justify-center gap-1.5 border-t border-border pt-4 text-sm font-semibold text-muted"
        >
          🔐 أو افتح بلقطة هذا الجهاز المشفرة {showDevice ? '▴' : '▾'}
        </button>
        {showDevice && (
          <>
            <p className="mt-3 max-w-sm text-center text-sm leading-relaxed text-muted">
              اللقطة المشفرة بتتفك هنا على جهازك بس بمفتاح محلي — بديل احتياطي لو
              الدخول الحي مش متاح.
            </p>
        {!createdInfo ? (
          <button
            type="button"
            onClick={() => void activate()}
            disabled={busy}
            className="mt-6 rounded-full bg-primary px-6 py-3 font-bold text-white shadow-lg transition active:scale-95 disabled:opacity-60"
          >
            📱 {busy ? 'بنجهّز المفتاح…' : 'تفعيل هذا الجهاز'}
          </button>
        ) : (
          <div className="mt-6 flex w-full flex-col items-center gap-3">
            <ActivationCodeBox info={createdInfo} />
            <p className="max-w-sm text-center text-sm leading-relaxed">
              ابعت الكود ده لأي وكيل في الشات — بعد إعادة توليد اللقطة المشفرة
              (npm run data:encrypt) الموقع هيفتح هنا لوحده.
            </p>
            <button
              type="button"
              onClick={retry}
              className="rounded-full bg-primary-d px-5 py-2.5 font-semibold text-white transition active:scale-95"
            >
              ↻ تحديث
            </button>
          </div>
        )}

        {/* استعادة بمفتاح JWK */}
        <div className="mt-8 w-full border-t border-border pt-4">
          <button
            type="button"
            onClick={() => setShowRestore((s) => !s)}
            className="flex w-full items-center justify-center gap-1.5 text-sm font-semibold text-muted"
          >
            🔑 استعادة جهاز بمفتاح JWK {showRestore ? '▴' : '▾'}
          </button>
          {showRestore && (
            <div className="mt-3 space-y-2.5">
              <p className="text-xs leading-relaxed text-muted">
                تحذير: المفتاح الخاص سرّ — يُستخدم على جهازك فقط ولا يُرسَل لأي خادم أبدًا.
              </p>
              <textarea
                value={jwkText}
                onChange={(e) => setJwkText(e.target.value)}
                placeholder="الصق مفتاح JWK الخاص هنا…"
                rows={4}
                dir="ltr"
                className="w-full rounded-xl border border-border bg-card p-3 font-mono text-xs outline-none focus:ring-2 focus:ring-primary"
              />
              <button
                type="button"
                onClick={() => void restore()}
                disabled={busy || !jwkText.trim()}
                className="w-full rounded-full bg-card py-2.5 font-semibold text-primary ring-1 ring-primary transition active:scale-[0.98] disabled:opacity-50"
              >
                استيراد المفتاح وفتح الموقع
              </button>
            </div>
          )}
        </div>
          </>
        )}
      </Shell>
    )
  }

  // ----- مفتاح موجود لكن اللقطة مش مغلّفة له -----
  return (
    <Shell>
      <img src="/otto.png" alt="أوتو" className="h-28 w-28 object-contain" />
      <h1 className="mt-4 text-center text-xl font-bold">🔒 سجّل دخولك بحسابك</h1>
      <p className="mt-2 max-w-sm text-center text-sm leading-relaxed text-muted">
        الدخول العادي بحساب المالك بيفتح الموقع بالبيانات الحية. اللقطة المشفرة على
        الجهاز ده لسه مش مغلّفة لمفتاحه — دي بديل احتياطي بس.
      </p>
      <div className="mt-6 w-full">
        <LoginForm onOpen={() => setGate({ kind: 'open' })} />
      </div>
      {gate.info && (
        <div className="mt-5 w-full">
          <ActivationCodeBox info={gate.info} />
        </div>
      )}
      <button
        type="button"
        onClick={retry}
        className="mt-5 rounded-full bg-primary px-5 py-2.5 font-semibold text-white shadow transition active:scale-95"
      >
        ↻ إعادة المحاولة
      </button>
    </Shell>
  )
}
