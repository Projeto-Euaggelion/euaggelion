import { addDays, diffDays, weekdayOf, type LocalDate, type Weekday } from "./dates"

/*
 * Calendário de uma inscrição num plano: em que data cai cada dia do plano, o que é "hoje", o que
 * está atrasado e quando o plano deve terminar.
 */

export type MissedPolicy =
  /** As datas não mudam: dias não lidos ficam atrasados. */
  | "keep"
  /** O calendário anda: o próximo dia não lido é sempre o de hoje, e o fim se recalcula. */
  | "shift"

/** Período pausado: de `start` (inclusive) até `end` (exclusive, o dia da retomada); sem `end`, ainda pausado. */
export interface Pause {
  readonly start: LocalDate
  readonly end?: LocalDate
}

export interface ScheduleSettings {
  readonly startDate: LocalDate
  readonly weekdays: readonly Weekday[]
  readonly missedPolicy: MissedPolicy
  readonly pauses: readonly Pause[]
  /** Quantos dias o plano tem. */
  readonly dayCount: number
}

/** Limite de segurança: nenhum plano passa de 20 anos de calendário. */
const MAX_SPAN = 366 * 20

export function isPaused(settings: ScheduleSettings, date: LocalDate): boolean {
  return settings.pauses.some((pause) => date >= pause.start && (pause.end === undefined || date < pause.end))
}

/** `true` se a data é um dia de leitura: dia da semana escolhido, não pausado, a partir do início. */
export function isReadingDate(settings: ScheduleSettings, date: LocalDate): boolean {
  return date >= settings.startDate && settings.weekdays.includes(weekdayOf(date)) && !isPaused(settings, date)
}

/** As próximas `count` datas de leitura a partir de `from` (inclusive). Para numa pausa sem fim. */
export function readingDatesFrom(settings: ScheduleSettings, from: LocalDate, count: number): LocalDate[] {
  if (settings.weekdays.length === 0) return []
  const dates: LocalDate[] = []
  const openPause = settings.pauses.find((pause) => pause.end === undefined)
  for (let offset = 0; dates.length < count && offset < MAX_SPAN; offset += 1) {
    const date = addDays(from, offset)
    if (openPause && date >= openPause.start) break
    if (isReadingDate(settings, date)) dates.push(date)
  }
  return dates
}

/** A data de cada dia do plano na política `keep` (`undefined` depois de uma pausa sem fim). */
export function scheduledDates(settings: ScheduleSettings): (LocalDate | undefined)[] {
  const dates: (LocalDate | undefined)[] = readingDatesFrom(settings, settings.startDate, settings.dayCount)
  while (dates.length < settings.dayCount) dates.push(undefined)
  return dates
}

export interface PlanStatus {
  readonly today: LocalDate
  readonly completedCount: number
  readonly finished: boolean
  readonly paused: boolean
  /** O dia a ler agora: o primeiro atrasado, o de hoje ou o próximo (`undefined` se terminou). */
  readonly current?: number
  /** Dias do plano marcados para hoje (`keep`) ou o próximo dia (`shift`, num dia de leitura). */
  readonly todayDays: readonly number[]
  /** Dias com data passada e não concluídos (só `keep`). */
  readonly overdue: readonly number[]
  /** Ainda há leitura devida hoje: o que os lembretes consultam. */
  readonly dueToday: boolean
  /** Data prevista do último dia (`undefined` se pausado sem data de retomada). */
  readonly projectedEnd?: LocalDate
}

/**
 * Situação do plano numa data. `completed` mapeia cada dia concluído do plano para a data local em
 * que foi concluído.
 */
export function planStatus(settings: ScheduleSettings, completed: ReadonlyMap<number, LocalDate>, today: LocalDate): PlanStatus {
  const completedCount = [...completed.keys()].filter((day) => day >= 0 && day < settings.dayCount).length
  const finished = completedCount >= settings.dayCount
  const paused = isPaused(settings, today)
  const firstIncomplete = Array.from({ length: settings.dayCount }, (_, day) => day).find((day) => !completed.has(day))
  const readingToday = isReadingDate(settings, today)
  const readToday = [...completed.values()].includes(today)

  if (settings.missedPolicy === "keep") {
    const dates = scheduledDates(settings)
    const overdue: number[] = []
    const todayDays: number[] = []
    dates.forEach((date, day) => {
      if (date === undefined) return
      if (date < today && !completed.has(day)) overdue.push(day)
      if (date === today) todayDays.push(day)
    })
    const pendingToday = todayDays.filter((day) => !completed.has(day))
    const upcoming = dates.findIndex((date, day) => date !== undefined && date > today && !completed.has(day))
    const current = overdue[0] ?? pendingToday[0] ?? (upcoming >= 0 ? upcoming : firstIncomplete)
    return {
      today,
      completedCount,
      finished,
      paused,
      current: finished ? undefined : current,
      todayDays,
      overdue,
      dueToday: !finished && !paused && pendingToday.length > 0,
      projectedEnd: dates.at(-1),
    }
  }

  // shift: o próximo dia não lido é o de hoje.
  const remaining = settings.dayCount - completedCount
  const from = readToday ? addDays(today, 1) : today
  const projected = remaining > 0 ? readingDatesFrom(settings, from < settings.startDate ? settings.startDate : from, remaining) : []
  return {
    today,
    completedCount,
    finished,
    paused,
    current: finished ? undefined : firstIncomplete,
    todayDays: !finished && readingToday && firstIncomplete !== undefined ? [firstIncomplete] : [],
    overdue: [],
    dueToday: !finished && readingToday && !readToday,
    projectedEnd: remaining === 0 ? [...completed.values()].sort().at(-1) : projected.length === remaining ? projected.at(-1) : undefined,
  }
}

/** Dias de calendário entre hoje e o fim previsto (para "faltam 42 dias"). */
export function daysUntil(today: LocalDate, end: LocalDate | undefined): number | undefined {
  return end === undefined ? undefined : Math.max(0, diffDays(today, end))
}
