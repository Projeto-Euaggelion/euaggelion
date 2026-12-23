import { NextResponse, type NextRequest } from "next/server"

import { BASE_PATH, jsonError } from "@/lib/server/http"
import { supabaseReminderStore } from "@/lib/server/reminder-store"
import { runReminders } from "@/lib/server/reminders"
import { vapidConfig } from "@/lib/server/vapid"
import { sendPush } from "@/lib/server/web-push"

/** Compara sem atalho (o tempo não revela quantos caracteres conferem). */
function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let index = 0; index < a.length; index += 1) diff |= a.charCodeAt(index) ^ b.charCodeAt(index)
  return diff === 0
}

/**
 * Lembretes do dia. Chamado pelo cron do Worker (a cada 15 min, ver `worker.ts`) com
 * `Authorization: Bearer CRON_SECRET`; sem o segredo, nada acontece.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim()
  const vapid = vapidConfig()
  if (!secret || !vapid) return jsonError(503, "Lembretes não configurados.")
  if (!sameSecret(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) return jsonError(401, "Não autorizado.")

  const report = await runReminders(
    supabaseReminderStore(),
    (subscription, message) => sendPush(subscription, message, vapid, { topic: message.tag, ttl: 4 * 3600 }),
    { basePath: BASE_PATH },
  )
  return NextResponse.json(report, { headers: { "Cache-Control": "no-store" } })
}
