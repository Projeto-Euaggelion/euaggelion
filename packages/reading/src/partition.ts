/**
 * Divide pesos em `groups` grupos contíguos e não vazios, o mais equilibrados possível: minimiza a
 * soma dos quadrados das diferenças entre o peso de cada grupo e a média. Devolve, para cada grupo,
 * o índice do primeiro elemento.
 *
 * Programação dinâmica com janela: um grupo nunca tem mais de `window` elementos, o que mantém o
 * custo em O(n × grupos × janela) (a Bíblia em 365 dias roda em milissegundos). A janela (4× a média
 * de elementos por grupo) só exclui grupos que já seriam muito desequilibrados.
 */
export function balancedPartition(weights: readonly number[], groups: number): number[] {
  const n = weights.length
  if (!Number.isInteger(groups) || groups < 1) throw new RangeError(`Número de grupos inválido: ${groups}`)
  if (groups > n) throw new RangeError(`Há ${n} trechos para ${groups} dias.`)

  const prefix = new Float64Array(n + 1)
  for (let index = 0; index < n; index += 1) prefix[index + 1] = prefix[index]! + weights[index]!
  const target = prefix[n]! / groups
  const window = Math.min(n, Math.ceil(n / groups) * 4 + 8)

  // cost[g][j]: melhor custo para os primeiros j elementos em g+1 grupos; from[g][j]: início do último grupo.
  const cost = new Float64Array(groups * (n + 1)).fill(Number.POSITIVE_INFINITY)
  const from = new Int32Array(groups * (n + 1)).fill(-1)
  const at = (g: number, j: number) => g * (n + 1) + j

  for (let j = 1; j <= Math.min(window, n - groups + 1); j += 1) {
    const deviation = prefix[j]! - target
    cost[at(0, j)] = deviation * deviation
    from[at(0, j)] = 0
  }
  for (let g = 1; g < groups; g += 1) {
    const lastEnd = n - (groups - g - 1)
    for (let j = g + 1; j <= lastEnd; j += 1) {
      let best = Number.POSITIVE_INFINITY
      let bestStart = -1
      for (let i = Math.max(g, j - window); i < j; i += 1) {
        const previous = cost[at(g - 1, i)]!
        if (previous === Number.POSITIVE_INFINITY) continue
        const deviation = prefix[j]! - prefix[i]! - target
        const total = previous + deviation * deviation
        if (total < best) {
          best = total
          bestStart = i
        }
      }
      cost[at(g, j)] = best
      from[at(g, j)] = bestStart
    }
  }

  if (cost[at(groups - 1, n)] === Number.POSITIVE_INFINITY) throw new RangeError("Não foi possível dividir os trechos.")
  const starts = new Array<number>(groups)
  let end = n
  for (let g = groups - 1; g >= 0; g -= 1) {
    const start = from[at(g, end)]!
    starts[g] = start
    end = start
  }
  return starts
}
