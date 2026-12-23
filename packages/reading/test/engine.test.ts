import { CANONICAL_VERSIFICATION as V, parseOsis } from "@euaggelion/bible"
import { describe, expect, it } from "vitest"

import {
  ALL_WEEKDAYS,
  balancedPartition,
  chronologicalTrack,
  computeStreak,
  dayVerseCount,
  DURATION_PRESETS,
  formatReading,
  GENRE_WEEK,
  generatePlan,
  genreShares,
  isLocalDate,
  orderTracks,
  orderVerseCount,
  parseManualDay,
  planStatus,
  readingDaysInSpan,
  readingLinks,
  readingRange,
  scheduledDates,
  todayIn,
  weekdayOf,
  weekSummary,
  type LocalDate,
  type PlanDay,
  type PlanOrder,
  type ScheduleSettings,
  type Weekday,
} from "../src"

/** Quantas vezes cada versículo aparece nas leituras do plano. */
function coverage(days: readonly PlanDay[]): Uint8Array {
  const seen = new Uint8Array(V.verseCount)
  for (const day of days) {
    for (const reading of day.readings) {
      const range = readingRange(reading)
      expect(range, `leitura inválida: ${reading}`).toBeDefined()
      for (let index = range!.start; index <= range!.end; index += 1) seen[index]! += 1
    }
  }
  return seen
}

function expectEachVerseOnce(days: readonly PlanDay[], expectedVerses: number) {
  const seen = coverage(days)
  expect(seen.some((count) => count > 1), "algum versículo aparece duas vezes").toBe(false)
  expect(seen.reduce((sum, count) => sum + count, 0)).toBe(expectedVerses)
}

const WHOLE_BIBLE_ORDERS: PlanOrder[] = [
  { kind: "canonical" },
  { kind: "chronological" },
  { kind: "mixed", preset: "ot-nt" },
  { kind: "mixed", preset: "ot-nt-wisdom" },
  { kind: "mixed", preset: "four-tracks" },
]

describe("datas", () => {
  it("valida datas reais e calcula o dia da semana", () => {
    expect(isLocalDate("2026-12-23")).toBe(true)
    expect(isLocalDate("2026-02-30")).toBe(false)
    expect(isLocalDate("23/12/2026")).toBe(false)
    expect(weekdayOf("2026-12-23")).toBe(3) // quarta-feira
    expect(weekdayOf("1970-01-01")).toBe(4)
  })

  it("hoje depende do fuso, não do relógio do servidor", () => {
    const now = new Date("2026-12-23T02:00:00Z")
    expect(todayIn("America/Sao_Paulo", now)).toBe("2026-12-22")
    expect(todayIn("Europe/Lisbon", now)).toBe("2026-12-23")
  })
})

describe("partição equilibrada", () => {
  it("divide em grupos contíguos, não vazios e equilibrados", () => {
    const weights = [5, 5, 5, 5, 20, 5, 5, 5, 5]
    const starts = balancedPartition(weights, 3)
    expect(starts).toEqual([0, 4, 5])
    expect(balancedPartition([1, 1, 1], 3)).toEqual([0, 1, 2])
  })

  it("recusa mais grupos que elementos", () => {
    expect(() => balancedPartition([1, 2], 3)).toThrow(RangeError)
  })
})

describe("gerador de planos", () => {
  for (const order of WHOLE_BIBLE_ORDERS) {
    for (const { name, span } of DURATION_PRESETS) {
      it(`${order.kind}${"preset" in order ? ` (${order.preset})` : ""} em ${name}: cada versículo uma vez`, () => {
        const days = generatePlan(order, { days: span })
        expect(days).toHaveLength(span)
        expect(days.every((day) => day.readings.length > 0)).toBe(true)
        expectEachVerseOnce(days, V.verseCount)
      })
    }
  }

  it("capa a capa anual: dias equilibrados, capítulos inteiros", () => {
    const days = generatePlan({ kind: "canonical" }, { days: 365 })
    const counts = days.map(dayVerseCount)
    const average = V.verseCount / 365
    expect(Math.max(...counts)).toBeLessThan(average * 2.2) // o maior dia é o do Salmo 119
    expect(Math.min(...counts)).toBeGreaterThan(average * 0.4)
    expect(days[0]!.readings).toEqual(["Gen.1-Gen.3"])
    expect(days.at(-1)!.readings.at(-1)).toMatch(/^Rev\./)
    // sem capítulos cortados: toda leitura começa no versículo 1 e termina no último
    for (const reading of days.flatMap((day) => day.readings)) expect(parseOsis(reading)?.verse).toBeUndefined()
  })

  it("cronológico: as leituras seguem a sequência cronológica", () => {
    const days = generatePlan({ kind: "chronological" }, { days: 365 })
    const read = days.flatMap((day) => day.readings.map((reading) => readingRange(reading)!.start))
    const sequence = chronologicalTrack().units.map((unit) => unit.start)
    let position = -1
    for (const start of read) {
      const next = sequence.indexOf(start, position + 1)
      expect(next, `fora de ordem: ${V.refAt(start).book} ${V.refAt(start).chapter}`).toBeGreaterThan(position)
      position = next
    }
    expect(days[0]!.readings[0]).toMatch(/^Gen\.1/)
    expect(days.at(-1)!.readings.at(-1)).toMatch(/^Rev\./)
  })

  it("misto: cada dia tem um trecho de cada trilha", () => {
    const tracks = orderTracks({ kind: "mixed", preset: "ot-nt-wisdom" })
    const days = generatePlan({ kind: "mixed", preset: "ot-nt-wisdom" }, { days: 365 })
    for (const day of days) {
      const books = day.readings.map((reading) => parseOsis(reading)!.book)
      expect(books.some((book) => book === "Ps" || book === "Prov")).toBe(true)
      expect(books.some((book) => V.bookRange(book).start >= V.bookRange("Matt").start)).toBe(true)
      expect(day.readings.length).toBeGreaterThanOrEqual(tracks.length)
    }
  })

  it("gêneros e livros: só o trecho escolhido", () => {
    const prophets = generatePlan({ kind: "genres", genres: ["minor-prophets"] }, { days: 30 })
    expectEachVerseOnce(prophets, orderVerseCount({ kind: "genres", genres: ["minor-prophets"] }))
    expect(prophets[0]!.readings[0]).toMatch(/^Hos\./)

    // trecho curto em muitos dias: os capítulos são partidos por versículos
    const philemon = generatePlan({ kind: "books", books: ["Phlm"] }, { days: 5 })
    expectEachVerseOnce(philemon, 25)
    expect(philemon.map(dayVerseCount).every((verses) => verses >= 4 && verses <= 6)).toBe(true)
    expect(() => generatePlan({ kind: "books", books: ["Phlm"] }, { days: 26 })).toThrow(RangeError)
  })

  it("gênero do dia: cada data lê o gênero do seu dia da semana", () => {
    const startDate = "2027-01-04" // segunda-feira
    const days = generatePlan({ kind: "genre-week" }, { days: 365, startDate })
    expectEachVerseOnce(days, V.verseCount)
    days.forEach((day, offset) => {
      const weekday = ((weekdayOf(startDate) + offset) % 7) as Weekday
      for (const reading of day.readings) expect(GENRE_WEEK[weekday].books).toContain(parseOsis(reading)!.book)
    })
    expect(() => generatePlan({ kind: "genre-week" }, { days: 365 })).toThrow(RangeError)
  })

  it("os 66 livros entram no gênero do dia uma vez", () => {
    const books = ALL_WEEKDAYS.flatMap((weekday) => GENRE_WEEK[weekday].books)
    expect(new Set(books).size).toBe(66)
    expect(books).toHaveLength(66)
  })

  it("é rápido o bastante para rodar no navegador", () => {
    const started = performance.now()
    generatePlan({ kind: "chronological" }, { days: 730 })
    expect(performance.now() - started).toBeLessThan(1500)
  })

  it("dias de leitura num período", () => {
    expect(readingDaysInSpan("2027-01-04", 365)).toBe(365)
    expect(readingDaysInSpan("2027-01-04", 7, [1, 2, 3, 4, 5])).toBe(5)
    expect(readingDaysInSpan("2027-01-04", 365, [1, 2, 3, 4, 5])).toBe(261)
  })
})

describe("calendário", () => {
  const weekdaysOnly: ScheduleSettings = {
    startDate: "2027-01-02", // sábado
    weekdays: [1, 2, 3, 4, 5],
    missedPolicy: "keep",
    pauses: [],
    dayCount: 10,
  }
  const done = (entries: [number, LocalDate][]) => new Map(entries)

  it("keep: os dias caem só nos dias da semana escolhidos", () => {
    const dates = scheduledDates(weekdaysOnly)
    expect(dates.slice(0, 6)).toEqual(["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-11"])
  })

  it("keep: dias não lidos ficam atrasados", () => {
    const status = planStatus(weekdaysOnly, done([[0, "2027-01-04"]]), "2027-01-07")
    expect(status.overdue).toEqual([1, 2])
    expect(status.todayDays).toEqual([3])
    expect(status.current).toBe(1)
    expect(status.dueToday).toBe(true)
    expect(status.projectedEnd).toBe("2027-01-15")
  })

  it("keep: num dia de folga nada é devido", () => {
    const status = planStatus(weekdaysOnly, done([]), "2027-01-09") // sábado
    expect(status.todayDays).toEqual([])
    expect(status.dueToday).toBe(false)
    expect(status.overdue).toEqual([0, 1, 2, 3, 4])
  })

  it("pausa empurra o calendário; pausa sem fim deixa o fim em aberto", () => {
    const paused = { ...weekdaysOnly, pauses: [{ start: "2027-01-05", end: "2027-01-07" }] }
    expect(scheduledDates(paused).slice(0, 3)).toEqual(["2027-01-04", "2027-01-07", "2027-01-08"])
    const open = { ...weekdaysOnly, pauses: [{ start: "2027-01-06" }] }
    expect(scheduledDates(open).slice(0, 3)).toEqual(["2027-01-04", "2027-01-05", undefined])
    const status = planStatus(open, done([]), "2027-01-07")
    expect(status.paused).toBe(true)
    expect(status.dueToday).toBe(false)
    expect(status.projectedEnd).toBeUndefined()
  })

  it("shift: o próximo dia não lido é o de hoje e o fim se recalcula", () => {
    const shift: ScheduleSettings = { ...weekdaysOnly, missedPolicy: "shift" }
    const behind = planStatus(shift, done([[0, "2027-01-04"]]), "2027-01-07")
    expect(behind.current).toBe(1)
    expect(behind.todayDays).toEqual([1])
    expect(behind.overdue).toEqual([])
    expect(behind.dueToday).toBe(true)
    // faltam 9 dias de leitura a partir de quinta 07/01: 07, 08, 11-15, 18, 19
    expect(behind.projectedEnd).toBe("2027-01-19")

    const readToday = planStatus(shift, done([[0, "2027-01-04"], [1, "2027-01-07"]]), "2027-01-07")
    expect(readToday.dueToday).toBe(false)
    expect(readToday.projectedEnd).toBe("2027-01-19")
  })

  it("plano concluído", () => {
    const all = done(Array.from({ length: 10 }, (_, day) => [day, "2027-01-20"] as [number, LocalDate]))
    const status = planStatus(weekdaysOnly, all, "2027-01-21")
    expect(status.finished).toBe(true)
    expect(status.current).toBeUndefined()
    expect(status.dueToday).toBe(false)
  })
})

describe("sequência de dias", () => {
  const weekdays = (date: LocalDate) => [1, 2, 3, 4, 5].includes(weekdayOf(date))

  it("folga não quebra; hoje ainda não lido não quebra; um dia perdido quebra", () => {
    // seg 04 a sex 08 lidos, fim de semana de folga, seg 11 lido; hoje é ter 12, ainda não lido
    const active = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-11"]
    expect(computeStreak(active, weekdays, "2027-01-12")).toEqual({ current: 6, best: 6, readToday: false })
    // ter 12 passou sem leitura: na quarta a sequência zerou
    expect(computeStreak(active, weekdays, "2027-01-13")).toEqual({ current: 0, best: 6, readToday: false })
    expect(computeStreak([...active, "2027-01-13"], weekdays, "2027-01-13")).toEqual({ current: 1, best: 6, readToday: true })
  })

  it("ler num dia de folga soma", () => {
    const active = ["2027-01-08", "2027-01-09", "2027-01-11"]
    expect(computeStreak(active, weekdays, "2027-01-11").current).toBe(3)
  })
})

describe("estatísticas", () => {
  it("resumo da semana", () => {
    const sessions = [
      { localDate: "2027-01-04", durationSec: 600 },
      { localDate: "2027-01-04", durationSec: 300 },
      { localDate: "2027-01-06", durationSec: 1800 },
      { localDate: "2026-12-31", durationSec: 999 }, // outra semana
    ]
    const week = weekSummary(sessions, "2027-01-06", 1) // semana de segunda
    expect(week.days.map((day) => day.date)).toEqual(["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"])
    expect(week.days[0]).toEqual({ date: "2027-01-04", seconds: 900, sessions: 2 })
    expect(week.totalSeconds).toBe(2700)
    expect(week.averageSeconds).toBe(900) // 3 dias até hoje
    expect(week.peak).toBe("2027-01-06")
  })

  it("distribuição por gênero", () => {
    const shares = genreShares([readingRange("John.3")!, readingRange("Ps.23")!, readingRange("Ps.24")!])
    expect(shares.map((share) => share.genre)).toEqual(["gospels", "poetry"])
    expect(shares[0]!.verses).toBe(36)
    expect(shares.reduce((sum, share) => sum + share.share, 0)).toBeCloseTo(1)
  })
})

describe("plano manual, exibição e links", () => {
  it("lê passagens digitadas em português", () => {
    expect(parseManualDay("Jo 3; Sl 23\n1co 13:4-7")).toEqual({ ok: true, readings: ["John.3", "Ps.23", "1Cor.13.4-1Cor.13.7"] })
    const result = parseManualDay("Jo 22; Sl 23")
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors).toEqual([{ input: "Jo 22", error: { kind: "no-such-chapter", book: "John", chapter: 22, chapters: 21 } }])
    expect(parseManualDay("  ").ok).toBe(false)
  })

  it("formata leituras em pt-BR", () => {
    expect(formatReading("Gen.1-Gen.3")).toBe("Gênesis 1–3")
    expect(formatReading("Ps.119.1-Ps.119.88", undefined, { abbreviated: true })).toBe("Sl 119:1–88")
  })

  it("um link por capítulo no biblia.publica", () => {
    expect(readingLinks("Gen.1-Gen.3").map((link) => link.url)).toEqual([
      "https://biblia.euaggelion.com.br/#/blivre/gn/1",
      "https://biblia.euaggelion.com.br/#/blivre/gn/2",
      "https://biblia.euaggelion.com.br/#/blivre/gn/3",
    ])
    expect(readingLinks("Ps.119.1-Ps.119.88", "alm1911")).toEqual([
      { book: "Ps", chapter: 119, url: "https://biblia.euaggelion.com.br/#/alm1911/sl/119" },
    ])
  })
})
