import { NextResponse } from "next/server"

import { createSupabaseServerClient } from "@euaggelion/auth/server"

import { jsonError } from "@/lib/server/http"

/**
 * Carteira da conta (sessão + RLS): saldo, extrato, os últimos dias apurados e a oferta do
 * tesouro (transparência). Os números de série vêm do livro-razão, nunca do aparelho.
 */
export async function GET() {
  const supabase = await createSupabaseServerClient().catch(() => null)
  if (!supabase) return jsonError(503, "Carteira indisponível.")
  const { data: claims } = await supabase.auth.getClaims()
  if (!claims?.claims?.sub) return jsonError(401, "Entre na conta para ver a carteira.")

  const [wallet, supply, days] = await Promise.all([
    supabase.rpc("my_wallet", { p_limit: 60 }),
    supabase.rpc("token_supply"),
    supabase.from("planner_days").select("local_date, outcome").order("local_date", { ascending: false }).limit(60),
  ])
  if (wallet.error || supply.error) return jsonError(500, "Não foi possível ler a carteira.")
  return NextResponse.json(
    { wallet: wallet.data, supply: supply.data, days: days.data ?? [] },
    { headers: { "Cache-Control": "no-store" } },
  )
}
