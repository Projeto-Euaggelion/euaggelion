import { NextResponse, type NextRequest } from "next/server"

import { createSupabaseServerClient } from "@euaggelion/auth/server"

import { isSameOrigin, plannerUrl } from "@/lib/server/http"

/**
 * Sair: encerra a sessão (em todo o Euaggelion, que compartilha o cookie). Os planos continuam
 * neste aparelho, sem sincronizar.
 */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return new NextResponse(null, { status: 403 })
  const supabase = await createSupabaseServerClient()
  await supabase.auth.signOut()
  const target = plannerUrl(request, "/")
  target.searchParams.set("saiu", "1")
  return NextResponse.redirect(target, { status: 303 })
}
