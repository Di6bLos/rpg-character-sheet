import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BESTIARY } from '../data/nimble/bestiary'
import { CAIRN_BESTIARY, CAIRN_SOURCE_REF } from '../data/nimble/bestiaryCairn'
import { MONSTER_TABLE } from '../data/nimble/monsters'
import { matchArt, normalise, packName } from '../scripts/monster-art'
import { bestiaryPortraitPath, bestiaryRows } from '../utils/bestiary'
import { findDice } from '../utils/dice'
import { portraitCredit } from '../utils/monsterArt'

const cairn = CAIRN_BESTIARY.flatMap((f) => f.monsters)
const official = BESTIARY.flatMap((f) => f.monsters)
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

  it('matches the converted monsters by name, and none of the GM’s Guide ones', () => {
    const files = [file('Wolf'), file('Cobblehounds'), file('Goblin')]
    expect(matchArt(files, cairn).map((m) => [m.slug, m.art])).toEqual([
      ['cairn-cobblehound', 'Cobblehounds'],
      ['cairn-wolf', 'Wolf'],
    ])
  })
})

describe('Cairn bestiary (converted)', () => {
  const rows = bestiaryRows(CAIRN_BESTIARY, () => true)

  it('adds one monster per illustration the GM’s Guide lacks, with no clashing names', () => {
    expect(cairn).toHaveLength(123)
    const names = new Set(official.map((m) => normalise(m.name)))
    expect(cairn.filter((m) => names.has(normalise(m.name)))).toEqual([])
    expect(new Set(cairn.map((m) => m.slug)).size).toBe(cairn.length)
  })

  it.each(cairn.map((m) => [m.name, m] as const))('%s has a full Nimble stat block', (_, m) => {
    expect(m.slug).toMatch(/^cairn-[a-z0-9-]+$/)
    expect(MONSTER_TABLE.some((r) => r.level === m.level)).toBe(true)
    expect(m.hp).toBeGreaterThan(0)
    expect(m.lore).toBeTruthy()
    expect(m.actions.length).toBeGreaterThan(0)
    expect(m.actions.some((a) => findDice(a.t) || /DC \d+/.test(a.t))).toBe(true)
  })

  it.each(cairn.map((m) => [m.name, m] as const))('%s has a credited portrait', (_, m) => {
    const path = bestiaryPortraitPath(m.slug)
    expect(existsSync(join(import.meta.dirname, '..', 'public', path))).toBe(true)
    expect(portraitCredit(path)).toMatchObject({ author: 'Oozejar', license: 'CC BY-SA 4.0' })
  })

  it('seeds as homebrew rows tagged with their source', () => {
    expect(rows.every((r) => r.source === 'homebrew' && r.source_ref === CAIRN_SOURCE_REF)).toBe(
      true,
    )
    expect(rows[0]!.stat_block.lines).toContainEqual(['Source', 'Cairn (converted)'])
  })
})

describe('portraitCredit', () => {
  it('credits the open-licensed portraits only', () => {
    expect(portraitCredit('/monsters/cairn-wolf.webp')).toMatchObject({ author: 'Oozejar' })
    expect(portraitCredit('/monsters/goblin.webp')).toBeNull()
    expect(portraitCredit(null)).toBeNull()
  })
})
