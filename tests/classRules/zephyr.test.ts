// Zephyr (Heroes pp. 66–71): each mechanical claim of the class, checked against the app's rules.
import { describe, expect, it } from 'vitest'
import { conditionMods } from '../../utils/nimbleConditions'
import { sheetResource } from '../../utils/nimbleBuild'
import { wornArmor } from '../../utils/nimbleWornArmor'
import {
  attackBonus,
  gainWounds,
  noteMiss,
  rollInitiative,
  takeDamage,
  turnActions,
} from '../../utils/nimblePlay'
import { faces, hero, onTurn, play, type Actions } from './kit'

const unarmed = (a: Actions) => a.attacks.value.find((x) => x.name === 'Unarmed Strike')!

describe('Zephyr: defence and movement', () => {
  it('Iron Defense: DEX+STR unarmored; doubled from L13 (Iron Defense (2))', () => {
    const at1 = hero('zephyr', 1)
    expect(at1.ac).toBe(at1.stats.DEX + at1.stats.STR)
    const at13 = hero('zephyr', 13)
    expect(at13.ac).toBe(2 * (at13.stats.DEX + at13.stats.STR))
    expect(wornArmor(at13, 13).parts.join(' ')).toContain('×2 Iron Defense')
  })

  it('Swift Feet: +2 speed and +LVL Initiative (L2), +2 more speed (L9)', () => {
    const base = Number(hero('zephyr', 1).speed)
    expect(Number(hero('zephyr', 2).speed)).toBe(base + 2)
    expect(Number(hero('zephyr', 9).speed)).toBe(base + 4)
    const at1 = hero('zephyr', 1)
    const sheet = hero('zephyr', 9)
    expect(sheet.initMod - sheet.stats.DEX).toBe(at1.initMod - at1.stats.DEX + 9)
  })

  it('Swift Feet only while unarmored: worn armor takes the speed and Initiative away', () => {
    const sheet = hero('zephyr', 9)
    sheet.inventory.push({ name: 'Cheap Hides', qty: '1', worn: true })
    expect(conditionMods(sheet).speed).toBe(Number(sheet.speed) - 4)
    sheet.inEncounter = true
    rollInitiative(sheet, 9, faces(20, 5))
    expect(sheet.initiative).toBe(5 + sheet.initMod - 9)
  })
})

describe('Zephyr: Bursts of Speed', () => {
  it('DEX Bursts on Initiative, +1 at L20 (Windborne)', () => {
    for (const level of [2, 20]) {
      const sheet = hero('zephyr', level)
      sheet.inEncounter = true
      rollInitiative(sheet, level, faces(20, 10))
      expect(sheet.resource.count).toBe(sheet.stats.DEX + (level === 20 ? 1 : 0))
    }
  })

  it('Kinetic Momentum (L3): a Burst for every Wound, even one Unyielding Resolve ignores', () => {
    const sheet = onTurn(hero('zephyr', 4), 4)
    const n = sheet.resource.count
    gainWounds(sheet, 2, 4)
    expect(sheet.resource.count).toBe(n + 2)
    expect(sheet.wounds).toBe(1)
  })

  it('Swiftstrike: a free attack that ignores Rushed', () => {
    const sheet = onTurn(hero('zephyr', 2), 2)
    sheet.resource.count = 2
    sheet.rushed = 2
    sheet.attacks.push({ name: 'Staff', dmg: '1d6+2', props: '', melee: true })
    play(sheet, 2, ({ actions }) => {
      actions.useMove('Swiftstrike')
      expect(actions.prepaid.value).toBe(1)
      expect(actions.attacks.value.find((a) => a.name === 'Staff')!.rushed).toBe(0)
    })
  })
})

describe('Zephyr: offence and toughness', () => {
  it('Swift Fists: unarmed strikes 1d4+STR, no Rushed disadvantage', () => {
    const sheet = onTurn(hero('zephyr', 1), 1)
    sheet.rushed = 2
    play(sheet, 1, ({ actions }) => {
      const fist = unarmed(actions)
      expect(fist.dmg).toBe(`1d4+${sheet.stats.STR}`)
      expect(fist.rushed).toBe(0)
    })
  })

  it('Reverberating Strikes (L5): +LVL to melee damage', () => {
    const sheet = onTurn(hero('zephyr', 5), 5)
    play(sheet, 5, ({ actions }) => expect(unarmed(actions).dmg).toBe(`1d4+${sheet.stats.STR + 5}`))
  })

  it.each([
    [4, 1],
    [10, 2],
    [17, 3],
  ])('Unyielding Resolve: level %i ignores the first %i Wounds each encounter', (level, n) => {
    const sheet = onTurn(hero('zephyr', level), level)
    gainWounds(sheet, n + 1, level)
    expect(sheet.wounds).toBe(1)
  })

  it('Windborne (L20): 4 actions, 2 while Dying', () => {
    const sheet = hero('zephyr', 20)
    expect(turnActions(sheet)).toBe(4)
    sheet.dying = true
    expect(turnActions(sheet)).toBe(2)
  })

  it('Kinetic Barrage: each miss adds a cumulative +STR to damage this encounter', () => {
    const sheet = onTurn(hero('zephyr', 4, 0, ['Kinetic Barrage']), 4)
    noteMiss(sheet)
    noteMiss(sheet)
    expect(attackBonus(sheet, 4, { melee: true }, 0).flat).toBe(2 * sheet.stats.STR)
  })

  it('Enduring Soul: Hit Dice equal to the first turn’s actions', () => {
    const sheet = hero('zephyr', 4, 0, ['Enduring Soul'])
    const before = sheet.hitDice - sheet.hitDiceUsed
    sheet.inEncounter = true
    rollInitiative(sheet, 4, faces(20, 15))
    expect(sheet.hitDice - sheet.hitDiceUsed).toBe(before + turnActions(sheet) - sheet.actionsSpent)
  })
})

describe('Zephyr: Way of Pain and Way of Flame', () => {
  it('Bring the Pain (L3): a crit against you deals half', () => {
    const sheet = onTurn(hero('zephyr', 3, 'pain'), 3)
    const hp = sheet.hp
    takeDamage(sheet, 8, 3, true)
    expect(sheet.hp).toBe(hp - 4)
  })

  it('Pain Sharpens the Mind (L11): Bloodied, the first attack each turn has advantage', () => {
    const sheet = onTurn(hero('zephyr', 11, 'pain'), 11)
    sheet.hp = Math.floor(sheet.hpMax / 2)
    play(sheet, 11, ({ actions }) => expect(unarmed(actions).advantage).toBe(1))
  })

  it('Exploding Soul (L3): a Wound deals STR+Wounds to those nearby', () => {
    const sheet = onTurn(hero('zephyr', 3, 'flame'), 3)
    expect(gainWounds(sheet, 1, 3)).toContain(`deal ${sheet.stats.STR + 1} damage`)
  })

  it('Chain Reaction (L11), doubled by Burning Soul (L15): STR+Wounds fire on a crit', () => {
    const sheet = onTurn(hero('zephyr', 15, 'flame'), 15)
    play(sheet, 15, ({ actions, said }) => {
      const fist = unarmed(actions)
      const rnd = Math.random
      let i = 0
      Math.random = () => (i++ === 0 ? 0.99 : 0.1)
      fist.roll()
      Math.random = rnd
      expect(said.at(-1)).toContain(`${(sheet.stats.STR + sheet.wounds) * 2} fire damage`)
    })
  })

  it('a hand-made sheet without the class keeps its resource', () => {
    expect(sheetResource(hero('zephyr', 2), 2)!.name).toBe('Bursts of Speed')
  })
})
