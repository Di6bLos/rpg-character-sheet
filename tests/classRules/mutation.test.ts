// Tests the sixth class pass's mutation run asked for: each pins a rule the suite ran but never
// checked, so a small change to it (a number, a comparison, a dropped line) went unnoticed.
import { describe, expect, it } from 'vitest'
import {
  abilityCounters,
  fieldRest,
  hitDiceLeft,
  hitDiceToHp,
  operateInvention,
  resourceOnAttack,
  rollInitiative,
  saveEdge,
  takeDamage,
} from '../../utils/nimblePlay'
import type { NimbleSheet } from '../../types/sheets'
import { weaponAttack } from '../../utils/nimbleBuild'
import { MAX_HEAL_KEY, takeMaxHeal } from '../../utils/nimbleClassRules'
import { conditionMods } from '../../utils/nimbleConditions'
import { addSummon, commandMinions } from '../../utils/nimbleSummons'
import { incomingHit, MOCKERY_ROLL, rhapsodyWhy } from '../../utils/nimbleTracked'
import { faces, hero, onTurn, play } from './kit'

describe('Berserker (Mountainheart): Unbreakable spares only the last Wound (Heroes p. 11)', () => {
  // "(1/encounter) While Raging, if you would suffer your last Wound ..., you don't."
  it('a Wound that isn’t the last is taken and leaves Unbreakable unspent', () => {
    const sheet = onTurn(hero('berserker', 7, 'mountainheart'), 7)
    sheet.resource.active = true
    sheet.hp = 0
    sheet.dying = true
    takeDamage(sheet, 3, 7)
    expect(sheet.wounds).toBe(2)
    const unbreakable = abilityCounters(sheet, 7).find((e) => e.ability.name === 'Unbreakable')!
    expect(unbreakable.counters[0]!.used).toBe(0)
  })

  it('the last Wound is the one it stops', () => {
    const sheet = onTurn(hero('berserker', 7, 'mountainheart'), 7)
    sheet.resource.active = true
    sheet.hp = 0
    sheet.dying = true
    sheet.wounds = sheet.woundsMax - 1
    takeDamage(sheet, 3, 7)
    expect(sheet.wounds).toBe(sheet.woundsMax - 1)
  })
})

describe('Zephyr (Way of Pain): Bring the Pain halves crits only (Heroes p. 71)', () => {
  it('an ordinary hit deals its full damage', () => {
    const sheet = onTurn(hero('zephyr', 3, 'pain'), 3)
    const hp = sheet.hp
    takeDamage(sheet, 8, 3)
    expect(sheet.hp).toBe(hp - 8)
  })
})

describe('Zephyr: Enduring Soul’s Hit Dice expire before new ones (Heroes p. 70)', () => {
  // "These Hit Dice expire at the end of combat if unused": a second Initiative never stacks them.
  it('rolling Initiative again replaces the unused ones', () => {
    const sheet = hero('zephyr', 4, 0, ['Enduring Soul'])
    const before = hitDiceLeft(sheet)
    sheet.inEncounter = true
    rollInitiative(sheet, 4, faces(20, 15))
    const first = hitDiceLeft(sheet) - before
    expect(first).toBeGreaterThan(0)
    rollInitiative(sheet, 4, faces(20, 15))
    expect(hitDiceLeft(sheet)).toBe(before + first)
  })
})

describe('Zephyr: Unyielding Resolve’s advantage is on STR saves only (Heroes p. 69)', () => {
  it('STR saves while Dying have it; DEX saves don’t', () => {
    const sheet = hero('zephyr', 17)
    sheet.hp = 0
    sheet.dying = true
    expect(saveEdge(sheet, 'STR')).toBe('Unyielding Resolve')
    expect(saveEdge(sheet, 'DEX')).toBe('')
  })
})

describe('Commander: I Can Do This ALL DAY! spends every Hit Die it needs (Heroes p. 22)', () => {
  it('the last Hit Die is rolled too', () => {
    const sheet = hero('commander', 5)
    sheet.hitDiceUsed = sheet.hitDice - 1
    const { total } = hitDiceToHp(sheet, faces(sheet.hitDie, 4))
    expect(total).toBe(4)
    expect(hitDiceLeft(sheet)).toBe(0)
    expect(sheet.hp).toBe(4)
  })
})

describe('Berserker (Mountainheart): Mountainous Tenacity, 1 Wound per 10 HP (Heroes p. 11)', () => {
  it('a Field Rest healing 30+ HP offers N Wounds for 10×N of that HP', () => {
    const sheet = hero('berserker', 3, 'mountainheart')
    sheet.hp = 1
    sheet.wounds = 3
    const said = fieldRest(sheet, { dice: 3, camp: true })
    const [, wounds, hp] = /heal up to (\d) Wounds instead of (\d+) of that HP/.exec(said)!
    expect(Number(hp)).toBe(Number(wounds) * 10)
  })
})

describe('Cheat (Scoundrel): Escape Plan spends one use (Heroes p. 17)', () => {
  it('a fall it stops takes 1 of its uses', () => {
    const sheet = onTurn(hero('cheat', 11, 'scoundrel'), 11)
    takeDamage(sheet, sheet.hp + 10, 11)
    const plan = abilityCounters(sheet, 11).find((e) => e.ability.name === 'Escape Plan')!
    expect(plan.counters[0]!.used).toBe(1)
  })
})

describe('A hero with no class resource adds nothing from one to an attack', () => {
  it('a Mage’s weapon attack: no extra damage', () => {
    const sheet = hero('mage', 5)
    const roll = { dice: [4], total: 4, miss: false, crit: false } as unknown as Parameters<
      typeof resourceOnAttack
    >[3]
    expect(resourceOnAttack(sheet, 5, { name: 'Staff', melee: true, props: '' }, roll, 0)).toEqual({
      extra: 0,
      note: '',
    })
  })
})

describe('Artificer: the Manabolt Cannon rolls a d12 (Artificer p. 6)', () => {
  it('its die can land on 12', () => {
    const sheet = hero('artificer', 3, 0, ['Manabolt Cannon'])
    sheet.resource.count = 2
    const rolls = [0.2, 0.999]
    const said = operateInvention(sheet, 3, 'Manabolt Cannon', 1, () => rolls.shift() ?? 0.2)
    expect(said).toMatch(/\bd12 12\b/)
  })
})

describe('Weapon attacks through the sheet', () => {
  const real = Math.random
  const attack = (sheet: NimbleSheet, level: number, weapon: string, rng: () => number) =>
    play(sheet, level, ({ actions, said }) => {
      Math.random = rng
      try {
        actions.attacks.value.find((a) => a.name === weapon)!.roll()
      } finally {
        Math.random = real
      }
      return said.at(-1) ?? ''
    })

  // Rage (Heroes p. 9): "Add it to every STR attack you make." A miss deals nothing.
  it('Berserker: a hit adds the Fury Dice; a miss adds nothing', () => {
    const sheet = onTurn(hero('berserker', 3), 3)
    sheet.resource.active = true
    sheet.resource.count = 1
    sheet.resource.rolls = [3]
    expect(attack(sheet, 3, 'Battleaxe', faces(10, 6))).toContain(
      `Battleaxe: ${6 + sheet.stats.STR + 3} damage (incl. 3 fury)`,
    )
    sheet.rushed = 0
    expect(attack(sheet, 3, 'Battleaxe', faces(10, 1))).toMatch(/miss/)
    expect(attack(sheet, 3, 'Battleaxe', faces(10, 1))).not.toContain('fury')
  })

  // Pain Sharpens the Mind (Zephyr, Way of Pain L11, Heroes p. 71): the first attack each turn.
  it('Zephyr (Pain): Bloodied, the first attack each turn has advantage, the second doesn’t', () => {
    const sheet = onTurn(hero('zephyr', 11, 'pain'), 11)
    sheet.hp = Math.floor(sheet.hpMax / 2)
    expect(attack(sheet, 11, 'Staff', faces(8, 5))).toContain('Pain Sharpens the Mind')
    expect(attack(sheet, 11, 'Staff', faces(8, 5))).not.toContain('Pain Sharpens the Mind')
  })
})

describe('Hunter: Pinning Shot’s escape DC is 10+WIL (Heroes p. 28)', () => {
  it('says the DC from the hero’s WIL', () => {
    const sheet = onTurn(hero('hunter', 4, 0, ['Pinning Shot']), 4)
    sheet.resource.count = 3
    sheet.stats.WIL = 2
    play(sheet, 4, ({ tile, said }) => {
      tile('Pinning Shot')!.use()
      expect(said.at(-1)).toContain('DC 12')
    })
  })
})

describe('A cast says what it cost (Core p. 14)', () => {
  it('Heal: “Cast Heal · 1 mana.” and the mana is spent', () => {
    const sheet = onTurn(hero('shepherd', 3), 3)
    const mana = sheet.mana.current
    play(sheet, 3, ({ spells, said }) => {
      spells.cast(spells.tiers.value.flatMap((t) => t.spells).find((s) => s.name === 'Heal')!)
      expect(said.at(-1)).toMatch(/^Cast Heal · 1 mana\./)
    })
    expect(sheet.mana.current).toBe(mana - 1)
  })
})

describe('Weapons: only melee attacks take a class’s melee bonus (Core p. 34)', () => {
  it('a Shortbow ignores a +5 melee bonus: its die + DEX', () => {
    const stats = { STR: 1, DEX: 3, INT: 0, WIL: 0 }
    expect(weaponAttack('Shortbow', stats, [], 5)?.dmg).toBe('1d6+3')
  })
})

describe('Conditions: Invisible gives one step of advantage (Core p. 11)', () => {
  it('+1 advantage, not more', () => {
    const sheet = hero('cheat', 3)
    sheet.conditions = ['Invisible']
    expect(conditionMods(sheet).advantage).toBe(1)
  })
})

describe('Songweaver: Rhapsody of the Normal needs a 4+ on the Mockery die (Heroes p. 58)', () => {
  it('a 3 isn’t enough; a 4 is', () => {
    const sheet = hero('songweaver', 3, 0, ['Rhapsody of the Normal'])
    sheet.uses[MOCKERY_ROLL] = { used: 3 }
    expect(rhapsodyWhy(sheet, 1)).toBe('Needs a 4+ on the Mockery die')
    sheet.uses[MOCKERY_ROLL] = { used: 4 }
    expect(rhapsodyWhy(sheet, 1)).not.toBe('Needs a 4+ on the Mockery die')
  })
})

describe('A hit of 0 is no damage (Warding Bond, Alpha Protector)', () => {
  it('nothing taken', () => {
    expect(incomingHit(hero('oathsworn', 3), 0).taken).toBe(0)
  })
})

describe('Shepherd: Powerful Healer’s max heal is spent once (Heroes p. 53)', () => {
  it('armed for one heal, then gone', () => {
    const sheet = hero('shepherd', 11)
    sheet.uses[MAX_HEAL_KEY] = { used: 1 }
    expect(takeMaxHeal(sheet)).toBe(true)
    expect(takeMaxHeal(sheet)).toBe(false)
  })
})

describe('Shadowmancer: a minion misses only on a 1 (Heroes p. 44)', () => {
  it('a 2 on its die still hits', () => {
    const sheet = onTurn(hero('shadowmancer', 3), 3)
    addSummon(sheet, 3, 'shadow-minion', { ignoreCap: true })
    expect(commandMinions(sheet, 3, faces(12, 2))).not.toMatch(/\bmiss/i)
  })
})
