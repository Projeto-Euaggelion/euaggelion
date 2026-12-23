import "server-only"

import { createSupabaseAdminClient } from "@euaggelion/auth/server"

import { loadAccountRecords } from "./account-records"
import type { ReminderStore } from "./reminders"

/*
 * Acesso do cron aos dados de todas as contas: só no servidor, com a chave secreta
 * (SUPABASE_SECRET_KEY, segredo do Worker). Nenhuma rota da pessoa usa este cliente.
 */

export function supabaseReminderStore(): ReminderStore {
  const supabase = createSupabaseAdminClient()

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
      const { enrollments, checks } = await loadAccountRecords(supabase, userId, { statuses: ["active"] })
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
