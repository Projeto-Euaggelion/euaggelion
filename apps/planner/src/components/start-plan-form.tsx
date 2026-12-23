"use client"

import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { InfoIcon, PlayIcon } from "lucide-react"
import { toast } from "sonner"

import { GENRES, type GenreId } from "@euaggelion/bible"
import { Alert, AlertDescription } from "@euaggelion/ui/components/alert"
import { Button } from "@euaggelion/ui/components/button"
import { Checkbox } from "@euaggelion/ui/components/checkbox"
import { Input } from "@euaggelion/ui/components/input"
import { Label } from "@euaggelion/ui/components/label"
import { NativeSelect, NativeSelectOption } from "@euaggelion/ui/components/native-select"
import {
  ALL_WEEKDAYS,
  DURATION_PRESETS,
  generatePlan,
  readingDaysInSpan,
  type DurationPresetId,
  type PlanOrder,
} from "@euaggelion/reading"

import { PlanSummary } from "@/components/plan-summary"
import { ScheduleFields, type ScheduleValues } from "@/components/schedule-fields"
import { GENRE_SUGGESTIONS, type CatalogPlan } from "@/lib/catalog"
import { localToday, requestPersistentStorage, startEnrollment } from "@/lib/store"

type DurationChoice = DurationPresetId | "custom"

/** Configura e começa um plano do catálogo (ordem × duração). */
export function StartPlanForm({ plan }: { plan: CatalogPlan }) {
  const router = useRouter()
  const [duration, setDuration] = useState<DurationChoice>(plan.defaultDuration)
  const [customDays, setCustomDays] = useState("60")
  const [genres, setGenres] = useState<GenreId[]>(["gospels"])
  const [schedule, setSchedule] = useState<ScheduleValues>(() => ({
    startDate: localToday(),
    weekdays: [...ALL_WEEKDAYS],
    missedPolicy: "keep",
    reminderTime: "",
  }))
  const [starting, setStarting] = useState(false)

  const order: PlanOrder = plan.order.kind === "genre-choice" ? { kind: "genres", genres } : plan.order
  const preset = DURATION_PRESETS.find((item) => item.id === duration)
  const span = preset ? preset.span : Number(customDays)

  const result = useMemo(() => {
    if (!Number.isInteger(span) || span < 1 || span > 3650) return { error: "Escolha entre 1 e 3.650 dias." }
    if (plan.order.kind === "genre-choice" && genres.length === 0) return { error: "Escolha pelo menos um gênero." }
    const days = readingDaysInSpan(schedule.startDate, span, schedule.weekdays)
    if (days < 1) return { error: "Nenhum dia de leitura nesse período." }
    try {
      return { days: generatePlan(order, { days, startDate: schedule.startDate }) }
    } catch (error) {
      return { error: error instanceof RangeError ? "Período curto demais para este plano." : "Não foi possível gerar o plano." }
    }
    // order muda junto com genres/plan
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [span, genres, schedule.startDate, schedule.weekdays, plan])

  async function start() {
    if (!result.days) return
    setStarting(true)
    try {
      await startEnrollment({
        planKind: "catalog",
        planId: plan.slug,
        title: plan.order.kind === "genre-choice" ? `${plan.title}: ${genreLabel(genres)}` : plan.title,
        durationLabel: preset?.name ?? `${span} dias`,
        order,
        days: result.days,
        startDate: schedule.startDate,
        weekdays: schedule.weekdays,
        missedPolicy: schedule.missedPolicy,
        reminderTime: schedule.reminderTime || undefined,
      })
      void requestPersistentStorage()
      toast.success("Plano começado. Boa leitura!")
      router.push("/")
    } catch {
      toast.error("Não foi possível salvar o plano neste aparelho.")
      setStarting(false)
    }
  }

  return (
    <div className="grid gap-6">
      {plan.order.kind === "genre-choice" && (
        <fieldset className="grid gap-3">
          <legend className="mb-1 text-sm font-medium">Gêneros</legend>
          <div className="flex flex-wrap gap-2">
            {GENRE_SUGGESTIONS.map((suggestion) => (
              <Button key={suggestion.name} type="button" size="sm" variant="secondary" onClick={() => setGenres([...suggestion.genres])}>
                {suggestion.name}
              </Button>
            ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {GENRES.map((genre) => {
              const id = `genre-${genre.id}`
              return (
                <div key={genre.id} className="flex items-center gap-2">
                  <Checkbox
                    id={id}
                    checked={genres.includes(genre.id)}
                    onCheckedChange={(value) =>
                      setGenres((current) =>
                        value === true ? GENRES.map((item) => item.id).filter((item) => item === genre.id || current.includes(item)) : current.filter((item) => item !== genre.id),
                      )
                    }
                  />
                  <Label htmlFor={id} className="font-normal">
                    {genre.name}
                  </Label>
                </div>
              )
            })}
          </div>
        </fieldset>
      )}

      <div className="grid gap-2">
        <Label htmlFor="duration">Duração</Label>
        <div className="flex flex-wrap items-center gap-2">
          <NativeSelect id="duration" value={duration} onChange={(event) => setDuration(event.target.value as DurationChoice)}>
            {DURATION_PRESETS.filter((item) => plan.durations.includes(item.id)).map((item) => (
              <NativeSelectOption key={item.id} value={item.id}>
                {item.name}
              </NativeSelectOption>
            ))}
            {plan.order.kind !== "genre-week" && <NativeSelectOption value="custom">Outro período…</NativeSelectOption>}
          </NativeSelect>
          {duration === "custom" && (
            <div className="flex items-center gap-2">
              <Input
                aria-label="Número de dias"
                inputMode="numeric"
                value={customDays}
                onChange={(event) => setCustomDays(event.target.value.replace(/\D/g, ""))}
                className="w-24"
              />
              <span className="text-sm text-muted-foreground">dias</span>
            </div>
          )}
        </div>
        <p className="text-xs text-muted-foreground">Dias de calendário, contando só os dias de leitura escolhidos abaixo.</p>
      </div>

      <ScheduleFields value={schedule} onChange={setSchedule} lockWeekdays={plan.requiresAllWeekdays} />

      {plan.notice && (
        <Alert>
          <InfoIcon />
          <AlertDescription>{plan.notice}</AlertDescription>
        </Alert>
      )}

      {result.error ? (
        <p className="text-sm text-destructive">{result.error}</p>
      ) : (
        <PlanSummary days={result.days!} settings={{ ...schedule, pauses: [] }} />
      )}

      <div>
        <Button size="lg" onClick={start} disabled={starting || !result.days}>
          <PlayIcon /> Começar o plano
        </Button>
      </div>
    </div>
  )
}

function genreLabel(genres: readonly GenreId[]): string {
  const suggestion = GENRE_SUGGESTIONS.find(
    (item) => item.genres.length === genres.length && item.genres.every((genre) => genres.includes(genre)),
  )
  if (suggestion) return suggestion.name
  return GENRES.filter((genre) => genres.includes(genre.id))
    .map((genre) => genre.name)
    .join(", ")
}
