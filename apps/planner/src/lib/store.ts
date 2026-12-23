import {
  GENERATOR_VERSION,
  todayIn,
  type LocalDate,
  type MissedPolicy,
  type PlanDay,
  type PlanOrder,
  type Weekday,
} from "@euaggelion/reading"

import {
  plannerDb,
  type ActiveTimer,
  type Check,
  type CustomPlan,
  type Enrollment,
  type ReadingSession,
  type Reflection,
} from "./db"
import { completedDays } from "./derived"
import { uuidv7 } from "./ids"
import { MAX_REFLECTION_LENGTH, readingDaysOn } from "./rewards"

/*
 * Operações sobre os dados locais. Cada escrita atualiza `updatedAt` e limpa `syncedAt` (o registro
 * volta para a fila da sincronização na fase 2).
 */

export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo"
}

export function localToday(timeZone: string = deviceTimeZone()): LocalDate {
  return todayIn(timeZone)
}

function stamp() {
  const now = new Date().toISOString()
  return { createdAt: now, updatedAt: now }
}

function touched<T extends { updatedAt: string; syncedAt?: string }>(record: T, patch: Partial<NoInfer<T>>): T {
  return { ...record, ...patch, updatedAt: new Date().toISOString(), syncedAt: undefined }
}

export interface StartPlanInput {
  planKind: Enrollment["planKind"]
  planId: string
  title: string
  durationLabel?: string
  order?: PlanOrder
  days: PlanDay[]
  startDate: LocalDate
  weekdays: Weekday[]
  missedPolicy: MissedPolicy
  reminderTime?: string
}

/** Começa um plano: guarda a cópia dos dias junto com a configuração do calendário. */
export async function startEnrollment(input: StartPlanInput): Promise<string> {
  const enrollment: Enrollment = {
    id: uuidv7(),
    ...stamp(),
    ...input,
    generatorVersion: input.order ? GENERATOR_VERSION : undefined,
    pauses: [],
    timeZone: deviceTimeZone(),
    status: "active",
  }
  await plannerDb().enrollments.add(enrollment)
  return enrollment.id
}

/** Cria um plano personalizado e já começa a lê-lo. */
export async function createCustomPlan(
  plan: Pick<CustomPlan, "title" | "description" | "days" | "source">,
  settings: Omit<StartPlanInput, "planKind" | "planId" | "title" | "days" | "order">,
): Promise<string> {
  const custom: CustomPlan = { id: uuidv7(), ...stamp(), ...plan }
  return plannerDb().transaction("rw", plannerDb().customPlans, plannerDb().enrollments, async () => {
    await plannerDb().customPlans.add(custom)
    return startEnrollment({
      ...settings,
      planKind: "custom",
      planId: custom.id,
      title: plan.title,
      order: plan.source.kind === "generated" ? plan.source.order : undefined,
      days: plan.days,
    })
  })
}

async function liveChecks(enrollmentId: string, dayIndex?: number): Promise<Check[]> {
  const db = plannerDb()
  const checks =
    dayIndex === undefined
      ? await db.checks.where("enrollmentId").equals(enrollmentId).toArray()
      : await db.checks.where("[enrollmentId+dayIndex]").equals([enrollmentId, dayIndex]).toArray()
  return checks.filter((check) => !check.deletedAt)
}

/** Se todas as leituras estão marcadas, o plano passa a concluído (e volta a ativo se desmarcar). */
async function refreshCompletion(enrollmentId: string): Promise<void> {
  const db = plannerDb()
  const enrollment = await db.enrollments.get(enrollmentId)
  if (!enrollment || enrollment.status === "abandoned") return
  const done = completedDays(enrollment.days, await liveChecks(enrollmentId)).size === enrollment.days.length
  if (done && enrollment.status !== "completed") {
    await db.enrollments.put(touched(enrollment, { status: "completed", completedAt: new Date().toISOString() }))
  } else if (!done && enrollment.status === "completed") {
    await db.enrollments.put(touched(enrollment, { status: "active", completedAt: undefined }))
  }
}

/** Marca ou desmarca leituras de um dia. */
export async function setReadingsChecked(
  enrollmentId: string,
  dayIndex: number,
  readingIndexes: readonly number[],
  checked: boolean,
  localDate: LocalDate = localToday(),
): Promise<void> {
  const db = plannerDb()
  await db.transaction("rw", db.checks, db.enrollments, async () => {
    const existing = await liveChecks(enrollmentId, dayIndex)
    for (const readingIndex of readingIndexes) {
      const current = existing.filter((check) => check.readingIndex === readingIndex)
      if (checked && current.length === 0) {
        await db.checks.add({ id: uuidv7(), ...stamp(), enrollmentId, dayIndex, readingIndex, localDate })
      } else if (!checked) {
        for (const check of current) await db.checks.put(touched(check, { deletedAt: new Date().toISOString() }))
      }
    }
    await refreshCompletion(enrollmentId)
  })
}

// ---------------------------------------------------------------------------------------------
// Cronômetro
// ---------------------------------------------------------------------------------------------

export function timerElapsedMs(
  timer: Pick<ActiveTimer, "startedAt" | "pausedMs" | "pausedAt">,
  now: number = Date.now(),
): number {
  return Math.max(0, (timer.pausedAt ?? now) - timer.startedAt - timer.pausedMs)
}

export async function startTimer(enrollmentId: string, dayIndex: number): Promise<void> {
  await plannerDb().timer.put({ id: "current", enrollmentId, dayIndex, startedAt: Date.now(), pausedMs: 0 })
}

export async function pauseTimer(): Promise<void> {
  const db = plannerDb()
  const timer = await db.timer.get("current")
  if (timer && timer.pausedAt === undefined) await db.timer.put({ ...timer, pausedAt: Date.now() })
}

export async function resumeTimer(): Promise<void> {
  const db = plannerDb()
  const timer = await db.timer.get("current")
  if (timer?.pausedAt !== undefined) {
    await db.timer.put({ ...timer, pausedMs: timer.pausedMs + (Date.now() - timer.pausedAt), pausedAt: undefined })
  }
}

export async function discardTimer(): Promise<void> {
  await plannerDb().timer.delete("current")
}

/** Acima disso o app pergunta se o tempo está certo (o cronômetro pode ter ficado ligado). */
export const LONG_SESSION_SECONDS = 2 * 60 * 60

export interface FinishReadingInput {
  enrollmentId: string
  dayIndex: number
  /** Leituras do dia lidas nesta sessão. */
  readingIndexes: readonly number[]
  /** Tempo da sessão; 0 não registra tempo. */
  durationSec: number
  source: ReadingSession["source"]
  localDate?: LocalDate
}

/** Conclui uma leitura: marca as passagens, grava o tempo e encerra o cronômetro. */
export async function finishReading(input: FinishReadingInput): Promise<void> {
  const db = plannerDb()
  const localDate = input.localDate ?? localToday()
  await db.transaction("rw", [db.checks, db.enrollments, db.sessions, db.timer], async () => {
    const timer = await db.timer.get("current")
    if (input.durationSec > 0) {
      const endedAt = new Date()
      await db.sessions.add({
        id: uuidv7(),
        ...stamp(),
        enrollmentId: input.enrollmentId,
        dayIndex: input.dayIndex,
        localDate,
        startedAt: timer && input.source === "timer" ? new Date(timer.startedAt).toISOString() : undefined,
        endedAt: endedAt.toISOString(),
        durationSec: Math.round(input.durationSec),
        source: input.source,
      })
    }
    if (input.readingIndexes.length)
      await setReadingsChecked(input.enrollmentId, input.dayIndex, input.readingIndexes, true, localDate)
    if (timer?.enrollmentId === input.enrollmentId) await db.timer.delete("current")
  })
}

/**
 * "Concluí" do cronômetro: grava o tempo cronometrado e marca as passagens do dia ainda não lidas,
 * sem pedir nada. Acima de 2 horas não grava e devolve `needs-confirmation` (o cronômetro pode ter
 * ficado ligado): a tela pede para conferir o tempo.
 */
export async function finishTimer(now: number = Date.now()): Promise<"saved" | "needs-confirmation" | "no-timer"> {
  const db = plannerDb()
  const timer = await db.timer.get("current")
  if (!timer) return "no-timer"
  const durationSec = Math.round(timerElapsedMs(timer, now) / 1000)
  if (durationSec > LONG_SESSION_SECONDS) return "needs-confirmation"
  const enrollment = await db.enrollments.get(timer.enrollmentId)
  const day = enrollment?.days[timer.dayIndex]
  const done = new Set((await liveChecks(timer.enrollmentId, timer.dayIndex)).map((check) => check.readingIndex))
  const pending = day ? day.readings.map((_, index) => index).filter((index) => !done.has(index)) : []
  await finishReading({
    enrollmentId: timer.enrollmentId,
    dayIndex: timer.dayIndex,
    readingIndexes: pending,
    durationSec: Math.max(durationSec, 1),
    source: "timer",
  })
  return "saved"
}

// ---------------------------------------------------------------------------------------------
// Configuração do plano
// ---------------------------------------------------------------------------------------------

export async function updateEnrollment(
  id: string,
  patch: Partial<Pick<Enrollment, "title" | "startDate" | "weekdays" | "missedPolicy" | "reminderTime">>,
): Promise<void> {
  const db = plannerDb()
  const enrollment = await db.enrollments.get(id)
  if (enrollment) await db.enrollments.put(touched(enrollment, patch))
}

export async function pauseEnrollment(id: string, date: LocalDate = localToday()): Promise<void> {
  const db = plannerDb()
  const enrollment = await db.enrollments.get(id)
  if (!enrollment || enrollment.pauses.some((pause) => pause.end === undefined)) return
  await db.enrollments.put(touched(enrollment, { pauses: [...enrollment.pauses, { start: date }] }))
}

export async function resumeEnrollment(id: string, date: LocalDate = localToday()): Promise<void> {
  const db = plannerDb()
  const enrollment = await db.enrollments.get(id)
  if (!enrollment) return
  const pauses = enrollment.pauses
    .map((pause) => (pause.end === undefined ? { ...pause, end: date > pause.start ? date : pause.start } : pause))
    .filter((pause) => pause.end !== pause.start) // pausa retomada no mesmo dia não conta
  await db.enrollments.put(touched(enrollment, { pauses }))
}

export async function abandonEnrollment(id: string): Promise<void> {
  const db = plannerDb()
  const enrollment = await db.enrollments.get(id)
  if (enrollment) await db.enrollments.put(touched(enrollment, { status: "abandoned" }))
}

export async function reactivateEnrollment(id: string): Promise<void> {
  const db = plannerDb()
  const enrollment = await db.enrollments.get(id)
  if (!enrollment) return
  await db.enrollments.put(touched(enrollment, { status: "active" }))
  await refreshCompletion(id)
}

/** Recomeça do zero: desmarca tudo e começa numa nova data (o tempo registrado continua nas estatísticas). */
export async function restartEnrollment(id: string, startDate: LocalDate = localToday()): Promise<void> {
  const db = plannerDb()
  await db.transaction("rw", db.checks, db.enrollments, async () => {
    const enrollment = await db.enrollments.get(id)
    if (!enrollment) return
    const now = new Date().toISOString()
    for (const check of await liveChecks(id)) await db.checks.put(touched(check, { deletedAt: now }))
    await db.enrollments.put(touched(enrollment, { startDate, pauses: [], status: "active", completedAt: undefined }))
  })
}

/** Remove o plano da lista (exclusão lógica; o tempo registrado continua nas estatísticas). */
export async function deleteEnrollment(id: string): Promise<void> {
  const db = plannerDb()
  await db.transaction("rw", [db.checks, db.enrollments, db.timer], async () => {
    const enrollment = await db.enrollments.get(id)
    if (!enrollment) return
    const now = new Date().toISOString()
    for (const check of await liveChecks(id)) await db.checks.put(touched(check, { deletedAt: now }))
    await db.enrollments.put(touched(enrollment, { deletedAt: now }))
    const timer = await db.timer.get("current")
    if (timer?.enrollmentId === id) await db.timer.delete("current")
  })
}

// ---------------------------------------------------------------------------------------------
// Preferências do aparelho
// ---------------------------------------------------------------------------------------------

export interface Preferences {
  linkVersion: "blivre" | "alm1911"
  /** 0 = domingo, 1 = segunda. */
  weekStartsOn: 0 | 1
}

export const DEFAULT_PREFERENCES: Preferences = { linkVersion: "blivre", weekStartsOn: 0 }

export async function setPreference<K extends keyof Preferences>(key: K, value: Preferences[K]): Promise<void> {
  await plannerDb().settings.put({ key, value })
}

/**
 * Pede ao navegador para não apagar os dados sozinho (o Safari apaga o que um site guardou após 7
 * dias sem uso). Chamado ao começar um plano, quando a pessoa já tem o que perder.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (await navigator.storage?.persisted?.()) return true
    return (await navigator.storage?.persist?.()) ?? false
  } catch {
    return false
  }
}

// --- Comentário da leitura do dia (fase 4) ------------------------------------------------------

/** O dia é "a leitura de hoje" do plano (só ela abre o comentário; atrasadas não). */
export async function isTodaysReading(enrollmentId: string, dayIndex: number, today: LocalDate = localToday()): Promise<boolean> {
  const db = plannerDb()
  const enrollment = await db.enrollments.get(enrollmentId)
  if (!enrollment) return false
  const checks = await db.checks.where("enrollmentId").equals(enrollmentId).toArray()
  return readingDaysOn(enrollment, checks, today).includes(dayIndex)
}

/** O comentário de hoje para o dia do plano (um por dia; escrever de novo substitui). */
export async function saveReflection(
  enrollmentId: string,
  dayIndex: number,
  text: string,
  today: LocalDate = localToday(),
): Promise<string> {
  const db = plannerDb()
  const clean = text.trim().slice(0, MAX_REFLECTION_LENGTH)
  return db.transaction("rw", db.reflections, async () => {
    const existing = (await db.reflections.where("[enrollmentId+dayIndex]").equals([enrollmentId, dayIndex]).toArray()).find(
      (reflection) => reflection.localDate === today && !reflection.deletedAt,
    )
    if (existing) {
      await db.reflections.put(touched(existing, { text: clean }))
      return existing.id
    }
    const reflection: Reflection = { id: uuidv7(), ...stamp(), enrollmentId, dayIndex, localDate: today, text: clean }
    await db.reflections.add(reflection)
    return reflection.id
  })
}

export async function deleteReflection(id: string): Promise<void> {
  const db = plannerDb()
  const reflection = await db.reflections.get(id)
  if (reflection) await db.reflections.put(touched(reflection, { deletedAt: new Date().toISOString() }))
}
