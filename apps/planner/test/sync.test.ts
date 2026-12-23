import { beforeEach, describe, expect, it } from "vitest"

import { deleteAllSyncedData } from "@/lib/backup"
import { onLocalChange, PlannerDatabase, plannerDb, setPlannerDb } from "@/lib/db"
import { setReadingsChecked, startEnrollment, updateEnrollment } from "@/lib/store"
import { forgetAccount, getSyncState, pendingCount, prepareForAccount, syncAll, type SyncTransport } from "@/lib/sync"
import type { RemoteRecord, SyncResponse } from "@/lib/sync-protocol"

/** Servidor em memória com as mesmas regras da RPC planner_sync (por conta, LWW, cursor). */
class FakeServer {
  seq = 0
  rows = new Map<string, RemoteRecord & { user: string }>()
  user = "u1"

  transport: SyncTransport = async ({ since, changes }) => {
    const acks: SyncResponse["acks"] = []
    for (const change of changes) {
      const key = `${this.user}:${change.kind}:${change.id}`
      const current = this.rows.get(key)
      if (!current || Date.parse(current.updated_at) < Date.parse(change.updated_at)) {
        this.rows.set(key, { ...change, seq: ++this.seq, user: this.user })
      }
      const row = this.rows.get(key)!
      if (Date.parse(row.updated_at) === Date.parse(change.updated_at))
        acks.push({ kind: change.kind, id: change.id, status: "ok" })
      else acks.push({ kind: change.kind, id: change.id, status: "stale", record: strip(row) })
    }
    const records = [...this.rows.values()]
      .filter((row) => row.user === this.user && row.seq > since)
      .sort((a, b) => a.seq - b.seq)
      .slice(0, 500)
      .map(strip)
    return { status: 200, body: { acks, records, cursor: records.at(-1)?.seq ?? since, more: records.length === 500 } }
  }
}
function strip(row: RemoteRecord & { user: string }): RemoteRecord {
  const copy: Partial<RemoteRecord & { user: string }> = { ...row }
  delete copy.user
  return copy as RemoteRecord
}

let counter = 0
function device() {
  counter += 1
  return new PlannerDatabase(`sync-${counter}`)
}
const use = (db: PlannerDatabase) => setPlannerDb(db)

const days = [{ readings: ["John.1"] }, { readings: ["John.2"] }]
const start = () =>
  startEnrollment({
    planKind: "catalog",
    planId: "x",
    title: "João",
    days,
    startDate: "2027-01-01",
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    missedPolicy: "keep",
  })

let server: FakeServer
beforeEach(() => {
  server = new FakeServer()
})

describe("sincronização", () => {
  it("sem conta não sincroniza", async () => {
    use(device())
    expect(await syncAll(server.transport)).toBe("signed-out")
  })

  it("leva os dados de um aparelho para o outro", async () => {
    const a = device()
    const b = device()
    use(a)
    await prepareForAccount("u1")
    const id = await start()
    await setReadingsChecked(id, 0, [0], true, "2027-01-01")
    expect(await pendingCount()).toBe(2)
    expect(await syncAll(server.transport)).toBe("ok")
    expect(await pendingCount()).toBe(0)

    use(b)
    await prepareForAccount("u1")
    expect(await syncAll(server.transport)).toBe("ok")
    expect((await plannerDb().enrollments.get(id))?.title).toBe("João")
    expect(await plannerDb().checks.count()).toBe(1)
    expect(await pendingCount()).toBe(0)
  })

  it("a edição mais recente vence, nos dois sentidos", async () => {
    const a = device()
    const b = device()
    use(a)
    await prepareForAccount("u1")
    const id = await start()
    await syncAll(server.transport)
    use(b)
    await prepareForAccount("u1")
    await syncAll(server.transport)

    use(a)
    await updateEnrollment(id, { title: "Antigo" })
    await new Promise((resolve) => setTimeout(resolve, 5))
    use(b)
    await updateEnrollment(id, { title: "Novo" })
    await syncAll(server.transport)
    use(a)
    await syncAll(server.transport) // A envia o mais antigo: o servidor recusa e devolve o novo
    expect((await plannerDb().enrollments.get(id))?.title).toBe("Novo")
    expect(await pendingCount()).toBe(0)
    use(b)
    await syncAll(server.transport)
    expect((await plannerDb().enrollments.get(id))?.title).toBe("Novo")
  })

  it("exclusões viajam (desmarcar e apagar tudo)", async () => {
    const a = device()
    const b = device()
    use(a)
    await prepareForAccount("u1")
    const id = await start()
    await setReadingsChecked(id, 0, [0], true)
    await syncAll(server.transport)
    use(b)
    await prepareForAccount("u1")
    await syncAll(server.transport)

    use(a)
    await setReadingsChecked(id, 0, [0], false)
    await syncAll(server.transport)
    use(b)
    await syncAll(server.transport)
    expect((await plannerDb().checks.toArray()).every((check) => check.deletedAt)).toBe(true)

    await deleteAllSyncedData()
    await syncAll(server.transport)
    use(a)
    await syncAll(server.transport)
    expect((await plannerDb().enrollments.get(id))?.deletedAt).toBeDefined()
  })

  it("ao entrar, junta o que já estava no aparelho; ao trocar de conta, reenvia tudo", async () => {
    use(device())
    const id = await start() // criado sem conta
    await prepareForAccount("u1")
    await syncAll(server.transport)
    expect([...server.rows.keys()].some((key) => key === `u1:enrollment:${id}`)).toBe(true)

    await forgetAccount()
    expect(await getSyncState()).toBeUndefined()
    server.user = "u2"
    await prepareForAccount("u2")
    expect(await pendingCount()).toBe(1)
    await syncAll(server.transport)
    expect([...server.rows.keys()].some((key) => key === `u2:enrollment:${id}`)).toBe(true)
  })

  it("sessão expirada e falha de rede", async () => {
    use(device())
    await prepareForAccount("u1")
    await start()
    expect(await syncAll(async () => ({ status: 401 }))).toBe("signed-out")
    expect(await syncAll(async () => Promise.reject(new Error("offline")))).toBe("error")
    expect(await pendingCount()).toBe(1)
  })

  it("muitas mudanças vão em várias rodadas", async () => {
    use(device())
    await prepareForAccount("u1")
    const id = await startEnrollment({
      planKind: "catalog",
      planId: "x",
      title: "Grande",
      days: Array.from({ length: 450 }, (_, index) => ({ readings: [`Ps.${(index % 150) + 1}`] })),
      startDate: "2027-01-01",
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      missedPolicy: "keep",
    })
    for (let day = 0; day < 450; day += 1) await setReadingsChecked(id, day, [0], true)
    expect(await pendingCount()).toBe(451)
    expect(await syncAll(server.transport)).toBe("ok")
    expect(await pendingCount()).toBe(0)
    expect(server.rows.size).toBe(451)
  })

  it("avisa mudanças locais, mas não as gravadas pela sincronização", async () => {
    use(device())
    await prepareForAccount("u1")
    let changes = 0
    const stop = onLocalChange(() => (changes += 1))
    await start()
    const afterLocal = changes
    expect(afterLocal).toBeGreaterThan(0)
    await syncAll(server.transport)
    expect(changes).toBe(afterLocal)
    stop()
  })
})
