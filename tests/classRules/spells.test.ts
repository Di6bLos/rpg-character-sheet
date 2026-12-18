// Spells across every class's schools (Core pp. 18–33, Heroes): reaction spells sit in Reactions
// and work off your turn; active spell effects show under "Upgraded by" on what they change.
import { describe, expect, it } from 'vitest'
import { SPELLS } from '../../data/nimble/spells'
import { addCondition } from '../../utils/nimbleConditions'
import { applyCastEffect } from '../../utils/nimbleEffects'
import { startTurn } from '../../utils/nimblePlay'
import { hero, onTurn, play } from './kit'
import { nimbleAllyEffect, receiveNimbleAlly } from '../../utils/allyEffects'

/** A Mage who knows every school and spell, with mana to spare, waiting for their turn. */
function allSpells(level = 18) {
  const sheet = onTurn(hero('mage', level), level)
  sheet.spells.schools = ['fire', 'ice', 'lightning', 'wind', 'radiant', 'necrotic']
  sheet.spells.learned = SPELLS.map((s) => s.name)
  sheet.spells.tier = 9
  sheet.mana = { current: 80, max: 80, temp: 0 }
  return sheet
}

const REACTION_SPELLS = SPELLS.filter((s) => /\bReaction\b/.test(s.desc)).map((s) => s.name)

describe('Spells: reaction spells are reactions', () => {
  it('there are reaction spells to check', () => {
    expect(REACTION_SPELLS).toEqual(
      expect.arrayContaining([
        'Barrier of Wind',
        'Shield of Justice',
        'Dread Visage',
        'Frost Shield',
      ]),
    )
  })

  it.each(REACTION_SPELLS)('%s: in Reactions, usable off your turn (Ready now)', (name) => {
    const sheet = allSpells()
    sheet.turnActive = false
    play(sheet, 18, ({ tile }) => {
      const t = tile(name)!
      expect(t.group).toBe('react')
      expect(t.offTurn).toBe(true)
      expect(t.unavailable).toBe('')
      if (SPELLS.find((s) => s.name === name)!.desc.includes('Upcast:'))
        expect(t.upcast).toBeTruthy()
    })
  })

  it('Opportunistic Snark (Songweaver Snark): Vicious Mockery cast as a reaction from Reactions', () => {
    const sheet = onTurn(hero('songweaver', 5, 'snark'), 5)
    sheet.turnActive = false
    play(sheet, 5, ({ tile, said }) => {
      const t = tile('Opportunistic Snark')!
      expect(t.group).toBe('react')
      expect(t.offTurn).toBe(true)
      expect(t.unavailable).toBe('')
      t.use()
      expect(said.at(-1)).toContain('as a reaction (Opportunistic Snark)')
    })
    expect(sheet.reactionsUsed).toContain('Opportunistic Snark')
  })
})

describe('Spells: active effects under Upgraded by', () => {
  it('Enchant Weapon shows on every weapon tile while it lasts', () => {
    const sheet = allSpells()
    applyCastEffect(sheet, 18, 'Enchant Weapon')
    sheet.concentration = 'Enchant Weapon'
    play(sheet, 18, ({ tile, actions }) => {
      for (const w of actions.attacks.value)
        expect(tile(w.name)!.upgrades!.names.some((n) => n.startsWith('Enchant Weapon (+'))).toBe(
          true,
        )
    })
  })

  it.each([
    ['True Strike', 'Staff', 'True Strike (advantage)'],
    ['Electrocharge', 'Defend', 'Electrocharge (+5 armor)'],
    ['Electrocharge', 'Move', 'Electrocharge (2× speed)'],
    ['Flying', 'Move', 'Fly (fly 12)'],
    ['Warded', 'Defend', 'Warding Bond (half damage)'],
  ])('%s shows on the %s tile, and goes when it ends', (status, on, label) => {
    const sheet = allSpells()
    addCondition(sheet, status)
    play(sheet, 18, ({ tile }) => expect(tile(on)!.upgrades?.names).toContain(label))
    sheet.conditions = []
    play(sheet, 18, ({ tile }) => expect(tile(on)!.upgrades?.names ?? []).not.toContain(label))
  })

  it('True Strike also shows on attack spells', () => {
    const sheet = allSpells()
    addCondition(sheet, 'True Strike')
    play(sheet, 18, ({ tile }) =>
      expect(tile('Flame Dart')!.upgrades?.names).toContain('True Strike (advantage)'),
    )
  })
})

describe('Spells: reaction effects that last', () => {
  it.each(['Flame Barrier', 'Barrier of Wind', 'Dread Visage'])(
    '%s stays on you until your next turn and shows under Defend meanwhile',
    (name) => {
      const sheet = allSpells()
      sheet.turnActive = false
      play(sheet, 18, ({ tile }) => tile(name)!.use())
      expect(sheet.effects.map((e) => e.source)).toContain(name)
      play(sheet, 18, ({ tile }) =>
        expect(tile('Defend')!.upgrades?.names.some((n) => n.startsWith(name))).toBe(true),
      )
      startTurn(sheet, 18)
      expect(sheet.effects.map((e) => e.source)).not.toContain(name)
    },
  )
})

describe('Spells: lasting effects you trigger later', () => {
  it('Shadow Trap: while you concentrate, the next creature adjacent takes 3d12 (Small: Restrained)', () => {
    const sheet = allSpells()
    sheet.concentration = 'Shadow Trap'
    sheet.turnActive = false
    play(sheet, 18, ({ tile, said }) => {
      const t = tile('Shadow Trap: sprung')!
      expect(t.group).toBe('react')
      t.choices!.find((c) => c.key === 'small')!.use()
      expect(said.at(-1)).toMatch(/takes \d+ damage \(3d12\)/)
      expect(tile('Shadow Trap: sprung')!.unavailable).toBe('Already sprung')
    })
  })
})

describe('Spells: pass 3, effects on allies', () => {
  it('Alacrity: the ally the caster picks gains the extra action on their own sheet', () => {
    const fx = nimbleAllyEffect('Alacrity')!
    expect(fx).toMatchObject({ name: 'Action', value: 1 })
    const ally = hero('berserker', 3)
    ally.inEncounter = true
    receiveNimbleAlly(ally, fx, 'Iriel')
    expect(ally.actionsSpent).toBe(-1)
  })
})
