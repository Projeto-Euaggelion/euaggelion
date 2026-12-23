import { describe, expect, it } from "vitest"

import type { Check, Enrollment, Reflection } from "@/lib/db"
import { evaluateDay, readingDaysOn } from "@/lib/rewards"

let seq = 0
function plan(extra: Partial<Enrollment> = {}): Enrollment {
  seq += 1
  return {
    id: `e${seq}`,
    createdAt: "2027-03-01T00:00:00Z",
    updatedAt: "2027-03-01T00:00:00Z",
    planKind: "catalog",
    planId: "x",
    title: "Plano",
    days: [{ readings: ["Gen.1"] }, { readings: ["Gen.2", "Ps.1"] }, { readings: ["Gen.3"] }, { readings: ["Gen.4"] }],
    startDate: "2027-03-01",
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    missedPolicy: "keep",
    pauses: [],
    timeZone: "America/Sao_Paulo",
    status: "active",
    ...extra,
  }
}
const check = (e: Enrollment, dayIndex: number, readingIndex: number, localDate: string, deleted = false): Check => ({
  id: `c${++seq}`,
  createdAt: "",
  updatedAt: "",
  enrollmentId: e.id,
  dayIndex,
  readingIndex,
  localDate,
  ...(deleted ? { deletedAt: "x" } : {}),
})
const note = (e: Enrollment, dayIndex: number, localDate: string, text = "Deus falou comigo sobre a criação"): Reflection => ({
  id: `r${++seq}`,
  createdAt: "",
  updatedAt: "",
  enrollmentId: e.id,
  dayIndex,
  localDate,
  text,
})

describe("leitura do dia", () => {
  it("leu no dia e comentou: commented", () => {
    const e = plan()
    const result = evaluateDay([e], [check(e, 0, 0, "2027-03-01")], [note(e, 0, "2027-03-01")], "2027-03-01")
    expect(result.status).toBe("commented")
  })

  it("leu sem comentário (ou comentário curto demais): read", () => {
    const e = plan()
    const checks = [check(e, 0, 0, "2027-03-01")]
    expect(evaluateDay([e], checks, [], "2027-03-01").status).toBe("read")
    expect(evaluateDay([e], checks, [note(e, 0, "2027-03-01", "amém")], "2027-03-01").status).toBe("read")
  })

  it("dia em parte lido ou desmarcado: missed", () => {
    const e = plan()
    expect(evaluateDay([e], [check(e, 1, 0, "2027-03-02")], [note(e, 1, "2027-03-02")], "2027-03-02").status).toBe("missed")
    expect(evaluateDay([e], [check(e, 0, 0, "2027-03-01", true)], [], "2027-03-01").status).toBe("missed")
  })

  it("leitura atrasada não conta: ler o dia de ontem hoje não salva hoje", () => {
    const e = plan()
    const checks = [check(e, 0, 0, "2027-03-02")] // dia 0 era de 01/03
    expect(readingDaysOn(e, checks, "2027-03-02")).toEqual([1])
    expect(evaluateDay([e], checks, [note(e, 0, "2027-03-02")], "2027-03-02").status).toBe("missed")
  })

  it("comentário escrito em outra data não conta", () => {
    const e = plan()
    expect(evaluateDay([e], [check(e, 0, 0, "2027-03-01")], [note(e, 0, "2027-03-02")], "2027-03-01").status).toBe("read")
  })

  it("adiantado: o dia já lido antes não é leitura de hoje (nem cobra)", () => {
    const e = plan()
    const checks = [check(e, 0, 0, "2027-03-01"), check(e, 1, 0, "2027-03-01"), check(e, 1, 1, "2027-03-01")]
    expect(readingDaysOn(e, checks, "2027-03-02")).toEqual([])
    expect(evaluateDay([e], checks, [], "2027-03-02").status).toBe("rest")
  })

  it("folga da semana, pausa, antes do início e plano abandonado: rest", () => {
    // 2027-03-06 é sábado
    expect(evaluateDay([plan({ weekdays: [1, 2, 3, 4, 5] })], [], [], "2027-03-06").status).toBe("rest")
    expect(evaluateDay([plan({ pauses: [{ start: "2027-03-02" }] })], [], [], "2027-03-03").status).toBe("rest")
    expect(evaluateDay([plan({ startDate: "2027-03-10" })], [], [], "2027-03-03").status).toBe("rest")
    expect(evaluateDay([plan({ status: "abandoned" })], [], [], "2027-03-01").status).toBe("rest")
    expect(evaluateDay([plan({ deletedAt: "x" })], [], [], "2027-03-01").status).toBe("rest")
  })

  it("shift: a leitura de hoje é o próximo dia não lido", () => {
    const e = plan({ missedPolicy: "shift" })
    const checks = [check(e, 0, 0, "2027-03-01"), check(e, 1, 0, "2027-03-05"), check(e, 1, 1, "2027-03-05")]
    expect(evaluateDay([e], checks, [note(e, 1, "2027-03-05")], "2027-03-05").status).toBe("commented")
  })

  it("vários planos: basta um plano lido e comentado no dia", () => {
    const a = plan()
    const b = plan()
    const result = evaluateDay([a, b], [check(b, 0, 0, "2027-03-01")], [note(b, 0, "2027-03-01")], "2027-03-01")
    expect(result.status).toBe("commented")
    expect(result.readings.map((reading) => [reading.enrollmentId, reading.read])).toEqual([
      [a.id, false],
      [b.id, true],
    ])
  })

  it("o plano concluído no último dia ainda conta naquele dia", () => {
    const e = plan({ days: [{ readings: ["Gen.1"] }], status: "completed" })
    expect(evaluateDay([e], [check(e, 0, 0, "2027-03-01")], [note(e, 0, "2027-03-01")], "2027-03-01").status).toBe("commented")
    expect(evaluateDay([e], [check(e, 0, 0, "2027-03-01")], [], "2027-03-02").status).toBe("rest")
  })
})

describe("selos", async () => {
  const { computeBadges } = await import("@/lib/badges")

  it("só dias pontuados contam; ler sem comentar não", () => {
    const e = plan()
    const checks = [
      check(e, 0, 0, "2027-03-01"),
      check(e, 1, 0, "2027-03-02"),
      check(e, 1, 1, "2027-03-02"),
      check(e, 2, 0, "2027-03-03"),
    ]
    const notes = [note(e, 0, "2027-03-01"), note(e, 2, "2027-03-03"), note(e, 1, "2027-03-04")]
    const { badges, scored, streak } = computeBadges([e], checks, notes, [], "2027-03-03")
    expect(scored.dates).toEqual(["2027-03-01", "2027-03-03"])
    expect(streak.best).toBe(1) // 02/03 lido sem comentário quebra a sequência
    expect(badges.find((item) => item.id === "primeiro-dia")?.earned).toBe(true)
    expect(badges.find((item) => item.id === "sequencia-7")).toMatchObject({ current: 1, earned: false })
  })

  it("plano completo exige todos os dias pontuados", () => {
    const e = plan({ days: [{ readings: ["Jude.1"] }, { readings: ["Obad.1"] }], status: "completed" })
    const checks = [check(e, 0, 0, "2027-03-01"), check(e, 1, 0, "2027-03-02")]
    const all = computeBadges([e], checks, [note(e, 0, "2027-03-01"), note(e, 1, "2027-03-02")], [], "2027-03-02")
    expect(all.badges.find((item) => item.id === "plano-completo")?.earned).toBe(true)
    expect(all.streak.best).toBe(2)
    const nt = all.badges.find((item) => item.id === "novo-testamento")!
    expect(nt.current).toBe(25) // Judas tem 25 versículos
    const partial = computeBadges([e], checks, [note(e, 0, "2027-03-01")], [], "2027-03-02")
    expect(partial.badges.find((item) => item.id === "plano-completo")?.earned).toBe(false)
  })
})

describe("link do plano (Leia comigo)", async () => {
  const { decodeSharedPlan, encodeSharedPlan, sharedPlanFrom } = await import("@/lib/plan-link")
  const { generatePlan } = await import("@euaggelion/reading")

  it("ida e volta com um plano anual, em poucos KB", async () => {
    const e = plan({
      days: generatePlan({ kind: "canonical" }, { days: 365 }),
      title: "Capa a capa",
      planId: "capa-a-capa",
      durationLabel: "1 ano",
    })
    const fragment = await encodeSharedPlan(sharedPlanFrom(e))
    expect(fragment.length).toBeLessThan(12_000)
    const back = await decodeSharedPlan(`#${fragment}`)
    expect(back).toMatchObject({ kind: "catalog", planId: "capa-a-capa", title: "Capa a capa", startDate: e.startDate })
    expect(back?.days).toEqual(e.days.map((day) => ({ readings: [...day.readings] })))
  })

  it("plano personalizado não leva o id do aparelho; lixo é recusado", async () => {
    const fragment = await encodeSharedPlan(sharedPlanFrom(plan({ planKind: "custom", planId: "id-local" })))
    expect((await decodeSharedPlan(fragment))?.planId).toBeUndefined()
    expect(await decodeSharedPlan("#abc")).toBeNull()
    expect(await decodeSharedPlan("")).toBeNull()
  })
})
