// The open PF2e remaster creatures (Monster Core, Monster Core 2, NPC Core and the other ORC
// rulebooks in `OPEN_BOOKS`) as official `npcs` rows. `npm run seed:bestiary:pf2e` reads them
// from the Archives of Nethys dump in `.local/pf2e/aon`, turns each page into plain markdown
// (`cleanMarkdown` in `scripts/lib/aon.ts`) and hands it to `pf2eBestiaryRow`. Shape matches the
// manual builder's PF2e stat block (`TOP_FIELDS.pf2e` in `utils/npcStatBlock.ts`), so Edit and
// Duplicate work.
import type { CreatureType, NpcKind, StatBlock, StatEntry } from '~/types'

/** One creature as the seed script reads it from AoN. */
export interface Pf2eCreature {
  name: string
  level: number
  /** Traits as AoN lists them, rarity and size included. */
  traits: string[]
  perception: number
  ac: number
  hp: number
  /** The open rulebook that prints it, and the page. */
  book: string
  page?: number
  /** The creature's page as plain markdown (`cleanMarkdown`). */
  markdown: string
  /** Rules text for abilities the stat block only names: its family entry's (Drain Soul Cage), or a universal one's (Reactive Strike). */
  familyAbilities?: Record<string, string>
  /** The universal abilities a Strike names in its damage ("plus Grab") and their action glyphs (Grab ◆), rules in `familyAbilities`. */
  abilityActions?: Record<string, string>
}

/** An official `npcs` row (see `scripts/pf2e-bestiary-seed.ts`). */
export interface Pf2eBestiaryRow {
  system: 'pf2e'
  kind: NpcKind
  name: string
  level: string
  slug: string
  source: 'official'
  source_ref: string
  stat_block: StatBlock
  image_path: string | null
}

const SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan']

/** PF2e type traits → the pool's creature types, the first match winning. */
const TYPE_TRAITS: [string, CreatureType][] = [
  ['Dragon', 'Dragon'],
  ['Undead', 'Undead'],
  ['Construct', 'Construct'],
  ['Ooze', 'Ooze'],
  ['Fiend', 'Fiend'],
  ['Celestial', 'Celestial'],
  ['Elemental', 'Elemental'],
  ['Fey', 'Fey'],
  ['Giant', 'Giant'],
  ['Plant', 'Plant'],
  ['Fungus', 'Plant'],
  ['Aberration', 'Aberration'],
  ['Animal', 'Beast'],
  ['Beast', 'Monstrosity'],
  ['Humanoid', 'Humanoid'],
]

/** "Dragon, Fire" → Dragon; "Animal" → Beast; a PF2e Beast is a Monstrosity. */
export function pf2eCreatureType(traits: string[]): CreatureType | undefined {
  return TYPE_TRAITS.find(([t]) => traits.includes(t))?.[1]
}

/** Labels that continue an entry rather than start one (degrees of success, a Range line). */
const CONTINUES =
  /^(Critical Success|Success|Failure|Critical Failure|Range|Frequency|Damage|Effect)$/
const ACTION = /^([◆◇↺]+(?: (?:to|or) [◆◇↺]+)?)\s*/
const FIELDS = new Set(['Traits', 'Source', 'Perception', 'Languages', 'Skills', 'Items'])
const STATS = ['Str', 'Dex', 'Con', 'Int', 'Wis', 'Cha']
const DEFENSES = new Set([
  'AC',
  'Fort',
  'Ref',
  'Will',
  'HP',
  'Immunities',
  'Weaknesses',
  'Resistances',
])

interface Item {
  label: string
  body: string
}

/** Markdown emphasis off, whitespace collapsed: "**Trigger** _shield_" → "Trigger shield". */
export function plain(s: string): string {
  return s
    .replace(/\*\*/g, '')
    .replace(/(^|[^\w])_([^_]+?)_(?=[^\w]|$)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .replace(/ ([,;.])/g, '$1')
    .trim()
}

/** A part of the stat block split into its bold-labelled lines and what follows each. */
function items(lines: string[]): Item[] {
  const out: Item[] = []
  for (const line of lines) {
    const m = /^\*\*(.+?)\*\*\s*(.*)$/.exec(line)
    const label = m?.[1]!.trim()
    if (m && !CONTINUES.test(label!)) out.push({ label: label!, body: m[2]! })
    else if (out.length) out.at(-1)!.body += `\n${line}`
  }
  return out
}

/** The stat block's three parts (top, defenses, offense) from the page's markdown. */
function parts(md: string): string[][] {
  const lines = md.split('\n')
  const start = lines.findIndex((l) => /^#{1,6} .+ · Creature -?\d+/.test(l))
  const body: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,6} /.test(line)) break
    body.push(line)
  }
  const out: string[][] = [[]]
  for (const line of body) {
    if (line.trim() === '---') out.push([])
    else if (line.trim()) out.at(-1)!.push(line.replace(/^\s+/, ''))
  }
  return [out[0] ?? [], out[1] ?? [], out.slice(2).flat()]
}

const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`)

/** "dogslicer +7 (Agile, Finesse)" → "dogslicer +7 [+3/−1] (agile, finesse)": the multiple attack penalty. */
export function withMap(attack: string): string {
  const m = /^(.*?)([+-]\d+)(\s*\(([^)]*)\))?\s*,?\s*$/.exec(
    attack.replace(/([+-])\s+(\d)/g, '$1$2'),
  )
  if (!m) return attack
  const bonus = Number(m[2])
  const traits = (m[4] ?? '').toLowerCase()
  const step = /\bagile\b/.test(traits) ? 4 : 5
  const map = `[${signed(bonus - step)}/${signed(bonus - 2 * step)}]`
  return `${m[1]}${signed(bonus)} ${map}${m[4] ? ` (${traits})` : ''}`
}

/** A Melee or Ranged Strike: the attack line in the name, its damage or effect as the text. */
function strike(label: string, body: string): StatEntry {
  const text = body.replace(/^\s*/, '')
  const glyph = ACTION.exec(text)?.[1] ?? '◆'
  const rest = text.replace(ACTION, '')
  const cut = rest.search(/\*\*(Damage|Effect)\*\*/)
  const attack = plain(cut < 0 ? rest : rest.slice(0, cut))
  const hit = cut < 0 ? '' : plain(rest.slice(cut))
  return { n: `${label} ${glyph} ${withMap(attack)}`, t: hit }
}

/** A spell list: "DC 36, attack +26; Cantrips (6th): Detect Magic, Shield; 1st: Fleet Step". */
function spells(body: string): string {
  return plain(body.replace(/\n- \*\*(.+?)\*\*\s*/g, '; $1: '))
}

const TRAIT_LIST = /^\([\w-]+(?:, [\w-]+)*\)\s*/
const PARAMETERS = /^(?:(?:DC |range )?\d+(?: feet)?[\s,;]*)+$/i

/** "(aura, emotion, fear, mental) 90 feet, DC 34": traits, range and DC, no rules of its own. */
function parametersOnly(t: string): boolean {
  const rest = t.replace(TRAIT_LIST, '')
  return rest ? PARAMETERS.test(rest) : TRAIT_LIST.test(t)
}

/** An ability: the action glyph joins its name; the family's text fills one the block only names. */
function ability(it: Item, family: Record<string, string> | undefined): StatEntry {
  const glyph = ACTION.exec(it.body)?.[1]
  const t = plain(it.body.replace(ACTION, ''))
  const extra = family?.[it.label]
  const n = glyph ? `${it.label} ${glyph}` : it.label
  const named = !/[a-z]{3,}.*[a-z]{3,}/.test(t) || t.length < 20
  if (!extra || named) return { n, t: extra ? plain(`${t} ${extra}`) : t }
  if (!parametersOnly(t)) return { n, t }
  const rules = TRAIT_LIST.test(t) ? extra.replace(TRAIT_LIST, '').replace(/^[;,.]\s*/, '') : extra
  return { n, t: plain(`${t}. ${rules}`) }
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const word = (name: string) => new RegExp(`(^|[^\\w])${escapeRe(name)}(?![\\w])`, 'g')

/** Whether a Strike's damage names an ability, not as part of the creature's own (Poison Tooth is not Poison). */
export function strikeNames(text: string, name: string, own: Iterable<string>): boolean {
  const rest = [...own]
    .sort((a, b) => b.length - a.length)
    .reduce((t, label) => t.replace(word(label), '$1'), text)
  return word(name).test(rest)
}

/** The universal abilities the Strikes name in their damage ("plus 2d6 fire and Grab"), once each. */
function strikeRiders(c: Pf2eCreature, strikes: StatEntry[], named: Set<string>): StatEntry[] {
  return Object.entries(c.abilityActions ?? {})
    .filter(([name]) => !named.has(name) && c.familyAbilities?.[name])
    .filter(([name]) => strikes.some((s) => strikeNames(s.t, name, named)))
    .map(([name, glyph]) => ({
      n: glyph ? `${name} ${glyph}` : name,
      t: c.familyAbilities![name]!,
    }))
}

const isReaction = (e: StatEntry) => /↺/.test(e.n)

export function pf2eStatBlock(c: Pf2eCreature): StatBlock {
  const [top, defense, offense] = parts(c.markdown).map(items)
  const field = (list: Item[], label: string) =>
    plain(list.find((i) => i.label === label)?.body ?? '')

  const abilities: StatEntry[] = []
  const reactions: StatEntry[] = []
  const strikes: StatEntry[] = []
  const spellLists: StatEntry[] = []
  const actions: StatEntry[] = []
  const lines: [string, string][] = []
  const addAbility = (e: StatEntry, active: boolean) =>
    (isReaction(e) ? reactions : active ? actions : abilities).push(e)

  for (const it of top!)
    if (!FIELDS.has(it.label) && !STATS.includes(it.label))
      addAbility(ability(it, c.familyAbilities), false)

  const hp: string[] = []
  for (const it of defense!) {
    if (it.label === 'HP') hp.push(plain(it.body))
    else if (it.label === 'Hardness') lines.push(['Hardness', plain(it.body)])
    else if (!DEFENSES.has(it.label)) addAbility(ability(it, c.familyAbilities), false)
  }

  let speed = ''
  for (const it of offense!) {
    if (it.label === 'Speed') speed = plain(it.body)
    else if (it.label === 'Melee' || it.label === 'Ranged') strikes.push(strike(it.label, it.body))
    else if (/\b(Spells?|Rituals)\b/.test(it.label))
      spellLists.push({ n: it.label.replace(/\s*\d+ Focus Points?,?$/, ''), t: spells(it.body) })
    else addAbility(ability(it, c.familyAbilities), true)
  }
  const labels = new Set([...top!, ...defense!, ...offense!].map((i) => i.label))
  for (const e of strikeRiders(c, strikes, labels)) addAbility(e, true)

  // A save line's note ("+1 status to all saves vs. vitality") runs on after Will.
  const willNote = plain(
    (defense!.find((i) => i.label === 'Will')?.body ?? '').split('\n').slice(1).join(' '),
  )
  const saves = [
    `Fort ${field(defense!, 'Fort').split(/\s/)[0]}`,
    `Ref ${field(defense!, 'Ref').split(/\s/)[0]}`,
    `Will ${(defense!.find((i) => i.label === 'Will')?.body ?? '').split('\n')[0]!.trim()}`,
  ].join(', ')

  const traits = c.traits.filter((t) => !SIZES.includes(t))
  const size = c.traits.find((t) => SIZES.includes(t))
  const topLines: [string, string][] = [
    ['Perception', field(top!, 'Perception') || signed(c.perception)],
    ['AC', String(c.ac)],
    ['Saves', willNote ? `${saves}; ${willNote}` : saves],
    ['HP', hp.join('; ') || String(c.hp)],
    ['Speed', speed],
  ]
  const stats = STATS.map((k) => [k, field(top!, k).replace(/^-/, '−')] as [string, string]).filter(
    ([, v]) => v,
  )
  const allLines: [string, string][] = [
    ['Languages', field(top!, 'Languages')],
    ['Skills', field(top!, 'Skills')],
    ['Items', field(top!, 'Items')],
    ['Immunities', field(defense!, 'Immunities')],
    ['Weaknesses', field(defense!, 'Weaknesses')],
    ['Resistances', field(defense!, 'Resistances')],
    ...lines,
  ]
  const sections = (
    [
      ['Abilities', abilities],
      ['Reactions', reactions],
      ['Strikes', strikes],
      ['Spells', spellLists],
      ['Actions', actions],
    ] as const
  )
    .map(([title, list]) => ({ title, items: [...list] }))
    .filter((s) => s.items.length)
  return {
    creatureType: pf2eCreatureType(traits),
    type: traits.join(', ') || undefined,
    size,
    top: topLines.filter(([, v]) => v),
    stats,
    lines: allLines.filter(([, v]) => v),
    sections,
    hp: c.hp,
    ac: c.ac,
    initMod: c.perception,
  }
}

const slugOf = (s: string) =>
  s
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

export const PF2E_SLUG_PREFIX = 'pf2e-orc-'

export function pf2eBestiaryRow(c: Pf2eCreature, image: string | null = null): Pf2eBestiaryRow {
  return {
    system: 'pf2e',
    kind: c.traits.includes('Humanoid') ? 'humanoid' : 'monster',
    name: c.name,
    level: String(c.level),
    slug: `${PF2E_SLUG_PREFIX}${slugOf(c.name)}`,
    source: 'official',
    source_ref: c.page ? `${c.book} p. ${c.page}` : c.book,
    stat_block: pf2eStatBlock(c),
    image_path: image,
  }
}
