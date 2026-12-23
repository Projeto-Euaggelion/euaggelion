"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { CheckIcon, MoreHorizontalIcon, PauseIcon, PlayIcon, RotateCcwIcon, Settings2Icon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@euaggelion/ui/components/badge"
import { Button } from "@euaggelion/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@euaggelion/ui/components/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@euaggelion/ui/components/dropdown-menu"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@euaggelion/ui/components/empty"
import { Progress } from "@euaggelion/ui/components/progress"
import { Skeleton } from "@euaggelion/ui/components/skeleton"
import { cn } from "@euaggelion/ui/lib/utils"
import { addDays, formatReading, readingDatesFrom, scheduledDates, type LocalDate } from "@euaggelion/reading"

import { DayCard } from "@/components/day-card"
import { ReadingList } from "@/components/reading-list"
import { ScheduleFields, type ScheduleValues } from "@/components/schedule-fields"
import { isReadingChecked, scheduleSettings } from "@/lib/derived"
import { formatDate, formatDuration, percent } from "@/lib/format"
import { useChecks, useEnrollment, useToday } from "@/lib/hooks"
import {
  abandonEnrollment,
  deleteEnrollment,
  pauseEnrollment,
  reactivateEnrollment,
  restartEnrollment,
  resumeEnrollment,
  updateEnrollment,
} from "@/lib/store"
import { enrollmentView, type EnrollmentView } from "@/lib/use-plans"

export function PlanDetail() {
  const id = useSearchParams().get("id")
  const enrollment = useEnrollment(id)
  const checks = useChecks(id ?? undefined)
  const today = useToday()
  const view = useMemo(() => (enrollment && checks ? enrollmentView(enrollment, checks, today) : undefined), [enrollment, checks, today])

  if (enrollment === undefined || (enrollment && !view)) return <Skeleton className="h-64" />
  if (!enrollment || !view) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyTitle>Plano não encontrado</EmptyTitle>
          <EmptyDescription>
            Ele pode ter sido removido ou estar em outro aparelho. <Link href="/meus-planos" className="text-primary hover:underline">Ver meus planos</Link>
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return <PlanDetailContent view={view} />
}

function PlanDetailContent({ view }: { view: EnrollmentView }) {
  const { enrollment, status, progress } = view
  const active = enrollment.status === "active"
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl font-semibold tracking-tight">{enrollment.title}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {enrollment.durationLabel && <span>{enrollment.durationLabel} ·</span>}
            <span>Começou em {formatDate(enrollment.startDate, status.today)}</span>
            {enrollment.status === "completed" && <Badge>Concluído</Badge>}
            {enrollment.status === "abandoned" && <Badge variant="secondary">Interrompido</Badge>}
            {status.paused && <Badge variant="secondary">Pausado</Badge>}
          </p>
        </div>
        <PlanActions view={view} />
      </div>

      <div className="grid gap-2 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap justify-between gap-2 text-sm">
          <span>
            <span className="font-semibold">{percent(progress.fraction)}</span>{" "}
            <span className="text-muted-foreground">
              · {status.completedCount} de {enrollment.days.length} dias
            </span>
          </span>
          <span className="text-muted-foreground">
            {active && status.projectedEnd ? `Previsão de término: ${formatDate(status.projectedEnd, status.today)} · ` : ""}~
            {formatDuration(progress.remainingSeconds)} restantes
          </span>
        </div>
        <Progress value={progress.fraction * 100} aria-label="Progresso do plano" />
      </div>

      {active && !status.paused && status.current !== undefined && <DayCard view={view} dayIndex={status.current} />}

      <PlanCalendar view={view} />
    </div>
  )
}

function PlanActions({ view }: { view: EnrollmentView }) {
  const router = useRouter()
  const { enrollment, status } = view
  const [editing, setEditing] = useState(false)
  const [confirm, setConfirm] = useState<"restart" | "delete" | null>(null)
  const active = enrollment.status === "active"

  return (
    <div className="flex items-center gap-2">
      {active &&
        (status.paused ? (
          <Button variant="outline" onClick={() => resumeEnrollment(enrollment.id)}>
            <PlayIcon /> Retomar
          </Button>
        ) : (
          <Button variant="outline" onClick={() => pauseEnrollment(enrollment.id)}>
            <PauseIcon /> Pausar
          </Button>
        ))}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Mais ações">
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setEditing(true)}>
            <Settings2Icon /> Ajustar calendário
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setConfirm("restart")}>
            <RotateCcwIcon /> Recomeçar do zero
          </DropdownMenuItem>
          {enrollment.status === "abandoned" ? (
            <DropdownMenuItem onSelect={() => reactivateEnrollment(enrollment.id)}>
              <PlayIcon /> Voltar a ler
            </DropdownMenuItem>
          ) : (
            enrollment.status === "active" && (
              <DropdownMenuItem onSelect={() => abandonEnrollment(enrollment.id)}>
                <PauseIcon /> Interromper
              </DropdownMenuItem>
            )
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirm("delete")}>
            <Trash2Icon /> Remover
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <EditScheduleDialog view={view} open={editing} onOpenChange={setEditing} />

      <Dialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{confirm === "delete" ? "Remover o plano?" : "Recomeçar do zero?"}</DialogTitle>
            <DialogDescription>
              {confirm === "delete"
                ? "O plano e as marcações saem deste aparelho. O tempo de leitura registrado continua nas estatísticas."
                : "Todas as leituras são desmarcadas e o plano começa hoje. O tempo registrado continua nas estatísticas."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              onClick={async () => {
                if (confirm === "delete") {
                  await deleteEnrollment(enrollment.id)
                  toast.success("Plano removido.")
                  router.push("/meus-planos")
                } else {
                  await restartEnrollment(enrollment.id)
                  toast.success("Plano recomeçado.")
                }
                setConfirm(null)
              }}
            >
              {confirm === "delete" ? "Remover" : "Recomeçar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function EditScheduleDialog({ view, open, onOpenChange }: { view: EnrollmentView; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { enrollment } = view
  const [values, setValues] = useState<ScheduleValues>(() => fromEnrollment(view))
  const genreWeek = enrollment.order?.kind === "genre-week"
  // O gênero de cada dia depende da data de início: no "gênero do dia" ela não muda depois de começar
  const canChangeStart = !genreWeek && view.checks.length === 0

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setValues(fromEnrollment(view))
        onOpenChange(next)
      }}
    >
      <DialogContent className="max-h-[90svh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Ajustar calendário</DialogTitle>
          <DialogDescription>As leituras de cada dia não mudam; só as datas.</DialogDescription>
        </DialogHeader>
        <ScheduleFields value={values} onChange={setValues} lockWeekdays={genreWeek} showStartDate={canChangeStart} />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            onClick={async () => {
              await updateEnrollment(enrollment.id, {
                ...(canChangeStart ? { startDate: values.startDate } : {}),
                weekdays: values.weekdays,
                missedPolicy: values.missedPolicy,
                reminderTime: values.reminderTime || undefined,
              })
              toast.success("Calendário atualizado.")
              onOpenChange(false)
            }}
          >
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function fromEnrollment({ enrollment }: EnrollmentView): ScheduleValues {
  return {
    startDate: enrollment.startDate,
    weekdays: [...enrollment.weekdays],
    missedPolicy: enrollment.missedPolicy,
    reminderTime: enrollment.reminderTime ?? "",
  }
}

/** A data de cada dia: fixa (`keep`), a de conclusão ou a prevista (`shift`). */
function dayDates(view: EnrollmentView): (LocalDate | undefined)[] {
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

function PlanCalendar({ view }: { view: EnrollmentView }) {
  const { enrollment, checked, completed, status } = view
  const dates = useMemo(() => dayDates(view), [view])
  const [openDay, setOpenDay] = useState<number | null>(null)
  const [showAll, setShowAll] = useState(false)
  // Por padrão, a partir de alguns dias antes do dia atual
  const anchor = Math.max(0, (status.overdue[0] ?? status.current ?? enrollment.days.length) - 3)
  const first = showAll ? 0 : anchor
  const last = showAll ? enrollment.days.length : Math.min(enrollment.days.length, anchor + 30)

  return (
    <section className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-medium">Calendário</h3>
        <Button variant="ghost" size="sm" onClick={() => setShowAll((value) => !value)}>
          {showAll ? "Mostrar só os próximos" : `Mostrar os ${enrollment.days.length} dias`}
        </Button>
      </div>
      <ol className="divide-y rounded-xl border">
        {enrollment.days.slice(first, last).map((day, offset) => {
          const index = first + offset
          const done = completed.has(index)
          const partial = !done && day.readings.some((_, reading) => isReadingChecked(checked, index, reading))
          const overdue = status.overdue.includes(index)
          const isCurrent = status.current === index
          const date = dates[index]
          const open = openDay === index
          return (
            <li key={index} className={cn(isCurrent && "bg-primary/5")}>
              <button
                type="button"
                onClick={() => setOpenDay(open ? null : index)}
                aria-expanded={open}
                className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-muted/40"
              >
                <span
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-full border text-xs tabular-nums",
                    done && "border-emerald-500/40 bg-emerald-500/15 text-emerald-500",
                    overdue && "border-destructive/40 text-destructive",
                    isCurrent && !done && "border-primary text-primary",
                  )}
                >
                  {done ? <CheckIcon className="size-3.5" /> : index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate", done && "text-muted-foreground")}>
                    {day.readings.map((reading) => formatReading(reading, undefined, { abbreviated: true })).join(" · ")}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {date ? formatDate(date, status.today) : "—"}
                    {overdue && " · atrasado"}
                    {partial && " · em parte"}
                  </span>
                </span>
              </button>
              {open && (
                <div className="px-4 pb-4">
                  <ReadingList enrollmentId={enrollment.id} dayIndex={index} day={day} checked={checked} />
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
