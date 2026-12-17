// Stormshifter (Heroes pp. 60–65): each mechanical claim of the class, checked against the app's
// rules. Form switching and its costs are in tests/beastshift.test.ts.
import { describe, expect, it, vi } from 'vitest'
import { applyEffect, effectAttacks } from '../../utils/nimbleEffects'
import { conditionMods, statusStats } from '../../utils/nimbleConditions'
import { abilityCounters, afterAttack, armorNow, endEncounter } from '../../utils/nimblePlay'
import { faces, hero, onTurn, play } from './kit'

const charges = (sheet: ReturnType<typeof hero>, level: number) =>
  abilityCounters(sheet, level).find((e) => e.ability.name.startsWith('Beastshift'))!.counters[0]!
    .max

describe('Stormshifter: Beastshift', () => {
  it.each([
    ['sky-storm', 1, 0],
    ['sky-storm', 6, 1],
    ['sky-storm', 9, 2],
    ['sky-storm', 12, 3],
    ['fang-claw', 15, 5],
  ])('%s level %i: DEX + %i Beastshift charges per Safe Rest', (sub, level, extra) => {
    const sheet = hero('stormshifter', level, sub)
    expect(charges(sheet, level)).toBe(sheet.stats.DEX + extra)
  })

  it.each([2, 11, 20])('level %i: mana (WIL×3)+LVL', (level) => {
    const sheet = hero('stormshifter', level)
    expect(sheet.mana.max).toBe(sheet.stats.WIL * 3 + level)
  })

  it('Fearsome Beast: DEX+LVL temp HP and Gore 1d6+LVL', () => {
    const sheet = onTurn(hero('stormshifter', 5), 5)
    applyEffect(sheet, 5, 'Fearsome Beast')
    expect(sheet.tempHp).toBe(sheet.stats.DEX + 5)
    expect(effectAttacks(sheet, 5).find((a) => a.name === 'Gore')!.dmg).toBe('1d6+5')
  })

  it('Beast of the Pack: +DEX speed; Thunderfang 1d4+LVL, +1d4 lightning per crit this combat', () => {
    const sheet = onTurn(hero('stormshifter', 5), 5)
    const speed = Number(sheet.speed)
    applyEffect(sheet, 5, 'Beast of the Pack')
    expect(conditionMods(sheet).speed).toBe(speed + sheet.stats.DEX)
    play(sheet, 5, ({ actions }) => {
      const fang = () => actions.attacks.value.find((a) => a.name === 'Thunderfang')!
      expect(fang().dmg).toBe('1d4+5')
      vi.spyOn(Math, 'random').mockReturnValueOnce(0.99).mockReturnValue(0.1)
      fang().roll()
      vi.restoreAllMocks()
    })
    expect(effectAttacks(sheet, 5).find((a) => a.name === 'Thunderfang')!.onHit).toEqual([
      '1d4 lightning',
    ])
    endEncounter(sheet, 5)
    expect(sheet.uses['Thunderfang~stacks@encounter']?.used).toBe(0)
  })

  it('Beast of Nightmares: speed 2; Sting 1d4+3×LVL, 4×LVL on a crit', () => {
    const sheet = onTurn(hero('stormshifter', 5), 5)
    applyEffect(sheet, 5, 'Beast of Nightmares')
    expect(conditionMods(sheet).speed).toBe(2)
    expect(effectAttacks(sheet, 5).find((a) => a.name === 'Sting')!.dmg).toBe('1d4+15')
  })

  it('Archdruid (L20): 1/encounter', () => {
    const sheet = hero('stormshifter', 20)
    const c = abilityCounters(sheet, 20).find((e) => e.ability.name === 'Archdruid')!
    expect(c.counters[0]!.label).toBe('per encounter')
  })
})

describe('Stormshifter: Sky & Storm', () => {
  it('Primordial Force (L11): a lightning spell for 2+ mana adds WIL damage', () => {
    const sheet = onTurn(hero('stormshifter', 11, 'sky-storm'), 11)
    play(sheet, 11, ({ spells, said }) => {
      const s = spells.tiers.value
        .flatMap((t) => t.spells)
        .find((x) => x.school === 'lightning' && x.tier >= 2)!
      spells.cast(s)
      expect(said.join(' ')).toContain('Primordial Force')
    })
  })

  it('Master of Storm (L15): Ride the Lightning for 0 mana once per Safe Rest', () => {
    const sheet = onTurn(hero('stormshifter', 15, 'sky-storm'), 15)
    play(sheet, 15, ({ spells }) => {
      const s = spells.tiers.value
        .flatMap((t) => t.spells)
        .find((x) => x.name === 'Ride the Lightning')
      expect(s?.alts.some((a) => /Master of Storm/.test(a.label))).toBe(true)
    })
  })
})

describe('Stormshifter: Fang & Claw', () => {
  it('Unleash the Beast (L7): a miss can crit, 1/encounter', () => {
    const sheet = onTurn(hero('stormshifter', 7, 'fang-claw'), 7)
    expect(
      afterAttack(sheet, 7, { melee: true, miss: true, crit: false, quarry: false }),
    ).toContain('Unleash the Beast')
  })
})

describe('Stormshifter: pass 2, tracked and usable', () => {
  it.each([
    ['Earthwalker', 'armor', 2],
    ['Fleet Footed', 'speed', 2],
    ['Winged', 'fly', 0],
  ])('Chimeric Boon %s on a Direbeast form adds its %s', (boon, what, n) => {
    const sheet = onTurn(hero('stormshifter', 6, 0, [boon]), 6)
    applyEffect(sheet, 6, 'Beast of the Pack')
    const armor = armorNow(sheet, 6).value
    const speed = conditionMods(sheet).speed!
    play(sheet, 6, ({ tile }) => {
      const t = tile('Chimeric Boon')!
      expect(t.unavailable).toBe('')
      t.choices!.find((c) => c.key === boon)!.use()
      expect(tile('Chimeric Boon')!.unavailable).toBe(`${boon} taken`)
    })
    if (what === 'armor') expect(armorNow(sheet, 6).value).toBe(armor + n)
    if (what === 'speed') expect(conditionMods(sheet).speed).toBe(speed + n)
    if (what === 'fly') expect(statusStats(sheet).fly).toBe('speed')
  })

  it('Supercharge: Thunderfang takes up to WIL mana for +1d8 lightning each', () => {
    const sheet = onTurn(hero('stormshifter', 5), 5)
    sheet.mana.current = 5
    applyEffect(sheet, 5, 'Beast of the Pack')
    const real = Math.random
    play(sheet, 5, ({ tile, actions, said }) => {
      const t = tile('Thunderfang')!
      expect(t.amount!.max).toBe(Math.min(sheet.stats.WIL, 5))
      t.amount!.set(1)
      Math.random = faces(4, 3, 2)
      try {
        actions.attacks.value.find((a) => a.name === 'Thunderfang')!.roll()
      } finally {
        Math.random = real
      }
      expect(said.at(-1)).toMatch(/\+\d+ lightning/)
      expect(said.at(-1)).toContain('Supercharge: spent 1 mana')
    })
    expect(sheet.mana.current).toBe(4)
  })

  it('Thunderfang: a kill adds +1d4 lightning until combat ends', () => {
    const sheet = onTurn(hero('stormshifter', 5), 5)
    applyEffect(sheet, 5, 'Beast of the Pack')
    play(sheet, 5, ({ tile }) => tile('Thunderfang: a kill')!.use())
    expect(effectAttacks(sheet, 5).find((a) => a.name === 'Thunderfang')!.onHit).toEqual([
      '1d4 lightning',
    ])
  })

  it('Stormborn (2) (L13): a Beastshift charge makes the next Wind spell deal its max', () => {
    const sheet = onTurn(hero('stormshifter', 13, 'sky-storm'), 13)
    play(sheet, 13, ({ tile, spells, said }) => {
      tile('Stormborn: max Wind damage')!.use()
      const wind = spells.spellAttacks.value.find((a) => a.spell.school === 'wind' && a.why === '')!
      wind.run()
      expect(said.at(-1)).toContain('Stormborn: the max, no roll')
    })
  })
})
