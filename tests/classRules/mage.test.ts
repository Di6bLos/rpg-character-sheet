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
import type { NimbleSheet } from '../../types/sheets'
import { newRound } from '../../utils/nimblePlay'
import { applyChaos, invokeChaos } from '../../utils/nimbleTracked'
import { faces, hero, onTurn, play } from './kit'

const g = globalThis as unknown as Record<string, () => { value: Record<string, unknown> }>
const useAttackTarget = () => g.useAttackTarget!()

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
    ['Echo Casting', 1, false, 0],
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

  it('Methodical Spellweaver: 1 more action, and the next spell costs 2 mana less', () => {
    const sheet = onTurn(hero('mage', 4, 0, ['Methodical Spellweaver']), 4)
    sheet.mana.current = 3
    spellshape(sheet, 4, 'Methodical Spellweaver')
    expect([sheet.actionsSpent, sheet.mana.current]).toEqual([1, 3])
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
    play(sheet, 15, ({ tile }) => {
      expect(tile('Force of Will')!.unavailable).toBe('')
      expect(tile('Force of Will')!.group).toBe('react')
    })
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

describe('Mage: pass 2, the Chaos and Control Tables', () => {
  it.each([
    [2, (s: NimbleSheet, w: number) => expect(s.wounds).toBe(w + 1)],
    [6, (s: NimbleSheet) => expect(s.conditions).toContain('Prone')],
    [14, (s: NimbleSheet) => expect(s.conditions).toContain('Flying')],
    [16, (s: NimbleSheet) => expect(s.tempHp).toBeGreaterThan(0)],
  ])('Chaos Table %i applies its effect to the hero', (roll, check) => {
    const sheet = onTurn(hero('mage', 3, 'chaos'), 3)
    const wounds = sheet.wounds
    const out = applyChaos(sheet, 3, roll)
    expect(out.message).toMatch(new RegExp(`^${roll} `))
    expect(sheet.uses['Chaos~effect@encounter']!.used).toBe(roll)
    check(sheet, wounds)
  })

  it('Chaos Table 13 sets the target Smoldering from the board tile', () => {
    const sheet = onTurn(hero('mage', 3, 'chaos'), 3)
    sheet.ownDice = true
    play(sheet, 3, ({ tile, said }) => {
      const chaos = tile('Invoke Chaos')!
      expect(chaos.choices).toHaveLength(20)
      chaos.choices!.find((c) => c.key === '13')!.use()
      expect(said.at(-1)).toBe('uses Invoke Chaos')
      expect(useAttackTarget().value.smoldering).toBe(true)
    })
  })

  it('Master of Chaos rolls with advantage; Thrive in Chaos rolls twice', () => {
    const sheet = onTurn(hero('mage', 15, 'chaos'), 15)
    const out = invokeChaos(sheet, 15, faces(20, 3, 17, 10, 12))
    expect(out.message).toContain('with advantage, twice')
    expect(out.message).toContain('17 Awakening')
    expect(out.message).toContain('12 Chaos Step')
  })

  it('Force of Will’s Demand Control (Control L3): 1/round on your turn, each option once until all are chosen', () => {
    const sheet = onTurn(hero('mage', 3, 'control'), 3)
    play(sheet, 3, ({ tile }) => {
      const t = tile('Force of Will')!
      expect(t.choices!.map((c) => c.key)).toEqual([
        'insist',
        'affliction:Charged',
        'affliction:Smoldering',
        'affliction:Slowed',
        'no',
        'lose',
      ])
      t.choices!.find((c) => c.key === 'affliction:Slowed')!.use()
      expect(useAttackTarget().value.hampered).toBe(true)
      expect(tile('Force of Will')!.unavailable).toBe('Used this round')
    })
    newRound(sheet, 3)
    play(sheet, 3, ({ tile }) => {
      expect(tile('Force of Will')!.choices!.some((c) => c.key.startsWith('affliction'))).toBe(
        false,
      )
    })
    sheet.turnActive = false
    play(sheet, 3, ({ tile }) =>
      expect(tile('Force of Will')!.unavailable).toBe('Only on your turn'),
    )
  })

  it('I INSIST: the next cantrip costs no action and can’t miss', () => {
    const sheet = onTurn(hero('mage', 3, 'control'), 3)
    const real = Math.random
    play(sheet, 3, ({ tile, spells, said }) => {
      tile('Force of Will')!
        .choices!.find((c) => c.key === 'insist')!
        .use()
      const cantrip = spells.spellAttacks.value.find((a) => a.tier === 0)!
      Math.random = faces(10, 1, 1, 1)
      try {
        cantrip.run()
      } finally {
        Math.random = real
      }
      expect(said.at(-1)).toContain('I INSIST')
      expect(said.at(-1)).not.toMatch(/\bMiss\b/)
    })
    expect(sheet.actionsSpent).toBe(0)
  })

  it('Stretch Time: the next spell takes 1 action less, never below 1', () => {
    const sheet = onTurn(hero('mage', 4, 'control', ['Stretch Time']), 4)
    sheet.mana.current = 10
    const shape = spellshape(sheet, 4, 'Stretch Time')
    expect(shape).toContain('next spell takes 1 action less')
    expect(sheet.actionsSpent).toBe(0)
    play(sheet, 4, ({ spells }) => {
      const cantrip = spells.spellAttacks.value.find((a) => a.tier === 0)!
      cantrip.run()
    })
    expect(sheet.actionsSpent).toBe(1)
  })

  it('Echo Casting: the next tiered single-target spell rolls again for a 2nd target', () => {
    const sheet = onTurn(hero('mage', 4, 'control', ['Echo Casting']), 4)
    sheet.mana.current = 10
    spellshape(sheet, 4, 'Echo Casting', 2)
    play(sheet, 4, ({ spells, said }) => {
      const tiered = spells.spellAttacks.value.find(
        (a) => a.tier > 0 && !a.props.includes('does not miss') && a.why === '',
      )!
      tiered.run()
      expect(said.at(-1)).toContain('Echo Casting, 2nd target (2 mana):')
    })
  })
})
