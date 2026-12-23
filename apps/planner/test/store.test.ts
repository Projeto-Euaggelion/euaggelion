import { beforeEach, describe, expect, it } from "vitest"

import { generatePlan } from "@euaggelion/reading"

import { BackupError, deleteAllData, exportBackup, importBackup } from "@/lib/backup"
import { PlannerDatabase, plannerDb, setPlannerDb } from "@/lib/db"
import { completedDays, enrollmentProgress, activityDates, checkedReadings } from "@/lib/derived"
import { uuidv7 } from "@/lib/ids"
import {
  createCustomPlan,
  deleteEnrollment,
  finishReading,
  pauseEnrollment,
  pauseTimer,
  restartEnrollment,
  resumeEnrollment,
  resumeTimer,
  setReadingsChecked,
  startEnrollment,
  startTimer,
  timerElapsedMs,
  finishTimer,
} from "@/lib/store"

let counter = 0
beforeEach(() => {
  counter += 1
  setPlannerDb(new PlannerDatabase(`test-${counter}`))
})

const days = generatePlan({ kind: "books", books: ["Phlm", "Jude"] }, { days: 3 })

function start(extra: Partial<Parameters<typeof startEnrollment>[0]> = {}) {
  return startEnrollment({
    planKind: "catalog",
    planId: "test",
    title: "Teste",
    days,
    startDate: "2027-01-01",
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    missedPolicy: "keep",
    ...extra,
  })
}

describe("uuidv7", () => {
  it("é um UUID v7 ordenável pelo tempo", () => {
    const a = uuidv7(1_700_000_000_000)
    const b = uuidv7(1_700_000_000_001)
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(a < b).toBe(true)
  })
})

describe("marcações", () => {
  it("marca, desmarca (exclusão lógica) e conclui o plano", async () => {
    const id = await start()
    for (let day = 0; day < days.length; day += 1) {
      await setReadingsChecked(id, day, days[day]!.readings.map((_, index) => index), true, "2027-01-01")
    }
    expect((await plannerDb().enrollments.get(id))?.status).toBe("completed")

    await setReadingsChecked(id, 0, [0], false)
    const enrollment = await plannerDb().enrollments.get(id)
    expect(enrollment?.status).toBe("active")
    const checks = await plannerDb().checks.toArray()
    expect(checks.some((check) => check.deletedAt)).toBe(true)
    expect(completedDays(days, checks).has(0)).toBe(false)
    expect(completedDays(days, checks).size).toBe(days.length - 1)
  })

  it("marcar de novo não duplica", async () => {
    const id = await start()
    await setReadingsChecked(id, 0, [0], true)
    await setReadingsChecked(id, 0, [0], true)
    expect(await plannerDb().checks.count()).toBe(1)
  })

  it("progresso por versículos", async () => {
    const id = await start()
    await setReadingsChecked(id, 0, [0], true)
    const progress = enrollmentProgress(days, await plannerDb().checks.toArray())
    expect(progress.totalVerses).toBe(25 + 25)
    expect(progress.readVerses).toBeGreaterThan(0)
    expect(progress.fraction).toBeGreaterThan(0)
    expect(progress.fraction).toBeLessThan(1)
  })
})

describe("cronômetro", () => {
  it("desconta as pausas", () => {
    expect(timerElapsedMs({ startedAt: 0, pausedMs: 1000 }, 10_000)).toBe(9000)
    expect(timerElapsedMs({ startedAt: 0, pausedMs: 0, pausedAt: 4000 }, 10_000)).toBe(4000)
  })

  it("pausa, retoma e conclui: grava a sessão, marca as leituras e desliga", async () => {
    const id = await start()
    await startTimer(id, 0)
    await pauseTimer()
    expect((await plannerDb().timer.get("current"))?.pausedAt).toBeDefined()
    await resumeTimer()
    expect((await plannerDb().timer.get("current"))?.pausedAt).toBeUndefined()
    await finishReading({ enrollmentId: id, dayIndex: 0, readingIndexes: [0], durationSec: 600, source: "timer", localDate: "2027-01-01" })
    expect(await plannerDb().timer.get("current")).toBeUndefined()
    const sessions = await plannerDb().sessions.toArray()
    expect(sessions).toHaveLength(1)
    expect(sessions[0]).toMatchObject({ durationSec: 600, source: "timer", localDate: "2027-01-01" })
    expect(sessions[0]?.startedAt).toBeDefined()
    expect(checkedReadings(await plannerDb().checks.toArray()).size).toBe(1)
    expect(activityDates(await plannerDb().checks.toArray(), sessions)).toEqual(new Set(["2027-01-01"]))
  })

  it("Concluí grava o tempo do cronômetro sozinho e marca as passagens pendentes", async () => {
    const id = await start()
    await setReadingsChecked(id, 0, [0], true)
    await plannerDb().timer.put({ id: "current", enrollmentId: id, dayIndex: 0, startedAt: 0, pausedMs: 60_000 })
    expect(await finishTimer(16 * 60_000)).toBe("saved")
    const sessions = await plannerDb().sessions.toArray()
    expect(sessions).toHaveLength(1)
    expect(sessions[0]).toMatchObject({ durationSec: 15 * 60, source: "timer", dayIndex: 0 })
    expect(await plannerDb().timer.get("current")).toBeUndefined()
    expect(completedDays(days, await plannerDb().checks.toArray()).has(0)).toBe(true)
    expect(await finishTimer()).toBe("no-timer")
  })

  it("Concluí com mais de 2 horas pede confirmação e não grava", async () => {
    const id = await start()
    await plannerDb().timer.put({ id: "current", enrollmentId: id, dayIndex: 0, startedAt: 0, pausedMs: 0 })
    expect(await finishTimer(3 * 3600_000)).toBe("needs-confirmation")
    expect(await plannerDb().sessions.count()).toBe(0)
    expect(await plannerDb().timer.get("current")).toBeDefined()
  })

  it("sem tempo, só marca", async () => {
    const id = await start()
    await finishReading({ enrollmentId: id, dayIndex: 1, readingIndexes: [0], durationSec: 0, source: "manual" })
    expect(await plannerDb().sessions.count()).toBe(0)
    expect(await plannerDb().checks.count()).toBe(1)
  })
})

describe("pausas e recomeço", () => {
  it("pausa e retoma; retomar no mesmo dia não deixa pausa vazia", async () => {
    const id = await start()
    await pauseEnrollment(id, "2027-01-05")
    await pauseEnrollment(id, "2027-01-06") // já pausado: ignora
    expect((await plannerDb().enrollments.get(id))?.pauses).toEqual([{ start: "2027-01-05" }])
    await resumeEnrollment(id, "2027-01-08")
    expect((await plannerDb().enrollments.get(id))?.pauses).toEqual([{ start: "2027-01-05", end: "2027-01-08" }])
    await pauseEnrollment(id, "2027-01-10")
    await resumeEnrollment(id, "2027-01-10")
    expect((await plannerDb().enrollments.get(id))?.pauses).toHaveLength(1)
  })

  it("recomeçar desmarca tudo e muda o início; remover some da lista", async () => {
    const id = await start()
    await setReadingsChecked(id, 0, [0], true)
    await restartEnrollment(id, "2027-02-01")
    const live = (await plannerDb().checks.toArray()).filter((check) => !check.deletedAt)
    expect(live).toHaveLength(0)
    expect((await plannerDb().enrollments.get(id))?.startDate).toBe("2027-02-01")
    await deleteEnrollment(id)
    expect((await plannerDb().enrollments.get(id))?.deletedAt).toBeDefined()
  })
})

describe("plano personalizado", () => {
  it("cria o plano e a inscrição juntos", async () => {
    const id = await createCustomPlan(
      { title: "Meu", days: [{ readings: ["John.3"] }], source: { kind: "manual" } },
      { startDate: "2027-01-01", weekdays: [1, 3, 5], missedPolicy: "shift" },
    )
    const enrollment = await plannerDb().enrollments.get(id)
    expect(enrollment).toMatchObject({ planKind: "custom", title: "Meu", missedPolicy: "shift", status: "active" })
    expect(await plannerDb().customPlans.get(enrollment!.planId)).toBeDefined()
  })
})

describe("backup", () => {
  it("exporta e importa (por id, vence o mais recente)", async () => {
    const id = await start()
    await setReadingsChecked(id, 0, [0], true)
    const backup = JSON.parse(JSON.stringify(await exportBackup()))
    expect(backup.format).toBe("euaggelion-planner")

    await deleteAllData()
    expect(await plannerDb().enrollments.count()).toBe(0)
    expect(await importBackup(backup)).toEqual({ added: 2, updated: 0, unchanged: 0 })
    expect(await importBackup(backup)).toEqual({ added: 0, updated: 0, unchanged: 2 })

    const newer = structuredClone(backup)
    newer.enrollments[0].title = "Renomeado"
    newer.enrollments[0].updatedAt = "2999-01-01T00:00:00.000Z"
    expect((await importBackup(newer)).updated).toBe(1)
    expect((await plannerDb().enrollments.get(id))?.title).toBe("Renomeado")
  })

  it("recusa arquivos que não são backup", async () => {
    await expect(importBackup({ hello: 1 })).rejects.toBeInstanceOf(BackupError)
    await expect(importBackup({ format: "euaggelion-planner", version: 1, enrollments: "x" })).rejects.toBeInstanceOf(BackupError)
  })
})
