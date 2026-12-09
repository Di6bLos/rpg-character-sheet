import { describe, expect, it } from 'vitest'
import { BESTIARY } from '../data/nimble/bestiary'
import { matchArt, normalise, packName } from '../scripts/monster-art'
import { portraitCredit } from '../utils/monsterArt'

const monsters = BESTIARY.flatMap((f) => f.monsters)
const file = (name: string, n = 1) =>
  `${name.replace(/ /g, '_')}_${String(n).padStart(3, '0')}_CC-BY-SA_Oozejar.png`

describe('monster art matching', () => {
  it('reads the creature from a pack file name', () => {
    expect(packName('Eye_Of_Terror_041_CC-BY-SA_Oozejar.png')).toBe('Eye Of Terror')
    expect(packName('notes.txt')).toBeNull()
  })

  it('ignores case, punctuation, plurals and "X, Giant"', () => {
    expect(normalise('Killer Bees')).toBe(normalise('killer bee'))
    expect(normalise('Ul’vek')).toBe('ulvek')
    expect(normalise('Crab, Giant')).toBe(normalise('Giant Crab'))
  })

  it('matches by name and by the alias table, never a different creature with the same name', () => {
    const matches = matchArt(
      [file('Goblin'), file('Kobold'), file('Purple Worm'), file('Wolf')],
      monsters,
    )
    expect(matches.map((m) => [m.slug, m.art, m.how])).toEqual([
      ['goblin', 'Goblin', 'name'],
      ['great-worm', 'Purple Worm', 'alias'],
    ])
  })
})

describe('portraitCredit', () => {
  it('credits the open-licensed portraits only', () => {
    expect(portraitCredit('/monsters/goblin.webp')).toMatchObject({
      author: 'Oozejar',
      license: 'CC BY-SA 4.0',
    })
    expect(portraitCredit('/monsters/kobold.webp')).toBeNull()
    expect(portraitCredit(null)).toBeNull()
  })
})
