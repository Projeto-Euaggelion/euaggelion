/*
 * Service worker da Leitura Bíblica: o app funciona offline.
 *
 * - Na instalação, guarda as páginas do app e os arquivos que cada uma carrega (scripts, CSS,
 *   fontes), lidos do próprio HTML: assim qualquer tela abre offline, mesmo as nunca visitadas.
 * - Navegação: rede primeiro (para pegar atualizações), com o cache como reserva.
 * - Arquivos de /_next/static (com hash no nome): cache primeiro.
 * - Os dados da pessoa ficam no IndexedDB, não aqui.
 * - Lembretes (fase 3): mostra o aviso que o servidor envia por push e abre o app ao tocar.
 *
 * O escopo vem do registro (o basePath): este arquivo não precisa saber em que caminho está.
 */
const VERSION = "v4"
const CACHE = `planner-${VERSION}`
const BASE = new URL(self.registration.scope).pathname.replace(/\/$/, "")
const PAGES = ["/", "/entrar", "/planos", "/planos/novo", "/meus-planos", "/plano", "/estatisticas", "/carteira", "/planos/compartilhado", "/configuracoes"]
const CATALOG = [
  "capa-a-capa",
  "cronologico",
  "misto",
  "misto-salmos-proverbios",
  "quatro-trilhas",
  "genero-do-dia",
  "por-genero",
  "mcheyne",
]
const EXTRA = ["/manifest.webmanifest", "/icon.svg", "/icon-192.png", "/icon-512.png", "/apple-icon.png"]

const pageUrls = () =>
  [...PAGES, ...CATALOG.map((slug) => `/planos/${slug}`)].map((path) => `${BASE}${path === "/" ? "/" : path}`)

/** Arquivos referenciados pelo HTML (src/href de /_next/ e afins). */
function assetsOf(html) {
  const urls = new Set()
  for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const url = match[1].replace(/&amp;/g, "&")
    if (url.startsWith(`${BASE}/_next/`)) urls.add(url)
  }
  return [...urls]
}

async function precache() {
  const cache = await caches.open(CACHE)
  const assets = new Set(EXTRA.map((path) => `${BASE}${path}`))
  await Promise.all(
    pageUrls().map(async (url) => {
      try {
        const response = await fetch(url, { credentials: "same-origin" })
        if (!response.ok) return
        const html = await response.clone().text()
        await cache.put(url, response)
        for (const asset of assetsOf(html)) assets.add(asset)
      } catch {
        // Uma página que falhar não impede as outras
      }
    }),
  )
  await Promise.all([...assets].map((url) => cache.match(url).then((hit) => hit || cache.add(url).catch(() => {}))))
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()))
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key.startsWith("planner-") && key !== CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  )
})

/** A página no cache, ignorando a query (`/plano?id=…` usa o HTML de `/plano`). */
async function cachedPage(request) {
  const cache = await caches.open(CACHE)
  const url = new URL(request.url)
  return (
    (await cache.match(url.pathname)) ||
    (await cache.match(url.pathname.replace(/\/$/, "") || "/")) ||
    (await cache.match(`${BASE}/`))
  )
}

self.addEventListener("fetch", (event) => {
  const { request } = event
  if (request.method !== "GET") return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE || "/")) return
  // Conta e sincronização: sempre a rede, nunca o cache
  if (url.pathname.startsWith(`${BASE}/api/`) || url.pathname.startsWith(`${BASE}/auth/`)) return

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone()
            caches.open(CACHE).then((cache) => cache.put(url.pathname, copy))
          }
          return response
        })
        .catch(async () => (await cachedPage(request)) || Response.error()),
    )
    return
  }

  if (url.pathname.startsWith(`${BASE}/_next/static/`) || EXTRA.some((path) => url.pathname === `${BASE}${path}`)) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone()
              caches.open(CACHE).then((cache) => cache.put(request, copy))
            }
            return response
          }),
      ),
    )
    return
  }

  // RSC (navegação no client): rede, e sem rede o Next cai na navegação completa (acima)
})

// --- Lembretes push ------------------------------------------------------------------------------

self.addEventListener("push", (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    // Mensagem sem JSON: mostra o aviso padrão
  }
  const url = typeof data.url === "string" && data.url.startsWith(`${BASE}/`) ? data.url : `${BASE}/`
  event.waitUntil(
    self.registration.showNotification(data.title || "Hora da leitura", {
      body: data.body || "Sua leitura de hoje está esperando.",
      tag: data.tag || "leitura-do-dia",
      icon: `${BASE}/icon-192.png`,
      lang: "pt-BR",
      data: { url },
    }),
  )
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const target = new URL(event.notification.data?.url || `${BASE}/`, self.location.origin).href
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
      const open = windows.find((client) => new URL(client.url).pathname.startsWith(BASE || "/"))
      if (open) {
        await open.focus()
        if (open.url !== target && "navigate" in open) await open.navigate(target).catch(() => {})
        return
      }
      await self.clients.openWindow(target)
    })(),
  )
})

// O navegador trocou a assinatura (expirou ou foi renovada): grava a nova no lugar da antiga
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const old = event.oldSubscription
      let subscription = event.newSubscription
      if (!subscription) {
        const { publicKey } = await fetch(`${BASE}/api/push/key`).then((response) => response.json())
        if (!publicKey) return
        subscription = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey })
      }
      const json = subscription.toJSON()
      await fetch(`${BASE}/api/push/subscribe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          endpoint: subscription.endpoint,
          keys: json.keys,
          replaces: old ? old.endpoint : undefined,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      })
    })().catch(() => {}),
  )
})
