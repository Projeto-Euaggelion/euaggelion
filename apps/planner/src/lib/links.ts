import { EUAGGELION_APP_CONFIG, EUAGGELION_APP_IDS, resolveAppLinks, type EuaggelionAppId } from "@euaggelion/db/apps"

/*
 * O planner pode estar fora do domínio do Euaggelion (leiturabiblica.euaggelion.com.br): os links
 * para os outros apps e para o login precisam do endereço completo. Lido no build (as páginas são
 * estáticas).
 */

export const EUAGGELION_URL = (process.env.EUAGGELION_URL ?? "").replace(/\/+$/, "")

/** Apps que aparecem no trilho: os públicos (o planner não tem conta na fase 1), menos os ocultos. */
export function railApps(): EuaggelionAppId[] {
  const hidden = new Set((process.env.EUAGGELION_HIDDEN_APPS ?? "").split(",").map((id) => id.trim()))
  return EUAGGELION_APP_IDS.filter((id) => !hidden.has(id) && EUAGGELION_APP_CONFIG[id].access === "public")
}

export function railLinks(): Record<EuaggelionAppId, string> {
  const links = resolveAppLinks({ origin: EUAGGELION_URL, overrides: process.env.EUAGGELION_APP_URLS })
  // O próprio planner: a raiz deste app (respeita o basePath)
  return { ...links, planner: `${process.env.PLANNER_BASE_PATH ?? ""}/` || "/" }
}

export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? ""
