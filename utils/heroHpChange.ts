import type { GameSystem, HeroHpChange } from '~/types'
import type { AnySheet, Dnd5eSheet, NimbleSheet, Pf2eSheet } from '~/types/sheets'
import { heal, takeDamage } from '~/utils/nimblePlay'
import { incomingHit } from '~/utils/nimbleTracked'
import {
  heal as dnd5eHeal,
  isDead as dnd5eIsDead,
  takeDamage as dnd5eTakeDamage,
} from '~/utils/dnd5ePlay'
import {
  heal as pf2eHeal,
  isDead as pf2eIsDead,
  takeDamage as pf2eTakeDamage,
} from '~/utils/pf2ePlay'

type Change = Pick<HeroHpChange, 'id' | 'amount' | 'crit'> &
  Partial<Pick<HeroHpChange, 'damage_type' | 'spell' | 'shield_block' | 'ward'>>

/**
 * The rows not applied yet, oldest first, marking them taken: the initial load and
 * the live subscription can deliver the same row.
 */
export function freshChanges<T extends { id: string; created_at?: string }>(
  rows: T[],
  taken: Set<string>,
): T[] {
  const fresh = rows
    .filter((r) => !taken.has(r.id))
    .sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''))
  for (const r of fresh) taken.add(r.id)
  return fresh
}

/** A Nimble HP change applied: the player's line, and the share Warding Bond sends the warder. */
export interface NimbleHpResult {
  line: string
  /** Damage the hero's warder takes (Warded: the other half); 0 when none. */
  wardHalf: number
  /** Something on the hero's side (Defend, Warded…) changed what the hit dealt. */
  reduced: boolean
}

/**
 * Applies a GM's HP change with the sheet's own rules: a hit meets what waits for it
 * (incomingHit: a Defend taken, Warded…) and then takeDamage, healing goes through heal, as the
 * Vitals buttons do. A `ward` row is the warder's half of a hit on their ward: it is an attack
 * on the warder (Warding Bond, Core p. 50), so their own Defend counts, but it isn't split again.
 */
export function applyNimbleHpChange(
  sheet: NimbleSheet,
  level: number,
  change: Change,
): NimbleHpResult {
  const n = Math.abs(Math.floor(change.amount))
  if (!n) return { line: '', wardHalf: 0, reduced: false }
  if (change.amount < 0) {
    const ward = incomingHit(sheet, n, change.ward ? { warded: false } : {})
    const notes = takeDamage(sheet, ward.taken, level, change.crit)
    const crit = change.crit ? ' (crit)' : ''
    const bond = change.ward ? ' (Warding Bond: your share of a hit on your ward)' : ''
    return {
      line: `GM: took ${ward.taken} damage${crit}${bond}: ${sheet.hp}/${sheet.hpMax} HP.${ward.note}${notes ? ` ${notes}` : ''}`,
      wardHalf: ward.wardHalf,
      reduced: ward.taken !== n,
    }
  }
  heal(sheet, n)
  return { line: `GM: healed ${n}: ${sheet.hp}/${sheet.hpMax} HP.`, wardHalf: 0, reduced: false }
}

/** Applies a GM's HP change to a Nimble sheet and returns the message to show the player. */
export function applyHpChange(sheet: NimbleSheet, level: number, change: Change): string {
  return applyNimbleHpChange(sheet, level, change).line
}

function tookLine(n: number, crit: boolean, sheet: { hp: number; hpMax: number }) {
  return `GM: took ${n} damage${crit ? ' (crit)' : ''}: ${sheet.hp}/${sheet.hpMax} HP.`
}

const DEAD_HEAL = 'GM: healing has no effect: the hero is dead.'

/**
 * D&D 5e, with the sheet's own engine (utils/dnd5ePlay.ts takeDamage / heal): the GM's damage
 * type meets the hero's resistances, immunities and Rage; temp HP first, then HP down to 0
 * (a crit's extra dice are already in the amount); dropping to 0 adds Unconscious (and ends
 * Concentration and Rage) unless Relentless Endurance holds; damage while already at 0 fails a
 * death save (2 on a crit) and ends Stable; damage left over that reaches max HP kills.
 * Healing from 0 resets the death saves and wakes the hero; a dead hero can't be healed.
 */
export function applyDnd5eHpChange(sheet: Dnd5eSheet, change: Change): string {
  const n = Math.abs(Math.floor(change.amount))
  if (!n) return ''
  if (!Array.isArray(sheet.conditions)) sheet.conditions = []
  if (change.amount < 0) {
    const hit = {
      amount: n,
      crit: change.crit,
      ...(change.damage_type ? { type: change.damage_type } : {}),
    }
    return gmLine(dnd5eTakeDamage(sheet, hit).line)
  }
  if (dnd5eIsDead(sheet)) return DEAD_HEAL
  return gmLine(dnd5eHeal(sheet, n))
}

/**
 * Pathfinder 2e, with the sheet's own engine (utils/pf2ePlay.ts takeDamage / heal): the GM's
 * damage type and "from a spell" go through the hero's immunities, weaknesses and resistances,
 * and Shield Block through `shieldBlockProblem` (it says why it can't); then temp HP, knocked
 * out at 0 with Dying 1 + Wounded (2 + Wounded on a crit), Dying raised while down, massive
 * damage, Doomed lowering the Dying value that kills; healing a dying hero ends Dying and
 * raises Wounded, and the dead can't be healed.
 */
export function applyPf2eHpChange(sheet: Pf2eSheet, change: Change): string {
  const n = Math.abs(Math.floor(change.amount))
  if (!n) return ''
  sheet.tempHp = Math.max(0, sheet.tempHp ?? 0)
  sheet.dying = Math.max(0, sheet.dying ?? 0)
  sheet.wounded = Math.max(0, sheet.wounded ?? 0)
  if (!Array.isArray(sheet.conditions)) sheet.conditions = []
  if (change.amount < 0) {
    const line = pf2eTakeDamage(sheet, n, {
      crit: change.crit,
      ...(change.damage_type ? { type: change.damage_type } : {}),
      ...(change.spell ? { spell: true } : {}),
      ...(change.shield_block ? { shieldBlock: true } : {}),
    })
    // While dying the engine only says the new Dying value; the GM's line says the hit too.
    return /\bTook \d/.test(line) ? gmLine(line) : `${tookLine(n, change.crit, sheet)} ${line}`
  }
  if (pf2eIsDead(sheet)) return DEAD_HEAL
  return gmLine(pf2eHeal(sheet, n))
}

/**
 * The engine's line as the GM's: "Took 5 damage…" reads "GM: took 5 damage…"; a line that
 * starts with a note ("Steel Shield blocks 5…", "Resistance…") keeps its capital.
 */
function gmLine(line: string) {
  return `GM: ${/^(?:Took|Healed) /.test(line) ? `${line.charAt(0).toLowerCase()}${line.slice(1)}` : line}`
}

/** Applies a GM's HP change with the hero's own system's rules. */
export function applyHpChangeFor(
  system: GameSystem,
  sheet: AnySheet,
  level: number,
  change: Change,
): string {
  if (system === 'dnd5e') return applyDnd5eHpChange(sheet as Dnd5eSheet, change)
  if (system === 'pf2e') return applyPf2eHpChange(sheet as Pf2eSheet, change)
  return applyHpChange(sheet as NimbleSheet, level, change)
}

/** A hero's HP as the roster has it. */
export interface HpShown {
  hp: number
  tempHp: number
}

/**
 * The GM's quick guess at an HP change before the hero's sheet has applied it: damage takes
 * temp HP first, then HP down to 0; healing goes up to the maximum. The sheet's own rules
 * (resistances, Warded, Shield Block, death) may differ, and the roster's next load replaces
 * the guess with what the sheet saved.
 */
export function estimateHp(shown: HpShown, hpMax: number, amount: number): HpShown {
  const n = Math.abs(Math.floor(amount))
  if (!n) return { ...shown }
  if (amount > 0)
    return { hp: Math.min(Math.max(hpMax, shown.hp), shown.hp + n), tempHp: shown.tempHp }
  const fromTemp = Math.min(shown.tempHp, n)
  return { hp: Math.max(0, shown.hp - (n - fromTemp)), tempHp: shown.tempHp - fromTemp }
}

/** A guess still waiting for the hero's sheet: what the roster said before it, and the guess. */
export interface PendingHp {
  base: HpShown
  guess: HpShown
  until: number
}

/** How long a guess holds while the roster still shows the old HP (a player who's away). */
export const PENDING_HP_MS = 10_000

/**
 * The roster's HP with the guesses laid over it: a guess stays while the loaded HP is still
 * what it was before (the sheet hasn't saved yet) and it hasn't expired. Returns the HP to
 * show per hero and the guesses left; a hero whose HP moved is the sheet's word and drops
 * its guess.
 */
export function overlayPendingHp(
  loaded: Map<string, HpShown>,
  pending: Map<string, PendingHp>,
  now: number,
): { shown: Map<string, HpShown>; left: Map<string, PendingHp> } {
  const shown = new Map<string, HpShown>()
  const left = new Map<string, PendingHp>()
  for (const [id, p] of pending) {
    const got = loaded.get(id)
    if (!got || now > p.until) continue
    if (got.hp !== p.base.hp || got.tempHp !== p.base.tempHp) continue
    shown.set(id, p.guess)
    left.set(id, p)
  }
  return { shown, left }
}
