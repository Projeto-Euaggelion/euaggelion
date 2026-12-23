import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { jsonError } from "@/lib/server/http"
import { endpointSchema, pushRequest, shortTime } from "@/lib/server/push-routes"

const schema = z.object({
  endpoint: endpointSchema,
  keys: z.object({ p256dh: z.string().max(100), auth: z.string().max(40) }),
  timeZone: z.string().min(1).max(64).optional(),
  remindAt: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  enabled: z.boolean().optional(),
  replaces: endpointSchema.optional(),
})

/** Ativa (ou ajusta) os lembretes deste aparelho. */
export async function POST(request: NextRequest) {
  const ctx = await pushRequest(request, schema)
  if ("error" in ctx) return ctx.error
  const { supabase, body } = ctx
  const { data, error } = await supabase.rpc("planner_push_subscribe", {
    p_endpoint: body.endpoint,
    p_p256dh: body.keys.p256dh,
    p_auth: body.keys.auth,
    p_time_zone: body.timeZone,
    p_remind_at: body.remindAt,
    p_enabled: body.enabled,
    p_user_agent: request.headers.get("user-agent")?.slice(0, 300),
    p_replaces: body.replaces,
  })
  if (error || !data) {
    if (error?.code === "22023") return jsonError(400, "Fuso horário desconhecido.")
    if (error?.code === "23514") return jsonError(400, "Assinatura de push inválida.")
    return jsonError(500, "Não foi possível ativar os lembretes.")
  }
  return NextResponse.json(
    { remindAt: shortTime(data.remind_at), enabled: data.enabled, timeZone: data.time_zone },
    { headers: { "Cache-Control": "no-store" } },
  )
}
