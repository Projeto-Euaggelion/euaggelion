import { CANONICAL_VERSIFICATION } from "@euaggelion/bible"
import { computeStreak, isReadingDate, type LocalDate } from "@euaggelion/reading"

import type { Check, Enrollment, ReadingSession, Reflection } from "./db"
import { readRanges, scheduleSettings } from "./derived"
import { evaluateDay } from "./rewards"

/*
 * Selos (fase 4): conquistas visuais, separadas dos leptos. Só contam os dias "pontuados": a
 * leitura do dia feita no próprio dia e com o comentário. Ler sem comentar conclui o dia, mas não
 * pontua; leitura atrasada também não. Tudo calculado no aparelho, sobre os dados locais.
 */

export interface Badge {
  id: string
  title: string
  description: string
  /** Quanto falta: `current` de `target`. */
  current: number
  target: number
  earned: boolean
  group: "inicio" | "sequencia" | "dias" | "biblia" | "tempo"
}

export interface ScoredDays {
  /** Datas pontuadas. */
  dates: LocalDate[]
  /** As leituras que pontuaram (marcações daquele dia do plano naquela data). */
  checks: Check[]
  /** Planos concluídos com todos os dias pontuados. */
  perfectPlans: number
  /** Tempo cronometrado nos dias pontuados. */
  seconds: number
}

/** Os dias pontuados (só datas com comentário podem pontuar: é por elas que a busca começa). */
export function scoredDays(
  enrollments: readonly Enrollment[],
  checks: readonly Check[],
  reflections: readonly Reflection[],
  sessions: readonly ReadingSession[],
): ScoredDays {
  const live = enrollments.filter((enrollment) => !enrollment.deletedAt)
  const liveChecks = checks.filter((check) => !check.deletedAt)
  const candidates = [...new Set(reflections.filter((item) => !item.deletedAt).map((item) => item.localDate))].sort()
  const dates: LocalDate[] = []
  const scored = new Set<string>()
  for (const date of candidates) {
    const evaluation = evaluateDay(live, liveChecks, reflections, date)
    const days = evaluation.readings.filter((reading) => reading.commented)
    if (days.length === 0) continue
    dates.push(date)
    for (const day of days) scored.add(`${day.enrollmentId}:${day.dayIndex}`)
  }
  const scoredChecks = liveChecks.filter((check) => scored.has(`${check.enrollmentId}:${check.dayIndex}`))
  const perfectPlans = live.filter(
    (enrollment) =>
      enrollment.status === "completed" && enrollment.days.every((_, index) => scored.has(`${enrollment.id}:${index}`)),
  ).length
  const dateSet = new Set(dates)
  const seconds = sessions
    .filter((session) => !session.deletedAt && dateSet.has(session.localDate))
    .reduce((sum, session) => sum + session.durationSec, 0)
  return { dates, checks: scoredChecks, perfectPlans, seconds }
}

const NT_START = CANONICAL_VERSIFICATION.bookRange("Matt").start
const TOTAL = CANONICAL_VERSIFICATION.bookRange("Rev").end + 1

/** Versículos distintos lidos em dias pontuados, no AT e no NT. */
export function scoredCoverage(enrollments: readonly Enrollment[], scored: ScoredDays) {
  const read = new Uint8Array(TOTAL)
  for (const range of readRanges(enrollments, scored.checks)) read.fill(1, range.start, range.end + 1)
  let ot = 0
  let nt = 0
  for (let index = 0; index < TOTAL; index += 1) {
    if (!read[index]) continue
    if (index < NT_START) ot += 1
    else nt += 1
  }
  return { ot, nt, otTotal: NT_START, ntTotal: TOTAL - NT_START }
}

export function computeBadges(
  enrollments: readonly Enrollment[],
  checks: readonly Check[],
  reflections: readonly Reflection[],
  sessions: readonly ReadingSession[],
  today: LocalDate,
): { badges: Badge[]; scored: ScoredDays; streak: { current: number; best: number } } {
  const scored = scoredDays(enrollments, checks, reflections, sessions)
  const settings = enrollments.filter((item) => !item.deletedAt && item.status === "active").map(scheduleSettings)
  const readingDay = (date: LocalDate) => settings.length === 0 || settings.some((item) => isReadingDate(item, date))
  const streak = computeStreak(scored.dates, readingDay, today)
  const coverage = scoredCoverage(enrollments, scored)
  const hours = Math.floor(scored.seconds / 3600)
  const total = scored.dates.length

  const badge = (
    id: string,
    group: Badge["group"],
    title: string,
    description: string,
    current: number,
    target: number,
  ): Badge => ({ id, group, title, description, current: Math.min(current, target), target, earned: current >= target })

  return {
    scored,
    streak: { current: streak.current, best: streak.best },
    badges: [
      badge("primeiro-dia", "inicio", "Primeiro passo", "A primeira leitura do dia com comentário.", total, 1),
      badge("sequencia-7", "sequencia", "Uma semana", "7 dias de leitura seguidos, pontuados.", streak.best, 7),
      badge("sequencia-30", "sequencia", "Um mês", "30 dias de leitura seguidos, pontuados.", streak.best, 30),
      badge("sequencia-100", "sequencia", "Cem dias", "100 dias de leitura seguidos, pontuados.", streak.best, 100),
      badge("sequencia-365", "sequencia", "Um ano", "365 dias de leitura seguidos, pontuados.", streak.best, 365),
      badge("dias-40", "dias", "Quarenta dias", "40 dias pontuados ao todo.", total, 40),
      badge("dias-365", "dias", "Trezentos e sessenta e cinco", "365 dias pontuados ao todo.", total, 365),
      badge(
        "plano-completo",
        "dias",
        "Plano completo",
        "Um plano concluído com todos os dias pontuados.",
        scored.perfectPlans,
        1,
      ),
      badge("novo-testamento", "biblia", "Novo Testamento", "Todo o NT lido em dias pontuados.", coverage.nt, coverage.ntTotal),
      badge(
        "antigo-testamento",
        "biblia",
        "Antigo Testamento",
        "Todo o AT lido em dias pontuados.",
        coverage.ot,
        coverage.otTotal,
      ),
      badge(
        "biblia",
        "biblia",
        "Bíblia inteira",
        "Toda a Bíblia lida em dias pontuados.",
        coverage.ot + coverage.nt,
        coverage.otTotal + coverage.ntTotal,
      ),
      badge("horas-10", "tempo", "Dez horas", "10 horas de leitura cronometrada em dias pontuados.", hours, 10),
      badge("horas-100", "tempo", "Cem horas", "100 horas de leitura cronometrada em dias pontuados.", hours, 100),
    ],
  }
}
