"use client"

import { useMemo } from "react"
import { BookOpenIcon, ClockIcon, FlameIcon, TrophyIcon } from "lucide-react"

import { getGenre } from "@euaggelion/bible"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@euaggelion/ui/components/card"
import { Progress } from "@euaggelion/ui/components/progress"
import { Skeleton } from "@euaggelion/ui/components/skeleton"
import { computeStreak, genreShares, isReadingDate, weekSummary } from "@euaggelion/reading"

import { BadgesCard } from "@/components/badges-card"
import { StatChip } from "@/components/stat-chip"
import { WeekBars } from "@/components/week-bars"
import { activityDates, readRanges, scheduleSettings } from "@/lib/derived"
import { formatDuration } from "@/lib/format"
import { usePreferences, useSessions } from "@/lib/hooks"
import { usePlanViews } from "@/lib/use-plans"

const numberFormat = new Intl.NumberFormat("pt-BR")

export function StatsView() {
  const { views, today } = usePlanViews()
  const sessions = useSessions()
  const { weekStartsOn } = usePreferences()

  const stats = useMemo(() => {
    if (!views || !sessions) return undefined
    const checks = views.flatMap((view) => view.checks)
    const enrollments = views.map((view) => view.enrollment)
    const ranges = readRanges(enrollments, checks)
    const settings = views.filter((view) => view.enrollment.status === "active").map((view) => scheduleSettings(view.enrollment))
    const readingDay = (date: string) => settings.length === 0 || settings.some((item) => isReadingDate(item, date))
    return {
      totalSeconds: sessions.reduce((sum, session) => sum + session.durationSec, 0),
      sessions: sessions.length,
      verses: ranges.reduce((sum, range) => sum + range.end - range.start + 1, 0),
      streak: computeStreak(activityDates(checks, sessions), readingDay, today),
      week: weekSummary(sessions, today, weekStartsOn),
      genres: genreShares(ranges),
      completed: enrollments.filter((enrollment) => enrollment.status === "completed").length,
    }
  }, [views, sessions, today, weekStartsOn])

  if (!stats) return <Skeleton className="h-64" />

  return (
    <div className="grid gap-6">
      <WeekBars week={stats.week} today={today} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatChip
          icon={ClockIcon}
          value={formatDuration(stats.totalSeconds)}
          label={`em ${stats.sessions} ${stats.sessions === 1 ? "sessão" : "sessões"}`}
        />
        <StatChip icon={BookOpenIcon} value={numberFormat.format(stats.verses)} label="versículos lidos" />
        <StatChip
          icon={FlameIcon}
          value={`${stats.streak.current} ${stats.streak.current === 1 ? "dia" : "dias"}`}
          label="sequência atual"
        />
        <StatChip
          icon={TrophyIcon}
          value={`${stats.streak.best} ${stats.streak.best === 1 ? "dia" : "dias"}`}
          label="melhor sequência"
        />
      </div>

      <BadgesCard />

      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardDescription>O que você leu, por gênero</CardDescription>
            <CardTitle>Gêneros literários</CardTitle>
          </CardHeader>
          <CardContent>
            {stats.genres.length === 0 ? (
              <p className="text-sm text-muted-foreground">Marque leituras como lidas para ver a distribuição por gênero.</p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {stats.genres.map((share) => (
                  <li key={share.genre} className="grid gap-1.5 rounded-lg border p-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-medium">{getGenre(share.genre).name}</span>
                      <span className="text-lg font-semibold tabular-nums">{Math.round(share.share * 100)}%</span>
                    </div>
                    <Progress value={share.share * 100} aria-label={getGenre(share.genre).name} />
                    <span className="text-xs text-muted-foreground">{numberFormat.format(share.verses)} versículos</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
