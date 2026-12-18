// Oathsworn (Heroes pp. 36–41): each mechanical claim of the class, checked against the app's rules.
import { describe, expect, it, vi } from 'vitest'
import { applyNimbleLevel, sheetResource } from '../../utils/nimbleBuild'
import { pickLevel } from '../helpers/nimble'
import { wornArmor } from '../../utils/nimbleWornArmor'
import {
  abilityCounters,
  attackBonus,
  gainWounds,
  rollInitiative,
  rollJudgment,
  takeDamage,
} from '../../utils/nimblePlay'
import { faces, hero, onTurn, play } from './kit'
import { incomingHit } from '../../utils/nimbleTracked'
import { nimbleAllyCode, parseAllyEffect, receiveNimbleAlly } from '../../utils/allyEffects'

const g = globalThis as unknown as Record<string, () => { value: Record<string, unknown> }>
const useAttackTarget = () => g.useAttackTarget!()

describe('Oathsworn: Radiant Judgment', () => {
  it.each([
    [1, 'vengeance', 2, 6],
    [1, 'refuge', 2, 6],
    [3, 'refuge', 2, 8],
    [3, 'vengeance', 3, 8],
    [5, 'refuge', 2, 10],
    [8, 'refuge', 2, 12],
    [10, 'refuge', 2, 20],
    [14, 'refuge', 3, 20],
    [14, 'vengeance', 4, 20],
  ])('level %i %s: %id%i', (level, sub, roll, die) => {
    const r = sheetResource(hero('oathsworn', level, sub), level)!
    expect([r.roll, r.die]).toEqual([roll, die])
  })

  it('rolled when attacked with none held, added to the next melee hit and spent hit or miss', () => {
    const sheet = onTurn(hero('oathsworn', 1), 1)
    rollJudgment(sheet, 1, faces(6, 4, 5))
    expect(sheet.resource.rolls).toEqual([4, 5])
    expect(rollJudgment(sheet, 1, faces(6, 1, 1))).toBe('')
    play(sheet, 1, ({ actions }) => {
      expect(actions.attacks.value.find((a) => a.name === 'Mace')!.dmg).toContain('+9')
      vi.spyOn(Math, 'random').mockReturnValue(0.01)
      actions.attacks.value.find((a) => a.name === 'Mace')!.roll()
      vi.restoreAllMocks()
    })
    expect(sheet.resource.rolls).toEqual([])
  })

  it('Reliable Justice: Judgment Dice with advantage', () => {
    const sheet = hero('oathsworn', 3, 0, ['Reliable Justice'])
    expect(sheetResource(sheet, 3)!.advantage).toBe(true)
  })

  it('Unending Judgment (L18): +5 melee damage with no Judgment Dice', () => {
    const sheet = hero('oathsworn', 18)
    expect(attackBonus(sheet, 18, { melee: true }, 0).flat).toBe(5)
    expect(attackBonus(sheet, 18, { melee: true }, 3).flat).toBe(0)
  })
})

describe('Oathsworn: class features', () => {
  it.each([1, 9, 20])('level %i: Lay on Hands is 5×LVL per Safe Rest', (level) => {
    const sheet = hero('oathsworn', level)
    const c = abilityCounters(sheet, level).find((e) => e.ability.name === 'Lay on Hands')!
    expect(c.counters[0]!.max).toBe(5 * level)
  })

  it.each([
    [2, 1],
    [4, 2],
    [6, 3],
    [8, 4],
    [10, 5],
    [13, 6],
    [17, 7],
  ])('level %i: tier %i spells; mana WIL+LVL', (level, tier) => {
    const sheet = hero('oathsworn', level)
    expect(sheet.spells.tier).toBe(tier)
    expect(sheet.mana.max).toBe(sheet.stats.WIL + level)
  })

  it('Zealot (L2): spend mana up to the highest tier for +5 radiant each', () => {
    const sheet = onTurn(hero('oathsworn', 4), 4)
    play(sheet, 4, ({ actions }) => {
      actions.setZealot(5)
      expect(actions.zealot.value).toBe(2)
      expect(actions.attacks.value.find((a) => a.name === 'Mace')!.dmg).toContain('+10')
    })
  })

  it('My Life, for My Friends (L4): Interpose is free; Glorious Paragon (L20): Defend with it', () => {
    const at4 = onTurn(hero('oathsworn', 4), 4)
    play(at4, 4, ({ actions }) =>
      expect(actions.reactions.value.find((r) => r.name === 'Interpose')!.free).toBe(true),
    )
    const at20 = onTurn(hero('oathsworn', 20), 20)
    play(at20, 20, ({ actions }) => {
      actions.toggleReaction('Interpose')
      expect(actions.reactions.value.find((r) => r.name === 'Defend')!.free).toBe(true)
    })
  })

  it('Well Armored: Interpose gives STR temp HP', () => {
    const sheet = onTurn(hero('oathsworn', 4, 0, ['Well Armored']), 4)
    play(sheet, 4, ({ actions }) => actions.toggleReaction('Interpose'))
    expect(sheet.tempHp).toBe(sheet.stats.STR)
  })

  it('Unstoppable Protector: +1 speed', () => {
    const sheet = hero('oathsworn', 2)
    const picks = pickLevel(sheet, 3, 'refuge')
    const key = Object.keys(picks).find((k) => k.includes('sacred-decree'))!
    const speed = Number(sheet.speed)
    applyNimbleLevel(sheet, 3, {
      hpGain: 5,
      statBumps: {},
      subclassSlug: 'refuge',
      picks: { ...picks, [key]: ['Unstoppable Protector'] },
    })
    expect(Number(sheet.speed)).toBe(speed + 1)
  })

  it('Stand Fast, Friends!: Initiative reminds to grant allies STR+WIL temp HP', () => {
    const sheet = hero('oathsworn', 3, 0, ['Stand Fast, Friends!'])
    sheet.inEncounter = true
    expect(rollInitiative(sheet, 3, faces(20, 10))).toContain('Stand Fast, Friends!')
  })
})

describe('Oathsworn: Vengeance', () => {
  it('Avenger (L7): Wounds set that many Judgment Dice to their max', () => {
    const sheet = onTurn(hero('oathsworn', 7, 'vengeance'), 7)
    sheet.resource.rolls = [2, 3, 1]
    gainWounds(sheet, 2, 7)
    expect(sheet.resource.rolls).toEqual([10, 3, 10])
  })

  it('Unerring Judgment (L11): +1 to the primary die while holding Judgment Dice', () => {
    const sheet = onTurn(hero('oathsworn', 11, 'vengeance'), 11)
    sheet.resource.rolls = [2]
    play(sheet, 11, ({ actions, said }) => {
      vi.spyOn(Math, 'random').mockReturnValue(0.7)
      actions.attacks.value.find((a) => a.name === 'Mace')!.roll()
      vi.restoreAllMocks()
      expect(said.at(-1)).toContain('critical')
    })
  })

  it('Maximum Judgment (L15): attacked, a Judgment Die is set to its max', () => {
    const sheet = onTurn(hero('oathsworn', 15, 'vengeance'), 15)
    rollJudgment(sheet, 15, faces(20, 3, 4, 5, 6))
    expect(sheet.resource.rolls).toContain(20)
  })
})

describe('Oathsworn: Refuge', () => {
  it('Aura of Refuge (L3): a worn shield gains +WIL armor', () => {
    const vengeance = hero('oathsworn', 3, 'vengeance')
    const refuge = hero('oathsworn', 3, 'refuge')
    expect(refuge.ac).toBe(vengeance.ac + refuge.stats.WIL)
    expect(wornArmor(refuge, 3).parts.join(' ')).toContain('Aura of Refuge')
  })

  it('Face Me, Foul Creature! (L7): Interposing Taunts the attacker', () => {
    const sheet = onTurn(hero('oathsworn', 7, 'refuge'), 7)
    play(sheet, 7, ({ actions, said }) => {
      actions.toggleReaction('Interpose')
      expect(said.join(' ')).toContain('Face Me, Foul Creature!')
    })
  })

  it('Glorious Reprieve (L11): you stay at 1 HP and gain 1 Wound', () => {
    const sheet = onTurn(hero('oathsworn', 11, 'refuge'), 11)
    takeDamage(sheet, sheet.hp + 10, 11)
    expect([sheet.hp, sheet.wounds, sheet.dying]).toEqual([1, 1, false])
  })

  it('Divine Grace (L15): Interposing reminds you that you are resistant', () => {
    const sheet = onTurn(hero('oathsworn', 15, 'refuge'), 15)
    play(sheet, 15, ({ actions, said }) => {
      actions.toggleReaction('Interpose')
      expect(said.join(' ')).toContain('Divine Grace')
    })
  })
})

describe('Oathsworn: pass 2, tracked and usable', () => {
  it('Blessed Aim: Zealot mana put into it lowers the target’s armor a step instead of +5 radiant', () => {
    const sheet = onTurn(hero('oathsworn', 5), 5)
    sheet.mana.current = 5
    play(sheet, 5, ({ tile, actions }) => {
      useAttackTarget().value = { ...useAttackTarget().value, armor: 'heavy' }
      const melee = actions.attacks.value.find((a) => a.melee)!
      tile(melee.name)!
        .grips!.find((g) => g.key === 'aim')!
        .toggle()
      expect(actions.blessedAim.value).toBe(1)
      const card = actions.attacks.value.find((a) => a.melee)!
      expect(card.aimed).toBe(1)
      expect(card.armorDmg).not.toMatch(/^½/)
      expect(card.dmg).not.toContain('+5')
    })
  })

  it('Shining Mandate: needs held Judgment Dice; rolls one for the ally you pick, 1/round', () => {
    const sheet = onTurn(hero('oathsworn', 4, 0, ['Shining Mandate']), 4)
    play(sheet, 4, ({ tile }) =>
      expect(tile('Shining Mandate')!.unavailable).toBe('Hold Judgment Dice first'),
    )
    sheet.resource.rolls = [3, 4]
    play(sheet, 4, ({ tile, said }) => {
      expect(tile('Shining Mandate')!.group).toBe('react')
      tile('Shining Mandate')!.use()
      expect(said.at(-1)).toMatch(/Shining Mandate: rolled \d+ \(d\d+\)/)
      expect(tile('Shining Mandate')!.unavailable).toBe('Used this round')
    })
  })

  it('Courage!: dropping to 0 HP sets you to 1 HP instead, 1/encounter', () => {
    const sheet = onTurn(hero('oathsworn', 4, 'vengeance', ['Courage!']), 4)
    takeDamage(sheet, sheet.hp + 3, 4)
    expect(sheet.hp).toBe(1)
    takeDamage(sheet, 5, 4)
    expect(sheet.hp).toBe(0)
  })

  it('Divine Grace (Refuge L15): a hit taken while Interposing is halved', () => {
    const sheet = onTurn(hero('oathsworn', 15, 'refuge'), 15)
    sheet.turnActive = false
    play(sheet, 15, ({ actions }) => actions.toggleReaction('Interpose'))
    const hp = sheet.hp
    const hit = incomingHit(sheet, 20)
    expect(hit.taken).toBe(10)
    expect(hit.note).toContain('Divine Grace')
    expect(incomingHit(sheet, 20).taken).toBe(20)
    expect(sheet.hp).toBe(hp)
  })

  it('Lay on Hands: heals you or an ally for the points spent', () => {
    const sheet = onTurn(hero('oathsworn', 4), 4)
    sheet.hp = 1
    play(sheet, 4, ({ tile }) => {
      const loh = tile('Lay on Hands')!
      loh.amount!.set(5)
      tile('Lay on Hands')!
        .choices!.find((c) => c.key === 'self')!
        .use()
    })
    expect(sheet.hp).toBe(6)
  })

  it('Torment (Oathbreaker L7): Lay on Hands heals you ×2, allies ½, or adds to your next hit past armor', () => {
    const sheet = onTurn(hero('oathsworn', 7, 'oathbreaker'), 7)
    sheet.hp = 1
    const real = Math.random
    play(sheet, 7, ({ tile, actions, said }) => {
      tile('Lay on Hands')!.amount!.set(4)
      const picks = tile('Lay on Hands')!.choices!
      expect(picks.map((c) => c.key)).toEqual(['self', 'ally', 'harm'])
      picks[0]!.use()
      expect(sheet.hp).toBe(9)
      tile('Lay on Hands')!.amount!.set(3)
      tile('Lay on Hands')!
        .choices!.find((c) => c.key === 'harm')!
        .use()
      useAttackTarget().value = { ...useAttackTarget().value, armor: 'heavy' }
      Math.random = faces(8, 6, 2)
      try {
        actions.attacks.value.find((a) => a.melee)!.roll()
      } finally {
        Math.random = real
      }
      expect(said.at(-1)).toContain('(+3 Torment, ignoring armor)')
    })
  })
})

describe('Oathsworn: pass 3, effects on allies', () => {
  const give = (sheet: ReturnType<typeof hero>, name: string, value?: number) =>
    receiveNimbleAlly(sheet, parseAllyEffect(nimbleAllyCode(name, value))!, 'Wren')

  it('Courage! on an ally: their fall to 0 HP leaves them at 1 HP, once', () => {
    const ally = hero('berserker', 4)
    give(ally, 'Courage')
    takeDamage(ally, ally.hp + 5, 4)
    expect(ally.hp).toBe(1)
    takeDamage(ally, 5, 4)
    expect(ally.hp).toBe(0)
  })

  it('Shining Mandate on an ally: their next attack adds the Judgment Die, then it is spent', () => {
    const ally = onTurn(hero('berserker', 4), 4)
    give(ally, 'Shining Mandate', 8)
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    play(ally, 4, ({ actions, said }) => {
      actions.attacks.value[0]!.roll()
      expect(said.at(-1)).toContain('Shining Mandate')
    })
    expect(ally.allyEffects).toEqual([])
    vi.restoreAllMocks()
  })
})
