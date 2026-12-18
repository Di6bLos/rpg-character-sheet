// Adversarial pass: rules the earlier passes got wrong, each checked against the book's page.
import { describe, expect, it } from 'vitest'
import { endTurn, newRound, rage, startTurn } from '../../utils/nimblePlay'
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
