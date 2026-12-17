// Artificer (Artificer 1.7): each mechanical claim of the class, checked against the app's rules.
// Inventions' damage and mishaps are also in tests/nimbleEffects.test.ts; worn armor inventions'
// Speed, Initiative and Angled Deflectors are PR #156's.
import { describe, expect, it } from 'vitest'
import { sheetResource } from '../../utils/nimbleBuild'
import {
  abilityCounters,
  endTurn,
  isMishap,
  operateInvention,
  rollInitiative,
} from '../../utils/nimblePlay'
import { incomingHit } from '../../utils/nimbleTracked'
import { faces, hero, onTurn, play } from './kit'

describe('Artificer: Mana Accumulator', () => {
  it.each([
    ['gadgeteer', 2, 4, 0],
    ['gadgeteer', 5, 6, 0],
    ['gadgeteer', 10, 8, 0],
    ['gadgeteer', 13, 8, 1],
    ['gadgeteer', 14, 10, 1],
    ['gadgeteer', 18, 10, 2],
    ['inventor', 15, 12, 2],
  ])('%s level %i: STR Mana Dice of d%i, +%i max', (sub, level, die, bonus) => {
    const sheet = hero('artificer', level, sub)
    const r = sheetResource(sheet, level)!
    expect([r.die, r.max]).toEqual([die, sheet.stats.STR + bonus])
  })

  it('fully recharges at the end of your turns (and on Initiative)', () => {
    const sheet = hero('artificer', 5)
    sheet.inEncounter = true
    rollInitiative(sheet, 5, faces(20, 10))
    const max = sheetResource(sheet, 5)!.max
    expect(sheet.resource.count).toBe(max)
    sheet.resource.count = 0
    endTurn(sheet, 5)
    expect(sheet.resource.count).toBe(max)
  })

  it.each([
    [[3, 4], 2, false],
    [[2, 4], 2, true],
    [[1], 1, true],
    [[3, 3, 3], 3, true],
  ])('dice %j with %i spent: mishap %s', (dice, n, mishap) => {
    expect(isMishap(dice, n)).toBe(mishap)
  })
})

describe('Artificer: Percussive Maintenance (L6)', () => {
  it('raises the one Mana Die that would mishap, once per encounter', () => {
    const sheet = onTurn(hero('artificer', 6, 'inventor'), 6)
    sheet.resource.count = 4
    expect(operateInvention(sheet, 6, 'Tethercoil', 2, faces(6, 2, 5))).toContain(
      'Percussive Maintenance: a 2 raised to 3',
    )
    expect(operateInvention(sheet, 6, 'Tethercoil', 2, faces(6, 2, 5))).toContain('Mishap!')
  })

  it('Precision Tuned Smack (Inventor L7): 3 per encounter', () => {
    const sheet = hero('artificer', 7, 'inventor')
    const c = abilityCounters(sheet, 7).find((e) =>
      e.ability.name.startsWith('Percussive Maintenance'),
    )!
    expect(c.counters[0]!.max).toBe(3)
  })

  it('it can’t help when two dice are low', () => {
    const sheet = onTurn(hero('artificer', 6, 'inventor'), 6)
    sheet.resource.count = 4
    expect(operateInvention(sheet, 6, 'Tethercoil', 2, faces(6, 2, 1))).toContain('Mishap!')
  })
})

describe('Artificer: Mana Recovery Valve (L9)', () => {
  it('after a mishap the next Mana Die roll has advantage', () => {
    const sheet = onTurn(hero('artificer', 9, 'inventor'), 9)
    sheet.resource.count = 4
    expect(operateInvention(sheet, 9, 'Tethercoil', 2, faces(6, 1, 1))).toContain(
      'Mana Recovery Valve',
    )
  })
})

describe('Artificer: subclass counters', () => {
  it('Gadgeteer: Improvised Tinkering INT/Safe Rest, Always Be Prepared! 1/encounter', () => {
    const sheet = hero('artificer', 11, 'gadgeteer')
    const max = (name: string) =>
      abilityCounters(sheet, 11).find((e) => e.ability.name === name)!.counters[0]!.max
    expect(max('Improvised Tinkering')).toBe(sheet.stats.INT)
    expect(max('Always Be Prepared!')).toBe(1)
  })

  it('Grand Mechanist (L20): 1/encounter', () => {
    const sheet = hero('artificer', 20)
    const c = abilityCounters(sheet, 20).find((e) => e.ability.name === 'Grand Mechanist')!
    expect(c.counters[0]!.label).toBe('per encounter')
  })
})

describe('Artificer: pass 2, tracked and usable', () => {
  it('Grand Mechanist (L20): 1/encounter, the next Mana Dice are rolled as d20s', () => {
    const sheet = onTurn(hero('artificer', 20, 'inventor'), 20)
    sheet.resource.count = 4
    play(sheet, 20, ({ tile }) => tile('Grand Mechanist')!.use())
    const said = operateInvention(sheet, 20, 'Tethercoil', 2, faces(20, 17, 19))
    expect(said).toContain('(17, 19)')
    expect(operateInvention(sheet, 20, 'Tethercoil', 1, faces(20, 17))).not.toContain('(17)')
  })

  it('Powerful Weaponry (Inventor L11): 2+ Mana Dice let the Manablade hit +1 adjacent target', () => {
    const sheet = onTurn(hero('artificer', 11, 'inventor', ['Manablade']), 11)
    sheet.resource.count = 4
    expect(operateInvention(sheet, 11, 'Manablade', 2, faces(6, 5, 6))).toContain(
      'the Manablade can hit +1 adjacent target',
    )
    expect(operateInvention(sheet, 11, 'Manablade', 1, faces(6, 5))).not.toContain(
      'Powerful Weaponry',
    )
  })

  it('Autoshields (Manaforged Plate): 1/round, the next hit is reduced by INT', () => {
    const sheet = onTurn(hero('artificer', 6, 'inventor', ['Manaforged Plate']), 6)
    sheet.turnActive = false
    play(sheet, 6, ({ tile }) => {
      expect(tile('Autoshields')!.group).toBe('react')
      tile('Autoshields')!.use()
      expect(tile('Autoshields')!.unavailable).toBe('Ready for the next hit')
    })
    expect(incomingHit(sheet, 20).taken).toBe(20 - Math.max(0, sheet.stats.INT))
    play(sheet, 6, ({ tile }) => expect(tile('Autoshields')!.unavailable).toBe('Used this round'))
  })
})
