import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { todayIn } from "@euaggelion/reading"
import type { Database } from "@euaggelion/db/types"

import { evaluateDay } from "../rewards"
import { accountTimeZone, loadAccountRecords, loadReflections } from "./account-records"

/*
 * Apuração do dia (leptos da Leitura Bíblica). O servidor decide a situação com a regra de
 * `src/lib/rewards.ts` sobre os registros sincronizados e grava pela RPC `planner_settle_day`
 * (que paga ou cobra no livro-razão). Usa o cliente admin: só no servidor.
 */

export interface DayResult {
  outcome: Database["public"]["Enums"]["planner_day_outcome"]
  changed: boolean
  balance: number
  date: string
}

/** Hoje: só resolve se a leitura de hoje foi feita (o "não leu" fica para o cron, depois do dia). */
export async function settleToday(admin: SupabaseClient<Database>, userId: string, now = new Date()): Promise<DayResult | null> {
  const records = await loadAccountRecords(admin, userId)
  if (records.enrollments.length === 0) return null
  const timeZone = accountTimeZone(records.enrollments)
  const date = todayIn(timeZone, now)
  const { data: existing } = await admin
    .from("planner_days")
    .select("outcome")
    .eq("user_id", userId)
    .eq("local_date", date)
    .maybeSingle()
  if (existing && existing.outcome !== "read") return null

  const reflections = await loadReflections(
    admin,
    userId,
    records.enrollments.map((enrollment) => enrollment.id),
    [date],
  )
  const evaluation = evaluateDay(records.enrollments, records.checks, reflections, date)
  if (evaluation.status !== "commented" && evaluation.status !== "read") return null
  if (existing?.outcome === "read" && evaluation.status === "read") return null
  return settle(admin, userId, date, timeZone, evaluation.status, evaluation)
}

/** Cron: o dia de ontem de quem tem saldo (não leu → cobra). */
export async function settlePendingDays(admin: SupabaseClient<Database>, now = new Date(), limit = 200) {
  const { data, error } = await admin.rpc("planner_pending_days", { p_now: now.toISOString(), p_limit: limit })
  if (error) throw error
  const report = { pending: data?.length ?? 0, charged: 0, failed: 0 }
  for (const row of data ?? []) {
    try {
      const records = await loadAccountRecords(admin, row.user_id, { reflectionsOn: [row.local_date] })
      const evaluation = evaluateDay(records.enrollments, records.checks, records.reflections, row.local_date)
      // Leitura de ontem que só chegou hoje: conta como lida (não cobra), mas não paga (atrasada)
      const status = evaluation.status === "commented" ? "read" : evaluation.status
      const result = await settle(admin, row.user_id, row.local_date, row.time_zone, status, evaluation)
      if (result.outcome === "charged") report.charged += 1
    } catch {
      report.failed += 1
    }
  }
  return report
}

async function settle(
  admin: SupabaseClient<Database>,
  userId: string,
  date: string,
  timeZone: string,
  status: "commented" | "read" | "missed" | "rest",
  evaluation: ReturnType<typeof evaluateDay>,
): Promise<DayResult> {
  const reading = evaluation.readings.find((item) => item.commented) ?? evaluation.readings.find((item) => item.read)
  const { data, error } = await admin.rpc("planner_settle_day", {
    p_user: userId,
    p_local_date: date,
    p_time_zone: timeZone,
    p_status: status,
    p_metadata: reading ? { enrollmentId: reading.enrollmentId, dayIndex: reading.dayIndex } : {},
  })
  if (error) throw error
  const result = data as { outcome: DayResult["outcome"]; changed: boolean; balance: number }
  return { ...result, date }
}
