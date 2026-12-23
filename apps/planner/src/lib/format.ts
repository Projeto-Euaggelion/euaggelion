import type { ReferenceParseError } from "@euaggelion/bible"
import { bookName, ptBooks } from "@euaggelion/bible"
import type { LocalDate } from "@euaggelion/reading"

/** "1h 12min", "38 min", "45 s". */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  if (total < 60) return `${total} s`
  const minutes = Math.round(total / 60)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours}h ${String(rest).padStart(2, "0")}min` : `${hours}h`
}

/** Cronômetro: "12:05" ou "1:02:09". */
export function formatClock(ms: number): string {
  const total = Math.floor(Math.max(0, ms) / 1000)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const mm = String(minutes).padStart(hours ? 2 : 1, "0")
  return `${hours ? `${hours}:` : ""}${mm}:${String(seconds).padStart(2, "0")}`
}

const dateFormat = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", timeZone: "UTC" })
const dateFormatYear = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
const weekdayFormat = new Intl.DateTimeFormat("pt-BR", { weekday: "long", timeZone: "UTC" })
const shortWeekdayFormat = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" })

const asUtc = (date: LocalDate) => new Date(`${date}T12:00:00Z`)

/** "23 de dezembro" (com o ano se for outro). */
export function formatDate(date: LocalDate, reference?: LocalDate): string {
  const sameYear = reference && reference.slice(0, 4) === date.slice(0, 4)
  return (sameYear ? dateFormat : dateFormatYear).format(asUtc(date))
}

export function formatWeekday(date: LocalDate): string {
  return weekdayFormat.format(asUtc(date))
}

/** "seg", "ter"… */
export function formatShortWeekday(date: LocalDate): string {
  return shortWeekdayFormat.format(asUtc(date)).replace(".", "")
}

export const WEEKDAY_LABELS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const

export function percent(fraction: number): string {
  return `${Math.round(fraction * 100)}%`
}

/** O erro de uma passagem digitada, em português. */
export function describeReferenceError(error: ReferenceParseError): string {
  switch (error.kind) {
    case "unreadable":
      return "Não entendi a passagem. Use o formato \"Jo 3\", \"Sl 23\" ou \"1Co 13:4-7\"."
    case "unknown-book":
      return "Livro não encontrado."
    case "ambiguous-book":
      return `Livro ambíguo: ${error.candidates.map((book) => bookName(book, ptBooks)).join(", ")}. Escreva mais letras.`
    case "no-such-chapter":
      return `${bookName(error.book, ptBooks)} tem ${error.chapters} ${error.chapters === 1 ? "capítulo" : "capítulos"}.`
    case "no-such-verse":
      return `${bookName(error.book, ptBooks)} ${error.chapter} tem ${error.verses} versículos.`
    case "invalid-range":
      return "O fim do trecho vem antes do início."
  }
}
