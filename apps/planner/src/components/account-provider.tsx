"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"

import { toast } from "sonner"

import { onLocalChange } from "@/lib/db"
import type { SyncDayResult } from "@/lib/sync-protocol"
import { BASE_PATH } from "@/lib/links"
import { forgetPushSubscription } from "@/lib/push"
import {
  forgetAccount,
  getStoredAccount,
  getSyncState,
  httpTransport,
  prepareForAccount,
  storeAccount,
  syncAll,
  type StoredAccount,
} from "@/lib/sync"

/*
 * Conta e sincronização no aparelho. Sem conta, nada muda (tudo no IndexedDB). Com conta, sincroniza
 * ao abrir, logo depois de cada mudança local, ao voltar a conexão ou o foco, e a cada 5 minutos.
 * A conta fica guardada no aparelho para o menu funcionar offline; quem decide se a sessão vale é o
 * servidor (/api/me e /api/sync).
 */

export type SyncStatus = "idle" | "syncing" | "error" | "offline"

interface AccountContextValue {
  /** `undefined` enquanto carrega. */
  account: StoredAccount | null | undefined
  status: SyncStatus
  lastSyncAt?: string
  syncNow: () => void
}

/** Aviso do dia apurado na sincronização (só quando acabou de mudar). */
function announceDay(day: SyncDayResult) {
  if (!day.changed) return
  if (day.outcome === "rewarded") toast.success("+1 lepto pela leitura de hoje", { description: "Veja na Carteira." })
  else if (day.outcome === "read")
    toast("Leitura registrada", { description: "Escreva o comentário de hoje para receber o lepto." })
}

const AccountContext = createContext<AccountContextValue>({ account: undefined, status: "idle", syncNow: () => {} })

export function useAccount() {
  return useContext(AccountContext)
}

const DEBOUNCE_MS = 1500
const INTERVAL_MS = 5 * 60 * 1000

export function AccountProvider({ children }: { children: React.ReactNode }) {
  const [account, setAccount] = useState<StoredAccount | null | undefined>(undefined)
  const [status, setStatus] = useState<SyncStatus>("idle")
  const [lastSyncAt, setLastSyncAt] = useState<string>()
  const running = useRef(false)
  const again = useRef(false)
  const timer = useRef<number | undefined>(undefined)
  const accountRef = useRef<StoredAccount | null | undefined>(undefined)

  const signedOut = useCallback(async () => {
    await forgetPushSubscription()
    await forgetAccount()
    accountRef.current = null
    setAccount(null)
    setStatus("idle")
  }, [])

  const run = useCallback(async () => {
    if (!accountRef.current) return
    if (running.current) {
      again.current = true
      return
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setStatus("offline")
      return
    }
    running.current = true
    setStatus("syncing")
    try {
      do {
        again.current = false
        const result = await syncAll(httpTransport(BASE_PATH), undefined, announceDay)
        if (result === "signed-out") {
          await signedOut()
          return
        }
        setStatus(result === "ok" ? "idle" : "error")
        if (result !== "ok") return
      } while (again.current)
      setLastSyncAt((await getSyncState())?.lastSyncAt)
    } finally {
      running.current = false
    }
  }, [signedOut])

  const schedule = useCallback(
    (delay = DEBOUNCE_MS) => {
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => void run(), delay)
    },
    [run],
  )

  // Conta: a guardada (para já mostrar) e a do servidor (a que vale)
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const stored = await getStoredAccount().catch(() => undefined)
      if (cancelled) return
      accountRef.current = stored ?? null
      setAccount(stored ?? null)
      setLastSyncAt((await getSyncState().catch(() => undefined))?.lastSyncAt)
      try {
        const response = await fetch(`${BASE_PATH}/api/me`, { cache: "no-store", credentials: "same-origin" })
        if (!response.ok) return // sem servidor (offline): fica com a guardada
        const { account: current } = (await response.json()) as { account: StoredAccount | null }
        if (cancelled) return
        if (!current) {
          if (stored) await signedOut()
          return
        }
        await prepareForAccount(current.id)
        await storeAccount(current)
        accountRef.current = current
        setAccount(current)
        void run()
      } catch {
        if (stored) setStatus("offline")
      }
    })()
    return () => {
      cancelled = true
    }
  }, [run, signedOut])

  useEffect(() => {
    const stopLocal = onLocalChange(() => {
      if (accountRef.current) schedule()
    })
    const onOnline = () => schedule(0)
    const onVisible = () => document.visibilityState === "visible" && schedule(0)
    window.addEventListener("online", onOnline)
    document.addEventListener("visibilitychange", onVisible)
    const interval = window.setInterval(() => schedule(0), INTERVAL_MS)
    return () => {
      stopLocal()
      window.removeEventListener("online", onOnline)
      document.removeEventListener("visibilitychange", onVisible)
      window.clearInterval(interval)
      window.clearTimeout(timer.current)
    }
  }, [schedule])

  const value = useMemo(
    () => ({ account, status, lastSyncAt, syncNow: () => schedule(0) }),
    [account, status, lastSyncAt, schedule],
  )
  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>
}
