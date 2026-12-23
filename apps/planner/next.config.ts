import type { NextConfig } from "next"

/**
 * Leitura Bíblica (planner). Enquanto estiver no subdomínio (leiturabiblica.euaggelion.com.br) o
 * basePath é vazio; depois da migração para euaggelion.com.br/leiturabiblica, PLANNER_BASE_PATH=
 * /leiturabiblica. Os dados ficam no aparelho (IndexedDB): as páginas são estáticas e funcionam
 * offline pelo service worker (public/sw.js).
 */
const basePath = (process.env.PLANNER_BASE_PATH ?? "").replace(/\/+$/, "")

// Ver apps/luther/next.config.ts: Cache Components ainda não roda nos Cloudflare Workers.
const cacheComponents = process.env.NEXT_CACHE_COMPONENTS === "1"

const nextConfig: NextConfig = {
  basePath: basePath || undefined,
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
  transpilePackages: [
    "@euaggelion/ui",
    "@euaggelion/db",
    "@euaggelion/auth",
    "@euaggelion/bible",
    "@euaggelion/reading",
    "@euaggelion/tokens",
  ],
  cacheComponents,
  partialPrefetching: cacheComponents,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        // O service worker sempre revalidado, para as atualizações chegarem logo
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache" },
          { key: "Service-Worker-Allowed", value: `${basePath}/` },
        ],
      },
    ]
  },
}

export default nextConfig
