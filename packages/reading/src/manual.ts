import { parseReference, ptBooks, toOsis, type BookNames, type ReferenceParseError } from "@euaggelion/bible"

/** Um dia de plano manual digitado: `Jo 3; Sl 23` (separado por `;` ou quebra de linha). */
export type ManualDayResult =
  | { readonly ok: true; readonly readings: readonly string[] }
  | { readonly ok: false; readonly errors: readonly { readonly input: string; readonly error: ReferenceParseError }[] }

export function parseManualDay(text: string, names: BookNames = ptBooks): ManualDayResult {
  const inputs = text
    .split(/[;\n]+/)
    .map((item) => item.trim())
    .filter(Boolean)
  if (inputs.length === 0) return { ok: false, errors: [{ input: "", error: { kind: "unreadable" } }] }
  const readings: string[] = []
  const errors: { input: string; error: ReferenceParseError }[] = []
  for (const input of inputs) {
    const parsed = parseReference(input, names)
    if (parsed.ok) readings.push(toOsis(parsed.reference))
    else errors.push({ input, error: parsed.error })
  }
  return errors.length ? { ok: false, errors } : { ok: true, readings }
}
