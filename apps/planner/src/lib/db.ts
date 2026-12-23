import Dexie, { type EntityTable } from "dexie"

import type { LocalDate, MissedPolicy, Pause, PlanDay, PlanOrder, Weekday } from "@euaggelion/reading"

/*
 * Banco local (IndexedDB, via Dexie): a fonte da verdade no aparelho. Todo registro sincronizável
 * tem id UUID v7, `updatedAt` e exclusão lógica (`deletedAt`); `syncedAt` vazio marca o que ainda
 * não foi enviado (fase 2).
 */

interface Syncable {
  id: string
  createdAt: string
  updatedAt: string
  deletedAt?: string
  syncedAt?: string
}

/** Plano criado pela pessoa (gerado ou manual). */
export interface CustomPlan extends Syncable {
  title: string
  description?: string
  days: PlanDay[]
  source: { kind: "generated"; order: PlanOrder } | { kind: "manual" }
}

export type EnrollmentStatus = "active" | "completed" | "abandoned"

/** Uma pessoa lendo um plano: a cópia dos dias e a configuração do calendário. */
export interface Enrollment extends Syncable {
  planKind: "catalog" | "custom"
  /** Slug do catálogo ou id do plano personalizado. */
  planId: string
  title: string
  /** Rótulo da duração escolhida ("1 ano", "90 dias"…), para exibição. */
  durationLabel?: string
  order?: PlanOrder
  days: PlanDay[]
  generatorVersion?: number
  startDate: LocalDate
  weekdays: Weekday[]
  missedPolicy: MissedPolicy
  pauses: Pause[]
  /** Reservado: os lembretes (fase 3) têm horário por aparelho, em planner_push_subscriptions. */
  reminderTime?: string
  timeZone: string
  status: EnrollmentStatus
  completedAt?: string
}

/** Uma leitura marcada como lida. Desmarcar grava `deletedAt` (nunca apaga). */
export interface Check extends Syncable {
  enrollmentId: string
  dayIndex: number
  readingIndex: number
  localDate: LocalDate
}

/**
 * O comentário da leitura do dia ("o que Deus falou ao seu coração"). Só para a leitura de hoje,
 * escrito no próprio dia; é o que faz o dia render um lepto e pontuar para os selos.
 */
export interface Reflection extends Syncable {
  enrollmentId: string
  dayIndex: number
  localDate: LocalDate
  text: string
}

/** Tempo de leitura (cronometrado ou lançado à mão). */
export interface ReadingSession extends Syncable {
  enrollmentId?: string
  dayIndex?: number
  localDate: LocalDate
  startedAt?: string
  endedAt?: string
  durationSec: number
  source: "timer" | "manual"
}

/** O cronômetro em andamento (no máximo um por aparelho). Sobrevive ao fechar a aba. */
export interface ActiveTimer {
  id: "current"
  enrollmentId: string
  dayIndex: number
  /** Início, em ms desde a época. */
  startedAt: number
  /** Tempo pausado acumulado, em ms. */
  pausedMs: number
  /** Desde quando está pausado (ms), se estiver. */
  pausedAt?: number
}

export interface Setting {
  key: string
  value: unknown
}

export class PlannerDatabase extends Dexie {
  customPlans!: EntityTable<CustomPlan, "id">
  enrollments!: EntityTable<Enrollment, "id">
  checks!: EntityTable<Check, "id">
  sessions!: EntityTable<ReadingSession, "id">
  reflections!: EntityTable<Reflection, "id">
  timer!: EntityTable<ActiveTimer, "id">
  settings!: EntityTable<Setting, "key">

  constructor(name = "euaggelion-planner") {
    super(name)
    this.version(1).stores({
      customPlans: "id, updatedAt",
      enrollments: "id, status, updatedAt",
      checks: "id, enrollmentId, [enrollmentId+dayIndex], localDate, updatedAt",
      sessions: "id, enrollmentId, localDate, updatedAt",
      timer: "id",
      settings: "key",
    })
    // Fase 4: comentários da leitura do dia
    this.version(2).stores({
      reflections: "id, [enrollmentId+dayIndex], localDate, updatedAt",
    })
    // Mudança local = registro sem `syncedAt`. Gravações da sincronização trazem `syncedAt` e não avisam.
    for (const name of Object.values(SYNCED_TABLES)) {
      this.table(name).hook("creating", (_key, record: { syncedAt?: string }) => {
        if (!record.syncedAt) notifyLocalChange()
      })
      this.table(name).hook("updating", (mods: { syncedAt?: unknown }) => {
        if (typeof mods.syncedAt !== "string") notifyLocalChange()
      })
    }
  }
}

/** Tabelas sincronizadas com a conta, pelo tipo de registro do servidor. O cronômetro e as preferências ficam no aparelho. */
export const SYNCED_TABLES = {
  custom_plan: "customPlans",
  enrollment: "enrollments",
  check: "checks",
  session: "sessions",
  reflection: "reflections",
} as const satisfies Record<string, keyof PlannerDatabase>

export type SyncedTableName = (typeof SYNCED_TABLES)[keyof typeof SYNCED_TABLES]

const localChangeListeners = new Set<() => void>()

/** Avisa quando um registro sincronizável muda no aparelho (para agendar a sincronização). */
export function onLocalChange(listener: () => void): () => void {
  localChangeListeners.add(listener)
  return () => localChangeListeners.delete(listener)
}

function notifyLocalChange() {
  for (const listener of localChangeListeners) listener()
}

let instance: PlannerDatabase | undefined

/** O banco do aparelho (criado sob demanda, só no navegador). */
export function plannerDb(): PlannerDatabase {
  instance ??= new PlannerDatabase()
  return instance
}

/** Para testes: troca o banco (ex.: um por teste). */
export function setPlannerDb(db: PlannerDatabase): void {
  instance = db
}
