import "server-only"

import type { NextRequest } from "next/server"
import { z } from "zod"

import { createSupabaseServerClient } from "@euaggelion/auth/server"

import { isSameOrigin, jsonError } from "./http"

/*
 * Base das rotas /api/push/*: mesma origem, corpo validado e sessão (cliente com cookies, RLS).
 * Os lembretes exigem conta.
 */

export const endpointSchema = z.url().startsWith("https://").max(1024)

export async function pushRequest<T extends z.ZodType>(request: NextRequest, schema: T) {
  if (!isSameOrigin(request)) return { error: jsonError(403, "Origem não permitida.") } as const
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return { error: jsonError(400, "Dados inválidos.") } as const
  const supabase = await createSupabaseServerClient().catch(() => null)
  if (!supabase) return { error: jsonError(503, "Lembretes indisponíveis.") } as const
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims?.sub) return { error: jsonError(401, "Entre na conta para usar os lembretes.") } as const
  return { supabase, body: parsed.data as z.infer<T> } as const
}

/** "07:30:00" → "07:30" */
export const shortTime = (time: string) => time.slice(0, 5)
