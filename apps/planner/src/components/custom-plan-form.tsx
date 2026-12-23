"use client"

import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { PlayIcon } from "lucide-react"
import { toast } from "sonner"

import { BOOKS, ptBooks, type BookId } from "@euaggelion/bible"
import { Button } from "@euaggelion/ui/components/button"
import { Input } from "@euaggelion/ui/components/input"
import { Label } from "@euaggelion/ui/components/label"
import { NativeSelect, NativeSelectOption } from "@euaggelion/ui/components/native-select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@euaggelion/ui/components/tabs"
import { Textarea } from "@euaggelion/ui/components/textarea"
import { ALL_WEEKDAYS, generatePlan, parseManualDay, readingDaysInSpan, type PlanDay } from "@euaggelion/reading"

import { PlanSummary } from "@/components/plan-summary"
import { ScheduleFields, type ScheduleValues } from "@/components/schedule-fields"
import { describeReferenceError } from "@/lib/format"
import { createCustomPlan, localToday, requestPersistentStorage } from "@/lib/store"

const MANUAL_EXAMPLE = "Gn 1-3; Mt 1\nGn 4-7; Mt 2\nSl 23"

/** Plano personalizado: gerado (livros + prazo) ou manual (passagens digitadas por dia). */
export function CustomPlanForm() {
  const router = useRouter()
  const [mode, setMode] = useState<"generated" | "manual">("generated")
  const [title, setTitle] = useState("")
  const [from, setFrom] = useState<BookId>("Matt")
  const [to, setTo] = useState<BookId>("John")
  const [spanText, setSpanText] = useState("30")
  const [manualText, setManualText] = useState("")
  const [schedule, setSchedule] = useState<ScheduleValues>(() => ({
    startDate: localToday(),
    weekdays: [...ALL_WEEKDAYS],
    missedPolicy: "keep",
    reminderTime: "",
  }))
  const [saving, setSaving] = useState(false)

  const books = useMemo(() => {
    const start = BOOKS.findIndex((book) => book.id === from)
    const end = BOOKS.findIndex((book) => book.id === to)
    return BOOKS.slice(Math.min(start, end), Math.max(start, end) + 1).map((book) => book.id)
  }, [from, to])

  const generated = useMemo((): { days?: PlanDay[]; error?: string } => {
    const span = Number(spanText)
    if (!Number.isInteger(span) || span < 1 || span > 3650) return { error: "Escolha entre 1 e 3.650 dias." }
    const days = readingDaysInSpan(schedule.startDate, span, schedule.weekdays)
    if (days < 1) return { error: "Nenhum dia de leitura nesse período." }
    try {
      return { days: generatePlan({ kind: "books", books }, { days }) }
    } catch {
      return { error: "Há mais dias do que versículos nesses livros: escolha um período menor." }
    }
  }, [books, spanText, schedule.startDate, schedule.weekdays])

  const manual = useMemo(() => {
    const lines = manualText.split("\n").map((line) => line.trim()).filter(Boolean)
    const days: PlanDay[] = []
    const errors: string[] = []
    lines.forEach((line, index) => {
      const result = parseManualDay(line)
      if (result.ok) days.push({ readings: [...result.readings] })
      else for (const error of result.errors) errors.push(`Dia ${index + 1}, “${error.input}”: ${describeReferenceError(error.error)}`)
    })
    return { days, errors }
  }, [manualText])

  const days = mode === "generated" ? generated.days : manual.errors.length ? undefined : manual.days
  const defaultTitle =
    mode === "generated"
      ? books.length === 1
        ? ptBooks[books[0]!].name
        : `${ptBooks[books[0]!].name} a ${ptBooks[books.at(-1)!].name}`
      : "Meu plano"

  async function save() {
    if (!days?.length) return
    setSaving(true)
    try {
      await createCustomPlan(
        {
          title: title.trim() || defaultTitle,
          days,
          source: mode === "generated" ? { kind: "generated", order: { kind: "books", books } } : { kind: "manual" },
        },
        {
          durationLabel: `${days.length} ${days.length === 1 ? "dia" : "dias"}`,
          startDate: schedule.startDate,
          weekdays: schedule.weekdays,
          missedPolicy: schedule.missedPolicy,
          reminderTime: schedule.reminderTime || undefined,
        },
      )
      void requestPersistentStorage()
      toast.success("Plano criado. Boa leitura!")
      router.push("/")
    } catch {
      toast.error("Não foi possível salvar o plano neste aparelho.")
      setSaving(false)
    }
  }

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <Label htmlFor="title">Nome do plano</Label>
        <Input id="title" value={title} placeholder={defaultTitle} onChange={(event) => setTitle(event.target.value)} maxLength={80} />
      </div>

      <Tabs value={mode} onValueChange={(value) => setMode(value as typeof mode)}>
        <TabsList>
          <TabsTrigger value="generated">Gerar</TabsTrigger>
          <TabsTrigger value="manual">Digitar os dias</TabsTrigger>
        </TabsList>

        <TabsContent value="generated" className="mt-4 grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <BookSelect id="from" label="De" value={from} onChange={setFrom} />
            <BookSelect id="to" label="Até" value={to} onChange={setTo} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="span">Em quantos dias</Label>
            <div className="flex items-center gap-2">
              <Input id="span" inputMode="numeric" value={spanText} onChange={(event) => setSpanText(event.target.value.replace(/\D/g, ""))} className="w-24" />
              <span className="text-sm text-muted-foreground">dias de calendário</span>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="manual" className="mt-4 grid gap-2">
          <Label htmlFor="manual">Passagens, uma linha por dia</Label>
          <Textarea
            id="manual"
            value={manualText}
            onChange={(event) => setManualText(event.target.value)}
            placeholder={MANUAL_EXAMPLE}
            rows={8}
            className="font-mono text-sm"
          />
          <p className="text-xs text-muted-foreground">Separe as passagens de um mesmo dia com “;”. Ex.: “Jo 3”, “Sl 23-24”, “1Co 13:4-7”.</p>
          {manual.errors.length > 0 && (
            <ul className="grid gap-1 text-sm text-destructive">
              {manual.errors.slice(0, 8).map((error) => (
                <li key={error}>{error}</li>
              ))}
              {manual.errors.length > 8 && <li>… e mais {manual.errors.length - 8}.</li>}
            </ul>
          )}
        </TabsContent>
      </Tabs>

      <ScheduleFields value={schedule} onChange={setSchedule} />

      {mode === "generated" && generated.error && <p className="text-sm text-destructive">{generated.error}</p>}
      {days && days.length > 0 && <PlanSummary days={days} settings={{ ...schedule, pauses: [] }} />}

      <div>
        <Button size="lg" onClick={save} disabled={saving || !days?.length}>
          <PlayIcon /> Criar e começar
        </Button>
      </div>
    </div>
  )
}

function BookSelect({ id, label, value, onChange }: { id: string; label: string; value: BookId; onChange: (book: BookId) => void }) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect id={id} value={value} onChange={(event) => onChange(event.target.value as BookId)} className="w-full">
        {BOOKS.map((book) => (
          <NativeSelectOption key={book.id} value={book.id}>
            {ptBooks[book.id].name}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  )
}
