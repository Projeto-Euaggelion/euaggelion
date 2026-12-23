import "server-only"

import type { VapidConfig } from "./web-push"

/** Chaves VAPID do Worker: pública e contato em `vars`, privada como segredo. */
export function vapidConfig(): VapidConfig | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim()
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim()
  if (!publicKey || !privateKey) return null
  return { publicKey, privateKey, subject: process.env.VAPID_SUBJECT?.trim() || "https://leiturabiblica.euaggelion.com.br" }
}
