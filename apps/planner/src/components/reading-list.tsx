"use client"

import { ExternalLinkIcon } from "lucide-react"

import { ptBooks } from "@euaggelion/bible"
import { Checkbox } from "@euaggelion/ui/components/checkbox"
import { formatReading, readingLinks, type LocalDate, type PlanDay } from "@euaggelion/reading"

import { isReadingChecked } from "@/lib/derived"
import { usePreferences } from "@/lib/hooks"
import { setReadingsChecked } from "@/lib/store"

/**
 * As passagens de um dia: cada uma com a caixa de "lida" e os links para o texto (um por capítulo,
 * no leitor da Bíblia do Euaggelion).
 */
export function ReadingList({
  enrollmentId,
  dayIndex,
  day,
  checked,
  disabled,
}: {
  enrollmentId: string
  dayIndex: number
  day: PlanDay
  checked: ReadonlyMap<string, LocalDate>
  disabled?: boolean
}) {
  const { linkVersion } = usePreferences()
  return (
    <ul className="grid gap-2">
      {day.readings.map((reading, readingIndex) => {
        const done = isReadingChecked(checked, dayIndex, readingIndex)
        const links = readingLinks(reading, linkVersion)
        const id = `r-${enrollmentId}-${dayIndex}-${readingIndex}`
        return (
          <li key={reading} className="flex items-start gap-3 rounded-lg border bg-background/40 p-3">
            <Checkbox
              id={id}
              checked={done}
              disabled={disabled}
              className="mt-0.5"
              onCheckedChange={(value) => setReadingsChecked(enrollmentId, dayIndex, [readingIndex], value === true)}
              aria-label={`Marcar ${formatReading(reading)} como lida`}
            />
            <div className="min-w-0 flex-1">
              <label htmlFor={id} className={done ? "font-medium text-muted-foreground line-through" : "font-medium"}>
                {formatReading(reading)}
              </label>
              {links.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {links.map((link) => (
                    <a
                      key={link.url}
                      href={link.url}
                      target="_blank"
                      rel="noopener"
                      className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-primary/15 hover:text-primary"
                    >
                      {links.length === 1 ? "Abrir texto" : `${ptBooks[link.book].abbreviation ?? link.book} ${link.chapter}`}
                      <ExternalLinkIcon className="size-3" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
