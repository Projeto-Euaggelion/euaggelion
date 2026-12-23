import { planStatus, type LocalDate } from "@euaggelion/reading"

import type { Check, Enrollment, Reflection } from "./db"
import { completedDays, scheduleSettings } from "./derived"

/*
 * Regra do lepto (fase 4), a mesma no aparelho e no servidor:
 * - a leitura do dia é o dia do plano marcado para a data (keep) ou o próximo não lido (shift),
 *   visto do começo do dia: o que já estava lido antes não conta, o que ficou atrasado também não;
 * - "lida no dia": todas as passagens daquele dia marcadas na própria data;
 * - "comentada": com o comentário do dia (o que Deus falou ao coração), escrito na mesma data;
 * - vale um lepto por dia do calendário, qualquer que seja o plano.
 *
 * Quem paga e cobra é o servidor (`planner_settle_day`); aqui só se decide a situação do dia.
 */

export const MIN_REFLECTION_LENGTH = 10
export const MAX_REFLECTION_LENGTH = 4000

export type DayStatus = "commented" | "read" | "missed" | "rest"

export interface DayEvaluation {
  status: DayStatus
  /** Planos com leitura neste dia, e o dia de cada um. */
  readings: { enrollmentId: string; dayIndex: number; read: boolean; commented: boolean }[]
}

export function isValidReflection(text: string | undefined): boolean {
  return (text?.trim().length ?? 0) >= MIN_REFLECTION_LENGTH
}

/** Dias do plano que são "a leitura de hoje" em `date` (vazio: folga, pausa, plano terminado). */
export function readingDaysOn(enrollment: Enrollment, checks: readonly Check[], date: LocalDate): number[] {
  if (enrollment.deletedAt || enrollment.status === "abandoned" || date < enrollment.startDate) return []
  const own = checks.filter((check) => check.enrollmentId === enrollment.id && !check.deletedAt)
  const before = completedDays(
    enrollment.days,
    own.filter((check) => check.localDate < date),
  )
  const status = planStatus(scheduleSettings(enrollment), before, date)
  if (status.paused || status.finished) return []
  return status.todayDays.filter((day) => !before.has(day))
}

export function evaluateDay(
  enrollments: readonly Enrollment[],
  checks: readonly Check[],
  reflections: readonly Reflection[],
  date: LocalDate,
): DayEvaluation {
  const readings: DayEvaluation["readings"] = []
  for (const enrollment of enrollments) {
    const days = readingDaysOn(enrollment, checks, date)
    if (days.length === 0) continue
    const completed = completedDays(
      enrollment.days,
      checks.filter((check) => check.enrollmentId === enrollment.id && !check.deletedAt),
    )
    for (const dayIndex of days) {
      const read = completed.get(dayIndex) === date
      const commented =
        read &&
        reflections.some(
          (reflection) =>
            !reflection.deletedAt &&
            reflection.enrollmentId === enrollment.id &&
            reflection.dayIndex === dayIndex &&
            reflection.localDate === date &&
            isValidReflection(reflection.text),
        )
      readings.push({ enrollmentId: enrollment.id, dayIndex, read, commented })
    }
  }
  const status: DayStatus = readings.some((reading) => reading.commented)
    ? "commented"
    : readings.some((reading) => reading.read)
      ? "read"
      : readings.length > 0
        ? "missed"
        : "rest"
  return { status, readings }
}
