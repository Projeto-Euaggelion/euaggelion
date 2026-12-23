import { NextResponse, type NextRequest } from "next/server"

import { createSupabaseAdminClient, createSupabaseServerClient } from "@euaggelion/auth/server"
import type { Json } from "@euaggelion/db/types"

import { isSameOrigin, jsonError } from "@/lib/server/http"
import { settleToday } from "@/lib/server/settlement"
import { syncRequestSchema, type SyncResponse } from "@/lib/sync-protocol"

const MAX_BODY_BYTES = 4 * 1024 * 1024

/**
 * Sincronização: recebe as mudanças do aparelho e devolve as do servidor desde o cursor. A conta é
 * a da sessão (cookies); a RPC é `security invoker`, então a RLS limita tudo aos registros dela.
 */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return jsonError(403, "Origem não permitida.")
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return jsonError(413, "Mudanças demais de uma vez.")

  const parsed = syncRequestSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return jsonError(400, "Dados de sincronização inválidos.")

  const supabase = await createSupabaseServerClient().catch(() => null)
  if (!supabase) return jsonError(503, "Sincronização indisponível.")
  const { data: claims } = await supabase.auth.getClaims()
  if (!claims?.claims?.sub) return jsonError(401, "Entre na conta para sincronizar.")

  const { data, error } = await supabase.rpc("planner_sync", {
    p_changes: parsed.data.changes as unknown as Json,
    p_since: parsed.data.since,
  })
  if (error) {
    if (error.code === "28000") return jsonError(401, "Entre na conta para sincronizar.")
    return jsonError(500, "Não foi possível sincronizar agora.")
  }
  const response = data as unknown as SyncResponse
  // Leitura marcada ou comentário novo: apura o dia de hoje (lepto). Falha aqui não impede a sincronização.
  if (parsed.data.changes.some((change) => change.kind === "check" || change.kind === "reflection")) {
    response.day = await settleToday(createSupabaseAdminClient(), claims.claims.sub).catch(() => null)
  }
  return NextResponse.json(response, { headers: { "Cache-Control": "no-store" } })
}
