import { describe, expect, it } from "vitest"

import type { Check, Enrollment } from "@/lib/db"
import { reminderMessage, runReminders, type DueReminder, type ReminderStore } from "@/lib/server/reminders"

const all = [0, 1, 2, 3, 4, 5, 6] as const
let seq = 0
function enrollment(extra: Partial<Enrollment> = {}): Enrollment {
  seq += 1
  return {
    id: `e${seq}`,
    createdAt: "2027-01-01T00:00:00Z",
    updatedAt: "2027-01-01T00:00:00Z",
    planKind: "catalog",
    planId: "x",
    title: "Capa a capa",
    days: [{ readings: ["Gen.1-Gen.3"] }, { readings: ["Gen.4-Gen.6"] }, { readings: ["Gen.7-Gen.9", "Ps.1"] }],
    startDate: "2027-03-01",
    weekdays: [...all],
    missedPolicy: "keep",
    pauses: [],
    timeZone: "America/Sao_Paulo",
    status: "active",
    ...extra,
  }
}
const check = (enrollmentId: string, dayIndex: number, readingIndex = 0, localDate = "2027-03-01"): Check => ({
  id: `c-${enrollmentId}-${dayIndex}-${readingIndex}`,
  createdAt: "2027-03-01T10:00:00Z",
  updatedAt: "2027-03-01T10:00:00Z",
  enrollmentId,
  dayIndex,
  readingIndex,
  localDate,
})

describe("texto do lembrete", () => {
  it("um plano: as passagens do dia, com o basePath no link", () => {
    const plan = enrollment()
    expect(reminderMessage([plan], [], "2027-03-01", "/leiturabiblica")).toEqual({
      title: "Hora da leitura",
      body: "Capa a capa: Gênesis 1–3",
      url: "/leiturabiblica/",
      tag: "leitura-do-dia",
    })
  })

  it("dia já lido: sem lembrete", () => {
    const plan = enrollment()
    expect(reminderMessage([plan], [check(plan.id, 0)], "2027-03-01")).toBeNull()
  })

  it("atrasado: lembra o primeiro dia pendente e quantos estão atrasados", () => {
    const plan = enrollment()
    expect(reminderMessage([plan], [], "2027-03-03")?.body).toBe("Capa a capa: Gênesis 1–3 · 2 dias atrasados")
  })

  it("dia em parte lido continua pendente", () => {
    const plan = enrollment()
    const checks = [check(plan.id, 0), check(plan.id, 1), check(plan.id, 2, 0, "2027-03-03")]
    expect(reminderMessage([plan], checks, "2027-03-03")?.body).toBe("Capa a capa: Gênesis 7–9; Salmo 1")
  })

  it("folga, pausa, plano abandonado ou excluído: sem lembrete", () => {
    const weekdays = enrollment({ weekdays: [1, 2, 3, 4, 5] }) // 2027-03-06 é sábado
    expect(
      reminderMessage(
        [weekdays],
        [check(weekdays.id, 0), check(weekdays.id, 1), check(weekdays.id, 2), check(weekdays.id, 2, 1)],
        "2027-03-06",
      ),
    ).toBeNull()
    expect(reminderMessage([enrollment({ weekdays: [1, 2, 3, 4, 5], startDate: "2027-03-06" })], [], "2027-03-06")).toBeNull()
    expect(reminderMessage([enrollment({ pauses: [{ start: "2027-03-01" }] })], [], "2027-03-02")).toBeNull()
    expect(reminderMessage([enrollment({ status: "abandoned" })], [], "2027-03-01")).toBeNull()
    expect(reminderMessage([enrollment({ deletedAt: "2027-03-01T00:00:00Z" })], [], "2027-03-01")).toBeNull()
  })

  it("leituras desmarcadas não contam", () => {
    const plan = enrollment()
    expect(reminderMessage([plan], [{ ...check(plan.id, 0), deletedAt: "2027-03-01T11:00:00Z" }], "2027-03-01")).not.toBeNull()
  })

  it("vários planos: um aviso só", () => {
    const a = enrollment({ title: "Capa a capa" })
    const b = enrollment({ title: "Cronológico" })
    const c = enrollment({ title: "Salmos" })
    expect(reminderMessage([a, b, c], [check(c.id, 0)], "2027-03-01")?.body).toBe(
      "2 planos com leitura hoje: Capa a capa, Cronológico",
    )
  })

  it("no shift, o próximo dia não lido é o de hoje", () => {
    const plan = enrollment({ missedPolicy: "shift" })
    expect(reminderMessage([plan], [check(plan.id, 0, 0, "2027-03-01")], "2027-03-05")?.body).toBe("Capa a capa: Gênesis 4–6")
  })
})

describe("execução do cron", () => {
  function setup(records: Record<string, { enrollments: Enrollment[]; checks: Check[] }>, due: DueReminder[]) {
    const log: string[] = []
    const store: ReminderStore = {
      dueReminders: async () => due,
      accountRecords: async (userId) => {
        log.push(`records:${userId}`)
        return records[userId] ?? { enrollments: [], checks: [] }
      },
      markEvaluated: async (id, date) => void log.push(`evaluated:${id}:${date}`),
      markFailed: async (id, failures) => void log.push(`failed:${id}:${failures}`),
      remove: async (id) => void log.push(`removed:${id}`),
    }
    return { store, log }
  }
  const reminder = (id: string, userId: string, endpoint = `https://push.example/${id}`): DueReminder => ({
    id,
    userId,
    endpoint,
    p256dh: "k",
    auth: "a",
    failures: 0,
    localDate: "2027-03-01",
  })

  it("envia para cada aparelho, lê a conta uma vez e trata respostas do serviço", async () => {
    const plan = enrollment()
    const done = enrollment()
    const { store, log } = setup(
      { u1: { enrollments: [plan], checks: [] }, u2: { enrollments: [done], checks: [check(done.id, 0)] } },
      [
        reminder("s1", "u1"),
        reminder("s2", "u1", "https://push.example/gone"),
        reminder("s3", "u1", "https://push.example/err"),
        reminder("s4", "u2"),
      ],
    )
    const sent: string[] = []
    const report = await runReminders(store, async (subscription, message) => {
      sent.push(`${subscription.endpoint}:${message.body}`)
      if (subscription.endpoint.endsWith("gone")) return { status: 410, gone: true, ok: false }
      if (subscription.endpoint.endsWith("err")) return { status: 500, gone: false, ok: false }
      return { status: 201, gone: false, ok: true }
    })
    expect(report).toEqual({ due: 4, sent: 1, nothingDue: 1, removed: 1, failed: 1 })
    expect(sent).toHaveLength(3)
    expect(log.filter((entry) => entry.startsWith("records:"))).toEqual(["records:u1", "records:u2"])
    expect(log).toContain("evaluated:s1:2027-03-01")
    expect(log).toContain("removed:s2")
    expect(log).toContain("failed:s3:1")
    expect(log).toContain("evaluated:s4:2027-03-01")
  })

  it("erro de rede conta como falha e não interrompe os outros", async () => {
    const { store, log } = setup({ u1: { enrollments: [enrollment()], checks: [] } }, [
      reminder("s1", "u1"),
      reminder("s2", "u1"),
    ])
    let calls = 0
    const report = await runReminders(store, async () => {
      calls += 1
      if (calls === 1) throw new Error("offline")
      return { status: 201, gone: false, ok: true }
    })
    expect(report.failed).toBe(1)
    expect(report.sent).toBe(1)
    expect(log).toContain("failed:s1:1")
  })
})
