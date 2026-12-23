import { NextResponse, type NextRequest } from "next/server"

import { createSupabaseAdminClient } from "@euaggelion/auth/server"

import { BASE_PATH, jsonError } from "@/lib/server/http"
import { supabaseReminderStore } from "@/lib/server/reminder-store"
import { runReminders } from "@/lib/server/reminders"
import { settlePendingDays } from "@/lib/server/settlement"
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
 * Tarefas periódicas da Leitura Bíblica, chamadas pelo cron do Worker (a cada 15 min, ver
 * `worker.ts`) com `Authorization: Bearer CRON_SECRET`; sem o segredo, nada acontece:
 * 1. apura o dia de ontem de quem tem saldo (dia de leitura sem leitura: -1 lepto);
 * 2. envia os lembretes cujo horário chegou.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret) return jsonError(503, "Cron não configurado.")
  if (!sameSecret(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) return jsonError(401, "Não autorizado.")

  const days = await settlePendingDays(createSupabaseAdminClient()).catch((error: unknown) => ({ error: String(error) }))
  const vapid = vapidConfig()
  const reminders = vapid
    ? await runReminders(
        supabaseReminderStore(),
        (subscription, message) => sendPush(subscription, message, vapid, { topic: message.tag, ttl: 4 * 3600 }),
        { basePath: BASE_PATH },
      ).catch((error: unknown) => ({ error: String(error) }))
    : { skipped: "VAPID não configurado" }
  return NextResponse.json({ days, reminders }, { headers: { "Cache-Control": "no-store" } })
}
