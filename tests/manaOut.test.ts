// Running out of mana on the battle board (useBattleActions): every caster at 0 and at partial
// mana. Spells and mana-costing abilities grey out with a mana reason, cantrips stay, an upcast
// past the pool greys the spell, and the ways to cast without mana (Invoke Chaos, Master of
// Storm, a Reaver's Wound, Firebrand's free Enchant Weapon) are still offered.
import { describe, expect, it } from 'vitest'
import { NIMBLE_CLASSES } from '../data/nimble/classes'
import type { NimbleSheet } from '../types/sheets'
import type { BattleTile } from '../composables/useBattleActions'
import { beginEncounter, endTurn, rollInitiative, startTurn } from '../utils/nimblePlay'
import { character, withSheet } from './helpers/board'
import { build, levelTo } from './helpers/nimble'

const g = globalThis as unknown as {
  useBattleActions: (o: { onResult: (m: string) => void }) => { actions: { value: BattleTile[] } }
}

const CASTERS: [string, string][] = [
  ['mage', 'control'],
  ['mage', 'chaos'],
  ['shepherd', 'mercy'],
  ['shepherd', 'malice'],
  ['songweaver', 'snark'],
  ['songweaver', 'courage'],
  ['oathsworn', 'vengeance'],
  ['oathsworn', 'refuge'],
  ['oathsworn', 'oathbreaker'],
  ['stormshifter', 'sky-storm'],
  ['stormshifter', 'fang-claw'],
  ['shadowmancer', 'red-dragon'],
  ['shadowmancer', 'abyssal-depths'],
  ['shadowmancer', 'reaver'],
  ['commander', 'spellblade'],
]

function hero(slug: string, sub: string, level: number, mana: number, turns = 2): NimbleSheet {
  const cls = NIMBLE_CLASSES.find((c) => c.slug === slug)!
  const sheet = build(cls)
  levelTo(sheet, level, sub)
  beginEncounter(sheet)
  rollInitiative(sheet, level)
  for (let i = 0; i < turns; i++) {
    if (i) endTurn(sheet, level)
    startTurn(sheet, level)
  }
  sheet.actionsSpent = 0
  sheet.mana.current = mana
  sheet.mana.temp = 0
  return sheet
}

const board = (sheet: NimbleSheet, level: number) =>
  withSheet(character(sheet, 'nimble', level), () =>
    g.useBattleActions({ onResult: () => {} }).actions.value.map((t) => ({ ...t })),
  )

const MANA_REASON = /\bmana\b/i
const costsMana = (label: string) => /\b[1-9]\d* mana\b/.test(label)
const manaFree = (t: BattleTile) =>
  t.choices?.some((c) => c.unavailable === '' && !costsMana(c.label)) ?? false

describe('running out of mana', () => {
  for (const [slug, sub] of CASTERS)
    for (const level of [2, 5, 11])
      it(`${slug} ${sub} L${level}: at 0 mana, what costs mana greys out with a mana reason`, () => {
        const full = board(hero(slug, sub, level, 99), level)
        const empty = board(hero(slug, sub, level, 0), level)
        for (const t of empty) {
          const before = full.find((x) => x.key === t.key)
          if (t.mana > 0 && !manaFree(t)) {
            expect(t.unavailable, `${t.name} at 0 mana`).not.toBe('')
            if (before?.unavailable === '')
              expect(t.unavailable, `${t.name} at 0 mana`).toMatch(MANA_REASON)
          }
          if (t.kind === 'spell' && t.tier === 0)
            expect(t.unavailable, `cantrip ${t.name}`).toBe(before?.unavailable)
        }
      })

  for (const [slug, sub] of CASTERS)
    it(`${slug} ${sub} L11: at 2 mana, a spell over 2 greys out and an upcast past the pool too`, () => {
      const sheet = hero(slug, sub, 11, 2)
      for (const t of board(sheet, 11)) {
        if (t.kind !== 'spell' || t.choices?.some((c) => c.unavailable === '')) continue
        if (t.mana > 2) expect(t.unavailable, t.name).not.toBe('')
        if (t.mana > 0 && t.mana <= 2 && t.unavailable)
          expect(t.unavailable, t.name).not.toMatch(MANA_REASON)
      }
      const after = withSheet(character(sheet, 'nimble', 11), () => {
        const tiles = g.useBattleActions({ onResult: () => {} }).actions
        const up = tiles.value.find(
          (t) =>
            t.kind === 'spell' && t.upcast && t.mana <= 2 && t.unavailable === '' && !t.choices,
        )
        if (!up?.upcast) return null
        up.upcast.set(up.upcast.max)
        const raised = tiles.value.find((t) => t.key === up.key)!
        const seen = { name: up.name, mana: raised.mana, unavailable: raised.unavailable }
        up.upcast.set(up.tier ?? 0)
        return seen
      })
      if (!after) return
      expect(after.mana, after.name).toBeGreaterThan(2)
      expect(after.unavailable, after.name).toMatch(MANA_REASON)
    })

  it('ability uses that spend mana (Windborne Protector, Storm Wake, Venomous Gaze) need it', () => {
    for (const [name, mana] of [
      ['Windborne Protector', 2],
      ['Storm Wake', 3],
      ['Venomous Gaze', 2],
    ] as const) {
      const empty = board(hero('stormshifter', 'fang-claw', 11, 0), 11).find(
        (t) => t.name === name,
      )!
      expect(empty.mana, name).toBe(mana)
      expect(empty.unavailable, name).toBe(`Needs ${mana} mana`)
      const short = board(hero('stormshifter', 'fang-claw', 11, mana - 1), 11).find(
        (t) => t.name === name,
      )!
      expect(short.unavailable, name).toBe(`Needs ${mana} mana`)
      const enough = board(hero('stormshifter', 'fang-claw', 11, mana), 11).find(
        (t) => t.name === name,
      )!
      expect(enough.unavailable, name).not.toMatch(MANA_REASON)
    }
  })

  it('the ways to cast without mana are still offered at 0 mana', () => {
    const chaos = board(hero('mage', 'chaos', 5, 0), 5).find((t) => t.name === 'Arc Lightning')!
    expect(chaos.unavailable).toBe('')
    expect(chaos.choices?.find((c) => /Invoke Chaos/.test(c.label))?.unavailable).toBe('')
    expect(chaos.choices?.find((c) => /1 mana/.test(c.label))?.unavailable).toMatch(MANA_REASON)

    const storm = board(hero('stormshifter', 'sky-storm', 15, 0), 15).find(
      (t) => t.name === 'Ride the Lightning',
    )!
    expect(storm.choices?.find((c) => /Master of Storm/.test(c.label))?.unavailable).toBe('')

    const reaver = board(hero('shadowmancer', 'reaver', 11, 0), 11).find(
      (t) => t.name === 'Dread Visage',
    )!
    expect(reaver.choices?.find((c) => /Wound/.test(c.label))?.unavailable).toBe('')

    const firebrand = hero('commander', 'spellblade', 5, 0, 1)
    const free = board(firebrand, 5).find((t) => t.name === 'Enchant Weapon')!
    expect(free.unavailable).toBe('')
    endTurn(firebrand, 5)
    startTurn(firebrand, 5)
    expect(board(firebrand, 5).find((t) => t.name === 'Enchant Weapon')!.unavailable).toMatch(
      MANA_REASON,
    )
  })

  it("Zealot's mana steps stop at the pool", () => {
    const zeal = (mana: number) =>
      board(hero('oathsworn', 'vengeance', 11, mana), 11)
        .find((t) => t.name === 'Mace')!
        .grips?.filter((x) => x.key.startsWith('zealot')).length ?? 0
    expect(zeal(0)).toBe(0)
    expect(zeal(1)).toBe(1)
    expect(zeal(2)).toBe(2)
  })
})
