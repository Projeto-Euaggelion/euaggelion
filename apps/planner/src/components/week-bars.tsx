"use client"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@euaggelion/ui/components/card"
import { cn } from "@euaggelion/ui/lib/utils"
import type { WeekSummary } from "@euaggelion/reading"

import { formatDuration, formatShortWeekday } from "@/lib/format"

/** Tempo de leitura em cada dia da semana (barras). */
export function WeekBars({ week, today }: { week: WeekSummary; today: string }) {
  const max = Math.max(...week.days.map((day) => day.seconds), 1)
  return (
    <Card>
      <CardHeader>
        <CardDescription>Esta semana</CardDescription>
        <CardTitle className="text-2xl tabular-nums">{formatDuration(week.totalSeconds)}</CardTitle>
        <CardDescription>Média de {formatDuration(week.averageSeconds)} por dia</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="grid h-36 grid-cols-7 items-end gap-2" aria-label="Tempo de leitura por dia">
          {week.days.map((day) => {
            const height = day.seconds ? Math.max(6, (day.seconds / max) * 100) : 0
            const isToday = day.date === today
            return (
              <li key={day.date} className="flex h-full flex-col items-center justify-end gap-1.5" title={formatDuration(day.seconds)}>
                <span className="sr-only">
                  {formatShortWeekday(day.date)}: {formatDuration(day.seconds)}
                </span>
                <div className="flex w-full flex-1 items-end rounded-md bg-muted/60">
                  <div
                    className={cn("w-full rounded-md", day.date === week.peak ? "bg-primary" : "bg-primary/45")}
                    style={{ height: `${height}%` }}
                  />
                </div>
                <span className={cn("text-[0.7rem] text-muted-foreground capitalize", isToday && "font-semibold text-foreground")} aria-hidden>
                  {formatShortWeekday(day.date)}
                </span>
              </li>
            )
          })}
        </ul>
      </CardContent>
    </Card>
  )
}
