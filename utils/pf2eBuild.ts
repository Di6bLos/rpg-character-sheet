// Pathfinder 2e character creation (Player Core pp. 22–27) from the generated rules data in
// `data/pf2e/`: what a level 1 hero has to choose, what is still missing, and the sheet the
// choices make. Level-ups are `utils/pf2eLevelUp.ts`.
import type { Pf2eData } from '~/data/pf2e'
import { SUBCLASS_GRANTS } from '~/data/pf2e/subclassGrants'
import type {
  Pf2eActionCost,
  Pf2eAncestryDef,
  Pf2eArmorDef,
  Pf2eBackgroundDef,
  Pf2eClassDef,
  Pf2eDeityDef,
  Pf2eFeatDef,
  Pf2eHeritageDef,
  Pf2eItemDef,
  Pf2eRecord,
  Pf2eShieldDef,
  Pf2eSpellDef,
  Pf2eSubclassOption,
  Pf2eWeaponDef,
} from '~/data/pf2e/types'
import type {
  Pf2eAttr,
  Pf2eCreation,
  Pf2eFeat,
  Pf2eRank,
  Pf2eSheet,
  Pf2eSpellRef,
  Pf2eStrike,
} from '~/types/sheets'
import { itemFromDef } from '~/utils/pf2eInventory'
import { proficiency } from '~/utils/pf2ePlay'
import { focusPoolMax, fontSlots, slotsFor } from '~/utils/pf2eSpells'
import { PF2E_SKILLS, defaultSheet } from '~/utils/sheetDefaults'

/** The data sets the builder reads; gear and consumables only for the Gear step's other items. */
export type Pf2eBuildData = Pick<
  Pf2eData,
  | 'classes'
  | 'ancestries'
  | 'heritages'
  | 'backgrounds'
  | 'feats'
  | 'deities'
  | 'weapons'
  | 'armor'
  | 'shields'
  | 'spells'
> &
  Partial<Pick<Pf2eData, 'gear' | 'consumables'>>

export const PF2E_ATTRS: Pf2eAttr[] = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA']
const ATTR_BY_NAME: Record<string, Pf2eAttr> = {
  Strength: 'STR',
  Dexterity: 'DEX',
  Constitution: 'CON',
  Intelligence: 'INT',
  Wisdom: 'WIS',
  Charisma: 'CHA',
}
export const PF2E_ATTR_NAME = Object.fromEntries(
  Object.entries(ATTR_BY_NAME).map(([name, a]) => [a, name]),
) as Record<Pf2eAttr, string>
const SKILL_ATTR = new Map(PF2E_SKILLS.filter(([n]) => n !== 'Lore'))
export const PF2E_SKILL_NAMES = [...SKILL_ATTR.keys()]
const isSkill = (s: string) => SKILL_ATTR.has(s) || s.endsWith(' Lore')

/** Starting wealth: 15 gp (Player Core p. 25), in copper. */
export const STARTING_CP = 1500
/** Highest attribute modifier at 1st level (Player Core p. 19). */
const MAX_MOD = 4
const RANK_ORDER: Pf2eRank[] = ['U', 'T', 'E', 'M', 'L']
const RANK_WORD: Record<string, Pf2eRank> = {
  Untrained: 'U',
  Trained: 'T',
  Expert: 'E',
  Master: 'M',
  Legendary: 'L',
}

export { proficiency }

export const ACTION_GLYPH: Record<string, string> = {
  1: '◆',
  2: '◆◆',
  3: '◆◆◆',
  reaction: '↺',
  free: '◇',
}
/** Each part of a cost as its glyph: "1 to 3" → "◆ to ◆◆◆", "2 to 2 rounds" → "◆◆ to 2 rounds". */
export const actionGlyph = (a?: Pf2eActionCost) =>
  a === undefined
    ? ''
    : String(a)
        .split(/ (to|or) /)
        .map((p) => ACTION_GLYPH[p] ?? p)
        .join(' ')

const ACTION_NAME: Record<string, string> = {
  '◆': '1 action',
  '◆◆': '2 actions',
  '◆◆◆': '3 actions',
  '↺': 'reaction',
  '◇': 'free action',
}
/** Glyphs back to words, part by part: "◇ or ◆" → "free action or 1 action". */
export const glyphWords = (g: string) =>
  g
    .split(/ (to|or) /)
    .map((p) => ACTION_NAME[p] ?? p)
    .join(' ')
/** A cost in words, for screen readers and meta lines: "2 actions", "reaction". */
export const actionWords = (a?: Pf2eActionCost) => glyphWords(actionGlyph(a))

const byId = <T extends { id: string }>(list: T[], id?: string) =>
  id ? list.find((x) => x.id === id) : undefined
const present = <T>(x: T | undefined): x is T => x !== undefined
const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'")
export const higher = (a: Pf2eRank, b: Pf2eRank) =>
  RANK_ORDER.indexOf(a) >= RANK_ORDER.indexOf(b) ? a : b
/** Rules text as one line of plain words: no markdown emphasis, straight apostrophes. */
export const plain = (s: string) =>
  s.replace(/[*_]/g, '').replace(/[’]/g, "'").replace(/\s+/g, ' ').trim()
/** Attributes named in a text, in the order it names them. */
const attrsIn = (s: string) =>
  [...s.matchAll(/\b(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\b/g)]
    .map((m) => ATTR_BY_NAME[m[1]!]!)
    .filter((a, i, all) => all.indexOf(a) === i)

/**
 * What the class table lists at 1st level. Found by level, not position: the generated rows
 * aren't guaranteed to be in order.
 */
export const levelOneFeatures = (cls?: Pf2eClassDef) =>
  cls?.advancement.find((a) => a.level === 1)?.features ?? []

export function emptyCreation(): Pf2eCreation {
  return {
    ancestry: '',
    heritage: '',
    background: '',
    class: '',
    freeAncestryBoosts: false,
    ancestryBoosts: [],
    backgroundBoosts: [],
    keyAttribute: 'STR',
    freeBoosts: [],
    subclasses: {},
    skills: [],
    lores: [],
    feats: {},
    weapons: [],
  }
}

/** What a subclass option grants that the data leaves out (a druidic order's skill, feat, spell). */
export const subclassGrants = (o: Pf2eSubclassOption) => SUBCLASS_GRANTS[`${o.kind}:${o.name}`]

/** A subclass option with the skills `subclassGrants` adds, and no `gap` once they cover it. */
export function withGrants(o: Pf2eSubclassOption): Pf2eSubclassOption {
  const g = subclassGrants(o)
  if (!g) return o
  const out = { ...o, skills: [...new Set([...o.skills, ...g.skills])] }
  delete out.gap
  return out
}

/** What the choices point at, looked up once. */
export function resolve(c: Pf2eCreation, data: Pf2eBuildData) {
  const cls = byId(data.classes, c.class)
  const ids = Object.values(c.subclasses).flat()
  return {
    ancestry: byId(data.ancestries, c.ancestry),
    heritage: byId(data.heritages, c.heritage),
    background: byId(data.backgrounds, c.background),
    cls,
    deity: byId(data.deities, c.deity),
    /** Every subclass option picked (a racket, a doctrine, three ikons…). */
    subclassPicks: cls?.subclasses.filter((s) => ids.includes(s.id)).map(withGrants) ?? [],
  }
}

/** The feats the 1st-level choices grant (a druidic order's order feat, Player Core p. 125). */
export function grantedFeats(c: Pf2eCreation, data: Pf2eBuildData): Pf2eFeatDef[] {
  const { cls, subclassPicks } = resolve(c, data)
  if (!cls) return []
  return subclassPicks
    .flatMap((o) => subclassGrants(o)?.feats ?? [])
    .map((name) => data.feats.find((f) => f.name === name && f.classes.includes(cls.name)))
    .filter(present)
}

// --- Attribute boosts ---------------------------------------------------------

const WORD_COUNT: Record<string, number> = { one: 1, two: 2, three: 3 }

/** An ancestry's boosts and flaws (Player Core p. 23), or two free boosts instead. */
export function ancestryBoostPlan(a: Pf2eAncestryDef, freeInstead: boolean) {
  if (freeInstead) return { fixed: [] as Pf2eAttr[], free: 2, flaws: [] as Pf2eAttr[] }
  const toAttr = (n: string) => ATTR_BY_NAME[n]
  return {
    fixed: a.boosts.map(toAttr).filter((x): x is Pf2eAttr => !!x),
    free: a.boosts.filter((b) => b === 'Free').length,
    flaws: a.flaws.map(toAttr).filter((x): x is Pf2eAttr => !!x),
  }
}

/** One attribute boost a background gives, and the attributes it may go to. */
export interface Pf2eBoostSlot {
  label: string
  allowed: Pf2eAttr[]
  /** A limit the builder can't check (your sign's attribute, a GM's pick). */
  note?: string
}

const freeSlot = (note?: string): Pf2eBoostSlot => ({
  label: 'Free boost',
  allowed: [...PF2E_ATTRS],
  ...(note ? { note } : {}),
})
const ORDINAL = ['first', 'second', 'third', 'fourth']
const listOr = (xs: string[]) =>
  xs.length > 2 ? `${xs.slice(0, -1).join(', ')} or ${xs.at(-1)}` : xs.join(' or ')

/**
 * A background's boosts (Player Core p. 24): usually one of two listed attributes plus a free
 * boost. The few the data lists none for say theirs in the text: "You gain three free
 * attribute boosts" (Amnesiac), "Choose one attribute boost. It must be to Strength,
 * Dexterity, or Constitution" (Feral Child), "One must be to the attribute tied to your sign,
 * and one is a free attribute boost" (Zodiac Bound). A limit only the table can settle (your
 * sign, your deity when you don't have one yet) is left free with a note.
 */
export function backgroundBoostSlots(b: Pf2eBackgroundDef, deity?: Pf2eDeityDef): Pf2eBoostSlot[] {
  const listed = attrsIn(b.boosts.join(' '))
  if (listed.length >= 2)
    return [{ label: listOr(b.boosts.filter((n) => ATTR_BY_NAME[n])), allowed: listed }, freeSlot()]
  const text = plain(b.text)
  const sentence = (at: number) => text.slice(at).split(/(?<=\.)\s/)[0] ?? ''
  const count = (w: string) => WORD_COUNT[w.toLowerCase()] ?? Number(w)
  const gain = /You gain (\w+) free (?:attribute|ability) boosts?/i.exec(text)
  if (gain) {
    const s = sentence(gain.index)
    const note = /\bGM\b/.test(s) ? s : undefined
    return Array.from({ length: count(gain[1]!) || 2 }, (_, i) => freeSlot(i ? undefined : note))
  }
  const choose = /Choose (\w+) (?:attribute|ability) boosts?\.\s*/i.exec(text)
  if (choose) {
    const n = count(choose[1]!) || 2
    const rule = sentence(choose.index + choose[0].length)
    const each = /^(?:It|Each boost) (?:must|has to) be to ([^.]+)/i.exec(rule)
    if (each) {
      const allowed = attrsIn(each[1]!)
      const label = listOr(allowed.map((a) => PF2E_ATTR_NAME[a]))
      return Array.from({ length: n }, () => ({ label, allowed }))
    }
    const one = /^One must be to (.+?),? and (?:the other|one) is a free/i.exec(rule)
    if (one) {
      const what = one[1]!
      const named = attrsIn(what)
      const first: Pf2eBoostSlot = named.length
        ? { label: listOr(named.map((a) => PF2E_ATTR_NAME[a])), allowed: named }
        : /deity/i.test(what) && deity?.attributes.length
          ? { label: `${deity.name}'s divine attribute`, allowed: deity.attributes }
          : {
              label: /deity/i.test(what)
                ? "Your deity's divine attribute"
                : /sign/i.test(what)
                  ? "Your sign's attribute"
                  : 'Listed attribute',
              allowed: [...PF2E_ATTRS],
              note: `Must go to ${what.replace(/^an? /, 'an ')}.`,
            }
      return [first, ...Array.from({ length: n - 1 }, () => freeSlot())]
    }
    return Array.from({ length: n }, () => freeSlot())
  }
  return [freeSlot("Check the background's rules text for its boosts"), freeSlot()]
}

/** The attributes slot `i` can't take: those another slot holds and can't swap for. */
export function slotTaken(boosts: Pf2eAttr[], slots: Pf2eBoostSlot[], i: number) {
  const mine = boosts[i]
  return boosts.filter((a, j) => j !== i && !(mine && slots[j]?.allowed.includes(mine)))
}

/**
 * Sets boost slot `i`. Slots fill in order; a boost another slot holds swaps places with this
 * slot's old one, so no attribute is boosted twice. Clearing a slot clears the ones after it.
 */
export function setSlotBoost(
  boosts: Pf2eAttr[],
  slots: Pf2eBoostSlot[],
  i: number,
  a?: Pf2eAttr,
): Pf2eAttr[] {
  const next = boosts.slice(0, slots.length)
  if (i > next.length) return next
  if (!a) return next.slice(0, i)
  if (!slots[i]?.allowed.includes(a) || slotTaken(next, slots, i).includes(a)) return next
  const j = next.indexOf(a)
  const before = next[i]
  next[i] = a
  if (j >= 0 && j !== i && before) next[j] = before
  return next
}

/** Attribute modifiers from every boost and flaw chosen so far. */
export function attributeMods(c: Pf2eCreation, data: Pf2eBuildData) {
  const { ancestry, background, cls } = resolve(c, data)
  const mods = Object.fromEntries(PF2E_ATTRS.map((a) => [a, 0])) as Record<Pf2eAttr, number>
  if (ancestry) {
    const plan = ancestryBoostPlan(ancestry, c.freeAncestryBoosts)
    for (const a of [...plan.fixed, ...c.ancestryBoosts]) mods[a]++
    for (const a of plan.flaws) mods[a]--
  }
  if (background) for (const a of c.backgroundBoosts) mods[a]++
  if (cls) mods[c.keyAttribute]++
  for (const a of c.freeBoosts) mods[a]++
  return mods
}

/** Problems with the background's boosts: every slot filled, within its limits, all different. */
export function backgroundBoostProblems(c: Pf2eCreation, data: Pf2eBuildData) {
  const { background, deity } = resolve(c, data)
  if (!background) return []
  const slots = backgroundBoostSlots(background, deity)
  const boosts = c.backgroundBoosts
  const n = slots.length
  if (boosts.length < n)
    return [
      n === 1
        ? 'Choose the background boost'
        : n === 2
          ? 'Choose both background boosts'
          : `Choose all ${n} background boosts`,
    ]
  if (boosts.length > n) return [`${background.name} gives only ${n} boost${n === 1 ? '' : 's'}`]
  const out: string[] = []
  slots.forEach((slot, i) => {
    if (!slot.allowed.includes(boosts[i]!))
      out.push(`The ${n === 1 ? '' : `${ORDINAL[i]} `}background boost goes to ${slot.label}`)
  })
  if (new Set(boosts).size !== boosts.length)
    out.push('Each background boost must go to a different attribute')
  return out
}

/**
 * The key attributes the class and its 1st-level choices allow: a racket that says "You can
 * choose Strength as your key attribute" adds one, a subconscious mind that says "Your key
 * attribute is Charisma" settles it.
 */
export function keyAttributeOptions(cls: Pf2eClassDef, picks: Pf2eSubclassOption[] = []) {
  let keys = [...cls.keyAttributes]
  const extra: Pf2eAttr[] = []
  for (const p of picks) {
    const text = plain(p.text)
    const is = /Your key attribute is (\w+)/i.exec(text)
    if (is && ATTR_BY_NAME[is[1]!]) keys = [ATTR_BY_NAME[is[1]!]!]
    const can = /You can choose (\w+) as your key (?:attribute|ability)/i.exec(text)
    if (can && ATTR_BY_NAME[can[1]!]) extra.push(ATTR_BY_NAME[can[1]!]!)
  }
  return [...new Set([...keys, ...extra])]
}

/** Problems with the boosts: each set to different attributes, nothing over +4. */
export function boostProblems(c: Pf2eCreation, data: Pf2eBuildData) {
  const { ancestry, cls, subclassPicks } = resolve(c, data)
  const out: string[] = []
  const distinct = (xs: Pf2eAttr[]) => new Set(xs).size === xs.length
  if (ancestry) {
    const plan = ancestryBoostPlan(ancestry, c.freeAncestryBoosts)
    if (c.ancestryBoosts.length !== plan.free)
      out.push(`Choose ${plan.free} free ancestry boost${plan.free === 1 ? '' : 's'}`)
    else if (!distinct([...plan.fixed, ...c.ancestryBoosts]))
      out.push('Each ancestry boost must go to a different attribute')
  }
  const keys = cls ? keyAttributeOptions(cls, subclassPicks) : []
  if (cls && !keys.includes(c.keyAttribute))
    out.push(`Choose your key attribute: ${keys.join(' or ')}`)
  if (c.freeBoosts.length !== 4) out.push('Choose four free attribute boosts')
  else if (!distinct(c.freeBoosts)) out.push('Each free boost must go to a different attribute')
  const mods = attributeMods(c, data)
  for (const a of PF2E_ATTRS)
    if (mods[a] > MAX_MOD) out.push(`${a} can't be higher than +${MAX_MOD} at 1st level`)
  return out
}

// --- Subclasses, deity and feats ----------------------------------------------

export interface Pf2eSubclassChoice {
  key: string
  label: string
  options: Pf2eSubclassOption[]
  count: { min: number; max: number }
  note?: string
}

/**
 * Level 1 choices whose name differs from the class's subclass kinds, or that pick more
 * than one option. Counts from the class text.
 */
const SUBCLASS_RULES: Record<
  string,
  {
    skip?: string[]
    choices?: (Omit<Pf2eSubclassChoice, 'options'> & { kinds: string[]; maxLevel?: number })[]
  }
> = {
  // Apparitions are chosen during daily preparations, not at creation (War of Immortals).
  Animist: { skip: ['Animist Apparition'] },
  Commander: {
    skip: ['Commander Tactic'],
    choices: [
      {
        key: 'Commander Tactic',
        label: 'Tactics',
        kinds: ['Commander Tactic'],
        count: { min: 5, max: 5 },
        note: 'Your folio starts with five tactics; at 1st level choose mobility or offensive tactics.',
      },
    ],
  },
  Exemplar: {
    skip: [
      'Exemplar Body Ikon',
      'Exemplar Worn Ikon',
      'Exemplar Weapon Ikon',
      'Exemplar Root Epithet',
      'Exemplar Dominion Epithet',
      'Exemplar Sovereignty Epithet',
    ],
    choices: [
      {
        key: 'Exemplar Ikons',
        label: 'Ikons',
        kinds: ['Exemplar Body Ikon', 'Exemplar Worn Ikon', 'Exemplar Weapon Ikon'],
        count: { min: 3, max: 3 },
      },
    ],
  },
  Kineticist: {
    skip: ['Kineticist Element'],
    choices: [
      {
        key: 'Kineticist Element',
        label: 'Kinetic gate',
        kinds: ['Kineticist Element'],
        count: { min: 1, max: 2 },
        note: 'One element for a single gate, two for a dual gate.',
      },
    ],
  },
  Runesmith: {
    skip: ['Runesmith Rune'],
    choices: [
      {
        key: 'Runesmith Rune',
        label: 'Runic repertoire',
        kinds: ['Runesmith Rune'],
        count: { min: 4, max: 4 },
        maxLevel: 1,
      },
    ],
  },
}

/** A subclass kind without its class's name: "Rogue Racket" → "racket". */
export const shortKind = (cls: Pf2eClassDef, kind: string) =>
  norm(kind.startsWith(`${cls.name} `) ? kind.slice(cls.name.length + 1) : kind)

/** The subclass choices a class makes at 1st level (a muse, a racket, five tactics…). */
export function subclassChoices(cls: Pf2eClassDef): Pf2eSubclassChoice[] {
  const rules = SUBCLASS_RULES[cls.name] ?? {}
  const l1 = norm(levelOneFeatures(cls).join(', '))
  const kinds = [...new Set(cls.subclasses.map((s) => s.kind))].filter(
    (k) => !rules.skip?.includes(k),
  )
  const found = kinds
    .filter((k) => {
      const short = shortKind(cls, k)
      return l1.includes(short) || l1.includes(short.split(' ')[0]!)
    })
    .map((k) => ({
      key: k,
      label: shortKind(cls, k).replace(/^\w/, (x) => x.toUpperCase()),
      options: cls.subclasses.filter((s) => s.kind === k).map(withGrants),
      count: { min: 1, max: 1 },
    }))
  const extra = (rules.choices ?? []).map(({ kinds: ks, maxLevel, ...rest }) => ({
    ...rest,
    options: cls.subclasses.filter(
      (s) => ks.includes(s.kind) && (maxLevel === undefined || (s.level ?? 1) <= maxLevel),
    ),
  }))
  return [...found, ...extra]
}

/**
 * The 1st-level part of a subclass's text: what comes before its first level marker, plus the
 * parts marked "(1st)", without "At 13th level…" sentences. A warpriest's "Second Doctrine
 * (3rd) You're trained in martial weapons" is left out.
 */
export function levelOneText(text: string) {
  const parts = plain(text).split(/\((\d+)(?:st|nd|rd|th)\)/)
  let out = parts[0] ?? ''
  for (let i = 1; i < parts.length; i += 2) if (parts[i] === '1') out += ` ${parts[i + 1] ?? ''}`
  return out
    .split(/(?<=\.)\s+/)
    .filter((s) => !/^At \d+(?:st|nd|rd|th) level/i.test(s))
    .join(' ')
}

/**
 * What "You're trained in…" lines in the 1st-level choices add: armor and weapon categories,
 * plus saves they raise ("you have expert proficiency in Fortitude saves": a warpriest).
 */
export function subclassTraining(picks: Pf2eSubclassOption[]) {
  const armor = new Set<string>()
  const weapons = new Set<string>()
  const expertSaves = new Set<string>()
  let favored = false
  for (const p of picks) {
    for (const m of levelOneText(p.text).matchAll(
      /\bexpert proficiency in (Fortitude|Reflex|Will) saves\b/gi,
    ))
      expertSaves.add(m[1]!.toLowerCase())
    for (const m of levelOneText(p.text).matchAll(
      /\b(?:you're|you are|you become)(?: also)? trained in ([^.;]+)/gi,
    )) {
      const what = m[1]!.split(/,? and (?:you|gain)\b/i)[0]!.toLowerCase()
      if (/\barmor\b/.test(what))
        for (const k of ['light', 'medium', 'heavy']) if (what.includes(k)) armor.add(k)
      if (/\bweapons\b/.test(what))
        for (const k of ['simple', 'martial', 'advanced']) if (what.includes(k)) weapons.add(k)
      if (/favored weapon/.test(what)) favored = true
    }
  }
  return { armor, weapons: [...weapons], favored, expertSaves }
}

/**
 * Clerics and champions choose a deity at 1st level, and so does a hero whose 1st-level choice
 * serves one (an avenger rogue is "trained in your deity's favored weapon").
 */
export const needsDeity = (cls: Pf2eClassDef, picks: Pf2eSubclassOption[] = []) =>
  /\bdeity\b/i.test(levelOneFeatures(cls).join(', ')) ||
  picks.some((p) => /\byour deity's\b/i.test(levelOneText(p.text)))

/** Whether the build needs a deity: the class or its choices, or a background that serves one. */
export function wantsDeity(c: Pf2eCreation, data: Pf2eBuildData) {
  const { cls, background, subclassPicks } = resolve(c, data)
  return (!!cls && needsDeity(cls, subclassPicks)) || !!background?.deitySkill
}

/** Deities a cleric or champion can follow: those that grant a divine font. */
export const deityOptions = (data: Pf2eBuildData) =>
  data.deities.filter((d) => d.divineFont.length > 0)

/** `class2`: a 1st-level choice's bonus class feat (`bonusClassFeat`). */
export type Pf2eFeatSlot = 'ancestry' | 'class' | 'class2' | 'skill'

/**
 * A class whose 1st-level class feat is a special kind names it on the table: the summoner's
 * "evolution feat" is a summoner feat with the evolution trait.
 */
export function classFeatTrait(cls?: Pf2eClassDef) {
  const plainKinds = ['ancestry', 'skill', 'general', norm(cls?.name ?? '')]
  for (const f of levelOneFeatures(cls)) {
    const m = /^(\w+) feat$/.exec(norm(f.trim()))
    if (m && !plainKinds.includes(m[1]!)) return m[1]!.replace(/^\w/, (x) => x.toUpperCase())
  }
  return undefined
}

/**
 * A 1st-level choice's bonus class feat, with the trait it needs: "You gain a bonus 1st-level
 * barbarian feat" (the fury instinct, Player Core 2 p. 75), "an additional 1st-level wizard
 * class feat" (the school of unified magical theory, Player Core p. 200), "one 1st-level
 * spellshape wizard feat of your choice" (Experimental Spellshaping, p. 195).
 */
export function bonusClassFeat(cls?: Pf2eClassDef, picks: Pf2eSubclassOption[] = []) {
  if (!cls) return null
  const name = norm(cls.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(
    `\\byou gain (?:a bonus|an additional|one) 1st-level (?:(\\w+) )?${name} (?:class )?feat\\b`,
    'i',
  )
  for (const p of picks) {
    const m = re.exec(levelOneText(p.text))
    if (m) return { from: p.name, trait: m[1]?.replace(/^\w/, (x) => x.toUpperCase()) }
  }
  return null
}

/**
 * Feats chosen at 1st level: always an ancestry feat, plus what the class table lists, plus a
 * 1st-level choice's bonus class feat.
 */
export function featSlots(cls?: Pf2eClassDef, picks: Pf2eSubclassOption[] = []): Pf2eFeatSlot[] {
  const l1 = norm(levelOneFeatures(cls).join(', '))
  const slots: Pf2eFeatSlot[] = ['ancestry']
  if (cls && (l1.includes(`${norm(cls.name)} feat`) || classFeatTrait(cls))) slots.push('class')
  if (bonusClassFeat(cls, picks)) slots.push('class2')
  if (l1.includes('skill feat')) slots.push('skill')
  return slots
}

/**
 * The feat lists a heritage opens: its own, plus those its text names ("you can choose from
 * aiuvarin and elf feats", "from ardande feats, geniekin feats, and feats from your ancestry").
 */
export function heritageFeatLists(h?: Pf2eHeritageDef) {
  if (!h?.versatile) return []
  const clause = /choose from ([^.]+)/i.exec(plain(h.text))?.[1] ?? ''
  const words = [...clause.matchAll(/\b([a-z][\w-]*)(?= feats\b| and [a-z][\w-]* feats\b)/gi)]
    .map((m) => m[1]!.toLowerCase())
    .filter((w) => !['and', 'ancestry', 'your', 'the', 'those'].includes(w))
    .map((w) => w.replace(/^\w/, (x) => x.toUpperCase()))
  return [...new Set([h.name, ...words])]
}

/**
 * 1st-level feats for a slot; prerequisites are shown, not checked. A class slot leaves out the
 * feat the other class slot holds and the ones a choice grants (an order feat).
 */
export function featOptions(slot: Pf2eFeatSlot, c: Pf2eCreation, data: Pf2eBuildData) {
  const { ancestry, heritage, cls, subclassPicks } = resolve(c, data)
  const lists = [ancestry?.name, ...heritageFeatLists(heritage)].filter(Boolean)
  const trait = slot === 'class2' ? bonusClassFeat(cls, subclassPicks)?.trait : classFeatTrait(cls)
  const taken = new Set([
    ...grantedFeats(c, data).map((f) => f.id),
    ...(slot === 'class' ? [c.feats.class2] : slot === 'class2' ? [c.feats.class] : []),
  ])
  return data.feats.filter((f) => {
    if (f.level !== 1) return false
    if (slot === 'ancestry') return f.ancestries.some((a) => lists.includes(a))
    if (slot === 'class' || slot === 'class2')
      return (
        !!cls &&
        f.classes.includes(cls.name) &&
        (!trait || f.traits.includes(trait)) &&
        !taken.has(f.id)
      )
    return f.skill
  })
}

// --- Skills -------------------------------------------------------------------

export interface Pf2eSkillPlan {
  /** Skills the build makes trained without a choice (background, class, subclass, deity). */
  fixed: string[]
  /** "Either Nature or Occultism", "your choice of Acrobatics or Athletics". */
  groups: { options: string[]; count: number }[]
  /** Skills of the player's choice; one more for each fixed skill that was already trained. */
  free: number
  /** Lore skills the player names ("Lore related to the terrain you worked in"), with the book's words. */
  lores: { hint: string }[]
}

const splitSkills = (s: string) =>
  s
    .replace(/\.$/, '')
    .split(/,? (?:and|or) |, /)
    .map((x) => x.trim())
    .filter(isSkill)

/** A background's skill entry without links, AoN's `{{traits 160 "undead"}}` tags or "Lore Lore". */
const cleanEntry = (s: string) =>
  s
    .replace(/<[^>]*>/g, '')
    .replace(/\{\{\w+ \d+ "([^"]*)"\}\}/g, '$1')
    .replace(/\bLore Lore\b/g, 'Lore')
    .replace(/\s+/g, ' ')
    .trim()

/**
 * A background's skills: plain names are trained; "Genealogy Lore or Heraldry Lore" and the
 * data's `skillChoices` are choices (one with no options is a free pick of any skill); prose
 * like "Lore related to the terrain you worked in" is a Lore the player names.
 */
export function backgroundSkills(b: Pf2eBackgroundDef) {
  const fixed: string[] = []
  const groups: Pf2eSkillPlan['groups'] = (b.skillChoices ?? []).filter((g) => g.options.length)
  const free = (b.skillChoices ?? []).reduce((n, g) => n + (g.options.length ? 0 : g.count), 0)
  const lores: Pf2eSkillPlan['lores'] = []
  for (const entry of b.skills) {
    const clean = cleanEntry(entry)
    const head = (clean.split(/[.,(]/)[0] ?? '').trim().replace(/ skill$/, '')
    const either = head.split(/ or /)
    const named = (x: string) => isSkill(x) && !x.startsWith('Lore ') && !/^an? /.test(x)
    if (either.length > 1 && either.every(named)) groups.push({ options: either, count: 1 })
    else if (either.length === 1 && named(head)) fixed.push(head)
    else lores.push({ hint: clean.replace(/\.$/, '') })
  }
  return { fixed, groups, lores, free }
}

/** A Lore the player named, as the sheet writes it: "desert" → "Desert Lore". */
export const loreName = (s: string) => {
  const name = s.trim().replace(/\s*\blore$/i, '')
  return name ? `${name.replace(/^\w/, (x) => x.toUpperCase())} Lore` : ''
}

/** Lores a class trains at 1st level in its feature text ("You become trained in Undead Lore"). */
function classLores(cls: Pf2eClassDef) {
  return cls.features
    .filter((f) => f.level === 1 && !/daily preparations/i.test(f.text))
    .flatMap((f) => [
      ...plain(f.text).matchAll(
        /\b(?:become|are|you're) trained in ([A-Z][\w'-]*(?: [A-Z][\w'-]*)* Lore)\b/g,
      ),
    ])
    .map((m) => m[1]!)
}

/**
 * The attribute a Lore uses: Intelligence (Player Core p. 245), unless the class's text names
 * another ("you use Charisma as your modifier on Esoteric Lore checks", Thaumaturge).
 */
export function loreAttr(cls: Pf2eClassDef | undefined, lore: string): Pf2eAttr {
  for (const f of cls?.features ?? []) {
    const m =
      /\buse (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) as your modifier on ([A-Z][\w'-]*(?: [A-Z][\w'-]*)* Lore) checks/.exec(
        plain(f.text),
      )
    if (m && m[2] === lore) return ATTR_BY_NAME[m[1]!]!
  }
  return 'INT'
}

/** Trained skills at 1st level (Player Core p. 24, Step 7), from the class's printed lines. */
export function skillPlan(c: Pf2eCreation, data: Pf2eBuildData): Pf2eSkillPlan {
  const { background, cls, deity, subclassPicks } = resolve(c, data)
  const int = attributeMods(c, data).INT
  const bg = background
    ? backgroundSkills(background)
    : { fixed: [], groups: [], lores: [] as Pf2eSkillPlan['lores'], free: 0 }
  const fixed: string[] = [...new Set(bg.fixed)]
  const groups: Pf2eSkillPlan['groups'] = [...bg.groups]
  let free = bg.free
  const add = (s: string) => {
    if (fixed.includes(s)) free++
    else fixed.push(s)
  }
  for (const line of cls?.skills ?? []) {
    const body = line.replace(/^Trained in /, '')
    const extra = /skills equal to (\d+) plus your Intelligence modifier/.exec(body)
    if (extra) free += Math.max(0, Number(extra[1]) + int)
    else if (/determined by/.test(body)) continue
    else if (body.startsWith('your choice of '))
      groups.push({ options: splitSkills(body.slice(15)), count: 1 })
    else if (/ and either /.test(body)) {
      const [must = '', rest = ''] = body.split(/ and either /)
      splitSkills(must).forEach(add)
      groups.push({ options: splitSkills(rest), count: 1 })
    } else splitSkills(body).forEach(add)
  }
  if (cls) classLores(cls).forEach(add)
  if (cls && deity && needsDeity(cls, subclassPicks))
    for (const s of deity.skill.slice(0, 1)) add(s)
  // Raised by Belief: "You're trained in your deity's associated skill".
  if (deity && background?.deitySkill) for (const s of deity.skill.slice(0, 1)) add(s)
  for (const o of subclassPicks) {
    o.skills.forEach(add)
    // "You're trained in Society and one of the following skills of your choice: Arcana, …"
    const pick = /one of the following skills(?: of your choice)?: ([^.]+)/i.exec(
      levelOneText(o.text),
    )
    if (pick) groups.push({ options: splitSkills(pick[1]!), count: 1 })
  }
  // A choice whose options are all trained already becomes a free skill.
  const open = groups.filter((g) => {
    if (g.options.some((o) => !fixed.includes(o))) return true
    free += g.count
    return false
  })
  return { fixed, groups: open, free, lores: bg.lores }
}

/** Problems with the skill picks: each group and the free count filled, nothing doubled. */
export function skillProblems(c: Pf2eCreation, data: Pf2eBuildData) {
  const plan = skillPlan(c, data)
  const picks = c.skills.filter((s) => !plan.fixed.includes(s))
  const out: string[] = []
  let left = [...picks]
  for (const g of plan.groups) {
    const hit = left.filter((s) => g.options.includes(s)).slice(0, g.count)
    if (hit.length < g.count)
      out.push(
        g.count > 1
          ? `Choose ${g.count} of ${g.options.join(', ')}`
          : `Choose ${g.options.join(' or ')}`,
      )
    left = left.filter((s) => !hit.includes(s))
  }
  if (left.length !== plan.free)
    out.push(
      left.length < plan.free
        ? `Choose ${plan.free - left.length} more trained skill${plan.free - left.length === 1 ? '' : 's'}`
        : `Only ${plan.free} free skill${plan.free === 1 ? '' : 's'}: remove ${left.length - plan.free}`,
    )
  plan.lores.forEach((_, i) => {
    if (!loreName(c.lores?.[i] ?? '')) out.push('Name the Lore skill your background gives')
  })
  return out
}

/** Every skill the hero ends up trained in. */
export const trainedSkills = (c: Pf2eCreation, data: Pf2eBuildData) => {
  const plan = skillPlan(c, data)
  const named = plan.lores.map((_, i) => loreName(c.lores?.[i] ?? '')).filter(Boolean)
  return [...new Set([...plan.fixed, ...c.skills, ...named])]
}

// --- Spellcasting --------------------------------------------------------------

/** The four magical traditions (Player Core p. 297). */
export const PF2E_TRADITIONS = ['Arcane', 'Divine', 'Occult', 'Primal']

/** Level 1 feature text, then the picked subclasses' text, as plain words. */
const levelOneRules = (c: Pf2eCreation, data: Pf2eBuildData) => {
  const { cls, subclassPicks } = resolve(c, data)
  if (!cls) return { features: '', picks: '' }
  return {
    features: plain(
      cls.features
        .filter((f) => f.level === 1)
        .map((f) => f.text)
        .join(' '),
    ),
    picks: plain(subclassPicks.map((s) => levelOneText(s.text)).join(' ')),
  }
}

/**
 * The attribute a caster's spells use, from the class text: "your spell attack modifier and
 * spell DC are calculated using your Intelligence modifier" (a magus, whose key is STR or DEX).
 * "Since your key attribute is…" and a psychic's "the attribute stated in your subconscious
 * mind" mean the key attribute.
 */
export function spellAttribute(c: Pf2eCreation, data: Pf2eBuildData): Pf2eAttr {
  const { features } = levelOneRules(c, data)
  const named =
    /spell DCs? (?:are calculated using|use) your (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) modifier/i.exec(
      features,
    )
  const said =
    named && !/Since your key attribute/i.test(features) ? ATTR_BY_NAME[named[1]!] : undefined
  return said ?? c.keyAttribute
}

const NUMBER_WORD: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
}
const countWord = (w: string) => NUMBER_WORD[w.toLowerCase()] ?? Number(w)

/**
 * The spells a caster knows at 1st level when its text says more than the slots: a spellbook of
 * "your choice of 10 arcane cantrips and five 1st-rank arcane spells" (wizard, Player Core
 * p. 197; a magus's eight and five, Impossible Magic p. 11), a familiar that "starts off knowing
 * 10 cantrips, five 1st-rank spells" (witch, Player Core p. 178), a dirge of "eight occult
 * cantrips, the 1st-rank spell harm, and four other 1st-rank occult spells" (necromancer,
 * Impossible Magic p. 31), or a repertoire's "two 1st-rank spells of your choice and four
 * cantrips of your choice" (sorcerer, Player Core 2 p. 144). `named`: spells the text adds by
 * name (the dirge's harm). Null when the text says none.
 */
export function knownAtFirst(cls: Pf2eClassDef) {
  const text = plain(
    cls.features
      .filter((f) => f.level === 1)
      .map((f) => f.text)
      .join(' '),
  )
  const book =
    /(?:spellbook contains your choice of|familiar starts off knowing|dirge contains your choice of) (\w+) (?:\w+ )?cantrips(?:,| and) (?:the 1st-rank spell ([^,]+), and )?(\w+) (?:other )?1st-rank/i.exec(
      text,
    )
  if (book)
    return {
      cantrips: countWord(book[1]!),
      rank1: countWord(book[3]!),
      named: book[2] ? [book[2]] : [],
    }
  const learn =
    /At 1st level, you learn (\w+) 1st-rank (?:\w+ )?spells? of your choice and (\w+) (?:\w+ )?cantrips? of your choice/i.exec(
      text,
    )
  return learn
    ? { cantrips: countWord(learn[2]!), rank1: countWord(learn[1]!), named: [] as string[] }
    : null
}

/**
 * Spells a subclass lists by rank ("**Sorcerous Gifts**", "**Granted Spells**": "- **Cantrip**
 * Daze", "- **3rd** Vampiric Feast"), cantrips at 0.
 */
export function listedSpellNames(o: Pf2eSubclassOption): Record<number, string> {
  const block = /\*\*(?:Sorcerous Gifts|Granted Spells)\*\*([\s\S]*?)(?:\n\s*\n\*\*|$)/.exec(o.text)
  const out: Record<number, string> = {}
  for (const m of block?.[1]?.matchAll(/- \*\*(Cantrip|\d+(?:st|nd|rd|th))\*\*\s*([^\n]+)/g) ?? [])
    out[m[1] === 'Cantrip' ? 0 : Number.parseInt(m[1]!)] = m[2]!.trim()
  return out
}

/**
 * A wizard school's curriculum (Player Core p. 197): its spells by rank, cantrips at 0. Empty
 * for a choice without one (the school of unified magical theory, p. 200).
 */
export function curriculumOf(picks: Pf2eSubclassOption[]): Record<number, string[]> {
  const out: Record<number, string[]> = {}
  for (const p of picks) {
    const block = /\*\*Curriculum\*\*([\s\S]*?)(?:\n\s*\n\*\*|$)/.exec(p.text)?.[1] ?? ''
    for (const m of block.matchAll(
      /- (Cantrips|\d+)(?:st|nd|rd|th)?:\s*([^\n]+(?:\n(?!-)[^\n]+)*)/g,
    ))
      out[m[1] === 'Cantrips' ? 0 : Number(m[1])] = m[2]!
        .split(/,\s*/)
        .map((x) => x.trim())
        .filter(Boolean)
  }
  return out
}

/**
 * The curriculum spells a wizard adds: "one extra curriculum cantrip and one extra curriculum
 * spell of each rank you can cast" (a slot per rank), "two 1st-rank spells from the curriculum"
 * at 1st level and one "when you gain spell slots of a new rank" (Player Core p. 197). Null for
 * classes without a curriculum and for a school without one.
 */
export function curriculumRules(cls: Pf2eClassDef, picks: Pf2eSubclassOption[]) {
  const text = plain(cls.features.map((f) => f.text).join(' '))
  const list = curriculumOf(picks)
  if (!Object.keys(list).length) return null
  const first = /add (\w+) 1st-rank spells from the curriculum/i.exec(text)
  return {
    list,
    slots: /one extra curriculum spell of each rank you can cast/i.test(text),
    first: first ? countWord(first[1]!) : 0,
    newRank:
      /When you gain spell slots of a new rank, you also add an additional spell from your school's curriculum/i.test(
        text,
      ),
  }
}

/**
 * A spellcasting class's slots at a level: its spells-per-day row (found by level), plus a
 * curriculum slot at each rank it can cast that the curriculum has spells for (Player Core p.
 * 197; the table leaves them out).
 */
export function classSlotRow(cls: Pf2eClassDef, picks: Pf2eSubclassOption[], level: number) {
  const row = cls.spellSlots?.find((r) => r.level === level)
  if (!row) return undefined
  const curriculum = curriculumRules(cls, picks)
  if (!curriculum?.slots) return row
  return {
    ...row,
    slots: row.slots.map((n, i) => (n > 0 && curriculum.list[i + 1]?.length ? n + 1 : n)),
  }
}

/**
 * A class's second track of spell slots, printed after a plus sign in its table (`extra` on the
 * slot rows): an animist's apparition spellcasting, spontaneous, from the spells of the
 * apparitions attuned that day, all of them signature spells (War of Immortals p. 10). The sheet
 * keeps it as an `archetypeCasting` entry under `key`.
 */
export const EXTRA_TRACK: Record<string, { key: string; label: string; note: string }> = {
  Animist: {
    key: 'Apparition',
    label: 'Apparition spells',
    note: 'Apparition spellcasting: attune two apparitions in your daily preparations and add their spells to Apparition spells; every apparition spell is a signature spell (War of Immortals p. 10).',
  },
}

/**
 * A caster's 1st-level spellcasting (Player Core pp. 297–298, each class entry): the
 * tradition (a sorcerer's bloodline, witch's patron or summoner's eidolon sets it; a draconic
 * bloodline or dragon eidolon leaves it to the player, `traditionChoice`), prepared or
 * spontaneous (classes with a spell repertoire are spontaneous), the slots from the class's
 * spells-per-day table (its level 1 row, found by level, with a wizard's curriculum slot), and
 * how many cantrips and 1st-rank spells to choose: the spells the class knows when its text says
 * more than the slots (`knownAtFirst`: a spellbook, familiar or dirge), else one per slot. A
 * school of unified magical theory adds "one 1st-rank spell of your choice" (p. 200).
 * `curriculum`: the 1st-rank curriculum spells a wizard adds. `granted`: spells added without a
 * choice (a bloodline's sorcerous gift cantrip and 1st-rank spell, Player Core 2 p. 144; the
 * spell a witch's patron teaches, "your familiar learns _enfeeble_"; the necromancer's harm).
 */
export function spellcastingPlan(c: Pf2eCreation, data: Pf2eBuildData) {
  const { cls, deity, subclassPicks } = resolve(c, data)
  const row = cls ? classSlotRow(cls, subclassPicks, 1) : undefined
  if (!cls || !row) return null
  const l1 = norm(levelOneFeatures(cls).join(', '))
  // The choice that sets the tradition: its other options name one (bloodlines, eidolons).
  const setting = new Set(cls.subclasses.filter((s) => s.traditions.length).map((s) => s.kind))
  const setter = subclassPicks.find((s) => setting.has(s.kind))
  const fromPick = subclassPicks.find((s) => s.traditions.length)?.traditions[0]
  // A pick that sets the tradition but names none ("variable": a draconic exemplar, a dragon).
  const traditionChoice = cls.traditions.length !== 1 && !fromPick && !!setter
  const tradition =
    cls.traditions.length === 1
      ? cls.traditions[0]!
      : (fromPick ?? (traditionChoice && c.tradition ? c.tradition : ''))
  const fonts = l1.includes('divine font') ? (deity?.divineFont ?? []) : []
  const kind = l1.includes('spell repertoire') ? ('spontaneous' as const) : ('prepared' as const)
  const known = knownAtFirst(cls)
  const picksText = plain(subclassPicks.map((s) => levelOneText(s.text)).join(' '))
  const extra = /\badd one 1st-\s?rank spell of your choice to your spellbook\b/i.test(picksText)
    ? 1
    : 0
  const curriculum = curriculumRules(cls, subclassPicks)
  const named = [
    ...(known?.named ?? []),
    ...(kind === 'spontaneous'
      ? subclassPicks.flatMap((o) => {
          const listed = listedSpellNames(o)
          return [listed[0], listed[1]].filter((x): x is string => !!x)
        })
      : []),
    ...subclassPicks.flatMap((o) =>
      [...o.text.matchAll(/your familiar learns _([^_]+)_/gi)].map((m) => m[1]!),
    ),
  ]
  const granted = uniqueNames(
    named.map((n) => findSpellNamed(data, n)).filter((s): s is Pf2eSpellDef => !!s),
  )
  return {
    tradition,
    traditionChoice,
    kind,
    cantrips: known?.cantrips ?? row.cantrips,
    rank1: (known?.rank1 ?? row.slots[0] ?? 0) + extra,
    slots: row.slots,
    ...(row.extra && EXTRA_TRACK[cls.name] ? { extra: row.extra } : {}),
    fonts,
    ...(curriculum?.first
      ? { curriculum: { count: curriculum.first, names: curriculum.list[1] ?? [] } }
      : {}),
    ...(curriculum?.list[0]?.length ? { curriculumCantrips: curriculum.list[0] } : {}),
    granted,
  }
}

const isCantrip = (r: { id: string }, data: Pick<Pf2eBuildData, 'spells'>) =>
  data.spells.find((s) => s.id === r.id)?.kind === 'cantrip'

const findSpellNamed = (data: Pick<Pf2eBuildData, 'spells'>, name: string) => {
  const want = norm(name.replace(/[_*]/g, '').trim())
  return data.spells.find((s) => norm(s.name) === want)
}

/** The curriculum's 1st-rank spells a wizard adds two of at 1st level (Player Core p. 197). */
export function curriculumOptions(c: Pf2eCreation, data: Pf2eBuildData) {
  const names = new Set((spellcastingPlan(c, data)?.curriculum?.names ?? []).map(norm))
  return uniqueNames(data.spells.filter((s) => s.kind === 'spell' && names.has(norm(s.name))))
}

/** Common-or-better spells of the hero's tradition: cantrips, or 1st-rank spells. */
export function spellOptions(which: 'cantrip' | 'spell', c: Pf2eCreation, data: Pf2eBuildData) {
  const plan = spellcastingPlan(c, data)
  if (!plan?.tradition) return []
  return data.spells.filter(
    (s) =>
      s.kind === which &&
      (which === 'cantrip' || s.rank === 1) &&
      s.traditions.includes(plan.tradition),
  )
}

export const spellNamed = (text: string, name: string) =>
  new RegExp(`\\b${name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(text)

/**
 * A class's own spell: a focus spell, or a class cantrip (a composition, a hex cantrip). A
 * cantrip on a tradition's list that the data ties to a class only because a bloodline or
 * mystery grants it (Daze, Shield) is a spell, not one of these.
 */
export const isClassSpell = (s: Pf2eSpellDef, className: string) =>
  s.classes.includes(className) &&
  (s.kind === 'focus' || (s.kind === 'cantrip' && !s.traditions.length))

/** The class's focus spells and class cantrips up to 1st rank, once each. */
const classFocusSpells = (c: Pf2eCreation, data: Pf2eBuildData) => {
  const { cls } = resolve(c, data)
  if (!cls) return []
  return uniqueNames(data.spells.filter((s) => isClassSpell(s, cls.name) && s.rank <= 1))
}

/**
 * The sentence that leaves a focus spell to the player: "Choose either _shields of the
 * spirit_ or…" (a champion), "You learn your choice of the _patron's puppet_ hex or _phase
 * familiar_ hex" (a witch, Player Core p. 178).
 */
const FOCUS_CHOICE = /(?:\bChoose either\b|\bYou learn your choice of\b)[^.]*\./gi

/**
 * A focus spell the class text has the player choose: "Choose either _shields of the spirit_
 * or a spell based on your deity's divine font (_lay on hands_ if your deity allows heal,
 * _touch of the void_ if your deity allows harm)" (a champion's devotion spell). Spells the
 * deity's font rules out are left out.
 */
export function focusChoice(c: Pf2eCreation, data: Pf2eBuildData) {
  const { cls, deity } = resolve(c, data)
  const sentence = cls?.features
    .filter((f) => f.level === 1)
    .map((f) => f.text.replace(/\s+/g, ' ').match(FOCUS_CHOICE)?.[0])
    .find(Boolean)
  if (!sentence) return null
  const lower = sentence.replace(/[_*]/g, ' ').replace(/’/g, "'").toLowerCase()
  const options = classFocusSpells(c, data).filter((s) => {
    if (!spellNamed(lower, s.name)) return false
    const font = new RegExp(`${s.name.toLowerCase()}\\s+if your deity allows (heal|harm)`).exec(
      lower,
    )?.[1]
    return !font || !deity || deity.divineFont.map((f) => f.toLowerCase()).includes(font)
  })
  return options.length ? { options, count: 1 } : null
}

/**
 * Focus spells the 1st-level features and subclass picks grant: those of the class whose
 * name the features' text mentions (a bard's composition cantrips, a muse's spell…), except
 * the ones a "Choose either…" or "your choice of" leaves to the player (`focusChoice`), plus
 * those a choice grants that the data leaves out (a druidic order's spell, `subclassGrants`)
 * and the ones its granted feats name (Untamed Form's _untamed form_).
 */
export function creationFocusSpells(c: Pf2eCreation, data: Pf2eBuildData): Pf2eSpellDef[] {
  const { cls, subclassPicks } = resolve(c, data)
  if (!cls) return []
  const grants = subclassPicks.flatMap((o) => subclassGrants(o) ?? [])
  const text = [
    ...cls.features.filter((f) => f.level === 1).map((f) => f.text),
    ...subclassPicks.map((s) => s.text),
    ...grantedFeats(c, data).map((f) => f.text),
  ]
    .join(' ')
    .replace(/\s+/g, ' ')
    .replace(FOCUS_CHOICE, ' ')
    // Spell names are italic in the rules text (_courageous anthem_).
    .replace(/[_*]/g, ' ')
    .replace(/’/g, "'")
    .toLowerCase()
  const named = new Set(grants.flatMap((g) => g.focus).map(norm))
  return classFocusSpells(c, data).filter(
    (s) => spellNamed(text, s.name.replace(/’/g, "'")) || named.has(norm(s.name)),
  )
}

/** The class's focus spells and class cantrips up to 1st rank, to pick from. */
export function focusSpellOptions(c: Pf2eCreation, data: Pf2eBuildData) {
  return classFocusSpells(c, data)
}

/** The focus spells the build uses: the player's picks, or the ones the features name. */
export const chosenFocusSpells = (c: Pf2eCreation, data: Pf2eBuildData) =>
  c.focus
    ? uniqueNames(data.spells.filter((s) => c.focus!.includes(s.id)))
    : creationFocusSpells(c, data)

const COUNT: Record<string, number> = { one: 1, two: 2, three: 3 }

/**
 * Focus Points at 1st level, from the text: "you start with a focus pool of 2 Focus Points"
 * (a psychic, whose psi cantrips cost none), "you also gain a focus pool of 1 Focus Point" (a
 * champion), and at least one point per focus spell that costs one, up to 3 (p. 298): an
 * untamed druid's two order spells make two.
 */
export function focusPool(c: Pf2eCreation, data: Pf2eBuildData) {
  const { features, picks } = levelOneRules(c, data)
  const said = [...`${features} ${picks}`.matchAll(/(?:start with|gain) a focus pool of (\w+)/gi)]
    .map((m) => COUNT[m[1]!.toLowerCase()] ?? Number(m[1]))
    .filter((n) => n > 0)
  const spells = chosenFocusSpells(c, data)
  const cantrips = new Set(spells.filter((f) => f.traits.includes('Cantrip')).map((f) => f.id))
  const counted = focusPoolMax(
    spells.map((f) => ({ id: f.id, name: f.name, rank: f.rank })),
    cantrips,
  )
  return Math.min(3, Math.max(counted, ...said))
}

// --- Proficiencies --------------------------------------------------------------

export interface WeaponRule {
  rank: Pf2eRank
  categories: string[]
  groups?: string[]
  names?: string[]
}

/**
 * The class's weapon proficiencies, from lines like "Expert in simple and martial weapons",
 * plus what the 1st-level choices train (a reaper's martial weapons, an avenger's favored one).
 */
export function weaponRules(
  cls: Pf2eClassDef,
  deity?: Pf2eDeityDef,
  picks: Pf2eSubclassOption[] = [],
): WeaponRule[] {
  const rules: WeaponRule[] = []
  const training = subclassTraining(picks)
  if (training.weapons.length) rules.push({ rank: 'T', categories: training.weapons })
  if (training.favored && deity)
    rules.push({ rank: 'T', categories: [], names: deity.favoredWeapons })
  for (const line of cls.attacks) {
    const m = /^(\w+) in (.+)$/.exec(line)
    const rank = RANK_WORD[m?.[1] ?? '']
    if (!m || !rank) continue
    const what = m[2]!.toLowerCase()
    if (what.includes('favored weapon')) {
      if (deity) rules.push({ rank, categories: [], names: deity.favoredWeapons })
      continue
    }
    const categories = ['simple', 'martial', 'advanced', 'unarmed'].filter((k) => what.includes(k))
    const groups = /firearms and crossbows/.test(what) ? ['Firearm', 'Crossbow'] : undefined
    rules.push({ rank, categories, ...(groups ? { groups } : {}) })
  }
  return rules
}

export function weaponRank(
  w: Pf2eWeaponDef,
  cls: Pf2eClassDef,
  deity?: Pf2eDeityDef,
  picks: Pf2eSubclassOption[] = [],
): Pf2eRank {
  const category = w.category.toLowerCase()
  return weaponRules(cls, deity, picks).reduce<Pf2eRank>((best, r) => {
    const named = r.names?.includes(w.name)
    const fits = r.categories.includes(category) && (!r.groups || r.groups.includes(w.group))
    return named || fits ? higher(r.rank, best) : best
  }, 'U')
}

/**
 * Rank in an armor category (`unarmored`, `light`, `medium`, `heavy`), from the class lines and
 * the 1st-level choices ("You're trained in light and medium armor": a warpriest, a ruffian).
 */
export function armorRank(
  cls: Pf2eClassDef,
  category: string,
  picks: Pf2eSubclassOption[] = [],
): Pf2eRank {
  const want = category.toLowerCase()
  const start: Pf2eRank = subclassTraining(picks).armor.has(want) ? 'T' : 'U'
  return cls.defenses.reduce<Pf2eRank>((best, line) => {
    const m = /^(\w+) in (.+)$/.exec(line)
    const rank = RANK_WORD[m?.[1] ?? '']
    if (!m || !rank) return best
    const what = m[2]!.toLowerCase()
    const all = /all armor/.test(what) && want !== 'unarmored'
    const named = want === 'unarmored' ? /unarmored/.test(what) : what.includes(`${want} armor`)
    return all || named ? higher(rank, best) : best
  }, start)
}

const unarmedRank = (cls: Pf2eClassDef) =>
  weaponRules(cls).reduce<Pf2eRank>(
    (best, r) => (r.categories.includes('unarmed') ? higher(r.rank, best) : best),
    'U',
  )

// --- Gear -----------------------------------------------------------------------

/** Highest item level a 1st-level hero can buy (Player Core p. 25: items of your level or lower). */
export const GEAR_MAX_LEVEL = 1

/** Ammunition needs no proficiency and makes no Strike of its own. */
export const isAmmunition = (w: Pf2eWeaponDef) => w.category === 'Ammunition'

/** One record per name (the data repeats a few reprints), in data order. */
export const uniqueNames = <T extends { name: string }>(list: T[]) =>
  list.filter((x, i) => list.findIndex((y) => y.name === x.name) === i)

/**
 * What the Gear step sells: level 0–1 items, no unarmed attacks (every hero has a fist), and
 * the other gear and consumables with a Price (Player Core pp. 287–295, GM Core chapter 11).
 * Scrolls are left to the sheet, where the spell in one is chosen.
 */
export function gearOptions(
  data: Pick<Pf2eBuildData, 'armor' | 'shields' | 'weapons' | 'gear' | 'consumables'>,
) {
  const buyable = <T extends { level: number; name: string }>(list: T[]) =>
    uniqueNames(list.filter((x) => x.level <= GEAR_MAX_LEVEL))
  return {
    armor: buyable(data.armor),
    shields: buyable(data.shields),
    weapons: buyable(data.weapons).filter((w) => w.category !== 'Unarmed'),
    items: buyable([...(data.gear ?? []), ...(data.consumables ?? [])]).filter(
      (i) => i.price > 0 && i.kind !== 'scroll',
    ),
  }
}

/** The other gear picked, with how many of each. */
const pickedItems = (c: Pf2eCreation, data: Pf2eBuildData) =>
  (c.items ?? []).flatMap((p) => {
    const def: Pf2eItemDef | undefined =
      byId(data.gear ?? [], p.id) ?? byId(data.consumables ?? [], p.id)
    return def ? [{ def, count: Math.max(1, p.count) }] : []
  })

/** Armor and weapons picked that the hero isn't trained in (ammunition needs no training). */
export function untrainedGear(c: Pf2eCreation, data: Pf2eBuildData) {
  const { cls, deity, subclassPicks } = resolve(c, data)
  if (!cls) return []
  const armor = byId(data.armor, c.armor)
  return [
    ...(armor && armorRank(cls, armor.category, subclassPicks) === 'U' ? [armor] : []),
    ...c.weapons
      .map((id) => byId(data.weapons, id))
      .filter(present)
      .filter((w) => !isAmmunition(w) && weaponRank(w, cls, deity, subclassPicks) === 'U'),
  ]
}

export function gearCost(c: Pf2eCreation, data: Pf2eBuildData) {
  const items = [
    byId(data.armor, c.armor),
    byId(data.shields, c.shield),
    ...c.weapons.map((id) => byId(data.weapons, id)),
  ]
  const other = pickedItems(c, data).reduce((sum, p) => sum + p.def.price * p.count, 0)
  return items.reduce((sum, i) => sum + (i?.price ?? 0), other)
}

/**
 * What a Strike adds from attributes: DEX to ranged attacks, the better of STR and DEX with
 * finesse, else STR; STR to melee and thrown damage, half of a positive STR with propulsive.
 */
export function strikeAttributes(
  traits: string[],
  ranged: boolean,
  mods: Record<Pf2eAttr, number>,
) {
  const finesse = traits.includes('Finesse')
  const thrown = traits.some((t) => t.startsWith('Thrown'))
  const propulsive = traits.includes('Propulsive')
  const attr: Pf2eAttr = ranged || (finesse && mods.DEX > mods.STR) ? 'DEX' : 'STR'
  const damage =
    !ranged || thrown
      ? mods.STR
      : propulsive
        ? mods.STR > 0
          ? Math.floor(mods.STR / 2)
          : mods.STR
        : 0
  return { attr, attack: mods[attr], damage }
}

function strike(
  name: string,
  traits: string[],
  die: string,
  types: string[],
  ranged: boolean,
  rank: Pf2eRank,
  mods: Record<Pf2eAttr, number>,
): Pf2eStrike {
  const { attr, attack, damage } = strikeAttributes(traits, ranged, mods)
  return {
    name,
    bonus: proficiency(rank) + attack,
    agile: traits.includes('Agile'),
    attr,
    ranged,
    rank,
    dmg: damage ? `${die}${damage > 0 ? '+' : ''}${damage}` : die,
    type: types.join('/'),
    traits: traits.join(', '),
  }
}

// --- Problems and the sheet ---------------------------------------------------

/** What is missing, by builder step: ancestry, background, class, attributes, skills & feats, gear. */
export function creationProblems(c: Pf2eCreation, data: Pf2eBuildData) {
  const { ancestry, heritage, background, cls, deity, subclassPicks } = resolve(c, data)
  const ancestryStep = [
    ancestry ? '' : 'Choose an ancestry',
    heritage ? '' : 'Choose a heritage',
  ].filter(Boolean)
  const classStep: string[] = []
  if (!cls) classStep.push('Choose a class')
  else {
    // In the order the step shows them: the subclass choices come before the deity list.
    for (const ch of subclassChoices(cls)) {
      const n = (c.subclasses[ch.key] ?? []).length
      if (n < ch.count.min || n > ch.count.max)
        classStep.push(
          ch.count.min === ch.count.max
            ? `Choose ${ch.count.min === 1 ? 'a' : ch.count.min} ${ch.label.toLowerCase()}`
            : `Choose ${ch.count.min}–${ch.count.max} for ${ch.label.toLowerCase()}`,
        )
    }
    if (needsDeity(cls, subclassPicks) && !deity) classStep.push('Choose a deity')
  }
  // Raised by Belief asks for the deity on the Background step, unless the class already did.
  const backgroundDeity =
    !!background?.deitySkill && !deity && !(cls && needsDeity(cls, subclassPicks))
  const trait = classFeatTrait(cls)
  const bonus = bonusClassFeat(cls, subclassPicks)
  const featStep = [
    ...skillProblems(c, data),
    ...featSlots(cls, subclassPicks)
      .filter((s) => !c.feats[s])
      .map((s) => {
        if (s === 'class2')
          return `Choose the bonus ${bonus?.trait ? `${bonus.trait.toLowerCase()} ` : ''}class feat from ${bonus?.from}`
        const kind = s === 'class' && trait ? trait.toLowerCase() : s
        return `Choose ${/^[aeiou]/.test(kind) ? 'an' : 'a'} ${kind} feat`
      }),
  ]
  const cost = gearCost(c, data)
  const untrained = untrainedGear(c, data)
  return {
    spells: spellProblems(c, data),
    ancestry: ancestryStep,
    background: background
      ? [...(backgroundDeity ? ['Choose a deity'] : []), ...backgroundBoostProblems(c, data)]
      : ['Choose a background'],
    class: classStep,
    attributes:
      ancestry && background && cls ? boostProblems(c, data) : ['Finish the steps before'],
    skills: cls && background ? featStep : ['Finish the steps before'],
    gear: [
      ...(untrained.length
        ? [`Not trained in ${untrained.map((g) => g.name).join(', ')}: pick something else`]
        : []),
      ...(cost > STARTING_CP ? [`That gear costs ${cost / 100} gp; you have 15 gp`] : []),
    ],
  }
}

/**
 * What the spells step still needs: the cantrips and 1st-rank spells `spellcastingPlan` asks
 * for, a wizard's curriculum spells, a divine font.
 */
export function spellProblems(c: Pf2eCreation, data: Pf2eBuildData) {
  const plan = spellcastingPlan(c, data)
  const choice = focusChoice(c, data)
  const focusOut =
    choice &&
    chosenFocusSpells(c, data).filter((s) => choice.options.some((o) => o.id === s.id)).length !==
      choice.count
      ? [`Choose one of ${choice.options.map((o) => o.name).join(', ')}`]
      : []
  if (!plan) return focusOut
  if (!plan.tradition)
    return [
      plan.traditionChoice
        ? 'Choose your tradition'
        : 'Choose the option that sets your tradition first (class step)',
    ]
  const out: string[] = [...focusOut]
  const n = (ids?: string[]) => ids?.length ?? 0
  if (n(c.spells?.cantrips) !== plan.cantrips) out.push(`Choose ${plan.cantrips} cantrips`)
  if (n(c.spells?.rank1) !== plan.rank1)
    out.push(`Choose ${plan.rank1} 1st-rank spell${plan.rank1 === 1 ? '' : 's'}`)
  if (plan.curriculum) {
    const allowed = new Set(curriculumOptions(c, data).map((s) => s.id))
    const picked = c.spells?.curriculum ?? []
    if (picked.length !== plan.curriculum.count || picked.some((id) => !allowed.has(id)))
      out.push(`Choose ${plan.curriculum.count} 1st-rank curriculum spells`)
  }
  if (plan.fonts.length > 1 && !c.font)
    out.push(`Choose your divine font: ${plan.fonts.join(' or ')}`)
  return out
}

export const featEntry = (
  type: string,
  r: Pf2eRecord & { actions?: Pf2eActionCost; frequency?: string; trigger?: string },
  level = 1,
): Pf2eFeat => ({
  type,
  level: String(level),
  action: actionGlyph(r.actions),
  name: r.name,
  desc: r.text,
  id: r.id,
  ...(r.frequency ? { frequency: r.frequency } : {}),
  ...(r.trigger ? { trigger: r.trigger } : {}),
})

const GLYPH_COST: Record<string, Pf2eActionCost> = {
  '◆': 1,
  '◆◆': 2,
  '◆◆◆': 3,
  '↺': 'reaction',
  '◇': 'free',
}

/**
 * A class feature's action, which the feature itself doesn't record: the action it embeds
 * ("## Reactive Strike ↺" with its Trigger line), or the feat of the same name it grants
 * (Shield Block).
 */
export function featureAction(f: { name: string; text: string }, data: Pf2eBuildData) {
  const esc = f.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const glyph = new RegExp(`^#+ ${esc} ([◆↺◇]+)`, 'm').exec(f.text)?.[1]
  if (glyph) {
    const trigger = /^\*\*Trigger\*\* (.+)$/m.exec(f.text)?.[1]
    return { actions: GLYPH_COST[glyph], ...(trigger ? { trigger } : {}) }
  }
  const feat = data.feats.find((x) => x.name === f.name && x.actions)
  return feat
    ? {
        actions: feat.actions,
        ...(feat.trigger ? { trigger: feat.trigger } : {}),
        ...(feat.frequency ? { frequency: feat.frequency } : {}),
      }
    : {}
}

export const GENERIC_FEATURE =
  /^(Ancestry and Background|Attribute Boosts|Initial Proficiencies|Skill Feats|General Feats|Skill Increases|Ancestry Feats|.+ Feats)$/i

/**
 * Armor's check and Speed penalties (Player Core p. 271). Meeting its Strength value removes
 * the check penalty and cuts the Speed penalty by 5 feet; a shield's Speed penalty always
 * applies. The check penalty hits Strength and Dexterity skills, except checks with the
 * attack trait.
 */
export function armorPenalties(
  mods: Record<Pf2eAttr, number>,
  armor?: Pf2eArmorDef,
  shield?: Pf2eShieldDef,
) {
  const strong = armor?.strength !== undefined && mods.STR >= armor.strength
  const check = armor && !strong ? armor.checkPenalty : 0
  const armorSpeed = armor ? Math.min(0, armor.speedPenalty + (strong ? 5 : 0)) : 0
  const shieldSpeed = shield?.speedPenalty ?? 0
  const notes = [
    check
      ? `${armor!.name}: ${check} to Strength and Dexterity skill checks (not attack-trait checks)`
      : '',
    armorSpeed ? `${armor!.name}: ${armorSpeed} ft Speed` : '',
    shieldSpeed ? `${shield!.name}: ${shieldSpeed} ft Speed` : '',
  ].filter(Boolean)
  return { check, speed: armorSpeed + shieldSpeed, notes }
}

/**
 * Speeds as the sheet writes them: the land Speed (a heritage's own when it gives one, as an
 * awakened animal's does) less armor and shields, never under 5 feet, then the other speeds the
 * heritage grants ("20 ft, climb 20 ft").
 */
export function speedLine(ancestry: Pf2eAncestryDef, heritage?: Pf2eHeritageDef, penalty = 0) {
  const land = heritage?.speeds?.land ?? ancestry.speed
  const other = Object.entries(heritage?.speeds ?? {})
    .filter(([k, v]) => k !== 'land' && v)
    .map(([k, v]) => `${k} ${v} ft`)
  return [land ? `${Math.max(5, land + penalty)} ft` : '', ...other].filter(Boolean).join(', ')
}

/** The level 1 sheet the choices make (Player Core Steps 3–10). */
export function buildPf2eSheet(c: Pf2eCreation, data: Pf2eBuildData): Pf2eSheet {
  const { ancestry, heritage, background, cls, deity, subclassPicks: picked } = resolve(c, data)
  if (!ancestry || !heritage || !background || !cls)
    throw new Error('A PF2e build needs an ancestry, heritage, background and class')
  const sheet = defaultSheet('pf2e')
  const mods = attributeMods(c, data)
  const trained = trainedSkills(c, data)
  const level = 1

  const armor: Pf2eArmorDef | undefined = byId(data.armor, c.armor)
  const armorCategory = armor?.category ?? 'Unarmored'
  const acRank = armorRank(cls, armorCategory, picked)
  const dex = armor?.dexCap === undefined ? mods.DEX : Math.min(mods.DEX, armor.dexCap)
  const ac = 10 + dex + proficiency(acRank) + (armor?.ac ?? 0)

  const expertSaves = subclassTraining(picked).expertSaves
  const save = (label: string, classRank: Pf2eRank, attr: Pf2eAttr) => {
    const rank = expertSaves.has(label.toLowerCase()) ? higher('E', classRank) : classRank
    return { label, rank, value: proficiency(rank) + mods[attr] }
  }
  const perception = proficiency(cls.perception) + mods.WIS
  const lores = trained.filter((s) => s.endsWith(' Lore'))

  const weapons = c.weapons.map((id) => byId(data.weapons, id)).filter(present)
  const shield = byId(data.shields, c.shield)
  const penalty = armorPenalties(mods, armor, shield)
  const subclassPicks = subclassChoices(cls).flatMap((ch) =>
    cls.subclasses.filter((s) => (c.subclasses[ch.key] ?? []).includes(s.id)),
  )
  const feats = (['ancestry', 'class', 'class2', 'skill'] as const)
    .map((slot) => [slot, byId(data.feats, c.feats[slot])] as const)
    .filter((e): e is readonly [Pf2eFeatSlot, Pf2eFeatDef] => !!e[1])
  const FEAT_TYPE: Record<Pf2eFeatSlot, string> = {
    ancestry: 'Ancestry feat',
    class: 'Class feat',
    class2: 'Class feat',
    skill: 'Skill feat',
  }
  const backgroundFeats = background.feats
    .map((name) => data.feats.find((f) => f.name === name))
    .filter(present)
  const extraLanguages = Math.max(0, mods.INT)
  const spellRef = (id: string) => {
    const sp = data.spells.find((x) => x.id === id)
    return sp ? [{ id: sp.id, name: sp.name, rank: sp.rank }] : []
  }
  const plan = spellcastingPlan(c, data)
  const picked1 = (c.spells?.rank1 ?? []).flatMap(spellRef)
  const curriculum = plan?.curriculum ? (c.spells?.curriculum ?? []).flatMap(spellRef) : []
  const granted = (plan?.granted ?? []).map((sp) => ({ id: sp.id, name: sp.name, rank: sp.rank }))
  const known = (list: Pf2eSpellRef[]) =>
    list.filter((x, i) => list.findIndex((y) => y.id === x.id) === i)
  const rank1 = known([...picked1, ...curriculum, ...granted.filter((g) => !isCantrip(g, data))])
  const cantrips = known([
    ...(c.spells?.cantrips ?? []).flatMap(spellRef),
    ...granted.filter((g) => isCantrip(g, data)),
  ])
  const slots = plan ? slotsFor(plan.slots, plan.kind) : []
  // A prepared caster starts with the 1st-rank picks in its 1st-rank slots, a curriculum spell
  // in the curriculum slot.
  const prepare = curriculum.length
    ? [...picked1.slice(0, Math.max(0, (slots[0]?.max ?? 0) - 1)), curriculum[0]!]
    : picked1
  slots[0]?.prepared?.forEach((p, i) => (p.id = prepare[i]?.id ?? null))
  const font = plan?.fonts.length ? (plan.fonts.length === 1 ? plan.fonts[0] : c.font) : undefined
  const focusDefs = chosenFocusSpells(c, data)
  const focusSpells = focusDefs.map((f) => ({ id: f.id, name: f.name, rank: f.rank }))
  const focusMax = focusPool(c, data)
  const spent = gearCost(c, data)
  const left = STARTING_CP - spent

  return {
    ...sheet,
    lineage: ancestry.name,
    heritage: heritage.name,
    background: background.name,
    class: cls.name,
    subclass: subclassPicks.map((s) => s.name).join(', '),
    deity: deity?.name ?? '',
    keyAttr: c.keyAttribute,
    attrs: mods,
    hpPerLevel: cls.hp,
    hpMax: ancestry.hp + cls.hp + mods.CON,
    hp: ancestry.hp + cls.hp + mods.CON,
    ac,
    acRank,
    saves: [
      save('Fortitude', cls.saves.fortitude, 'CON'),
      save('Reflex', cls.saves.reflex, 'DEX'),
      save('Will', cls.saves.will, 'WIS'),
      { label: 'Perception', rank: cls.perception, value: perception },
      { label: 'Class DC', rank: 'T', value: 10 + proficiency('T') + mods[c.keyAttribute] },
    ],
    initMod: perception,
    passivePerception: 10 + perception,
    speed: speedLine(ancestry, heritage, penalty.speed),
    skills: [
      ...PF2E_SKILLS.filter(([n]) => n !== 'Lore').map(([name, attr]) => {
        const rank: Pf2eRank = trained.includes(name) ? 'T' : 'U'
        const check = attr === 'STR' || attr === 'DEX' ? penalty.check : 0
        return { name, attr, rank, value: proficiency(rank, level) + mods[attr] + check }
      }),
      ...(lores.length ? lores : ['Lore']).map((name) => {
        const rank: Pf2eRank = trained.includes(name) ? 'T' : 'U'
        const attr = loreAttr(cls, name)
        return { name, attr, rank, value: proficiency(rank, level) + mods[attr] }
      }),
    ],
    strikes: [
      strike(
        'Fist',
        ['Agile', 'Finesse', 'Nonlethal', 'Unarmed'],
        '1d4',
        ['Bludgeoning'],
        false,
        unarmedRank(cls),
        mods,
      ),
      ...weapons
        .filter((w) => !isAmmunition(w))
        .map((w) =>
          strike(
            w.name,
            w.traits,
            w.damage,
            w.damageTypes,
            w.type === 'Ranged',
            weaponRank(w, cls, deity, picked),
            mods,
          ),
        ),
    ],
    shield: shield
      ? {
          name: shield.name,
          ac: shield.ac,
          hardness: shield.hardness,
          hp: shield.hp,
          hpMax: shield.hp,
          bt: Math.floor(shield.hp / 2),
          raised: false,
        }
      : sheet.shield,
    feats: [
      featEntry('Heritage', heritage),
      ...cls.features
        .filter((f) => f.level === 1 && !GENERIC_FEATURE.test(f.name))
        .map((f) =>
          featEntry('Class feature', {
            ...f,
            ...featureAction(f, data),
            source: cls.source,
            rarity: 'common',
            traits: [],
          }),
        ),
      ...subclassPicks.map((s) =>
        featEntry(
          shortKind(cls, s.kind).replace(/^\w/, (x) => x.toUpperCase()),
          s,
        ),
      ),
      ...feats.map(([slot, f]) => featEntry(FEAT_TYPE[slot], f)),
      ...grantedFeats(c, data).map((f) => featEntry('Class feat', f)),
      ...backgroundFeats.map((f) => featEntry('Skill feat (background)', f)),
    ],
    inventory: [
      ...(armor ? [itemFromDef({ set: 'armor', def: armor })] : []),
      ...(shield ? [itemFromDef({ set: 'shields', def: shield })] : []),
      ...weapons.map((w) => itemFromDef({ set: 'weapons', def: w })),
      ...pickedItems(c, data).map((p) => itemFromDef({ set: 'item', def: p.def }, p.count)),
    ],
    coins: { gp: Math.floor(left / 100), sp: Math.floor((left % 100) / 10), cp: left % 10 },
    bulkLimit: 5 + mods.STR,
    notes: [
      `Languages: ${ancestry.languages.join(', ')}${extraLanguages ? ` (+${extraLanguages} of your choice)` : ''}`,
      ...penalty.notes,
      ...[ancestry, heritage, ...picked].filter((r) => r.gap).map((r) => `${r.name}: ${r.gap}`),
      ...(plan?.extra ? [EXTRA_TRACK[cls.name]!.note] : []),
      ...(plan?.curriculumCantrips
        ? [
            `Curriculum: one extra cantrip (${plan.curriculumCantrips.join(' or ')}) and one extra spell of each rank you can cast, from your school's curriculum (Player Core p. 197).`,
          ]
        : []),
    ].join('\n'),
    ...(plan?.tradition
      ? {
          spellcasting: {
            tradition: plan.tradition,
            kind: plan.kind,
            attr: spellAttribute(c, data),
            rank: 'T' as const,
            cantrips,
            spells: rank1,
            slots,
            ...(font ? { font: { spell: font, max: fontSlots(1), used: 0 } } : {}),
          },
        }
      : {}),
    ...(plan?.tradition && plan.extra
      ? {
          archetypeCasting: [
            {
              archetype: EXTRA_TRACK[cls.name]!.key,
              label: EXTRA_TRACK[cls.name]!.label,
              tradition: plan.tradition,
              kind: 'spontaneous' as const,
              attr: spellAttribute(c, data),
              rank: 'T' as const,
              cantrips: [],
              spells: [],
              slots: slotsFor(plan.extra.slots, 'spontaneous'),
            },
          ],
        }
      : {}),
    ...(focusSpells.length
      ? { focusSpells, focus: { max: focusMax, current: focusMax, note: '' } }
      : {}),
    classSlug: cls.slug,
    creation: c,
  }
}
