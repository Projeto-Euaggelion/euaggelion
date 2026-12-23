"use client"

import Link from "next/link"
import { ChevronRightIcon, LibraryBigIcon } from "lucide-react"

import { Badge } from "@euaggelion/ui/components/badge"
import { Button } from "@euaggelion/ui/components/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@euaggelion/ui/components/empty"
import { Progress } from "@euaggelion/ui/components/progress"
import { Skeleton } from "@euaggelion/ui/components/skeleton"

import { formatDate, percent } from "@/lib/format"
import { usePlanViews, type EnrollmentView } from "@/lib/use-plans"

const GROUPS = [
  { status: "active", title: "Em andamento" },
  { status: "completed", title: "Concluídos" },
  { status: "abandoned", title: "Interrompidos" },
] as const

export function MyPlansView() {
  const { views, today } = usePlanViews()
  if (!views) return <Skeleton className="h-40" />
  if (views.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyTitle>Nenhum plano ainda</EmptyTitle>
          <EmptyDescription>Os planos que você começar aparecem aqui, com o calendário e o progresso.</EmptyDescription>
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
    <div className="grid gap-8">
      {GROUPS.map((group) => {
        const items = views.filter((view) => view.enrollment.status === group.status)
        if (items.length === 0) return null
        return (
          <section key={group.status} className="grid gap-3">
            <h2 className="text-sm font-medium text-muted-foreground">{group.title}</h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              {items.map((view) => (
                <li key={view.enrollment.id}>
                  <PlanItem view={view} today={today} />
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

function PlanItem({ view, today }: { view: EnrollmentView; today: string }) {
  const { enrollment, status, progress } = view
  return (
    <Link href={`/plano?id=${enrollment.id}`} className="group grid gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-primary/40">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{enrollment.title}</div>
          <div className="text-xs text-muted-foreground">
            {[enrollment.durationLabel, `${status.completedCount} de ${enrollment.days.length} dias`].filter(Boolean).join(" · ")}
          </div>
        </div>
        {status.paused && <Badge variant="secondary">Pausado</Badge>}
        {status.overdue.length > 0 && enrollment.status === "active" && <Badge variant="destructive">{status.overdue.length} atrasados</Badge>}
        <ChevronRightIcon className="size-4 text-muted-foreground" />
      </div>
      <Progress value={progress.fraction * 100} aria-label="Progresso" />
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{percent(progress.fraction)}</span>
        {enrollment.status === "active" && status.projectedEnd && <span>Termina em {formatDate(status.projectedEnd, today)}</span>}
        {enrollment.completedAt && <span>Concluído em {formatDate(enrollment.completedAt.slice(0, 10), today)}</span>}
      </div>
    </Link>
  )
}
