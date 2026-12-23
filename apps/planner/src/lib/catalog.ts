import type { GenreId } from "@euaggelion/bible"
import { DURATION_PRESETS, MIXED_PRESETS, type DurationPresetId, type PlanOrder } from "@euaggelion/reading"

/*
 * Catálogo do planner: cada plano é uma ordem de leitura; a duração é escolhida ao começar
 * (ordem × duração). Os dias são gerados no aparelho, na hora, e guardados com a inscrição.
 */

export interface CatalogPlan {
  slug: string
  title: string
  /** Uma linha para o cartão. */
  summary: string
  description: string
  /** `genres`: a pessoa escolhe os gêneros ao começar. */
  order: PlanOrder | { kind: "genre-choice" }
  durations: readonly DurationPresetId[]
  defaultDuration: DurationPresetId
  /** Precisa de todos os dias da semana (o gênero do dia). */
  requiresAllWeekdays?: boolean
  /** Ainda não disponível (aparece como "em breve"). */
  soon?: string
  /** Aviso mostrado ao escolher. */
  notice?: string
}

const ALL_DURATIONS = DURATION_PRESETS.map((preset) => preset.id)

export const CATALOG: readonly CatalogPlan[] = [
  {
    slug: "capa-a-capa",
    title: "Capa a capa",
    summary: "De Gênesis a Apocalipse, na ordem dos livros.",
    description:
      "A Bíblia inteira na ordem em que os livros aparecem, de Gênesis a Apocalipse. Cada dia tem capítulos inteiros e quantidade parecida de leitura.",
    order: { kind: "canonical" },
    durations: ALL_DURATIONS,
    defaultDuration: "annual",
  },
  {
    slug: "cronologico",
    title: "Ordem cronológica",
    summary: "Os textos na ordem dos acontecimentos.",
    description:
      "A Bíblia na ordem aproximada dos acontecimentos: Jó na era dos patriarcas, os Salmos na vida de Davi, os profetas nos reinados em que atuaram, os Evangelhos em harmonia e as cartas dentro de Atos.",
    order: { kind: "chronological" },
    durations: ALL_DURATIONS,
    defaultDuration: "annual",
  },
  {
    slug: "misto",
    title: "Leitura mista: AT e NT",
    summary: "Um trecho do Antigo e um do Novo Testamento por dia.",
    description: `${MIXED_PRESETS["ot-nt"].description} Os dois testamentos terminam juntos.`,
    order: { kind: "mixed", preset: "ot-nt" },
    durations: ALL_DURATIONS,
    defaultDuration: "annual",
  },
  {
    slug: "misto-salmos-proverbios",
    title: "Leitura mista com Salmos e Provérbios",
    summary: "AT, NT e um trecho de Salmos ou Provérbios por dia.",
    description: `${MIXED_PRESETS["ot-nt-wisdom"].description} As três trilhas terminam juntas.`,
    order: { kind: "mixed", preset: "ot-nt-wisdom" },
    durations: ALL_DURATIONS,
    defaultDuration: "annual",
  },
  {
    slug: "quatro-trilhas",
    title: "Leitura mista em quatro trilhas",
    summary: "Lei e Históricos, Poéticos, Profetas e NT, todo dia.",
    description: MIXED_PRESETS["four-tracks"].description,
    order: { kind: "mixed", preset: "four-tracks" },
    durations: ALL_DURATIONS,
    defaultDuration: "annual",
  },
  {
    slug: "genero-do-dia",
    title: "Gênero do dia",
    summary: "Cada dia da semana, um gênero literário.",
    description:
      "Domingo Epístolas, segunda Lei, terça Históricos, quarta Salmos, quinta Poéticos, sexta Profetas e sábado Evangelhos e Atos. A Bíblia inteira no período escolhido.",
    order: { kind: "genre-week" },
    durations: ["annual", "biennial"],
    defaultDuration: "annual",
    requiresAllWeekdays: true,
    notice: "Os dias têm tamanhos diferentes, porque os gêneros têm tamanhos diferentes: terça (Históricos) é o dia mais longo.",
  },
  {
    slug: "por-genero",
    title: "Por gênero literário",
    summary: "Só os gêneros que você escolher.",
    description: "Escolha um ou mais gêneros (Evangelhos, Profetas menores, Epístolas paulinas…) e leia esses livros em ordem.",
    order: { kind: "genre-choice" },
    durations: ALL_DURATIONS,
    defaultDuration: "90d",
  },
  {
    slug: "mcheyne",
    title: "Plano M'Cheyne",
    summary: "O calendário de Robert Murray M'Cheyne (1842).",
    description:
      "Quatro leituras por dia: o Antigo Testamento uma vez e o Novo Testamento e os Salmos duas vezes no ano.",
    order: { kind: "canonical" },
    durations: ["annual", "biennial"],
    defaultDuration: "annual",
    soon: "Em breve: estamos conferindo a transcrição do calendário original.",
  },
]

export function getCatalogPlan(slug: string): CatalogPlan | undefined {
  return CATALOG.find((plan) => plan.slug === slug)
}

/** Sugestões de gêneros para o plano "por gênero". */
export const GENRE_SUGGESTIONS: readonly { name: string; genres: readonly GenreId[] }[] = [
  { name: "Evangelhos", genres: ["gospels"] },
  { name: "Novo Testamento", genres: ["gospels", "acts", "pauline-epistles", "general-epistles", "revelation"] },
  { name: "Epístolas", genres: ["pauline-epistles", "general-epistles"] },
  { name: "Profetas", genres: ["major-prophets", "minor-prophets"] },
  { name: "Poéticos e sapienciais", genres: ["poetry"] },
  { name: "Lei (Pentateuco)", genres: ["law"] },
]
