import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { BASE_PATH, jsonError } from "@/lib/server/http"
import { endpointSchema, pushRequest } from "@/lib/server/push-routes"
import { vapidConfig } from "@/lib/server/vapid"
import { sendPush } from "@/lib/server/web-push"

/** Envia um aviso de teste para este aparelho (só para uma assinatura da própria conta). */
export async function POST(request: NextRequest) {
  const ctx = await pushRequest(request, z.object({ endpoint: endpointSchema }))
  if ("error" in ctx) return ctx.error
  const vapid = vapidConfig()
  if (!vapid) return jsonError(503, "Lembretes não configurados.")
  const { data: subscription } = await ctx.supabase
    .from("planner_push_subscriptions")
    .select("endpoint, p256dh, auth")
    .eq("endpoint", ctx.body.endpoint)
    .maybeSingle()
  if (!subscription) return jsonError(404, "Ative os lembretes neste aparelho primeiro.")

  const result = await sendPush(
    subscription,
    {
      title: "Lembretes ativados",
      body: "É assim que o aviso da leitura do dia vai aparecer.",
      url: `${BASE_PATH}/`,
      tag: "teste",
    },
    vapid,
    { ttl: 600, urgency: "high" },
  ).catch(() => null)
  if (!result?.ok) {
    if (result?.gone) await ctx.supabase.from("planner_push_subscriptions").delete().eq("endpoint", subscription.endpoint)
    return jsonError(502, "O serviço de notificações do navegador recusou o envio.")
  }
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } })
}
