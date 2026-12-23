"use client"

import { ALL_WEEKDAYS, type LocalDate, type MissedPolicy, type Weekday } from "@euaggelion/reading"
import { Input } from "@euaggelion/ui/components/input"
import { Label } from "@euaggelion/ui/components/label"
import { RadioGroup, RadioGroupItem } from "@euaggelion/ui/components/radio-group"
import { ToggleGroup, ToggleGroupItem } from "@euaggelion/ui/components/toggle-group"

import { WEEKDAY_LABELS } from "@/lib/format"

export interface ScheduleValues {
  startDate: LocalDate
  weekdays: Weekday[]
  missedPolicy: MissedPolicy
  reminderTime: string
}

/** Campos do calendário: início, dias da semana, o que fazer com dias perdidos e o horário do lembrete. */
export function ScheduleFields({
  value,
  onChange,
  lockWeekdays,
  showStartDate = true,
}: {
  value: ScheduleValues
  onChange: (value: ScheduleValues) => void
  /** O plano exige todos os dias (gênero do dia). */
  lockWeekdays?: boolean
  showStartDate?: boolean
}) {
  const set = <K extends keyof ScheduleValues>(key: K, item: ScheduleValues[K]) => onChange({ ...value, [key]: item })
  return (
    <div className="grid gap-5">
      {showStartDate && (
        <div className="grid gap-2">
          <Label htmlFor="start-date">Começar em</Label>
          <Input
            id="start-date"
            type="date"
            value={value.startDate}
            onChange={(event) => event.target.value && set("startDate", event.target.value)}
            className="max-w-48"
            required
          />
        </div>
      )}

      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Dias de leitura</legend>
        <ToggleGroup
          type="multiple"
          variant="outline"
          value={value.weekdays.map(String)}
          onValueChange={(items) => items.length && set("weekdays", items.map(Number).sort() as Weekday[])}
          disabled={lockWeekdays}
          className="flex-wrap"
        >
          {ALL_WEEKDAYS.map((weekday) => (
            <ToggleGroupItem key={weekday} value={String(weekday)} aria-label={WEEKDAY_LABELS[weekday]} className="min-w-11">
              {WEEKDAY_LABELS[weekday]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <p className="text-xs text-muted-foreground">
          {lockWeekdays ? "Este plano usa todos os dias: cada dia da semana tem um gênero." : "Nos outros dias não há leitura (e a sequência não quebra)."}
        </p>
      </fieldset>

      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Se eu perder um dia</legend>
        <RadioGroup value={value.missedPolicy} onValueChange={(item) => set("missedPolicy", item as MissedPolicy)} className="gap-3">
          <PolicyOption value="keep" title="Manter as datas" description="O dia perdido fica atrasado, para ler quando puder. O plano termina na data prevista." />
          <PolicyOption value="shift" title="Empurrar o calendário" description="Nada atrasa: a próxima leitura é sempre a de hoje, e o fim do plano anda." />
        </RadioGroup>
      </fieldset>

      <div className="grid gap-2">
        <Label htmlFor="reminder-time">Horário do lembrete (opcional)</Label>
        <Input
          id="reminder-time"
          type="time"
          value={value.reminderTime}
          onChange={(event) => set("reminderTime", event.target.value)}
          className="max-w-36"
        />
        <p className="text-xs text-muted-foreground">Os lembretes por notificação chegam em breve, para quem tiver conta.</p>
      </div>
    </div>
  )
}

function PolicyOption({ value, title, description }: { value: MissedPolicy; title: string; description: string }) {
  const id = `policy-${value}`
  return (
    <div className="flex items-start gap-3">
      <RadioGroupItem id={id} value={value} className="mt-0.5" />
      <Label htmlFor={id} className="grid gap-0.5 font-normal">
        <span className="font-medium">{title}</span>
        <span className="text-xs text-muted-foreground">{description}</span>
      </Label>
    </div>
  )
}
