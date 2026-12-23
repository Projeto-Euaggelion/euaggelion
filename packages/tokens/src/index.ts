/*
 * Tokens do ecossistema Euaggelion: denominações e formatação (sem dados; servidor e client).
 *
 * A unidade é o lepto; o saldo é sempre guardado em leptos. As denominações seguem o sistema
 * romano do Novo Testamento (dois leptos fazem um quadrante, Mc 12:42).
 */

export interface Denomination {
  id: "lepto" | "quadrante" | "asse" | "denario" | "estater" | "mina" | "talento"
  singular: string
  plural: string
  /** Valor em leptos. */
  leptos: number
  /** Como se define (para a explicação na interface). */
  definition: string
}

/** Da maior para a menor. */
export const DENOMINATIONS: readonly Denomination[] = [
  { id: "talento", singular: "talento", plural: "talentos", leptos: 768_000, definition: "6.000 denários" },
  { id: "mina", singular: "mina", plural: "minas", leptos: 12_800, definition: "100 denários" },
  { id: "estater", singular: "estáter", plural: "estáteres", leptos: 512, definition: "4 denários" },
  { id: "denario", singular: "denário", plural: "denários", leptos: 128, definition: "16 asses" },
  { id: "asse", singular: "asse", plural: "asses", leptos: 8, definition: "4 quadrantes" },
  { id: "quadrante", singular: "quadrante", plural: "quadrantes", leptos: 2, definition: "2 leptos" },
  { id: "lepto", singular: "lepto", plural: "leptos", leptos: 1, definition: "a menor unidade" },
]

/** Teto do tesouro: 1.000 talentos (o mesmo valor de `ledger.max_supply()` no banco). */
export const MAX_SUPPLY = 1_000 * 768_000

export interface DenominationAmount {
  denomination: Denomination
  count: number
}

/** Decomposição em denominações (da maior para a menor, sem as que dão zero). */
export function breakdown(leptos: number): DenominationAmount[] {
  if (!Number.isSafeInteger(leptos) || leptos < 0) throw new RangeError(`Quantidade inválida: ${leptos}`)
  const parts: DenominationAmount[] = []
  let rest = leptos
  for (const denomination of DENOMINATIONS) {
    const count = Math.floor(rest / denomination.leptos)
    if (count > 0) parts.push({ denomination, count })
    rest -= count * denomination.leptos
  }
  return parts
}

const number = new Intl.NumberFormat("pt-BR")

/** "1 lepto", "365 leptos" */
export function formatLeptos(leptos: number): string {
  return `${number.format(leptos)} ${leptos === 1 ? "lepto" : "leptos"}`
}

/** "2 denários, 13 asses, 2 quadrantes e 1 lepto"; "nada" para zero. */
export function formatAmount(leptos: number): string {
  const parts = breakdown(leptos).map(
    ({ denomination, count }) => `${number.format(count)} ${count === 1 ? denomination.singular : denomination.plural}`,
  )
  if (parts.length === 0) return "nada"
  if (parts.length === 1) return parts[0]!
  return `${parts.slice(0, -1).join(", ")} e ${parts.at(-1)}`
}
