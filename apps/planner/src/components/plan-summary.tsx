import { dayVerseCount, estimateReadingSeconds, formatReading, scheduledDates, type PlanDay, type ScheduleSettings } from "@euaggelion/reading"

import { formatDate, formatDuration } from "@/lib/format"

/** Prévia de um plano antes de começar: quantos dias, tempo por dia, quando termina e o 1º dia. */
export function PlanSummary({ days, settings }: { days: PlanDay[]; settings: Omit<ScheduleSettings, "dayCount"> }) {
  if (days.length === 0) return null
  const verses = days.map(dayVerseCount)
  const total = verses.reduce((sum, value) => sum + value, 0)
  const average = estimateReadingSeconds(total / days.length)
  const longest = estimateReadingSeconds(Math.max(...verses))
  const end = scheduledDates({ ...settings, dayCount: days.length }).at(-1)
  return (
    <div className="grid gap-3 rounded-xl border bg-muted/30 p-4 text-sm">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Item label="Dias de leitura" value={days.length} />
        <Item label="Por dia" value={`~${formatDuration(average)}`} />
        <Item label="Dia mais longo" value={`~${formatDuration(longest)}`} />
        <Item label="Termina em" value={end ? formatDate(end, settings.startDate) : "—"} />
      </dl>
      <p className="text-muted-foreground">
        <span className="text-foreground">1º dia:</span> {days[0]!.readings.map((reading) => formatReading(reading)).join(" · ")}
      </p>
    </div>
  )
}

function Item({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  )
}
