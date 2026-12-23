"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { UsersIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@euaggelion/ui/components/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@euaggelion/ui/components/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@euaggelion/ui/components/empty"
import { Label } from "@euaggelion/ui/components/label"
import { RadioGroup, RadioGroupItem } from "@euaggelion/ui/components/radio-group"
import { Skeleton } from "@euaggelion/ui/components/skeleton"
import { formatReading } from "@euaggelion/reading"

import { PlanSummary } from "@/components/plan-summary"
import { formatDate } from "@/lib/format"
import { useToday } from "@/lib/hooks"
import { decodeSharedPlan, type SharedPlan } from "@/lib/plan-link"
import { createCustomPlan, requestPersistentStorage, startEnrollment } from "@/lib/store"

/** Prévia de um plano recebido por link e o botão para começar. */
export function SharedPlanView() {
  const router = useRouter()
  const today = useToday()
  const [plan, setPlan] = useState<SharedPlan | null | undefined>(undefined)
  const [when, setWhen] = useState<"same" | "today">("same")
  const [starting, setStarting] = useState(false)

  useEffect(() => {
    const read = () => void decodeSharedPlan(window.location.hash).then(setPlan)
    read()
    window.addEventListener("hashchange", read)
    return () => window.removeEventListener("hashchange", read)
  }, [])

  if (plan === undefined) return <Skeleton className="h-64" />
  if (plan === null)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>Link incompleto</EmptyTitle>
          <EmptyDescription>
            Este link não traz um plano que dê para ler. Peça para enviarem de novo ou escolha um plano no{" "}
            <Link href="/planos" className="underline">
              catálogo
            </Link>
            .
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )

  const startsInPast = plan.startDate < today
  const effectiveStart = when === "today" ? today : plan.startDate

  async function start() {
    if (!plan) return
    setStarting(true)
    const settings = { startDate: effectiveStart, weekdays: plan.weekdays, missedPolicy: "keep" as const }
    try {
      if (plan.kind === "catalog" && plan.planId) {
        await startEnrollment({
          ...settings,
          planKind: "catalog",
          planId: plan.planId,
          title: plan.title,
          durationLabel: plan.durationLabel,
          order: plan.order,
          days: plan.days,
        })
      } else {
        await createCustomPlan(
          {
            title: plan.title,
            days: plan.days,
            source: plan.order ? { kind: "generated", order: plan.order } : { kind: "manual" },
          },
          { ...settings, durationLabel: plan.durationLabel },
        )
      }
      void requestPersistentStorage()
      toast.success("Plano começado. Boa leitura!")
      router.push("/")
    } catch {
      toast.error("Não foi possível salvar o plano neste aparelho.")
      setStarting(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardDescription className="flex items-center gap-2">
          <UsersIcon className="size-4" /> Leia comigo
        </CardDescription>
        <CardTitle className="text-xl">{plan.title}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-5">
        <PlanSummary
          days={plan.days}
          settings={{ startDate: effectiveStart, weekdays: plan.weekdays, missedPolicy: "keep", pauses: [] }}
        />
        <div className="grid gap-1 text-sm">
          <span className="text-muted-foreground">Primeiros dias</span>
          <ol className="grid gap-0.5">
            {plan.days.slice(0, 3).map((day, index) => (
              <li key={index}>
                <span className="text-muted-foreground">Dia {index + 1}:</span>{" "}
                {day.readings.map((reading) => formatReading(reading)).join("; ")}
              </li>
            ))}
          </ol>
        </div>
        {plan.startDate !== today && (
          <RadioGroup value={when} onValueChange={(value) => setWhen(value as "same" | "today")} className="grid gap-3">
            <Label className="flex items-start gap-3 font-normal">
              <RadioGroupItem value="same" className="mt-0.5" />
              <span className="grid gap-0.5">
                <span className="font-medium">No mesmo calendário (começa em {formatDate(plan.startDate, today)})</span>
                <span className="text-xs text-muted-foreground">
                  {startsInPast
                    ? "Vocês leem a mesma passagem no mesmo dia; os dias que já passaram ficam como atrasados para pôr em dia."
                    : "Vocês leem a mesma passagem no mesmo dia."}
                </span>
              </span>
            </Label>
            <Label className="flex items-start gap-3 font-normal">
              <RadioGroupItem value="today" className="mt-0.5" />
              <span className="grid gap-0.5">
                <span className="font-medium">Começar hoje</span>
                <span className="text-xs text-muted-foreground">O mesmo plano, no seu ritmo.</span>
              </span>
            </Label>
          </RadioGroup>
        )}
      </CardContent>
      <CardFooter>
        <Button onClick={() => void start()} disabled={starting}>
          Começar este plano
        </Button>
      </CardFooter>
    </Card>
  )
}
