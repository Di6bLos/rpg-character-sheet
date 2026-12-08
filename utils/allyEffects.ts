// Spells cast on an ally: the buff a caster sends another hero through `hero_effects`, as
// "ally:<system>:<name>" with an optional "#<value>", and what the ally's own sheet does with
// it (useHeroEffects). Healing goes through `hero_hp_changes` instead (useAllySend).
import type { GameSystem } from '~/types'
import type { AnySheet, Dnd5eSheet, NimbleSheet, Pf2eSheet } from '~/types/sheets'
import { addEffect, DND5E_EFFECTS, SPELL_EFFECTS } from '~/utils/dnd5eEffects'
import { addCondition } from '~/utils/nimbleConditions'
import { GIVEN_EFFECTS, setGiven } from '~/utils/pf2eEffects'

export interface AllyEffect {
  system: GameSystem
  /** The 5e effect key, the PF2e given effect's name or the Nimble status. */
  name: string
  value?: number
}

/** Nimble spell statuses a caster can put on another creature, by the spell that gives them. */
export const NIMBLE_ALLY_STATUSES: Record<string, string> = {
  Electrocharge: 'Electrocharge',
  Fly: 'Flying',
  'Warding Bond': 'Warded',
}

const CODE = /^ally:(nimble|dnd5e|pf2e):(.{1,60}?)(?:#(\d{1,2}))?$/

export function allyEffectCode(e: AllyEffect): string {
  return `ally:${e.system}:${e.name}${e.value === undefined ? '' : `#${e.value}`}`
}

export function parseAllyEffect(code: string): AllyEffect | null {
  const m = CODE.exec(code)
  if (!m) return null
  return { system: m[1] as GameSystem, name: m[2]!, ...(m[3] ? { value: Number(m[3]) } : {}) }
}

/** The 5e ally effect a spell gives (Bless, Shield of Faith, Haste…), as an AllyEffect. */
export function dnd5eAllyEffect(slug: string): (AllyEffect & { label: string }) | null {
  const key = SPELL_EFFECTS[slug]
  const def = key ? DND5E_EFFECTS[key] : undefined
  return def?.ally ? { system: 'dnd5e', name: key!, label: def.name } : null
}

/**
 * Whether a 5e buff spell cast at `slotLevel` can take in the caster as well as an ally: "up to
 * three creatures" (Bless, Aid), or a slot above the spell's level that targets "one additional
 * creature" (Heroism, Fly). A single-target one (Shield of Faith, Haste) sent to an ally leaves
 * the caster without it.
 */
export function dnd5eBuffTakesSeveral(
  def: { level: number; text?: string; summary?: string; higherLevel?: string },
  slotLevel: number,
): boolean {
  if (
    /\bup to (?:two|three|four|five|six|\d+) (?:willing )?creatures\b/i.test(
      def.text ?? def.summary ?? '',
    )
  )
    return true
  return slotLevel > def.level && /\badditional creature\b/i.test(def.higherLevel ?? '')
}

/** The Nimble status a spell can give an ally (Warded from Warding Bond, Flying from Fly). */
export function nimbleAllyEffect(spell: string): (AllyEffect & { label: string }) | null {
  const status = NIMBLE_ALLY_STATUSES[spell]
  return status ? { system: 'nimble', name: status, label: status } : null
}

/** A PF2e given effect (Bless, Heroism +2…) as an AllyEffect, when the name is one. */
export function pf2eAllyEffect(
  name: string,
  value?: number,
): (AllyEffect & { label: string }) | null {
  if (!GIVEN_EFFECTS.some((e) => e.name === name)) return null
  return {
    system: 'pf2e',
    name,
    ...(value === undefined ? {} : { value }),
    label: `${name}${value === undefined ? '' : ` +${value}`}`,
  }
}

/**
 * Puts an ally's buff on this hero with its own system's rules; returns the sheet's line, or
 * '' when it isn't one this system knows (another system's code, an unknown name).
 */
export function applyAllyEffect(
  system: GameSystem,
  sheet: AnySheet,
  e: AllyEffect,
  from: string,
): string {
  if (e.system !== system) return ''
  if (system === 'dnd5e') {
    const def = DND5E_EFFECTS[e.name]
    if (!def?.ally) return ''
    // Ended by hand on the ally's sheet: it isn't the ally's Concentration that holds it.
    addEffect(sheet as Dnd5eSheet, e.name, { ends: 'manual', name: `${def.name} (ally)` })
    return `${from} cast ${def.name} on you: ${def.note} End it under Conditions when it ends.`
  }
  if (system === 'pf2e') {
    if (!GIVEN_EFFECTS.some((g) => g.name === e.name)) return ''
    setGiven(sheet as Pf2eSheet, e.name, true, e.value)
    return `${from} cast ${e.name}${e.value === undefined ? '' : ` +${e.value}`} on you: it is on in your conditions.`
  }
  if (!Object.values(NIMBLE_ALLY_STATUSES).includes(e.name)) return ''
  addCondition(sheet as NimbleSheet, e.name)
  return `${from} gave you ${e.name}: it is on in your conditions.`
}
