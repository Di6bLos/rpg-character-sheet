// Shepherd (Heroes pp. 48–53): each mechanical claim of the class, checked against the app's rules.
import { describe, expect, it, vi } from 'vitest'
import { summonById } from '../../data/nimble/summons'
import { abilityRoll } from '../../utils/nimbleEffects'
import { summonStats } from '../../utils/nimbleSummons'
import { abilityCounters, endEncounter, rollInitiative, takeDamage } from '../../utils/nimblePlay'
import { faces, hero, onTurn, play } from './kit'

const spirit = summonById('lifebinding-spirit')!
const searing = (sheet: ReturnType<typeof hero>) =>
  abilityCounters(sheet, 20).find((e) => e.ability.name === 'Searing Light')!.counters[0]!

describe('Shepherd: class features', () => {
  it.each([2, 9, 20])('level %i: mana (WIL×3)+LVL', (level) => {
    const sheet = hero('shepherd', level)
    expect(sheet.mana.max).toBe(sheet.stats.WIL * 3 + level)
  })

  it.each([
    [2, 1],
    [4, 2],
    [10, 5],
    [18, 9],
  ])('level %i: tier %i', (level, tier) => {
    expect(hero('shepherd', level).spells.tier).toBe(tier)
  })

  it('Searing Light: WIL uses per Safe Rest, WIL d8 heal or harm', () => {
    const sheet = hero('shepherd', 1)
    expect(searing(sheet).max).toBe(sheet.stats.WIL)
    expect(abilityRoll(sheet, 'Searing Light', faces(8, 5), 0, undefined, 'healing')).toContain(
      `${5 * sheet.stats.WIL} HP healed`,
    )
  })

  it('Light Bearer: Initiative gives back a Searing Light, lost if unspent', () => {
    const sheet = hero('shepherd', 5, 0, ['Light Bearer'])
    sheet.uses[searing(sheet).id] = { used: 2 }
    sheet.inEncounter = true
    rollInitiative(sheet, 5, faces(20, 10))
    expect(searing(sheet).used).toBe(1)
    endEncounter(sheet, 5)
    expect(searing(sheet).used).toBe(2)
  })

  it('Lifebinding Spirit: 1d6+WIL at Reach 4; Hasty +4 Reach; Twilight Sage (L20) doubles its dice', () => {
    const plain = summonStats(hero('shepherd', 2), 2, spirit)
    expect([plain.reach, plain.die, plain.diceMult]).toEqual([4, 6, 1])
    expect(summonStats(hero('shepherd', 5, 0, ['Hasty Companion']), 5, spirit).reach).toBe(8)
    expect(summonStats(hero('shepherd', 20), 20, spirit).diceMult).toBe(2)
  })

  it('Empowered Companion: +1 tier for free and a d20 cap', () => {
    const st = summonStats(hero('shepherd', 5, 0, ['Empowered Companion']), 5, spirit)
    expect([st.bonusTier, st.maxDie]).toEqual([1, 20])
  })

  it('Revitalizing Blessing (L17): a healing die of 6+ lets the target recover a Wound', () => {
    const sheet = hero('shepherd', 17)
    expect(abilityRoll(sheet, 'Searing Light', faces(8, 7), 0, undefined, 'healing')).toContain(
      'Revitalizing Blessing',
    )
  })
})

describe('Shepherd: Mercy', () => {
  it('Merciful Healing (L3): Searing Light heals a Dying creature for twice as much', () => {
    const sheet = hero('shepherd', 3, 'mercy')
    expect(abilityRoll(sheet, 'Searing Light', faces(8, 5), 0, undefined, 'healing')).toContain(
      `${10 * sheet.stats.WIL} HP healed`,
    )
    expect(abilityRoll(sheet, 'Searing Light', faces(8, 5), 0, undefined, 'damage')).toContain(
      `${5 * sheet.stats.WIL} radiant damage`,
    )
  })

  it('Powerful Healer (L11): WIL uses per Safe Rest', () => {
    const sheet = hero('shepherd', 11, 'mercy')
    const c = abilityCounters(sheet, 11).find((e) => e.ability.name === 'Powerful Healer')!
    expect(c.counters[0]!.max).toBe(sheet.stats.WIL)
  })

  it('Empowered Conduit (L15): Initiative gives back a Searing Light', () => {
    const sheet = hero('shepherd', 15, 'mercy')
    sheet.uses[searing(sheet).id] = { used: 1 }
    sheet.inEncounter = true
    rollInitiative(sheet, 15, faces(20, 10))
    expect(searing(sheet).used).toBe(0)
  })
})

describe('Shepherd: Malice', () => {
  it('Soul Reaper (L3): harming with Searing Light names a 2nd target', () => {
    const sheet = hero('shepherd', 3, 'malice')
    expect(abilityRoll(sheet, 'Searing Light', faces(8, 5), 0, undefined, 'damage')).toContain(
      'Soul Reaper',
    )
  })

  it('Veilwalker’s Blessing (L7): at 0 HP it puts you back at 1 HP, without the Wound', () => {
    const sheet = onTurn(hero('shepherd', 7, 'malice'), 7)
    takeDamage(sheet, sheet.hp + 5, 7)
    expect([sheet.hp, sheet.wounds]).toEqual([0, 1])
    play(sheet, 7, ({ tile }) => tile('Veilwalker’s Blessing')!.use())
    expect([sheet.hp, sheet.wounds, sheet.dying]).toEqual([1, 0, false])
  })

  it('Deathbringer’s Touch (L11): the first melee attack each round on a Bloodied target crits', () => {
    const sheet = onTurn(hero('shepherd', 11, 'malice'), 11)
    play(sheet, 11, ({ actions, said }) => {
      useAttackTarget().value.bloodied = true
      vi.spyOn(Math, 'random').mockReturnValue(0.2)
      actions.attacks.value.find((a) => a.name === 'Mace')!.roll()
      expect(said.at(-1)).toContain('critical')
      actions.attacks.value.find((a) => a.name === 'Mace')!.roll()
      vi.restoreAllMocks()
      expect(said.at(-1)).not.toContain('critical')
    })
    expect(summonStats(sheet, 11, spirit).damageStat).toBe('STR')
  })

  it('Conduit of Death (L15): Veilwalker’s Blessing recharges on Initiative', () => {
    const sheet = hero('shepherd', 15, 'malice')
    const vb = () =>
      abilityCounters(sheet, 15).find((e) => e.ability.name === 'Veilwalker’s Blessing')!
        .counters[0]!
    sheet.uses[vb().id] = { used: 1 }
    sheet.inEncounter = true
    rollInitiative(sheet, 15, faces(20, 10))
    expect(vb().used).toBe(0)
  })
})
