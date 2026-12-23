import "server-only"

import { NextResponse, type NextRequest } from "next/server"

import { safeNextPath } from "@euaggelion/auth/redirect"

/*
 * Utilitários das rotas do servidor do planner. As páginas são estáticas; só estas rotas falam com
 * o Supabase, sempre com a sessão da pessoa (cookies) e a RLS.
 */

// Embutido no build (next.config): no Worker, PLANNER_BASE_PATH só existe durante o build
export const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/+$/, "")

/** Endereço dentro do planner (com o basePath), a partir da origem da requisição. */
export function plannerUrl(request: NextRequest, path: string): URL {
  return new URL(`${BASE_PATH}${path}`, request.nextUrl.origin)
}

/** Caminho de retorno seguro, relativo ao planner (sem basePath). */
export function safePlannerPath(next: string | null | undefined): string {
  return safeNextPath(next, "/")
}

/**
 * Só aceita POST vindo do próprio planner (o navegador manda `Origin` em fetch e em formulários).
 * Junto com o corpo JSON, impede que outro site dispare a ação com os cookies da pessoa.
 */
export function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin")
  return origin !== null && origin === request.nextUrl.origin
}

export function jsonError(status: number, error: string) {
  return NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } })
}
