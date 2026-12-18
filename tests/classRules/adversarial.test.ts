// Adversarial pass: rules the earlier passes got wrong, each checked against the book's page.
import { describe, expect, it } from 'vitest'
import {
  actionsLeft,
  canSunder,
  counterCost,
  endTurn,
  newRound,
  rage,
  startTurn,
  stateNeeded,
  usableOffTurn,
} from '../../utils/nimblePlay'
import { faces, hero, onTurn, play } from './kit'

describe('Berserker (Heroes pp. 8–11)', () => {
  it('Enduring Rage (p. 8): while Dying and already Raging, you still Rage at the start of your turn, after Intensifying Fury', () => {
    const sheet = onTurn(hero('berserker', 5), 5)
    rage(sheet, 5, false, faces(4, 2, 2))
    endTurn(sheet, 5)
    sheet.hp = 0
    sheet.dying = true
    sheet.stats.STR = 6
    const said = startTurn(sheet, 5)
    expect(said).toContain('Intensifying Fury')
    expect(said).toContain('Enduring Rage')
    expect(sheet.resource.rolls).toHaveLength(2 + 1 + 2)
  })

  it('own dice (p. 8): the free Intensifying Fury die is not a Rage, so a round without attacking still ends it', () => {
    const sheet = onTurn(hero('berserker', 3), 3)
    sheet.ownDice = true
    play(sheet, 3, ({ actions }) => actions.rage([3]))
    endTurn(sheet, 3)
    newRound(sheet, 3)
    expect(startTurn(sheet, 3)).toContain('Intensifying Fury: roll a free Fury Die')
    play(sheet, 3, ({ actions }) => actions.addFury([2]))
    expect(sheet.resource.rolls).toEqual([3, 2])
    endTurn(sheet, 3)
    expect(sheet.resource.active).toBe(false)
  })

  it('own dice (p. 11): Titan’s Fury is a Rage, so it keeps the Rage going', () => {
    const sheet = onTurn(hero('berserker', 11, 'mountainheart'), 11)
    sheet.ownDice = true
    play(sheet, 11, ({ actions }) => actions.rage([3, 3]))
    endTurn(sheet, 11)
    newRound(sheet, 11)
    startTurn(sheet, 11)
    expect(rage(sheet, 11, true)).toMatch(/enter what you rolled/)
    play(sheet, 11, ({ actions }) => actions.addFury([1, 1]))
    endTurn(sheet, 11)
    expect(sheet.resource.active).toBe(true)
  })

  it('Blood Frenzy (p. 11): used for a kill from its tile, a Fury Die goes to its max', () => {
    const sheet = onTurn(hero('berserker', 3, 'red-mist'), 3)
    sheet.resource.active = true
    sheet.resource.rolls = [1, 3]
    play(sheet, 3, ({ tile, said }) => {
      tile('Blood Frenzy')!.use()
      expect(said.at(-1)).toContain('A Fury Die set to 4')
    })
    expect(sheet.resource.rolls).toEqual([4, 3])
  })
})

describe('The Cheat (Heroes pp. 14–17)', () => {
  it('THAT’S Not What Happened! (p. 15) answers an enemy’s attack, so it works on their turn', () => {
    const text =
      '(1/Safe Rest) Action: After a Distracted enemy attacks you, you may change the Primary Die roll to whatever you like.'
    expect(usableOffTurn(counterCost(text), text)).toBe(true)
    const sheet = onTurn(hero('cheat', 6), 6)
    endTurn(sheet, 6)
    play(sheet, 6, ({ tile }) => expect(tile('THAT’S Not What Happened!')!.unavailable).toBe(''))
  })

  it('Twist the Blade (p. 15) and Low Blow (p. 17) need a Sneak Attack landed this turn', () => {
    const sheet = onTurn(hero('cheat', 5, 'scoundrel'), 5)
    play(sheet, 5, ({ tile }) => {
      expect(tile('Twist the Blade')!.unavailable).toBe('Land a Sneak Attack first')
      expect(tile('Low Blow')!.unavailable).toBe('Land a Sneak Attack first')
    })
    sheet.resource.count = 1
    play(sheet, 5, ({ tile }) => {
      expect(tile('Twist the Blade')!.unavailable).toBe('')
      expect(tile('Low Blow')!.unavailable).toBe('')
    })
    expect(
      stateNeeded(
        { ...sheet, inEncounter: false, resource: { ...sheet.resource, count: 0 } },
        'When you Sneak Attack, you may spend 2 additional actions',
      ),
    ).toBe('')
  })

  it('Sunder Armor (p. 16): medium armor only, heavy with Sunder Armor (Heavy)', () => {
    const medium = hero('cheat', 4, 0, ['Sunder Armor (Medium)'])
    expect(canSunder(medium, 'medium')).toBe(true)
    expect(canSunder(medium, 'heavy')).toBe(false)
    expect(canSunder(medium, 'none')).toBe(false)
    const heavy = hero('cheat', 6, 0, ['Sunder Armor (Medium)', 'Sunder Armor (Heavy)'])
    expect(canSunder(heavy, 'heavy')).toBe(true)
  })

  it('Sunder Armor (p. 16): a sundered heavy-armored target keeps its armor without the Heavy option; the action sunders medium', () => {
    const sheet = onTurn(hero('cheat', 4, 0, ['Sunder Armor (Medium)']), 4)
    play(sheet, 4, ({ actions, tile, said }) => {
      const target = useAttackTarget()
      target.value = { ...target.value, armor: 'heavy', sundered: true }
      expect(actions.attacks.value.find((a) => a.name === 'Dagger')!.armorDmg).toContain('½')
      target.value = { ...target.value, armor: 'medium', sundered: false }
      tile('Sunder Armor (Medium)')!.use()
      expect(target.value.sundered).toBe(true)
      expect(said.at(-1)).toContain('ignore its armor')
      target.value = { ...target.value, armor: 'heavy', sundered: false }
      tile('Sunder Armor (Medium)')!.use()
      expect(target.value.sundered).toBe(false)
    })
  })

  it('“Creative” Accounting (p. 16) steals up to INT actions, not always all of them', () => {
    const sheet = onTurn(hero('cheat', 4, 0, ['“Creative” Accounting']), 4)
    sheet.stats.INT = 3
    play(sheet, 4, ({ tile }) => {
      const t = tile('“Creative” Accounting')!
      expect(t.choices!.map((c) => c.label)).toEqual([
        'Steal 1 action',
        'Steal 2 actions',
        'Steal 3 actions',
      ])
      t.choices![0]!.use()
    })
    expect(actionsLeft(sheet)).toBe(4)
    endTurn(sheet, 4)
    expect(sheet.actionsSpent).toBe(1)
  })
})
