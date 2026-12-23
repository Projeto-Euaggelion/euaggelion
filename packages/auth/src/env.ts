import "server-only"

/**
 * Variáveis de ambiente do servidor. Lidas sob demanda para que o build não
 * dependa delas; a ausência só falha quando a autenticação é de fato usada.
 */
function required(name: string, inlined?: string): string {
  const value = inlined || process.env[name]
  if (!value) throw new Error(`Variável de ambiente ausente: ${name}`)
  return value
}

export const authEnv = {
  // Referência literal: o Next embute as NEXT_PUBLIC_* no build (process.env[nome] não é embutido,
  // e no Worker elas não existem em tempo de execução). O valor do ambiente fica como reserva.
  supabaseUrl: () => required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL),
  publishableKey: () => required("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
  /** Chave secreta (service role): só no servidor, nunca com prefixo NEXT_PUBLIC_. */
  secretKey: () => required("SUPABASE_SECRET_KEY"),
  /** Origem pública do Euaggelion (ex.: https://euaggelion.org). Usada para sair do basePath das zonas. */
  publicOrigin: () => process.env.EUAGGELION_URL ?? "http://localhost:3000",
}

/**
 * Domínio dos cookies da sessão (ex.: `.euaggelion.com.br`). Necessário quando um app roda num
 * subdomínio (a Leitura Bíblica em leiturabiblica.euaggelion.com.br): com ele, o login vale no
 * domínio principal e nos subdomínios. Vazio = cookie só do host atual. Use o mesmo valor em todas
 * as zonas, senão o domínio principal fica com dois cookies de sessão.
 */
export function sessionCookieOptions(): { domain?: string } {
  const domain = process.env.EUAGGELION_COOKIE_DOMAIN?.trim()
  return domain ? { domain } : {}
}
