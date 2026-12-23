"use client"

import { useLiveQuery } from "dexie-react-hooks"
import { useEffect, useState, useSyncExternalStore } from "react"

import type { LocalDate } from "@euaggelion/reading"

import { plannerDb, type Check, type Enrollment, type ReadingSession, type Reflection } from "./db"
import { DEFAULT_PREFERENCES, localToday, type Preferences } from "./store"

/*
 * Leituras do banco local que acompanham as mudanças em tempo real (useLiveQuery). `undefined`
 * enquanto carrega: as telas mostram o esqueleto nesse meio-tempo.
 */

export function useEnrollments(): Enrollment[] | undefined {
  return useLiveQuery(
    async () =>
      (await plannerDb().enrollments.toArray())
        .filter((item) => !item.deletedAt)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [],
  )
}

export function useEnrollment(id: string | null): Enrollment | null | undefined {
  return useLiveQuery(async () => {
    if (!id) return null
    const enrollment = await plannerDb().enrollments.get(id)
    return enrollment && !enrollment.deletedAt ? enrollment : null
  }, [id])
}

export function useChecks(enrollmentId?: string): Check[] | undefined {
  return useLiveQuery(async () => {
    const db = plannerDb()
    const checks = enrollmentId ? await db.checks.where("enrollmentId").equals(enrollmentId).toArray() : await db.checks.toArray()
    return checks.filter((check) => !check.deletedAt)
  }, [enrollmentId])
}

/** Comentários da leitura do dia (não excluídos). */
export function useReflections(enrollmentId?: string): Reflection[] | undefined {
  return useLiveQuery(async () => {
    const db = plannerDb()
    const items = enrollmentId
      ? await db.reflections.where("[enrollmentId+dayIndex]").between([enrollmentId, 0], [enrollmentId, Infinity]).toArray()
      : await db.reflections.toArray()
    return items.filter((item) => !item.deletedAt)
  }, [enrollmentId])
}

export function useSessions(): ReadingSession[] | undefined {
  return useLiveQuery(async () => (await plannerDb().sessions.toArray()).filter((session) => !session.deletedAt), [])
}

export function useTimer() {
  return useLiveQuery(() => plannerDb().timer.get("current"), [])
}

export function usePreferences(): Preferences {
  const rows = useLiveQuery(() => plannerDb().settings.toArray(), [])
  const preferences = { ...DEFAULT_PREFERENCES }
  for (const row of rows ?? []) if (row.key in preferences) (preferences as Record<string, unknown>)[row.key] = row.value
  return preferences
}

function subscribeToday(onChange: () => void) {
  const interval = window.setInterval(onChange, 60_000)
  document.addEventListener("visibilitychange", onChange)
  return () => {
    window.clearInterval(interval)
    document.removeEventListener("visibilitychange", onChange)
  }
}

/**
 * A data de hoje no aparelho; muda sozinha na virada do dia e quando a aba volta ao foco. No HTML
 * gerado no build vale a data do build (as telas só mostram datas depois de ler o banco local).
 */
export function useToday(): LocalDate {
  return useSyncExternalStore(subscribeToday, localToday, localToday)
}

function subscribeNothing() {
  return () => {}
}

/** `false` no HTML do build e na hidratação; `true` depois, no navegador. */
export function useIsClient(): boolean {
  return useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  )
}

/** Um relógio que avança a cada segundo (para o cronômetro). */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const interval = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [active])
  return now
}
