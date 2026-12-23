import { z } from "zod"

/*
 * Formato da sincronização entre o aparelho e o servidor (POST /api/sync), compartilhado pelos dois
 * lados. O servidor só repassa à RPC `planner_sync` (a RLS limita tudo à conta da sessão).
 */

export const RECORD_KINDS = ["custom_plan", "enrollment", "check", "session", "reflection"] as const
export type RecordKind = (typeof RECORD_KINDS)[number]

export const MAX_CHANGES_PER_SYNC = 200

export const changeSchema = z.object({
  kind: z.enum(RECORD_KINDS),
  id: z.uuid(),
  data: z.record(z.string(), z.unknown()),
  updated_at: z.iso.datetime({ offset: true }),
  deleted_at: z.iso.datetime({ offset: true }).nullable(),
})
export type SyncChange = z.infer<typeof changeSchema>

export const syncRequestSchema = z.object({
  since: z.number().int().min(0),
  changes: z.array(changeSchema).max(MAX_CHANGES_PER_SYNC),
})
export type SyncRequest = z.infer<typeof syncRequestSchema>

export interface RemoteRecord {
  kind: RecordKind
  id: string
  data: Record<string, unknown>
  updated_at: string
  deleted_at: string | null
  seq: number
}

/** Resultado do dia de hoje (leptos), quando a sincronização trouxe leitura ou comentário. */
export interface SyncDayResult {
  outcome: "rewarded" | "read" | "charged" | "missed" | "rest" | "treasury_empty"
  changed: boolean
  balance: number
  date: string
}

export interface SyncResponse {
  acks: { kind: RecordKind; id: string; status: "ok" | "stale"; record?: RemoteRecord }[]
  records: RemoteRecord[]
  cursor: number
  more: boolean
  day?: SyncDayResult | null
}
