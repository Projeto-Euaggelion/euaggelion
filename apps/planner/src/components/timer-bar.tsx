"use client"

import { useState } from "react"
import Link from "next/link"
import { CheckIcon, PauseIcon, PlayIcon, TimerIcon, XIcon } from "lucide-react"

import { Button } from "@euaggelion/ui/components/button"

import { FinishDialog } from "@/components/finish-dialog"
import { formatClock } from "@/lib/format"
import { useEnrollment, useChecks, useNow, useTimer } from "@/lib/hooks"
import { checkedReadings, isReadingChecked } from "@/lib/derived"
import { useFinishTimer } from "@/components/use-finish-timer"
import { discardTimer, pauseTimer, resumeTimer, timerElapsedMs } from "@/lib/store"
import { formatReading } from "@euaggelion/reading"

/** Cronômetro em andamento, fixo no rodapé de qualquer tela (sobrevive a fechar a aba). */
export function TimerBar() {
  const timer = useTimer()
  const enrollment = useEnrollment(timer?.enrollmentId ?? null)
  const checks = useChecks(timer?.enrollmentId)
  const now = useNow(Boolean(timer && timer.pausedAt === undefined))
  const [confirming, setConfirming] = useState(false)
  const finish = useFinishTimer(() => setConfirming(true))

  if (!timer || !enrollment) return null
  const day = enrollment.days[timer.dayIndex]
  if (!day) return null
  const checked = checkedReadings(checks ?? [])
  const pending = day.readings.map((_, index) => index).filter((index) => !isReadingChecked(checked, timer.dayIndex, index))
  const elapsed = timerElapsedMs(timer, now)
  const paused = timer.pausedAt !== undefined

  return (
    <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 mx-auto mt-auto w-full max-w-5xl px-4 pb-3 md:bottom-0 md:px-6">
      <div className="flex items-center gap-3 rounded-xl border border-primary/30 bg-card/95 p-3 shadow-lg backdrop-blur">
        <TimerIcon className={paused ? "size-5 text-muted-foreground" : "size-5 animate-pulse text-primary"} />
        <div className="min-w-0 flex-1">
          <div className="font-mono text-lg leading-none tabular-nums" aria-live="off">
            {formatClock(elapsed)}
          </div>
          <Link href={`/plano?id=${enrollment.id}`} className="block truncate text-xs text-muted-foreground hover:text-foreground">
            {paused ? "Pausado · " : ""}
            {day.readings.map((reading) => formatReading(reading, undefined, { abbreviated: true })).join(" · ")}
          </Link>
        </div>
        <Button variant="ghost" size="icon" onClick={() => (paused ? resumeTimer() : pauseTimer())} aria-label={paused ? "Continuar" : "Pausar"}>
          {paused ? <PlayIcon /> : <PauseIcon />}
        </Button>
        <Button variant="ghost" size="icon" onClick={() => discardTimer()} aria-label="Descartar cronômetro">
          <XIcon />
        </Button>
        <Button onClick={finish}>
          <CheckIcon /> Concluí
        </Button>
      </div>
      <FinishDialog
        open={confirming}
        onOpenChange={setConfirming}
        enrollmentId={enrollment.id}
        dayIndex={timer.dayIndex}
        day={day}
        pending={pending}
        elapsedSeconds={Math.round(elapsed / 1000)}
      />
    </div>
  )
}
