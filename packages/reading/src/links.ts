import { CANONICAL_VERSIFICATION as V, type BookId } from "@euaggelion/bible"

import { readingRange } from "./plan"

/*
 * Links para o texto das passagens. Hoje: o leitor do biblia.publica (biblia.euaggelion.com.br),
 * que abre por capítulo. Quando o leitor do Euaggelion existir, só esta função muda.
 */

export const BIBLIA_PUBLICA_URL = "https://biblia.euaggelion.com.br/"

/** Versões do biblia.publica oferecidas nos links (as de licença livre e Bíblia completa). */
export const LINK_VERSIONS = [
  { id: "blivre", name: "Bíblia Livre" },
  { id: "alm1911", name: "Almeida 1911" },
] as const

export type LinkVersion = (typeof LINK_VERSIONS)[number]["id"]

/** Siglas dos livros no biblia.publica. */
const BIBLIA_PUBLICA_BOOKS: Record<BookId, string> = {
  Gen: "gn", Exod: "ex", Lev: "lv", Num: "nm", Deut: "dt", Josh: "js", Judg: "jz", Ruth: "rt",
  "1Sam": "1sm", "2Sam": "2sm", "1Kgs": "1rs", "2Kgs": "2rs", "1Chr": "1cr", "2Chr": "2cr",
  Ezra: "ed", Neh: "ne", Esth: "et", Job: "job", Ps: "sl", Prov: "pv", Eccl: "ec", Song: "ct",
  Isa: "is", Jer: "jr", Lam: "lm", Ezek: "ez", Dan: "dn", Hos: "os", Joel: "jl", Amos: "am",
  Obad: "ob", Jonah: "jn", Mic: "mq", Nah: "na", Hab: "hc", Zeph: "sf", Hag: "ag", Zech: "zc",
  Mal: "ml", Matt: "mt", Mark: "mc", Luke: "lc", John: "jo", Acts: "at", Rom: "rm",
  "1Cor": "1co", "2Cor": "2co", Gal: "gl", Eph: "ef", Phil: "fp", Col: "cl", "1Thess": "1ts",
  "2Thess": "2ts", "1Tim": "1tm", "2Tim": "2tm", Titus: "tt", Phlm: "fm", Heb: "hb", Jas: "tg",
  "1Pet": "1pe", "2Pet": "2pe", "1John": "1jo", "2John": "2jo", "3John": "3jo", Jude: "jd", Rev: "ap",
}

export interface ChapterLink {
  readonly book: BookId
  readonly chapter: number
  readonly url: string
}

/** Um link por capítulo da leitura (o leitor não posiciona no versículo). */
export function readingLinks(reading: string, version: LinkVersion = "blivre"): ChapterLink[] {
  const range = readingRange(reading)
  if (!range) return []
  const links: ChapterLink[] = []
  for (let index = range.start; index <= range.end; ) {
    const { book, chapter } = V.refAt(index)
    links.push({ book, chapter, url: `${BIBLIA_PUBLICA_URL}#/${version}/${BIBLIA_PUBLICA_BOOKS[book]}/${chapter}` })
    index = V.chapterRange(book, chapter)!.end + 1
  }
  return links
}
