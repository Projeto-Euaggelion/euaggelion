import type { Table } from "dexie"

import { plannerDb, SYNCED_TABLES } from "./db"
import {
  MAX_CHANGES_PER_SYNC,
  type RecordKind,
  type RemoteRecord,
  type SyncChange,
  type SyncDayResult,
  type SyncRequest,
  type SyncResponse,
} from "./sync-protocol"

/*
 * Sincronização do aparelho com a conta (fase 2). O IndexedDB continua sendo a fonte da verdade no
 * aparelho; o servidor guarda uma cópia por conta.
 *
 * Cada rodada envia até 200 registros ainda não sincronizados (sem `syncedAt`) e recebe o que mudou
 * no servidor depois do cursor. Conflito: vence a edição mais recente (`updatedAt`). Exclusões são
 * lógicas (`deletedAt`), então também viajam.
 */

interface LocalRecord {
  id: string
  updatedAt: string
  deletedAt?: string
  syncedAt?: string
  [key: string]: unknown
}

export interface StoredAccount {
  id: string
  name: string
  email: string
}

export interface SyncState {
  userId: string
  cursor: number
  lastSyncAt?: string
}

export type SyncResult = "ok" | "signed-out" | "error"

/** Envia uma rodada ao servidor (em produção, POST /api/sync). */
export type SyncTransport = (request: SyncRequest) => Promise<{ status: number; body?: SyncResponse }>

const KINDS = Object.keys(SYNCED_TABLES) as RecordKind[]

function table(kind: RecordKind): Table<LocalRecord, string> {
  return plannerDb().table(SYNCED_TABLES[kind])
}

const time = (iso: string | null | undefined) => (iso ? Date.parse(iso) : Number.NEGATIVE_INFINITY)
const iso = (value: string) => new Date(value).toISOString()

export async function getSyncState(): Promise<SyncState | undefined> {
  return (await plannerDb().settings.get("sync"))?.value as SyncState | undefined
}

async function saveSyncState(state: SyncState) {
  await plannerDb().settings.put({ key: "sync", value: state })
}

export async function getStoredAccount(): Promise<StoredAccount | undefined> {
  return (await plannerDb().settings.get("account"))?.value as StoredAccount | undefined
}

export async function storeAccount(account: StoredAccount | null) {
  if (account) await plannerDb().settings.put({ key: "account", value: account })
  else await plannerDb().settings.delete("account")
}

/**
 * Prepara o aparelho para a conta: na primeira vez (ou ao trocar de conta) tudo o que está aqui
 * volta para a fila de envio e o cursor recomeça, para juntar os dados do aparelho aos da conta.
 */
export async function prepareForAccount(userId: string): Promise<void> {
  const state = await getSyncState()
  if (state?.userId === userId) return
  const db = plannerDb()
  await db.transaction("rw", [...Object.values(SYNCED_TABLES).map((name) => db.table(name)), db.settings], async () => {
    for (const kind of KINDS) {
      await table(kind)
        .filter((record) => record.syncedAt !== undefined)
        .modify((record) => {
          delete record.syncedAt
        })
    }
    await saveSyncState({ userId, cursor: 0 })
  })
}

/** Ao sair: o aparelho deixa de sincronizar (os dados ficam). */
export async function forgetAccount(): Promise<void> {
  await plannerDb().transaction("rw", plannerDb().settings, async () => {
    await plannerDb().settings.delete("sync")
    await plannerDb().settings.delete("account")
  })
}

/** Quantos registros ainda não foram enviados. */
export async function pendingCount(): Promise<number> {
  let count = 0
  for (const kind of KINDS)
    count += await table(kind)
      .filter((record) => !record.syncedAt)
      .count()
  return count
}

async function collectPending(limit: number): Promise<{ kind: RecordKind; record: LocalRecord }[]> {
  const pending: { kind: RecordKind; record: LocalRecord }[] = []
  for (const kind of KINDS) {
    if (pending.length >= limit) break
    const records = await table(kind)
      .filter((record) => !record.syncedAt)
      .limit(limit - pending.length)
      .toArray()
    for (const record of records) pending.push({ kind, record })
  }
  return pending
}

function toChange(kind: RecordKind, record: LocalRecord): SyncChange {
  const data: Record<string, unknown> = { ...record }
  delete data.syncedAt
  return {
    kind,
    id: record.id,
    data,
    updated_at: iso(record.updatedAt),
    deleted_at: record.deletedAt ? iso(record.deletedAt) : null,
  }
}

/** Adota a versão do servidor se for mais recente que a do aparelho. */
async function applyRemote(remote: RemoteRecord, syncedAt: string): Promise<void> {
  if (!(remote.kind in SYNCED_TABLES)) return
  const target = table(remote.kind)
  const local = await target.get(remote.id)
  const remoteTime = time(remote.updated_at)
  const localTime = time(local?.updatedAt)
  if (!local || remoteTime > localTime) {
    const record: LocalRecord = {
      ...(remote.data as Partial<LocalRecord>),
      id: remote.id,
      updatedAt: iso(remote.updated_at),
      syncedAt,
    }
    if (remote.deleted_at) record.deletedAt = iso(remote.deleted_at)
    else delete record.deletedAt
    await target.put(record)
  } else if (remoteTime === localTime && !local.syncedAt) {
    await target.put({ ...local, syncedAt })
  }
  // Senão a versão do aparelho é mais nova: vai na próxima rodada
}

/** Uma sincronização completa (várias rodadas, até não haver nada a enviar nem a receber). */
export async function syncAll(
  transport: SyncTransport,
  maxRounds = 50,
  onDay?: (day: SyncDayResult) => void,
): Promise<SyncResult> {
  const state = await getSyncState()
  if (!state) return "signed-out"
  let cursor = state.cursor

  for (let round = 0; round < maxRounds; round += 1) {
    const pending = await collectPending(MAX_CHANGES_PER_SYNC)
    const sent = new Map(pending.map(({ kind, record }) => [`${kind}:${record.id}`, record.updatedAt]))
    let response: Awaited<ReturnType<SyncTransport>>
    try {
      response = await transport({ since: cursor, changes: pending.map(({ kind, record }) => toChange(kind, record)) })
    } catch {
      return "error"
    }
    if (response.status === 401) return "signed-out"
    if (response.status !== 200 || !response.body) return "error"

    const body = response.body
    if (body.day) onDay?.(body.day)
    const now = new Date().toISOString()
    const db = plannerDb()
    await db.transaction("rw", [...Object.values(SYNCED_TABLES).map((name) => db.table(name)), db.settings], async () => {
      for (const ack of body.acks) {
        const target = table(ack.kind)
        const local = await target.get(ack.id)
        // Se o registro mudou de novo durante o envio, fica para a próxima rodada
        if (!local || local.updatedAt !== sent.get(`${ack.kind}:${ack.id}`)) continue
        if (ack.status === "ok") await target.put({ ...local, syncedAt: now })
        else if (ack.record) await applyRemote(ack.record, now)
      }
      for (const remote of body.records) await applyRemote(remote, now)
      cursor = Math.max(cursor, body.cursor)
      await saveSyncState({ ...state, cursor, lastSyncAt: now })
    })

    if (pending.length < MAX_CHANGES_PER_SYNC && !body.more) return "ok"
  }
  return "ok"
}

/** Transporte HTTP: POST /api/sync no próprio planner (a sessão vai nos cookies). */
export function httpTransport(basePath: string): SyncTransport {
  return async (request) => {
    const response = await fetch(`${basePath}/api/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      credentials: "same-origin",
      cache: "no-store",
    })
    return { status: response.status, body: response.ok ? ((await response.json()) as SyncResponse) : undefined }
  }
}
