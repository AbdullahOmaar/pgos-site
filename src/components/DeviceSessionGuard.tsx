import { useEffect, useRef } from 'react'
import { devicePublicInfo, loadDeviceKeyPair } from '../lib/vault.mjs'
import { clearSession } from '../lib/live/auth'
import { recordDeviceOpen } from '../lib/live/devices'
import { useOsData } from '../lib/live/provider'

/*
 * حارس جلسة الجهاز (3A-418 م4): يشتغل مرة واحدة بعد تحميل البيانات الحية.
 * - لو بصمة مفتاح الجهاز المحلي مطابقة لجهاز ملغي في السجل → يمسح الجلسة
 *   ويعيد التحميل (خروج إجباري — الجهاز الملغي ما يفتحش تاني من المسار الحي).
 * - وإلا يسجّل فتحة المقر في سجل التدقيق (مرة واحدة لكل تحميل صفحة).
 * بلا مفتاح محلي (جهاز دخول عادي) أو بلا بيانات حيّة: لا يعمل شيئًا بصمت.
 * أي فشل هنا لا يوقف التطبيق أبدًا.
 */
let done = false

export default function DeviceSessionGuard() {
  const state = useOsData()
  const data = state.phase === 'ready' ? state.data : null
  const ran = useRef(false)

  useEffect(() => {
    if (done || ran.current || !data || data.source !== 'live' || !data.devices) return
    ran.current = true
    done = true
    void (async () => {
      try {
        const pair = await loadDeviceKeyPair()
        if (!pair) return
        const info = await devicePublicInfo(pair.publicKey)
        const dev = data.devices?.find((d) => d.fingerprint === info.fp)
        if (!dev) return
        if (dev.revoked) {
          clearSession()
          window.location.reload()
          return
        }
        await recordDeviceOpen(dev.id, 'app').catch(() => undefined)
      } catch {
        /* فشل التدقيق/الفحص لا يوقف التطبيق أبدًا */
      }
    })()
  }, [data])

  return null
}
