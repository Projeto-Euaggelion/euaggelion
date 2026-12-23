/**
 * @euaggelion/reading
 *
 * Motor dos planos de leitura bíblica (app Leitura Bíblica). TypeScript puro, sem React nem
 * armazenamento: roda no navegador e no servidor (os lembretes da fase 3 usam o mesmo calendário).
 *
 * - ordens de leitura (capa a capa, cronológica, mista, por gêneros, gênero do dia, livros);
 * - gerador: distribui uma ordem por N dias equilibrando versículos, sem cortar capítulos;
 * - calendário (`keep`/`shift`, dias da semana, pausas), sequência de dias e estatísticas;
 * - plano manual (passagens digitadas em pt-BR) e links para o texto.
 */
export { CHRONOLOGICAL_ERAS, type ChronologicalEra, type ChronologicalPassage } from "./chronological"
export { addDays, ALL_WEEKDAYS, diffDays, isLocalDate, todayIn, weekdayOf, type LocalDate, type Weekday } from "./dates"
export { BIBLIA_PUBLICA_URL, LINK_VERSIONS, readingLinks, type ChapterLink, type LinkVersion } from "./links"
export { parseManualDay, type ManualDayResult } from "./manual"
export {
  chronologicalEraAt,
  chronologicalTrack,
  GENRE_WEEK,
  MIXED_PRESETS,
  orderTracks,
  orderVerseCount,
  type MixedPreset,
  type PlanOrder,
  type Track,
} from "./orders"
export { balancedPartition } from "./partition"
export {
  dayVerseCount,
  DURATION_PRESETS,
  estimateReadingSeconds,
  formatReading,
  GENERATOR_VERSION,
  generatePlan,
  readingDaysInSpan,
  readingRange,
  SECONDS_PER_VERSE,
  type DurationPresetId,
  type GenerateOptions,
  type PlanDay,
} from "./plan"
export {
  daysUntil,
  isPaused,
  isReadingDate,
  planStatus,
  readingDatesFrom,
  scheduledDates,
  type MissedPolicy,
  type Pause,
  type PlanStatus,
  type ScheduleSettings,
} from "./schedule"
export { computeStreak, type Streak } from "./streak"
export { genreShares, weekSummary, type GenreShare, type SessionLike, type WeekSummary } from "./stats"
export { bookUnits, chapterUnits, mergeUnits, refineUnits, unitReference, unitWeight, type ReadingUnit } from "./units"
