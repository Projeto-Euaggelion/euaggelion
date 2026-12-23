"use client"

import { useMemo } from "react"
import { AwardIcon, LockIcon, Share2Icon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@euaggelion/ui/components/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@euaggelion/ui/components/card"
import { Progress } from "@euaggelion/ui/components/progress"
import { Skeleton } from "@euaggelion/ui/components/skeleton"
import { cn } from "@euaggelion/ui/lib/utils"

import { computeBadges, type Badge } from "@/lib/badges"
import { useChecks, useEnrollments, useReflections, useSessions, useToday } from "@/lib/hooks"
import { publicAppUrl, shareCard } from "@/lib/share"

const numberFormat = new Intl.NumberFormat("pt-BR")

async function shareBadge(badge: Badge) {
  const outcome = await shareCard(
    {
      kicker: "Selo conquistado · Leitura Bíblica",
      title: badge.title,
      body: badge.description,
      footer: publicAppUrl("/")
        .replace(/^https?:\/\//, "")
        .replace(/\/$/, ""),
    },
    `Conquistei o selo "${badge.title}" na Leitura Bíblica do Euaggelion. ${publicAppUrl("/planos")}`,
    `selo-${badge.id}.png`,
  )
  if (outcome === "downloaded") toast.success("Imagem baixada e texto copiado.")
}

/** Selos: só os dias pontuados (lidos no dia e comentados) contam. */
export function BadgesCard() {
  const today = useToday()
  const enrollments = useEnrollments()
  const checks = useChecks()
  const reflections = useReflections()
  const sessions = useSessions()
  const result = useMemo(
    () =>
      enrollments && checks && reflections && sessions
        ? computeBadges(enrollments, checks, reflections, sessions, today)
        : undefined,
    [enrollments, checks, reflections, sessions, today],
  )
  if (!result) return <Skeleton className="h-48" />
  const earned = result.badges.filter((badge) => badge.earned).length

  return (
    <Card>
      <CardHeader>
        <CardDescription>Dias lidos no próprio dia e comentados</CardDescription>
        <CardTitle>Selos</CardTitle>
        <CardAction className="text-right text-sm text-muted-foreground">
          <div>
            <span className="font-semibold text-foreground tabular-nums">{earned}</span> de {result.badges.length}
          </div>
          <div>
            {numberFormat.format(result.scored.dates.length)}{" "}
            {result.scored.dates.length === 1 ? "dia pontuado" : "dias pontuados"}
          </div>
        </CardAction>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {result.badges.map((badge) => (
            <li
              key={badge.id}
              className={cn("grid gap-2 rounded-lg border p-3", badge.earned ? "border-primary/40 bg-primary/5" : "opacity-80")}
            >
              <div className="flex items-start gap-3">
                <span
                  className={cn(
                    "grid size-9 shrink-0 place-items-center rounded-full",
                    badge.earned ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                  )}
                >
                  {badge.earned ? <AwardIcon className="size-5" /> : <LockIcon className="size-4" />}
                </span>
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <span className="text-sm font-medium">{badge.title}</span>
                  <span className="text-xs text-muted-foreground">{badge.description}</span>
                </div>
                {badge.earned && (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-8"
                    aria-label={`Compartilhar ${badge.title}`}
                    onClick={() => void shareBadge(badge)}
                  >
                    <Share2Icon />
                  </Button>
                )}
              </div>
              {!badge.earned && (
                <div className="grid gap-1">
                  <Progress value={(badge.current / badge.target) * 100} aria-label={badge.title} />
                  <span className="text-right text-xs text-muted-foreground tabular-nums">
                    {numberFormat.format(badge.current)} / {numberFormat.format(badge.target)}
                  </span>
                </div>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
