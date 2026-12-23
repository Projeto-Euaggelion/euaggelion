import { z } from "zod"

import { readingRange, type LocalDate, type PlanDay, type PlanOrder, type Weekday } from "@euaggelion/reading"

import type { Enrollment } from "./db"

/*
 * "Leia comigo": o plano inteiro (dias e calendário) vai comprimido no fragmento da URL
 * (`/planos/compartilhado#…`). O fragmento não chega ao servidor: não há conta, banco nem
 * rastreio; quem abre vê a prévia e começa o próprio plano, no mesmo calendário ou hoje.
 */

export const PLAN_LINK_PATH = "/planos/compartilhado"
const VERSION = 1
const MAX_DAYS = 3650
const MAX_LINK_BYTES = 200_000

export interface SharedPlan {
  kind: Enrollment["planKind"]
  planId?: string
  title: string
  durationLabel?: string
  order?: PlanOrder
  days: PlanDay[]
  startDate: LocalDate
  weekdays: Weekday[]
}

const sharedSchema = z.object({
  v: z.literal(VERSION),
  k: z.enum(["catalog", "custom"]),
  p: z.string().max(80).optional(),
  t: z.string().trim().min(1).max(120),
  l: z.string().max(40).optional(),
  o: z.unknown().optional(),
  d: z
    .array(
      z
        .array(
          z
            .string()
            .max(40)
            .refine((reading) => readingRange(reading) !== undefined),
        )
        .min(1)
        .max(40),
    )
    .min(1)
    .max(MAX_DAYS),
  s: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  w: z.array(z.number().int().min(0).max(6)).min(1).max(7),
})

function toBase64Url(bytes: Uint8Array) {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function fromBase64Url(text: string) {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"))
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const output = new Blob([bytes as BlobPart]).stream().pipeThrough(stream)
  return new Uint8Array(await new Response(output).arrayBuffer())
}

export async function encodeSharedPlan(plan: SharedPlan): Promise<string> {
  const payload = {
    v: VERSION,
    k: plan.kind,
    // Plano personalizado: o id é deste aparelho, não vai no link
    p: plan.kind === "catalog" ? plan.planId : undefined,
    t: plan.title,
    l: plan.durationLabel,
    o: plan.order,
    d: plan.days.map((day) => [...day.readings]),
    s: plan.startDate,
    w: plan.weekdays,
  }
  const json = new TextEncoder().encode(JSON.stringify(payload))
  return toBase64Url(await pipe(json, new CompressionStream("deflate-raw")))
}

export async function decodeSharedPlan(fragment: string): Promise<SharedPlan | null> {
  try {
    const text = fragment.replace(/^#/, "")
    if (!text || text.length > MAX_LINK_BYTES) return null
    const json = await pipe(fromBase64Url(text), new DecompressionStream("deflate-raw"))
    if (json.length > MAX_LINK_BYTES * 4) return null
    const parsed = sharedSchema.safeParse(JSON.parse(new TextDecoder().decode(json)))
    if (!parsed.success) return null
    const data = parsed.data
    return {
      kind: data.k,
      planId: data.p,
      title: data.t,
      durationLabel: data.l,
      order: data.o as PlanOrder | undefined,
      days: data.d.map((readings) => ({ readings })),
      startDate: data.s,
      weekdays: [...new Set(data.w)].sort() as Weekday[],
    }
  } catch {
    return null
  }
}

export function sharedPlanFrom(enrollment: Enrollment): SharedPlan {
  return {
    kind: enrollment.planKind,
    planId: enrollment.planId,
    title: enrollment.title,
    durationLabel: enrollment.durationLabel,
    order: enrollment.order,
    days: enrollment.days,
    startDate: enrollment.startDate,
    weekdays: enrollment.weekdays,
  }
}
