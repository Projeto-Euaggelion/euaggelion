import { plannerDb, type Check, type CustomPlan, type Enrollment, type ReadingSession, type Reflection, type Setting } from "./db"

/*
 * Backup em JSON: sem conta, é a forma de levar os dados para outro aparelho ou guardá-los antes de
 * limpar o navegador. Importar junta com o que já existe: por id, vence a versão mais recente.
 */

export const BACKUP_FORMAT = "euaggelion-planner"
export const BACKUP_VERSION = 1

export interface Backup {
  format: typeof BACKUP_FORMAT
  version: typeof BACKUP_VERSION
  exportedAt: string
  customPlans: CustomPlan[]
  enrollments: Enrollment[]
  checks: Check[]
  sessions: ReadingSession[]
  /** Comentários da leitura do dia (desde a fase 4; backups antigos não têm). */
  reflections?: Reflection[]
  settings: Setting[]
}

export async function exportBackup(): Promise<Backup> {
  const db = plannerDb()
  const [customPlans, enrollments, checks, sessions, reflections, settings] = await Promise.all([
    db.customPlans.toArray(),
    db.enrollments.toArray(),
    db.checks.toArray(),
    db.sessions.toArray(),
    db.reflections.toArray(),
    db.settings.toArray(),
  ])
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    customPlans,
    enrollments,
    checks,
    sessions,
    reflections,
    settings,
  }
}

export class BackupError extends Error {}

function isRecordList(value: unknown): value is { id: string; updatedAt: string }[] {
  return Array.isArray(value) && value.every((item) => typeof item?.id === "string" && typeof item?.updatedAt === "string")
}

export interface ImportSummary {
  added: number
  updated: number
  unchanged: number
}

/** Junta um backup ao banco: registros novos entram, os existentes só se o do backup for mais recente. */
export async function importBackup(data: unknown): Promise<ImportSummary> {
  const backup = data as Partial<Backup> | null
  if (!backup || backup.format !== BACKUP_FORMAT) throw new BackupError("Este arquivo não é um backup da Leitura Bíblica.")
  if (backup.version !== BACKUP_VERSION) throw new BackupError("Backup de uma versão do app que esta não reconhece.")
  backup.reflections ??= []
  const tables = ["customPlans", "enrollments", "checks", "sessions", "reflections"] as const
  for (const table of tables) if (!isRecordList(backup[table])) throw new BackupError("O backup está incompleto ou corrompido.")

  const db = plannerDb()
  const summary: ImportSummary = { added: 0, updated: 0, unchanged: 0 }
  await db.transaction("rw", [db.customPlans, db.enrollments, db.checks, db.sessions, db.reflections, db.settings], async () => {
    for (const name of tables) {
      const table = db[name] as unknown as import("dexie").Table<{ id: string; updatedAt: string }, string>
      for (const record of backup[name] as { id: string; updatedAt: string }[]) {
        // O que vem do backup ainda não está na conta: entra na fila de envio
        const incoming = { ...record, syncedAt: undefined }
        const current = await table.get(record.id)
        if (!current) {
          await table.add(incoming)
          summary.added += 1
        } else if (record.updatedAt > current.updatedAt) {
          await table.put(incoming)
          summary.updated += 1
        } else {
          summary.unchanged += 1
        }
      }
    }
    for (const setting of backup.settings ?? []) {
      if (typeof setting?.key === "string" && !(await db.settings.get(setting.key))) await db.settings.put(setting)
    }
  })
  return summary
}

/**
 * Com conta: apaga os planos em todos os aparelhos (exclusão lógica, que a sincronização leva) e
 * desliga o cronômetro. A conta continua conectada.
 */
export async function deleteAllSyncedData(): Promise<void> {
  const db = plannerDb()
  const now = new Date().toISOString()
  await db.transaction("rw", [db.customPlans, db.enrollments, db.checks, db.sessions, db.reflections, db.timer], async () => {
    for (const table of [db.customPlans, db.enrollments, db.checks, db.sessions, db.reflections] as const) {
      await (
        table as unknown as import("dexie").Table<
          { id: string; updatedAt: string; deletedAt?: string; syncedAt?: string },
          string
        >
      )
        .filter((record) => !record.deletedAt)
        .modify((record) => {
          record.deletedAt = now
          record.updatedAt = now
          delete record.syncedAt
        })
    }
    await db.timer.clear()
  })
}

/** Apaga tudo deste aparelho. */
export async function deleteAllData(): Promise<void> {
  const db = plannerDb()
  await db.transaction(
    "rw",
    [db.customPlans, db.enrollments, db.checks, db.sessions, db.reflections, db.timer, db.settings],
    async () => {
      await Promise.all([
        db.reflections.clear(),
        db.customPlans.clear(),
        db.enrollments.clear(),
        db.checks.clear(),
        db.sessions.clear(),
        db.timer.clear(),
        db.settings.clear(),
      ])
    },
  )
}
