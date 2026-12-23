/*
 * Compartilhamento (fase 4): imagem gerada no aparelho + texto, pelo compartilhamento nativo
 * (Web Share). Sem ele (desktop), baixa a imagem e copia o texto. Nada passa pelo servidor.
 */

export interface ShareCardContent {
  /** Linha pequena acima do título (ex.: "Reflexão · 12 de março"). */
  kicker: string
  title: string
  body?: string
  /** Rodapé (ex.: o endereço do app). */
  footer: string
}

export type ShareOutcome = "shared" | "downloaded" | "copied" | "cancelled"

const WIDTH = 1080
const HEIGHT = 1350
const PADDING = 96
const BRAND = "#d12026"
const FONT = 'Inter, "Segoe UI", system-ui, -apple-system, sans-serif'

function wrap(context: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = []
  for (const paragraph of text.split(/\n+/)) {
    let line = ""
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word
      if (context.measureText(next).width > width && line) {
        lines.push(line)
        line = word
      } else {
        line = next
      }
    }
    if (line) lines.push(line)
  }
  return lines
}

/** Desenha o cartão (1080×1350, o formato de retrato das redes) e devolve o PNG. */
export async function renderShareCard(content: ShareCardContent): Promise<Blob> {
  const canvas = document.createElement("canvas")
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const context = canvas.getContext("2d")!
  context.fillStyle = "#0b0b0c"
  context.fillRect(0, 0, WIDTH, HEIGHT)
  context.fillStyle = BRAND
  context.fillRect(0, 0, WIDTH, 16)

  const textWidth = WIDTH - PADDING * 2
  let y = PADDING + 40
  context.fillStyle = "#a1a1aa"
  context.font = `500 34px ${FONT}`
  context.fillText(content.kicker, PADDING, y)

  y += 90
  context.fillStyle = "#fafafa"
  context.font = `700 64px ${FONT}`
  for (const line of wrap(context, content.title, textWidth).slice(0, 3)) {
    context.fillText(line, PADDING, y)
    y += 78
  }

  if (content.body) {
    y += 40
    context.fillStyle = BRAND
    context.fillRect(PADDING, y - 34, 72, 6)
    context.font = `400 42px ${FONT}`
    context.fillStyle = "#e4e4e7"
    const maxLines = Math.floor((HEIGHT - PADDING - 120 - y) / 58)
    let lines = wrap(context, content.body, textWidth)
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines)
      lines[maxLines - 1] = `${lines[maxLines - 1]!.replace(/\s+\S*$/, "")}…`
    }
    for (const line of lines) {
      context.fillText(line, PADDING, y + 20)
      y += 58
    }
  }

  context.fillStyle = "#71717a"
  context.font = `500 32px ${FONT}`
  context.fillText(content.footer, PADDING, HEIGHT - PADDING)
  context.fillStyle = BRAND
  context.font = `700 32px ${FONT}`
  const brand = "Euaggelion"
  context.fillText(brand, WIDTH - PADDING - context.measureText(brand).width, HEIGHT - PADDING)

  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("canvas"))), "image/png"),
  )
}

function isAbort(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError"
}

/** Compartilha a imagem e o texto (ou baixa a imagem e copia o texto). */
export async function shareCard(content: ShareCardContent, text: string, filename: string): Promise<ShareOutcome> {
  const blob = await renderShareCard(content)
  const file = new File([blob], filename, { type: "image/png" })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text })
      return "shared"
    } catch (error) {
      if (isAbort(error)) return "cancelled"
    }
  }
  const url = URL.createObjectURL(blob)
  const link = Object.assign(document.createElement("a"), { href: url, download: filename })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  await navigator.clipboard?.writeText(text).catch(() => {})
  return "downloaded"
}

/** Compartilha um link (ou copia). */
export async function shareLink(url: string, title: string, text: string): Promise<ShareOutcome> {
  if (navigator.share) {
    try {
      await navigator.share({ url, title, text })
      return "shared"
    } catch (error) {
      if (isAbort(error)) return "cancelled"
    }
  }
  await navigator.clipboard.writeText(`${text} ${url}`)
  return "copied"
}

/** Endereço público do app (para o rodapé e os links). */
export function publicAppUrl(path = "/"): string {
  const base = process.env.NEXT_PUBLIC_BASE_PATH ?? ""
  return `${window.location.origin}${base}${path}`
}
