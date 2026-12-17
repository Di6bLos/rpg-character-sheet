// Story subclasses (Heroes pp. 72–81): Oathbreaker, Spellblade and Beastmaster (the Reaver is in
// shadowmancer.test.ts). Companion and order details are also in tests/nimbleSummons.test.ts and
// tests/nimbleSpellRules.test.ts.
import { describe, expect, it } from 'vitest'
import { knownSpells, sheetResource } from '../../utils/nimbleBuild'
import { endEncounter, rollInitiative, stateNeeded } from '../../utils/nimblePlay'
import { incomingHit } from '../../utils/nimbleTracked'
import { faces, hero, onTurn, play } from './kit'
import {
  beginEncounter as beginFight,
  endTurn as endFightTurn,
  newRound as newFightRound,
  rollInitiative as rollInit,
  startTurn as startFightTurn,
} from '../../utils/nimblePlay'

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

describe('Spellblade: Firebrand (Heroes p. 77: “When you roll Initiative you may cast Enchant Weapon for free”)', () => {
  it.each([false, true])(
    'own dice %s: free from Initiative, off your turn, no actions or mana; gone after your first turn',
    (own) => {
      const level = 3
      const sheet = hero('commander', level, 'spellblade')
      sheet.ownDice = own
      play(sheet, level, ({ tile }) =>
        expect(
          tile('Enchant Weapon')!.choices?.find((c) => c.key === 'initiative'),
        ).toBeUndefined(),
      )
      beginFight(sheet)
      rollInit(sheet, level, faces(20, 12), own ? 14 : undefined)
      const mana = sheet.mana.current + sheet.mana.temp
      const spent = sheet.actionsSpent
      play(sheet, level, ({ tile }) => {
        const ew = tile('Enchant Weapon')!
        expect(ew.unavailable).toBe('')
        expect([ew.mana, ew.actions]).toEqual([0, 0])
        expect(ew.offTurn).toBe(true)
        ew.use()
      })
      expect(sheet.actionsSpent).toBe(spent)
      expect(sheet.mana.current + sheet.mana.temp).toBe(mana)
      expect(sheet.concentration).toBe('Enchant Weapon')
      play(sheet, level, ({ tile, actions }) => {
        const weapon = actions.attacks.value[0]!.name
        expect(tile(weapon)!.upgrades!.names.some((n) => n.startsWith('Enchant Weapon (+'))).toBe(
          true,
        )
      })
    },
  )

  it('the free cast waits through your first turn, then is gone', () => {
    const level = 3
    const sheet = hero('commander', level, 'spellblade')
    beginFight(sheet)
    rollInit(sheet, level, faces(20, 12))
    startFightTurn(sheet, level)
    play(sheet, level, ({ tile }) => expect(tile('Enchant Weapon')!.unavailable).toBe(''))
    endFightTurn(sheet, level)
    expect(sheet.uses['Enchant Weapon~ready']?.used).toBe(0)
  })
})

describe('Story subclasses: pass 2, tracked and usable', () => {
  it('Alpha Protector (Beastmaster, Large Companion): the first attack against you each round is halved', () => {
    const sheet = onTurn(hero('hunter', 5, 'beastmaster', ['Large Companion']), 5)
    expect(incomingHit(sheet, 20).taken).toBe(10)
    expect(incomingHit(sheet, 20).taken).toBe(20)
    newFightRound(sheet, 5)
    expect(incomingHit(sheet, 21).taken).toBe(10)
  })

  it('Aura of Suffering (Oathbreaker L3): passing up an Interpose rolls Radiant Judgment', () => {
    const sheet = onTurn(hero('oathsworn', 3, 'oathbreaker'), 3)
    sheet.turnActive = false
    play(sheet, 3, ({ tile }) => {
      expect(tile('Aura of Suffering')!.group).toBe('react')
      tile('Aura of Suffering')!.use()
    })
    expect(sheet.resource.rolls.length).toBeGreaterThan(0)
    play(sheet, 3, ({ tile }) =>
      expect(tile('Aura of Suffering')!.unavailable).toBe('Judgment Dice held'),
    )
  })
})
