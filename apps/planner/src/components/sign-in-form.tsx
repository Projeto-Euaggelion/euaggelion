"use client"

import { useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { MailCheckIcon, MailIcon } from "lucide-react"

import { Alert, AlertDescription } from "@euaggelion/ui/components/alert"
import { Button } from "@euaggelion/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@euaggelion/ui/components/card"
import { Input } from "@euaggelion/ui/components/input"
import { Label } from "@euaggelion/ui/components/label"

import { useAccount } from "@/components/account-provider"
import { BASE_PATH } from "@/lib/links"

/** Entrar ou criar conta com o link mágico (só e-mail). A conta serve para sincronizar os aparelhos. */
export function SignInForm() {
  const params = useSearchParams()
  const { account } = useAccount()
  const [email, setEmail] = useState("")
  const [state, setState] = useState<{ kind: "idle" | "sending" | "sent" | "error"; message?: string }>({ kind: "idle" })

  if (account) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Você já entrou</CardTitle>
          <CardDescription>
            Conectado como {account.email}. Seus planos sincronizam entre os aparelhos em que você entrar.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild>
            <Link href="/">Ir para Hoje</Link>
          </Button>
        </CardContent>
      </Card>
    )
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setState({ kind: "sending" })
    try {
      const response = await fetch(`${BASE_PATH}/api/auth/link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, next: params.get("next") ?? "/" }),
      })
      if (response.ok) setState({ kind: "sent" })
      else setState({ kind: "error", message: ((await response.json().catch(() => ({}))) as { error?: string }).error })
    } catch {
      setState({ kind: "error", message: "Sem conexão. Tente de novo quando estiver online." })
    }
  }

  if (state.kind === "sent") {
    return (
      <Card>
        <CardHeader>
          <MailCheckIcon className="size-6 text-primary" />
          <CardTitle>Confira seu e-mail</CardTitle>
          <CardDescription>
            Enviamos um link de acesso para <span className="text-foreground">{email}</span>. Abra o link{" "}
            <strong>neste mesmo navegador</strong> para entrar.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" onClick={() => setState({ kind: "idle" })}>
            Usar outro e-mail
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Entrar ou criar conta</CardTitle>
        <CardDescription>
          A conta é opcional: serve para levar seus planos e o progresso para outros aparelhos. Sem senha, enviamos um link para o
          seu e-mail.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-4">
          {params.get("erro") === "link" && (
            <Alert variant="destructive">
              <AlertDescription>O link expirou ou já foi usado. Peça um novo.</AlertDescription>
            </Alert>
          )}
          <div className="grid gap-2">
            <Label htmlFor="email">E-mail</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="voce@exemplo.com"
            />
          </div>
          {state.kind === "error" && (
            <p className="text-sm text-destructive">{state.message ?? "Não foi possível enviar o link."}</p>
          )}
          <Button type="submit" disabled={state.kind === "sending"}>
            <MailIcon /> {state.kind === "sending" ? "Enviando…" : "Enviar link de acesso"}
          </Button>
          <p className="text-xs text-muted-foreground">
            Os planos que já estão neste aparelho entram na sua conta. A mesma conta vale para as outras ferramentas públicas do
            Euaggelion.
          </p>
        </form>
      </CardContent>
    </Card>
  )
}
