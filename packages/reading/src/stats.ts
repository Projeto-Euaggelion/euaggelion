import { BOOKS, CANONICAL_VERSIFICATION as V, GENRES, getBookGenre, type GenreId, type VerseIndexRange } from "@euaggelion/bible"

import { addDays, weekdayOf, type LocalDate, type Weekday } from "./dates"

/** Uma sessão de leitura cronometrada (ou lançada à mão). */
export interface SessionLike {
  readonly localDate: LocalDate
  readonly durationSec: number
}

export interface WeekSummary {
  readonly days: readonly { readonly date: LocalDate; readonly seconds: number; readonly sessions: number }[]
  readonly totalSeconds: number
  /** Média por dia, contando os dias da semana até hoje. */
  readonly averageSeconds: number
  /** Dia com mais tempo (`undefined` se nenhum). */
  readonly peak?: LocalDate
}

/** A semana de `today` (começando em `weekStartsOn`, domingo por padrão). */
export function weekSummary(sessions: Iterable<SessionLike>, today: LocalDate, weekStartsOn: Weekday = 0): WeekSummary {
  const offset = (weekdayOf(today) - weekStartsOn + 7) % 7
  const start = addDays(today, -offset)
  const days = Array.from({ length: 7 }, (_, index) => ({ date: addDays(start, index), seconds: 0, sessions: 0 }))
  for (const session of sessions) {
    const day = days.find((item) => item.date === session.localDate)
    if (!day) continue
    day.seconds += Math.max(0, session.durationSec)
    day.sessions += 1
  }
  const totalSeconds = days.reduce((sum, day) => sum + day.seconds, 0)
  const peakDay = days.reduce<(typeof days)[number] | undefined>((best, day) => (day.seconds > (best?.seconds ?? 0) ? day : best), undefined)
  return { days, totalSeconds, averageSeconds: Math.round(totalSeconds / (offset + 1)), peak: peakDay?.date }
}

export interface GenreShare {
  readonly genre: GenreId
  readonly verses: number
  /** Fração de 0 a 1. */
  readonly share: number
}

/** Quanto do que foi lido é de cada gênero (por versículos), do maior para o menor. */
export function genreShares(ranges: Iterable<VerseIndexRange>): GenreShare[] {
  const totals = new Map<GenreId, number>()
  for (const range of ranges) {
    for (const book of BOOKS) {
      const bookRange = V.bookRange(book.id)
      const overlap = Math.min(range.end, bookRange.end) - Math.max(range.start, bookRange.start) + 1
      if (overlap > 0) {
        const genre = getBookGenre(book.id).id
        totals.set(genre, (totals.get(genre) ?? 0) + overlap)
      }
    }
  }
  const all = [...totals.values()].reduce((sum, value) => sum + value, 0)
  return GENRES.filter((genre) => totals.has(genre.id))
    .map((genre) => ({ genre: genre.id, verses: totals.get(genre.id)!, share: totals.get(genre.id)! / all }))
    .sort((a, b) => b.verses - a.verses)
}
