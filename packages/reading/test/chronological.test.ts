import { CANONICAL_VERSIFICATION, enBooks, parseReference, referenceRange } from "@euaggelion/bible"
import { describe, expect, it } from "vitest"

import { CHRONOLOGICAL_ERAS } from "../src"

const passages = CHRONOLOGICAL_ERAS.flatMap((era) => era.passages)

describe("sequência cronológica", () => {
  it("todas as referências são válidas", () => {
    const invalid = passages.filter((passage) => !parseReference(passage.ref, enBooks).ok).map((p) => p.ref)
    expect(invalid).toEqual([])
  })

  it("cada versículo da Bíblia aparece exatamente uma vez", () => {
    const seen = new Uint8Array(CANONICAL_VERSIFICATION.verseCount)
    for (const passage of passages) {
      const parsed = parseReference(passage.ref, enBooks)
      if (!parsed.ok) continue
      const { start, end } = referenceRange(parsed.reference)
      for (let index = start; index <= end; index += 1) seen[index]! += 1
    }
    const describe = (index: number) => {
      const ref = CANONICAL_VERSIFICATION.refAt(index)
      return `${ref.book} ${ref.chapter}:${ref.verse}`
    }
    const missing: string[] = []
    const repeated: string[] = []
    seen.forEach((count, index) => {
      if (count === 0) missing.push(describe(index))
      if (count > 1) repeated.push(describe(index))
    })
    expect(missing.slice(0, 20), `${missing.length} versículos faltando`).toEqual([])
    expect(repeated.slice(0, 20), `${repeated.length} versículos repetidos`).toEqual([])
  })

  it("ids das eras são únicos", () => {
    const ids = CHRONOLOGICAL_ERAS.map((era) => era.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
