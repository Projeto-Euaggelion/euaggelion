"use client"

import { useMemo, useState } from "react"
import { ptBR } from "react-day-picker/locale"

import { Button } from "@euaggelion/ui/components/button"
import { Calendar, CalendarDayButton } from "@euaggelion/ui/components/calendar"
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@euaggelion/ui/components/drawer"
import { cn } from "@euaggelion/ui/lib/utils"
import { addDays, readingDatesFrom, scheduledDates, type LocalDate } from "@euaggelion/reading"

import { DayCard } from "@/components/day-card"
import { isReadingChecked, scheduleSettings } from "@/lib/derived"
import { formatDate, formatWeekday } from "@/lib/format"
import { usePreferences } from "@/lib/hooks"
import type { EnrollmentView } from "@/lib/use-plans"

/*
 * Calendário do plano (mês a mês). Cada data com leitura tem um ponto com a situação; clicar abre a
 * leitura do dia num drawer (com marcar, cronômetro e "Já li").
 */

type DayState = "done" | "partial" | "overdue" | "pending"

const toDate = (date: LocalDate) => {
  const [year, month, day] = date.split("-").map(Number)
  return new Date(year!, month! - 1, day!)
}
const toLocal = (date: Date): LocalDate =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`

/** A data de cada dia do plano: fixa (`keep`), a de conclusão ou a prevista (`shift`). */
export function dayDates(view: EnrollmentView): (LocalDate | undefined)[] {
  const { enrollment, completed, status } = view
  const settings = scheduleSettings(enrollment)
  if (enrollment.missedPolicy === "keep") return scheduledDates(settings)
  const pending = enrollment.days.map((_, index) => index).filter((index) => !completed.has(index))
  const readToday = [...completed.values()].includes(status.today)
  const from = readToday ? addDays(status.today, 1) : status.today
  const projected = readingDatesFrom(settings, from < enrollment.startDate ? enrollment.startDate : from, pending.length)
  const dates: (LocalDate | undefined)[] = enrollment.days.map((_, index) => completed.get(index))
  pending.forEach((day, position) => (dates[day] = projected[position]))
  return dates
}

export function PlanCalendar({ view }: { view: EnrollmentView }) {
  const { enrollment, checked, completed, status } = view
  const { weekStartsOn } = usePreferences()

  // data → dias do plano nela (mais de um quando se adianta a leitura)
  const byDate = useMemo(() => {
    const map = new Map<LocalDate, number[]>()
    dayDates(view).forEach((date, index) => {
      if (date) map.set(date, [...(map.get(date) ?? []), index])
    })
    return map
  }, [view])

  const states = useMemo(() => {
    const groups: Record<DayState, Date[]> = { done: [], partial: [], overdue: [], pending: [] }
    for (const [date, days] of byDate) {
      const state: DayState = days.every((day) => completed.has(day))
        ? "done"
        : days.some((day) => status.overdue.includes(day))
          ? "overdue"
          : days.some((day) => enrollment.days[day]!.readings.some((_, reading) => isReadingChecked(checked, day, reading)))
            ? "partial"
            : "pending"
      groups[state].push(toDate(date))
    }
    return groups
  }, [byDate, completed, checked, status.overdue, enrollment.days])

  const currentDate = status.current !== undefined ? dayDates(view)[status.current] : undefined
  const [month, setMonth] = useState(() => toDate(currentDate ?? status.today))
  const [selected, setSelected] = useState<LocalDate | null>(null)
  const selectedDays = selected ? (byDate.get(selected) ?? []) : []
  const range = { first: [...byDate.keys()].sort()[0], last: [...byDate.keys()].sort().at(-1) }

  return (
    <section className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-medium">Calendário</h3>
        <Button variant="ghost" size="sm" onClick={() => setMonth(toDate(status.today))}>
          Hoje
        </Button>
      </div>

      <div className="rounded-xl border bg-card p-2 sm:p-4">
        <Calendar
          mode="single"
          locale={ptBR}
          weekStartsOn={weekStartsOn}
          month={month}
          onMonthChange={setMonth}
          startMonth={range.first ? toDate(range.first) : undefined}
          endMonth={range.last ? toDate(range.last) : undefined}
          selected={selected ? toDate(selected) : undefined}
          onDayClick={(date) => {
            const key = toLocal(date)
            if (byDate.has(key)) setSelected(key)
          }}
          disabled={(date) => !byDate.has(toLocal(date))}
          modifiers={{ ...states, current: currentDate ? [toDate(currentDate)] : [] }}
          className="mx-auto w-full max-w-md bg-transparent p-0 [--cell-size:--spacing(10)] sm:[--cell-size:--spacing(12)]"
          classNames={{ root: "w-full", disabled: "text-muted-foreground opacity-40" }}
          components={{
            DayButton: PlanDayButton,
          }}
        />
        <ul className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {(Object.keys(STATE_LABELS) as DayState[]).map((state) => (
            <li key={state} className="flex items-center gap-1.5">
              <i className={cn("size-1.5 rounded-full", DOT[state])} /> {STATE_LABELS[state]}
            </li>
          ))}
        </ul>
      </div>

      <Drawer open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <DrawerContent>
          <div className="mx-auto w-full max-w-2xl overflow-y-auto">
            <DrawerHeader>
              <DrawerTitle>{selected && formatDate(selected, status.today)}</DrawerTitle>
              <DrawerDescription className="capitalize">{selected && formatWeekday(selected)}</DrawerDescription>
            </DrawerHeader>
            <div className="grid gap-4 px-4">
              {selectedDays.map((day) => (
                <DayCard key={day} view={view} dayIndex={day} />
              ))}
            </div>
            <DrawerFooter>
              <DrawerClose asChild>
                <Button variant="outline">Fechar</Button>
              </DrawerClose>
            </DrawerFooter>
          </div>
        </DrawerContent>
      </Drawer>
    </section>
  )
}

/** O dia do calendário com o ponto da situação. */
function PlanDayButton({ modifiers, children, ...props }: React.ComponentProps<typeof CalendarDayButton>) {
  const state: DayState | undefined = modifiers.done
    ? "done"
    : modifiers.overdue
      ? "overdue"
      : modifiers.partial
        ? "partial"
        : modifiers.pending
          ? "pending"
          : undefined
  return (
    <CalendarDayButton
      modifiers={modifiers}
      {...props}
      aria-label={state ? `${children}: ${STATE_LABELS[state]}` : undefined}
      className={cn(modifiers.current && !modifiers.selected && "ring-1 ring-primary")}
    >
      {children}
      <i
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          !state && "bg-transparent",
          state === "done" && "bg-emerald-500",
          state === "partial" && "bg-amber-500",
          state === "overdue" && "bg-destructive",
          state === "pending" && "bg-muted-foreground/50",
          modifiers.selected && "bg-primary-foreground",
        )}
      />
    </CalendarDayButton>
  )
}

const STATE_LABELS: Record<DayState, string> = {
  done: "Lido",
  partial: "Em parte",
  overdue: "Atrasado",
  pending: "A ler",
}

const DOT: Record<DayState, string> = {
  done: "bg-emerald-500",
  partial: "bg-amber-500",
  overdue: "bg-destructive",
  pending: "bg-muted-foreground/50",
}
