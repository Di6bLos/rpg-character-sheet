import { describe, expect, it } from 'vitest'
import {
  addCoins,
  coinsLabel,
  parsePrice,
  payCoins,
  priceText,
  splitCoins,
  splitItems,
  subtractCoins,
  toCp,
} from '../utils/coins'

describe('coins', () => {
  it('totals each system in copper', () => {
    expect(toCp({ gp: 1, sp: 2, cp: 3 }, 'nimble')).toBe(123)
    expect(toCp({ pp: 1, gp: 1, ep: 1, sp: 1, cp: 1 }, 'dnd5e')).toBe(1161)
    expect(toCp({ pp: 2, gp: 0, sp: 0, cp: 0 }, 'pf2e')).toBe(2000)
  })

  it('pays with change, keeping platinum and electrum up to what was there', () => {
    expect(payCoins({ gp: 15, sp: 0, cp: 0 }, 1234, 'pf2e')).toEqual({ gp: 2, sp: 6, cp: 6 })
    expect(payCoins({ gp: 1, sp: 0, cp: 0 }, 101, 'nimble')).toBeNull()
    expect(payCoins({ pp: 1, gp: 0, sp: 0, cp: 0 }, 100, 'pf2e')).toEqual({
      pp: 0,
      gp: 9,
      sp: 0,
      cp: 0,
    })
    expect(payCoins({ gp: 0, ep: 2 }, 10, 'dnd5e')).toEqual({
      pp: undefined,
      gp: 0,
      ep: 1,
      sp: 4,
      cp: 0,
    })
  })

  it('reads prices as the books write them', () => {
    expect(parsePrice('3 gp')).toBe(300)
    expect(parsePrice('5 sp')).toBe(50)
    expect(parsePrice('1,500 gp')).toBe(150000)
    expect(parsePrice('rare')).toBe(0)
  })

  it('adds and subtracts coin by coin', () => {
    expect(addCoins({ gp: 1, sp: 0, cp: 0 }, { gp: 2, cp: 5 })).toEqual({ gp: 3, sp: 0, cp: 5 })
    expect(subtractCoins({ gp: 3, cp: 5 }, { gp: 2, cp: 5 })).toEqual({ gp: 1, cp: 0 })
    expect(subtractCoins({ gp: 1 }, { sp: 1 })).toBeNull()
  })

  it('labels coins largest first', () => {
    expect(coinsLabel({ cp: 3, gp: 33, sp: 3 }, 'nimble')).toBe('33 gp 3 sp 3 cp')
    expect(coinsLabel({}, 'pf2e')).toBe('—')
  })
})

describe('splitting loot', () => {
  it('splits 100 gp among 3, breaking the rest into smaller coins', () => {
    expect(splitCoins({ gp: 100 }, 3, 'nimble')).toEqual({
      each: { gp: 33, sp: 3, cp: 3 },
      leftover: { cp: 1 },
    })
  })

  it('splits evenly with nothing left over', () => {
    expect(splitCoins({ gp: 300, sp: 6 }, 6, 'pf2e')).toEqual({
      each: { gp: 50, sp: 1 },
      leftover: {},
    })
  })

  it('breaks platinum into gold and electrum into silver', () => {
    expect(splitCoins({ pp: 1, ep: 1 }, 4, 'dnd5e')).toEqual({
      each: { gp: 2, sp: 6, cp: 2 },
      leftover: { cp: 2 },
    })
  })

  it('never hands out more than the pot', () => {
    for (const n of [1, 2, 3, 5, 6, 7]) {
      const pot = { pp: 3, gp: 47, ep: 9, sp: 13, cp: 8 }
      const { each, leftover } = splitCoins(pot, n, 'dnd5e')
      expect(toCp(each, 'dnd5e') * n + toCp(leftover, 'dnd5e')).toBe(toCp(pot, 'dnd5e'))
      expect(leftover.cp ?? 0).toBeLessThan(n)
    }
  })

  it('never trades small coins up into bigger ones', () => {
    expect(splitCoins({ sp: 60, cp: 120 }, 2, 'nimble').each).toEqual({ sp: 30, cp: 60 })
    expect(splitCoins({ sp: 100, cp: 600 }, 3, 'pf2e')).toEqual({
      each: { sp: 33, cp: 203 },
      leftover: { cp: 1 },
    })
  })

  it('writes prices as the books do', () => {
    expect(priceText(150, 'pf2e')).toBe('15 sp')
    expect(priceText(300, 'nimble')).toBe('3 gp')
    expect(priceText(1234, 'pf2e')).toBe('12 gp 3 sp 4 cp')
  })

  it('splits stacks of items', () => {
    expect(splitItems(7, 3)).toEqual({ each: 2, extra: 1 })
    expect(splitItems(6, 3)).toEqual({ each: 2, extra: 0 })
    expect(splitItems(2, 6)).toEqual({ each: 0, extra: 2 })
  })
})
