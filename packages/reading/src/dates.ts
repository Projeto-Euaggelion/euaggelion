/*
 * Datas locais (`AAAA-MM-DD`), sem hora nem fuso.
 *
 * O calendário de um plano é contado em dias do lugar onde a pessoa está, então as contas usam a
 * data como texto e o UTC só para aritmética: nunca `new Date()` com hora local, que troca o dia na
 * virada do horário de verão ou de fuso.
 */

/** Data local no formato `AAAA-MM-DD`. */
export type LocalDate = string

/** Dia da semana: 0 = domingo … 6 = sábado. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6

export const ALL_WEEKDAYS: readonly Weekday[] = [0, 1, 2, 3, 4, 5, 6]

const DAY_MS = 86_400_000
const PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

function toDayNumber(date: LocalDate): number {
  const match = PATTERN.exec(date)
  if (!match) throw new RangeError(`Data inválida: ${date}`)
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / DAY_MS
}

function fromDayNumber(day: number): LocalDate {
  return new Date(day * DAY_MS).toISOString().slice(0, 10)
}

/** `true` se o texto é uma data real (`2026-02-30` não é). */
export function isLocalDate(value: string): value is LocalDate {
  if (!PATTERN.test(value)) return false
  return fromDayNumber(toDayNumber(value)) === value
}

export function addDays(date: LocalDate, days: number): LocalDate {
  return fromDayNumber(toDayNumber(date) + days)
}

/** Dias de `from` até `to` (positivo se `to` é depois). */
export function diffDays(from: LocalDate, to: LocalDate): number {
  return toDayNumber(to) - toDayNumber(from)
}

export function weekdayOf(date: LocalDate): Weekday {
  return (((toDayNumber(date) % 7) + 7 + 4) % 7) as Weekday // 1970-01-01 foi quinta-feira
}

/** A data de hoje num fuso IANA (`America/Sao_Paulo`). */
export function todayIn(timeZone: string, now: Date = new Date()): LocalDate {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now)
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? ""
  return `${part("year")}-${part("month")}-${part("day")}`
}
