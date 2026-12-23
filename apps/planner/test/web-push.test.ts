import { describe, expect, it } from "vitest"

import {
  base64urlDecode,
  base64urlEncode,
  encryptPayload,
  generateVapidKeys,
  sendPush,
  vapidAuthorization,
} from "@/lib/server/web-push"

const b = (text: string) => base64urlDecode(text.replace(/\s+/g, ""))

// RFC 8291, seção 5 e apêndice A
const RFC = {
  plaintext: "V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24",
  asPublic: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIg Dll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV- JvLexhqUzORcx aOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  header:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z 9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml mlMoZIIgDll6e3vCYLocInmYWAmS6Tlz AC8wEqKK6PBru3jl7A8",
  ciphertext: "8pfeW0KbunFT06SuDKoJH9Ql87S1QUrd irN6GcG7sFz1y1sqLgVi1VhjVkHsUoEs bI_0LpXMuGvnzQ",
}

async function senderKeys(): Promise<CryptoKeyPair> {
  const point = b(RFC.asPublic)
  const jwk = {
    kty: "EC",
    crv: "P-256",
    x: base64urlEncode(point.slice(1, 33)),
    y: base64urlEncode(point.slice(33)),
    d: RFC.asPrivate.replace(/\s+/g, ""),
  }
  const privateKey = await crypto.subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"])
  const publicKey = await crypto.subtle.importKey("raw", point, { name: "ECDH", namedCurve: "P-256" }, true, [])
  return { privateKey, publicKey }
}

describe("Web Push", () => {
  it("criptografa exatamente como o exemplo da RFC 8291", async () => {
    const body = await encryptPayload({ p256dh: RFC.uaPublic.replace(/\s+/g, ""), auth: RFC.auth }, b(RFC.plaintext), {
      salt: b(RFC.salt),
      senderKeys: await senderKeys(),
    })
    expect(base64urlEncode(body)).toBe(base64urlEncode(new Uint8Array([...b(RFC.header), ...b(RFC.ciphertext)])))
  })

  it("sem chaves fixas, cada mensagem tem salt e chave próprios", async () => {
    const subscription = { p256dh: RFC.uaPublic.replace(/\s+/g, ""), auth: RFC.auth }
    const one = await encryptPayload(subscription, b(RFC.plaintext))
    const two = await encryptPayload(subscription, b(RFC.plaintext))
    expect(one.length).toBe(86 + b(RFC.plaintext).length + 1 + 16)
    expect(base64urlEncode(one)).not.toBe(base64urlEncode(two))
  })

  it("recusa chaves malformadas", async () => {
    await expect(encryptPayload({ p256dh: "abc", auth: RFC.auth }, b(RFC.plaintext))).rejects.toThrow(/P-256/)
    await expect(encryptPayload({ p256dh: RFC.uaPublic.replace(/\s+/g, ""), auth: "abc" }, b(RFC.plaintext))).rejects.toThrow(
      /16 bytes/,
    )
  })

  it("assina o JWT VAPID (ES256) para a origem do serviço de push", async () => {
    const vapid = { ...(await generateVapidKeys()), subject: "https://leiturabiblica.euaggelion.com.br" }
    const header = await vapidAuthorization("https://fcm.googleapis.com/fcm/send/abc", vapid, Date.UTC(2027, 0, 1))
    const [, token, key] = header.match(/^vapid t=([^,]+), k=(.+)$/)!
    expect(key).toBe(vapid.publicKey)
    const [h, c, s] = token.split(".")
    expect(JSON.parse(new TextDecoder().decode(base64urlDecode(h)))).toEqual({ typ: "JWT", alg: "ES256" })
    const claims = JSON.parse(new TextDecoder().decode(base64urlDecode(c)))
    expect(claims).toEqual({ aud: "https://fcm.googleapis.com", exp: Date.UTC(2027, 0, 1) / 1000 + 43200, sub: vapid.subject })
    const publicKey = await crypto.subtle.importKey(
      "raw",
      base64urlDecode(vapid.publicKey),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    )
    const valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      publicKey,
      base64urlDecode(s),
      new TextEncoder().encode(`${h}.${c}`),
    )
    expect(valid).toBe(true)
  })

  it("envia com os cabeçalhos do protocolo e trata assinatura expirada", async () => {
    const vapid = { ...(await generateVapidKeys()), subject: "https://leiturabiblica.euaggelion.com.br" }
    const subscription = { endpoint: "https://push.example/abc", p256dh: RFC.uaPublic.replace(/\s+/g, ""), auth: RFC.auth }
    const requests: { url: string; init: RequestInit }[] = []
    const fake = (status: number) =>
      (async (url: string, init: RequestInit) => {
        requests.push({ url, init })
        return new Response(null, { status })
      }) as unknown as typeof fetch
    const sent = await sendPush(subscription, { title: "Oi" }, vapid, { topic: "leitura-do-dia", ttl: 60 }, fake(201))
    expect(sent).toEqual({ status: 201, gone: false, ok: true })
    const headers = requests[0].init.headers as Record<string, string>
    expect(headers["Content-Encoding"]).toBe("aes128gcm")
    expect(headers.TTL).toBe("60")
    expect(headers.Topic).toBe("leitura-do-dia")
    expect(headers.Authorization).toMatch(/^vapid t=.+, k=/)
    expect((await sendPush(subscription, {}, vapid, {}, fake(410))).gone).toBe(true)
    expect((await sendPush(subscription, {}, vapid, {}, fake(500))).ok).toBe(false)
  })
})
