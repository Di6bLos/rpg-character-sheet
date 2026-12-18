// Rules every class shares: outside combat there are no turns, so nothing spends actions and
// no per-turn limit sticks with no turn to refill it (Core p. 15; "outside combat anything can
// be rolled").
import { describe, expect, it } from 'vitest'
import {
  abilityCounters,
  actionsLeft,
  castSpell,
  payCost,
  spendResourceMove,
  turnActions,
} from '../../utils/nimblePlay'
import { hero, onTurn, play } from './kit'
import { nimbleAllyCode, parseAllyEffect, receiveNimbleAlly } from '../../utils/allyEffects'
import { allyRerolls, optimistic } from '../../utils/nimbleAllyEffects'

describe('outside combat', () => {
  it('a multi-action spell takes effect at once and spends nothing', () => {
    const sheet = hero('mage', 9)
    expect(castSpell(sheet, 'Fiery Embrace', 2, 9)).toContain('Concentrating')
    castSpell(sheet, 'Fiery Embrace', 2, 9)
    expect(sheet.casting.actions).toBe(0)
    expect(actionsLeft(sheet)).toBe(turnActions(sheet))
  })

  it('an ability that costs actions spends none', () => {
    const sheet = hero('berserker', 4, 0, ['Whirlwind'])
    expect(payCost(sheet, { actions: 2 })).toBe(' Spent 2 actions.')
    expect(sheet.actionsSpent).toBe(0)
  })

  it('board spells and abilities stay ready however many are used', () => {
    const sheet = hero('mage', 5)
    play(sheet, 5, ({ spells }) => {
      for (let i = 0; i < 4; i++) {
        const s = spells.tiers.value.flatMap((t) => t.spells).find((x) => x.tier === 1)!
        expect(s.noActions).toBe(false)
        spells.cast(s)
      }
    })
    expect(sheet.actionsSpent).toBe(0)
  })

  it('a per-turn limit does not stick', () => {
    const sheet = hero('cheat', 2)
    const counter = () =>
      abilityCounters(sheet, 2).find((e) => e.ability.name === 'Cheat')!.counters[0]!
    sheet.uses[counter().id] = { used: 1 }
    expect(counter().used).toBe(0)
    onTurn(sheet, 2)
    sheet.uses[counter().id] = { used: 1 }
    expect(counter().used).toBe(1)
  })

  it('a Zephyr maneuver can be used again', () => {
    const sheet = hero('zephyr', 3)
    sheet.resource.count = 3
    const move = 'Windstep'
    expect(spendResourceMove(sheet, 3, move)).toMatch(/spent 1/)
    expect(spendResourceMove(sheet, 3, move)).toMatch(/spent 1/)
  })
})

describe('Gnome: Optimistic, given to an ally', () => {
  it('the ally may reroll any single die; the gnome can give it again once healed to max HP', () => {
    const gnome = hero('cheat', 3)
    gnome.ancestrySlug = 'gnome'
    expect(optimistic(gnome)).toEqual({ why: '' })
    gnome.uses['Optimistic~used'] = { used: 1 }
    expect(optimistic(gnome)?.why).toBe('Used until healed to max HP')
    const ally = hero('berserker', 3)
    receiveNimbleAlly(ally, parseAllyEffect(nimbleAllyCode('Optimistic'))!, 'Pip')
    expect(allyRerolls(ally, 'skill').map((e) => e.from)).toEqual(['Pip'])
  })
})
