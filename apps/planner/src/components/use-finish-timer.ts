"use client"

import { useCallback } from "react"
import { toast } from "sonner"

import { formatDuration } from "@/lib/format"
import { plannerDb } from "@/lib/db"
import { finishTimer, timerElapsedMs } from "@/lib/store"

/**
 * "Concluí": grava o tempo do cronômetro automaticamente e marca as passagens do dia. Só quando o
 * tempo passa de 2 horas chama `onNeedsConfirmation` (a tela abre o diálogo para conferir).
 */
export function useFinishTimer(onNeedsConfirmation: () => void) {
  return useCallback(async () => {
    const timer = await plannerDb().timer.get("current")
    const seconds = timer ? Math.round(timerElapsedMs(timer) / 1000) : 0
    const result = await finishTimer()
    if (result === "needs-confirmation") onNeedsConfirmation()
    else if (result === "saved") toast.success(`Leitura concluída em ${formatDuration(Math.max(seconds, 1))}.`)
  }, [onNeedsConfirmation])
}
