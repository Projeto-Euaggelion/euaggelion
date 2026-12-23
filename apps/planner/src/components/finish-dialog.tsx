"use client"

import { useState } from "react"
import { AlertTriangleIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@euaggelion/ui/components/button"
import { Checkbox } from "@euaggelion/ui/components/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@euaggelion/ui/components/dialog"
import { Input } from "@euaggelion/ui/components/input"
import { Label } from "@euaggelion/ui/components/label"
import { formatReading, type PlanDay } from "@euaggelion/reading"

import { finishReading, LONG_SESSION_SECONDS } from "@/lib/store"

/**
 * Conclusão de uma leitura: quais passagens foram lidas e quanto tempo levou. O tempo vem do
 * cronômetro (editável) ou é lançado à mão; em branco, só marca as passagens.
 */
export function FinishDialog({
  open,
  onOpenChange,
  enrollmentId,
  dayIndex,
  day,
  pending,
  elapsedSeconds,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  enrollmentId: string
  dayIndex: number
  day: PlanDay
  /** Leituras ainda não marcadas (vêm marcadas por padrão). */
  pending: readonly number[]
  /** Tempo do cronômetro; sem ele, lançamento manual. */
  elapsedSeconds?: number
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {/* O conteúdo monta a cada abertura: o formulário começa do cronômetro de agora */}
        <FinishForm
          onClose={() => onOpenChange(false)}
          enrollmentId={enrollmentId}
          dayIndex={dayIndex}
          day={day}
          pending={pending}
          elapsedSeconds={elapsedSeconds}
        />
      </DialogContent>
    </Dialog>
  )
}

function FinishForm({
  onClose,
  enrollmentId,
  dayIndex,
  day,
  pending,
  elapsedSeconds,
}: {
  onClose: () => void
  enrollmentId: string
  dayIndex: number
  day: PlanDay
  pending: readonly number[]
  elapsedSeconds?: number
}) {
  const fromTimer = elapsedSeconds !== undefined
  const [selected, setSelected] = useState<number[]>(() => [...pending])
  const [minutes, setMinutes] = useState(() => (fromTimer ? String(Math.max(1, Math.round(elapsedSeconds / 60))) : ""))
  const [saving, setSaving] = useState(false)

  const parsed = minutes.trim() === "" ? 0 : Number(minutes.replace(",", "."))
  const invalid = !Number.isFinite(parsed) || parsed < 0 || parsed > 24 * 60
  const seconds = invalid ? 0 : Math.round(parsed * 60)
  const long = seconds > LONG_SESSION_SECONDS

  async function save() {
    if (invalid) return
    setSaving(true)
    try {
      await finishReading({
        enrollmentId,
        dayIndex,
        readingIndexes: selected,
        durationSec: seconds,
        source: fromTimer ? "timer" : "manual",
      })
      toast.success(selected.length === pending.length ? "Leitura do dia concluída." : "Leitura registrada.")
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{fromTimer ? "Concluir leitura" : "Registrar leitura"}</DialogTitle>
        <DialogDescription>
          Marque o que você leu
          {fromTimer ? " e confira o tempo." : " e, se quiser, quanto tempo levou."}
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-4">
        {pending.length > 0 && (
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">Passagens</legend>
            {pending.map((readingIndex) => {
              const id = `finish-${readingIndex}`
              return (
                <div key={readingIndex} className="flex items-center gap-2">
                  <Checkbox
                    id={id}
                    checked={selected.includes(readingIndex)}
                    onCheckedChange={(value) =>
                      setSelected((current) =>
                        value === true ? [...current, readingIndex] : current.filter((item) => item !== readingIndex),
                      )
                    }
                  />
                  <Label htmlFor={id} className="font-normal">
                    {formatReading(day.readings[readingIndex]!)}
                  </Label>
                </div>
              )
            })}
          </fieldset>
        )}

        <div className="grid gap-2">
          <Label htmlFor="finish-minutes">Tempo de leitura (minutos)</Label>
          <Input
            id="finish-minutes"
            inputMode="decimal"
            value={minutes}
            placeholder={fromTimer ? undefined : "Opcional"}
            onChange={(event) => setMinutes(event.target.value)}
            aria-invalid={invalid || undefined}
            className="max-w-40"
          />
          {invalid && <p className="text-sm text-destructive">Informe um número de minutos entre 0 e 1440.</p>}
          {long && !invalid && (
            <p className="flex items-start gap-2 text-sm text-amber-500">
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
              Mais de 2 horas. O cronômetro pode ter ficado ligado: confira o tempo antes de salvar.
            </p>
          )}
        </div>
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancelar
        </Button>
        <Button onClick={save} disabled={saving || invalid || (selected.length === 0 && seconds === 0)}>
          Salvar
        </Button>
      </DialogFooter>
    </>
  )
}
