"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { BookOpenIcon, CalendarCheckIcon, CheckCircle2Icon, ClockIcon, FlameIcon, LibraryBigIcon } from "lucide-react"

import { Button } from "@euaggelion/ui/components/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@euaggelion/ui/components/empty"
import { Skeleton } from "@euaggelion/ui/components/skeleton"
import { computeStreak, isReadingDate, weekSummary } from "@euaggelion/reading"

import { DayCard } from "@/components/day-card"
import { ReflectionBlock } from "@/components/reflection"
import { StatChip } from "@/components/stat-chip"
import { WeekBars } from "@/components/week-bars"
import { activityDates, scheduleSettings } from "@/lib/derived"
import { formatDate, formatDuration, formatWeekday, percent } from "@/lib/format"
import { usePreferences, useSessions } from "@/lib/hooks"
import { usePlanViews, type EnrollmentView } from "@/lib/use-plans"

export function TodayView() {
  const { views, today } = usePlanViews()
  const sessions = useSessions()
  const { weekStartsOn } = usePreferences()

  const active = useMemo(() => views?.filter((view) => view.enrollment.status === "active") ?? [], [views])
  const stats = useMemo(() => {
    if (!views || !sessions) return undefined
    const checks = views.flatMap((view) => view.checks)
    const settings = active.map((view) => scheduleSettings(view.enrollment))
    // Dia de leitura: em algum plano ativo (sem planos ativos, todo dia conta)
    const readingDay = (date: string) => settings.length === 0 || settings.some((item) => isReadingDate(item, date))
    const todaySessions = sessions.filter((session) => session.localDate === today)
    return {
      streak: computeStreak(activityDates(checks, sessions), readingDay, today),
      week: weekSummary(sessions, today, weekStartsOn),
      todaySeconds: todaySessions.reduce((sum, session) => sum + session.durationSec, 0),
      todaySessions: todaySessions.length,
    }
  }, [views, sessions, active, today, weekStartsOn])

  if (!views || !stats) return <TodaySkeleton />

  if (active.length === 0) {
    const finished = views.some((view) => view.enrollment.status === "completed")
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <BookOpenIcon />
          </EmptyMedia>
          <EmptyTitle>{finished ? "Plano concluído!" : "Comece um plano de leitura"}</EmptyTitle>
          <EmptyDescription>
            {finished
              ? "Você terminou os seus planos. Que tal começar outro?"
              : "Escolha a ordem (capa a capa, cronológica, mista…) e em quanto tempo quer ler. Seus dados ficam neste aparelho."}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild>
            <Link href="/planos">
              <LibraryBigIcon /> Ver os planos
            </Link>
          </Button>
        </EmptyContent>
      </Empty>
    )
  }

  return (
    <div className="grid gap-6">
      <div>
        <p className="text-sm text-muted-foreground capitalize">{formatWeekday(today)}</p>
        <h2 className="text-2xl font-semibold tracking-tight">{formatDate(today, today)}</h2>
      </div>

      <WeekBars week={stats.week} today={today} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatChip icon={ClockIcon} value={formatDuration(stats.todaySeconds)} label="lidos hoje" />
        <StatChip
          icon={BookOpenIcon}
          value={stats.todaySessions}
          label={stats.todaySessions === 1 ? "sessão hoje" : "sessões hoje"}
        />
        <StatChip
          icon={FlameIcon}
          value={`${stats.streak.current} ${stats.streak.current === 1 ? "dia" : "dias"}`}
          label={stats.streak.readToday ? "de sequência" : "de sequência · leia hoje"}
        />
        <StatChip icon={CalendarCheckIcon} value={active.length} label={active.length === 1 ? "plano ativo" : "planos ativos"} />
      </div>

      <div className="grid content-start gap-4">
        {active.map((view) => {
          const { status } = view
          if (status.paused) {
            return (
              <p key={view.enrollment.id} className="rounded-xl border p-4 text-sm text-muted-foreground">
                <Link href={`/plano?id=${view.enrollment.id}`} className="font-medium text-foreground hover:underline">
                  {view.enrollment.title}
                </Link>{" "}
                está pausado.
              </p>
            )
          }
          const dayIndex = status.current
          if (dayIndex === undefined) return null
          const late = status.overdue.length
          const readToday = [...view.completed.values()].includes(today)
          if (readToday && !status.dueToday && status.overdue.length === 0) {
            return <TodayDone key={view.enrollment.id} view={view} dayIndex={dayIndex} />
          }
          const heading = status.overdue.includes(dayIndex)
            ? "Atrasado"
            : status.todayDays.includes(dayIndex) && status.dueToday
              ? "Leitura de hoje"
              : "Próxima leitura"
          return (
            <div key={view.enrollment.id} className="grid gap-2">
              {late > 1 && (
                <p className="text-sm text-muted-foreground">
                  {late} dias atrasados neste plano.{" "}
                  <Link href={`/plano?id=${view.enrollment.id}`} className="text-primary hover:underline">
                    Ver o calendário
                  </Link>
                </p>
              )}
              <DayCard view={view} dayIndex={dayIndex} heading={heading} />
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** O dia já foi lido: parabéns, e a opção de adiantar o próximo. */
function TodayDone({ view, dayIndex }: { view: EnrollmentView; dayIndex: number }) {
  const [ahead, setAhead] = useState(false)
  const today = view.status.today
  const readToday = [...view.completed].filter(([, date]) => date === today).map(([index]) => index)
  if (ahead) return <DayCard view={view} dayIndex={dayIndex} heading="Lendo adiantado" />
  return (
    <div className="grid gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <CheckCircle2Icon className="size-5 text-emerald-500" />
        <div className="min-w-0 flex-1">
          <div className="font-medium">Leitura de hoje concluída</div>
          <Link href={`/plano?id=${view.enrollment.id}`} className="text-sm text-muted-foreground hover:underline">
            {view.enrollment.title} · {percent(view.progress.fraction)}
          </Link>
        </div>
        <Button variant="outline" size="sm" onClick={() => setAhead(true)}>
          Adiantar o dia {dayIndex + 1}
        </Button>
      </div>
      {readToday.map((index) => (
        <ReflectionBlock key={index} view={view} dayIndex={index} />
      ))}
    </div>
  )
}

function TodaySkeleton() {
  return (
    <div className="grid gap-6" aria-busy>
      <Skeleton className="h-12 w-48" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-16" />
        ))}
      </div>
      <Skeleton className="h-72" />
    </div>
  )
}
