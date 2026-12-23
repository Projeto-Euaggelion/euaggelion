import { BASE_PATH } from "./links"

/*
 * Lembretes push no aparelho (fase 3, só com conta). O navegador cria a assinatura Web Push com a
 * chave pública VAPID do servidor; a assinatura, o fuso e o horário vão para a conta
 * (/api/push/*). Quem decide se há leitura pendente e envia o aviso é o servidor (cron).
 */

export type PushSupport = "ok" | "unsupported" | "needs-install" | "denied"

export interface ReminderState {
  remindAt: string
  enabled: boolean
}

export class PushError extends Error {}

export const DEFAULT_REMINDER_TIME = "07:00"

function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
}

function isStandalone(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true
}

/** O que este navegador permite. No iPhone/iPad, push só funciona com o app instalado na Tela de Início. */
export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported"
  const capable = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window
  if (isIos() && !isStandalone()) return "needs-install"
  if (!capable) return "unsupported"
  if (Notification.permission === "denied") return "denied"
  return "ok"
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration(`${BASE_PATH}/`)
  if (existing) return existing
  // Em dev o service worker não é registrado sozinho (ver service-worker.tsx)
  return navigator.serviceWorker.register(`${BASE_PATH}/sw.js`, { scope: `${BASE_PATH}/` })
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() === "unsupported" || pushSupport() === "needs-install") return null
  const existing = await navigator.serviceWorker.getRegistration(`${BASE_PATH}/`)
  return (await existing?.pushManager.getSubscription()) ?? null
}

async function post<T>(path: string, body: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${BASE_PATH}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
      cache: "no-store",
    })
  } catch {
    throw new PushError("Sem conexão. Tente de novo quando estiver online.")
  }
  const json = (await response.json().catch(() => ({}))) as T & { error?: string }
  if (!response.ok) throw new PushError(json.error ?? "Não foi possível falar com o servidor.")
  return json
}

function keysOf(subscription: PushSubscription) {
  const json = subscription.toJSON()
  return { endpoint: subscription.endpoint, keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" } }
}

function deviceTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

/** Situação do lembrete deste aparelho na conta (`null` = desligado). */
export async function reminderStatus(): Promise<ReminderState | null> {
  const subscription = await currentSubscription()
  if (!subscription) return null
  const status = await post<{ subscribed: boolean } & Partial<ReminderState>>("/api/push/status", {
    endpoint: subscription.endpoint,
  })
  if (!status.subscribed) return null
  return { remindAt: status.remindAt ?? DEFAULT_REMINDER_TIME, enabled: status.enabled ?? true }
}

/** Pede a permissão, cria a assinatura e a grava na conta. */
export async function enableReminders(remindAt: string): Promise<ReminderState> {
  const permission = await Notification.requestPermission()
  if (permission !== "granted") throw new PushError("Sem permissão para notificações. Libere nas configurações do navegador.")
  const { publicKey } = await fetch(`${BASE_PATH}/api/push/key`, { cache: "no-store" })
    .then((response) => response.json() as Promise<{ publicKey: string | null }>)
    .catch(() => ({ publicKey: null }))
  if (!publicKey) throw new PushError("Os lembretes ainda não estão disponíveis.")
  const reg = await registration()
  await navigator.serviceWorker.ready
  let subscription = await reg.pushManager.getSubscription()
  if (subscription && !sameKey(subscription, publicKey)) {
    await subscription.unsubscribe()
    subscription = null
  }
  subscription ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey })
  return post<ReminderState>("/api/push/subscribe", {
    ...keysOf(subscription),
    timeZone: deviceTimeZone(),
    remindAt,
    enabled: true,
  })
}

function sameKey(subscription: PushSubscription, publicKey: string): boolean {
  const key = subscription.options.applicationServerKey
  if (!key) return false
  const bytes = new Uint8Array(key)
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") === publicKey
}

/** Muda o horário (e o fuso, se a pessoa viajou). */
export async function updateReminderTime(remindAt: string): Promise<ReminderState> {
  const subscription = await currentSubscription()
  if (!subscription) throw new PushError("Ative os lembretes neste aparelho primeiro.")
  return post<ReminderState>("/api/push/subscribe", { ...keysOf(subscription), timeZone: deviceTimeZone(), remindAt })
}

/** Desliga neste aparelho: apaga da conta e cancela a assinatura do navegador. */
export async function disableReminders(): Promise<void> {
  const subscription = await currentSubscription()
  if (!subscription) return
  await post("/api/push/unsubscribe", { endpoint: subscription.endpoint }).catch(() => {})
  await subscription.unsubscribe()
}

/** Ao sair da conta: cancela a assinatura do navegador (o servidor a apaga no próximo envio). */
export async function forgetPushSubscription(): Promise<void> {
  const subscription = await currentSubscription().catch(() => null)
  await subscription?.unsubscribe().catch(() => {})
}

export async function sendTestReminder(): Promise<void> {
  const subscription = await currentSubscription()
  if (!subscription) throw new PushError("Ative os lembretes neste aparelho primeiro.")
  await post("/api/push/test", { endpoint: subscription.endpoint })
}
