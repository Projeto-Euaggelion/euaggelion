import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { endpointSchema, pushRequest, shortTime } from "@/lib/server/push-routes"

/** Como está o lembrete deste aparelho na conta (POST: o endpoint não vai na URL). */
export async function POST(request: NextRequest) {
  const ctx = await pushRequest(request, z.object({ endpoint: endpointSchema }))
  if ("error" in ctx) return ctx.error
  const { data } = await ctx.supabase
    .from("planner_push_subscriptions")
    .select("remind_at, enabled, time_zone")
    .eq("endpoint", ctx.body.endpoint)
    .maybeSingle()
  return NextResponse.json(
    data
      ? { subscribed: true, remindAt: shortTime(data.remind_at), enabled: data.enabled, timeZone: data.time_zone }
      : { subscribed: false },
    { headers: { "Cache-Control": "no-store" } },
  )
}
