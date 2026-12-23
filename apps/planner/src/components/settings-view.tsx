"use client"

import { useEffect, useRef, useState } from "react"
import { DownloadIcon, MoonIcon, SunIcon, Trash2Icon, UploadIcon } from "lucide-react"
import { useTheme } from "next-themes"
import { toast } from "sonner"

import { Button } from "@euaggelion/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@euaggelion/ui/components/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@euaggelion/ui/components/dialog"
import { Label } from "@euaggelion/ui/components/label"
import { NativeSelect, NativeSelectOption } from "@euaggelion/ui/components/native-select"
import { LINK_VERSIONS } from "@euaggelion/reading"

import { BackupError, deleteAllData, exportBackup, importBackup } from "@/lib/backup"
import { useIsClient, usePreferences } from "@/lib/hooks"
import { localToday, requestPersistentStorage, setPreference, type Preferences } from "@/lib/store"

export function SettingsView() {
  const preferences = usePreferences()
  const { resolvedTheme, setTheme } = useTheme()
  // O tema só é conhecido no navegador: no HTML do build o botão sai como no tema padrão (escuro)
  const dark = useIsClient() ? resolvedTheme === "dark" : true

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Leitura</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-5">
          <div className="grid gap-2">
            <Label htmlFor="link-version">Versão da Bíblia nos links</Label>
            <NativeSelect
              id="link-version"
              value={preferences.linkVersion}
              onChange={(event) => setPreference("linkVersion", event.target.value as Preferences["linkVersion"])}
            >
              {LINK_VERSIONS.map((version) => (
                <NativeSelectOption key={version.id} value={version.id}>
                  {version.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <p className="text-xs text-muted-foreground">As passagens abrem no leitor da Bíblia do Euaggelion.</p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="week-start">A semana começa no</Label>
            <NativeSelect
              id="week-start"
              value={String(preferences.weekStartsOn)}
              onChange={(event) => setPreference("weekStartsOn", Number(event.target.value) as Preferences["weekStartsOn"])}
            >
              <NativeSelectOption value="0">Domingo</NativeSelectOption>
              <NativeSelectOption value="1">Segunda-feira</NativeSelectOption>
            </NativeSelect>
          </div>
          <div>
            <Button variant="outline" onClick={() => setTheme(dark ? "light" : "dark")}>
              {dark ? <SunIcon /> : <MoonIcon />} {dark ? "Modo claro" : "Modo escuro"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Sincronizar entre aparelhos</CardTitle>
          <CardDescription>Em breve: entre com o seu e-mail para levar os planos para outros aparelhos e receber lembretes.</CardDescription>
        </CardHeader>
      </Card>

      <DataCard />
    </div>
  )
}

function DataCard() {
  const input = useRef<HTMLInputElement>(null)
  const [persisted, setPersisted] = useState<boolean | null>(null)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    navigator.storage?.persisted?.().then(setPersisted, () => setPersisted(null))
  }, [])

  async function download() {
    const backup = await exportBackup()
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `leitura-biblica-${localToday()}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  async function upload(file: File) {
    try {
      const summary = await importBackup(JSON.parse(await file.text()))
      toast.success(`Backup importado: ${summary.added} novos, ${summary.updated} atualizados.`)
    } catch (error) {
      toast.error(error instanceof BackupError ? error.message : "Não foi possível ler o arquivo.")
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Dados neste aparelho</CardTitle>
        <CardDescription>
          Sem conta, seus planos ficam só neste navegador. Faça backup de vez em quando: limpar os dados do navegador apaga tudo.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {persisted === false && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm">
            <span className="flex-1 text-muted-foreground">O navegador pode apagar os dados se o app ficar muito tempo sem uso.</span>
            <Button size="sm" variant="secondary" onClick={async () => setPersisted(await requestPersistentStorage())}>
              Pedir para guardar
            </Button>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={download}>
            <DownloadIcon /> Baixar backup
          </Button>
          <Button variant="outline" onClick={() => input.current?.click()}>
            <UploadIcon /> Importar backup
          </Button>
          <input
            ref={input}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) void upload(file)
              event.target.value = ""
            }}
          />
          <Button variant="destructive" onClick={() => setConfirming(true)}>
            <Trash2Icon /> Apagar tudo
          </Button>
        </div>
      </CardContent>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Apagar todos os dados?</DialogTitle>
            <DialogDescription>Planos, marcações e tempos de leitura saem deste aparelho. Não dá para desfazer sem um backup.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              onClick={async () => {
                await deleteAllData()
                setConfirming(false)
                toast.success("Dados apagados.")
              }}
            >
              Apagar tudo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
