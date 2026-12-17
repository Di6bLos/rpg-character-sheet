// State the class abilities read that the turn steps didn't track before: spaces moved this
// turn, the roll a hit leaves behind (Rampage), what a hit against the hero meets on its way
// in (Alpha Protector, Divine Grace, Autoshields, Warding Bond), and the uses that answer to
// them. Kept on `sheet.uses` under "@turn" / "@round" / "@encounter" keys, so the turn steps
// refill them like every other counter.
import type { NimbleSheet } from '~/types/sheets'
import { abilityBaseName } from '~/utils/nimbleClassRules'
import { conditionMods, wardedDamage } from '~/utils/nimbleConditions'
import { actionsLeft, RAMPAGE_ROLL, spendActions } from '~/utils/nimblePlay'

const has = (sheet: NimbleSheet, pattern: RegExp) =>
  sheet.abilities.some((a) => pattern.test(a.desc))
const named = (sheet: NimbleSheet, name: string) =>
  sheet.abilities.some((a) => abilityBaseName(a.name) === name)
const used = (sheet: NimbleSheet, key: string) => sheet.uses[key]?.used ?? 0
const mark = (sheet: NimbleSheet, key: string, n = 1) => {
  sheet.uses[key] = { ...sheet.uses[key], used: n }
}

// --- Movement ------------------------------------------------------------------

export const MOVED = 'Moved@turn'

/** Spaces moved this turn (0 outside one: the turn steps clear it). */
export function spacesMoved(sheet: NimbleSheet): number {
  return used(sheet, MOVED)
}

/** The hero's speed now, after Rage, forms, spells and conditions. */
export function nimbleSpeed(sheet: NimbleSheet): number {
  const speed = conditionMods(sheet).speed
  if (speed !== null) return speed
  const base = Number.parseInt(sheet.speed, 10)
  return Number.isFinite(base) ? base : 6
}

/** Adds (or takes back) spaces moved this turn; returns the line for the result bar. */
export function moveSpaces(sheet: NimbleSheet, n: number): string {
  const now = Math.max(0, spacesMoved(sheet) + Math.floor(n))
  mark(sheet, MOVED, now)
  const ready = movementReady(sheet)
  return `Moved ${now} space${now === 1 ? '' : 's'} this turn.${ready.length ? ` Ready: ${ready.join(', ')}.` : ''}`
}

/** The Move action (Core p. 12): 1 action, up to your speed. */
export function moveAction(sheet: NimbleSheet): string {
  if (sheet.inEncounter && actionsLeft(sheet) < 1) return 'Move: no actions left.'
  spendActions(sheet)
  return `Move (1 action): ${moveSpaces(sheet, nimbleSpeed(sheet))}`
}

const THUNDEROUS = /\bAfter moving at least (\d+) spaces while Raging\b/
const STEPS_AT = 'Thunderous Steps~at@turn'

/** Spaces since Thunderous Steps last shook the ground (it needs 4 of them, while Raging). */
export function thunderousSteps(sheet: NimbleSheet): { need: number; why: string } | null {
  const text = sheet.abilities.find((a) => THUNDEROUS.test(a.desc))?.desc
  if (!text) return null
  const need = Number(THUNDEROUS.exec(text)?.[1] ?? 4)
  const since = spacesMoved(sheet) - used(sheet, STEPS_AT)
  const why = !sheet.resource.active
    ? 'Only while Raging'
    : since < need
      ? `Move ${need - since} more space${need - since === 1 ? '' : 's'}`
      : ''
  return { need, why }
}

export function stompThunderously(sheet: NimbleSheet): string {
  const steps = thunderousSteps(sheet)
  if (!steps) return ''
  if (steps.why) return `Thunderous Steps: ${steps.why.toLowerCase()}.`
  mark(sheet, STEPS_AT, spacesMoved(sheet))
  return `Thunderous Steps: deal ${sheet.stats.STR} bludgeoning damage to every creature adjacent to where you stopped.`
}

/** Abilities the movement so far has set up ("Thunderous Steps"). */
function movementReady(sheet: NimbleSheet): string[] {
  const steps = thunderousSteps(sheet)
  return steps && !steps.why ? ['Thunderous Steps'] : []
}

const EAGER = /\bMove 2×DEX spaces for free on your first turn each encounter\b/
const EAGER_KEY = 'Eager for Battle~move@encounter'

/** Eager for Battle's free move: on your first turn of each encounter. */
export function eagerMoveWhy(sheet: NimbleSheet): string | null {
  if (!has(sheet, EAGER)) return null
  if (!sheet.inEncounter) return 'Only in an encounter'
  if (used(sheet, EAGER_KEY)) return 'Used this encounter'
  if (!sheet.turnActive) return 'On your first turn'
  return ''
}

export function eagerMove(sheet: NimbleSheet): string {
  const why = eagerMoveWhy(sheet)
  if (why === null) return ''
  if (why) return `Eager for Battle: ${why.toLowerCase()}.`
  mark(sheet, EAGER_KEY)
  return `Eager for Battle: free move of ${2 * sheet.stats.DEX}. ${moveSpaces(sheet, 2 * sheet.stats.DEX)}`
}

/** Into the Fray's leap: 2×DEX spaces; landing beside 2+ enemies earns a free attack. */
export const FRAY_LANDED = 'Into the Fray~landed@turn'

export function intoTheFray(sheet: NimbleSheet): string {
  mark(sheet, FRAY_LANDED)
  return ` Leapt ${2 * sheet.stats.DEX} spaces. ${moveSpaces(sheet, 2 * sheet.stats.DEX)} If you landed adjacent to 2+ enemies, take your free attack.`
}

// --- Rampage -------------------------------------------------------------------

const RAMPAGE =
  /\bAfter you land a hit, you may treat your next attack this turn as if you rolled that same amount\b/

export function hasRampage(sheet: NimbleSheet): boolean {
  return has(sheet, RAMPAGE)
}

/** A hit's dice total, kept for Rampage until the turn ends (0: no hit to reuse). */
export function keepRampageRoll(sheet: NimbleSheet, rolled: number): void {
  if (hasRampage(sheet) && sheet.turnActive && rolled > 0) mark(sheet, RAMPAGE_ROLL, rolled)
}

export function rampageRoll(sheet: NimbleSheet): number {
  return used(sheet, RAMPAGE_ROLL)
}

// --- Hits taken ------------------------------------------------------------------

const ALPHA = /\bAlpha Protector: damage from the first attack against you each round is halved\b/
const ALPHA_KEY = 'Alpha Protector@round'
const INTERPOSING = 'Interposing@round'
const DIVINE_GRACE = /\bYou are resistant to all damage while Interposing\b/
const AUTOSHIELDS = 'Autoshields~armed@round'
const AUTOSHIELDS_USED = 'Autoshields@round'

/** Interpose was taken: the hit it draws meets Divine Grace. */
export function startInterposing(sheet: NimbleSheet): void {
  if (has(sheet, DIVINE_GRACE)) mark(sheet, INTERPOSING)
}

export function interposing(sheet: NimbleSheet): boolean {
  return !!used(sheet, INTERPOSING)
}

export function autoshieldsWhy(sheet: NimbleSheet): string | null {
  if (!named(sheet, 'Manaforged Plate')) return null
  if (sheet.malfunctions.includes('Manaforged Plate')) return 'Locked up'
  if (used(sheet, AUTOSHIELDS)) return 'Ready for the next hit'
  if (sheet.inEncounter && used(sheet, AUTOSHIELDS_USED)) return 'Used this round'
  return ''
}

/** Autoshields (Manaforged Plate, 1/round): the next hit is reduced by INT. */
export function armAutoshields(sheet: NimbleSheet): string {
  const why = autoshieldsWhy(sheet)
  if (why === null) return ''
  if (why) return `Autoshields: ${why.toLowerCase()}.`
  mark(sheet, AUTOSHIELDS)
  mark(sheet, AUTOSHIELDS_USED)
  return `Autoshields: the next hit you take is reduced by ${Math.max(0, sheet.stats.INT)}.`
}

/**
 * A whole hit on its way in, before temp HP: Autoshields take INT off, Divine Grace halves it
 * while Interposing, Alpha Protector halves the first attack each round, then Warding Bond.
 */
export function incomingHit(sheet: NimbleSheet, amount: number): { taken: number; note: string } {
  let left = Math.max(0, Math.floor(amount))
  const notes: string[] = []
  if (used(sheet, AUTOSHIELDS)) {
    const cut = Math.min(left, Math.max(0, sheet.stats.INT))
    left -= cut
    mark(sheet, AUTOSHIELDS, 0)
    notes.push(`Autoshields: −${cut}.`)
  }
  if (interposing(sheet)) {
    left = Math.floor(left / 2)
    mark(sheet, INTERPOSING, 0)
    notes.push(`Divine Grace: resistant while Interposing, you take ${left}.`)
  }
  if (sheet.inEncounter && has(sheet, ALPHA) && !used(sheet, ALPHA_KEY)) {
    mark(sheet, ALPHA_KEY)
    left = Math.floor(left / 2)
    notes.push(`Alpha Protector: the first attack this round is halved to ${left}.`)
  }
  const ward = wardedDamage(sheet, left)
  return { taken: ward.taken, note: `${notes.length ? ` ${notes.join(' ')}` : ''}${ward.note}` }
}

// --- Cheat -----------------------------------------------------------------------

export const EXPLOIT_CONTEST = 'Exploit Weakness~contest@encounter'

/** Exploit Weakness's contested INT check: rolled here, the result picked on its tile. */
export function exploitWeakness(sheet: NimbleSheet, rng: () => number = Math.random): string {
  sheet.uses[EXPLOIT_CONTEST] = { used: 1 }
  if (sheet.ownDice)
    return ` Roll d20${sign(sheet.stats.INT)} against the target's INT check, then pick Won or Lost.`
  const d20 = Math.floor(rng() * 20) + 1
  return ` Contested INT check: ${d20 + sheet.stats.INT} (d20 ${d20} ${sign(sheet.stats.INT)}); pick Won or Lost against the target's roll.`
}

function sign(n: number): string {
  return n < 0 ? `−${-n}` : `+${n}`
}
