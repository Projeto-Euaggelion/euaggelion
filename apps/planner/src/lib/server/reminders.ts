import { formatReading, planStatus, type LocalDate } from "@euaggelion/reading"

import type { Check, Enrollment } from "../db"
import { completedDays, scheduleSettings } from "../derived"
import type { PushResult, PushSubscriptionKeys } from "./web-push"

/*
 * Lembretes diários (fase 3). A cada execução do cron:
 * 1. o banco diz quais assinaturas chegaram ao horário hoje (`planner_due_reminders`);
 * 2. para cada conta, os planos ativos e as leituras marcadas (cópia sincronizada) dizem se ainda
 *    há leitura devida hoje (`planStatus().dueToday`, a mesma regra da tela Hoje);
 * 3. havendo, envia o aviso. Com ou sem aviso, a assinatura fica avaliada no dia (um por dia).
 *
 * Sem dependência do Supabase nem do Worker: o acesso a dados e o envio entram como parâmetros.
 */

export interface DueReminder extends PushSubscriptionKeys {
  id: string
  userId: string
  failures: number
  localDate: LocalDate
}

export interface ReminderStore {
  dueReminders(now: Date): Promise<DueReminder[]>
  /** Planos ativos da conta e as leituras marcadas neles (sem as excluídas). */
  accountRecords(userId: string): Promise<{ enrollments: Enrollment[]; checks: Check[] }>
  markEvaluated(id: string, localDate: LocalDate): Promise<void>
  markFailed(id: string, failures: number): Promise<void>
  remove(id: string): Promise<void>
}

export interface ReminderMessage {
  title: string
  body: string
  /** Caminho a abrir ao tocar no aviso (com o basePath). */
  url: string
  tag: string
}

export interface ReminderReport {
  due: number
  sent: number
  nothingDue: number
  removed: number
  failed: number
}

const MAX_BODY = 180

/** O aviso do dia, ou `null` se não há leitura devida hoje em nenhum plano ativo. */
export function reminderMessage(
  enrollments: readonly Enrollment[],
  checks: readonly Check[],
  today: LocalDate,
  basePath = "",
): ReminderMessage | null {
  const due: { title: string; readings: string; overdue: number }[] = []
  for (const enrollment of enrollments) {
    if (enrollment.deletedAt || enrollment.status !== "active") continue
    const own = checks.filter((check) => check.enrollmentId === enrollment.id && !check.deletedAt)
    const status = planStatus(scheduleSettings(enrollment), completedDays(enrollment.days, own), today)
    if (!status.dueToday || status.current === undefined) continue
    const day = enrollment.days[status.current]
    due.push({
      title: enrollment.title,
      readings: day ? day.readings.map((reading) => formatReading(reading)).join("; ") : "",
      overdue: status.overdue.length,
    })
  }
  if (due.length === 0) return null

  let body: string
  if (due.length === 1) {
    const [only] = due
    body = only.readings ? `${only.title}: ${only.readings}` : only.title
    if (only.overdue > 1) body += ` · ${only.overdue} dias atrasados`
  } else {
    body = `${due.length} planos com leitura hoje: ${due.map((plan) => plan.title).join(", ")}`
  }
  if (body.length > MAX_BODY) body = `${body.slice(0, MAX_BODY - 1).trimEnd()}…`
  return { title: "Hora da leitura", body, url: `${basePath}/`, tag: "leitura-do-dia" }
}

/** Uma execução do cron. */
export async function runReminders(
  store: ReminderStore,
  send: (subscription: PushSubscriptionKeys, message: ReminderMessage) => Promise<PushResult>,
  options: { now?: Date; basePath?: string } = {},
): Promise<ReminderReport> {
  const now = options.now ?? new Date()
  const due = await store.dueReminders(now)
  const report: ReminderReport = { due: due.length, sent: 0, nothingDue: 0, removed: 0, failed: 0 }
  const accounts = new Map<string, Promise<{ enrollments: Enrollment[]; checks: Check[] }>>()

  for (const reminder of due) {
    try {
      if (!accounts.has(reminder.userId)) accounts.set(reminder.userId, store.accountRecords(reminder.userId))
      const { enrollments, checks } = await accounts.get(reminder.userId)!
      const message = reminderMessage(enrollments, checks, reminder.localDate, options.basePath)
      if (!message) {
        report.nothingDue += 1
        await store.markEvaluated(reminder.id, reminder.localDate)
        continue
      }
      const result = await send(reminder, message)
      if (result.ok) {
        report.sent += 1
        await store.markEvaluated(reminder.id, reminder.localDate)
      } else if (result.gone) {
        report.removed += 1
        await store.remove(reminder.id)
      } else {
        report.failed += 1
        await store.markFailed(reminder.id, reminder.failures + 1)
      }
    } catch {
      report.failed += 1
      await store.markFailed(reminder.id, reminder.failures + 1).catch(() => {})
    }
  }
  return report
}
