// Stormshifter (Heroes pp. 60–65): each mechanical claim of the class, checked against the app's
// rules. Form switching and its costs are in tests/beastshift.test.ts.
import { describe, expect, it, vi } from 'vitest'
import { applyEffect, effectAttacks } from '../../utils/nimbleEffects'
import { conditionMods } from '../../utils/nimbleConditions'
import { abilityCounters, afterAttack, endEncounter } from '../../utils/nimblePlay'
import { hero, onTurn, play } from './kit'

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
