/**
 * Aplicações do Projeto Euaggelion: espelha o enum public.euaggelion_app.
 * Todas são servidas no mesmo domínio (multi-zones), cada uma no seu caminho.
 *
 * access:
 *   - "public":  aberto a qualquer visitante
 *   - "members": exige membership ativa em app_memberships (checada só no servidor)
 */
export const EUAGGELION_APP_IDS = [
  "site",
  "luther",
  "planner",
  "commentary",
  "reader",
  "dictionary",
  "chronology",
  "atlas",
] as const

export type EuaggelionAppId = (typeof EUAGGELION_APP_IDS)[number]

export interface EuaggelionAppConfig {
  id: EuaggelionAppId
  /** Caminho no domínio do Euaggelion (basePath da zona). */
  path: string
  access: "public" | "members"
  status: "active" | "soon"
}

export const EUAGGELION_APP_CONFIG: Record<EuaggelionAppId, EuaggelionAppConfig> = {
  site: { id: "site", path: "/", access: "public", status: "active" },
  luther: { id: "luther", path: "/luther", access: "members", status: "active" },
  planner: { id: "planner", path: "/leiturabiblica", access: "public", status: "active" },
  commentary: { id: "commentary", path: "/comentario", access: "public", status: "soon" },
  reader: { id: "reader", path: "/leitor", access: "public", status: "soon" },
  dictionary: { id: "dictionary", path: "/dicionario", access: "public", status: "soon" },
  chronology: { id: "chronology", path: "/cronologia", access: "public", status: "soon" },
  atlas: { id: "atlas", path: "/atlas", access: "public", status: "soon" },
}

/**
 * Endereço de cada app para os links do trilho e da home.
 *
 * - `origin`: prefixo para os caminhos, quando o app que monta os links está fora do domínio do
 *   Euaggelion (ex.: o planner em leiturabiblica.euaggelion.com.br usa `EUAGGELION_URL`). Vazio,
 *   os links são caminhos do próprio domínio.
 * - `overrides`: endereços que não seguem o caminho, no formato de `EUAGGELION_APP_URLS`
 *   (`planner=https://leiturabiblica.euaggelion.com.br,outro=https://…`).
 */
export function resolveAppLinks({ origin = "", overrides = "" }: { origin?: string; overrides?: string } = {}): Record<
  EuaggelionAppId,
  string
> {
  const custom = new Map(
    overrides
      .split(",")
      .map((entry) => entry.trim().split("="))
      .filter((pair): pair is [string, string] => pair.length === 2 && Boolean(pair[0]) && Boolean(pair[1]))
      .map(([id, url]) => [id.trim(), url.trim()]),
  )
  const base = origin.replace(/\/+$/, "")
  return Object.fromEntries(
    EUAGGELION_APP_IDS.map((id) => [id, custom.get(id) ?? `${base}${EUAGGELION_APP_CONFIG[id].path}`]),
  ) as Record<EuaggelionAppId, string>
}

/** Papéis do Luther (espelha public.luther_role). */
export const LUTHER_ROLES = ["admin", "translator", "reviewer"] as const
export type LutherRole = (typeof LUTHER_ROLES)[number]
