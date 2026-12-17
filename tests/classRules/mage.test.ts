// Mage (Heroes pp. 30–35): each mechanical claim of the class, checked against the app's rules.
import { describe, expect, it, vi } from 'vitest'
import { manaMax } from '../../utils/nimbleBuild'
import { classBySlug } from '../../data/nimble/classes'
import {
  abilityCounters,
  endEncounter,
  endTurn,
  rollInitiative,
  spellshape,
  spellshapeCost,
} from '../../utils/nimblePlay'
import { faces, hero, onTurn, play } from './kit'

const mage = classBySlug('mage')!

describe('Mage: mana and tiers', () => {
  it.each([2, 7, 15, 20])('level %i: mana is (INT×3)+LVL', (level) => {
    const sheet = hero('mage', level)
    expect(sheet.mana.max).toBe(sheet.stats.INT * 3 + level)
    expect(manaMax(mage, sheet, level)).toBe(sheet.mana.max)
  })

  it.each([
    [1, 0],
    [2, 1],
    [4, 2],
    [6, 3],
    [8, 4],
    [10, 5],
    [12, 6],
    [14, 7],
    [16, 8],
    [18, 9],
  ])('level %i casts up to tier %i', (level, tier) => {
    expect(hero('mage', level).spells.tier).toBe(tier)
  })
})

describe('Mage: Elemental Surge', () => {
  it.each([
    [5, 0],
    [10, 1],
    [17, 2],
  ])('level %i: Initiative gives WIL + %id4 temporary mana', (level, d4s) => {
    const sheet = hero('mage', level)
    sheet.inEncounter = true
    rollInitiative(sheet, level, faces(4, 3))
    expect(sheet.mana.temp).toBe(sheet.stats.WIL + 3 * d4s)
  })

  it('the surge mana expires when combat ends', () => {
    const sheet = hero('mage', 5)
    sheet.inEncounter = true
    rollInitiative(sheet, 5, faces(20, 10))
    expect(sheet.mana.temp).toBeGreaterThan(0)
    endEncounter(sheet, 5)
    expect(sheet.mana.temp).toBe(0)
  })

  it('Steel Will (Control L11): a 1 on a surge die is rerolled', () => {
    const sheet = hero('mage', 11, 'control')
    sheet.inEncounter = true
    rollInitiative(sheet, 11, faces(4, 1, 4))
    expect(sheet.mana.temp).toBe(sheet.stats.WIL + 4)
  })
})

describe('Mage: Spellshaper', () => {
  it.each([
    ['Dimensional Compression', 1, true, 0],
    ['Echo Casting', 1, true, 0],
    ['Elemental Transmutation', 1, false, 0],
    ['Extra-Dimensional Vision', 2, false, 0],
    ['Methodical Spellweaver', 0, false, 2],
    ['Stretch Time', 2, false, 0],
  ])('%s: min %i mana, more %s, refund %i', (name, min, more, refund) => {
    const o = mage.pools[0]!.options.find((x) => x.name === name)!
    expect(spellshapeCost(o.desc)).toMatchObject({ min, more, refund })
  })

  it('1/turn; Elemental Destruction is capped at WIL mana', () => {
    const sheet = onTurn(hero('mage', 4, 0, ['Elemental Destruction', 'Stretch Time']), 4)
    sheet.mana.current = 10
    expect(spellshape(sheet, 4, 'Elemental Destruction', sheet.stats.WIL + 1)).toContain('at most')
    expect(spellshape(sheet, 4, 'Elemental Destruction', 1)).toContain('spent 1 mana')
    expect(spellshape(sheet, 4, 'Stretch Time')).toContain('already used Spellshaper')
    endTurn(sheet, 4)
    expect(spellshape(sheet, 4, 'Stretch Time')).toContain('spent 2 mana')
  })

  it('Methodical Spellweaver: 1 more action for 2 mana back', () => {
    const sheet = onTurn(hero('mage', 4, 0, ['Methodical Spellweaver']), 4)
    sheet.mana.current = 3
    spellshape(sheet, 4, 'Methodical Spellweaver')
    expect([sheet.actionsSpent, sheet.mana.current]).toEqual([1, 5])
  })
})

describe('Mage: Archmage (L20)', () => {
  it('the first tiered spell each encounter costs 1 action and 5 mana less', () => {
    const sheet = onTurn(hero('mage', 20), 20)
    play(sheet, 20, ({ spells }) => {
      const s = spells.tiers.value.flatMap((t) => t.spells).find((x) => x.tier === 6)!
      expect([s.discount, s.mana]).toEqual([true, 1])
      spells.cast(s)
      const again = spells.tiers.value.flatMap((t) => t.spells).find((x) => x.tier === 6)!
      expect([again.discount, again.mana]).toEqual([false, 6])
    })
  })
})

describe('Mage: Invoker of Control', () => {
  it('Force of Will (L3): 1/round, only on your turn', () => {
    const sheet = onTurn(hero('mage', 3, 'control'), 3)
    const fow = abilityCounters(sheet, 3).find((e) => e.ability.name === 'Force of Will')!
    expect(fow.counters[0]!.label).toBe('per round')
    endTurn(sheet, 3)
    play(sheet, 3, ({ tile }) =>
      expect(tile('Force of Will')!.unavailable).toBe('Only on your turn'),
    )
  })

  it('Supreme Control (L15): Demand Control as a Reaction, off your turn', () => {
    const sheet = onTurn(hero('mage', 15, 'control'), 15)
    endTurn(sheet, 15)
    play(sheet, 15, ({ tile }) => expect(tile('Force of Will')!.unavailable).toBe(''))
  })

  it('Deny Fate (L3): a missed spell says to Demand Control', () => {
    const sheet = onTurn(hero('mage', 3, 'control'), 3)
    play(sheet, 3, ({ spells, said }) => {
      const s = spells.tiers.value.flatMap((t) => t.spells).find((x) => x.name === 'Flame Dart')!
      vi.spyOn(Math, 'random').mockReturnValue(0.01)
      spells.cast(s, false, undefined, true)
      vi.restoreAllMocks()
      expect(said.join(' ')).toContain('Deny Fate: you must Demand Control')
    })
  })

  it('Nullify (L7): the next action this turn ignores all disadvantage', () => {
    const sheet = onTurn(hero('mage', 7, 'control'), 7)
    sheet.rushed = 2
    sheet.conditions = ['Prone']
    play(sheet, 7, ({ tile, spells }) => {
      const fd = () => spells.spellAttacks.value.find((x) => x.name === 'Flame Dart')!
      expect(fd().rushed).toBe(3)
      tile('Nullify')!.use()
      expect(fd().rushed).toBe(0)
    })
  })
})

describe('Mage: Invoker of Chaos', () => {
  it('Force of Chaos (L3): a spell 1 mana cheaper Invokes Chaos', () => {
    const sheet = onTurn(hero('mage', 3, 'chaos'), 3)
    play(sheet, 3, ({ spells }) => {
      const s = spells.tiers.value.flatMap((t) => t.spells).find((x) => x.tier === 1)!
      expect(s.alts.map((a) => a.label).join(' ')).toContain('Invoke Chaos')
    })
  })

  it('Chaos Lash (L7): 1/encounter reaction', () => {
    const sheet = hero('mage', 7, 'chaos')
    const c = abilityCounters(sheet, 7).find((e) => e.ability.name === 'Chaos Lash')!.counters[0]!
    expect([c.label, c.cost?.actions]).toEqual(['per encounter', 1])
  })
})
