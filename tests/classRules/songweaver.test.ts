// Songweaver (Heroes pp. 54–59): each mechanical claim of the class, checked against the app's rules.
import { describe, expect, it } from 'vitest'
import { spellByName } from '../../data/nimble/spells'
import { spellDamage } from '../../utils/nimbleSpellDamage'
import { abilityCounters, endEncounter, fieldRest, rollInitiative } from '../../utils/nimblePlay'
import { faces, hero, onTurn, play } from './kit'

const inspiration = (sheet: ReturnType<typeof hero>, level: number) =>
  abilityCounters(sheet, level).find((e) => e.ability.name === 'Songweaver’s Inspiration')!
    .counters[0]!
const mockery = spellByName('Vicious Mockery')!

describe('Songweaver: class features', () => {
  it.each([2, 9, 20])('level %i: mana (INT×3)+LVL', (level) => {
    const sheet = hero('songweaver', level)
    expect(sheet.mana.max).toBe(sheet.stats.INT * 3 + level)
  })

  it('Songweaver’s Inspiration: 2×WIL per Safe Rest, a free reaction', () => {
    const sheet = hero('songweaver', 1)
    const c = inspiration(sheet, 1)
    expect([c.max, c.cost]).toEqual([2 * sheet.stats.WIL, undefined])
  })

  it('Heroic Ballad: +2 max Inspiration', () => {
    const sheet = hero('songweaver', 4, 0, ['Heroic Ballad'])
    expect(inspiration(sheet, 4).max).toBe(2 * sheet.stats.WIL + 2)
  })

  it('Quick Wit (L3): Initiative gives back 2 spent uses, lost after combat', () => {
    const sheet = hero('songweaver', 3)
    const c = inspiration(sheet, 3)
    sheet.uses[c.id] = { used: 3 }
    sheet.inEncounter = true
    rollInitiative(sheet, 3, faces(20, 10))
    expect(inspiration(sheet, 3).used).toBe(1)
    endEncounter(sheet, 3)
    expect(inspiration(sheet, 3).used).toBe(3)
  })

  it.each([
    [1, '1d4+'],
    [5, '1d4+'],
  ])('level %i: Vicious Mockery is %s INT, +2 every 5 levels', (level, start) => {
    const sheet = hero('songweaver', level)
    const d = spellDamage(sheet, level, mockery, 0)!
    expect(d.dice).toBe(`${start}${sheet.stats.INT + 2 * Math.floor(level / 5)}`)
  })

  it('Song of Rest (L2): Field Rest reminds that Hit Dice spenders heal +WIL', () => {
    const sheet = hero('songweaver', 2)
    sheet.hp = 1
    expect(fieldRest(sheet, { dice: 1, camp: true })).toContain(
      `Song of Rest (1/day): anyone who spends Hit Dice heals ${sheet.stats.WIL} more`,
    )
  })
})

describe('Songweaver: Snark', () => {
  it('Words Like Swords (L15): Vicious Mockery is 1d6+INT+WIL (+High Levels)', () => {
    const sheet = hero('songweaver', 15, 'snark')
    const d = spellDamage(sheet, 15, mockery, 0)!
    expect(d.dice).toBe(`1d6+${sheet.stats.INT + sheet.stats.WIL + 6}`)
  })

  it('Opportunistic Snark (L3): Vicious Mockery as a reaction, double damage', () => {
    const sheet = onTurn(hero('songweaver', 3, 'snark'), 3)
    play(sheet, 3, ({ spells }) => {
      const s = spells.tiers.value
        .flatMap((t) => t.spells)
        .find((x) => x.name === 'Vicious Mockery')!
      expect(s.alts.some((a) => a.key === 'reaction')).toBe(true)
    })
  })
})

describe('Songweaver: Courage', () => {
  it.each([
    [3, 'Inspiring Presence'],
    [7, 'Unfailing Courage'],
    [11, 'Fire in my Bones'],
  ])('level %i: using Inspiration says what %s adds', (level, name) => {
    const sheet = onTurn(hero('songweaver', level, 'courage'), level)
    play(sheet, level, ({ tile, said }) => {
      tile('Songweaver’s Inspiration')!.use()
      expect(said.join(' ')).toContain(name)
    })
  })

  it('Chorus of Champions (L15): 1/encounter, everyone gains 1 action', () => {
    const sheet = onTurn(hero('songweaver', 15, 'courage'), 15)
    sheet.actionsSpent = 2
    play(sheet, 15, ({ tile }) => tile('Chorus of Champions')!.use())
    expect(sheet.actionsSpent).toBe(1)
  })
})
