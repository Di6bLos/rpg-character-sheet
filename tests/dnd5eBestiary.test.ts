// The SRD 5.2 monsters as `npcs` rows (utils/dnd5eBestiary.ts): a few records from the 5e-bits
// database kept in tests/fixtures/dnd5e/srd-monsters.json, and, when `npm run
// dnd5e:srd:fetch` has saved the whole file in .local/, every monster.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  type SrdMonster,
  crText,
  dnd5eBestiaryRow,
  dnd5eBestiaryRows,
  speedText,
  srdCreatureType,
  usageText,
} from '../utils/dnd5eBestiary'
import { creatureLevel, fromStatBlock, toStatBlock } from '../utils/npcStatBlock'

const root = join(import.meta.dirname, '..')
const fixtures = JSON.parse(
  readFileSync(join(root, 'tests', 'fixtures', 'dnd5e', 'srd-monsters.json'), 'utf8'),
) as SrdMonster[]
const monster = (index: string) => fixtures.find((m) => m.index === index)!
const spells = JSON.parse(
  readFileSync(join(root, 'data', 'dnd5e', 'generated', 'spells.json'), 'utf8'),
) as { slug: string; level: number }[]
const levels = new Map(spells.map((s) => [s.slug, s.level]))
const levelOf = (index: string) => levels.get(index)

const section = (row: ReturnType<typeof dnd5eBestiaryRow>, title: string) =>
  row.stat_block.sections?.find((s) => s.title === title)?.items ?? []

describe('dnd5e bestiary rows', () => {
  it('reads a Goblin Warrior into the 5e stat block shape', () => {
    const row = dnd5eBestiaryRow(monster('goblin-warrior'))
    expect(row).toMatchObject({
      system: 'dnd5e',
      kind: 'monster',
      name: 'Goblin Warrior',
      level: '1/4',
      slug: 'dnd5e-srd-goblin-warrior',
      source: 'official',
      image_path: null,
    })
    const b = row.stat_block
    expect(b.top).toEqual([
      ['Armor Class', '15 (Leather Armor, Shield)'],
      ['Hit Points', '10 (3d6)'],
      ['Speed', '30 ft.'],
      ['Challenge', '1/4 (XP 50; PB +2)'],
    ])
    expect(b.stats?.[1]).toEqual(['DEX', '15 (+2)'])
    expect(b.stats?.[0]).toEqual(['STR', '8 (−1)'])
    expect(b.lines).toContainEqual(['Skills', 'Stealth +6'])
    expect(b.lines).toContainEqual(['Senses', 'Darkvision 60 ft., Passive Perception 9'])
    expect(b.lines?.some(([k]) => k === 'Saving Throws')).toBe(false)
    expect(section(row, 'Bonus Actions')[0]?.n).toBe('Nimble Escape')
    expect({ hp: b.hp, ac: b.ac, initMod: b.initMod }).toEqual({ hp: 10, ac: 15, initMod: 2 })
  })

  it('keeps a condition immunity’s qualifier (the Archmage’s Charmed only with Mind Blank)', () => {
    const archmage = {
      ...monster('adult-red-dragon'),
      damage_immunities: [],
      condition_immunities: [{ index: 'charmed', name: 'Charmed', note: 'with Mind Blank' }],
    }
    const b = dnd5eBestiaryRow(archmage, levelOf).stat_block
    expect(b.lines).toContainEqual(['Immunities', 'Charmed (with Mind Blank)'])
  })

  it('keeps recharges, lair uses, legendary actions and immunities', () => {
    const row = dnd5eBestiaryRow(monster('adult-red-dragon'), levelOf)
    const b = row.stat_block
    expect(b.top?.[3]).toEqual(['Challenge', '17 (XP 18,000, or 20,000 in lair; PB +6)'])
    expect(b.lines).toContainEqual(['Saving Throws', 'Dex +6, Wis +7'])
    expect(b.lines).toContainEqual(['Immunities', 'Fire'])
    expect(section(row, 'Traits')[0]?.n).toBe('Legendary Resistance (3/Day, or 4/Day in Lair)')
    expect(section(row, 'Actions').map((e) => e.n)).toContain('Fire Breath (Recharge 5–6)')
    expect(section(row, 'Legendary Actions')).toHaveLength(3)
    const casting = section(row, 'Actions').find((e) => e.n === 'Spellcasting')!
    expect(casting.t).toContain('At Will: Command (level 2 version), Detect Magic')
    expect(casting.t).toContain('1/Day Each: Fireball.')
  })

  it("lists a caster's spells once, with upcasts and notes", () => {
    const row = dnd5eBestiaryRow(monster('mage'), levelOf)
    expect(row.kind).toBe('humanoid')
    expect(row.stat_block.size).toBe('Medium or Small')
    const casting = section(row, 'Actions').find((e) => e.n === 'Spellcasting')!
    expect(casting.t).toContain('Mage Armor (Included in AC)')
    expect(casting.t).toContain('2/Day Each: Fireball (level 4 version)')
    // The text already names Misty Step: no list after it.
    const misty = section(row, 'Bonus Actions')[0]!
    expect(misty.n).toBe('Misty Step (3/Day)')
    expect(misty.t).not.toContain('At Will')
  })

  it('reads swarms, hover and rest recharges', () => {
    const swarm = dnd5eBestiaryRow(monster('swarm-of-crawling-claws')).stat_block
    expect(swarm.type).toBe('Swarm of Tiny Undead')
    expect(swarm.creatureType).toBe('Undead')
    expect(speedText(monster('air-elemental').speed)).toBe('10 ft., Fly 90 ft. (hover)')
    expect(usageText({ type: 'recharge after rest', rest_types: ['short', 'long'] })).toBe(
      '(Recharges after a Short or Long Rest)',
    )
    expect(usageText({ type: 'recharge on roll', dice: '1d6', min_value: 6 })).toBe('(Recharge 6)')
    expect(srdCreatureType('swarm of tiny beasts')).toBe('Beast')
    expect([0.125, 0.25, 0.5, 2].map(crText)).toEqual(['1/8', '1/4', '1/2', '2'])
  })

  it('survives the manual builder round trip (Edit and Duplicate)', () => {
    const block = dnd5eBestiaryRow(monster('adult-red-dragon'), levelOf).stat_block
    const form = fromStatBlock(block, 'dnd5e', {
      name: 'Adult Red Dragon',
      kind: 'monster',
      level: '17',
    })
    const again = toStatBlock(form, 'dnd5e')
    expect({ hp: again.hp, ac: again.ac, initMod: again.initMod }).toEqual({
      hp: 256,
      ac: 19,
      initMod: 0,
    })
    expect(again.sections?.map((s) => s.title)).toEqual(block.sections?.map((s) => s.title))
  })
})

describe('creatureLevel', () => {
  it('says CR for 5e and Level elsewhere', () => {
    expect(creatureLevel({ system: 'dnd5e', level: '1/4' })).toBe('CR 1/4')
    expect(creatureLevel({ system: 'nimble', level: '3' })).toBe('Level 3')
    expect(creatureLevel({ system: 'pf2e', level: '' })).toBe('')
    expect(creatureLevel(null)).toBe('')
  })
})

const full = join(root, '.local', 'dnd5e', '5e-bits', '5e-SRD-Monsters.json')
describe.skipIf(!existsSync(full))('every SRD monster', () => {
  const rows = existsSync(full)
    ? dnd5eBestiaryRows(JSON.parse(readFileSync(full, 'utf8')) as SrdMonster[], levelOf)
    : []

  it('converts with the numbers the tracker reads and a creature type', () => {
    expect(rows.length).toBeGreaterThan(300)
    for (const r of rows) {
      const b = r.stat_block
      expect(b.hp, r.slug).toBeGreaterThan(0)
      expect(b.ac, r.slug).toBeGreaterThan(0)
      expect(b.initMod, r.slug).toBeTypeOf('number')
      expect(b.creatureType, r.slug).toBeTruthy()
      expect(r.level, r.slug).toMatch(/^(\d+|1\/[248])$/)
    }
  })

  it('has unique slugs', () => {
    expect(new Set(rows.map((r) => r.slug)).size).toBe(rows.length)
  })
})
