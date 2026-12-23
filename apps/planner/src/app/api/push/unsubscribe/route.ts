import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { endpointSchema, pushRequest } from "@/lib/server/push-routes"

/** Desliga os lembretes deste aparelho (apaga a assinatura da conta). */
export async function POST(request: NextRequest) {
  const ctx = await pushRequest(request, z.object({ endpoint: endpointSchema }))
  if ("error" in ctx) return ctx.error
  await ctx.supabase.from("planner_push_subscriptions").delete().eq("endpoint", ctx.body.endpoint)
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } })
}
