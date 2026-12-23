import type { MetadataRoute } from "next"

import { BASE_PATH } from "@/lib/links"

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: `${BASE_PATH}/`,
    name: "Leitura Bíblica · Euaggelion",
    short_name: "Leitura Bíblica",
    description: "Planos de leitura bíblica: capa a capa, cronológico, misto, por gêneros ou do seu jeito.",
    lang: "pt-BR",
    start_url: `${BASE_PATH}/`,
    scope: `${BASE_PATH}/`,
    display: "standalone",
    background_color: "#0a0a0a",
    theme_color: "#0a0a0a",
    icons: [
      { src: `${BASE_PATH}/icon-192.png`, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: `${BASE_PATH}/icon-512.png`, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: `${BASE_PATH}/icon-maskable-512.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  }
}
