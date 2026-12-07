// Changing a `build` play choice (utils/dnd5eChoices.ts) on a built 5e hero: the builder's pick
// in `sheet.choices` takes the new value, and the sheet is written again from the walk at its
// level (writeBuild, as a level-up does without the HP and AC steps), so the Resistance, spells,
// Speed, senses and saves the pick gives follow the data. Covered by tests/dnd5eSummons.test.ts.
import type { Dnd5eFeature } from '~/data/dnd5e/types'
import type { Dnd5eSheet } from '~/types/sheets'
import { type Dnd5eBuildData, walkDnd5e, writeBuild } from '~/utils/dnd5eBuild'
import { buildPick } from '~/utils/dnd5eChoices'

const slugOf = (name: string) =>
  name
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/** The class or subclass feature whose pick ends in `:<key>:0`. */
function featureFor(data: Pick<Dnd5eBuildData, 'classes' | 'subclasses'>, key: string) {
  const all: Dnd5eFeature[] = [
    ...data.classes.flatMap((c) => c.features),
    ...data.subclasses.flatMap((s) => s.features),
  ]
  return all.find((f) => slugOf(f.name) === key)
}

export interface Dnd5eChoiceOption {
  name: string
  /** A pick the option asks for in turn (Transmuter's Stone's Resistance type). */
  nested?: string[]
}

/** What a `build` choice can be: the feature's options, or the damage types its pick allows. */
export function choiceOptions(
  data: Pick<Dnd5eBuildData, 'classes' | 'subclasses'>,
  key: string,
): Dnd5eChoiceOption[] {
  const f = featureFor(data, key)
  if (!f) return []
  const types = f.choices?.find((c) => c.kind === 'damageType')?.from
  if (types?.length) return types.map((name) => ({ name }))
  return (f.options ?? []).map((o) => {
    const nested = o.choices?.find((c) => c.kind === 'damageType')?.from
    return nested ? { name: o.name, nested } : { name: o.name }
  })
}

/** The nested pick's key under the builder's pick for `option`. */
const nestedKey = (pickKey: string, option: string) => `${pickKey}>${slugOf(option)}:0`

/**
 * Sets a `build` choice to `value` (and its nested pick) and writes the sheet again at its
 * level. False when the hero wasn't built from the data or has no such pick.
 */
export function rechoose(
  s: Dnd5eSheet,
  level: number,
  data: Dnd5eBuildData,
  key: string,
  value: string,
  nested?: string,
): boolean {
  const pick = buildPick(s, key)
  if (!pick || !s.creation) return false
  const choices = Object.fromEntries(
    Object.entries(s.choices ?? {}).filter(([k]) => !k.startsWith(`${pick.key}>`)),
  )
  choices[pick.key] = [value]
  if (nested) choices[nestedKey(pick.key, value)] = [nested]
  const st = walkDnd5e({ creation: s.creation, choices }, level, data, s.abilities)
  if (!st) return false
  s.choices = choices
  writeBuild(s, st, level)
  return true
}
