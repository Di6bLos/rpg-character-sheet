// Shepherd (Heroes pp. 48–53): each mechanical claim of the class, checked against the app's rules.
import { describe, expect, it, vi } from 'vitest'
import { summonById } from '../../data/nimble/summons'
import { abilityRoll } from '../../utils/nimbleEffects'
import { addSummon, summonStats } from '../../utils/nimbleSummons'
import { abilityCounters, endEncounter, rollInitiative, takeDamage } from '../../utils/nimblePlay'
import { faces, hero, onTurn, play } from './kit'

const g = globalThis as unknown as Record<string, () => { value: Record<string, unknown> }>
const useAttackTarget = () => g.useAttackTarget!()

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

describe('Shepherd: pass 2, tracked and usable', () => {
  const withSpirit = (level: number, sub: string | number = 0, extra: string[] = []) => {
    const sheet = onTurn(hero('shepherd', level, sub, extra), level)
    addSummon(sheet, level, 'lifebinding-spirit', { tier: 2 })
    return sheet
  }

  it('Assist Me, My Friend!: the first melee attack each round can add the spirit’s damage', () => {
    const sheet = withSpirit(4, 0, ['Assist Me, My Friend!'])
    const real = Math.random
    play(sheet, 4, ({ tile, actions, said }) => {
      const melee = actions.attacks.value.find((a) => a.melee)!
      const grip = tile(melee.name)!.grips!.find((g) => g.key === 'assist')!
      grip.toggle()
      Math.random = faces(6, 4, 3)
      try {
        actions.attacks.value.find((a) => a.melee)!.roll()
      } finally {
        Math.random = real
      }
      expect(said.at(-1)).toMatch(/\+\d+ spirit/)
      expect(tile(melee.name)!.grips!.some((g) => g.key === 'assist')).toBe(false)
    })
  })

  it('Guiding Spirit: a spirit roll of 6+ makes the target glow, giving the next attack advantage', () => {
    const sheet = withSpirit(4, 0, ['Guiding Spirit'])
    const real = Math.random
    play(sheet, 4, ({ tile, actions }) => {
      Math.random = faces(20, 15)
      try {
        tile(`${sheet.summons[0]!.name} attacks`)!.use()
      } finally {
        Math.random = real
      }
      expect(useAttackTarget().value.glowing).toBe(true)
      expect(actions.attacks.value[0]!.advantage).toBeGreaterThanOrEqual(1)
    })
  })

  it('Powerful Healer (Mercy L11): its use makes the next healing roll its max', () => {
    const sheet = onTurn(hero('shepherd', 11, 'mercy'), 11)
    play(sheet, 11, ({ tile }) => tile('Powerful Healer')!.use())
    const said = abilityRoll(sheet, 'Searing Light', faces(8, 1), 0, { armor: 'none' }, 'healing')
    expect(said).toContain(`${sheet.stats.WIL * 8 * 2}`)
    expect(said).toContain('Powerful Healer: the max')
  })

  it('Conduit of Light (Mercy L7): after you heal, 1 Searing Light echoes it to another target', () => {
    const sheet = onTurn(hero('shepherd', 7, 'mercy'), 7)
    play(sheet, 7, ({ tile }) => expect(tile('Conduit of Light')!.unavailable).toBe('Heal first'))
    abilityRoll(sheet, 'Searing Light', faces(8, 4), 0, { armor: 'none' }, 'healing')
    play(sheet, 7, ({ tile, said }) => {
      const c = tile('Conduit of Light')!
      expect(c.unavailable).toBe('')
      c.choices!.find((x) => x.key === 'harm')!.use()
      expect(said.at(-1)).toMatch(/takes \d+ radiant, ignoring armor/)
      expect(tile('Conduit of Light')!.unavailable).toBe('Heal first')
    })
  })

  it('Vengeful Spirit: the spirit becomes a vortex for its heals left; it pulses once per turn', () => {
    const sheet = withSpirit(4, 0, ['Vengeful Spirit'])
    const heals = sheet.summons[0]!.charges!
    play(sheet, 4, ({ tile }) => tile('Vengeful Spirit')!.use())
    expect(sheet.summons.some((x) => x.def === 'lifebinding-spirit')).toBe(false)
    play(sheet, 4, ({ tile, said }) => {
      tile('Vengeful Spirit: vortex')!.use()
      expect(said.at(-1)).toMatch(/Vengeful Spirit: \d+ radiant to every enemy within 3 spaces/)
      expect(tile('Vengeful Spirit: vortex')!.unavailable).toBe('Done this turn')
    })
    expect(sheet.uses['Vengeful Spirit~rounds@encounter']!.used).toBe(heals - 1)
  })
})
