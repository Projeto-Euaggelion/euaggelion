import { addDays, type LocalDate } from "./dates"

/*
 * Sequência de dias seguidos de leitura. Só os dias de leitura contam: um dia de folga (fora dos
 * dias da semana escolhidos, ou pausado) não quebra a sequência, e ler num dia de folga soma.
 * Hoje ainda não lido também não quebra: a sequência só cai quando o dia termina.
 */

export interface Streak {
  readonly current: number
  readonly best: number
  readonly readToday: boolean
}

export function computeStreak(
  activeDates: Iterable<LocalDate>,
  isReadingDate: (date: LocalDate) => boolean,
  today: LocalDate,
): Streak {
  const active = new Set([...activeDates].filter((date) => date <= today))
  const readToday = active.has(today)
  if (active.size === 0) return { current: 0, best: 0, readToday }

  const first = [...active].sort()[0]!
  let run = 0
  let best = 0
  for (let date = first; date <= today; date = addDays(date, 1)) {
    if (active.has(date)) {
      run += 1
    } else if (isReadingDate(date) && date < today) {
      run = 0
    }
    best = Math.max(best, run)
  }
  return { current: run, best, readToday }
}
