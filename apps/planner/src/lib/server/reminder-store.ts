import "server-only"

import { createSupabaseAdminClient } from "@euaggelion/auth/server"

import type { Check, Enrollment } from "../db"
import type { ReminderStore } from "./reminders"

/*
 * Acesso do cron aos dados de todas as contas: só no servidor, com a chave secreta
 * (SUPABASE_SECRET_KEY, segredo do Worker). Nenhuma rota da pessoa usa este cliente.
 */

const PAGE = 1000

type Row = { id: string; data: unknown; deleted_at: string | null }

function asRecord<T>(row: Row): T {
  return { ...(row.data as object), id: row.id, deletedAt: row.deleted_at ?? undefined } as T
}

export function supabaseReminderStore(): ReminderStore {
  const supabase = createSupabaseAdminClient()

  async function pages(query: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: unknown }>) {
    const rows: Row[] = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await query(from, from + PAGE - 1)
      if (error) throw error
      rows.push(...(data ?? []))
      if (!data || data.length < PAGE) return rows
    }
  }

  return {
    async dueReminders(now) {
      const { data, error } = await supabase.rpc("planner_due_reminders", { p_now: now.toISOString() })
      if (error) throw error
      return (data ?? []).map((row) => ({
        id: row.id,
        userId: row.user_id,
        endpoint: row.endpoint,
        p256dh: row.p256dh,
        auth: row.auth,
        failures: row.failures,
        localDate: row.local_date,
      }))
    },

    async accountRecords(userId) {
      const enrollments = (
        await pages((from, to) =>
          supabase
            .from("planner_records")
            .select("id, data, deleted_at")
            .eq("user_id", userId)
            .eq("kind", "enrollment")
            .is("deleted_at", null)
            .eq("data->>status", "active")
            .order("id")
            .range(from, to),
        )
      ).map((row) => asRecord<Enrollment>(row))
      if (enrollments.length === 0) return { enrollments, checks: [] }
      const checks = (
        await pages((from, to) =>
          supabase
            .from("planner_records")
            .select("id, data, deleted_at")
            .eq("user_id", userId)
            .eq("kind", "check")
            .is("deleted_at", null)
            .in(
              "data->>enrollmentId",
              enrollments.map((enrollment) => enrollment.id),
            )
            .order("id")
            .range(from, to),
        )
      ).map((row) => asRecord<Check>(row))
      return { enrollments, checks }
    },

    async markEvaluated(id, localDate) {
      const { error } = await supabase
        .from("planner_push_subscriptions")
        .update({ last_sent_on: localDate, failures: 0 })
        .eq("id", id)
      if (error) throw error
    },

    async markFailed(id, failures) {
      const { error } = await supabase.from("planner_push_subscriptions").update({ failures }).eq("id", id)
      if (error) throw error
    },

    async remove(id) {
      const { error } = await supabase.from("planner_push_subscriptions").delete().eq("id", id)
      if (error) throw error
    },
  }
}
