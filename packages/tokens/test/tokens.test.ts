import { describe, expect, it } from "vitest"

import { breakdown, DENOMINATIONS, formatAmount, formatLeptos, MAX_SUPPLY } from "../src/index"

describe("denominações", () => {
  it("seguem a tabela do Euaggelion", () => {
    const value = Object.fromEntries(DENOMINATIONS.map((d) => [d.id, d.leptos]))
    expect(value.quadrante).toBe(2 * value.lepto!)
    expect(value.asse).toBe(4 * value.quadrante!)
    expect(value.denario).toBe(16 * value.asse!)
    expect(value.estater).toBe(4 * value.denario!)
    expect(value.mina).toBe(100 * value.denario!)
    expect(value.talento).toBe(6000 * value.denario!)
    expect(MAX_SUPPLY).toBe(768_000_000)
  })

  it("decompõe da maior para a menor", () => {
    expect(formatAmount(0)).toBe("nada")
    expect(formatAmount(1)).toBe("1 lepto")
    expect(formatAmount(365)).toBe("2 denários, 13 asses, 2 quadrantes e 1 lepto")
    expect(formatAmount(768_000 + 12_800 + 512)).toBe("1 talento, 1 mina e 1 estáter")
    expect(formatAmount(MAX_SUPPLY)).toBe("1.000 talentos")
    expect(breakdown(130).map((part) => [part.denomination.id, part.count])).toEqual([
      ["denario", 1],
      ["quadrante", 1],
    ])
  })

  it("formata leptos e recusa valores inválidos", () => {
    expect(formatLeptos(1)).toBe("1 lepto")
    expect(formatLeptos(12_800)).toBe("12.800 leptos")
    expect(() => breakdown(-1)).toThrow(RangeError)
    expect(() => breakdown(1.5)).toThrow(RangeError)
  })
})
