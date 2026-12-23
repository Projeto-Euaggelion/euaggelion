"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowDownLeftIcon, ArrowUpRightIcon, CoinsIcon, LandmarkIcon } from "lucide-react"

import { Button } from "@euaggelion/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@euaggelion/ui/components/card"
import { Progress } from "@euaggelion/ui/components/progress"
import { Skeleton } from "@euaggelion/ui/components/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@euaggelion/ui/components/table"
import { DENOMINATIONS, formatAmount, MAX_SUPPLY } from "@euaggelion/tokens"

import { useAccount } from "@/components/account-provider"
import { formatDate } from "@/lib/format"
import { useToday } from "@/lib/hooks"
import { BASE_PATH } from "@/lib/links"

interface WalletTransaction {
  id: string
  kind: "mint" | "reward" | "charge" | "transfer"
  amount: number
  reason: string
  direction: "in" | "out"
  created_at: string
  tokens: number[]
  metadata: { date?: string } | null
}

interface WalletData {
  wallet: { balance: number; transactions: WalletTransaction[] }
  supply: { max_supply: number; minted: number; treasury: number; circulating: number; wallets: number }
}

const numberFormat = new Intl.NumberFormat("pt-BR")

const REASONS: Record<string, string> = {
  "planner.day_completed": "Leitura do dia com comentário",
  "planner.day_missed": "Dia de leitura sem leitura",
}

function localDateOf(timestamp: string) {
  return new Date(timestamp).toLocaleDateString("sv-SE")
}

async function fetchWallet(): Promise<WalletData | null> {
  const response = await fetch(`${BASE_PATH}/api/wallet`, { cache: "no-store" }).catch(() => null)
  return response?.ok ? ((await response.json()) as WalletData) : null
}

export function WalletView() {
  const { account } = useAccount()
  const today = useToday()
  const [data, setData] = useState<WalletData | null | undefined>(undefined)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!account) return
    let cancelled = false
    void fetchWallet().then((result) => {
      if (!cancelled) setData(result)
    })
    return () => {
      cancelled = true
    }
  }, [account, attempt])

  return (
    <div className="grid gap-6">
      {account === undefined ? (
        <Skeleton className="h-40" />
      ) : account === null ? (
        <Card>
          <CardHeader>
            <CardDescription>Leptos</CardDescription>
            <CardTitle>Entre para receber leptos</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm text-muted-foreground">
            <p>
              A carteira fica na conta do Euaggelion, não no aparelho. Sem conta você continua lendo, comentando e ganhando selos;
              com ela, cada leitura do dia comentada rende um lepto.
            </p>
            <div>
              <Button asChild>
                <Link href="/entrar">Entrar</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : data === undefined ? (
        <Skeleton className="h-40" />
      ) : data === null ? (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-6 text-sm text-muted-foreground">
            Não foi possível carregar a carteira agora.
            <Button variant="outline" size="sm" onClick={() => setAttempt((value) => value + 1)}>
              Tentar de novo
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardDescription>Saldo</CardDescription>
              <CardTitle className="flex items-baseline gap-2 text-3xl tabular-nums">
                <CoinsIcon className="size-6 self-center text-primary" />
                {numberFormat.format(data.wallet.balance)}
                <span className="text-base font-normal text-muted-foreground">
                  {data.wallet.balance === 1 ? "lepto" : "leptos"}
                </span>
              </CardTitle>
            </CardHeader>
            {data.wallet.balance >= 2 && (
              <CardContent className="text-sm text-muted-foreground">{formatAmount(data.wallet.balance)}</CardContent>
            )}
          </Card>

          <Card>
            <CardHeader>
              <CardDescription>Cada lepto tem número de série</CardDescription>
              <CardTitle>Extrato</CardTitle>
            </CardHeader>
            <CardContent>
              {data.wallet.transactions.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nada ainda. Leia a leitura de hoje e escreva o que Deus falou ao seu coração para receber o primeiro lepto.
                </p>
              ) : (
                <ul className="divide-y">
                  {data.wallet.transactions.map((transaction) => (
                    <li key={transaction.id} className="flex items-center gap-3 py-2.5">
                      {transaction.direction === "in" ? (
                        <ArrowDownLeftIcon className="size-4 shrink-0 text-emerald-500" />
                      ) : (
                        <ArrowUpRightIcon className="size-4 shrink-0 text-muted-foreground" />
                      )}
                      <div className="grid min-w-0 flex-1">
                        <span className="text-sm">{REASONS[transaction.reason] ?? transaction.reason}</span>
                        <span className="truncate text-xs text-muted-foreground">
                          {formatDate(transaction.metadata?.date ?? localDateOf(transaction.created_at), today)}
                          {transaction.tokens.length > 0 &&
                            ` · nº ${transaction.tokens.map((serial) => numberFormat.format(serial)).join(", ")}`}
                        </span>
                      </div>
                      <span
                        className={`text-sm font-medium tabular-nums ${transaction.direction === "in" ? "text-emerald-500" : ""}`}
                      >
                        {transaction.direction === "in" ? "+" : "−"}
                        {numberFormat.format(transaction.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardDescription>Transparência</CardDescription>
              <CardTitle className="flex items-center gap-2">
                <LandmarkIcon className="size-5" /> Tesouro do Euaggelion
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm">
              <Progress value={(data.supply.minted / data.supply.max_supply) * 100} aria-label="Leptos emitidos" />
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-muted-foreground">
                <dt>Emitidos</dt>
                <dd className="text-right text-foreground tabular-nums">{numberFormat.format(data.supply.minted)}</dd>
                <dt>No tesouro</dt>
                <dd className="text-right text-foreground tabular-nums">{numberFormat.format(data.supply.treasury)}</dd>
                <dt>Em circulação</dt>
                <dd className="text-right text-foreground tabular-nums">{numberFormat.format(data.supply.circulating)}</dd>
                <dt>Teto</dt>
                <dd className="text-right text-foreground tabular-nums">
                  {numberFormat.format(data.supply.max_supply)} ({formatAmount(data.supply.max_supply)})
                </dd>
              </dl>
            </CardContent>
          </Card>
        </>
      )}

      <Card>
        <CardHeader>
          <CardDescription>Como funciona</CardDescription>
          <CardTitle>Leptos</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm">
          <ul className="grid list-disc gap-1.5 pl-5 text-muted-foreground">
            <li>
              <strong className="text-foreground">+1 lepto</strong> por dia: a leitura de hoje, feita hoje, com o comentário sobre
              o que Deus falou ao seu coração. No máximo um por dia, qualquer que seja o número de planos.
            </li>
            <li>Ler sem comentar conclui o dia, mas não rende lepto nem conta para os selos.</li>
            <li>Leituras atrasadas não rendem lepto.</li>
            <li>
              <strong className="text-foreground">−1 lepto</strong> por dia de leitura sem leitura (folgas e pausas não contam). O
              saldo nunca fica negativo: o lepto volta para o tesouro.
            </li>
            <li>
              O tesouro emite no máximo {numberFormat.format(MAX_SUPPLY)} leptos (1.000 talentos). Cada lepto é único e cada
              movimento fica registrado.
            </li>
          </ul>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Moeda</TableHead>
                <TableHead>Equivale a</TableHead>
                <TableHead className="text-right">Leptos</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...DENOMINATIONS].reverse().map((denomination) => (
                <TableRow key={denomination.id}>
                  <TableCell className="font-medium">{denomination.singular}</TableCell>
                  <TableCell className="text-muted-foreground">{denomination.definition}</TableCell>
                  <TableCell className="text-right tabular-nums">{numberFormat.format(denomination.leptos)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
