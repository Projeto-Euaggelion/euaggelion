import type { EmailOtpType } from "@supabase/supabase-js"
import { NextResponse, type NextRequest } from "next/server"

import { createSupabaseServerClient } from "@euaggelion/auth/server"

import { plannerUrl, safePlannerPath } from "@/lib/server/http"

/** Retorno do link mágico: cria a sessão e volta ao planner (que então sincroniza). */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl
  const next = safePlannerPath(searchParams.get("next"))
  const code = searchParams.get("code")
  const tokenHash = searchParams.get("token_hash")
  const type = searchParams.get("type") as EmailOtpType | null

  const supabase = await createSupabaseServerClient()
  let ok = false
  if (code) ok = !(await supabase.auth.exchangeCodeForSession(code)).error
  else if (tokenHash && type) ok = !(await supabase.auth.verifyOtp({ token_hash: tokenHash, type })).error

  const target = ok ? plannerUrl(request, next) : plannerUrl(request, "/entrar")
  if (!ok) target.searchParams.set("erro", "link")
  return NextResponse.redirect(target, { status: 303 })
}
