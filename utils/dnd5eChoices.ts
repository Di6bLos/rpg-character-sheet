// Choices a 5e (2024) hero makes again in play, and what they do while they hold. Two kinds:
// `build` choices are picks the builder already records (`sheet.choices`), changed after the rest
// the feature names and then the sheet is rebuilt at its level (utils/dnd5eChoiceEdit.ts), so
// Resistances, spells, Speed and senses follow from the data: Fiendish Resilience's damage type,
// Circle of the Land's land (Nature's Ward and the circle spells), Dread Allegiance's god,
// Transmuter's Stone's benefit. `play` choices live in `sheet.picksNow` and turn into standing
// modifiers here (utils/dnd5eModifiers.ts adds them): which Mystic Brew the monk drank, Elemental
// Epitome's Resistance, the skill Whispers of the Dead or Severed from Dreams lends, and who
// holds the Transmuter's Stone. Pure, and no imports from the engine (the engine imports this).
import type { Dnd5eSheet } from '~/types/sheets'
import type { Dnd5eModifier, Dnd5eModifierHero } from '~/utils/dnd5eModifiers'
import { hasEffect } from '~/utils/dnd5eEffects'
import { summonResistances } from '~/utils/dnd5eSummonRules'

export interface Dnd5ePlayChoice {
  /** The feature by its sheet name (tests/dnd5eRules.test.ts checks it is in the data). */
  feature: string
  label: string
  /** When it may change, as the feature says. */
  when: string
  /**
   * `build`: the builder's pick (its key ends `:<key>:0`, its options are the feature's in the
   * data); `play`: kept in `picksNow[feature]`, from `options` (`skills`: any skill).
   */
  how: 'build' | 'play'
  key?: string
  options?: string[] | 'skills'
  /** Rests that clear a `play` choice (the brew is gone, the borrowed skill fades). */
  clears?: 'short' | 'long'
  /** What it does, in a line. */
  note: string
}

const ELEMENTS = ['Acid', 'Cold', 'Fire', 'Lightning', 'Thunder']

export const DND5E_PLAY_CHOICES: Dnd5ePlayChoice[] = [
  {
    feature: 'Fiendish Resilience',
    label: 'Resistance',
    when: 'After a Short or Long Rest',
    how: 'build',
    key: 'fiendish-resilience',
    note: 'Resistance to the damage type you choose (not Force) until you choose another.',
  },
  {
    feature: 'Circle of the Land Spells',
    label: 'Land',
    when: 'After a Long Rest',
    how: 'build',
    key: 'circle-of-the-land-spells',
    note: 'Your land sets your circle spells and, from level 10, Nature’s Ward’s Resistance.',
  },
  {
    feature: 'Dread Allegiance',
    label: 'Allegiance',
    when: 'After a Long Rest',
    how: 'build',
    key: 'dread-allegiance',
    note: 'The god you serve sets a Resistance and a cantrip.',
  },
  {
    feature: 'Transmuter’s Stone',
    label: 'Benefit',
    when: 'After a Long Rest, or a Transmutation spell cast with a slot',
    how: 'build',
    key: 'transmuters-stone',
    note: 'The stone gives its holder CON save proficiency and the benefit you choose.',
  },
  {
    feature: 'Transmuter’s Stone',
    label: 'Held by',
    when: 'Whenever you hand it over',
    how: 'play',
    options: ['You', 'An ally'],
    note: 'Only its holder gets the stone’s benefits.',
  },
  {
    feature: 'Mystic Brew',
    label: 'Brew drunk',
    when: 'After a Short or Long Rest (it lasts 1 hour)',
    how: 'play',
    options: ['Cinnamon Dragon', 'Heavenly Spirit', 'Refreshing Dip'],
    clears: 'short',
    note: 'The brew you drank works until your next rest; Heavenly Spirit gives its two Resistances.',
  },
  {
    feature: 'Elemental Epitome',
    label: 'Resistance',
    when: 'Each of your turns, while Elemental Attunement lasts',
    how: 'play',
    options: ELEMENTS,
    note: 'Resistance to the element you choose while attuned.',
  },
  {
    feature: 'Whispers of the Dead',
    label: 'Borrowed skill',
    when: 'After a Short or Long Rest',
    how: 'play',
    options: 'skills',
    note: 'Proficiency in a skill you lack until you choose another.',
  },
  {
    feature: 'Severed from Dreams',
    label: 'Dreamed skill',
    when: 'After a Long Rest',
    how: 'play',
    options: 'skills',
    clears: 'long',
    note: 'Proficiency in a skill of your choice until your next Long Rest.',
  },
]

export const STONE_HOLDER = 'Transmuter’s Stone'

const picked = (s: Dnd5eSheet, feature: string) => s.picksNow?.[feature] ?? []

/** The builder's pick for a `build` choice: its key in `sheet.choices` and its value. */
export function buildPick(
  s: Pick<Dnd5eSheet, 'choices'>,
  key: string,
): { key: string; value: string[] } | null {
  const found = Object.entries(s.choices ?? {}).find(([k]) => k.endsWith(`:${key}:0`))
  return found ? { key: found[0], value: found[1] } : null
}

/** A nested pick under the builder's pick (Transmuter's Stone's Resistance type). */
export function nestedPick(s: Pick<Dnd5eSheet, 'choices'>, key: string): string[] {
  return Object.entries(s.choices ?? {}).find(([k]) => k.includes(`:${key}:0>`))?.[1] ?? []
}

/**
 * What the `play` choices do now, as modifiers: the Heavenly Spirit brew's two Resistances (its
 * types the builder recorded), Elemental Epitome's while attuned, a borrowed skill's Proficiency
 * Bonus, and, while an ally holds the Transmuter's Stone, its CON save and Speed taken back. With
 * them, the Resistances the hero's summons share (utils/dnd5eSummonRules.ts).
 */
export function playModifiers(s: Dnd5eSheet, hero: Dnd5eModifierHero): Dnd5eModifier[] {
  const out: Dnd5eModifier[] = []
  if (hero.has('Mystic Brew') && picked(s, 'Mystic Brew')[0] === 'Heavenly Spirit') {
    const types =
      Object.entries(s.choices ?? {}).find(([k]) =>
        k.includes('mystic-brew>heavenly-spirit'),
      )?.[1] ?? []
    if (types.length)
      out.push({
        feature: 'Mystic Brew',
        resist: types,
        note: `Heavenly Spirit brew: Resistance to ${types.join(' and ')}.`,
      })
  }
  const element = picked(s, 'Elemental Epitome')[0]
  if (element && hero.has('Elemental Epitome') && hasEffect(s, 'elemental-attunement'))
    out.push({
      feature: 'Elemental Epitome',
      resist: [element],
      note: `Elemental Epitome: Resistance to ${element} while attuned.`,
    })
  for (const feature of ['Whispers of the Dead', 'Severed from Dreams']) {
    const skill = picked(s, feature)[0]
    if (skill && hero.has(feature) && !s.proficiencies?.skills.includes(skill))
      out.push({
        feature,
        check: { skills: [skill], plus: 'PB' },
        note: `${feature}: proficient in ${skill}.`,
      })
  }
  if (hero.has(STONE_HOLDER) && picked(s, STONE_HOLDER)[0] === 'An ally') {
    const benefit = buildPick(s, 'transmuters-stone')?.value[0]
    out.push({
      feature: STONE_HOLDER,
      ...(benefit === 'Speed' ? { speed: -10 } : {}),
      ...(stoneGivesConSave(s) ? { save: { abilities: ['CON'], plus: -hero.pb } } : {}),
      note: 'An ally holds your Transmuter’s Stone: its benefits are theirs.',
    })
  }
  for (const r of summonResistances(s, hero.has)) out.push(r)
  return out
}

/** The CON save proficiency comes from the stone alone (a Wizard's saves are INT and WIS). */
function stoneGivesConSave(s: Dnd5eSheet): boolean {
  if (!s.saveProfs?.includes('CON')) return false
  const resilient = Object.entries(s.choices ?? {}).some(
    ([k, v]) => /resilient/.test(k) && v.includes('CON'),
  )
  const classes = s.classes?.map((c) => c.slug) ?? [s.classSlug ?? '']
  return !resilient && !classes.some((c) => CON_SAVE_CLASSES.includes(c))
}

const CON_SAVE_CLASSES = ['artificer', 'barbarian', 'fighter', 'sorcerer']

/**
 * Resistances the hero loses while a choice says so: the Transmuter's Stone's Resistance while an
 * ally holds the stone.
 */
export function droppedResistances(s: Dnd5eSheet): string[] {
  if (picked(s, STONE_HOLDER)[0] !== 'An ally') return []
  if (buildPick(s, 'transmuters-stone')?.value[0] !== 'Resistance') return []
  return nestedPick(s, 'transmuters-stone')
}

/** Clears the `play` choices a rest ends; returns what was cleared ("Mystic Brew"). */
export function clearPlayChoices(s: Dnd5eSheet, rest: 'short' | 'long'): string[] {
  const out: string[] = []
  const next = { ...s.picksNow }
  for (const c of DND5E_PLAY_CHOICES) {
    if (!c.clears || !next[c.feature]?.length) continue
    if (c.clears === 'long' && rest === 'short') continue
    delete next[c.feature]
    out.push(c.feature)
  }
  if (out.length) s.picksNow = next
  return out
}
