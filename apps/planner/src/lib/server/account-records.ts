import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import type { Database } from "@euaggelion/db/types"

import type { Check, Enrollment, Reflection } from "../db"

/*
 * Registros sincronizados de uma conta (`planner_records`), no formato do aparelho. Usado pelo
 * cron (lembretes, cobrança) e pela apuração do dia na sincronização, sempre no servidor.
 */

const PAGE = 1000
type Row = { id: string; data: unknown; deleted_at: string | null }

function asRecord<T>(row: Row): T {
  return { ...(row.data as object), id: row.id, deletedAt: row.deleted_at ?? undefined } as T
}

async function pages(query: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: unknown }>) {
  const rows: Row[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) return rows
  }
}

export interface AccountRecords {
  enrollments: Enrollment[]
  checks: Check[]
  reflections: Reflection[]
}

/**
 * Planos em andamento ou concluídos, as leituras marcadas neles e (com `reflectionsOn`) os
 * comentários dessas datas. Nada excluído.
 */
export async function loadAccountRecords(
  supabase: SupabaseClient<Database>,
  userId: string,
  options: { statuses?: Enrollment["status"][]; reflectionsOn?: string[] } = {},
): Promise<AccountRecords> {
  const live = (kind: Database["public"]["Enums"]["planner_record_kind"]) =>
    supabase.from("planner_records").select("id, data, deleted_at").eq("user_id", userId).eq("kind", kind).is("deleted_at", null)

  const enrollments = (
    await pages((from, to) =>
      live("enrollment")
        .in("data->>status", options.statuses ?? ["active", "completed"])
        .order("id")
        .range(from, to),
    )
  ).map((row) => asRecord<Enrollment>(row))
  if (enrollments.length === 0) return { enrollments, checks: [], reflections: [] }
  const ids = enrollments.map((enrollment) => enrollment.id)

  const checks = (await pages((from, to) => live("check").in("data->>enrollmentId", ids).order("id").range(from, to))).map(
    (row) => asRecord<Check>(row),
  )

  const reflections = options.reflectionsOn?.length ? await loadReflections(supabase, userId, ids, options.reflectionsOn) : []
  return { enrollments, checks, reflections }
}

/** Comentários dos planos nas datas pedidas. */
export async function loadReflections(
  supabase: SupabaseClient<Database>,
  userId: string,
  enrollmentIds: string[],
  dates: string[],
): Promise<Reflection[]> {
  const rows = await pages((from, to) =>
    supabase
      .from("planner_records")
      .select("id, data, deleted_at")
      .eq("user_id", userId)
      .eq("kind", "reflection")
      .is("deleted_at", null)
      .in("data->>enrollmentId", enrollmentIds)
      .in("data->>localDate", dates)
      .order("id")
      .range(from, to),
  )
  return rows.map((row) => asRecord<Reflection>(row))
}

/** O fuso da conta: o do plano ativo editado por último (o mesmo critério do banco). */
export function accountTimeZone(enrollments: readonly Enrollment[]): string {
  const active = enrollments.filter((enrollment) => enrollment.status === "active")
  const latest = [...(active.length ? active : enrollments)].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
  const zone = latest?.timeZone
  try {
    if (zone) {
      new Intl.DateTimeFormat("en-US", { timeZone: zone })
      return zone
    }
  } catch {
    // fuso inválido vindo do aparelho
  }
  return "UTC"
}
