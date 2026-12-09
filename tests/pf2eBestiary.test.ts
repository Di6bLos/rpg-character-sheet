// The open PF2e remaster creatures as `npcs` rows (utils/pf2eBestiary.ts): a few creatures read
// from the AoN dump kept in tests/fixtures/pf2e/creatures.json, and the seed migration's rows,
// which must come only from open rulebooks and never name a Golarion setting entry.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { OPEN_BOOKS, settingName } from '../scripts/lib/aon'
import {
  type Pf2eCreature,
  pf2eBestiaryRow,
  pf2eCreatureType,
  strikeNames,
  withMap,
} from '../utils/pf2eBestiary'
import { findDice } from '../utils/dice'
import { creatureLevel, fromStatBlock, toStatBlock } from '../utils/npcStatBlock'

const root = join(import.meta.dirname, '..')
const fixtures = JSON.parse(
  readFileSync(join(root, 'tests', 'fixtures', 'pf2e', 'creatures.json'), 'utf8'),
) as Pf2eCreature[]
const row = (name: string) => pf2eBestiaryRow(fixtures.find((c) => c.name === name)!)
const section = (r: ReturnType<typeof row>, title: string) =>
  r.stat_block.sections?.find((s) => s.title === title)?.items ?? []

describe('pf2e bestiary rows', () => {
  it('reads a Goblin Warrior into the PF2e stat block shape (Monster Core p. 174)', () => {
    const r = row('Goblin Warrior')
    expect(r).toMatchObject({
      system: 'pf2e',
      kind: 'humanoid',
      name: 'Goblin Warrior',
      level: '-1',
      slug: 'pf2e-orc-goblin-warrior',
      source: 'official',
      source_ref: 'Monster Core p. 174',
    })
    const b = r.stat_block
    expect(b).toMatchObject({ creatureType: 'Humanoid', type: 'Goblin, Humanoid', size: 'Small' })
    expect(b.top).toEqual([
      ['Perception', '+2; darkvision'],
      ['AC', '16'],
      ['Saves', 'Fort +5, Ref +7, Will +3'],
      ['HP', '6'],
      ['Speed', '25 feet'],
    ])
    expect(b.stats).toContainEqual(['Wis', '−1'])
    expect(b.lines).toContainEqual(['Languages', 'Common, Goblin'])
    expect(b.lines).toContainEqual(['Items', 'Dogslicer, Leather Armor, Shortbow (10 arrows)'])
    expect({ hp: b.hp, ac: b.ac, initMod: b.initMod }).toEqual({ hp: 6, ac: 16, initMod: 2 })
  })

  it('gives each Strike its action, bonus, multiple attack penalty, traits and damage', () => {
    const [dogslicer, shortbow] = section(row('Goblin Warrior'), 'Strikes')
    expect(dogslicer).toEqual({
      n: 'Melee ◆ dogslicer +7 [+3/−1] (agile, backstabber, finesse)',
      t: 'Damage 1d6 slashing',
    })
    expect(shortbow?.n).toBe(
      'Ranged ◆ shortbow +7 [+2/−3] (deadly d10, range increment 60 feet, reload 0)',
    )
    // The stat block's Roll button rolls the damage, never a trait's die.
    expect(findDice(dogslicer!.t)?.text).toBe('1d6')
  })

  it('puts reactions, actions and spells under their own headings with the action icons', () => {
    expect(section(row('Goblin Warrior'), 'Reactions')[0]).toEqual({
      n: 'Goblin Scuttle ↺',
      t: 'Trigger A goblin ally ends a move action adjacent to the warrior; Effect The goblin warrior Steps.',
    })
    const dragon = row('Adult Diabolic Dragon')
    const breath = section(dragon, 'Actions').find((e) => e.n.startsWith('Hellfire Breath'))
    expect(breath?.n).toBe('Hellfire Breath ◆◆')
    expect(findDice(breath!.t)?.text).toBe('16d6')
    expect(section(dragon, 'Spells')[0]).toEqual({
      n: 'Divine Innate Spells',
      t: 'DC 34, attack +26; Cantrips (8th): Ignition; 7th: Divine Immolation, Interplanar Teleport (at will; self only), Wall of Fire (at will)',
    })
  })

  it('reads a caster’s spell DC and ranks, and its defenses (Lich, Monster Core p. 219)', () => {
    const r = row('Lich')
    expect(r.stat_block.top).toContainEqual([
      'Saves',
      'Fort +17, Ref +21, Will +23; +1 status to all saves vs. vitality',
    ])
    expect(r.stat_block.top).toContainEqual(['HP', '190 (void healing, rejuvenation)'])
    expect(r.stat_block.lines).toContainEqual([
      'Resistances',
      'cold 10, physical 10 (except magical bludgeoning)',
    ])
    expect(section(r, 'Spells')[0]?.t).toMatch(
      /^DC 36, attack \+26; Cantrips \(6th\): Detect Magic, .*; 6th: Chain Lightning, Dominate/,
    )
  })

  it('fills abilities the block only names from the family or the universal abilities', () => {
    const lich = section(row('Lich'), 'Actions')
    expect(lich.find((e) => e.n === 'Drain Soul Cage ◇')?.t).toMatch(
      /^6th rank Frequency once per day; Effect The lich taps into their soul cage/,
    )
    const reactive = section(row('Adult Diabolic Dragon'), 'Reactions').find(
      (e) => e.n === 'Reactive Strike ↺',
    )
    expect(reactive?.t).toMatch(/^Trigger /)
    // A block that says something of its own keeps it: "(see reactive heads)".
    expect(section(row('Hydra'), 'Reactions')[0]).toEqual({
      n: 'Reactive Strike ↺',
      t: '(see reactive heads)',
    })
  })

  it('fills an ability given only traits, range and DC with the universal rules', () => {
    const presence = section(row('Adult Diabolic Dragon'), 'Abilities').find(
      (e) => e.n === 'Frightful Presence',
    )
    expect(presence?.t).toMatch(
      /^\(aura, emotion, fear, mental\) 90 feet, DC 34\. A creature that first enters the area must attempt a Will save\..* Critical Failure The creature is frightened 4\.$/,
    )
  })

  it('adds the universal abilities a Strike names in its damage, once each, with their action', () => {
    const actions = section(row('Adult Diabolic Dragon'), 'Actions')
    const riders = actions.filter((e) => /^(Grab|Knockdown|Improved Knockdown)\b/.test(e.n))
    expect(riders.map((e) => e.n).sort()).toEqual(['Grab ◆', 'Improved Knockdown ◇', 'Knockdown ◆'])
    expect(riders.find((e) => e.n === 'Grab ◆')?.t).toMatch(/^Requirements /)
    expect(section(row('Lovelorn'), 'Actions').filter((e) => e.n === 'Grab ◆')).toHaveLength(1)
    expect(section(row('Giant Mantis'), 'Actions').some((e) => e.n.startsWith('Grab'))).toBe(false)
    expect(strikeNames('plus Poison Tooth', 'Poison', ['Poison Tooth'])).toBe(false)
    expect(strikeNames('plus 2d6 fire and Grab', 'Grab', ['Capturing Grab'])).toBe(true)
  })

  it('keeps a save’s outcomes with their ability even when the bold label has spaces', () => {
    const lovelorn = row('Lovelorn')
    const all = lovelorn.stat_block.sections!.flatMap((s) => s.items)
    expect(all.some((e) => e.n.trim() === 'Critical Failure')).toBe(false)
    expect(all.find((e) => e.n === "Cynic's Curse")?.t).toMatch(
      /Critical Failure As failure, but the curse’s effects are permanent\.$/,
    )
  })

  it('works out the multiple attack penalty, agile or not', () => {
    expect(withMap('fangs +16 (reach 10 feet),')).toBe('fangs +16 [+11/+6] (reach 10 feet)')
    expect(withMap('claw +6 (Agile, Finesse),')).toBe('claw +6 [+2/−2] (agile, finesse)')
    expect(withMap('jaws +3')).toBe('jaws +3 [−2/−7]')
    expect(withMap('mandibles + 12,')).toBe('mandibles +12 [+7/+2]')
    expect(section(row('Giant Mantis'), 'Strikes')[1]?.n).toBe('Melee ◆ mandibles +12 [+7/+2]')
  })

  it('maps PF2e type traits to the pool’s creature types', () => {
    expect(pf2eCreatureType(['Dragon', 'Fire'])).toBe('Dragon')
    expect(pf2eCreatureType(['Animal'])).toBe('Beast')
    expect(pf2eCreatureType(['Beast'])).toBe('Monstrosity')
    expect(pf2eCreatureType(['Fungus', 'Mindless'])).toBe('Plant')
    expect(pf2eCreatureType(['Monitor', 'Protean'])).toBeUndefined()
  })

  it('shows the level as a level, and survives Edit in the manual builder', () => {
    const r = row('Hydra')
    expect(creatureLevel(r)).toBe('Level 6')
    const meta = { name: r.name, kind: r.kind, level: r.level }
    const again = toStatBlock(fromStatBlock(r.stat_block, 'pf2e', meta), 'pf2e')
    expect(again.top).toEqual(r.stat_block.top)
    expect(again.stats).toEqual(r.stat_block.stats)
    // The builder lists its own headings (Abilities, Actions, Reactions) first; nothing is lost.
    const byTitle = (b: typeof again) =>
      [...(b.sections ?? [])].sort((x, y) => x.title.localeCompare(y.title))
    expect(byTitle(again)).toEqual(byTitle(r.stat_block))
    expect({ hp: again.hp, ac: again.ac, initMod: again.initMod }).toEqual({
      hp: 90,
      ac: 23,
      initMod: 17,
    })
  })
})

describe('pf2e bestiary seed', () => {
  const dir = join(root, 'supabase', 'migrations')
  const file = readdirSync(dir).find((f) => f.endsWith('_pf2e_orc_bestiary.sql'))!
  const sql = readFileSync(join(dir, file), 'utf8')
  const unq = (s: string) => s.replace(/''/g, "'")
  const rows = [
    ...sql.matchAll(
      /^ {2}\('pf2e', '(monster|humanoid)', '((?:[^']|'')*)', '[^']*', '[^']*', 'official', '((?:[^']|'')*)'/gm,
    ),
  ].map((m) => ({ name: unq(m[2]!), ref: unq(m[3]!) }))
  const deities = (
    JSON.parse(readFileSync(join(root, 'data', 'pf2e', 'generated', 'deities.json'), 'utf8')) as {
      name: string
    }[]
  ).map((d) => d.name)

  it('seeds the open rulebooks’ creatures', () => {
    expect(rows.length).toBeGreaterThan(1300)
    expect(rows.map((r) => r.name)).toEqual(expect.arrayContaining(['Goblin Warrior', 'Lich']))
  })

  // ORC only: no legacy (OGL) Bestiary, Lost Omens or Adventure Path creature, none named for a
  // deity or Golarion proper noun, and no unique named character (Reserved Material).
  it('takes only open, setting-free creatures', () => {
    for (const r of rows) {
      expect(OPEN_BOOKS.has(r.ref.replace(/ p\. \d+$/, '')), `${r.name}: ${r.ref}`).toBe(true)
      expect(settingName(r.name, deities), r.name).toBeUndefined()
    }
    for (const name of ['Treerazer', 'Volnagur', 'Mother Mitera', 'Priest of Sarenrae'])
      expect(
        rows.some((r) => r.name === name),
        name,
      ).toBe(false)
    expect(sql).not.toMatch(/Bestiary [23]? ?pg\.|Core Rulebook pg\.|aonprd\.com\/Images/)
  })
})
