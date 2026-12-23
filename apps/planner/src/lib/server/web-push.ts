/*
 * Web Push com WebCrypto (roda no Worker da Cloudflare e no Node, sem dependências).
 *
 * - VAPID (RFC 8292): JWT ES256 assinado com a chave do servidor; vai em `Authorization: vapid`.
 * - Conteúdo criptografado com aes128gcm (RFC 8291 + RFC 8188), para a chave do navegador.
 *
 * As chaves VAPID usam o formato do pacote `web-push` (`npx web-push generate-vapid-keys` ou
 * `pnpm --filter planner vapid:keys`): pública = ponto P-256 não comprimido (65 bytes), privada =
 * escalar (32 bytes), ambas em base64url.
 */

export interface PushSubscriptionKeys {
  endpoint: string
  p256dh: string
  auth: string
}

export interface VapidConfig {
  publicKey: string
  privateKey: string
  /** `mailto:` ou URL https de contato, exigido pelos serviços de push. */
  subject: string
}

export interface PushOptions {
  /** Segundos que o serviço guarda a mensagem se o aparelho estiver desligado. */
  ttl?: number
  urgency?: "very-low" | "low" | "normal" | "high"
  /** Mensagens pendentes com o mesmo tópico são substituídas (até 32 caracteres base64url). */
  topic?: string
}

export interface PushResult {
  status: number
  /** A assinatura não existe mais (404/410): apague. */
  gone: boolean
  ok: boolean
}

const encoder = new TextEncoder()

export function base64urlEncode(bytes: Uint8Array): string {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export function base64urlDecode(text: string): Uint8Array<ArrayBuffer> {
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "")
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4))
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((size, part) => size + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

function assertPoint(point: Uint8Array, what: string) {
  if (point.length !== 65 || point[0] !== 4) throw new Error(`${what}: esperava um ponto P-256 não comprimido (65 bytes).`)
}

// --- VAPID ---------------------------------------------------------------------------------------

async function importVapidKey(vapid: VapidConfig): Promise<CryptoKey> {
  const publicKey = base64urlDecode(vapid.publicKey)
  assertPoint(publicKey, "VAPID_PUBLIC_KEY")
  const d = base64urlDecode(vapid.privateKey)
  if (d.length !== 32) throw new Error("VAPID_PRIVATE_KEY: esperava 32 bytes.")
  const jwk: JsonWebKey = {
    kty: "EC",
    crv: "P-256",
    x: base64urlEncode(publicKey.slice(1, 33)),
    y: base64urlEncode(publicKey.slice(33, 65)),
    d: base64urlEncode(d),
    ext: false,
  }
  return crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"])
}

/** Cabeçalho `Authorization` VAPID para o serviço de push do endpoint (válido por 12 h). */
export async function vapidAuthorization(endpoint: string, vapid: VapidConfig, now = Date.now()): Promise<string> {
  const header = base64urlEncode(encoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })))
  const claims = base64urlEncode(
    encoder.encode(
      JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: vapid.subject }),
    ),
  )
  const unsigned = `${header}.${claims}`
  // WebCrypto devolve a assinatura no formato r||s (64 bytes), o mesmo do JWS
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, await importVapidKey(vapid), encoder.encode(unsigned)),
  )
  return `vapid t=${unsigned}.${base64urlEncode(signature)}, k=${vapid.publicKey}`
}

// --- Criptografia (aes128gcm) ---------------------------------------------------------------------

async function hkdf(salt: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, bytes: number) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8))
}

/** Testes: chaves do remetente e salt fixos, para conferir com os vetores da RFC 8291. */
export interface EncryptOverrides {
  salt?: Uint8Array<ArrayBuffer>
  senderKeys?: CryptoKeyPair
}

/** Corpo criptografado da mensagem (um único registro aes128gcm). */
export async function encryptPayload(
  subscription: Pick<PushSubscriptionKeys, "p256dh" | "auth">,
  payload: Uint8Array<ArrayBuffer>,
  overrides: EncryptOverrides = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const receiverPublic = base64urlDecode(subscription.p256dh)
  assertPoint(receiverPublic, "p256dh")
  const authSecret = base64urlDecode(subscription.auth)
  if (authSecret.length !== 16) throw new Error("auth: esperava 16 bytes.")
  if (payload.length > 3993) throw new Error("Mensagem grande demais para Web Push.")

  const senderKeys =
    overrides.senderKeys ??
    ((await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair)
  const senderPublic = new Uint8Array(await crypto.subtle.exportKey("raw", senderKeys.publicKey))
  const receiverKey = await crypto.subtle.importKey("raw", receiverPublic, { name: "ECDH", namedCurve: "P-256" }, false, [])
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: receiverKey }, senderKeys.privateKey, 256),
  )

  // RFC 8291 §3.4: IKM a partir do segredo ECDH e do auth do navegador
  const keyInfo = concat(encoder.encode("WebPush: info\0"), receiverPublic, senderPublic)
  const ikm = await hkdf(authSecret, sharedSecret, keyInfo, 32)
  const salt = overrides.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const cek = await hkdf(salt, ikm, encoder.encode("Content-Encoding: aes128gcm\0"), 16)
  const nonce = await hkdf(salt, ikm, encoder.encode("Content-Encoding: nonce\0"), 12)

  // Um registro só: conteúdo + delimitador 0x02 (último registro), sem preenchimento
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"])
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, concat(payload, new Uint8Array([2]))),
  )

  // Cabeçalho RFC 8188: salt (16) | rs (4) | idlen (1) | keyid = chave pública do remetente (65)
  const header = new Uint8Array(16 + 4 + 1 + senderPublic.length)
  header.set(salt, 0)
  new DataView(header.buffer).setUint32(16, 4096)
  header[20] = senderPublic.length
  header.set(senderPublic, 21)
  return concat(header, ciphertext)
}

/** Envia uma mensagem (JSON) para a assinatura. */
export async function sendPush(
  subscription: PushSubscriptionKeys,
  message: unknown,
  vapid: VapidConfig,
  options: PushOptions = {},
  fetcher: typeof fetch = fetch,
): Promise<PushResult> {
  const body = await encryptPayload(subscription, encoder.encode(JSON.stringify(message)))
  const headers: Record<string, string> = {
    Authorization: await vapidAuthorization(subscription.endpoint, vapid),
    "Content-Encoding": "aes128gcm",
    "Content-Type": "application/octet-stream",
    TTL: String(options.ttl ?? 4 * 3600),
    Urgency: options.urgency ?? "normal",
  }
  if (options.topic) headers.Topic = options.topic
  const response = await fetcher(subscription.endpoint, { method: "POST", headers, body })
  await response.body?.cancel()
  return {
    status: response.status,
    gone: response.status === 404 || response.status === 410,
    ok: response.status >= 200 && response.status < 300,
  }
}

/** Gera um par de chaves VAPID (base64url), no formato do pacote `web-push`. */
export async function generateVapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair
  const publicKey = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey)
  return { publicKey: base64urlEncode(publicKey), privateKey: jwk.d! }
}
