import { describe, expect, it } from 'vitest'
import type { Dnd5eSheet, NimbleSheet, Pf2eSheet } from '../types/sheets'
import { applyLootFor, lootLine } from '../utils/heroLoot'
import { defaultSheet } from '../utils/sheetDefaults'

describe('hero loot', () => {
  it('adds coins and stacks items on a Nimble sheet', () => {
    const sheet = {
      ...defaultSheet('nimble'),
      coins: { gp: 5, sp: 0, cp: 0 },
      inventory: [{ name: 'Healing Potion', qty: '1' }],
    } as NimbleSheet
    const line = applyLootFor('nimble', sheet, {
      coins: { gp: 33, sp: 3, cp: 3 },
      items: [
        { name: 'healing potion', count: 2 },
        { name: 'Rope', count: 1 },
      ],
      label: 'Hoard',
      from_name: 'GM',
    })
    expect(sheet.coins).toEqual({ gp: 38, sp: 3, cp: 3 })
    expect(sheet.inventory).toEqual([
      { name: 'Healing Potion', qty: '3' },
      { name: 'Rope', qty: '1' },
    ])
    expect(line).toBe('Loot from GM (Hoard): +33 gp 3 sp 3 cp, 2 × healing potion, 1 × Rope.')
  })

  it('gives a 5e sheet without coins a purse', () => {
    const sheet = { ...defaultSheet('dnd5e'), coins: undefined, inventory: [] } as Dnd5eSheet
    applyLootFor('dnd5e', sheet, { coins: { ep: 2 }, items: [], label: '', from_name: '' })
    expect(sheet.coins).toEqual({ gp: 0, ep: 2 })
  })

  it('counts PF2e items in pf2e.count, stowed, and keeps data items apart from hand-written ones', () => {
    const sheet = { ...defaultSheet('pf2e'), inventory: [] } as unknown as Pf2eSheet
    const potion = {
      name: 'Minor Healing Potion',
      qty: 'L',
      pf2e: { id: 'p1', count: 1, bulk: 0.1, carry: 'held' as const, kind: 'potion' as const },
    }
    const armor = {
      name: 'Leather Armor',
      qty: '1',
      pf2e: { id: 'a1', count: 1, bulk: 1, carry: 'worn' as const, kind: 'armor' as const },
    }
    applyLootFor('pf2e', sheet, {
      coins: {},
      items: [
        { name: potion.name, count: 2, item: potion },
        { name: armor.name, count: 1, item: armor },
        { name: 'Odd Idol', count: 1 },
      ],
      label: '',
      from_name: '',
    })
    applyLootFor('pf2e', sheet, {
      coins: {},
      items: [{ name: potion.name, count: 3, item: potion }],
      label: '',
      from_name: '',
    })
    expect(sheet.inventory.map((i) => [i.name, i.pf2e?.count, i.pf2e?.carry])).toEqual([
      ['Minor Healing Potion', 5, 'held'],
      ['Leather Armor', 1, 'stowed'],
      ['Odd Idol', 1, 'stowed'],
    ])
    // The template on the loot row isn't changed.
    expect(potion.pf2e.count).toBe(1)
  })

  it('reads a share as one line', () => {
    expect(lootLine('pf2e', { coins: {}, items: [] })).toBe('nothing')
  })
})
