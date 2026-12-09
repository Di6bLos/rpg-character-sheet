// The SRD 5.2 monsters (5e 2024 rules) as official `npcs` rows. The records are the 5e-bits
// SRD database's (`5e-SRD-Monsters.json`, MIT code over CC-BY-4.0 SRD text), fetched at a
// pinned commit by `npm run dnd5e:srd:fetch` into `.local/`; `npm run seed:bestiary:dnd5e`
// turns them into a migration through `dnd5eBestiaryRows`. Shape matches the manual builder's
// 5e stat block (`TOP_FIELDS.dnd5e` in `utils/npcStatBlock.ts`), so Edit and Duplicate work.
import type { CreatureType, NpcKind, StatBlock, StatEntry } from '~/types'
import { CREATURE_TYPES } from '~/utils/creatureTypes'

interface Ref {
  index: string
  name: string
}

export interface SrdUsage {
  type: string
  times?: number
  times_in_lair?: number
  dice?: string
  min_value?: number
  rest_types?: string[]
}

export interface SrdSpellcasting {
  spells: (Ref & { level?: number; notes?: string; usage?: SrdUsage })[]
}

export interface SrdEntry {
  name: string
  desc: string
  usage?: SrdUsage
  spellcasting?: SrdSpellcasting
}

/** One record of the 5e-bits 2024 `5e-SRD-Monsters.json`, the fields Lantern reads. */
export interface SrdMonster {
  index: string
  name: string
  size: string
  type: string
  alignment: string
  armor_class: { value: number; armor?: Ref[] }[]
  hit_points: number
  hit_dice?: string
  hit_points_roll?: string
  speed: Record<string, string | boolean>
  strength: number
  dexterity: number
  constitution: number
  intelligence: number
  wisdom: number
  charisma: number
  proficiencies: { value: number; proficiency: Ref }[]
  damage_vulnerabilities: string[]
  damage_resistances: string[]
  damage_immunities: string[]
  /** `note` qualifies an immunity the creature doesn't always have ("with Mind Blank"). */
  condition_immunities: (Ref & { note?: string })[]
  senses: Record<string, string | number>
  languages: string
  challenge_rating: number
  proficiency_bonus: number
  xp: number
  xp_in_lair?: number
  gear?: string
  special_abilities?: SrdEntry[]
  actions?: SrdEntry[]
  bonus_actions?: SrdEntry[]
  reactions?: SrdEntry[]
  legendary_actions?: SrdEntry[]
}

/** An official `npcs` row (see `scripts/dnd5e-bestiary-seed.ts`). */
export interface Dnd5eBestiaryRow {
  system: 'dnd5e'
  kind: NpcKind
  name: string
  level: string
  slug: string
  source: 'official'
  source_ref: string
  stat_block: StatBlock
  image_path: null
}

export const DND5E_BESTIARY_SOURCE = 'D&D SRD 5.2.1'
const SLUG_PREFIX = 'dnd5e-srd-'

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** Capitalises every word but "of" and "or": "medium or small" → "Medium or Small". */
const titleCase = (s: string) =>
  s.replace(/\b[a-z]+/g, (w) => (w === 'of' || w === 'or' ? w : cap(w)))
const thousands = (n: number) => n.toLocaleString('en-US')
const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`)
const mod = (score: number) => Math.floor((score - 10) / 2)

/** 0.125 → "1/8", 0.25 → "1/4", 0.5 → "1/2", 3 → "3". */
export function crText(cr: number): string {
  if (cr === 0.125) return '1/8'
  if (cr === 0.25) return '1/4'
  if (cr === 0.5) return '1/2'
  return String(cr)
}

/** "swarm of tiny beasts" → Beast, "undead" → Undead. */
export function srdCreatureType(type: string): CreatureType | undefined {
  const text = type.toLowerCase()
  const swarm = text.match(/^swarm of \w+ (\w+?)s?$/)
  const base = swarm ? swarm[1]! : text
  return CREATURE_TYPES.find((t) => base.startsWith(t.toLowerCase()))
}

/** "30 ft., Fly 60 ft. (hover), Swim 30 ft." */
export function speedText(speed: SrdMonster['speed']): string {
  const hover = speed.hover === true
  const parts: string[] = []
  for (const [k, v] of Object.entries(speed)) {
    if (typeof v !== 'string') continue
    if (k === 'walk') parts.unshift(v)
    else parts.push(`${cap(k)} ${v}${k === 'fly' && hover ? ' (hover)' : ''}`)
  }
  return parts.join(', ')
}

/** "(Recharge 5–6)", "(3/Day, or 4/Day in Lair)", "(Recharges after a Short or Long Rest)". */
export function usageText(u: SrdUsage | undefined): string {
  if (!u) return ''
  if (u.type === 'recharge on roll') {
    const max = Number(u.dice?.match(/d(\d+)/)?.[1] ?? 6)
    const min = u.min_value ?? max
    return min >= max ? `(Recharge ${max})` : `(Recharge ${min}–${max})`
  }
  if (u.type === 'per day' && u.times) {
    const lair = u.times_in_lair ? `, or ${u.times_in_lair}/Day in Lair` : ''
    return `(${u.times}/Day${lair})`
  }
  if (u.type === 'recharge after rest') {
    const rests = (u.rest_types ?? []).map(cap)
    return `(Recharges after a ${rests.join(' or ')} Rest)`
  }
  return ''
}

function spellUsage(u: SrdUsage | undefined): string {
  if (!u || u.type === 'at will') return 'At Will'
  if (u.type === 'per day' && u.times) return `${u.times}/Day Each`
  return cap(u.type)
}

/** A spell's own level by its SRD slug (Lantern's 5e spell data), to spot upcast ones. */
export type SpellLevelOf = (index: string) => number | undefined

/**
 * The spell list a Spellcasting entry's text leads into, as the SRD prints it: "At Will: Detect
 * Magic, Light. 2/Day Each: Fireball (level 4 version)." A spell cast above its own level says so.
 */
export function spellList(sc: SrdSpellcasting, levelOf: SpellLevelOf = () => undefined): string {
  const groups = new Map<string, string[]>()
  for (const s of sc.spells) {
    const key = spellUsage(s.usage)
    const base = levelOf(s.index)
    const notes = [
      s.level !== undefined && base !== undefined && s.level > base
        ? `level ${s.level} version`
        : '',
      s.notes ?? '',
    ].filter(Boolean)
    const name = notes.length ? `${s.name} (${notes.join('; ')})` : s.name
    groups.set(key, [...(groups.get(key) ?? []), name])
  }
  return [...groups].map(([k, names]) => `${k}: ${names.join(', ')}.`).join(' ')
}

/** One trait or action; a Spellcasting text ending in ":" gets its spell list after it. */
export function srdEntry(e: SrdEntry, levelOf?: SpellLevelOf): StatEntry {
  const usage = usageText(e.usage)
  const lists = e.spellcasting && e.desc.trimEnd().endsWith(':')
  const text = lists ? `${e.desc} ${spellList(e.spellcasting!, levelOf)}` : e.desc
  return { n: usage ? `${e.name} ${usage}` : e.name, t: text }
}

function profLine(m: SrdMonster, prefix: string): string {
  return m.proficiencies
    .filter((p) => p.proficiency.name.startsWith(prefix))
    .map((p) => `${p.proficiency.name.slice(prefix.length).trim()} ${signed(p.value)}`)
    .map((s) => (prefix === 'Saving Throw:' ? cap(s.toLowerCase()) : s))
    .join(', ')
}

function sensesText(senses: SrdMonster['senses']): string {
  const parts = Object.entries(senses)
    .filter(([k]) => k !== 'passive_perception')
    .map(([k, v]) => `${cap(k.replace(/_/g, ' '))} ${v}`)
  parts.push(`Passive Perception ${senses.passive_perception ?? 10}`)
  return parts.join(', ')
}

const ABILITIES = [
  ['STR', 'strength'],
  ['DEX', 'dexterity'],
  ['CON', 'constitution'],
  ['INT', 'intelligence'],
  ['WIS', 'wisdom'],
  ['CHA', 'charisma'],
] as const

export function dnd5eStatBlock(m: SrdMonster, levelOf?: SpellLevelOf): StatBlock {
  const ac = m.armor_class[0]
  const armor = ac?.armor?.map((a) => a.name).join(', ')
  const dice = m.hit_points_roll ?? m.hit_dice
  const xp = m.xp_in_lair
    ? `XP ${thousands(m.xp)}, or ${thousands(m.xp_in_lair)} in lair`
    : `XP ${thousands(m.xp)}`
  const top: [string, string][] = [
    ['Armor Class', ac ? `${ac.value}${armor ? ` (${armor})` : ''}` : '10'],
    ['Hit Points', dice ? `${m.hit_points} (${dice})` : String(m.hit_points)],
    ['Speed', speedText(m.speed)],
    ['Challenge', `${crText(m.challenge_rating)} (${xp}; PB ${signed(m.proficiency_bonus)})`],
  ]
  const stats = ABILITIES.map(
    ([label, key]) => [label, `${m[key]} (${signed(mod(m[key]))})`] as [string, string],
  )
  const immunities = [
    m.damage_immunities.map(cap).join(', '),
    m.condition_immunities.map((c) => (c.note ? `${c.name} (${c.note})` : c.name)).join(', '),
  ]
    .filter(Boolean)
    .join('; ')
  const lines: [string, string][] = [
    ['Saving Throws', profLine(m, 'Saving Throw:')],
    ['Skills', profLine(m, 'Skill:')],
    ['Vulnerabilities', m.damage_vulnerabilities.map(cap).join(', ')],
    ['Resistances', m.damage_resistances.map(cap).join(', ')],
    ['Immunities', immunities],
    ['Gear', m.gear ?? ''],
    ['Senses', sensesText(m.senses)],
    ['Languages', m.languages || 'None'],
  ]
  const sections = (
    [
      ['Traits', m.special_abilities],
      ['Actions', m.actions],
      ['Bonus Actions', m.bonus_actions],
      ['Reactions', m.reactions],
      ['Legendary Actions', m.legendary_actions],
    ] as const
  )
    .map(([title, list]) => ({ title, items: (list ?? []).map((e) => srdEntry(e, levelOf)) }))
    .filter((s) => s.items.length)
  const type = cap(m.type)
  return {
    creatureType: srdCreatureType(m.type),
    type: type.startsWith('Swarm') ? titleCase(type) : type,
    size: titleCase(m.size),
    alignment: cap(m.alignment),
    top,
    stats,
    lines: lines.filter(([, v]) => v),
    sections,
    hp: m.hit_points,
    ac: ac?.value,
    initMod: mod(m.dexterity),
  }
}

export function dnd5eBestiaryRow(m: SrdMonster, levelOf?: SpellLevelOf): Dnd5eBestiaryRow {
  return {
    system: 'dnd5e',
    kind: m.type === 'humanoid' ? 'humanoid' : 'monster',
    name: m.name,
    level: crText(m.challenge_rating),
    slug: `${SLUG_PREFIX}${m.index}`,
    source: 'official',
    source_ref: DND5E_BESTIARY_SOURCE,
    stat_block: dnd5eStatBlock(m, levelOf),
    image_path: null,
  }
}

export function dnd5eBestiaryRows(
  monsters: SrdMonster[],
  levelOf?: SpellLevelOf,
): Dnd5eBestiaryRow[] {
  return monsters.map((m) => dnd5eBestiaryRow(m, levelOf))
}
