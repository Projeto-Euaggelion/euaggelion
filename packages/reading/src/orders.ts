import { enBooks, getGenreBooks, parseReference, referenceRange, type BookId, type GenreId } from "@euaggelion/bible"

import { CHRONOLOGICAL_ERAS } from "./chronological"
import { ALL_WEEKDAYS, type Weekday } from "./dates"
import { ALL_BOOKS, bookUnits, chapterUnits, type ReadingUnit } from "./units"

/*
 * Ordens de leitura: como a Bíblia (ou parte dela) é percorrida. Uma ordem vira uma ou mais trilhas
 * (sequências de unidades); o gerador distribui cada trilha pelos dias do plano.
 */

export type MixedPreset = "ot-nt" | "ot-nt-wisdom" | "four-tracks"

export type PlanOrder =
  /** Capa a capa: Gênesis → Apocalipse. */
  | { readonly kind: "canonical" }
  /** Sequência cronológica do Euaggelion (`CHRONOLOGICAL_ERAS`). */
  | { readonly kind: "chronological" }
  /** Várias trilhas lidas em paralelo a cada dia. */
  | { readonly kind: "mixed"; readonly preset: MixedPreset }
  /** Só os livros de um ou mais gêneros, em ordem canônica. */
  | { readonly kind: "genres"; readonly genres: readonly GenreId[] }
  /** Cada dia da semana, um gênero; a Bíblia inteira no período. */
  | { readonly kind: "genre-week" }
  /** Livros escolhidos, na ordem dada (plano personalizado "gerado"). */
  | { readonly kind: "books"; readonly books: readonly BookId[] }

export interface Track {
  readonly id: string
  readonly name: string
  readonly units: readonly ReadingUnit[]
}

function genreBooks(genres: readonly GenreId[]): BookId[] {
  const wanted = new Set(genres.flatMap((genre) => getGenreBooks(genre)))
  return ALL_BOOKS.filter((book) => wanted.has(book))
}

const OT_BOOKS = genreBooks(["law", "history", "poetry", "major-prophets", "minor-prophets"])
const NT_BOOKS = genreBooks(["gospels", "acts", "pauline-epistles", "general-epistles", "revelation"])

function track(id: string, name: string, books: readonly BookId[]): Track {
  return { id, name, units: bookUnits(books) }
}

let chronologicalUnits: ReadingUnit[] | undefined

/** A sequência cronológica em unidades: cada trecho, quebrado nos limites de capítulo. */
export function chronologicalTrack(): Track {
  chronologicalUnits ??= CHRONOLOGICAL_ERAS.flatMap((era) =>
    era.passages.flatMap((passage) => {
      const parsed = parseReference(passage.ref, enBooks)
      if (!parsed.ok) throw new Error(`Referência inválida na sequência cronológica: ${passage.ref}`)
      return chapterUnits(referenceRange(parsed.reference))
    }),
  )
  return { id: "chronological", name: "Ordem cronológica", units: chronologicalUnits }
}

/** A era da sequência cronológica em que um versículo está (para mostrar "você está em…"). */
export function chronologicalEraAt(verse: number): string | undefined {
  for (const era of CHRONOLOGICAL_ERAS) {
    for (const passage of era.passages) {
      const parsed = parseReference(passage.ref, enBooks)
      if (!parsed.ok) continue
      const range = referenceRange(parsed.reference)
      if (verse >= range.start && verse <= range.end) return era.id
    }
  }
  return undefined
}

export const MIXED_PRESETS: Record<MixedPreset, { readonly name: string; readonly description: string }> = {
  "ot-nt": { name: "Antigo e Novo Testamento", description: "Um trecho do AT e um do NT por dia." },
  "ot-nt-wisdom": {
    name: "AT, NT, Salmos e Provérbios",
    description: "Um trecho do AT, um do NT e um de Salmos ou Provérbios por dia.",
  },
  "four-tracks": {
    name: "Quatro trilhas",
    description: "Lei e Históricos, Poéticos, Profetas e Novo Testamento, um trecho de cada por dia.",
  },
}

function mixedTracks(preset: MixedPreset): Track[] {
  switch (preset) {
    case "ot-nt":
      return [track("ot", "Antigo Testamento", OT_BOOKS), track("nt", "Novo Testamento", NT_BOOKS)]
    case "ot-nt-wisdom":
      return [
        track("ot", "Antigo Testamento", OT_BOOKS.filter((book) => book !== "Ps" && book !== "Prov")),
        track("nt", "Novo Testamento", NT_BOOKS),
        track("wisdom", "Salmos e Provérbios", ["Ps", "Prov"]),
      ]
    case "four-tracks":
      return [
        track("law-history", "Lei e Históricos", genreBooks(["law", "history"])),
        track("poetry", "Poéticos e sapienciais", genreBooks(["poetry"])),
        track("prophets", "Profetas", genreBooks(["major-prophets", "minor-prophets"])),
        track("nt", "Novo Testamento", NT_BOOKS),
      ]
  }
}

/** Gênero do dia (domingo → sábado). Cobre os 66 livros. */
export const GENRE_WEEK: Record<Weekday, { readonly name: string; readonly books: readonly BookId[] }> = {
  0: { name: "Epístolas", books: genreBooks(["pauline-epistles", "general-epistles"]) },
  1: { name: "Lei", books: genreBooks(["law"]) },
  2: { name: "Históricos", books: genreBooks(["history"]) },
  3: { name: "Salmos", books: ["Ps"] },
  4: { name: "Poéticos e sapienciais", books: ["Job", "Prov", "Eccl", "Song"] },
  5: { name: "Profetas", books: [...genreBooks(["major-prophets", "minor-prophets"]), "Rev"] },
  6: { name: "Evangelhos e Atos", books: genreBooks(["gospels", "acts"]) },
}

/** As trilhas paralelas de uma ordem (a do gênero do dia é tratada à parte, por dia da semana). */
export function orderTracks(order: Exclude<PlanOrder, { kind: "genre-week" }>): Track[] {
  switch (order.kind) {
    case "canonical":
      return [track("canonical", "Capa a capa", ALL_BOOKS)]
    case "chronological":
      return [chronologicalTrack()]
    case "mixed":
      return mixedTracks(order.preset)
    case "genres":
      if (order.genres.length === 0) throw new RangeError("Escolha ao menos um gênero.")
      return [track("genres", "Gêneros", genreBooks(order.genres))]
    case "books":
      if (order.books.length === 0) throw new RangeError("Escolha ao menos um livro.")
      return [track("books", "Livros", order.books)]
  }
}

export function genreWeekTracks(): Record<Weekday, Track> {
  return Object.fromEntries(
    ALL_WEEKDAYS.map((weekday) => [weekday, track(`weekday-${weekday}`, GENRE_WEEK[weekday].name, GENRE_WEEK[weekday].books)]),
  ) as Record<Weekday, Track>
}

/** Quantos versículos uma ordem cobre. */
export function orderVerseCount(order: PlanOrder): number {
  const tracks = order.kind === "genre-week" ? Object.values(genreWeekTracks()) : orderTracks(order)
  return tracks.reduce((sum, item) => sum + item.units.reduce((acc, unit) => acc + unit.end - unit.start + 1, 0), 0)
}
