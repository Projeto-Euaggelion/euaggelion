"use client"

import { useMemo, useState } from "react"
import { useLiveQuery } from "dexie-react-hooks"
import { HeartHandshakeIcon, PencilIcon, Share2Icon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@euaggelion/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@euaggelion/ui/components/dialog"
import { Label } from "@euaggelion/ui/components/label"
import { Textarea } from "@euaggelion/ui/components/textarea"
import { formatReading } from "@euaggelion/reading"

import { useAccount } from "@/components/account-provider"
import { plannerDb, type Enrollment, type Reflection } from "@/lib/db"
import { formatDate } from "@/lib/format"
import { useReflections, useToday } from "@/lib/hooks"
import { evaluateDay, isValidReflection, MAX_REFLECTION_LENGTH, MIN_REFLECTION_LENGTH, readingDaysOn } from "@/lib/rewards"
import { publicAppUrl, shareCard } from "@/lib/share"
import { saveReflection } from "@/lib/store"
import type { EnrollmentView } from "@/lib/use-plans"

export const REFLECTION_QUESTION = "O que Deus falou ao seu coração?"

function passages(enrollment: Enrollment, dayIndex: number) {
  return (enrollment.days[dayIndex]?.readings ?? []).map((reading) => formatReading(reading)).join("; ")
}

/** Compartilha o comentário como imagem (só quando a pessoa escolhe). */
export async function shareReflection(enrollment: Enrollment, reflection: Reflection) {
  const outcome = await shareCard(
    {
      kicker: `${REFLECTION_QUESTION.replace("?", "")} · ${formatDate(reflection.localDate, reflection.localDate)}`,
      title: passages(enrollment, reflection.dayIndex),
      body: reflection.text,
      footer: publicAppUrl("/")
        .replace(/^https?:\/\//, "")
        .replace(/\/$/, ""),
    },
    `${passages(enrollment, reflection.dayIndex)}: ${reflection.text}`,
    `reflexao-${reflection.localDate}.png`,
  )
  if (outcome === "downloaded") toast.success("Imagem baixada e texto copiado.")
}

/** Diálogo para escrever (ou editar) o comentário da leitura de hoje. */
export function ReflectionDialog({
  open,
  onOpenChange,
  enrollment,
  dayIndex,
  initial,
  onSkip,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  enrollment: Enrollment
  dayIndex: number
  initial?: string
  onSkip?: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {open && (
          <ReflectionForm
            enrollment={enrollment}
            dayIndex={dayIndex}
            initial={initial}
            onDone={() => onOpenChange(false)}
            onSkip={() => {
              onSkip?.()
              onOpenChange(false)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function ReflectionForm({
  enrollment,
  dayIndex,
  initial,
  onDone,
  onSkip,
}: {
  enrollment: Enrollment
  dayIndex: number
  initial?: string
  onDone: () => void
  onSkip: () => void
}) {
  const { account } = useAccount()
  const [text, setText] = useState(initial ?? "")
  const [saving, setSaving] = useState(false)
  const valid = isValidReflection(text)

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!valid) return
    setSaving(true)
    try {
      await saveReflection(enrollment.id, dayIndex, text)
      toast.success(account ? "Comentário salvo. O lepto de hoje chega ao sincronizar." : "Comentário salvo.")
      onDone()
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="grid gap-4">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <HeartHandshakeIcon className="size-5 text-primary" /> {REFLECTION_QUESTION}
        </DialogTitle>
        <DialogDescription>
          {enrollment.title} · {passages(enrollment, dayIndex)}
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-2">
        <Label htmlFor="reflection" className="sr-only">
          {REFLECTION_QUESTION}
        </Label>
        <Textarea
          id="reflection"
          autoFocus
          rows={6}
          maxLength={MAX_REFLECTION_LENGTH}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Um versículo que marcou, algo que você aprendeu, uma oração…"
        />
        <p className="text-xs text-muted-foreground">
          {account
            ? "Com o comentário, a leitura de hoje rende 1 lepto e conta para os selos. Só você vê; compartilhar é escolha sua."
            : "Com o comentário, a leitura de hoje conta para os selos. Entre na conta para receber leptos."}
          {!valid && text.trim().length > 0 && ` Escreva ao menos ${MIN_REFLECTION_LENGTH} caracteres.`}
        </p>
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onSkip}>
          Agora não
        </Button>
        <Button type="submit" disabled={!valid || saving}>
          Salvar comentário
        </Button>
      </DialogFooter>
    </form>
  )
}

const SKIP_KEY = "reflection-skipped"

/**
 * Ao concluir a leitura de hoje (por qualquer caminho: cronômetro, "Já li" ou marcando as
 * passagens), abre o pedido de comentário. "Agora não" vale para aquele dia; dá para escrever
 * depois pelo cartão do dia, até a meia-noite.
 */
export function ReflectionPrompt() {
  const today = useToday()
  const pending = useLiveQuery(async () => {
    const db = plannerDb()
    const [enrollments, checks, reflections, skipped, timer] = await Promise.all([
      db.enrollments.toArray(),
      db.checks.toArray(),
      db.reflections.where("localDate").equals(today).toArray(),
      db.settings.get(SKIP_KEY),
      db.timer.get("current"),
    ])
    if (timer) return null
    const skip =
      (skipped?.value as { date: string; keys: string[] } | undefined)?.date === today
        ? (skipped!.value as { keys: string[] }).keys
        : []
    const live = enrollments.filter((enrollment) => !enrollment.deletedAt)
    const evaluation = evaluateDay(
      live,
      checks.filter((check) => !check.deletedAt),
      reflections,
      today,
    )
    const reading = evaluation.readings.find(
      (item) => item.read && !item.commented && !skip.includes(`${item.enrollmentId}:${item.dayIndex}`),
    )
    if (!reading) return null
    const enrollment = live.find((item) => item.id === reading.enrollmentId)!
    return { enrollment, dayIndex: reading.dayIndex, skip }
  }, [today])
  const [closed, setClosed] = useState<string | null>(null)

  if (!pending) return null
  const key = `${pending.enrollment.id}:${pending.dayIndex}`
  const skipThis = () => void plannerDb().settings.put({ key: SKIP_KEY, value: { date: today, keys: [...pending.skip, key] } })
  return (
    <ReflectionDialog
      open={closed !== key}
      onOpenChange={(open) => {
        if (!open) {
          setClosed(key)
          skipThis()
        }
      }}
      enrollment={pending.enrollment}
      dayIndex={pending.dayIndex}
      onSkip={skipThis}
    />
  )
}

/** No cartão do dia: o comentário (ou o convite para escrever, se é a leitura de hoje e já foi lida). */
export function ReflectionBlock({ view, dayIndex }: { view: EnrollmentView; dayIndex: number }) {
  const today = useToday()
  const reflections = useReflections(view.enrollment.id)
  const [editing, setEditing] = useState(false)
  const { enrollment, completed, checks } = view
  const reflection = useMemo(
    () =>
      reflections
        ?.filter((item) => item.dayIndex === dayIndex && isValidReflection(item.text))
        .sort((a, b) => b.localDate.localeCompare(a.localDate))[0],
    [reflections, dayIndex],
  )
  const readToday = completed.get(dayIndex) === today && readingDaysOn(enrollment, checks, today).includes(dayIndex)
  const editable = readToday && (!reflection || reflection.localDate === today)

  if (!reflection && !editable) return null
  return (
    <div className="grid gap-2 rounded-lg border bg-muted/30 p-3">
      <p className="text-xs font-medium text-muted-foreground">{REFLECTION_QUESTION}</p>
      {reflection ? (
        <p className="text-sm whitespace-pre-wrap">{reflection.text}</p>
      ) : (
        <p className="text-sm text-muted-foreground">Escreva até a meia-noite para a leitura de hoje pontuar.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {editable && (
          <Button size="sm" variant={reflection ? "ghost" : "default"} onClick={() => setEditing(true)}>
            <PencilIcon /> {reflection ? "Editar" : "Escrever comentário"}
          </Button>
        )}
        {reflection && (
          <Button size="sm" variant="ghost" onClick={() => void shareReflection(enrollment, reflection)}>
            <Share2Icon /> Compartilhar
          </Button>
        )}
      </div>
      <ReflectionDialog
        open={editing}
        onOpenChange={setEditing}
        enrollment={enrollment}
        dayIndex={dayIndex}
        initial={reflection?.localDate === today ? reflection.text : undefined}
      />
    </div>
  )
}
