import { authHeaders } from './auth'
import type { LiveDevice, LiveDeviceAccessLog } from './types'

/*
 * عميل RPCs الأجهزة (3A-418 — مهاجرة 20261201000016): التسجيل/الإلغاء/التدقيق
 * عبر دوال SECURITY DEFINER ببوابة مالك — نفس نمط دوال الأفعال الأربع.
 * لا كتابة جدول مباشرة من المتصفح أبدًا؛ أي خطأ يتحول لرسالة عربية مهذبة
 * (بلا نص خام من الخادم في الواجهة).
 */

function rpcBase(): { base: string; key: string } {
  const base = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (!base || !key) throw new Error('live-not-configured')
  return { base, key }
}

async function callRpc<T>(fn: string, params: Record<string, unknown>): Promise<T> {
  const { base } = rpcBase()
  const res = await fetch(`${base}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(params),
  })
  if (!res.ok) {
    let code = ''
    try {
      const j = (await res.json()) as { code?: string; message?: string }
      code = j.code ?? ''
    } catch {
      /* خلّي الرسالة الافتراضية */
    }
    if (code === '42501' || res.status === 401)
      throw new Error('not-owner')
    if (code === '23505')
      throw new Error('already-registered')
    if (code === 'P0002')
      throw new Error('not-found')
    throw new Error(`rpc-failed-${res.status}`)
  }
  return (await res.json()) as T
}

/** يحوّل كود الخطأ الداخلي لرسالة عربية مهذبة للواجهة. */
export function deviceErrorMessage(e: unknown): string {
  const msg = e instanceof Error ? e.message : ''
  if (msg === 'live-not-configured')
    return 'المسار الحي مش مهيأ على المتصفح ده — سجّل الدخول من جهاز مفعّل.'
  if (msg === 'not-owner')
    return 'الإجراء ده للمالك بس — سجّل دخولك بحساب المالك.'
  if (msg === 'already-registered')
    return 'الجهاز ده متسجل أصلًا (نفس البصمة) — مش محتاج تسجيل تاني.'
  if (msg === 'not-found')
    return 'الجهاز مش موجود في السجل — ممكن يكون اتحذف؛ حدّث الصفحة وجرّب تاني.'
  return 'تعذّر تنفيذ الإجراء دلوقتي — اتأكد من الاتصال وجرّب تاني.'
}

export async function registerDevice(input: {
  id: string
  publicKey: string
  fingerprint: string
  deviceName: string
}): Promise<LiveDevice> {
  return callRpc<LiveDevice>('pgos_register_device', {
    p_id: input.id,
    p_public_key: input.publicKey,
    p_fingerprint: input.fingerprint,
    p_device_name: input.deviceName,
  })
}

export async function revokeDevice(deviceId: string): Promise<LiveDevice> {
  return callRpc<LiveDevice>('pgos_revoke_device', { p_device_id: deviceId })
}

export async function recordDeviceOpen(
  deviceId: string,
  surface: string,
): Promise<LiveDeviceAccessLog> {
  return callRpc<LiveDeviceAccessLog>('pgos_record_device_open', {
    p_device_id: deviceId,
    p_surface: surface,
  })
}
