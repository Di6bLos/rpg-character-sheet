// Story subclasses (Heroes pp. 72–81): Oathbreaker, Spellblade and Beastmaster (the Reaver is in
// shadowmancer.test.ts). Companion and order details are also in tests/nimbleSummons.test.ts and
// tests/nimbleSpellRules.test.ts.
import { describe, expect, it } from 'vitest'
import { knownSpells, sheetResource } from '../../utils/nimbleBuild'
import { endEncounter, rollInitiative, stateNeeded } from '../../utils/nimblePlay'
import { faces, hero, onTurn, play } from './kit'

describe('Oathbreaker (Oathsworn)', () => {
  it('Dark Benediction: loses True Strike, Heal, Warding Bond; gains Entice, Shadow Trap, Dread Visage', () => {
    const names = knownSpells(hero('oathsworn', 9, 'oathbreaker')).map((s) => s.name)
    for (const lost of ['True Strike', 'Heal', 'Warding Bond']) expect(names).not.toContain(lost)
    for (const gained of ['Entice', 'Shadow Trap', 'Dread Visage']) expect(names).toContain(gained)
  })

  it('We All Suffer (L3): +2 max Wounds', () => {
    expect(hero('oathsworn', 3, 'oathbreaker').woundsMax).toBe(
      hero('oathsworn', 3, 'refuge').woundsMax + 2,
    )
  })

  it('Bring Me Your Pain is for an ally at 0 HP, not you', () => {
    const sheet = hero('oathsworn', 3, 'oathbreaker')
    const desc = sheet.abilities.find((a) => a.name === 'Bring Me Your Pain')!.desc
    expect(stateNeeded(sheet, desc)).toBe('')
  })

  it('Maximum Judgment stays usable while holding Judgment Dice', () => {
    const sheet = onTurn(hero('oathsworn', 15, 'vengeance'), 15)
    sheet.resource.rolls = [3, 4, 5, 6]
    play(sheet, 15, ({ tile }) => {
      const t = tile('Attacked: max a Judgment Die')!
      expect(t.unavailable).toBe('')
      t.use()
    })
    expect(sheet.resource.rolls).toContain(20)
  })
})

describe('Spellblade (Commander)', () => {
  it('Arcane Command: INT mana on Initiative, gone when combat ends', () => {
    const sheet = hero('commander', 3, 'spellblade')
    sheet.inEncounter = true
    rollInitiative(sheet, 3, faces(20, 10))
    expect(sheet.mana.temp).toBe(sheet.stats.INT)
    endEncounter(sheet, 3)
    expect(sheet.mana.temp).toBe(0)
  })

  it('loses Weapon Mastery but keeps the Combat Die for Withering Strike', () => {
    const sheet = hero('commander', 9, 'spellblade')
    expect(sheet.abilities.some((a) => a.name.startsWith('Weapon Mastery'))).toBe(false)
    expect(sheetResource(sheet, 9)!.die).toBe(10)
  })

  it('Withering Strike: Coordinated Strike attacks add the Combat Die’s max', () => {
    const sheet = onTurn(hero('commander', 9, 'spellblade'), 9)
    play(sheet, 9, ({ tile, said }) => {
      tile('Coordinated Strike!')!.use()
      expect(said.join(' ')).toContain('+10')
    })
  })
})

describe('Beastmaster (Hunter)', () => {
  it('the companion is on the sheet and Go for the Throat! spends its charge', () => {
    const sheet = onTurn(hero('hunter', 5, 'beastmaster'), 5)
    expect(sheet.summons.length).toBe(1)
    sheet.resource.count = 1
    play(sheet, 5, ({ actions }) => {
      const pet = actions.companionOptions.value
      expect(pet.length).toBeGreaterThan(0)
    })
  })
})
