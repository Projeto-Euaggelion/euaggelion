import { NextResponse } from "next/server"

import { vapidConfig } from "@/lib/server/vapid"

/** Chave pública VAPID (para `pushManager.subscribe`). */
export function GET() {
  const vapid = vapidConfig()
  return NextResponse.json({ publicKey: vapid?.publicKey ?? null }, { headers: { "Cache-Control": "no-store" } })
}
