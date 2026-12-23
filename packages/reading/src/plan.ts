import { formatReference, parseOsis, ptBooks, referenceRange, toOsis, type BookNames, type FormatOptions } from "@euaggelion/bible"

import { addDays, ALL_WEEKDAYS, weekdayOf, type LocalDate, type Weekday } from "./dates"
import { genreWeekTracks, orderTracks, type PlanOrder, type Track } from "./orders"
import { balancedPartition } from "./partition"
import { mergeUnits, refineUnits, unitReference, unitWeight, type ReadingUnit } from "./units"

/*
 * Planos: a lista de leituras de cada dia. Um plano gerado é calculado uma vez, quando a pessoa o
 * começa, e guardado junto com a inscrição (o catálogo pode mudar depois sem afetar quem já lê).
 */

/** Um dia do plano: uma ou mais leituras em OSIS (`Gen.1-Gen.3`, `Ps.119.1-Ps.119.88`), cada uma num livro. */
export interface PlanDay {
  readonly readings: readonly string[]
}

/** Versão do gerador: muda quando a distribuição mudar, para saber como um plano foi feito. */
export const GENERATOR_VERSION = 1

/** Durações prontas, em dias de calendário. */
export const DURATION_PRESETS = [
  { id: "30d", name: "30 dias", span: 30 },
  { id: "90d", name: "90 dias", span: 90 },
  { id: "100d", name: "100 dias", span: 100 },
  { id: "annual", name: "1 ano", span: 365 },
  { id: "biennial", name: "2 anos", span: 730 },
] as const

export type DurationPresetId = (typeof DURATION_PRESETS)[number]["id"]

/** Dias de leitura num período: só os dias da semana escolhidos contam. */
export function readingDaysInSpan(startDate: LocalDate, span: number, weekdays: readonly Weekday[] = ALL_WEEKDAYS): number {
  const chosen = new Set(weekdays)
  let count = 0
  for (let offset = 0; offset < span; offset += 1) if (chosen.has(weekdayOf(addDays(startDate, offset)))) count += 1
  return count
}

/**
 * Quando a trilha tem menos capítulos que dias, os capítulos mais longos são partidos ao meio (até
 * 1,5 pedaço por dia) para o gerador ter como equilibrar; os pedaços do mesmo dia voltam a ser
 * juntados. Num trecho muito curto (até 6 versículos por dia), a divisão é por versículo.
 */
function distribute(units: readonly ReadingUnit[], days: number): ReadingUnit[][] {
  const verses = units.reduce((sum, unit) => sum + unitWeight(unit), 0)
  const pieces = verses <= days * 6 ? verses : Math.ceil(days * 1.5)
  const refined = units.length >= days ? [...units] : refineUnits(units, Math.min(verses, pieces))
  const starts = balancedPartition(refined.map(unitWeight), days)
  return starts.map((start, day) => refined.slice(start, starts[day + 1] ?? refined.length))
}

function toReadings(units: readonly ReadingUnit[]): string[] {
  return mergeUnits(units).map((unit) => toOsis(unitReference(unit)))
}

function combine(trackDays: readonly ReadingUnit[][][], days: number): PlanDay[] {
  return Array.from({ length: days }, (_, day) => ({ readings: trackDays.flatMap((track) => toReadings(track[day]!)) }))
}

export interface GenerateOptions {
  /** Número de dias de leitura. */
  readonly days: number
  /**
   * Para a ordem "gênero do dia": a data do 1º dia. Os dias do plano seguem o calendário a partir
   * dela, todos os dias da semana.
   */
  readonly startDate?: LocalDate
}

/** Gera os dias de um plano: cada trilha distribuída pelos dias, equilibrando versículos. */
export function generatePlan(order: PlanOrder, { days, startDate }: GenerateOptions): PlanDay[] {
  if (!Number.isInteger(days) || days < 1) throw new RangeError(`Número de dias inválido: ${days}`)
  if (order.kind !== "genre-week") {
    const tracks: Track[] = orderTracks(order)
    return combine(
      tracks.map((track) => distribute(track.units, days)),
      days,
    )
  }

  if (!startDate) throw new RangeError("A ordem por gênero do dia precisa da data de início.")
  const tracks = genreWeekTracks()
  const weekdays = Array.from({ length: days }, (_, offset) => weekdayOf(addDays(startDate, offset)))
  const perWeekday = new Map<Weekday, ReadingUnit[][]>()
  for (const weekday of ALL_WEEKDAYS) {
    const count = weekdays.filter((value) => value === weekday).length
    if (count === 0) throw new RangeError("A ordem por gênero do dia precisa de ao menos uma semana.")
    perWeekday.set(weekday, distribute(tracks[weekday].units, count))
  }
  const used = new Map<Weekday, number>()
  return weekdays.map((weekday) => {
    const index = used.get(weekday) ?? 0
    used.set(weekday, index + 1)
    return { readings: toReadings(perWeekday.get(weekday)![index]!) }
  })
}

/** Os versículos de uma leitura em OSIS, ou `undefined` se ela não existe. */
export function readingRange(reading: string): ReadingUnit | undefined {
  const reference = parseOsis(reading)
  return reference ? referenceRange(reference) : undefined
}

export function dayVerseCount(day: PlanDay): number {
  return day.readings.reduce((sum, reading) => {
    const range = readingRange(reading)
    return sum + (range ? unitWeight(range) : 0)
  }, 0)
}

/**
 * Segundos estimados por versículo: a Bíblia (31.102 versículos) leva cerca de 70 horas em leitura
 * silenciosa atenta. É uma estimativa para o "~12 min por dia" do catálogo, não uma meta.
 */
export const SECONDS_PER_VERSE = 8

export function estimateReadingSeconds(verses: number): number {
  return Math.round(verses * SECONDS_PER_VERSE)
}

/** Uma leitura para exibição: `Gênesis 1–3`, `Salmo 119:1–88` (ou abreviada: `Gn 1–3`). */
export function formatReading(reading: string, names: BookNames = ptBooks, options?: FormatOptions): string {
  const reference = parseOsis(reading)
  return reference ? formatReference(reference, names, options) : reading
}
