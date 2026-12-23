"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { BellIcon, BellRingIcon, LogInIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@euaggelion/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@euaggelion/ui/components/card"
import { Input } from "@euaggelion/ui/components/input"
import { Label } from "@euaggelion/ui/components/label"
import { Switch } from "@euaggelion/ui/components/switch"

import { useAccount } from "@/components/account-provider"
import {
  DEFAULT_REMINDER_TIME,
  disableReminders,
  enableReminders,
  PushError,
  pushSupport,
  reminderStatus,
  sendTestReminder,
  updateReminderTime,
  type PushSupport,
  type ReminderState,
} from "@/lib/push"

const message = (error: unknown) => (error instanceof PushError ? error.message : "Algo deu errado. Tente de novo.")

const SUPPORT_TEXT: Record<Exclude<PushSupport, "ok">, string> = {
  "needs-install":
    "No iPhone e no iPad, os lembretes só funcionam com o app instalado: toque em Compartilhar → Adicionar à Tela de Início e abra por lá.",
  unsupported: "Este navegador não recebe notificações push.",
  denied: "As notificações estão bloqueadas para este site. Libere nas configurações do navegador e volte aqui.",
}

/** Lembrete diário deste aparelho (Configurações). Só com conta. */
export function RemindersCard() {
  const { account } = useAccount()
  const [support] = useState<PushSupport>(() => pushSupport())
  const [state, setState] = useState<ReminderState | null | undefined>(undefined)
  const [time, setTime] = useState(DEFAULT_REMINDER_TIME)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!account || support !== "ok") return
    let cancelled = false
    reminderStatus()
      .then((current) => {
        if (cancelled) return
        setState(current)
        if (current) setTime(current.remindAt)
      })
      .catch(() => !cancelled && setState(null))
    return () => {
      cancelled = true
    }
  }, [account, support])

  if (account === undefined) return null

  const header = (
    <CardHeader>
      <CardTitle>Lembretes</CardTitle>
      <CardDescription>
        Um aviso por dia, no horário escolhido, só quando houver leitura pendente. Pode chegar até 15 minutos depois do horário.
      </CardDescription>
    </CardHeader>
  )

  if (!account) {
    return (
      <Card>
        {header}
        <CardContent className="grid gap-3">
          <p className="text-sm text-muted-foreground">
            Os lembretes precisam de uma conta: é ela que diz ao servidor o que você já leu.
          </p>
          <div>
            <Button asChild variant="outline">
              <Link href="/entrar?next=/configuracoes">
                <LogInIcon /> Entrar para ativar
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  if (support !== "ok") {
    return (
      <Card>
        {header}
        <CardContent>
          <p className="text-sm text-muted-foreground">{SUPPORT_TEXT[support]}</p>
        </CardContent>
      </Card>
    )
  }

  async function run(action: () => Promise<void>) {
    setBusy(true)
    try {
      await action()
    } catch (error) {
      toast.error(message(error))
    } finally {
      setBusy(false)
    }
  }

  const toggle = (on: boolean) =>
    run(async () => {
      if (on) {
        const next = await enableReminders(time)
        setState(next)
        toast.success(`Lembrete diário às ${next.remindAt} neste aparelho.`)
      } else {
        await disableReminders()
        setState(null)
        toast.success("Lembretes desligados neste aparelho.")
      }
    })

  const saveTime = () =>
    run(async () => {
      if (!state || state.remindAt === time) return
      const next = await updateReminderTime(time)
      setState(next)
      toast.success(`Horário do lembrete: ${next.remindAt}.`)
    })

  const on = Boolean(state?.enabled)
  return (
    <Card>
      {header}
      <CardContent className="grid gap-4">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="reminders-on" className="flex items-center gap-2">
            {on ? <BellRingIcon className="size-4 text-primary" /> : <BellIcon className="size-4" />}
            Lembrete diário neste aparelho
          </Label>
          <Switch id="reminders-on" checked={on} disabled={busy || state === undefined} onCheckedChange={toggle} />
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="grid gap-2">
            <Label htmlFor="reminder-time">Horário</Label>
            <Input
              id="reminder-time"
              type="time"
              step={900}
              value={time}
              onChange={(event) => setTime(event.target.value || DEFAULT_REMINDER_TIME)}
              onBlur={saveTime}
              className="w-32"
            />
          </div>
          {on && state?.remindAt !== time && (
            <Button variant="outline" onClick={saveTime} disabled={busy}>
              Salvar horário
            </Button>
          )}
          {on && (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await sendTestReminder()
                  toast.success("Aviso de teste enviado.")
                })
              }
            >
              Enviar um teste
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Cada aparelho tem o seu lembrete. Leituras marcadas sem conexão só contam depois de sincronizar.
        </p>
      </CardContent>
    </Card>
  )
}
