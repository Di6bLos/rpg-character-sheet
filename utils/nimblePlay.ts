// Table-side rules for a Nimble sheet: damage and dying, rests, mana, the turn
// tracker and inventory slots. Pure functions that change the sheet in place and
// return the line to show in the roll log.
import { MAX_SKILL_BONUS, weaponByName } from '~/data/nimble/core'
import { spellByName } from '~/data/nimble/spells'
import type {
  InventoryItem,
  NimbleAbility,
  NimbleSheet,
  NimbleStat,
  NimbleTurnUndo,
} from '~/types/sheets'
import {
  leadDice,
  leadShape,
  quietly,
  rollDice,
  rollDie,
  showDice,
  showOutcome,
  sign,
  type NimbleRoll,
  type Rng,
} from '~/utils/dice'
import { classBySlug, subclassBySlug } from '~/data/nimble/classes'
import {
  abilityBaseName,
  keyStatValue,
  sheetResource,
  type SheetResource,
} from '~/utils/nimbleBuild'
import { INVENTIONS } from '~/data/nimble/effects'
import {
  INCAPACITATED,
  clearConditionsAt,
  dazedAtTurnStart,
  removeCondition,
  statusFromSpell,
  statusStats,
} from '~/utils/nimbleConditions'
import { armorHit, armorRule, type ArmorContext, type TargetArmor } from '~/utils/nimbleTargetArmor'
import {
  OPTIMISTIC_USED,
  allyInitiativeAdvantage,
  expireAllyEffects,
  spendAllyEffect,
  takeNextTurnActions,
} from '~/utils/nimbleAllyEffects'
import { weaponEnchantment } from '~/utils/nimbleSpellRules'
import { armFreeCast, freeCasts } from '~/utils/nimbleClassRules'
import { swiftFeet, wearsBodyArmor } from '~/utils/nimbleWornArmor'
import {
  applyCastEffect,
  applyMishapEffect,
  endEffects,
  setMalfunction,
  applyEffect,
} from '~/utils/nimbleEffects'
import {
  addSummon,
  endCustomSummons,
  endSummons,
  initiativeSummons,
  minionCount,
  summonFromSpell,
} from '~/utils/nimbleSummons'

/** Fury dice a Rage can hold before the player has to pick which to keep. */
export const MAX_RAGE_DICE = 6
const BASE_SLOTS = 10
const COINS_PER_SLOT = 500
const POTIONS_PER_SLOT = 2

function hasAbility(sheet: NimbleSheet, name: string): boolean {
  return sheet.abilities.some((a) => abilityBaseName(a.name) === name)
}

/**
 * Actions a hero gets each turn: 3, or 1 while Dying. Windborne (Zephyr) adds one,
 * and it and Enduring Rage (Berserker) allow 2 while Dying.
 */
export function turnActionsFor(abilityNames: string[], dying: boolean): number {
  const has = (name: string) => abilityNames.some((n) => abilityBaseName(n) === name)
  const windborne = has('Windborne')
  if (dying) return windborne || has('Enduring Rage') ? 2 : 1
  return windborne ? 4 : 3
}

/** Another hero's actions per turn from their roster summary, with their spell statuses'. */
export function heroTurnActions(
  abilityNames: string[],
  dying: boolean,
  conditions: string[] = [],
): number {
  return turnActionsFor(abilityNames, dying) + statusStats({ conditions, effects: [] }).actions
}

export function turnActions(sheet: NimbleSheet): number {
  return (
    turnActionsFor(
      sheet.abilities.map((a) => a.name),
      !!sheet.dying,
    ) + statusStats(sheet).actions
  )
}

/** Armor with spell statuses that add to it (Electrocharge +5, Dragonform LVL Armor). */
export function armorNow(sheet: NimbleSheet, level: number): { value: number; notes: string[] } {
  const stats = statusStats(sheet, level)
  return { value: sheet.ac + stats.armor, notes: stats.armorNotes }
}

/** Defends taken and not yet met by a hit, and what the latest one blocks (Core p. 14). */
const DEFENDS_READY = 'Defend~ready@reaction'
const DEFEND_BLOCK = 'Defend~block@reaction'

/** A Defend was taken: the next hit against the hero is reduced by `block` (its Armor). */
export function startDefending(sheet: NimbleSheet, block: number): void {
  sheet.uses[DEFENDS_READY] = { used: (sheet.uses[DEFENDS_READY]?.used ?? 0) + 1 }
  sheet.uses[DEFEND_BLOCK] = { used: Math.max(0, Math.floor(block)) }
}

/** A Defend taken back (undone): one fewer hit is reduced. */
export function stopDefending(sheet: NimbleSheet): void {
  sheet.uses[DEFENDS_READY] = { used: Math.max(0, (sheet.uses[DEFENDS_READY]?.used ?? 0) - 1) }
}

/** What a Defend waiting for its hit blocks, or null when none is. */
export function defendBlock(sheet: NimbleSheet): number | null {
  return (sheet.uses[DEFENDS_READY]?.used ?? 0) > 0 ? (sheet.uses[DEFEND_BLOCK]?.used ?? 0) : null
}

/** Adds armor to the Defend waiting for its hit (Mana Infusion); false when none is. */
export function raiseDefend(sheet: NimbleSheet, armor: number): boolean {
  const block = defendBlock(sheet)
  if (block === null) return false
  sheet.uses[DEFEND_BLOCK] = { used: block + Math.max(0, Math.floor(armor)) }
  return true
}

/** A hit meets the Defend waiting for it: returns what it blocks and spends it (null: none). */
export function spendDefend(sheet: NimbleSheet): number | null {
  const block = defendBlock(sheet)
  if (block !== null) stopDefending(sheet)
  return block
}

/** Attacking while Dying calls for a DC 10 STR save, unless Enduring Rage waives it. */
export function dyingAttackSave(sheet: NimbleSheet): boolean {
  return sheet.dying && !hasAbility(sheet, 'Enduring Rage')
}

/** Outside combat there are no turns: every action is there and nothing spends one. */
export function actionsLeft(sheet: NimbleSheet): number {
  if (!sheet.inEncounter) return turnActions(sheet)
  return Math.max(0, turnActions(sheet) - sheet.actionsSpent) + (sheet.actionsGained ?? 0)
}

/** Actions spent net of those gained, to tell whether something paid. */
export function actionsUsed(sheet: NimbleSheet): number {
  return sheet.actionsSpent - (sheet.actionsGained ?? 0)
}

/** Spends actions; reactions may be paid for with next turn's, so it never refuses. */
export function spendActions(sheet: NimbleSheet, n = 1): void {
  if (!sheet.inEncounter) return
  const gained = sheet.actionsGained ?? 0
  const fromGained = Math.min(gained, n)
  if (fromGained) sheet.actionsGained = gained - fromGained
  const rest = n - fromGained
  if (rest > 0)
    sheet.actionsSpent = Math.max(
      sheet.actionsSpent,
      Math.min(turnActions(sheet), sheet.actionsSpent + rest),
    )
}

/** Start of a turn: actions gained while overspent join the count again. */
function settleGained(sheet: NimbleSheet): void {
  sheet.actionsSpent = Math.max(
    -MAX_EXTRA_ACTIONS,
    Math.min(sheet.actionsSpent, turnActions(sheet)) - (sheet.actionsGained ?? 0),
  )
  delete sheet.actionsGained
}

/** A per-turn or per-round use already taken; outside combat there are no turns to limit. */
export function turnUsed(sheet: NimbleSheet, key: string): boolean {
  return sheet.inEncounter && !!sheet.uses[key]?.used
}

/** The battle is over: Rage, combat-only charges and minions that abandon you end. */
export function endEncounter(sheet: NimbleSheet, level: number): string {
  const { spell, actions, at } = sheet.casting
  const cast =
    spell && actions > 0
      ? ` With no turns left, ${spell} takes effect.${finishCasting(sheet, spell, level, at)}`
      : ''
  sheet.inEncounter = false
  sheet.turnActive = false
  sheet.turnDone = false
  delete sheet.lastTurn
  sheet.awaitingInitiative = false
  sheet.initiative = null
  sheet.actionsSpent = 0
  delete sheet.actionsGained
  sheet.rushed = 0
  sheet.reactionsUsed = []
  sheet.mana.temp = 0
  refill(sheet, ['turn', 'encounter', 'round', 'reaction'])
  for (const key of Object.keys(sheet.uses))
    if (/@(?:stolen|cooldown|offTurn)$|~ready$/.test(key)) sheet.uses[key] = { used: 0 }
  expireSoulDice(sheet)
  for (const e of sheet.effects) delete e.skip
  const lapsed = (['encounter', 'turn', 'turnEnd'] as const).map((t) => endEffects(sheet, t))
  const expired =
    lapsed.join('') +
    expireGrants(sheet) +
    (['encounter', 'turnStart', 'turnEnd', 'round'] as const)
      .map((when) => {
        sheet.conditionHold = []
        return clearConditionsAt(sheet, when)
      })
      .join('') +
    expireAllyEffects(sheet, 'encounter')
  const r = sheetResource(sheet, level)
  const lost = !!r && (r.kind === 'counter' || r.kind === 'dice') && sheet.resource.count > 0
  if (lost) sheet.resource.count = 0
  const rage = endRage(sheet)
  const gone = summonsGone([
    ...endSummons(sheet, 'encounter'),
    ...endCustomSummons(sheet, 'combat'),
  ])
  return `Encounter over.${cast}${lost ? ` Unused ${r.name} lost.` : ''}${rage ? ` ${rage}` : ''}${expired}${gone}`
}

/** A new round: per-round uses come back, and your next turn can start. */
export function newRound(sheet: NimbleSheet, level: number): string {
  sheet.turnDone = false
  for (const id of roundCounters(sheet, level)) if (sheet.uses[id]) sheet.uses[id]!.used = 0
  refill(sheet, ['round'])
  return `New round: per-round uses are back; start your turn when it comes.${clearConditionsAt(sheet, 'round')}${expireAllyEffects(sheet, 'round')}`
}

/** Extra actions an ally or ability can grant beyond the turn's (Stim Pack, Chorus of Champions…). */
export const MAX_EXTRA_ACTIONS = 6

/**
 * While more are spent than the turn now allows (a hero who spent a full turn, then went
 * Dying), a gained action is kept apart, so it shows now and a heal doesn't give back the rest.
 */
export function gainAction(sheet: NimbleSheet, n = 1): string {
  const over = sheet.actionsSpent - turnActions(sheet)
  if (over > 0) sheet.actionsGained = Math.min(MAX_EXTRA_ACTIONS, (sheet.actionsGained ?? 0) + n)
  else sheet.actionsSpent = Math.max(-MAX_EXTRA_ACTIONS, sheet.actionsSpent - n)
  const left = actionsLeft(sheet)
  return `Gained ${n} action${n === 1 ? '' : 's'}: ${left} left.`
}

/** Gives back actions an undone use took; never turns them into extra actions. */
export function refundActions(sheet: NimbleSheet, n: number): void {
  if (sheet.actionsSpent > turnActions(sheet))
    sheet.actionsGained = Math.min(MAX_EXTRA_ACTIONS, (sheet.actionsGained ?? 0) + n)
  else sheet.actionsSpent = Math.max(Math.min(0, sheet.actionsSpent), sheet.actionsSpent - n)
}

/** Circles to draw: the turn's actions, or more while extra ones are held. */
export function actionPips(sheet: NimbleSheet): number {
  return Math.max(turnActions(sheet), actionsLeft(sheet))
}

/** Circles fill from the left: tapping a filled one spends it, an empty one restores it. */
export function toggleActionPip(sheet: NimbleSheet, n: number): void {
  if (n <= actionsLeft(sheet)) spendActions(sheet)
  else refundActions(sheet, 1)
}

export function isBloodied(sheet: NimbleSheet): boolean {
  return sheet.hp > 0 && sheet.hp <= sheet.hpMax / 2
}

/** A dead hero (Wounds at max) doesn't rest or heal back to life; only Resurrect does that. */
export const DEAD_REST = 'Dead: rests and healing don’t bring a hero back. Resurrect them first.'

export function isDead(sheet: NimbleSheet): boolean {
  return sheet.wounds >= Math.max(1, sheet.woundsMax)
}

export function resurrect(sheet: NimbleSheet): string {
  if (!isDead(sheet)) return ''
  sheet.wounds = Math.max(0, Math.max(1, sheet.woundsMax) - 1)
  sheet.hp = Math.max(1, sheet.hp)
  sheet.dying = false
  return `Resurrected: back at ${sheet.hp} HP with ${sheet.wounds} Wounds.`
}

function hasText(sheet: NimbleSheet, pattern: RegExp): boolean {
  return sheet.abilities.some((a) => pattern.test(a.desc))
}

function ignoreWounds(sheet: NimbleSheet, n: number, level: number): number {
  if (!level || !sheet.inEncounter || n <= 0) return 0
  const counter = abilityCounters(sheet, level).find((e) =>
    /\bIgnore the first Wound you would suffer each encounter\b/.test(e.ability.desc),
  )?.counters[0]
  if (!counter) return 0
  const k = Math.max(0, Math.min(n, counter.max - counter.used))
  if (k) sheet.uses[counter.id] = { ...sheet.uses[counter.id], used: counter.used + k }
  return k
}

const UNBREAKABLE = /\bWhile Raging, if you would suffer your last Wound\b/

function unbreakable(sheet: NimbleSheet, level: number, after: number): boolean {
  if (!level || !sheet.resource.active || after < Math.max(1, sheet.woundsMax)) return false
  const counter = counterLeft(sheet, level, UNBREAKABLE)?.counter
  if (!counter) return false
  sheet.uses[counter.id] = { ...sheet.uses[counter.id], used: counter.used + 1 }
  return true
}

function addWounds(sheet: NimbleSheet, n: number, level = 0): string {
  const ignored = ignoreWounds(sheet, n, level)
  const max = Math.max(1, sheet.woundsMax)
  const spared = unbreakable(sheet, level, sheet.wounds + n - ignored)
  sheet.wounds = Math.min(spared ? max - 1 : max, sheet.wounds + n - ignored)
  const kept = ignored
    ? ` Unyielding Resolve: ${ignored} Wound${ignored === 1 ? '' : 's'} ignored.`
    : ''
  const unbroken = spared ? ' Unbreakable: you don’t suffer your last Wound.' : ''
  return `${kept}${unbroken}${woundCharges(sheet, n, level)}`
}

export function gainWounds(sheet: NimbleSheet, n: number, level: number): string {
  return addWounds(sheet, n, level)
}

export function sufferWound(sheet: NimbleSheet, level: number): string {
  return `Took 1 Wound.${addWounds(sheet, 1, level)}`
}

const WOUND_CHARGE = [
  /\bWhenever you gain a Wound, gain a Burst of Speed\b/,
  /\bcharge whenever you are first Bloodied in an encounter and for every Wound you gain\b/,
]
const BLOODIED_CHARGE = /\bcharge whenever you are first Bloodied in an encounter\b/

function chargeFrom(sheet: NimbleSheet, patterns: RegExp[]): string {
  if (!sheet.inEncounter) return ''
  const ability = sheet.abilities.find((a) => patterns.some((p) => p.test(a.desc)))
  return ability ? abilityBaseName(ability.name) : ''
}

export function woundCharges(sheet: NimbleSheet, n: number, level = 0): string {
  if (n <= 0) return ''
  const notes: string[] = []
  const source = chargeFrom(sheet, WOUND_CHARGE)
  if (source) {
    sheet.resource.count += n
    const word = classBySlug(sheet.classSlug)?.resource?.diceName ?? 'charge'
    notes.push(`${source}: +${n} ${word}${n === 1 ? '' : 's'} (${sheet.resource.count}).`)
  }
  const avenger = sheet.abilities.find((a) =>
    /\bgain any Wounds, change up to that many Judgment Dice to their max\b/.test(a.desc),
  )
  const die = level ? sheetResource(sheet, level)?.die : undefined
  const rolls = sheet.resource.rolls
  if (avenger && die && rolls.length) {
    const order = rolls.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0])
    for (const [, i] of order.slice(0, n)) rolls[i] = die
    sheet.resource.rolls = [...rolls]
    notes.push(
      `${abilityBaseName(avenger.name)}: Judgment Dice ${rolls.join(', ')}; move up to half your speed for free.`,
    )
  }
  const exploding = sheet.abilities.find((a) =>
    /\bWhenever you gain a Wound, deal STR\+Wounds damage\b/.test(a.desc),
  )
  if (exploding)
    notes.push(
      `${abilityBaseName(exploding.name)}: deal ${sheet.stats.STR + sheet.wounds} damage${n > 1 ? ` ×${n}` : ''} to creatures you choose within 2 spaces (ignoring armor); they gain Smoldering.`,
    )
  return notes.length ? ` ${notes.join(' ')}` : ''
}

function bloodiedCharge(sheet: NimbleSheet, wasBloodied: boolean): string {
  const source = !wasBloodied && isBloodied(sheet) ? chargeFrom(sheet, [BLOODIED_CHARGE]) : ''
  const key = `${source}@encounter`
  if (!source || sheet.uses[key]?.used) return ''
  sheet.uses[key] = { ...sheet.uses[key], used: 1 }
  sheet.resource.count += 1
  return ` ${source}: first Bloodied, +1 charge (${sheet.resource.count}).`
}

// --- Reaver (Shadowmancer story subclass) ---------------------------------------

/** Use counter of Shadow Exploit; New encounter and Safe Rest clear it. */
const SHADOW_EXPLOIT = 'Shadow Exploit@encounter'

/** Hollow One: cut off from the patron, so tiered spells can't use Pilfered Power. */
export function isHollowOne(sheet: NimbleSheet): boolean {
  return hasAbility(sheet, 'Hollow One')
}

/** Minions the next Shadow Exploit cast costs: 1, plus 1 per spell cast that way this encounter. */
export function shadowExploitCost(sheet: NimbleSheet): number {
  return 1 + (sheet.uses[SHADOW_EXPLOIT]?.used ?? 0)
}

/** Casts with Shadow Exploit; returns the minions to sacrifice. */
export function payShadowExploit(sheet: NimbleSheet): number {
  const cost = shadowExploitCost(sheet)
  sheet.uses[SHADOW_EXPLOIT] = { ...sheet.uses[SHADOW_EXPLOIT], used: cost }
  return cost
}

/** Casts with My Blood, My Power: 1 Wound. */
export function payBloodCast(sheet: NimbleSheet, level = 0): string {
  return addWounds(sheet, 1, level)
}

const OVER_HERE =
  /\bIf an attack would cause you to drop to 0 HP, you instead move up to your speed away and take no damage\b/

/**
 * Temp HP absorbs damage first. Dropping to 0 HP means Dying, 1 Wound and lost
 * concentration; damage taken while already at 0 HP causes 2 Wounds.
 */
const MOUNTAIN =
  /\bWhile Dying, if an attack against you would be a crit, the attack is rerolled instead\b/
const ESCAPE_PLAN = /\bWhen you would drop to 0 HP or gain a Wound, you don’t\b/
const GLORIOUS_REPRIEVE =
  /\bcannot drop below 1 HP\. Whenever this triggers, they gain 1 Wound instead\b/
const COURAGE = /\bWhen you or an ally in your aura would drop to 0 HP, set their HP to 1 instead\b/

/**
 * The hero has Glorious Reprieve and a Courage! (their own or an ally's), which both answer a
 * fall to 0 HP. The book gives no order, so the player picks (`sheet.courageFirst`): Glorious
 * Reprieve first takes a Wound and keeps Courage!; Courage! first spends it and spares the Wound.
 */
export function reprieveOrCourage(sheet: NimbleSheet): boolean {
  return (
    hasText(sheet, GLORIOUS_REPRIEVE) &&
    (hasText(sheet, COURAGE) || (sheet.allyEffects ?? []).some((e) => e.key === 'courage'))
  )
}

/** A limited use that answers a fall on its own (Escape Plan, Courage!): spent, or null if none is left. */
function spendSaving(sheet: NimbleSheet, level: number, pattern: RegExp): string | null {
  const left = level ? counterLeft(sheet, level, pattern) : null
  if (!left) return null
  sheet.uses[left.counter.id] = { ...sheet.uses[left.counter.id], used: left.counter.used + 1 }
  return abilityBaseName(left.entry!.ability.name)
}

export function takeDamage(sheet: NimbleSheet, amount: number, level = 0, crit = false): string {
  if (crit && sheet.dying && hasText(sheet, MOUNTAIN))
    return `Mountain’s Endurance: the crit is rerolled instead; enter the new roll's damage.${critTaken(sheet, level)}`
  const shadows = hasAbility(sheet, 'Armor of Shadows') ? minionCount(sheet) : 0
  let left = Math.max(0, Math.floor(amount) - shadows)
  const pain = crit && hasText(sheet, /\bWhenever you are crit, reduce the damage by half\b/)
  if (pain) left = Math.floor(left / 2)
  const critNotes =
    (crit ? critTaken(sheet, level) : '') +
    (shadows && amount > 0
      ? ` Armor of Shadows: ${Math.min(shadows, Math.floor(amount))} less.`
      : '')
  const absorbed = Math.min(sheet.tempHp, left)
  const hpBefore = sheet.hp
  sheet.tempHp -= absorbed
  left -= absorbed
  const ended =
    (left + absorbed > 0 ? endEffects(sheet, 'damage') : '') +
    (absorbed > 0 && sheet.tempHp === 0 ? endEffects(sheet, 'tempHpGone') : '')
  // A form that drops you to 0 HP when it ends (Dragonform) takes the rest of this hit.
  if (hpBefore > 0 && sheet.hp <= 0) return `${ended.trim()}${downed(sheet)}${critNotes}`.trim()
  if (left <= 0) return `${ended}${critNotes}`.trim()
  if (sheet.hp <= 0) {
    const plan = spendSaving(sheet, level, ESCAPE_PLAN)
    if (plan)
      return `${plan}: you gain no Wounds. ${applyEffect(sheet, level, plan)}${ended}${critNotes}`
    sheet.dying = true
    const force =
      sheet.resource.active &&
      hasText(sheet, /\bWhile Dying and Raging, taking damage causes 1 Wound\b/)
    const n = (force ? 1 : 2) + (crit ? 1 : 0)
    const charges = addWounds(sheet, n, level)
    return `Damage while Dying${crit ? ' (crit)' : ''}: +${n} Wounds${force ? ' (Unstoppable Force)' : ''}.${charges}${ended}${critNotes}`
  }
  const wasBloodied = isBloodied(sheet)
  if (left >= sheet.hp && level) {
    const dodge = counterLeft(sheet, level, OVER_HERE)?.counter
    if (dodge) {
      sheet.uses[dodge.id] = { ...sheet.uses[dodge.id], used: dodge.used + 1 }
      return `${ended}${critNotes} Ha! I’m Over Here!: you take no damage and move up to your speed away.`.trim()
    }
  }
  if (left >= sheet.hp && level) {
    const reprieve = hasText(sheet, GLORIOUS_REPRIEVE) && !sheet.courageFirst
    const saved = reprieve
      ? null
      : (spendSaving(sheet, level, ESCAPE_PLAN) ?? spendSaving(sheet, level, COURAGE))
    const courage = saved || reprieve ? null : spendAllyEffect(sheet, 'courage')
    if (courage) {
      sheet.hp = 1
      const bloodied = bloodiedCharge(sheet, wasBloodied)
      return `Courage! (${courage.from}): you don’t drop to 0 HP; you are at 1 HP.${ended}${bloodied}${critNotes}`.trim()
    }
    if (saved) {
      sheet.hp = 1
      const bloodied = bloodiedCharge(sheet, wasBloodied)
      const hidden = /Escape Plan/.test(saved) ? ` ${applyEffect(sheet, level, saved)}` : ''
      return `${saved}: you don’t drop to 0 HP; you are at 1 HP.${hidden}${ended}${bloodied}${critNotes}`.trim()
    }
  }
  sheet.hp = Math.max(0, sheet.hp - left)
  const bloodied = bloodiedCharge(sheet, wasBloodied)
  if (sheet.hp > 0) return `${ended}${bloodied}${critNotes}`.trim()
  if (hasText(sheet, GLORIOUS_REPRIEVE)) {
    sheet.hp = 1
    const charges = addWounds(sheet, 1, level)
    return `Glorious Reprieve: you stay at 1 HP and gain 1 Wound instead.${charges}${ended}${bloodied}${critNotes}`
  }
  sheet.dying = true
  const charges = addWounds(sheet, 1, level)
  return `Down to 0 HP: +1 Wound, Dying.${charges}${ended}${downed(sheet)}${critNotes}`
}

function critTaken(sheet: NimbleSheet, level: number): string {
  const notes: string[] = []
  const more = sheet.abilities.find((a) =>
    /\bWhenever an enemy crits you, gain 1 Fury Die\b/.test(a.desc),
  )
  const titan = sheet.abilities.find((a) => /\bare crit by an enemy, Rage for free\b/.test(a.desc))
  if (titan && level) notes.push(`${abilityBaseName(titan.name)}: ${rage(sheet, level, true)}`)
  if (more && level && sheet.resource.active)
    notes.push(`${abilityBaseName(more.name)}: ${addFury(sheet, level, 1)}`)
  for (const a of sheet.abilities) {
    if (/\bWhenever you are crit, reduce the damage by half\b/.test(a.desc))
      notes.push(
        `${abilityBaseName(a.name)}: the crit's damage is halved; the attacker takes the same amount.`,
      )
    if (/^\(1\/encounter\) When crit, gain 1 action\b/.test(a.desc))
      notes.push(`${abilityBaseName(a.name)}: you may gain 1 action (Use it in Actions).`)
  }
  return notes.length ? ` ${notes.join(' ')}` : ''
}

/**
 * Concentration ends: the effects it held end, and so does a status the hero gave
 * themselves with that spell (Electrocharge, Fly → Flying).
 */
export function endConcentration(sheet: NimbleSheet): string {
  const spell = sheet.concentration.trim()
  sheet.concentration = ''
  if (!spell) return ''
  let notes = endEffects(sheet, 'concentration')
  const status = statusFromSpell(spell)
  if (status && sheet.conditions.includes(status)) {
    removeCondition(sheet, status)
    notes += ` ${status} ends with your Concentration.`
  }
  return notes
}

/** What dropping to 0 HP ends: concentration, Rage and 0-HP effects. */
function downed(sheet: NimbleSheet): string {
  const hadFocus = sheet.concentration.trim() !== ''
  const focus = endConcentration(sheet)
  const rageEnds = sheet.resource.active && !hasAbility(sheet, 'Deep Rage')
  if (rageEnds) endRage(sheet)
  const lost = endEffects(sheet, 'zeroHp') + focus
  return `${hadFocus ? ' Concentration broken.' : ''}${rageEnds ? ' Your Rage ends.' : ''}${lost}`
}

/** Healing; back at max HP, the Gnome's Optimistic can be given again. */
export function heal(sheet: NimbleSheet, amount: number): void {
  if (isDead(sheet)) return
  sheet.hp = Math.max(0, Math.min(sheet.hpMax, sheet.hp + Math.max(0, Math.floor(amount))))
  if (sheet.hp > 0) sheet.dying = false
  if (sheet.hp >= sheet.hpMax && sheet.uses[OPTIMISTIC_USED]?.used)
    sheet.uses[OPTIMISTIC_USED] = { used: 0 }
}

/** Mana a hero can spend right now, temporary mana included. */
export function manaPool(sheet: NimbleSheet): number {
  return sheet.mana.current + sheet.mana.temp
}

/** Spends temporary mana first. Returns false, changing nothing, when there isn't enough. */
export function spendMana(sheet: NimbleSheet, cost: number): boolean {
  if (cost > manaPool(sheet)) return false
  const fromTemp = Math.min(sheet.mana.temp, cost)
  sheet.mana.temp -= fromTemp
  sheet.mana.current -= cost - fromTemp
  return true
}

const STATS = /^(STR|DEX|INT|WIL)$/
const KINETIC = 'Kinetic Barrage@encounter'

export function attackBonus(
  sheet: NimbleSheet,
  level: number,
  attack: { melee: boolean },
  judgmentHeld: number,
): { flat: number; notes: string[] } {
  let flat = 0
  const notes: string[] = []
  const stat = (s: string) => (STATS.test(s) ? sheet.stats[s as NimbleStat] : Number(s) || 0)
  for (const a of sheet.abilities) {
    const name = abilityBaseName(a.name)
    const ranged = /\bAdd (STR|DEX|INT|WIL) to your ranged weapon damage\b/.exec(a.desc)?.[1]
    if (ranged && !attack.melee) {
      flat += stat(ranged)
      notes.push(`${name} +${stat(ranged)}`)
    }
    const unending =
      /\bWhile you have no Judgment Dice, gain \+(\d+) damage to melee attacks\b/.exec(a.desc)?.[1]
    if (unending && attack.melee && judgmentHeld === 0) {
      flat += Number(unending)
      notes.push(`${name} +${unending}`)
    }
    const kinetic = /\bcumulative \+(STR|DEX|INT|WIL) bonus to all damage\b/.exec(a.desc)?.[1]
    const misses = sheet.uses[KINETIC]?.used ?? 0
    if (kinetic && misses > 0) {
      flat += stat(kinetic) * misses
      notes.push(`${name} +${stat(kinetic) * misses}`)
    }
  }
  const enchanted = weaponEnchantment(sheet)
  if (enchanted?.damage) {
    flat += enchanted.damage
    notes.push(`${enchanted.spell} +${enchanted.damage}`)
  }
  return { flat, notes }
}

export interface AttackOutcome {
  melee: boolean
  miss: boolean
  crit: boolean
  quarry: boolean
  /** Paid for with a class charge (Thrill of the Hunt): it can't generate new ones. */
  charged?: boolean
  /** The target's max HP from the Target row (KILL), when the player set it. */
  targetMaxHp?: number
}

const KILL = /\bWhen you crit an enemy with fewer max HP than you, it dies\b/

/** KILL: a crit on an enemy with fewer max HP than the hero kills it. */
export function killNote(sheet: NimbleSheet, targetMaxHp?: number): string {
  const a = sheet.abilities.find((x) => KILL.test(x.desc))
  if (!a) return ''
  const name = abilityBaseName(a.name)
  if (!targetMaxHp) return ` ${name}: it dies if its max HP is under ${sheet.hpMax}.`
  return targetMaxHp < sheet.hpMax
    ? ` ${name}: its max HP ${targetMaxHp} is under your ${sheet.hpMax}: it dies.`
    : ` ${name}: its max HP ${targetMaxHp} isn't under your ${sheet.hpMax}.`
}

function counterLeft(sheet: NimbleSheet, level: number, pattern: RegExp) {
  const entry = abilityCounters(sheet, level).find((e) => pattern.test(e.ability.desc))
  const counter = entry?.counters[0]
  return counter && counter.used < counter.max ? { entry, counter } : null
}

function bump(sheet: NimbleSheet, id: string): number {
  const used = (sheet.uses[id]?.used ?? 0) + 1
  sheet.uses[id] = { ...sheet.uses[id], used }
  return used
}

/** The Medium Companion's Ferocious (Heroes p. 81): a crit on your quarry sends it in again. */
const FEROCIOUS =
  /\bFerocious: whenever you or your companion crit your quarry, your companion attacks again for LVL damage\b/
export const BURNING_SOUL = /\bDouble any fire damage you deal\b/
const FURY_ON_CRIT = /\bwhenever you crit or kill an enemy, change 1 Fury Die to the maximum\b/
const SECOND_CRIT = /\bWhen you land a critical hit for the second time on a turn\b/
const CRIT_FIRE = /^\(1\/turn\) When you crit, deal fire damage equal to your STR\+Wounds\b/
const THRILL =
  /\bwhenever: your quarry dies, or you hit your quarry in melee or crit your quarry at range\b/

/**
 * Abilities a crit with this attack sets off, by name: what the Crit button
 * applies for a player who rolls their own dice (the app's own rolls do it in
 * `afterAttack`).
 */
export function critTriggerNames(
  sheet: NimbleSheet,
  out: { melee: boolean; quarry: boolean },
): string[] {
  const named = (pattern: RegExp) =>
    sheet.abilities.filter((a) => pattern.test(a.desc)).map((a) => abilityBaseName(a.name))
  return [
    ...(sheet.resource.active ? named(FURY_ON_CRIT) : []),
    ...named(SECOND_CRIT),
    ...named(CRIT_FIRE),
    ...(out.quarry && !out.melee && sheet.inEncounter ? named(THRILL) : []),
  ]
}

/** Blood Frenzy: the lowest Fury Die goes to its max (a crit sets it off, or a kill from its tile). */
function maxLowestFury(sheet: NimbleSheet, level: number): string {
  const die = sheetResource(sheet, level)?.die
  const rolls = sheet.resource.rolls
  if (!sheet.resource.active || !die || !rolls.length) return 'No Fury Die to change.'
  const low = rolls.indexOf(Math.min(...rolls))
  sheet.resource.rolls = rolls.map((v, i) => (i === low ? die : v))
  return `A Fury Die set to ${die} (Fury ${total(sheet.resource.rolls)}).`
}

export function afterAttack(sheet: NimbleSheet, level: number, out: AttackOutcome): string {
  const notes: string[] = []
  sheet.uses[LAST_MISS] = { used: out.miss ? 1 : 0 }
  if (out.crit && !out.miss) sheet.uses[CRIT_LANDED] = { used: 1 }
  const named = (pattern: RegExp) => sheet.abilities.find((a) => pattern.test(a.desc))
  if (out.miss) {
    const titan = named(/\bAfter you miss an attack or are crit by an enemy, Rage for free\b/)
    if (titan) notes.push(`${abilityBaseName(titan.name)}: ${rage(sheet, level, true)}`)
    const feint = named(/\bIf you miss for the 2nd time in a single round\b/)
    if (feint && bump(sheet, 'Feinting Attack@round') === 2)
      notes.push(`${abilityBaseName(feint.name)}: change the primary die to any result instead.`)
    const unleash = counterLeft(
      sheet,
      level,
      /^\(1\/encounter\) When you miss, you can crit instead\b/,
    )
    if (unleash)
      notes.push(
        `${abilityBaseName(unleash.entry!.ability.name)}: you can crit instead (use it in Actions).`,
      )
  }
  const ferocious = named(FEROCIOUS)
  if (ferocious && out.crit && !out.miss && out.quarry) {
    const steps = [...ferocious.desc.matchAll(/\bL(\d+): (\d+) spaces\b/g)]
    const spaces = steps.reduce((n, m) => (level >= Number(m[1]) ? Number(m[2]) : n), 2)
    notes.push(
      `Ferocious: your companion attacks again for ${level} damage (ignoring armor); you may move up to ${spaces} spaces for free.`,
    )
  }
  if (out.crit && !out.miss) {
    const kill = killNote(sheet, out.targetMaxHp).trim()
    if (kill) notes.push(kill)
  }
  if (out.crit) {
    const frenzy = sheet.resource.active ? counterLeft(sheet, level, FURY_ON_CRIT) : null
    const die = sheetResource(sheet, level)?.die
    const rolls = sheet.resource.rolls
    if (frenzy && die && rolls.length && Math.min(...rolls) < die) {
      sheet.uses[frenzy.counter.id] = {
        ...sheet.uses[frenzy.counter.id],
        used: frenzy.counter.used + 1,
      }
      notes.push(`${abilityBaseName(frenzy.entry!.ability.name)}: ${maxLowestFury(sheet, level)}`)
    }
    const tempo = named(SECOND_CRIT)
    if (tempo && bump(sheet, 'Steal Tempo@turn') === 2)
      notes.push(`${abilityBaseName(tempo.name)}: the target loses 1 action. ${gainAction(sheet)}`)
    const chain = counterLeft(sheet, level, CRIT_FIRE)
    if (chain) {
      const burning = hasText(sheet, BURNING_SOUL) ? 2 : 1
      notes.push(
        `${abilityBaseName(chain.entry!.ability.name)}: you may deal ${(sheet.stats.STR + sheet.wounds) * burning} fire damage to creatures within 2 spaces (use it in Actions).`,
      )
    }
  }
  const thrill = named(THRILL)
  if (
    thrill &&
    out.quarry &&
    !out.charged &&
    !out.miss &&
    (out.melee || out.crit) &&
    sheet.inEncounter
  ) {
    sheet.resource.count += 1
    const ground = named(
      /\bgain one or more Thrill of the Hunt charges, move up to half your speed\b/,
    )
    notes.push(
      `${abilityBaseName(thrill.name)}: +1 charge (${sheet.resource.count}).${ground ? ` ${abilityBaseName(ground.name)}: move up to half your speed for free.` : ''}`,
    )
  }
  return notes.length ? ` ${notes.join(' ')}` : ''
}

export function noteMiss(sheet: NimbleSheet): void {
  if (
    !sheet.abilities.some((a) =>
      /\bcumulative \+(?:STR|DEX|INT|WIL) bonus to all damage\b/.test(a.desc),
    )
  )
    return
  sheet.uses[KINETIC] = { ...sheet.uses[KINETIC], used: (sheet.uses[KINETIC]?.used ?? 0) + 1 }
}

export function zealotMax(sheet: NimbleSheet): number {
  const zealot = sheet.abilities.some((a) =>
    /\bspend mana \(up to your highest unlocked spell tier\)/.test(a.desc),
  )
  return zealot ? Math.min(sheet.spells.tier, manaPool(sheet)) : 0
}

const STEAL = /\bSteal up to (STR|DEX|INT|WIL) actions from your next turn\b/

export function stealState(
  sheet: NimbleSheet,
): { key: string; max: number; pending: number; cooldown: boolean } | null {
  const ability = sheet.abilities.find((a) => STEAL.test(a.desc))
  const stat = ability && (STEAL.exec(ability.desc)?.[1] as NimbleStat | undefined)
  if (!ability || !stat) return null
  const key = abilityBaseName(ability.name)
  return {
    key,
    max: Math.max(0, sheet.stats[stat]),
    pending: sheet.uses[`${key}@stolen`]?.used ?? 0,
    cooldown: !!sheet.uses[`${key}@cooldown`]?.used,
  }
}

/** "Steal up to INT actions" (Heroes p. 16): `count` of them, the most when not given. */
export function stealActions(sheet: NimbleSheet, count?: number): string {
  const steal = stealState(sheet)
  if (!steal || steal.max < 1) return ''
  if (steal.pending) return `${steal.key}: already stole from your next turn.`
  if (steal.cooldown) return `${steal.key}: you cannot use this 2 turns in a row.`
  const n = Math.max(1, Math.min(steal.max, Math.floor(count ?? steal.max)))
  sheet.uses[`${steal.key}@stolen`] = { used: n }
  // Taken while waiting: the turn coming up is the next one, so its start pays it back.
  if (sheet.inEncounter && !sheet.turnActive) sheet.uses[`${steal.key}@offTurn`] = { used: 1 }
  return `${steal.key}: ${gainAction(sheet, n)} Your next turn starts ${n} short.`
}

/** A steal taken off-turn comes out of the turn that starts next (Start turn, not End turn). */
function settleStolenAtStart(sheet: NimbleSheet): string {
  const steal = stealState(sheet)
  if (!steal?.pending || !sheet.uses[`${steal.key}@offTurn`]?.used) return ''
  sheet.uses[`${steal.key}@offTurn`] = { used: 0 }
  sheet.uses[`${steal.key}@stolen`] = { used: 0 }
  sheet.uses[`${steal.key}@cooldown`] = { used: 1 }
  sheet.actionsSpent = Math.max(0, sheet.actionsSpent)
  spendActions(sheet, steal.pending)
  return ` ${steal.pending} action${steal.pending === 1 ? '' : 's'} stolen earlier.`
}

function settleStolen(sheet: NimbleSheet): string {
  const steal = stealState(sheet)
  if (!steal) return ''
  sheet.uses[`${steal.key}@cooldown`] = { used: 0 }
  if (!steal.pending) return ''
  sheet.uses[`${steal.key}@stolen`] = { used: 0 }
  sheet.uses[`${steal.key}@cooldown`] = { used: 1 }
  sheet.actionsSpent = Math.min(turnActions(sheet), steal.pending)
  return ` ${steal.pending} action${steal.pending === 1 ? '' : 's'} stolen last turn.`
}

const TRIGGERS: {
  pattern: RegExp
  label: (m: RegExpExecArray, sheet: NimbleSheet, level: number) => string
  fire: (m: RegExpExecArray, sheet: NimbleSheet, level: number) => string
}[] = [
  {
    pattern:
      /(?:^|[,.;:]\s*|\band )you gain ((?:STR|DEX|INT|WIL|LVL|\d+)(?:\+(?:STR|DEX|INT|WIL|LVL|\d+))*) temp HP\b/,
    label: (m, sheet, level) => `Gain ${limitValue(m[1]!, sheet, level)} temp HP`,
    fire: (m, sheet, level) => {
      const amount = limitValue(m[1]!, sheet, level)
      sheet.tempHp = Math.max(sheet.tempHp, amount)
      return `${amount} temp HP (${sheet.tempHp} now).`
    },
  },
  {
    pattern: /(?:^|[,.;:]\s*|\band |\byou )gain (\d+) actions?\b/,
    label: (m) => `Gain ${m[1]} action${m[1] === '1' ? '' : 's'}`,
    fire: (m, sheet) => gainAction(sheet, Number(m[1])),
  },
  {
    pattern: /\bgain (\d+) Fury Dice?\b(?! instead)/,
    label: (m) => `Gain ${m[1]} Fury Di${m[1] === '1' ? 'e' : 'ce'}`,
    fire: (m, sheet, level) =>
      sheet.resource.active ? addFury(sheet, level, Number(m[1])) : 'Not raging: no Fury Die.',
  },
  {
    pattern: /\b[Gg]ain (?:a|1) (Thrill of the Hunt charge|Burst of Speed)\b/,
    label: (m) => `Gain a ${m[1]}`,
    fire: (m, sheet, level) => {
      const max = sheetResource(sheet, level)?.max || Infinity
      if (sheet.resource.count >= max) return `${m[1]}: already at the max (${max}).`
      sheet.resource.count += 1
      return `+1 ${m[1]} (${sheet.resource.count}).`
    },
  },
  {
    pattern: /\bsummon (?:a|another) shadow minion\b/,
    label: () => 'Summon a shadow minion',
    fire: (_m, sheet, level) => addSummon(sheet, level, 'shadow-minion'),
  },
]

/** Gains the rules already make on their own (woundCharges, critTaken): no button for them. */
const AUTOMATIC_GAINS = [...WOUND_CHARGE, /\bWhenever an enemy crits you, gain 1 Fury Die\b/]

export function abilityTrigger(
  sheet: NimbleSheet,
  level: number,
  text: string,
): { label: string; fire: () => string } | null {
  if (AUTOMATIC_GAINS.some((p) => p.test(text))) return null
  for (const t of TRIGGERS) {
    const m = t.pattern.exec(text)
    if (m) return { label: t.label(m, sheet, level), fire: () => t.fire(m, sheet, level) }
  }
  return null
}

/**
 * Why a trigger can't fire now: an invention upgrade's repair-check gain ("−3 repair DC. If you
 * get a 20 or more, gain 1 action back") only comes while that invention is being repaired.
 */
export function triggerWhy(sheet: NimbleSheet, name: string, text: string): string {
  if (!/\brepair DC\b/.test(text)) return ''
  const item = repairedItem(name)
  return sheet.malfunctions.includes(item) ? '' : `Only while repairing ${item}`
}

const repairedItem = (name: string) => name.split(':')[0]!.trim()

export function namedTrigger(
  sheet: NimbleSheet,
  level: number,
  name: string,
  text: string,
): { label: string; fire: () => string } | null {
  const trigger = abilityTrigger(sheet, level, text)
  if (!trigger) return null
  const limited =
    /^\(\d+\/(?:turn|round|encounter|day|Safe Rest)\)/i.test(text) &&
    abilityCounters(sheet, level).some((e) => e.ability.name === name && e.counters.length === 1)
  if (limited) return null
  if (!/\brepair DC\b/.test(text)) return trigger
  const item = repairedItem(name)
  return {
    label: `Repaired on a 20+: ${trigger.label.toLowerCase()}`,
    fire: () => `${trigger.fire()} ${setMalfunction(sheet, item, false)}`,
  }
}

/** Abilities "Your <spell> … whenever they would crit" names, for the Crit button. */
export function critTriggerSources(sheet: NimbleSheet, source: string): string[] {
  const about = new RegExp(`\\bYour ${source}\\b[^.]*\\bwhenever they would crit\\b`)
  return sheet.abilities.filter((a) => about.test(a.desc)).map((a) => abilityBaseName(a.name))
}

const RAGING_TEMPEST = /\bWhenever you crit with a tiered spell, you may cast a cantrip for free\b/

export function critTriggers(
  sheet: NimbleSheet,
  level: number,
  source: string,
  targetMaxHp?: number,
): string {
  const notes: string[] = []
  const kill = killNote(sheet, targetMaxHp).trim()
  if (kill) notes.push(kill)
  const tempest = sheet.abilities.find((a) => RAGING_TEMPEST.test(a.desc))
  if (tempest && sheet.inEncounter && (spellByName(source)?.tier ?? 0) > 0) {
    armFreeCast(sheet, abilityBaseName(tempest.name), 0)
    notes.push(
      `${abilityBaseName(tempest.name)}: cast a cantrip for free now, from a school you haven’t cast from this turn.`,
    )
  }
  for (const a of sheet.abilities) {
    const about = new RegExp(`\\bYour ${source}\\b[^.]*\\bwhenever they would crit\\b`)
    if (!about.test(a.desc)) continue
    const crit = a.desc.slice(a.desc.indexOf('whenever they would crit'))
    const trigger = abilityTrigger(sheet, level, crit)
    if (trigger) notes.push(`${abilityBaseName(a.name)}: ${trigger.fire()}`)
  }
  return notes.join(' ')
}

export function manaCost(text: string): number {
  return Number(/\b[Ss]pend (\d+) mana\b/.exec(text)?.[1] ?? 0)
}

export function selfGains(sheet: NimbleSheet, level: number, text: string): string {
  const notes: string[] = []
  const first = text.replace(/^\s*\([^)]*\)\s*/, '').split(/(?<=[.!])\s+/)[0] ?? ''
  if (/\byou may (?:suffer|gain) (?:1|a) Wound\b/.test(first)) notes.push(sufferWound(sheet, level))
  const actions =
    /\bsuffer (?:1|a) Wound to gain (\d+) actions?\b/.exec(first)?.[1] ??
    /(?:^|[,:)]\s*|\byou )gain (\d+) actions?\b/i.exec(first)?.[1] ??
    /\bGive all party members (\d+) actions?\b/.exec(text)?.[1]
  if (actions) notes.push(gainAction(sheet, Number(actions)))
  if (FURY_ON_CRIT.test(text)) notes.push(maxLowestFury(sheet, level))
  if (
    /\bReaction \(when you would drop to 0 HP\): drop to 1 HP instead\b/i.test(text) &&
    sheet.hp <= 0
  ) {
    sheet.hp = 1
    sheet.dying = false
    sheet.wounds = Math.max(0, sheet.wounds - 1)
    notes.push('You stay at 1 HP; the Wound from dropping is undone.')
  }
  if (NULLIFY.test(text)) {
    sheet.uses[NULLIFIED] = { used: 1 }
    oweDemand(sheet)
    notes.push('Your next action this turn ignores all disadvantage; then Demand Control.')
  }
  if (PREDATOR.test(text)) {
    sheet.uses[PREDATOR_TURN] = { used: 1 }
    notes.push('This turn your weapon attacks ignore cover and armor.')
  }
  if (HEADS.test(text)) {
    sheet.uses[SURE_HITS] = { used: 1 }
    notes.push('This round your attacks don’t miss and crit 1 lower.')
  }
  const temp = /\byou gain (LVL|\d+) temp HP\b/.exec(text)?.[1]
  if (temp) {
    const amount = temp === 'LVL' ? level : Number(temp)
    sheet.tempHp = Math.max(sheet.tempHp, amount)
    notes.push(`Gained ${amount} temp HP.`)
  }
  return notes.length ? ` ${notes.join(' ')}` : ''
}

export interface SpellshapeCost {
  min: number
  more: boolean
  refund: number
  actions: number
  faster: boolean
  /** Echo Casting's "2×mana": paid with the spell, this many times its mana (min `min`). */
  perSpell: number
}

export function spellshapeCost(desc: string): SpellshapeCost | null {
  const m = /^\((–|-)?(\d+)(\+| or more)?(?:×mana, min\. (\d+))? mana\)/.exec(desc)
  if (!m) return null
  const refund = m[1] ? Number(m[2]) : 0
  const perSpell = m[4] ? Number(m[2]) : 0
  return {
    min: refund ? 0 : Number(m[4] ?? m[2]),
    more: !!m[3],
    refund,
    actions: /\bSpend 1 additional action\b/.test(desc) ? 1 : 0,
    faster: /\bReduce the action cost of a spell by 1\b/.test(desc),
    perSpell,
  }
}

/**
 * Methodical Spellweaver's pending discount: the next tiered spell costs this much less mana
 * (min 1). Heroes p. 34: the action buys a cheaper spell, not mana back.
 */
export const METHODICAL = 'Methodical Spellweaver~next@turn'

/** A spell's mana after a pending Methodical Spellweaver (min 1; a free spell stays free). */
export function methodicalMana(sheet: NimbleSheet, mana: number): number {
  const off = sheet.uses[METHODICAL]?.used ?? 0
  return off && mana > 0 ? Math.max(1, mana - off) : mana
}

/** Echo Casting's price for a copy of a spell that cost `mana`: 2×mana, min. 1 (Heroes p. 34). */
export function echoMana(sheet: NimbleSheet, mana: number): number {
  const desc = sheet.abilities.find((a) => abilityBaseName(a.name) === 'Echo Casting')?.desc ?? ''
  const cost = spellshapeCost(desc)
  return cost?.perSpell ? Math.max(cost.min, cost.perSpell * mana) : 0
}

/** The most mana an option takes: what you have, capped where its text says "up to your WIL". */
export function spellshapeMax(sheet: NimbleSheet, desc: string): number {
  const stat = /\bup to your (STR|DEX|INT|WIL)\)/.exec(desc)?.[1] as NimbleStat | undefined
  return Math.min(manaPool(sheet), stat ? Math.max(1, sheet.stats[stat]) : Infinity)
}

export function spellshape(sheet: NimbleSheet, level: number, name: string, amount = 0): string {
  const desc = sheet.abilities.find((a) => a.name === name)?.desc ?? ''
  const cost = spellshapeCost(desc)
  if (!cost) return ''
  const counter = abilityCounters(sheet, level).find(
    (e) => abilityBaseName(e.ability.name) === 'Spellshaper',
  )?.counters[0]
  if (counter && counter.used >= counter.max)
    return `${name}: you already used Spellshaper this turn.`
  const mana = cost.refund || cost.perSpell ? 0 : Math.max(cost.min, amount)
  if (mana > manaPool(sheet)) return `${name} needs ${mana} mana; you have ${manaPool(sheet)}.`
  if (mana > spellshapeMax(sheet, desc))
    return `${name} takes at most ${spellshapeMax(sheet, desc)} mana.`
  if (actionsLeft(sheet) < cost.actions)
    return `${name} takes ${cost.actions} more action; you have ${actionsLeft(sheet)}.`
  const notes: string[] = []
  if (mana) {
    spendMana(sheet, mana)
    notes.push(`spent ${mana} mana`)
  }
  if (cost.actions) {
    spendActions(sheet, cost.actions)
    notes.push(`spent ${cost.actions} action`)
  }
  if (cost.refund) {
    sheet.uses[METHODICAL] = { used: cost.refund }
    notes.push(`your next spell costs ${cost.refund} less mana (min 1)`)
  }
  if (cost.faster) {
    sheet.uses[STRETCHED] = { used: 1 }
    notes.push('your next spell takes 1 action less (min 1)')
  }
  if (/\bcast a copy of that spell on a 2nd target for free\b/.test(desc)) {
    sheet.uses[ECHO] = { used: 1 }
    notes.push(
      'your next tiered single-target spell also hits a 2nd target, for 2× its mana (min. 1)',
    )
  }
  if (counter) sheet.uses[counter.id] = { ...sheet.uses[counter.id], used: counter.used + 1 }
  return `${name}: ${notes.join(', ')}.`
}

const ENDURING_SOUL = /\bgain Hit Dice equal to the actions you get on your first turn\b/
const SOUL_DICE = 'Enduring Soul@hitDice'

function expireSoulDice(sheet: NimbleSheet): void {
  const record = sheet.uses[SOUL_DICE]
  if (!record?.used) return
  const spent = sheet.hitDiceUsed - (record.max ?? sheet.hitDiceUsed)
  sheet.hitDiceUsed += Math.max(0, record.used - Math.max(0, spent))
  sheet.uses[SOUL_DICE] = { used: 0 }
}

function grantSoulDice(sheet: NimbleSheet, n: number): string {
  expireSoulDice(sheet)
  if (n < 1 || !sheet.abilities.some((a) => ENDURING_SOUL.test(a.desc))) return ''
  sheet.hitDiceUsed -= n
  sheet.uses[SOUL_DICE] = { used: n, max: sheet.hitDiceUsed }
  return ` Enduring Soul: +${n} Hit Dice until combat ends.`
}

export function hitDiceLeft(sheet: NimbleSheet): number {
  return Math.max(0, sheet.hitDice - sheet.hitDiceUsed)
}

export interface FieldRestOptions {
  /** Hit Dice to spend; clamped to the dice left. */
  dice: number
  /** Made camp (8 hours with food and sleep): each die gives its maximum instead of a roll. */
  camp: boolean
  /**
   * The player's own Hit Die rolls (Catch Breath with Manual dice), one per die, kept to
   * the die's faces: how many there are is how many dice are spent (up to the dice left).
   */
  rolls?: number[]
}

/**
 * Hit Dice that should bring the hero to full HP: exact when making camp, by the
 * average roll otherwise. At least 1 while HP is missing, never more than the dice left.
 */
export function fieldRestDice(sheet: NimbleSheet, camp: boolean): number {
  const missing = sheet.hpMax - sheet.hp
  const left = hitDiceLeft(sheet)
  if (missing <= 0 || left === 0) return 0
  const perDie = (camp ? sheet.hitDie : (sheet.hitDie + 1) / 2) + sheet.stats.STR
  if (perDie <= 0) return left
  return Math.min(left, Math.max(1, Math.ceil(missing / perDie)))
}

const SONG_OF_REST =
  /\bWhenever you Field Rest, you may play a song and allow anyone who spends Hit Dice to heal additional HP equal to your WIL\b/
const TENACITY =
  /\bWhenever you expend your Hit Dice to recover HP, for every 10 HP you would recover, you may heal 1 Wound instead\b/

const FIELD_MEDIC =
  /\bif you spent at least ten minutes examining their wounds, they can add your Examination bonus\b/

/** Field Medic: a Field Rest is ten minutes or more, time enough to examine the wounds. */
export function fieldMedicBonus(sheet: NimbleSheet): number {
  if (!hasText(sheet, FIELD_MEDIC)) return 0
  const exam = sheet.skills.find((k) => k.name === 'Examination')
  return exam ? Math.max(0, Math.min(MAX_SKILL_BONUS, sheet.stats[exam.stat] + exam.points)) : 0
}

/**
 * Field Rest: catch your breath (10 minutes, roll each Hit Die) or make camp
 * (8 hours with food and sleep, take each die's maximum). Each die adds STR,
 * which lowers it when negative, never below 0. Spends nothing at full HP.
 */
export function fieldRest(
  sheet: NimbleSheet,
  { dice, camp, rolls }: FieldRestOptions,
  rng: Rng = Math.random,
): string {
  const own =
    !camp && rolls?.length
      ? rolls.map((v) => Math.min(sheet.hitDie, Math.max(1, Math.round(v))))
      : null
  const count = Math.min(hitDiceLeft(sheet), own ? own.length : Math.max(0, Math.floor(dice)))
  if (count === 0 || sheet.hp >= sheet.hpMax || isDead(sheet)) return ''
  const values = own
    ? own.slice(0, count)
    : Array.from({ length: count }, () => (camp ? sheet.hitDie : rollDie(sheet.hitDie, rng)))
  const medic = fieldMedicBonus(sheet)
  const total = values.reduce((sum, v) => sum + Math.max(0, v + sheet.stats.STR), 0) + medic
  const before = sheet.hp
  sheet.hitDiceUsed += count
  heal(sheet, total)
  const gained = sheet.hp - before
  const label = camp ? 'Make Camp' : 'Catch Breath'
  const detail = `${camp ? 'took' : 'rolled'} ${values.join(', ')}, ${sign(sheet.stats.STR)} STR each`
  const capped = gained < total ? ` (${total - gained} lost over max)` : ''
  const wounds = Math.min(sheet.wounds, Math.floor(total / 10))
  const song = hasText(sheet, SONG_OF_REST)
    ? ` Song of Rest (1/day): anyone who spends Hit Dice heals ${Math.max(0, sheet.stats.WIL)} more.`
    : ''
  const tenacity =
    wounds && hasText(sheet, TENACITY)
      ? ` Mountainous Tenacity: you may heal up to ${wounds} Wound${wounds === 1 ? '' : 's'} instead of ${wounds * 10} of that HP.`
      : ''
  const examined = medic ? ` Field Medic: +${medic} (Examination, after examining the wounds).` : ''
  return `${label}: ${count} Hit ${count === 1 ? 'Die' : 'Dice'} (${detail}), +${gained} HP${capped}.${examined}${tenacity}${song}`
}

/** A Safe Rest restores HP, Hit Dice, mana and limited uses, and heals 1 Wound. */
export function safeRest(sheet: NimbleSheet, level: number): string {
  if (isDead(sheet)) return DEAD_REST
  const ended = endEffects(sheet, 'rest') + expireAllyEffects(sheet, 'rest')
  sheet.turnActive = false
  sheet.inEncounter = false
  sheet.turnDone = false
  sheet.hp = sheet.hpMax
  sheet.tempHp = 0
  sheet.dying = false
  sheet.hitDiceUsed = 0
  sheet.wounds = Math.max(0, sheet.wounds - 1)
  sheet.mana.current = sheet.mana.max
  sheet.mana.temp = 0
  for (const tracker of Object.values(sheet.uses)) tracker.used = 0
  sheet.resource.count = 0
  endRage(sheet)
  sheet.actionsSpent = 0
  delete sheet.actionsGained
  sheet.rushed = 0
  sheet.reactionsUsed = []
  sheet.casting = { ...NOT_CASTING }
  const refilled = refillResource(sheet, level, 'rest')
  const gone = summonsGone([...endSummons(sheet, 'rest'), ...endCustomSummons(sheet, 'rest')])
  const before = ended ? ` First:${ended}` : ''
  return `Safe Rest: HP, Hit Dice, mana and limited uses restored; 1 Wound healed; temp HP expired.${before}${refilled}${gone}`
}

function summonsGone(names: string[]): string {
  return names.length ? ` ${names.join(', ')} ${names.length === 1 ? 'is' : 'are'} gone.` : ''
}

const NOT_CASTING = { spell: '', actions: 0 }
/** Dragonform: "Gain 3 actions" once the form takes hold. */
const SPELL_GAINS_ACTIONS = /\bGain (\d+) actions\b/

/** Concentration starts once the spell is fully cast. */
function finishCasting(sheet: NimbleSheet, spell: string, level: number, at?: number): string {
  if (sheet.casting.spell === spell) sheet.casting = { ...NOT_CASTING }
  const def = spellByName(spell)
  const concentrates = /\bConcentration\b/.test(def?.desc ?? '')
  const dropped = concentrates && sheet.concentration ? endConcentration(sheet) : ''
  const summoned = summonFromSpell(sheet, level, spell, at)
  const status = applyCastEffect(sheet, level, spell, Math.max(0, (at ?? 0) - (def?.tier ?? 0)))
  const gain = Number(SPELL_GAINS_ACTIONS.exec(def?.desc ?? '')?.[1] ?? 0)
  const actions = gain ? ` ${gainAction(sheet, gain)}` : ''
  const summon = `${summoned ? ` ${summoned}` : ''}${status}${actions}`
  if (!concentrates) return summon
  sheet.concentration = spell
  return `${dropped} Concentrating.${summon}`
}

/**
 * True while a spell is still being cast: another spell that takes actions has to
 * wait for it, or the player stops casting. Check before charging the new spell.
 */
export function castingBlocks(sheet: NimbleSheet, actions: number): boolean {
  return actions > 0 && sheet.casting.actions > 0
}

/** Gives up on the spell being cast; what it cost is not refunded. */
export function stopCasting(sheet: NimbleSheet): string {
  const { spell } = sheet.casting
  sheet.casting = { ...NOT_CASTING }
  return spell ? `Stopped casting ${spell}.` : ''
}

/**
 * Starts casting a spell that takes `actions` (its cost is paid by the caller,
 * after checking `castingBlocks`). Actions left this turn go to it; whatever is
 * still owed is paid at the start of the next turns, and the spell takes effect
 * when the last one is. Returns the line for the roll log.
 */
export function castSpell(
  sheet: NimbleSheet,
  spell: string,
  actions: number,
  level: number,
  at?: number,
): string {
  // Never overwrite a cast in progress, which was already paid for.
  if (castingBlocks(sheet, actions)) return ` Still casting ${sheet.casting.spell}.`
  if (!sheet.inEncounter) return finishCasting(sheet, spell, level, at)
  const paid = Math.min(actions, actionsLeft(sheet))
  spendActions(sheet, paid)
  const owed = actions - paid
  if (owed <= 0) return finishCasting(sheet, spell, level, at)
  sheet.casting = at === undefined ? { spell, actions: owed } : { spell, actions: owed, at }
  return ` ${owed} more action${owed === 1 ? '' : 's'} needed: it takes effect on a later turn.`
}

/** Pays actions owed on a spell from a new turn's actions. */
function continueCasting(sheet: NimbleSheet, level: number): string {
  const { spell, actions, at } = sheet.casting
  if (!spell || actions <= 0) return ''
  const paid = Math.min(actions, actionsLeft(sheet))
  spendActions(sheet, paid)
  const owed = actions - paid
  if (owed > 0) {
    sheet.casting = { ...sheet.casting, actions: owed }
    return ` Still casting ${spell}: ${paid} action${paid === 1 ? '' : 's'} spent, ${owed} to go.`
  }
  const done = finishCasting(sheet, spell, level, at)
  return ` ${spell} takes effect (${paid} action${paid === 1 ? '' : 's'} spent).${done}`
}

const TURN_TAKEN = 'Turn@encounter'

export function initiativePending(sheet: NimbleSheet): boolean {
  return (
    sheet.initiative != null &&
    !sheet.turnActive &&
    !sheet.turnDone &&
    !sheet.uses[TURN_TAKEN]?.used
  )
}

export function startTurn(sheet: NimbleSheet, level: number): string {
  delete sheet.lastTurn
  sheet.turnActive = true
  sheet.inEncounter = true
  sheet.turnDone = false
  sheet.uses[TURN_TAKEN] = { used: 1 }
  refillTurn(sheet, level, false)
  const stolen = settleStolenAtStart(sheet)
  const given = takeNextTurnActions(sheet)
  if (given.actions) gainAction(sheet, given.actions)
  const intensify = sheet.resource.active && hasAbility(sheet, 'Intensifying Fury')
  const enduring = sheet.dying && hasAbility(sheet, 'Enduring Rage')
  let fury = ''
  if (intensify)
    fury = sheet.ownDice
      ? ' Intensifying Fury: roll a free Fury Die and add it.'
      : ` Intensifying Fury: ${addFury(sheet, level, 1)}`
  if (enduring && sheet.ownDice) {
    sheet.resource.active = true
    sheet.uses[RAGE_FED] = { used: 1 }
    fury += ' Enduring Rage: you Rage for free; roll your Fury Dice and add them.'
  } else if (enduring) fury += ` Enduring Rage: ${rage(sheet, level, true)}`
  const dazed = dazedAtTurnStart(sheet)
  settleGained(sheet)
  const casting = continueCasting(sheet, level)
  const charge = refillResource(sheet, level, 'turn')
  const ended =
    endEffects(sheet, 'turn') +
    summonsGone(endSummons(sheet, 'turn')) +
    clearConditionsAt(sheet, 'turnStart') +
    expireAllyEffects(sheet, 'turnStart')
  const n = actionsLeft(sheet)
  return `Your turn: ${n} action${n === 1 ? '' : 's'}.${given.note}${stolen}${dazed}${fury}${casting}${charge}${ended}`
}

type SheetFields = Record<string, unknown>
const copy = <T>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)))
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** What `fn` changes on the sheet, as [before, after] per top-level field and per use. */
function recordChanges(sheet: NimbleSheet, fn: () => string): [string, NimbleTurnUndo] {
  const before = copy(sheet) as unknown as SheetFields
  delete before.lastTurn
  const said = fn()
  const after = sheet as unknown as SheetFields
  const undo: NimbleTurnUndo = { top: {}, uses: {} }
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (key === 'uses' || key === 'lastTurn' || same(before[key], after[key])) continue
    undo.top[key] = [before[key], copy(after[key])]
  }
  const was = before.uses as NimbleSheet['uses']
  for (const key of new Set([...Object.keys(was), ...Object.keys(sheet.uses)]))
    if (!same(was[key], sheet.uses[key]))
      undo.uses[key] = [was[key] ?? null, copy(sheet.uses[key]) ?? null]
  return [said, undo]
}

/**
 * The GM went back to a turn this hero already ended (Previous turn, Make active turn, or
 * Undo on Next turn): put back what that End turn changed, instead of running Start turn again
 * (no second refill of per-turn uses, no second Intensifying Fury). A field changed since is
 * left as it is, except that actions spent since (an off-turn reaction) still count, and so
 * do reactions used since.
 */
export function resumeTurn(sheet: NimbleSheet): string {
  const undo = sheet.lastTurn
  delete sheet.lastTurn
  const fields = sheet as unknown as SheetFields
  for (const [key, [was, now]] of Object.entries(undo?.top ?? {})) {
    if (key === 'actionsSpent')
      sheet.actionsSpent = Math.min(
        turnActions(sheet),
        Number(was) + sheet.actionsSpent - Number(now),
      )
    else if (key === 'reactionsUsed')
      sheet.reactionsUsed = [...new Set([...(was as string[]), ...sheet.reactionsUsed])]
    else if (same(fields[key], now)) fields[key] = copy(was)
  }
  for (const [key, [was, now]] of Object.entries(undo?.uses ?? {})) {
    if (!same(sheet.uses[key], now)) continue
    if (was) sheet.uses[key] = copy(was)
    else delete sheet.uses[key]
  }
  sheet.turnActive = true
  sheet.turnDone = false
  sheet.inEncounter = true
  const n = actionsLeft(sheet)
  return `Back to your turn: ${n} action${n === 1 ? '' : 's'} left, as when it ended.`
}

/** The tracker is back on a turn the hero ended in `round` or later, so it resumes. */
export function turnToResume(sheet: NimbleSheet, round: number | null): boolean {
  const ended = sheet.lastTurn?.round
  return (
    !sheet.turnActive &&
    round !== null &&
    ended !== undefined &&
    ended >= round &&
    sheet.inEncounter
  )
}

export function endTurn(sheet: NimbleSheet, level: number): string {
  const [said, undo] = recordChanges(sheet, () => closeTurn(sheet, level))
  sheet.lastTurn = undo
  return said
}

function closeTurn(sheet: NimbleSheet, level: number): string {
  sheet.turnActive = false
  sheet.turnDone = true
  const idle = idleRage(sheet)
  // 1/turn abilities (not 1/round) can be used again on another creature's turn (Core p. 15).
  refillTurn(sheet, level, false)
  sheet.actionsSpent = 0
  delete sheet.actionsGained
  sheet.rushed = 0
  sheet.reactionsUsed = []
  refill(sheet, ['reaction'])
  const stolen = settleStolen(sheet)
  for (const c of initiativeCasts(sheet)) sheet.uses[`${c.spell}~ready`] = { used: 0 }
  sheet.uses[INITIATIVE_SHIFT_KEY] = { used: 0 }
  const n = turnActions(sheet)
  const recharged = refillResource(sheet, level, 'turnEnd')
  const ended = endEffects(sheet, 'turnEnd') + clearConditionsAt(sheet, 'turnEnd')
  return `End of turn: ${stolen ? `${n - sheet.actionsSpent} of ${n}` : `all ${n}`} actions back, reactions ready.${stolen}${recharged}${ended}${idle}`
}

export function furyMax(sheet: NimbleSheet): number {
  return Math.max(1, keyStatValue(sheet)?.value ?? MAX_RAGE_DICE)
}

const SWIFT_FURY = /\bWhenever you gain one or more Fury Dice, move up to DEX spaces for free\b/

function addFury(
  sheet: NimbleSheet,
  level: number,
  count: number,
  rng: Rng = Math.random,
  values?: number[],
): string {
  const r = sheetResource(sheet, level)
  const die = r?.die ?? sheet.resource.die
  const boundless = hasAbility(sheet, 'Boundless Rage')
  const raw = values?.length
    ? values.map((v) => Math.max(1, Math.min(die, Math.floor(v))))
    : Array.from({ length: count }, () => rollDie(die, rng))
  const rolled = raw.map((v) => (boundless && v < 6 ? 6 : v))
  const max = furyMax(sheet)
  const all = [...sheet.resource.rolls, ...rolled]
  const kept = all.length > max ? [...all].sort((a, b) => b - a).slice(0, max) : all
  sheet.resource.rolls = kept
  sheet.resource.dice = kept.length
  const dropped = all.length - kept.length
  const swift = hasText(sheet, SWIFT_FURY)
    ? ` Swift Fury: move up to ${Math.max(0, sheet.stats.DEX)} spaces for free, ignoring difficult terrain.`
    : ''
  return `rolled ${rolled.join(', ')} (d${die})${dropped ? `, kept the best ${max}` : ''}; Fury ${total(kept)} on every STR attack.${swift}`
}

const RAGE_FED = 'Rage@fed'

export function rageWhy(sheet: NimbleSheet): string {
  if (!sheet.inEncounter) return ''
  if (!sheet.turnActive) return 'Not your turn'
  if (sheet.uses['Rage@turn']?.used) return 'Used this turn'
  return actionsLeft(sheet) === 0 ? 'No actions left' : ''
}

export function feedRage(sheet: NimbleSheet): void {
  if (sheet.resource.active) sheet.uses[RAGE_FED] = { used: 1 }
}

export function rage(
  sheet: NimbleSheet,
  level: number,
  free = false,
  rng: Rng = Math.random,
  values?: number[],
): string {
  const r = sheetResource(sheet, level)
  if (r?.kind !== 'rage') return ''
  const turn = !free && sheet.inEncounter
  if (turn && sheet.uses['Rage@turn']?.used) return `${r.name}: already used this turn.`
  const count = sheet.abilities.some((a) => /Whenever you Rage, gain 2 Fury Dice/.test(a.desc))
    ? 2
    : 1
  if (sheet.ownDice && !values?.length) {
    if (free && sheet.resource.active) sheet.uses[RAGE_FED] = { used: 1 }
    return `${r.name}: roll ${count}d${r.die} and enter what you rolled.`
  }
  const was = sheet.resource.active
  sheet.resource.active = true
  sheet.uses[RAGE_FED] = { used: 1 }
  if (turn) sheet.uses['Rage@turn'] = { ...sheet.uses['Rage@turn'], used: 1 }
  return `${was ? 'Rage again' : r.name}: ${addFury(sheet, level, count, rng, values)}`
}

/**
 * Fury Dice the player rolled for something free (Intensifying Fury, Enduring Rage, Titan's
 * Fury): they start a Rage when none is going, but added to a Rage they are not a Rage, so they
 * don't keep it from ending (Heroes p. 8).
 */
export function addFreeFury(sheet: NimbleSheet, level: number, values: number[]): string {
  if (!sheet.resource.active) return rage(sheet, level, true, Math.random, values)
  if (sheetResource(sheet, level)?.kind !== 'rage') return ''
  return `Free Fury: ${addFury(sheet, level, values.length, Math.random, values)}`
}

export function endRage(sheet: NimbleSheet): string {
  if (!sheet.resource.active) return ''
  sheet.resource.active = false
  sheet.resource.rolls = []
  sheet.resource.dice = 0
  delete sheet.uses[RAGE_FED]
  return 'Your Rage ends; its Fury Dice are lost.'
}

function idleRage(sheet: NimbleSheet): string {
  if (!sheet.resource.active) return ''
  const fed = sheet.rushed > 0 || !!sheet.uses[RAGE_FED]?.used
  sheet.uses[RAGE_FED] = { used: 0 }
  if (fed) return ''
  endRage(sheet)
  return ' A round without attacking or Raging: your Rage ends; its Fury Dice are lost.'
}

export function spendFury(sheet: NimbleSheet, index: number): string {
  const value = sheet.resource.rolls[index]
  if (value === undefined) return ''
  sheet.resource.rolls = sheet.resource.rolls.filter((_, i) => i !== index)
  sheet.resource.dice = sheet.resource.rolls.length
  const uses: string[] = []
  const stone = hasText(
    sheet,
    /\bWhenever you expend Fury Dice to reduce incoming damage, add the value of the die\b/,
  )
  if (hasText(sheet, /\bexpend 1 or more Fury Dice to reduce the damage taken by STR\+DEX\b/))
    uses.push(
      `reduce the damage by ${Math.max(0, sheet.stats.STR + sheet.stats.DEX) + (stone ? value : 0)}`,
    )
  if (hasText(sheet, /\bExpend 1 or more Fury Dice on your turn, move DEX spaces per die\b/))
    uses.push(`move ${Math.max(0, sheet.stats.DEX)} spaces for free`)
  if (
    hasText(sheet, /\bAfter you deal damage from a crit, you may expend any number of Fury Dice\b/)
  )
    uses.push(`after a crit, deal ${2 * value} more damage (Death Blow)`)
  return `Spent a Fury Die (${value})${uses.length ? `: ${uses.join(', or ')}` : ''}. ${sheet.resource.rolls.length} left.`
}

export function initiativeActions(total: number, natural: number, max: number): number {
  if (natural === 20 || total >= 20) return max
  return total >= 10 ? Math.min(2, max) : 1
}

export type UsePeriod = 'turn' | 'encounter' | 'rest'

/** A limit read from an ability's text: "(1/encounter)", "WIL times/Safe Rest", a pool. */
export interface AbilityCounter {
  /** Key in `sheet.uses`: "<ability>@<period>", with "#2" for a second limit of that period. */
  id: string
  period: UsePeriod
  /** "per round", "per Safe Rest"… as the rules word it. */
  label: string
  /** What the limit covers, when the text says so right after it. */
  hint: string
  /** The named option the limit belongs to ("Keen Eyes: (1/encounter)"). */
  name: string
  /** Actions a use takes, or the reaction it rides on ("Whenever you Defend"). */
  cost?: CounterCost
  /** The named option's own text, without its limits. */
  text: string
  /** Uses the rules give. */
  rule: number
  /** Uses the hero has: the rule, or the player's own number. */
  max: number
  used: number
}

export interface CounterCost {
  actions: number
  reaction?: 'Defend' | 'Interpose'
  /** The action is an attack: the next attack roll is part of it. */
  attack?: boolean
}

const OPTION_NAME = /(?!Level \d+:)([A-Z][\w'’ ]*[\w!]):\s*\(?\s*$/
const OPTION_HEADING = /(?<=^|[.…)]\s)[A-Z][A-Za-z'’ ]*[A-Za-z!]:\s/g
const REACTION_TRIGGER = /\b(?:when|whenever) you (?:use )?(defend|interpose)\b/i
const LEAD = String.raw`(?:^|[,(;:).]\s*)`
const FREE = /\bfree (?:reaction|action)\b/i
const REACTION_COST = new RegExp(String.raw`${LEAD}reaction\b`, 'i')
const ATTACK_ACTION = /\baction:(?:(?!\buntil\b)[^.])*?\battack\b/i
const WEAPON_MOVE = /\b(?:this attack|shoot|weapon)\b/i
const GRANTED_ATTACK = /\bGain the [\w ]+ attack\b/i
const LEADING_ACTION = /(?:^|[).]\s*)Action(?::|\/Reaction\b)/
const ACTION_COST = new RegExp(
  String.raw`(?:${LEAD}|\b(?:as|costs?|spend|takes?) (?:an?|1) )action\b(?!s? less)`,
  'i',
)

/**
 * What a use takes, read from its text: the reaction it rides on ("Whenever you
 * Defend"), a reaction (1 action), "2 actions", or "Action:". An "Action: Attack"
 * pays for the attack roll that follows it.
 */
/**
 * A gadget that names only its Reach or Range ("(2/Safe Rest) Reach 4. Send a construct…": Stim
 * Pack, Homing Missile, Artificer p. 9) is used like anything else in combat, for 1 action (Core p. 7).
 */
const GADGET_USE = /^(?:\([^)]*\)\s*)?(?:Reach|Range) \d+\. /

export function counterCost(text: string): CounterCost | undefined {
  const reaction = REACTION_TRIGGER.exec(text)?.[1]?.toLowerCase()
  if (reaction) return { actions: 1, reaction: reaction === 'defend' ? 'Defend' : 'Interpose' }
  if (FREE.test(text)) return undefined
  if (REACTION_COST.test(text)) return { actions: 1 }
  if (GRANTED_ATTACK.test(text)) return undefined
  if (ATTACK_ACTION.test(text)) return { actions: 1, attack: true }
  const many = /\b(\d+) actions\b(?! less)/.exec(text)
  if (many) return { actions: Number(many[1]), ...(WEAPON_MOVE.test(text) ? { attack: true } : {}) }
  if (LEADING_ACTION.test(text)) return { actions: 1 }
  if (/\bfor free\b/i.test(text)) return undefined
  if (GADGET_USE.test(text)) return { actions: 1 }
  return ACTION_COST.test(text) ? { actions: 1 } : undefined
}

/**
 * Whether a use can still be made while you wait for your turn in combat: one that costs
 * no actions (free), rides on a reaction (Defend, Interpose), or is a reaction itself
 * ("Reaction:", "Action/Reaction"). Anything else that costs actions waits for your turn.
 */
/**
 * A use that only works in a state its text names ("While Dying, …", "While Raging, …",
 * "Reaction (when you would drop to 0 HP)"): why it can't be used now, or ''.
 */
/** Demand Control's I INSIST: the next cantrip is free, ignores disadvantage and can't miss. */
export const INSIST = 'I INSIST~next@turn'
/** Stretch Time: the next spell takes 1 action less (min 1). */
export const STRETCHED = 'Stretch Time~next@turn'
/** Echo Casting: the next tiered single-target spell also hits a 2nd target. */
export const ECHO = 'Echo Casting~next@turn'

/** Spaces moved this turn (utils/nimbleTracked.ts counts them). */
export const MOVED = 'Moved@turn'

/** Rampage's kept hit: the dice total its next attack this turn reuses (0: none yet). */
export const RAMPAGE_ROLL = 'Rampage~roll@turn'

/** The last attack this turn missed (Inerrant Strike rerolls it, Unleash the Beast crits it). */
export const LAST_MISS = 'Missed~last@turn'

/** Archdruid (Heroes p. 63) is spent by the free spell it casts, not on its own. */
const ARCHDRUID_USE =
  /\bCast a spell up to tier \d+ for free when you enter or leave a Beastshift form\b/

/**
 * Improvised Tinkering (Artificer p. 11): the next gadget used takes no charge, even with none
 * left; Always Be Prepared! makes that use cost no actions either. Spent by the gadget's use.
 */
export const IMPROVISED = 'Improvised Tinkering~next@encounter'
export const PREPARED = 'Always Be Prepared!~next@encounter'

/** The Artificer's gadgets by name (Artificer pp. 9–11), Cheer Bot included. */
export function isGadget(name: string): boolean {
  const cls = classBySlug('artificer')
  return (
    !!cls?.pools.find((p) => p.id === 'gadgets')?.options.some((o) => o.name === name) ||
    cls?.subclasses.some((sub) =>
      Object.values(sub.levels).some((l) =>
        l?.abilities.some((a) => a.name === name && /\bGadget\b/.test(a.desc)),
      ),
    ) === true
  )
}

/** Whether a use of this ability is Improvised Tinkering's: no charge (and, prepared, no actions). */
export function improvised(sheet: NimbleSheet, name: string): { free: boolean; prepared: boolean } {
  const free = !!sheet.uses[IMPROVISED]?.used && isGadget(name)
  return { free, prepared: free && !!sheet.uses[PREPARED]?.used }
}

/** A crit landed this turn: Chain Reaction (Heroes p. 71) waits for one. */
export const CRIT_LANDED = 'Crit~landed@turn'

/** Unleash the Beast (Heroes p. 65): a miss becomes a crit, so it waits for one. */
const MISS_CRITS = /\bWhen you miss, you can crit instead\b/
export const UNLEASH = MISS_CRITS

/**
 * Why a resource move can't be used yet: Inerrant Strike rerolls a missed attack, so it waits for
 * a miss (Heroes p. 22); Sharpshooter needs you not to have moved this turn (Heroes p. 28); a
 * maneuver that Defends (Slipstream, Whirling Defense) is still a Defend, 1/round (Core p. 8),
 * and one done "on your turn" (Windstep) waits for it (Heroes p. 68).
 */
export function moveNeeds(sheet: NimbleSheet, desc: string): string {
  if (/\bReroll a missed attack\b/.test(desc) && !sheet.ownDice && !sheet.uses[LAST_MISS]?.used)
    return 'Miss an attack first'
  if (/^Defend\b/.test(desc) && sheet.reactionsUsed.includes('Defend')) return 'Defended this round'
  if (/\bon your turn\b/.test(desc) && sheet.inEncounter && !sheet.turnActive)
    return 'Not your turn'
  const moved = (sheet.uses[MOVED]?.used ?? 0) > 0
  if (/\bIf you have not moved this turn\b/.test(desc) && sheet.inEncounter && moved)
    return 'You moved this turn'
  return ''
}

/** An action that answers an enemy's attack (THAT'S Not What Happened!, Heroes p. 15) is taken on their turn. */
const ANSWERS_ATTACK = /\bAction: After an? (?:[\w-]+ )?enemy attacks you\b/

export function stateNeeded(sheet: NimbleSheet, text: string): string {
  const body = text.replace(/^\s*\([^)]*\)\s*/, '')
  if (
    /\bAfter you land a hit, you may treat your next attack\b/.test(body) &&
    !sheet.ownDice &&
    !sheet.uses[RAMPAGE_ROLL]?.used
  )
    return 'Land a hit first'
  if (
    /\bAfter you move toward an enemy\b/.test(body) &&
    sheet.inEncounter &&
    !sheet.uses[MOVED]?.used
  )
    return 'Move toward an enemy first'
  if (
    (/^When you Sneak Attack\b/.test(body) || TWIST.test(body)) &&
    sheet.inEncounter &&
    !sheet.resource.count
  )
    return 'Land a Sneak Attack first'
  if (ARCHDRUID_USE.test(body))
    return freeCasts(sheet).some((g) => g.max > 0)
      ? 'Pick the spell: its Cast · free (Archdruid)'
      : 'Enter or leave a Beastshift form first'
  if (
    /\bWhen you crit, deal fire damage equal to your STR\+Wounds\b/.test(body) &&
    !sheet.uses[CRIT_LANDED]?.used
  )
    return 'Crit first'
  if (/\bYou can use Improvised Tinkering without spending an action\b/.test(body)) {
    if (!sheet.uses[IMPROVISED]?.used) return 'Use Improvised Tinkering first'
    if (sheet.uses[PREPARED]?.used) return 'Ready for the next gadget'
  }
  if (
    /\bYou can use any Gadget without using a charge\b/.test(body) &&
    sheet.uses[IMPROVISED]?.used
  )
    return 'Ready for the next gadget'
  if (UNLEASH.test(body) && !sheet.ownDice && !sheet.uses[LAST_MISS]?.used)
    return 'Miss an attack first'
  if (/\b[Ee]xpend your Judgment Dice\b/.test(body) && !sheet.resource.rolls.length)
    return 'No Judgment Dice held'
  if (/^While Dying\b/.test(body) && !sheet.dying) return 'Only while Dying'
  if (/^(?:(?:\d+ )?actions?: )?While Raging\b/i.test(body) && !sheet.resource.active)
    return 'Only while Raging'
  if (/\bReaction \(when you would drop to 0 HP\)/.test(body) && sheet.hp > 0) return 'Only at 0 HP'
  const reacts = /\bDemand Control\b/.test(body) && hasText(sheet, DEMAND_REACTION)
  if (/^On your turn\b/.test(body) && sheet.inEncounter && !sheet.turnActive && !reacts)
    return 'Only on your turn'
  const none = /^Action: If you have no ([\w ]+?) charges\b/.exec(body)
  if (none && sheet.resource.count > 0) return `Only with no ${none[1]} charges`
  return ''
}

export function usableOffTurn(cost: CounterCost | undefined, text: string): boolean {
  if (!cost || cost.actions <= 0 || cost.reaction) return true
  return REACTION_COST.test(text) || /\bAction\/Reaction\b/.test(text) || ANSWERS_ATTACK.test(text)
}

export function costLabel(cost: CounterCost | undefined): string {
  if (!cost) return ''
  if (cost.reaction) return `with ${cost.reaction}`
  return `${cost.actions} action${cost.actions === 1 ? '' : 's'}`
}

export function costShort(sheet: NimbleSheet, cost: CounterCost | undefined): boolean {
  if (!cost) return false
  if (cost.reaction && sheet.reactionsUsed.includes(cost.reaction)) return false
  return actionsLeft(sheet) < cost.actions
}

/** Spends what a use costs; null when there aren't enough actions left. */
export function payCost(sheet: NimbleSheet, cost: CounterCost | undefined): string | null {
  if (!cost || (cost.reaction && sheet.reactionsUsed.includes(cost.reaction))) return ''
  if (costShort(sheet, cost)) return null
  spendActions(sheet, cost.actions)
  if (cost.reaction) {
    sheet.reactionsUsed = [...sheet.reactionsUsed, cost.reaction]
    return ` ${cost.reaction}: spent 1 action.`
  }
  return cost.attack
    ? ` Spent ${costLabel(cost)}: roll the attack next, it costs no more.`
    : ` Spent ${costLabel(cost)}.`
}

export function shortMessage(sheet: NimbleSheet, name: string, cost: CounterCost): string {
  return `${name} takes ${costLabel({ actions: cost.actions })}; you have ${actionsLeft(sheet)}.`
}

/**
 * A spent limit, by when it comes back: "Used this turn", "Used this round",
 * "Used this Safe Rest"… ("None left" for a pool with no period).
 */
export function usedUpLabel(counter: { label: string } | undefined): string {
  const when = /^per\s+(.+)$/i.exec(counter?.label ?? '')?.[1]
  if (!when) return 'None left'
  return /^day$/i.test(when) ? 'Used today' : `Used this ${when}`
}

const PERIODS: Record<string, UsePeriod> = {
  turn: 'turn',
  round: 'turn',
  encounter: 'encounter',
  day: 'rest',
  'safe rest': 'rest',
}
const PERIOD = '([Ss]afe [Rr]est|day|encounter|turn|round)'
const AMOUNT = String.raw`((?:\d+\s*×\s*)?(?:STR|DEX|INT|WIL|LVL)|\d+)`
/**
 * In order of appearance: a level step ("L7: 2/encounter", which raises the last
 * limit of that period or, if there is none yet, starts one), a limit ("1/turn",
 * "2×WIL times/Safe Rest"), a pool ("maximum is always 5×LVL and it recharges on a
 * Safe Rest"), charges ("You have DEX Beastshift charges; they reset on a Safe
 * Rest") and a single recharging use ("recharges when you Safe Rest").
 */
const LIMIT = new RegExp(
  [
    String.raw`L(\d+):\s*(\d+)\s*\/\s*${PERIOD}`,
    String.raw`(?<![A-Za-z0-9+×])${AMOUNT}\s*×?(?:\s+times)?\s*(?:\/|\bper\b)\s*${PERIOD}`,
    String.raw`maximum is always ([^.]+?) and it recharges on a Safe Rest`,
    String.raw`You have ${AMOUNT} [^.;]*?charges; they reset on a Safe Rest`,
    String.raw`(recharges when you Safe Rest)`,
  ].join('|'),
  'g',
)
/** "+1 use of Coordinated Strike/Safe Rest" and the like, on some other ability. */
const BONUSES = [
  /\+(\d+) uses? of ([^/.\n]+?)\s*\/\s*Safe Rest/g,
  /(\d+) additional uses? of ([^.\n]+?) per Safe Rest/g,
  /\+(\d+) max ([^.\n]+?) charges/g,
  /(\d+) additional times per Safe Rest/g,
]
const HINT_LENGTH = 48

/** "5×LVL", "2×WIL", "INT" or "3" as a number; at least 1. */
function limitValue(formula: string, sheet: NimbleSheet, level: number): number {
  const factor = (token: string): number => {
    const t = token.replace(/[()\s]/g, '')
    if (t === 'LVL') return level
    if (t === 'STR' || t === 'DEX' || t === 'INT' || t === 'WIL') return sheet.stats[t]
    return Number(t) || 0
  }
  const total = formula
    .split('+')
    .reduce((sum, term) => sum + term.split('×').reduce((p, f) => p * factor(f), 1), 0)
  return Math.max(1, Math.floor(total))
}

const plainName = (name: string) =>
  abilityBaseName(name)
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, '')
    .trim()

/** The start of the sentence that follows a limit: "(1/day) You may reroll…". */
function hintAfter(desc: string, from: number): string {
  const rest = (desc.slice(from).split(/[.\n(]/)[0] ?? '').replace(/^[\s),:;]+/, '').trim()
  return rest.length > HINT_LENGTH ? `${rest.slice(0, HINT_LENGTH).trimEnd()}…` : rest
}

/** Where a granted attack's own text runs: "Gain the Sting attack ((1/round) Action: …)". */
function grantedAttackSpans(desc: string): [number, number][] {
  const spans: [number, number][] = []
  for (const m of desc.matchAll(/\bGain the [\w ]+ attack \(/g)) {
    const open = m.index + m[0].length - 1
    let depth = 0
    for (let i = open; i < desc.length; i++) {
      if (desc[i] === '(') depth++
      else if (desc[i] === ')' && --depth === 0) {
        spans.push([open, i])
        break
      }
    }
  }
  return spans
}

function readLimits(ability: NimbleAbility, sheet: NimbleSheet, level: number): AbilityCounter[] {
  const base = abilityBaseName(ability.name)
  const found: AbilityCounter[] = []
  const granted = grantedAttackSpans(ability.desc)
  const matches = [...ability.desc.matchAll(LIMIT)].filter(
    (m) => !granted.some(([from, to]) => m.index > from && m.index < to),
  )
  const optionStart = (at: number) => {
    const named = OPTION_NAME.exec(ability.desc.slice(0, at))
    return named ? named.index : at
  }
  const starts = matches.filter((m) => !m[1]).map((m) => optionStart(m.index))
  const heads = [...ability.desc.matchAll(OPTION_HEADING)].map((m) => m.index)
  const add = (
    period: UsePeriod,
    word: string,
    rule: number,
    hint: string,
    from?: number | 'step',
  ) => {
    const same = found.filter((c) => c.period === period).length
    const id = `${base}@${period}${same ? `#${same + 1}` : ''}`
    const owner = from === 'step' ? found.at(-1) : undefined
    const at = typeof from === 'number' ? from : -1
    const end = Math.min(
      starts.find((i) => i > at) ?? ability.desc.length,
      heads.find((i) => i > at) ?? ability.desc.length,
    )
    const name =
      at < 0 ? (owner?.name ?? '') : (OPTION_NAME.exec(ability.desc.slice(0, at))?.[1] ?? '')
    const text = name || starts.length > 1 ? ability.desc.slice(Math.max(0, at), end) : ability.desc
    const cost = owner ? owner.cost : counterCost(text)
    const own = owner
      ? owner.text
      : name
        ? ability.desc
            .slice(at, end)
            .replace(/^[^)]*\)\s*/, '')
            .replace(/\s*\(L\d+:[^)]*\)/g, '')
            .trim()
        : ''
    found.push({
      id,
      period,
      label: `per ${word}`,
      hint,
      name,
      text: own,
      ...(cost ? { cost } : {}),
      rule,
      max: rule,
      used: 0,
    })
  }
  for (const m of matches) {
    const [, stepLevel, stepUses, stepPeriod, amount, word, pool, charges, recharge] = m
    const after = hintAfter(ability.desc, m.index + m[0].length)
    if (stepLevel && stepUses && stepPeriod) {
      const period = PERIODS[stepPeriod.toLowerCase()]
      const target = found.findLast((c) => c.period === period)
      // A step with no earlier limit of its period starts one ("L11: 1/round").
      if (level >= Number(stepLevel) && period) {
        if (target) target.rule = Number(stepUses)
        else add(period, stepPeriod, Number(stepUses), after, 'step')
      }
    } else if (amount && word) {
      const period = PERIODS[word.toLowerCase()]
      if (period) add(period, word, limitValue(amount, sheet, level), after, m.index)
    } else if (pool) {
      // Mana has its own panel.
      if (!/\bmana pool\b/i.test(ability.desc))
        add('rest', 'Safe Rest', limitValue(pool, sheet, level), '', m.index)
    } else if (charges) add('rest', 'Safe Rest', limitValue(charges, sheet, level), '', m.index)
    else if (recharge) add('rest', 'Safe Rest', 1, '', m.index)
  }
  return found
}

/**
 * The abilities with limited uses and their counters, in sheet order. A limit per
 * round counts as per turn and a limit per day as per Safe Rest. Abilities the
 * rules don't limit are left out: they are passive, or free to use.
 */
export function abilityCounters(
  sheet: NimbleSheet,
  level: number,
): { ability: NimbleAbility; counters: AbilityCounter[] }[] {
  const list = sheet.abilities
    .map((ability) => ({ ability, counters: readLimits(ability, sheet, level) }))
    .filter((entry) => entry.counters.length > 0)
  for (const source of sheet.abilities) {
    for (const [i, pattern] of BONUSES.entries()) {
      for (const m of source.desc.matchAll(pattern)) {
        // The last pattern names the ability as a verb: "You can Beastshift 2 additional times".
        const target = i === 3 ? '' : plainName(m[2] ?? '')
        const entry = list.find((e) =>
          target
            ? plainName(e.ability.name) === target
            : source.desc.slice(0, m.index).toLowerCase().includes(plainName(e.ability.name)),
        )
        const counter = entry?.counters.find((c) => c.period === 'rest')
        if (counter) counter.rule += Number(m[1])
      }
    }
  }
  const gadgetBonus = sheet.abilities
    .map((a) => Number(/\+(\d+) use\/Safe Rest to all gadgets/.exec(a.desc)?.[1] ?? 0))
    .reduce((a, b) => a + b, 0)
  if (gadgetBonus) {
    const gadgets = classBySlug(sheet.classSlug)?.pools.find((p) => p.id === 'gadgets')
    for (const { ability, counters } of list) {
      const gadget =
        gadgets?.options.some((o) => o.name === ability.name) || /\bGadget\./.test(ability.desc)
      const counter = gadget ? counters.find((c) => c.period === 'rest') : undefined
      if (counter) counter.rule += gadgetBonus
    }
  }
  for (const { counters } of list) {
    for (const c of counters) {
      const saved = sheet.uses[c.id]
      c.max = Math.max(1, saved?.max ?? c.rule)
      const stale = c.period === 'turn' && !sheet.inEncounter
      c.used = stale ? 0 : Math.max(0, Math.min(c.max, saved?.used ?? 0))
    }
  }
  return list
}

/** Refills the counters of the given periods. */
function refill(sheet: NimbleSheet, periods: (UsePeriod | 'round' | 'reaction')[]): void {
  for (const [id, tracker] of Object.entries(sheet.uses)) {
    const period = id.slice(id.lastIndexOf('@') + 1).replace(/#\d+$/, '')
    if (periods.some((p) => p === period)) tracker.used = 0
  }
}

/** Ids of the counters written "per round" (they share the turn period). */
function roundCounters(sheet: NimbleSheet, level: number): Set<string> {
  return new Set(
    abilityCounters(sheet, level).flatMap(({ counters }) =>
      counters.filter((c) => c.label === 'per round').map((c) => c.id),
    ),
  )
}

/** Refills per-turn uses; per-round ones too unless `rounds` is false. */
function refillTurn(sheet: NimbleSheet, level: number, rounds: boolean): void {
  const skip = rounds ? new Set<string>() : roundCounters(sheet, level)
  for (const [id, tracker] of Object.entries(sheet.uses))
    if (/@turn(#\d+)?$/.test(id) && !skip.has(id)) tracker.used = 0
}

/**
 * Abilities whose spent use comes back when Initiative is rolled, read from text
 * like "Your Veilwalker's Blessing recharges when you roll Initiative" or "Regain
 * 1 use/charge of Searing Light when you roll Initiative".
 */
const INITIATIVE_RECHARGE = [
  /Your (?<name>[A-Z][\w'’ ]+?) recharges when you roll Initiative/g,
  /Regain (?<count>\d+) (?:use|charge)(?:\/charge)? of (?<name>[A-Z][\w'’ ]+?) when you roll Initiative/g,
  /When you roll Initiative, (?:you may )?regain (?<count>\d+) (?:spent )?uses? of (?:your )?(?<name>[A-Z][\w'’ ]+?)(?= \(|[.,]|$)/g,
  /Regain (?<count>\d+) uses? of (?<name>[A-Z][\w'’ ]+?) each time you roll Initiative/g,
]

/** The abilities that get spent per-Safe-Rest uses back on Initiative, and how many. */
const EXPIRES =
  /\b(?:lost if (?:not spent|unspent)|expires? (?:at the end of combat )?if (?:left )?unused|expires? if unspent|expire at the end of combat|lost if unspent)\b/

export function initiativeRecharges(
  sheet: NimbleSheet,
): { name: string; count: number; expires: boolean }[] {
  const found: { name: string; count: number; expires: boolean }[] = []
  for (const a of sheet.abilities)
    for (const pattern of INITIATIVE_RECHARGE)
      for (const m of a.desc.matchAll(pattern))
        if (m.groups?.name)
          found.push({
            name: m.groups.name.trim(),
            count: Number(m.groups.count ?? 1),
            expires: EXPIRES.test(a.desc),
          })
  return found
}

const GRANT = '~initiative'
const PILFER_GRANT = `Pilfered Power${GRANT}`

function expireGrants(sheet: NimbleSheet): string {
  const lost: string[] = []
  for (const [key, grant] of Object.entries(sheet.uses)) {
    if (!key.endsWith(GRANT) || !grant.used) continue
    const after = grant.max ?? 0
    if (key === PILFER_GRANT) {
      const spent = Math.max(0, after - sheet.resource.count)
      const unspent = Math.max(0, grant.used - spent)
      sheet.resource.count += unspent
      if (unspent) lost.push('Pilfered Power')
    } else {
      const tracker = sheet.uses[key.slice(0, -GRANT.length)]
      const spent = Math.max(0, (tracker?.used ?? after) - after)
      const unspent = Math.max(0, grant.used - spent)
      if (tracker && unspent) {
        tracker.used += unspent
        lost.push(key.slice(0, key.indexOf('@')))
      }
    }
    sheet.uses[key] = { used: 0 }
  }
  return lost.length ? ` Unspent Initiative uses lost: ${lost.join(', ')}.` : ''
}

/**
 * An order's upgrade from another ability's "Order (Upgrade): text." line, as the
 * Spellblade's Empowered Orders lists them ("Face Me! (Glimmering Decree): …").
 */
export function orderUpgrade(
  sheet: NimbleSheet,
  order: string,
): { name: string; text: string } | null {
  const name = order.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const line = new RegExp(`(?:^|\\. )${name} \\(([^)]+)\\): ([^.]+)\\.`)
  for (const a of sheet.abilities) {
    const m = line.exec(a.desc)
    if (m) return { name: m[1]!, text: m[2]! }
  }
  return null
}

const FOE_DAMAGE =
  /\bthe enemy also takes (STR|DEX|INT|WIL) d(\d+) (\w+) damage( \(ignoring armor\))?/
const THAT_MUCH = /\bthat (?:much|many)\b/
const COMBAT_DIE_MAX = /\bequal to the max value of your Combat Die\b/

/**
 * What an order's upgrade adds when the order is used, with its numbers filled in:
 * Glimmering Decree's damage rolled, "that many" temp HP (Crystalline Armor) or "that
 * much" fire (Rising Phoenix) as `amount`, Withering Strike's Combat Die max as `die`.
 */
export function orderUpgradeNote(
  sheet: NimbleSheet,
  order: string,
  opts: { amount?: number; die?: number } = {},
  rng: Rng = Math.random,
): string {
  const up = orderUpgrade(sheet, order)
  if (!up) return ''
  let text = up.text
  const foe = FOE_DAMAGE.exec(text)
  if (foe) {
    const count = Math.max(0, sheet.stats[foe[1] as NimbleStat])
    const sides = Number(foe[2])
    const ignoring = foe[4] ? ', ignoring armor' : ''
    if (sheet.ownDice) {
      text = text.replace(
        FOE_DAMAGE,
        `the enemy also takes ${count}d${sides} ${foe[3]} damage (roll it yourself${ignoring})`,
      )
    } else {
      const r = rollDice({ count, sides, mod: 0 }, rng)
      text = text.replace(
        FOE_DAMAGE,
        `the enemy also takes ${r.total} ${foe[3]} damage (${count}d${sides}: ${r.rolls.join(', ')}${ignoring})`,
      )
      showOutcome({ label: up.name, total: r.total, detail: `${up.name}: ${text}.` })
    }
  }
  if (opts.amount !== undefined) text = text.replace(THAT_MUCH, String(opts.amount))
  if (opts.die) text = text.replace(COMBAT_DIE_MAX, `of ${opts.die} (your Combat Die's max)`)
  return ` ${up.name}: ${text}.`
}

/**
 * "Expend any number of Hit Dice and set your HP to the sum rolled" (I Can Do This
 * ALL DAY!): rolls them one at a time until the sum reaches max HP or none are left.
 */
export function hitDiceToHp(
  sheet: NimbleSheet,
  rng: Rng = Math.random,
): { total: number; message: string } {
  if (sheet.ownDice)
    return {
      total: 0,
      message: ` Expend Hit Dice (d${sheet.hitDie}, ${hitDiceLeft(sheet)} left), roll them, and set your HP to the sum (no STR).`,
    }
  const dice: number[] = []
  let total = 0
  while (hitDiceLeft(sheet) > 0 && total < sheet.hpMax) {
    const d = rollDie(sheet.hitDie, rng)
    dice.push(d)
    total += d
    sheet.hitDiceUsed += 1
  }
  if (!dice.length) return { total: 0, message: ' No Hit Dice left.' }
  sheet.hp = Math.min(sheet.hpMax, total)
  if (sheet.hp > 0) sheet.dying = false
  showOutcome({ label: 'Hit Dice', total: sheet.hp, detail: `HP set to ${sheet.hp}.` })
  return {
    total,
    message: ` Expended ${dice.length} Hit ${dice.length === 1 ? 'Die' : 'Dice'} (${dice.join(', ')}): HP set to ${sheet.hp}.`,
  }
}

const INITIATIVE_CAST = /\bWhen you roll Initiative you may cast ([A-Z][\w ]+?) for free\b/

/** Spells an ability casts for free when Initiative is rolled (Firebrand: Enchant Weapon). */
export function initiativeCasts(sheet: NimbleSheet): { spell: string; ability: string }[] {
  return sheet.abilities.flatMap((a) => {
    const spell = INITIATIVE_CAST.exec(a.desc)?.[1]
    return spell ? [{ spell, ability: abilityBaseName(a.name) }] : []
  })
}

/** Whether that free cast is still open: from rolling Initiative to the end of your first turn. */
export function initiativeCastReady(sheet: NimbleSheet, spell: string): boolean {
  return !!sheet.uses[`${spell}~ready`]?.used
}

const INITIATIVE_SHIFT = /\bWhen you roll Initiative, you may Beastshift\b/
const INITIATIVE_SHIFT_KEY = 'Beastshift~ready'

export function initiativeShift(sheet: NimbleSheet): string {
  const a = sheet.abilities.find((x) => INITIATIVE_SHIFT.test(x.desc))
  return a ? abilityBaseName(a.name) : ''
}

export function initiativeShiftReady(sheet: NimbleSheet): boolean {
  return !!sheet.uses[INITIATIVE_SHIFT_KEY]?.used
}

export function spendInitiativeShift(sheet: NimbleSheet): void {
  sheet.uses[INITIATIVE_SHIFT_KEY] = { used: 0 }
}

const REMINDER =
  /\bWhen you roll Initiative(?: or [^,]+)?,? (?:you may )?(?!(?:you may )?(?:regain\b|gain (?:STR|DEX|INT|WIL)\b|give yourself and an ally advantage))([^.]+)\./

function initiativeReminders(sheet: NimbleSheet): string {
  const lines = sheet.abilities.flatMap((a) => {
    const clause = REMINDER.exec(a.desc)?.[1]
    return clause ? [`${abilityBaseName(a.name)}: ${clause}`] : []
  })
  const moveIt = sheet.abilities.find((a) =>
    /\bgive yourself and an ally advantage on the roll and \+3 speed\b/.test(a.desc),
  )
  if (moveIt) {
    const name = abilityBaseName(moveIt.name)
    const up = orderUpgrade(sheet, name)
    lines.push(
      `${name}: you and an ally get +3 speed for 1 round${up ? ` (${up.name}: ${up.text})` : ''}`,
    )
  }
  return lines.length ? ` You may: ${lines.join('; ')}.` : ''
}

function elementalSurge(sheet: NimbleSheet, rng: Rng): number {
  const surge = sheet.abilities.find((a) => abilityBaseName(a.name) === 'Elemental Surge')
  if (!surge) return 0
  const dice = [...surge.desc.matchAll(/WIL\+(\d+)d4/g)].map((m) => Number(m[1])).pop() ?? 0
  const steel = hasText(
    sheet,
    /\bWhenever you roll a 1 on an Elemental Surge die, you may reroll it once\b/,
  )
  const roll = () => {
    const value = rollDie(4, rng)
    return steel && value === 1 ? rollDie(4, rng) : value
  }
  const rolls = sheet.ownDice ? [] : Array.from({ length: dice }, roll)
  return Math.max(0, sheet.stats.WIL + total(rolls))
}

/** Mana gained on Initiative and lost when combat ends (Spellblade: INT); 0 for everyone else. */
export function encounterMana(sheet: NimbleSheet): number {
  const cls = classBySlug(sheet.classSlug)
  const sub = cls && sheet.subclassSlug ? subclassBySlug(cls, sheet.subclassSlug) : undefined
  return sub?.encounterMana ? Math.max(0, sheet.stats[sub.encounterMana]) : 0
}

/**
 * Combat starts: per-encounter and per-turn uses come back and the turn starts
 * fresh. Initiative is rolled next (`rollInitiative`).
 */
export function beginEncounter(sheet: NimbleSheet, level = 0): string {
  const last =
    sheet.inEncounter && level ? endEncounter(sheet, level).replace(/^Encounter over\.\s*/, '') : ''
  endRage(sheet)
  delete sheet.lastTurn
  sheet.turnActive = false
  sheet.inEncounter = true
  sheet.turnDone = false
  sheet.awaitingInitiative = true
  sheet.initiative = null
  refill(sheet, ['turn', 'encounter', 'round', 'reaction'])
  expireGrants(sheet)
  sheet.casting = { ...NOT_CASTING }
  sheet.rushed = 0
  sheet.reactionsUsed = []
  const extra = [summonsGone(endSummons(sheet, 'encounter')), endEffects(sheet, 'encounter')].join(
    '',
  )
  return `${last ? `The last encounter ended: ${last} ` : ''}New encounter: per-encounter abilities and reactions ready. Roll Initiative.${extra}`
}

/**
 * Initiative is rolled (or entered, when the player rolls their own dice):
 * abilities that recharge on Initiative get one use back, encounter mana is
 * gained, and the hero starts with actions by the roll.
 */
export function rollInitiative(
  sheet: NimbleSheet,
  level: number,
  rng: Rng = Math.random,
  initiative?: number,
): string {
  return initiativeRoll(sheet, level, rng, initiative).message
}

/** `rollInitiative` with the total, for the GM's initiative tracker. */
export function initiativeRoll(
  sheet: NimbleSheet,
  level: number,
  rng: Rng = Math.random,
  initiative?: number,
): { message: string; total: number } {
  sheet.awaitingInitiative = false
  const recharged: string[] = []
  const pilfered = sheetResource(sheet, level)
  for (const { name, count, expires } of initiativeRecharges(sheet)) {
    if (pilfered?.kind === 'uses' && name === pilfered.name) {
      if (sheet.resource.count > 0) {
        const back = Math.min(count, sheet.resource.count)
        sheet.resource.count -= back
        if (expires) sheet.uses[PILFER_GRANT] = { used: back, max: sheet.resource.count }
        recharged.push(name)
      }
      continue
    }
    const key = Object.keys(sheet.uses).find(
      (k) => k.endsWith('@rest') && plainName(k.slice(0, k.lastIndexOf('@'))) === plainName(name),
    )
    const tracker = key ? sheet.uses[key] : undefined
    if (key && tracker && tracker.used > 0) {
      const back = Math.min(count, tracker.used)
      tracker.used -= back
      if (expires) sheet.uses[`${key}${GRANT}`] = { used: back, max: tracker.used }
      recharged.push(name)
    }
  }
  const surge = elementalSurge(sheet, rng)
  const mana = encounterMana(sheet) + surge
  sheet.mana.temp = mana
  const advantage = sheet.abilities.some(
    (a) =>
      /advantage on Initiative/i.test(a.desc) ||
      /\bWhen you roll Initiative you may give yourself and an ally advantage on the roll\b/.test(
        a.desc,
      ),
  )
  const moveIt = allyInitiativeAdvantage(sheet)
  // Poisoned: "Disadvantage on rolls" (Core p. 6), Initiative included; it cancels advantage.
  const poisoned = sheet.conditions.includes('Poisoned')
  const odds = (advantage || moveIt ? -1 : 0) + (poisoned ? 1 : 0)
  const armored = wearsBodyArmor(sheet) ? swiftFeet(sheet, level).initiative : 0
  const mod = sheet.initMod - armored
  const entered = initiative !== undefined && Number.isFinite(initiative)
  const d20s = entered
    ? []
    : quietly(() => Array.from({ length: odds ? 2 : 1 }, () => rollDie(20, rng)))
  const natural = entered
    ? Math.floor(initiative) - mod
    : odds > 0
      ? Math.min(...d20s)
      : Math.max(...d20s)
  const rolled = natural + mod
  const cheat =
    rolled < 10 &&
    hasText(sheet, /\bIf you roll less than 10 on Initiative, you may change it to 10\b/)
  const roll = cheat ? 10 : rolled
  sheet.initiative = roll
  if (d20s.length)
    showDice({
      sides: 20,
      dice: d20s,
      dropped: d20s.length > 1 ? [d20s.indexOf(natural) === 0 ? 1 : 0] : [],
      primary: -1,
      explosions: [],
      extra: null,
      mod,
      total: roll,
      miss: false,
      crit: false,
      odds,
    })
  const max = turnActions(sheet)
  // Classic initiative only orders the turns: every hero starts with full actions.
  const start = sheet.classicInitiative ? max : initiativeActions(roll, natural, max)
  sheet.actionsSpent = max - start
  delete sheet.actionsGained
  for (const c of initiativeCasts(sheet)) sheet.uses[`${c.spell}~ready`] = { used: 1 }
  if (initiativeShift(sheet)) sheet.uses[INITIATIVE_SHIFT_KEY] = { used: 1 }
  const extra = [
    poisoned
      ? advantage
        ? ' Poisoned cancels your advantage.'
        : entered
          ? ''
          : ' Poisoned: rolled with disadvantage.'
      : '',
    cheat ? ` Cheat: ${rolled} raised to 10.` : '',
    grantSoulDice(sheet, start),
    recharged.length ? ` ${recharged.join(', ')} recharged.` : '',
    mana > 0 ? ` ${mana} encounter mana gained.` : '',
    refillResource(sheet, level, 'initiative'),
    initiativeSummons(sheet, level),
    initiativeReminders(sheet),
  ].join('')
  const how = entered
    ? 'as you rolled it'
    : `d20 ${natural}${odds < 0 ? ' with advantage' : odds > 0 ? ' with disadvantage' : ''} ${sign(mod)}${armored ? ` (−${armored} Swift Feet: wearing armor)` : ''}`
  const surgeDice =
    sheet.ownDice &&
    /WIL\+\d+d4/.test(
      sheet.abilities.find((a) => abilityBaseName(a.name) === 'Elemental Surge')?.desc ?? '',
    )
      ? ' Add your Elemental Surge d4s to temporary mana.'
      : ''
  const message = `Initiative ${roll} (${how}): you start with ${start} action${start === 1 ? '' : 's'}${sheet.classicInitiative ? ' (Classic initiative)' : ''}.${extra}${surgeDice}`
  if (d20s.length) showOutcome({ label: 'Initiative', total: roll, detail: message })
  return { message, total: roll }
}

/** New encounter and Initiative in one step. */
export function newEncounter(
  sheet: NimbleSheet,
  level: number,
  rng: Rng = Math.random,
  initiative?: number,
): string {
  const begun = beginEncounter(sheet, level).replace(' Roll Initiative.', '')
  return `${begun} ${rollInitiative(sheet, level, rng, initiative)}`
}

const diceWord = (n: number) => (n === 1 ? 'Die' : 'Dice')
const total = (rolls: number[]) => rolls.reduce((a, b) => a + b, 0)

function refillResource(
  sheet: NimbleSheet,
  level: number,
  when: 'turn' | 'turnEnd' | 'initiative' | 'rest',
): string {
  const r = sheetResource(sheet, level)
  if (!r) return ''
  const res = sheet.resource
  if (r.kind === 'crit') res.count = 0
  if (r.kind === 'judgment' && (when === 'initiative' || when === 'rest')) res.rolls = []
  if (r.kind === 'counter' && !r.stat) {
    if (when === 'initiative' || when === 'rest') res.count = 0
    const gain = (ability: string) => (hasAbility(sheet, ability) ? 1 : 0)
    const extra =
      when === 'initiative' ? gain('Apex Predator') : when === 'turn' ? gain('Wild Endurance') : 0
    if (extra) {
      res.count += extra
      return ` +${extra} ${r.name} charge.`
    }
    return ''
  }
  const fills =
    (r.refill === 'turn' && when !== 'turn') || (r.refill === 'initiative' && when === 'initiative')
  if (!fills || res.count === r.max) return ''
  res.count = r.max
  return r.die ? ` ${r.diceName} Dice: ${r.max}d${r.die} ready.` : ` ${r.name}: ${r.max} ready.`
}

export function rollResourceDice(
  count: number,
  sides: number,
  advantage = false,
  rng: Rng = Math.random,
): number[] {
  const rolls = Array.from({ length: count + (advantage && count > 0 ? 1 : 0) }, () =>
    rollDie(sides, rng),
  )
  if (advantage && count > 0) rolls.splice(rolls.indexOf(Math.min(...rolls)), 1)
  return rolls
}

/** Grand Mechanist: the next Mana Dice rolled are d20s (1/encounter). */
export const GRAND_MECHANIST = 'Grand Mechanist~next@encounter'

function manaSides(sheet: NimbleSheet, die: number): number {
  if (!sheet.uses[GRAND_MECHANIST]?.used) return die
  sheet.uses[GRAND_MECHANIST] = { used: 0 }
  return 20
}

const POWERFUL_WEAPONRY =
  /\bWhenever you use 2 or more Mana Dice, your Thunder Gauntlets push \+1 space\b/

/** Powerful Weaponry's rider for an attack with 2+ Mana Dice. */
export function powerfulWeaponry(
  sheet: NimbleSheet,
  n: number,
  what: 'gauntlets' | 'blade' | 'cannon',
): string {
  if (n < 2 || !hasText(sheet, POWERFUL_WEAPONRY)) return ''
  return {
    gauntlets: ' Powerful Weaponry: the push goes +1 space.',
    blade: ' Powerful Weaponry: the Manablade can hit +1 adjacent target.',
    cannon:
      ' Powerful Weaponry: the Manabolt Cannon may deal its damage half as far in a Cone instead.',
  }[what]
}

const VALVE = 'Mana Recovery Valve~ready'

function valveReady(sheet: NimbleSheet): boolean {
  const ready = !!sheet.uses[VALVE]?.used
  if (ready) sheet.uses[VALVE] = { used: 0 }
  return ready
}

function armValve(sheet: NimbleSheet): string {
  if (
    !hasText(sheet, /\bAfter a mishap, gain advantage on your next Mana Die roll this encounter\b/)
  )
    return ''
  sheet.uses[VALVE] = { used: 1 }
  return ' Mana Recovery Valve: your next Mana Die roll has advantage.'
}

export function isMishap(dice: number[], spent: number): boolean {
  return spent > 0 && dice.some((d) => d <= spent)
}

export function poweredBy(r: SheetResource | null, props: string): boolean {
  return r?.kind === 'power' && props.includes(`${r.diceName} Dice`)
}

/** Why a powered use waits for its dice: "Add a Mana Die", "Add 2 Mana Dice". */
export function addDiceWhy(min: number, diceName: string): string {
  return min === 1 ? `Add a ${diceName} Die` : `Add ${min} ${diceName} Dice`
}

export function heldInventions(sheet: NimbleSheet): typeof INVENTIONS {
  return INVENTIONS.filter((i) => sheet.abilities.some((a) => abilityBaseName(a.name) === i.name))
}

function explodeDie(sides: number, rng: Rng): number[] {
  const extra: number[] = []
  for (let last = sides; last === sides; ) {
    last = rollDie(sides, rng)
    extra.push(last)
  }
  return extra
}

/**
 * The Primary Die of an invention attack under `odds` disadvantage (negative:
 * advantage): one more die per step, keeping the lowest or highest.
 */
function primaryDie(first: number, sides: number, odds: number, rng: Rng): number {
  const all = [first, ...Array.from({ length: Math.abs(odds) }, () => rollDie(sides, rng))]
  return odds > 0 ? Math.min(...all) : Math.max(...all)
}

const PERCUSSIVE = /\bWhen you would experience a mishap, you may first increase 1 Mana Die by 1\b/

/**
 * Percussive Maintenance: when the only die at or under the dice count is a Mana Die showing
 * exactly that count, raising it by 1 heads off the mishap, so the app does it (once per
 * encounter, 3 with Precision Tuned Smack). Returns the line that says so.
 */
function percussive(
  sheet: NimbleSheet,
  level: number,
  rolls: number[],
  others: number[],
  n: number,
): string {
  if (!isMishap([...others, ...rolls], n) || others.some((d) => d <= n)) return ''
  const low = rolls.map((d, i) => [d, i] as const).filter(([d]) => d <= n)
  if (low.length !== 1 || low[0]![0] !== n) return ''
  const counter = counterLeft(sheet, level, PERCUSSIVE)?.counter
  if (!counter) return ''
  sheet.uses[counter.id] = { ...sheet.uses[counter.id], used: counter.used + 1 }
  rolls[low[0]![1]] = n + 1
  return `Percussive Maintenance: a ${n} raised to ${n + 1}, no mishap; `
}

export function operateInvention(
  sheet: NimbleSheet,
  level: number,
  name: string,
  count: number,
  rng: Rng = Math.random,
  mode: 'tether' | 'coil' = 'tether',
  disadvantage = 0,
  armor: ArmorContext = { armor: 'none' },
): string {
  const r = sheetResource(sheet, level)
  const invention = INVENTIONS.find((i) => i.name === name)
  if (r?.kind !== 'power' || !invention) return ''
  if (sheet.malfunctions.includes(name)) return `${name} is inoperable: repair it first.`
  const res = sheet.resource
  const n = Math.min(Math.max(0, Math.floor(count)), res.count)
  if (n < invention.min) return `${name} needs at least ${invention.min} ${r.diceName} Die.`
  if (sheet.ownDice) {
    res.count -= n
    const extra = invention.use === 'cannon' ? ' and the d12' : ''
    const against =
      invention.use === 'blade'
        ? armorRule({ ...armor, lighter: true })
        : invention.use === 'cannon'
          ? armorRule(armor)
          : ''
    return `${name}: spent ${n} ${r.diceName} ${diceWord(n)}; roll ${n}d${r.die}${extra} yourself. Mishap if any die rolls ${n} or less: flip its Malfunction switch or set the condition.${against} ${res.count} left.`
  }
  const has = (upgrade: string) => sheet.abilities.some((a) => a.name === `${name}: ${upgrade}`)
  const attack = invention.use === 'blade' || invention.use === 'cannon'
  const odds = attack
    ? disadvantage - (invention.use === 'blade' && has('Stabilized Mana Core') ? 1 : 0)
    : 0
  const oddsNote = odds > 0 ? ` (${odds}× disadvantage)` : odds < 0 ? ` (${-odds}× advantage)` : ''
  const sides = manaSides(sheet, r.die)
  const rolls = rollResourceDice(n, sides, valveReady(sheet), rng)
  if (invention.use === 'blade' && odds && rolls.length)
    rolls[0] = primaryDie(rolls[0]!, sides, odds, rng)
  res.count -= n
  const primary = invention.use === 'cannon' ? primaryDie(rollDie(12, rng), 12, odds, rng) : 0
  const smack = percussive(sheet, level, rolls, primary ? [primary] : [], n)
  const weaponry =
    invention.use === 'blade' || invention.use === 'cannon'
      ? powerfulWeaponry(sheet, n, invention.use)
      : ''
  const sum = total(rolls)
  const dice = `${n}d${sides} (${rolls.join(', ')})`
  let line = smack
  let mishapDice = rolls
  if (invention.use === 'cannon') {
    mishapDice = [primary, ...rolls]
    const crit = primary === 12 ? explodeDie(12, rng) : []
    const perDie = sheet.stats.INT + (has('Amplified Conduit') ? 2 : 0)
    const extra = sum + n * perDie
    const hit = armorHit(primary + total(crit) + extra, n * perDie, armor, !!crit.length)
    line +=
      primary === 1
        ? `miss (the d12 rolled a 1); ${dice}`
        : `${hit.damage} damage to the target${hit.note} and ${extra} to ALL creatures between${crit.length ? ' · critical' : ''} [d12 ${[primary, ...crit].join('+')}, ${dice} + ${perDie} each]`
  } else if (invention.use === 'blade') {
    const crit = rolls[0] === sides ? explodeDie(sides, rng) : []
    const hit = armorHit(
      2 * (sum + total(crit) + sheet.stats.STR),
      2 * sheet.stats.STR,
      { ...armor, lighter: true },
      !!crit.length,
    )
    line +=
      rolls[0] === 1
        ? `miss (the first Mana Die rolled a 1); ${dice}`
        : `${hit.damage} damage${hit.note}${crit.length ? ' · critical' : ''} [2 × (${dice}${crit.length ? ` + ${crit.join('+')}` : ''} + STR)]`
  } else if (invention.use === 'plate') {
    const more = 2 * Math.max(0, sheet.stats.STR) * n
    line += `Defend with +${more} Armor [${dice}]${raiseDefend(sheet, more) ? `; your Defend now blocks ${defendBlock(sheet)}` : ''}`
  } else if (invention.use === 'jerkin') {
    line += `Defend: first move ${n} space${n === 1 ? '' : 's'} [${dice}]`
  } else if (mode === 'coil') {
    line += `Coil: Restrain all creatures fully in a ${n}×${n} area, Range +${4 * Math.max(1, n)} [${dice}]`
  } else {
    line += `Tether: pull a creature your size or smaller next to you (you may Restrain it), or move to a larger one and gain Riding; Range +${4 * Math.max(1, n)} [${dice}]`
  }
  if (!isMishap(mishapDice, n))
    return `${name}${oddsNote}: ${line}.${weaponry} ${res.count} ${r.diceName} Dice left.`
  const notes: string[] = []
  if (invention.use === 'cannon' || invention.use === 'blade') {
    const hurt = invention.use === 'cannon' ? 2 * n : sum
    notes.push(
      `You take ${hurt} damage.`,
      takeDamage(sheet, hurt, level),
      setMalfunction(sheet, name, true),
    )
  } else if (invention.use === 'plate') notes.push(setMalfunction(sheet, name, true))
  else if (invention.use === 'jerkin') notes.push(applyMishapEffect(sheet, name).trim())
  else
    notes.push(
      mode === 'coil'
        ? 'Tangled! You are Restrained as well.'
        : 'Mistether! The GM may choose a different creature in Range.',
    )
  notes.push(armValve(sheet).trim())
  return `${name}${oddsNote}: ${line}.${weaponry} Mishap! (a die rolled ${n} or less) ${notes.filter(Boolean).join(' ')} ${res.count} ${r.diceName} Dice left.`
}

export function spendPower(
  sheet: NimbleSheet,
  level: number,
  count: number,
  rng: Rng = Math.random,
): string {
  const r = sheetResource(sheet, level)
  const res = sheet.resource
  const n = Math.min(Math.max(0, Math.floor(count)), res.count)
  if (r?.kind !== 'power' || n < 1) return ''
  if (sheet.ownDice) {
    res.count -= n
    return `Spent ${n} ${r.diceName} ${diceWord(n)}; roll ${n}d${r.die} yourself (mishap if any die rolls ${n} or less). ${res.count} left.`
  }
  const rolls = rollResourceDice(n, manaSides(sheet, r.die), valveReady(sheet), rng)
  res.count -= n
  const mishap = isMishap(rolls, n) ? ` Mishap! (a die rolled ${n} or less)${armValve(sheet)}` : ''
  return `${n} ${r.diceName} ${diceWord(n)}: ${rolls.join(', ')} = ${total(rolls)}.${mishap} ${res.count} left.`
}

const MAXIMUM_JUDGMENT = /\bWhenever you are attacked, set a Judgment Die to its max\b/

/** Maximum Judgment: being attacked while holding Judgment Dice still does something. */
export function judgmentWhenHeld(sheet: NimbleSheet): boolean {
  return hasText(sheet, MAXIMUM_JUDGMENT)
}

export function rollJudgment(
  sheet: NimbleSheet,
  level: number,
  rng: Rng = Math.random,
  values?: number[],
): string {
  const r = sheetResource(sheet, level)
  const res = sheet.resource
  if (r?.kind !== 'judgment') return ''
  const maximum = sheet.abilities.find((a) => MAXIMUM_JUDGMENT.test(a.desc))
  const maxOne = () => {
    const low = res.rolls.indexOf(Math.min(...res.rolls))
    if (low < 0 || res.rolls[low] === r.die) return ''
    res.rolls = res.rolls.map((v, i) => (i === low ? r.die : v))
    return ` ${abilityBaseName(maximum!.name)}: a die set to ${r.die} (${res.rolls.join(', ')} = ${total(res.rolls)}).`
  }
  if (res.rolls.length) return maximum ? `${r.name}: attacked while holding dice.${maxOne()}` : ''
  if (sheet.ownDice && !values?.length)
    return `${r.name}: roll ${r.roll}d${r.die}${r.advantage ? ' with advantage' : ''} and enter what you rolled.`
  res.rolls = values?.length
    ? values.map((v) => Math.max(0, Math.floor(v)))
    : rollResourceDice(r.roll, r.die, r.advantage, rng)
  const adv = r.advantage ? ', advantage' : ''
  const rolled = `${r.name}: ${r.roll}d${r.die}${adv} → ${res.rolls.join(', ')} = ${total(res.rolls)}, added to your next melee hit.`
  return `${rolled}${maximum ? maxOne() : ''}`
}

export function expendJudgment(sheet: NimbleSheet): string {
  const rolls = sheet.resource.rolls
  if (!rolls.length) return ''
  sheet.resource.rolls = []
  return `Judgment Dice expended: ${total(rolls)}.`
}

export function spendResourceMove(
  sheet: NimbleSheet,
  level: number,
  name: string,
  rng: Rng = Math.random,
): string {
  return resourceMove(sheet, level, name, rng).message
}

/** A resource move, with the extra damage it rolled for the attack it rides on (Heavy Strike). */
export function resourceMove(
  sheet: NimbleSheet,
  level: number,
  name: string,
  rng: Rng = Math.random,
): { message: string; damage: number } {
  const said = (message: string, damage = 0) => ({ message, damage })
  const r = sheetResource(sheet, level)
  const res = sheet.resource
  if (!r) return said('')
  const move = r.moves.find((m) => m.name === name)
  const desc = move?.desc ?? ''
  const maneuver = move?.src === 'Maneuver'
  const turnKey = `${abilityBaseName(r.ability)}@turn`
  if (maneuver && turnUsed(sheet, turnKey))
    return said(`${name}: you already used a maneuver this turn.`)
  const own = moveCounter(sheet, level, name)
  if (own && own.used >= own.max) return said(`${name}: ${usedUpLabel(own).toLowerCase()}.`)
  const needs = moveNeeds(sheet, desc)
  if (needs) return said(`${name}: ${needs.toLowerCase()}.`)
  const countOwn = () => {
    if (own) sheet.uses[own.id] = { ...sheet.uses[own.id], used: own.used + 1 }
  }
  if (res.count < 1) {
    if (!freeMove(desc)) return said('')
    countOwn()
    return said(`${name}: no charges, so it costs none.`)
  }
  const cost = counterCost(desc)
  if (cost && costShort(sheet, cost)) return said(shortMessage(sheet, name, cost))
  countOwn()
  res.count -= 1
  if (maneuver) {
    sheet.uses[turnKey] = { ...sheet.uses[turnKey], used: 1 }
    if (/^Defend\b/.test(desc) && !sheet.reactionsUsed.includes('Defend'))
      sheet.reactionsUsed = [...sheet.reactionsUsed, 'Defend']
  }
  const paid = payCost(sheet, cost) ?? ''
  const word = r.kind === 'dice' ? `${r.diceName} Die` : r.diceName.toLowerCase() || 'charge'
  if (r.kind !== 'dice' || (desc && !/a roll of your Combat Die/.test(desc)))
    return said(`${name}: spent 1 ${word}. ${res.count} left.${paid}`)
  const times = /2× a roll of your Combat Die/.test(desc) ? 2 : 1
  if (sheet.ownDice)
    return said(
      `${name}: spent 1 ${word}; roll your d${r.die}${times > 1 ? ' and double it' : ''}. ${res.count} left.${paid}`,
    )
  const value = rollDie(r.die, rng)
  const shown = times > 1 ? `${value} × 2 = ${value * 2}` : `${value}`
  return said(
    `${name}: ${r.diceName} Die rolled ${shown} (d${r.die}). ${res.count} left.${paid}`,
    /\bextra damage\b/.test(desc) ? value * times : 0,
  )
}

export function moveCounter(sheet: NimbleSheet, level: number, name: string) {
  return abilityCounters(sheet, level).find((e) => abilityBaseName(e.ability.name) === name)
    ?.counters[0]
}

export function freeMove(desc: string): boolean {
  return /costs 0 [^.]*if you have none/i.test(desc)
}

export function resourceOnAttack(
  sheet: NimbleSheet,
  level: number,
  attack: { name: string; melee: boolean; props: string },
  roll: NimbleRoll,
  ready: number,
  rng: Rng = Math.random,
): { extra: number; note: string } {
  const r = sheetResource(sheet, level)
  const res = sheet.resource
  if (!r) return { extra: 0, note: '' }
  if (poweredBy(r, attack.props)) {
    const n = Math.min(Math.max(0, Math.floor(ready)), res.count)
    if (n < 1) return { extra: 0, note: '' }
    const rolls = rollResourceDice(n, manaSides(sheet, r.die), valveReady(sheet), rng)
    res.count -= n
    const smack = percussive(sheet, level, rolls, roll.dice, n)
    const mishap = isMishap([...roll.dice, ...rolls], n)
      ? ` Mishap! (a die rolled ${n} or less)${applyMishapEffect(sheet, attack.name)}${armValve(sheet)}`
      : ''
    const added = roll.miss ? '' : ` +${total(rolls)}`
    const riders = /Gauntlets/.test(attack.name) ? powerfulWeaponry(sheet, n, 'gauntlets') : ''
    return {
      extra: roll.miss ? 0 : total(rolls),
      note: ` ${smack}${n} ${r.diceName} ${diceWord(n)} (${rolls.join(', ')})${added}.${mishap}${riders}`,
    }
  }
  if (r.kind === 'judgment' && attack.melee && res.rolls.length) {
    const sum = total(res.rolls)
    res.rolls = []
    return roll.miss
      ? { extra: 0, note: ' Judgment Dice expended.' }
      : { extra: sum, note: ` Judgment Dice +${sum} radiant.` }
  }
  if (r.kind === 'crit' && roll.crit && res.count === 0) {
    const rolls = rollResourceDice(r.roll, r.die, false, rng)
    res.count = 1
    const twist = twistTheBlade(sheet, level, rolls, r.die)
    sheet.uses[SNEAK_LANDED] = { used: total(rolls), max: r.roll * r.die }
    return {
      extra: total(rolls),
      note: ` ${r.name} +${total(rolls)} (${rolls.join(', ')}).${twist}`,
    }
  }
  return { extra: 0, note: '' }
}

/** The Sneak Attack that just landed this turn: its dice total (`used`) and their max (Cunning Strike). */
export const SNEAK_LANDED = 'Sneak Attack~landed@turn'

const TWIST = /\bAction: Change one of your Sneak Attack dice to whatever you like\b/
const FREE_TWIST = /\(1\/turn\) You can Twist the Blade for free\b/

/**
 * Twist the Blade: one Sneak Attack die can be set to its max. Free once a turn from level 13
 * (the lowest die is raised in `rolls`); before that it takes an action, so the player is told.
 */
function twistTheBlade(sheet: NimbleSheet, level: number, rolls: number[], die: number): string {
  if (!hasText(sheet, TWIST) || !rolls.length) return ''
  const low = rolls.indexOf(Math.min(...rolls))
  const gain = die - rolls[low]!
  if (gain <= 0) return ''
  const free = hasText(sheet, FREE_TWIST) ? counterLeft(sheet, level, FREE_TWIST)?.counter : null
  if (!free)
    return ` Twist the Blade (1 action): you may set the ${rolls[low]} to ${die} for +${gain}.`
  sheet.uses[free.id] = { ...sheet.uses[free.id], used: free.used + 1 }
  rolls[low] = die
  return ` Twist the Blade: a ${die - gain} set to ${die} (+${gain}).`
}

const SUNDER = /\bALL melee attacks against that target ignore its armor\b/
const SUNDER_HEAVY = /\bYour Sunder Armor ability now also applies to enemies wearing heavy armor\b/

/** Sunder Armor breaks medium armor, and heavy armor only with Sunder Armor (Heavy) (Heroes p. 16). */
export function canSunder(sheet: NimbleSheet, armor: TargetArmor): boolean {
  if (!hasText(sheet, SUNDER)) return false
  return armor === 'medium' || (armor === 'heavy' && hasText(sheet, SUNDER_HEAVY))
}

/** Vicious Opportunist's limit, when this melee hit can use it (Distracted target, or a blade from Supreme Execution). */
const VICIOUS =
  /\bWhen you hit a Distracted target with a melee attack, you may change the Primary Die roll\b/
const SUPREME = /\bWhen you attack with a blade, you do not require targets to be Distracted\b/
const BLADES = ['Dagger', 'Sickle', 'Short Sword', 'Rapier', 'Longsword', 'Greatsword']

export function viciousOpportunist(
  sheet: NimbleSheet,
  level: number,
  attack: { name: string; melee: boolean },
  distracted: boolean,
): AbilityCounter | null {
  if (!attack.melee) return null
  const blade = BLADES.includes(attack.name) && hasText(sheet, SUPREME)
  if (!distracted && !blade) return null
  return counterLeft(sheet, level, VICIOUS)?.counter ?? null
}

export function spendVicious(sheet: NimbleSheet, counter: AbilityCounter): string {
  sheet.uses[counter.id] = { ...sheet.uses[counter.id], used: counter.used + 1 }
  return ' Vicious Opportunist: Primary Die set to its max, a crit.'
}

const MASTERY = /^(Slashing|Bludgeoning|Piercing) Mastery$/
const ALL_MASTERY = /\bYou have complete mastery of all weapon types\b/

/**
 * Commander's Weapon Mastery for a weapon's damage type ("Slashing/Piercing" takes either):
 * Slashing can't miss an unarmored target, Piercing ignores Medium armor, Bludgeoning ignores
 * Heavy armor on a Primary Die of 7 or more. Weapon Mastery (3) masters every type.
 */
export function weaponMastery(
  sheet: NimbleSheet,
  type: string,
): { slashing: boolean; bludgeoning: boolean; piercing: boolean } {
  const all = hasText(sheet, ALL_MASTERY)
  const own = new Set(
    sheet.abilities.map((a) => MASTERY.exec(a.name)?.[1]).filter((t): t is string => !!t),
  )
  const masters = (t: string) => type.split('/').includes(t) && (all || own.has(t))
  return {
    slashing: masters('Slashing'),
    bludgeoning: masters('Bludgeoning'),
    piercing: masters('Piercing'),
  }
}

export interface ChargedAttack {
  /** The pool's note: its abilities can't miss and can't generate new charges (Thrill of the Hunt). */
  sure: boolean
  crit: boolean
  /** Multiplier on Hunter's Mark's +LVL damage. */
  markTimes: number
  /** Multiplier on the attack's damage (Sharpshooter). */
  times: number
  /** Extra dice on a hit, as "3d8 fire". */
  onHit: string[]
}

/**
 * What a resource move does to the attack it pays for, read from its text: Final Takedown's crit
 * and doubled Mark, Vital Shot's doubled Mark against an unarmored quarry, Sharpshooter's double
 * damage, Incendiary Shot's WIL d8 fire; a Thrill of the Hunt ability can't miss.
 */
export function chargedAttack(sheet: NimbleSheet, desc: string, unarmored: boolean): ChargedAttack {
  const cls = classBySlug(sheet.classSlug)
  const pool = cls?.pools.find((p) => p.id === cls.resource?.movesPool)
  const charges = cls?.resource?.kind === 'counter'
  const dice = /\badd (STR|DEX|INT|WIL) d(\d+) (\w+) damage\b/.exec(desc)
  const count = dice ? Math.max(0, sheet.stats[dice[1] as NimbleStat]) : 0
  return {
    sure: charges && /\bcannot miss\b/.test(pool?.note ?? ''),
    crit: /\bTurn it into a crit\b/.test(desc),
    markTimes:
      /\bdouble the damage of your Hunter’s Mark\b/.test(desc) ||
      (unarmored && /\bdoubling your Hunter’s Mark damage bonus if they have none\b/.test(desc))
        ? 2
        : 1,
    times: /\battack them for double damage\b/.test(desc) ? 2 : 1,
    onHit: dice && count ? [`${count}d${dice[2]} ${dice[3]}`] : [],
  }
}

/** Primal Predator: this turn, weapon attacks ignore cover and armor. */
const PREDATOR = /\bYour weapon attacks ignore cover and armor this turn\b/
const PREDATOR_TURN = 'Primal Predator~active@turn'

export function predatorTurn(sheet: NimbleSheet): boolean {
  return !!sheet.uses[PREDATOR_TURN]?.used
}

const DEMAND_REACTION = /\bYou may Demand Control as a Reaction\b/
const NULLIFY =
  /\bIgnore all disadvantage and other negative effects on your next action this turn\b/
const NULLIFIED = 'Nullify~next@turn'

/**
 * Demand Control that Deny Fate or Nullify makes you take (Heroes p. 35): it isn't Force of
 * Will's 1/round choice, so it doesn't wait for your turn or spend that use.
 */
export const DEMAND_OWED = 'Demand Control~owed@encounter'

function oweDemand(sheet: NimbleSheet): void {
  sheet.uses[DEMAND_OWED] = { used: (sheet.uses[DEMAND_OWED]?.used ?? 0) + 1 }
}

/** Nullify: the next attack or spell this turn ignores all disadvantage. */
export function nullified(sheet: NimbleSheet): boolean {
  return !!sheet.uses[NULLIFIED]?.used
}

export function spendNullify(sheet: NimbleSheet): void {
  if (sheet.uses[NULLIFIED]?.used) sheet.uses[NULLIFIED] = { used: 0 }
}

/** What a spell's miss or crit makes the caster do: Deny Fate's Demand Control, Force of Chaos. */
export function spellRollNotes(sheet: NimbleSheet, out: { miss: boolean; crit: boolean }): string {
  const notes: string[] = []
  if (
    out.miss &&
    hasText(sheet, /\bWhenever you miss with a spell\b[^.]*\byou MUST Demand Control\b/)
  ) {
    oweDemand(sheet)
    notes.push('Deny Fate: you must Demand Control.')
  }
  if (out.crit && hasText(sheet, /\bwhenever you crit, Invoke Chaos\b/))
    notes.push('Force of Chaos: Invoke Chaos (roll on the Chaos Table).')
  return notes.length ? ` ${notes.join(' ')}` : ''
}

const DEATHBRINGER =
  /\bYour first melee attack each round against a Bloodied creature is an automatic critical hit\b/
const DEATHBRINGER_ROUND = 'Deathbringer’s Touch~used@round'

/** Deathbringer's Touch: the first melee attack each round on a Bloodied target crits. */
export function deathbringer(sheet: NimbleSheet, melee: boolean, bloodied: boolean): boolean {
  return melee && bloodied && !sheet.uses[DEATHBRINGER_ROUND]?.used && hasText(sheet, DEATHBRINGER)
}

export function spendDeathbringer(sheet: NimbleSheet): string {
  sheet.uses[DEATHBRINGER_ROUND] = { used: 1 }
  return ' Deathbringer’s Touch: an automatic critical hit.'
}

/**
 * What other abilities add when this one is used, as their sentences say: "Whenever you use
 * Songweaver’s Inspiration, …", "Your Songweaver’s Inspiration also grants …".
 */
export function riderNotes(sheet: NimbleSheet, name: string): string {
  const own = abilityBaseName(name)
  const said = new RegExp(
    `[^.]*\\b(?:Whenever you use ${own}|[Yy]our ${own} (?:also )?(?:allows|grants|cannot))\\b[^.]*\\.`,
  )
  const lines = sheet.abilities
    .filter((a) => abilityBaseName(a.name) !== own)
    .flatMap((a) => {
      const line = said.exec(a.desc)?.[0]?.trim()
      return line ? [`${abilityBaseName(a.name)}: ${line}`] : []
    })
  return lines.length ? ` ${lines.join(' ')}` : ''
}

/** Heads I Win, Tails You Lose: this round your attacks don't miss and crit 1 lower. */
const SURE_HITS = 'Heads I Win@round'
const HEADS = /\bAttacks you make this round don’t miss, you crit on 1 less than normally needed\b/

export function sureHits(sheet: NimbleSheet): boolean {
  return !!sheet.uses[SURE_HITS]?.used
}

/** Actions a spell takes, from its "2 Actions, AoE" line; rituals and reactions take none. */
export function spellActions(cast: string): number {
  return Number(/^(\d+) Actions?\b/.exec(cast)?.[1] ?? 0)
}

/** Slots one of an item takes when the player hasn't set it: 2 for two-handed weapons. */
export function itemSlots(item: InventoryItem): number {
  if (item.slots !== undefined) return item.slots
  const props = item.custom ? (item.custom.props ?? '') : (weaponByName(item.name)?.props ?? '')
  return props.includes('2-handed') ? 2 : 1
}

function quantity(item: InventoryItem): number {
  const n = Number.parseInt(item.qty, 10)
  return Number.isFinite(n) ? Math.max(0, n) : 1
}

/**
 * Inventory slots in use and the limit (10 + STR). Small items all share one slot,
 * potions stack two to a slot, each weapon takes its own slots, other stacks take
 * their slots once, and every 500 gp fills a slot.
 */
export function inventorySlots(sheet: NimbleSheet): { used: number; max: number } {
  let used = 0
  let small = false
  for (const item of sheet.inventory) {
    const slots = itemSlots(item)
    const qty = quantity(item)
    if (qty === 0) continue
    if (slots === 0) small = true
    else if (/potion/i.test(item.name)) used += Math.ceil(qty / POTIONS_PER_SLOT) * slots
    else if (weaponByName(item.name) && !/stack/i.test(weaponByName(item.name)?.props ?? ''))
      used += qty * slots
    else used += slots
  }
  if (small) used += 1
  used += Math.floor(Math.max(0, sheet.coins.gp) / COINS_PER_SLOT)
  return { used, max: BASE_SLOTS + sheet.stats.STR }
}

/**
 * A skill check (Core p. 8): d20 plus the skill, at most +12. A 1 always fails and
 * a 20 always succeeds. `odds` is the player's own disadvantage steps for this check
 * (negative: advantage, as the GM calls it); Poisoned and a nearby source of fear
 * add disadvantage ("disadvantage on rolls"), and a Helped status gives advantage
 * and is spent. Players who roll their own dice are told what to roll.
 */
export function skillCheck(
  sheet: NimbleSheet,
  name: string,
  opts: { odds?: number; frightened?: boolean } = {},
  rng: Rng = Math.random,
): { message: string; total: number | null; blocked?: true } {
  const skill = sheet.skills.find((s) => s.name === name)
  if (!skill) return { message: '', total: null, blocked: true }
  const bonus = Math.min(MAX_SKILL_BONUS, sheet.stats[skill.stat] + skill.points)
  return d20Check(sheet, `${name} check`, bonus, opts.odds ?? 0, [], opts, rng, 'succeeds')
}

/**
 * A save (Core p. 5): d20 plus the stat. A 1 always fails and a 20 always saves. Each hero
 * has one advantaged save and one disadvantaged one (`saveAdv` / `saveDis`; a status like
 * Electrocharge adds advantage, `statusStats`); `odds`, Poisoned ("disadvantage on rolls"),
 * fear and Helped work as for a skill check.
 */
export function saveCheck(
  sheet: NimbleSheet,
  stat: NimbleStat,
  opts: { odds?: number; frightened?: boolean } = {},
  rng: Rng = Math.random,
): { message: string; total: number | null; blocked?: true } {
  const reasons: string[] = []
  let odds = opts.odds ?? 0
  const adv = sheet.saveAdv === stat || statusStats(sheet).saveAdvantage.includes(stat)
  if (adv) {
    odds -= 1
    reasons.push(sheet.saveAdv === stat ? 'advantaged save' : 'status')
  }
  if (sheet.saveDis === stat) {
    odds += 1
    reasons.push('disadvantaged save')
  }
  const edge = saveEdge(sheet, stat)
  if (edge) {
    odds -= 1
    reasons.push(edge)
  }
  return d20Check(sheet, `${stat} save`, sheet.stats[stat], odds, reasons, opts, rng, 'saves')
}

/** Advantage on a save from the hero's own abilities (Pain Sharpens the Mind, Unyielding Resolve). */
export function saveEdge(sheet: NimbleSheet, stat: NimbleStat): string {
  if (
    isBloodied(sheet) &&
    hasText(sheet, /\bWhile you are Bloodied, gain advantage\b[^.]*\bon all saves\b/)
  )
    return 'Pain Sharpens the Mind'
  if (
    stat === 'STR' &&
    sheet.dying &&
    hasText(sheet, /\bYou have advantage on STR saves while Dying\b/)
  )
    return 'Unyielding Resolve'
  return ''
}

/** The d20 roll skill checks and saves share: conditions, Helped, own dice, the tray. */
function d20Check(
  sheet: NimbleSheet,
  label: string,
  bonus: number,
  baseOdds: number,
  baseReasons: string[],
  opts: { frightened?: boolean },
  rng: Rng,
  win: 'succeeds' | 'saves',
): { message: string; total: number | null; blocked?: true } {
  if (isDead(sheet)) return { message: `${label}: you are dead.`, total: null, blocked: true }
  const out = INCAPACITATED.find((c) => sheet.conditions.includes(c))
  if (out)
    return {
      message: `${label}: you are ${out} and can’t act.`,
      total: null,
      blocked: true,
    }
  const reasons = [...baseReasons]
  let odds = baseOdds
  if (sheet.conditions.includes('Poisoned')) {
    odds += 1
    reasons.push('Poisoned')
  }
  if (opts.frightened && sheet.conditions.includes('Frightened')) {
    odds += 1
    reasons.push('Frightened')
  }
  const helped = sheet.conditions.includes('Helped')
  if (helped) {
    odds -= 1
    reasons.push('Helped')
  }
  // Only Helped: True Strike's advantage is for an attack.
  if (helped) removeCondition(sheet, 'Helped')
  const help = helped ? ' Help used.' : ''
  const steps = Math.abs(odds)
  const how = odds
    ? ` with ${steps > 1 ? `${steps}× ` : ''}${odds > 0 ? 'disadvantage' : 'advantage'}${reasons.length ? ` (${reasons.join(', ')})` : ''}`
    : ''
  if (sheet.ownDice)
    return {
      message: `${label}: roll a d20 ${sign(bonus)}${how} yourself. A 1 always fails, a 20 always ${win === 'saves' ? 'saves' : 'succeeds'}.${help}`,
      total: null,
    }
  const d20s = quietly(() => leadDice(1 + steps, 20, rng))
  const natural = odds > 0 ? Math.min(...d20s) : Math.max(...d20s)
  const keptAt = d20s.indexOf(natural)
  leadShape(
    d20s.map((_, i) => i).filter((i) => i !== keptAt),
    -1,
  )
  const total = natural + bonus
  const always =
    natural === 20
      ? ` A natural 20 always ${win === 'saves' ? 'saves' : 'succeeds'}.`
      : natural === 1
        ? ' A natural 1 always fails.'
        : ''
  const dice = steps ? `d20s ${d20s.join(', ')}, kept ${natural}` : `d20 ${natural}`
  const message = `${label}: ${total} (${dice} ${sign(bonus)})${how}.${always}${help}`
  showDice({
    sides: 20,
    dice: d20s,
    dropped: d20s.map((_, i) => i).filter((i) => i !== keptAt),
    primary: -1,
    explosions: [],
    extra: null,
    mod: bonus,
    total,
    miss: false,
    crit: false,
    odds,
  })
  showOutcome({ label, total, detail: message })
  return { message, total }
}
