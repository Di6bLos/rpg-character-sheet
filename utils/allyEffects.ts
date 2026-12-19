// Spells cast on an ally: the buff a caster sends another hero through `hero_effects`, as
// "ally:<system>:<name>" with an optional "#<value>", and what the ally's own sheet does with
// it (useHeroEffects). Healing goes through `hero_hp_changes` instead (useAllySend).
import type { GameSystem } from '~/types'
import type { AnySheet, Dnd5eSheet, NimbleSheet, Pf2eSheet } from '~/types/sheets'
import { addEffect, DND5E_EFFECTS, SPELL_EFFECTS } from '~/utils/dnd5eEffects'
import { addCondition, removeCondition } from '~/utils/nimbleConditions'
import { ALLY_EFFECT_NAMES as N, dropAllyEffect, holdAllyEffect } from '~/utils/nimbleAllyEffects'
import { gainAction } from '~/utils/nimblePlay'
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

/**
 * What a Nimble spell can give an ally: a status (Warded from Warding Bond, Flying from Fly), or
 * Alacrity's extra action.
 */
export function nimbleAllyEffect(spell: string): (AllyEffect & { label: string }) | null {
  if (spell === 'Alacrity')
    return { system: 'nimble', name: N.action, value: 1, label: 'Alacrity (+1 action)' }
  const status = NIMBLE_ALLY_STATUSES[spell]
  return status ? { system: 'nimble', name: status, label: status } : null
}

export function nimbleAllyEndCode(spell: string): string | null {
  const status = NIMBLE_ALLY_STATUSES[spell.trim()]
  return status ? nimbleAllyCode(`Ends ${status}`) : null
}

/** A Nimble ally effect's code for `hero_effects` ("ally:nimble:Shield Wall#4"). */
export function nimbleAllyCode(name: string, value?: number): string {
  const v = value === undefined ? undefined : Math.max(0, Math.min(99, Math.floor(value)))
  return allyEffectCode({ system: 'nimble', name, ...(v === undefined ? {} : { value: v }) })
}

/** A free attack an ally's Coordinated Strike! gives: its odds. */
export interface FreeAttackGift {
  advantage: boolean
  clean: boolean
}

/**
 * Puts a Nimble ally effect on this hero: holds the lasting ones (`sheet.allyEffects`), gives
 * actions, temp HP and Hold the Line's HP at once, and says when Coordinated Strike! gives a free
 * attack (the caller pays for it with the board's prepaid attack). '' when it isn't one.
 */
export function receiveNimbleAlly(
  sheet: NimbleSheet,
  e: AllyEffect,
  from: string,
  fromId?: string | null,
): { line: string; freeAttack?: FreeAttackGift } {
  const n = e.value
  switch (e.name) {
    case N.inspiration:
    case N.inspirationAdvantage:
    case N.inspirationSure:
      holdAllyEffect(sheet, {
        key: 'inspiration',
        from,
        ...(n ? { value: n } : {}),
        ...(e.name === N.inspirationAdvantage ? { adv: true } : {}),
        ...(e.name === N.inspirationSure ? { sure: true } : {}),
      })
      return {
        line: `${from} inspired you: reroll a die of an attack or save (keep either)${e.name === N.inspirationAdvantage ? ' with advantage' : ''}${e.name === N.inspirationSure ? '; it can’t fail' : ''}${n ? `, +${n} damage on a rerolled attack` : ''}.`,
      }
    case N.reroll:
      holdAllyEffect(sheet, { key: 'reroll', from })
      return { line: `${from} is Optimistic for you: reroll any single die (keep either).` }
    case N.mandate:
      holdAllyEffect(sheet, { key: 'mandate', from, value: n ?? 6 })
      return { line: `${from}’s Shining Mandate: add a d${n ?? 6} to your next attack.` }
    case N.courage:
      holdAllyEffect(sheet, { key: 'courage', from })
      return { line: `${from}’s Courage!: if you would drop to 0 HP, you stay at 1 HP.` }
    case N.shieldWall:
      holdAllyEffect(sheet, { key: 'shield-wall', from, value: n ?? 0 })
      return { line: `${from}’s Shield Wall: +${n ?? 0} armor while you are within 2 spaces.` }
    case N.moveIt:
    case N.moveItFly:
      holdAllyEffect(sheet, {
        key: 'move-it',
        from,
        value: n ?? 3,
        ...(e.name === N.moveItFly ? { fly: true } : {}),
      })
      return {
        line: `${from}: Move it! Move it!: advantage on Initiative and +${n ?? 3} speed${e.name === N.moveItFly ? ', flying' : ''} for 1 round.`,
      }
    case N.nextAction:
      holdAllyEffect(sheet, { key: 'next-action', from, value: n ?? 1 })
      return { line: `${from}: +${n ?? 1} action on your next turn.` }
    case N.action:
      return { line: `${from} gave you an action. ${gainAction(sheet, n ?? 1)}` }
    case N.tempHp: {
      const before = sheet.tempHp
      sheet.tempHp = Math.max(sheet.tempHp, n ?? 0)
      return {
        line: `${from}: ${n ?? 0} temp HP${sheet.tempHp === before ? ' (you keep your higher temp HP)' : ''}.`,
      }
    }
    case N.holdTheLine: {
      if (sheet.hp > 0)
        return { line: `${from}’s Hold the Line!: you weren’t at 0 HP, so nothing changes.` }
      sheet.hp = Math.min(sheet.hpMax, n ?? 1)
      sheet.dying = false
      return { line: `${from}’s Hold the Line!: back in the fight at ${sheet.hp} HP.` }
    }
    case N.coordinated:
    case N.coordinatedAdvantage:
    case N.coordinatedClean: {
      const advantage = e.name === N.coordinatedAdvantage
      const clean = advantage || e.name === N.coordinatedClean
      return {
        line: `${from}’s Coordinated Strike!: make a weapon attack or cast a cantrip now, for free${advantage ? ', with advantage' : ''}${clean ? ', ignoring disadvantage' : ''}.`,
        freeAttack: { advantage, clean },
      }
    }
  }
  const ended = /^Ends (.+)$/.exec(e.name)?.[1]
  if (ended && Object.values(NIMBLE_ALLY_STATUSES).includes(ended)) {
    const held = (sheet.allyEffects ?? []).find(
      (x) => x.key === 'status' && x.status === ended && x.from === from,
    )
    if (!held) return { line: '' }
    dropAllyEffect(sheet, held)
    if (!(sheet.allyEffects ?? []).some((x) => x.key === 'status' && x.status === ended))
      removeCondition(sheet, ended)
    return { line: `${from}’s Concentration ended: you are no longer ${ended}.` }
  }
  if (!Object.values(NIMBLE_ALLY_STATUSES).includes(e.name)) return { line: '' }
  addCondition(sheet, e.name)
  holdAllyEffect(sheet, { key: 'status', from, status: e.name, ...(fromId ? { fromId } : {}) })
  return { line: `${from} gave you ${e.name}: it is on in your conditions.` }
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
  return receiveNimbleAlly(sheet as NimbleSheet, e, from).line
}
