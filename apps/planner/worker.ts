/*
 * Entrada do Worker da Leitura Bíblica: o app gerado pelo OpenNext (`fetch`) + o cron dos lembretes
 * (`scheduled`, a cada 15 min; ver "triggers" no wrangler.jsonc).
 *
 * O cron não tem lógica própria: chama a rota /api/cron/reminders do próprio app, dentro do mesmo
 * Worker (sem sair para a rede), com o segredo CRON_SECRET. Fora do typecheck do Next (tsconfig):
 * `.open-next/worker.js` só existe depois do `cf:build`.
 */
// @ts-expect-error: gerado pelo build do OpenNext
import handler from "./.open-next/worker.js"

// Durable Objects do OpenNext (não usados hoje; exportados para o wrangler achar, se forem ligados)
// @ts-expect-error: gerado pelo build do OpenNext
export { BucketCachePurge, DOQueueHandler, DOShardedTagCache } from "./.open-next/worker.js"

interface Env {
  PLANNER_URL?: string
  CRON_SECRET?: string
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void
  passThroughOnException(): void
}

const worker = {
  fetch: handler.fetch,

  async scheduled(_controller: unknown, env: Env, ctx: ExecutionContext) {
    if (!env.CRON_SECRET) {
      console.warn("Lembretes: CRON_SECRET não configurado; nada a fazer.")
      return
    }
    const base = (env.PLANNER_URL ?? "https://leiturabiblica.euaggelion.com.br").replace(/\/+$/, "")
    const request = new Request(`${base}/api/cron/reminders`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.CRON_SECRET}` },
    })
    const response: Response = await handler.fetch(request, env, ctx)
    const report = await response.text()
    if (!response.ok) throw new Error(`Lembretes: ${response.status} ${report}`)
    console.log(`Lembretes: ${report}`)
  },
}

export default worker
