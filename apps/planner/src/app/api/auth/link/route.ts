import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { createSupabaseServerClient } from "@euaggelion/auth/server"

import { isSameOrigin, jsonError, plannerUrl, safePlannerPath } from "@/lib/server/http"

const bodySchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  next: z.string().max(500).optional(),
})

/**
 * Pede o link mágico. Diferente do /login do Euaggelion, aqui a conta é criada se não existir:
 * a Leitura Bíblica é pública e a conta só serve para sincronizar. O acesso aos outros apps
 * continua dependendo de membership (concedida à parte).
 */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return jsonError(403, "Origem não permitida.")
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return jsonError(400, "Informe um e-mail válido.")

  const callback = plannerUrl(request, "/auth/callback")
  callback.searchParams.set("next", safePlannerPath(parsed.data.next))

  const { error } = await createSupabaseServerClient()
    .then((supabase) =>
      supabase.auth.signInWithOtp({
        email: parsed.data.email,
        options: { shouldCreateUser: true, emailRedirectTo: callback.toString() },
      }),
    )
    .catch(() => ({ error: { status: 500 } }))
  if (error) {
    if (error.status === 429) return jsonError(429, "Muitos pedidos seguidos. Espere um pouco e tente de novo.")
    return jsonError(502, "Não foi possível enviar o link agora. Tente novamente.")
  }
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } })
}
