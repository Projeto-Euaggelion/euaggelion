import { BOOKS, CANONICAL_VERSIFICATION as V, type BibleReference, type BookId, type VerseIndexRange } from "@euaggelion/bible"

/*
 * Unidades de leitura: trechos contíguos dentro de um livro (normalmente um capítulo) que o gerador
 * distribui pelos dias sem cortar. O peso de cada uma é o número de versículos.
 */

export type ReadingUnit = VerseIndexRange

export function unitWeight(unit: ReadingUnit): number {
  return unit.end - unit.start + 1
}

/** Divide um intervalo (que pode atravessar livros) em unidades alinhadas aos capítulos. */
export function chapterUnits(range: VerseIndexRange): ReadingUnit[] {
  const units: ReadingUnit[] = []
  let index = range.start
  while (index <= range.end) {
    const ref = V.refAt(index)
    const chapter = V.chapterRange(ref.book, ref.chapter)!
    const end = Math.min(chapter.end, range.end)
    units.push({ start: index, end })
    index = end + 1
  }
  return units
}

/** Os capítulos dos livros, na ordem dada. */
export function bookUnits(books: readonly BookId[]): ReadingUnit[] {
  return books.flatMap((book) => chapterUnits(V.bookRange(book)))
}

export const ALL_BOOKS: readonly BookId[] = BOOKS.map((book) => book.id)

/**
 * Garante ao menos `count` unidades, partindo as mais pesadas ao meio (por versículos). Serve para
 * trechos curtos em planos longos (ex.: Salmos e Provérbios numa trilha de um ano).
 */
export function refineUnits(units: readonly ReadingUnit[], count: number): ReadingUnit[] {
  const result = [...units]
  const total = result.reduce((sum, unit) => sum + unitWeight(unit), 0)
  if (count > total) throw new RangeError(`Não há versículos suficientes para ${count} dias (${total}).`)
  while (result.length < count) {
    let heaviest = 0
    for (let index = 1; index < result.length; index += 1) {
      if (unitWeight(result[index]!) > unitWeight(result[heaviest]!)) heaviest = index
    }
    const unit = result[heaviest]!
    const middle = unit.start + Math.floor(unitWeight(unit) / 2) - 1
    result.splice(heaviest, 1, { start: unit.start, end: middle }, { start: middle + 1, end: unit.end })
  }
  return result
}

/**
 * A referência de um trecho dentro de um livro, em capítulos quando ele começa e termina em
 * capítulos inteiros (`Sl 23`, `Gn 1–3`) e em versículos nos outros casos (`Sl 119:1–88`).
 */
export function unitReference(range: VerseIndexRange): BibleReference {
  const first = V.refAt(range.start)
  const last = V.refAt(range.end)
  if (first.book !== last.book) throw new RangeError("O trecho atravessa livros.")
  const wholeChapters = first.verse === 1 && last.verse === V.verseCountOf(last.book, last.chapter)
  if (wholeChapters) {
    return first.chapter === last.chapter
      ? { book: first.book, chapter: first.chapter }
      : { book: first.book, chapter: first.chapter, end: { chapter: last.chapter } }
  }
  if (first.chapter === last.chapter && first.verse === last.verse) return { book: first.book, chapter: first.chapter, verse: first.verse }
  return { book: first.book, chapter: first.chapter, verse: first.verse, end: { chapter: last.chapter, verse: last.verse } }
}

/** Junta unidades contíguas do mesmo livro (`Gn 1` + `Gn 2` → `Gn 1–2`). */
export function mergeUnits(units: readonly ReadingUnit[]): ReadingUnit[] {
  const merged: ReadingUnit[] = []
  for (const unit of units) {
    const last = merged.at(-1)
    if (last && last.end + 1 === unit.start && V.bookAt(last.end).id === V.bookAt(unit.start).id) {
      merged[merged.length - 1] = { start: last.start, end: unit.end }
    } else {
      merged.push(unit)
    }
  }
  return merged
}
