// Gera as chaves VAPID dos lembretes push e um CRON_SECRET (pnpm --filter planner vapid:keys).
// Mesmo formato de `npx web-push generate-vapid-keys`. Gere uma vez por ambiente: trocar as chaves
// invalida as assinaturas já feitas (cada aparelho precisa reativar os lembretes).
import { webcrypto as crypto } from "node:crypto"

const b64url = (bytes) => Buffer.from(bytes).toString("base64url")
const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])
const publicKey = b64url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)))
const { d } = await crypto.subtle.exportKey("jwk", pair.privateKey)
const cronSecret = b64url(crypto.getRandomValues(new Uint8Array(32)))

console.log(`VAPID_PUBLIC_KEY=${publicKey}`)
console.log(`VAPID_PRIVATE_KEY=${d}`)
console.log(`CRON_SECRET=${cronSecret}`)
console.log(`
- VAPID_PUBLIC_KEY: em "vars" do wrangler.jsonc (é pública)
- VAPID_PRIVATE_KEY e CRON_SECRET: pnpm exec wrangler secret put <NOME> (em apps/planner)
- Em dev: .env da raiz (next dev) ou .dev.vars (cf:preview)`)
