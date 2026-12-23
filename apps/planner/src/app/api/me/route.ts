import { NextResponse } from "next/server"

import { getAccount } from "@euaggelion/auth/access"

/** A conta da sessão, só com dados de exibição (o id serve para o aparelho notar troca de conta). */
export async function GET() {
  const account = await getAccount().catch(() => null)
  return NextResponse.json(
    { account: account ? { id: account.id, name: account.name, email: account.email } : null },
    { headers: { "Cache-Control": "no-store" } },
  )
}
