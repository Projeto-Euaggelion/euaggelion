import {
  dayVerseCount,
  estimateReadingSeconds,
  readingRange,
  type LocalDate,
  type PlanDay,
  type ScheduleSettings,
} from "@euaggelion/reading"
import type { VerseIndexRange } from "@euaggelion/bible"

import type { Check, Enrollment, ReadingSession } from "./db"

/*
 * Cálculos sobre os dados locais (sem acesso ao banco): o que está lido, o progresso e as datas
 * com atividade. Ficam fora dos componentes para serem testados.
 */

export function scheduleSettings(enrollment: Pick<Enrollment, "startDate" | "weekdays" | "missedPolicy" | "pauses" | "days">): ScheduleSettings {
  return {
    startDate: enrollment.startDate,
    weekdays: enrollment.weekdays,
    missedPolicy: enrollment.missedPolicy,
    pauses: enrollment.pauses,
    dayCount: enrollment.days.length,
  }
}

const key = (dayIndex: number, readingIndex: number) => `${dayIndex}:${readingIndex}`

/** As leituras marcadas de uma inscrição (`"dia:leitura"` → data em que foi marcada). */
export function checkedReadings(checks: readonly Check[]): Map<string, LocalDate> {
  const checked = new Map<string, LocalDate>()
  for (const check of checks) {
    if (check.deletedAt) continue
    const id = key(check.dayIndex, check.readingIndex)
    const previous = checked.get(id)
    if (!previous || check.localDate > previous) checked.set(id, check.localDate)
  }
  return checked
}

export function isReadingChecked(checked: ReadonlyMap<string, LocalDate>, dayIndex: number, readingIndex: number): boolean {
  return checked.has(key(dayIndex, readingIndex))
}

/** Dias concluídos (todas as leituras marcadas) → data da última marcação do dia. */
export function completedDays(days: readonly PlanDay[], checks: readonly Check[]): Map<number, LocalDate> {
  const checked = checkedReadings(checks)
  const completed = new Map<number, LocalDate>()
  days.forEach((day, dayIndex) => {
    let latest: LocalDate | undefined
    for (let readingIndex = 0; readingIndex < day.readings.length; readingIndex += 1) {
      const date = checked.get(key(dayIndex, readingIndex))
      if (!date) return
      if (!latest || date > latest) latest = date
    }
    if (latest) completed.set(dayIndex, latest)
  })
  return completed
}

export interface Progress {
  totalVerses: number
  readVerses: number
  /** 0 a 1. */
  fraction: number
  remainingSeconds: number
}

export function enrollmentProgress(days: readonly PlanDay[], checks: readonly Check[]): Progress {
  const checked = checkedReadings(checks)
  let totalVerses = 0
  let readVerses = 0
  days.forEach((day, dayIndex) => {
    day.readings.forEach((reading, readingIndex) => {
      const range = readingRange(reading)
      const verses = range ? range.end - range.start + 1 : 0
      totalVerses += verses
      if (checked.has(key(dayIndex, readingIndex))) readVerses += verses
    })
  })
  return {
    totalVerses,
    readVerses,
    fraction: totalVerses ? readVerses / totalVerses : 0,
    remainingSeconds: estimateReadingSeconds(totalVerses - readVerses),
  }
}

/** Tempo estimado de leitura de um dia, em segundos. */
export function dayEstimateSeconds(day: PlanDay): number {
  return estimateReadingSeconds(dayVerseCount(day))
}

/** Os trechos lidos (para a distribuição por gênero). */
export function readRanges(enrollments: readonly Enrollment[], checks: readonly Check[]): VerseIndexRange[] {
  const byEnrollment = new Map(enrollments.map((enrollment) => [enrollment.id, enrollment]))
  const ranges: VerseIndexRange[] = []
  for (const check of checks) {
    if (check.deletedAt) continue
    const reading = byEnrollment.get(check.enrollmentId)?.days[check.dayIndex]?.readings[check.readingIndex]
    const range = reading ? readingRange(reading) : undefined
    if (range) ranges.push(range)
  }
  return ranges
}

/** Datas com alguma leitura (marcação ou tempo registrado). */
export function activityDates(checks: readonly Check[], sessions: readonly ReadingSession[]): Set<LocalDate> {
  const dates = new Set<LocalDate>()
  for (const check of checks) if (!check.deletedAt) dates.add(check.localDate)
  for (const session of sessions) if (!session.deletedAt && session.durationSec > 0) dates.add(session.localDate)
  return dates
}
