"use client"

import { useState } from "react"
import Link from "next/link"
import { CheckCircle2Icon, CheckIcon, ClockIcon, PlayIcon, TimerIcon } from "lucide-react"

import { Badge } from "@euaggelion/ui/components/badge"
import { Button } from "@euaggelion/ui/components/button"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@euaggelion/ui/components/card"
import { Progress } from "@euaggelion/ui/components/progress"
import { readingLinks, scheduledDates } from "@euaggelion/reading"

import { FinishDialog } from "@/components/finish-dialog"
import { ReadingList } from "@/components/reading-list"
import { ReflectionBlock } from "@/components/reflection"
import { useFinishTimer } from "@/components/use-finish-timer"
import { dayEstimateSeconds, isReadingChecked, scheduleSettings } from "@/lib/derived"
import { formatDate, formatDuration, percent } from "@/lib/format"
import { usePreferences, useTimer } from "@/lib/hooks"
import { startTimer, timerElapsedMs } from "@/lib/store"
import type { EnrollmentView } from "@/lib/use-plans"

/** O dia a ler de um plano: passagens, links, cronômetro e o progresso do plano. */
export function DayCard({ view, dayIndex, heading }: { view: EnrollmentView; dayIndex: number; heading?: string }) {
  const { enrollment, checked, status, progress } = view
  const day = enrollment.days[dayIndex]!
  const timer = useTimer()
  const { linkVersion } = usePreferences()
  const [registering, setRegistering] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const finish = useFinishTimer(() => setConfirming(true))

  const pending = day.readings.map((_, index) => index).filter((index) => !isReadingChecked(checked, dayIndex, index))
  const done = pending.length === 0
  const timing = timer?.enrollmentId === enrollment.id && timer.dayIndex === dayIndex
  const otherTimer = Boolean(timer) && !timing
  const date = enrollment.missedPolicy === "keep" ? scheduledDates(scheduleSettings(enrollment))[dayIndex] : undefined
  const overdue = status.overdue.includes(dayIndex)
  const defaultHeading =
    pending.length === 0
      ? "Lido"
      : overdue
        ? "Atrasado"
        : status.dueToday && status.todayDays.includes(dayIndex)
          ? "Leitura de hoje"
          : status.current === dayIndex
            ? "Próxima leitura"
            : "Programado"

  function start() {
    // Abre o texto já no clique (o navegador bloqueia janelas abertas depois de um await)
    const first = readingLinks(day.readings[pending[0] ?? 0]!, linkVersion)[0]
    if (first) window.open(first.url, "_blank", "noopener")
    void startTimer(enrollment.id, dayIndex)
  }

  return (
    <Card>
      <CardHeader>
        <CardDescription className="flex flex-wrap items-center gap-2">
          <span>{heading ?? defaultHeading}</span>
          {overdue && <Badge variant="destructive">Atrasado</Badge>}
          {status.paused && <Badge variant="secondary">Pausado</Badge>}
        </CardDescription>
        <CardTitle className="text-lg">
          <Link href={`/plano?id=${enrollment.id}`} className="hover:underline">
            {enrollment.title}
          </Link>
        </CardTitle>
        <CardAction>
          <Badge variant="outline" className="gap-1">
            <ClockIcon className="size-3" /> ~{formatDuration(dayEstimateSeconds(day))}
          </Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="text-sm text-muted-foreground">
          Dia {dayIndex + 1} de {enrollment.days.length}
          {date && ` · ${formatDate(date, status.today)}`}
        </div>
        <ReadingList enrollmentId={enrollment.id} dayIndex={dayIndex} day={day} checked={checked} />
        {done && <ReflectionBlock view={view} dayIndex={dayIndex} />}
        <div className="grid gap-1.5">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>{percent(progress.fraction)} do plano</span>
            <span>~{formatDuration(progress.remainingSeconds)} restantes</span>
          </div>
          <Progress value={progress.fraction * 100} aria-label="Progresso do plano" />
        </div>
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
        {done ? (
          <p className="flex items-center gap-2 text-sm text-emerald-500">
            <CheckCircle2Icon className="size-4" /> Leitura concluída
          </p>
        ) : timing ? (
          <>
            <Button onClick={finish}>
              <CheckIcon /> Concluí
            </Button>
            <p className="flex items-center gap-2 text-sm text-primary">
              <TimerIcon className="size-4" /> Cronometrando: o tempo é registrado ao concluir.
            </p>
          </>
        ) : (
          <>
            <Button onClick={start} disabled={otherTimer} title={otherTimer ? "Já há um cronômetro ligado" : undefined}>
              <PlayIcon /> Iniciar leitura
            </Button>
            <Button variant="outline" onClick={() => setRegistering(true)}>
              Já li
            </Button>
          </>
        )}
      </CardFooter>
      {timing && confirming && (
        <FinishDialog
          open
          onOpenChange={setConfirming}
          enrollmentId={enrollment.id}
          dayIndex={dayIndex}
          day={day}
          pending={pending}
          elapsedSeconds={Math.round(timerElapsedMs(timer) / 1000)}
        />
      )}
      <FinishDialog
        open={registering}
        onOpenChange={setRegistering}
        enrollmentId={enrollment.id}
        dayIndex={dayIndex}
        day={day}
        pending={pending}
      />
    </Card>
  )
}
