// State the class abilities read that the turn steps didn't track before: spaces moved this
// turn, the roll a hit leaves behind (Rampage), what a hit against the hero meets on its way
// in (Alpha Protector, Divine Grace, Autoshields, Warding Bond), and the uses that answer to
// them. Kept on `sheet.uses` under "@turn" / "@round" / "@encounter" keys, so the turn steps
// refill them like every other counter.
import type { NimbleSheet } from '~/types/sheets'
import { abilityBaseName } from '~/utils/nimbleClassRules'
import { sheetResource } from '~/utils/nimbleBuild'
import { addCondition, conditionMods, statusStats, wardedDamage } from '~/utils/nimbleConditions'
import { CHAOS_TABLE, CONTROL_TABLE } from '~/data/nimble/chaos'
import { GEAR } from '~/data/nimble/core'
import { armorPiece, tracksWorn } from '~/utils/nimbleWornArmor'
import { spiritDie, summonStats } from '~/utils/nimbleSummons'
import { summonById } from '~/data/nimble/summons'
import { effectDef } from '~/utils/nimbleEffects'
import { parseDice, rollDice } from '~/utils/dice'
import {
  BURNING_SOUL,
  actionsLeft,
  gainWounds,
  heal,
  INSIST,
  MOVED,
  RAMPAGE_ROLL,
  spendActions,
  spendDefend,
  takeDamage,
} from '~/utils/nimblePlay'

const has = (sheet: NimbleSheet, pattern: RegExp) =>
  sheet.abilities.some((a) => pattern.test(a.desc))
const named = (sheet: NimbleSheet, name: string) =>
  sheet.abilities.some((a) => abilityBaseName(a.name) === name)
const used = (sheet: NimbleSheet, key: string) => sheet.uses[key]?.used ?? 0
const mark = (sheet: NimbleSheet, key: string, n = 1) => {
  sheet.uses[key] = { ...sheet.uses[key], used: n }
}

// --- Movement ------------------------------------------------------------------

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
export function moveWhy(sheet: NimbleSheet): string {
  if (nimbleSpeed(sheet) <= 0) return conditionMods(sheet).speedNote || 'Speed 0'
  return sheet.inEncounter && actionsLeft(sheet) < 1 ? 'No actions left' : ''
}

export function moveAction(sheet: NimbleSheet): string {
  const why = moveWhy(sheet)
  if (why) return `Move: ${why}.`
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

const BLUR_DODGE = 'Blur~dodge@round'
/** Slipstream (Heroes p. 68): the attack you Defended against misses. */
const SLIPSTREAM = 'Slipstream~miss@round'
export const WHIRLING = 'Whirling Defense@round'
const ALPHA = /\bAlpha Protector: damage from the first attack against you each round is halved\b/
const ALPHA_KEY = 'Alpha Protector@round'
const INTERPOSING = 'Interposing@round'
const DIVINE_GRACE = /\bYou are resistant to all damage while Interposing\b/
const AUTOSHIELDS = 'Autoshields~armed@round'
const AUTOSHIELDS_USED = 'Manaforged Plate@turn'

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
 * while Interposing, Alpha Protector halves the first attack each round, a Defend waiting for
 * it (or Whirling Defense) takes the hero's Armor off, then Warding Bond halves what is left
 * and `wardHalf` is the warder's share. `warded: false` is the warder's own share arriving: it
 * isn't split again.
 */
export function incomingHit(
  sheet: NimbleSheet,
  amount: number,
  opts: { warded?: boolean } = {},
): { taken: number; note: string; wardHalf: number } {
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
  if (used(sheet, SLIPSTREAM)) {
    mark(sheet, SLIPSTREAM, 0)
    left = 0
    notes.push('Slipstream: the attack misses.')
  }
  if (used(sheet, BLUR_DODGE)) {
    mark(sheet, BLUR_DODGE, 0)
    left = 0
    notes.push('Blur: out of range or behind full cover, no damage.')
  }
  const defend = spendDefend(sheet)
  if (defend !== null) {
    const cut = Math.min(left, defend)
    left -= cut
    notes.push(`Defend: your armor (${defend}) blocks ${cut}.`)
  } else if (sheet.inEncounter && used(sheet, WHIRLING)) {
    const armor = Math.max(0, sheet.ac + statusStats(sheet).armor)
    const cut = Math.min(left, armor)
    left -= cut
    notes.push(`Whirling Defense: your armor (${armor}) blocks ${cut}.`)
  }
  const ward = opts.warded === false ? { taken: left, note: '' } : wardedDamage(sheet, left)
  return {
    taken: ward.taken,
    note: `${notes.length ? ` ${notes.join(' ')}` : ''}${ward.note}`,
    wardHalf: left - ward.taken,
  }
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

// --- Potions (Field Medic) --------------------------------------------------------

const FIELD_MEDIC_POTION = /\bRoll 1 additional die for any health potion you administer\b/

/** Healing potions the hero carries, with their dice (one more for a Field Medic giving it). */
export function potions(sheet: NimbleSheet): { name: string; qty: number; dice: string }[] {
  return sheet.inventory.flatMap((item) => {
    const def = GEAR.find(
      (g) => g.name === item.name && /\bheal (\d+d\d+[+-]\d+) HP\b/.test(g.desc),
    )
    const qty = Number.parseInt(item.qty, 10) || 0
    if (!def || qty < 1) return []
    return [{ name: item.name, qty, dice: /\bheal (\d+d\d+[+-]\d+) HP\b/.exec(def.desc)![1]! }]
  })
}

export function potionDice(sheet: NimbleSheet, dice: string): string {
  if (!has(sheet, FIELD_MEDIC_POTION)) return dice
  return dice.replace(/^(\d+)d/, (_, n: string) => `${Number(n) + 1}d`)
}

/** Drinks (or gives) a potion: 1 action, one fewer carried, its healing rolled. */
export function drinkPotion(sheet: NimbleSheet, name: string, self: boolean): string {
  const item = sheet.inventory.find((i) => i.name === name)
  const potion = potions(sheet).find((p) => p.name === name)
  if (!item || !potion) return `${name}: none left.`
  if (sheet.inEncounter && actionsLeft(sheet) < 1) return `${name}: no actions left.`
  spendActions(sheet)
  item.qty = String(potion.qty - 1)
  const dice = potionDice(sheet, potion.dice)
  const medic = dice !== potion.dice ? ' (Field Medic: +1 die)' : ''
  if (sheet.ownDice)
    return `${name}: roll ${dice}${medic} yourself and heal ${self ? 'yourself' : 'your ally'} that much. ${potion.qty - 1} left.`
  const expr = parseDice(dice)
  const amount = expr ? rollDice(expr).total : 0
  if (self) heal(sheet, amount)
  return `${name}: heals ${self ? 'you' : 'your ally'} ${amount} (${dice}${medic})${self ? `: ${sheet.hp}/${sheet.hpMax} HP` : ''}. ${potion.qty - 1} left.`
}

// --- Commander ---------------------------------------------------------------------

const SHIELD_WALL =
  /\bAllies within 2 spaces gain ALL the benefits of the shield you have equipped\b/

/** Shield Wall: the worn shield (name and armor formula) the hero's allies share. */
export function shieldWall(sheet: NimbleSheet): { shield: string; armor: string } | null {
  if (!has(sheet, SHIELD_WALL)) return null
  const tracked = tracksWorn(sheet)
  const worn = sheet.inventory.find((i) => (!tracked || i.worn) && armorPiece(sheet, i)?.shield)
  return { shield: worn?.name ?? '', armor: worn ? armorPiece(sheet, worn)!.formula : '' }
}

// --- Mage: the Chaos and Control Tables ----------------------------------------------

export const CHAOS_NOW = 'Chaos~effect@encounter'

const INVOKES_CHAOS = /\bInvoke Chaos\b|\broll on the Chaos Table\b/

export function invokesChaos(sheet: NimbleSheet): boolean {
  return has(sheet, INVOKES_CHAOS)
}

/** "INTd10" or "2d6" with the hero's stats: at least 1 die. */
function statDice(sheet: NimbleSheet, dice: string): string {
  return dice.replace(
    /^(STR|DEX|INT|WIL)d/,
    (_, stat: keyof NimbleSheet['stats']) => `${Math.max(1, sheet.stats[stat])}d`,
  )
}

function rollStatDice(
  sheet: NimbleSheet,
  dice: string,
  rng: () => number,
): { total: number; text: string } {
  const text = statDice(sheet, dice)
  const expr = parseDice(text)
  return { total: expr ? rollDice(expr, rng).total : 0, text }
}

/** One Chaos Table result put on the sheet: the hero's own part, and the target's Smoldering. */
export function applyChaos(
  sheet: NimbleSheet,
  level: number,
  roll: number,
  rng: () => number = Math.random,
): { message: string; smoldering: boolean } {
  const entry = CHAOS_TABLE.find((e) => e.roll === roll)
  if (!entry) return { message: '', smoldering: false }
  mark(sheet, CHAOS_NOW, roll)
  const head = `${roll} ${entry.name}: ${entry.text}`
  const a = entry.apply
  if (!a) return { message: head, smoldering: false }
  if (a.kind === 'wound')
    return { message: `${head}${gainWounds(sheet, 1, level)}`, smoldering: false }
  if (a.kind === 'condition') {
    addCondition(sheet, a.condition)
    return { message: `${head} (${a.condition} is on.)`, smoldering: false }
  }
  if (sheet.ownDice)
    return {
      message: `${head} Roll ${statDice(sheet, a.dice)} yourself.`,
      smoldering: a.kind === 'targetSmoldering',
    }
  const r = rollStatDice(sheet, a.dice, rng)
  if (a.kind === 'selfDamage')
    return {
      message: `${head} ${r.total} fire (${r.text}): ${takeDamage(sheet, r.total, level)}`.trim(),
      smoldering: false,
    }
  if (a.kind === 'tempHp') {
    sheet.tempHp = Math.max(sheet.tempHp, r.total)
    return { message: `${head} ${r.total} temp HP (${r.text}).`, smoldering: false }
  }
  return {
    message: `${head} ${r.total} damage (${r.text}).`,
    smoldering: a.kind === 'targetSmoldering',
  }
}

/**
 * Invoke Chaos: a d20 on the Chaos Table (Master of Chaos: with advantage; Thrive in Chaos:
 * twice, both effects). `picked` is the result a player rolling their own dice got.
 */
export function invokeChaos(
  sheet: NimbleSheet,
  level: number,
  rng: () => number = Math.random,
  picked?: number,
): { message: string; smoldering: boolean } {
  const advantage = has(sheet, /\bWhenever you Invoke Chaos, roll with advantage\b/)
  const twice = has(
    sheet,
    /\bWhenever you Invoke Chaos, you may roll twice and cause both effects\b/,
  )
  const d20 = () => Math.floor(rng() * 20) + 1
  const once = () => {
    const a = d20()
    return advantage ? Math.max(a, d20()) : a
  }
  const rolls = picked ? [picked] : twice ? [once(), once()] : [once()]
  const out = rolls.map((r) => applyChaos(sheet, level, r, rng))
  const how = picked ? '' : ` (d20${advantage ? ' with advantage' : ''}${twice ? ', twice' : ''})`
  return {
    message: `Invoke Chaos${how}: ${out.map((o) => o.message).join(' Then ')}`,
    smoldering: out.some((o) => o.smoldering),
  }
}

/** The Control Table picks made since Initiative; all four made, they reset. */
export function controlChosen(sheet: NimbleSheet): string[] {
  return CONTROL_TABLE.filter((o) => used(sheet, `Control~${o.key}@encounter`)).map((o) => o.key)
}

/** Demand Control with `key`; `affliction` picks Charged, Smoldering or Slowed. */
export function demandControl(
  sheet: NimbleSheet,
  key: string,
  affliction: 'Charged' | 'Smoldering' | 'Slowed' = 'Smoldering',
): { message: string; smoldering: boolean; hampered: boolean } {
  const option = CONTROL_TABLE.find((o) => o.key === key)
  if (!option) return { message: '', smoldering: false, hampered: false }
  mark(sheet, `Control~${key}@encounter`)
  if (controlChosen(sheet).length >= CONTROL_TABLE.length)
    for (const o of CONTROL_TABLE) mark(sheet, `Control~${o.key}@encounter`, 0)
  const twice = has(
    sheet,
    /\bWhenever you Demand Control, you may choose to trigger the selected option twice\b/,
  )
    ? ' Supreme Control: you may trigger it twice.'
    : ''
  const all = key === 'lose'
  if (key === 'insist' || all) mark(sheet, INSIST)
  const afflicts = key === 'affliction' || all
  const self = afflicts && affliction === 'Charged'
  if (self && !all) addCondition(sheet, 'Charged')
  const parts = [
    `Demand Control: ${option.name}. ${option.text}`,
    key === 'insist' || all
      ? 'Your next cantrip is free, ignores all disadvantage and can’t miss.'
      : '',
    key === 'affliction' ? `${affliction}${self ? ' (on you)' : ' on the target'}.` : '',
    all ? 'The GM chooses the condition and the creatures.' : '',
  ]
  return {
    message: `${parts.filter(Boolean).join(' ')}${twice}`,
    smoldering: key === 'affliction' && affliction === 'Smoldering',
    hampered: key === 'affliction' && affliction === 'Slowed',
  }
}

// --- Oathsworn -------------------------------------------------------------------

const MANDATE =
  /\bThe first time each round you are attacked while you already have Judgment Dice, select an ally within your aura to roll one\b/
const MANDATE_KEY = 'Shining Mandate@round'

/** Shining Mandate: the Judgment Die an ally rolls, and why it can't be given now. */
export function shiningMandate(
  sheet: NimbleSheet,
  level: number,
): { die: number; why: string } | null {
  if (!has(sheet, MANDATE)) return null
  const die = sheetResource(sheet, level)?.die ?? 6
  const why = !sheet.resource.rolls.length
    ? 'Hold Judgment Dice first'
    : sheet.inEncounter && used(sheet, MANDATE_KEY)
      ? 'Used this round'
      : ''
  return { die, why }
}

/**
 * Gives the Judgment Die: to a seated `ally`, whose sheet rolls it on their next attack
 * (`hero_effects`), else rolled here for the table.
 */
export function giveShiningMandate(
  sheet: NimbleSheet,
  level: number,
  rng: () => number = Math.random,
  ally = '',
): string {
  const m = shiningMandate(sheet, level)
  if (!m || m.why) return `Shining Mandate: ${m?.why.toLowerCase() ?? 'not yours'}.`
  mark(sheet, MANDATE_KEY)
  if (ally)
    return `Shining Mandate: ${ally} adds a d${m.die} Judgment Die to their next attack (on their sheet).`
  if (sheet.ownDice) return `Shining Mandate: roll a d${m.die} for your ally.`
  return `Shining Mandate: rolled ${Math.floor(rng() * m.die) + 1} (d${m.die}).`
}

// --- Shepherd ----------------------------------------------------------------------

export const VORTEX = 'Vengeful Spirit~rounds@encounter'
const VORTEX_PULSE = 'Vengeful Spirit~pulse@turn'

/** Vengeful Spirit: the spirit becomes a vortex for as many rounds as it had heals left. */
export function vengefulSpirit(sheet: NimbleSheet, level: number): string {
  const spirit = sheet.summons.find((x) => x.def === 'lifebinding-spirit')
  if (!spirit) return ' You have no Lifebinding Spirit to sacrifice.'
  const rounds = spirit.charges ?? 0
  const die = spiritDie(sheet, level, spirit.tier)
  sheet.summons = sheet.summons.filter((x) => x.id !== spirit.id)
  sheet.uses[VORTEX] = { used: rounds, max: die }
  return ` ${spirit.name} becomes a radiant vortex for ${rounds} round${rounds === 1 ? '' : 's'}: at the end of each of your turns it damages all enemies within 3 spaces, ignoring armor and cover.`
}

/** The vortex's damage at the end of your turn: the spirit's attack (its dice + WIL), ignoring armor. */
export function vortexWhy(sheet: NimbleSheet): string | null {
  const left = used(sheet, VORTEX)
  if (!left) return null
  return used(sheet, VORTEX_PULSE) ? 'Done this turn' : ''
}

export function vortexPulse(
  sheet: NimbleSheet,
  level: number,
  rng: () => number = Math.random,
): string {
  const left = used(sheet, VORTEX)
  if (!left) return ''
  const die = sheet.uses[VORTEX]?.max ?? 6
  const stats = summonStats(sheet, level, summonById('lifebinding-spirit')!)
  mark(sheet, VORTEX_PULSE)
  sheet.uses[VORTEX] = { used: left - 1, max: die }
  const dice = `${stats.diceMult}d${die}+${Math.max(0, sheet.stats.WIL)}`
  const rest =
    left - 1 ? ` ${left - 1} round${left - 1 === 1 ? '' : 's'} left.` : ' The vortex fades.'
  if (sheet.ownDice)
    return `Vengeful Spirit: roll ${dice} radiant against every enemy within 3 spaces, ignoring armor.${rest}`
  const expr = parseDice(dice)
  const total = expr ? rollDice(expr, rng).total : 0
  return `Vengeful Spirit: ${total} radiant to every enemy within 3 spaces, ignoring armor and cover (${dice}).${rest}`
}

// --- Songweaver ----------------------------------------------------------------------

/** This turn's Vicious Mockery hit: its die (OWN_MOCKERY when the player rolled it), 0 for none. */
export const MOCKERY_ROLL = 'Mockery~roll@turn'
export const OWN_MOCKERY = 99

const RHAPSODY =
  /\bWhen you roll 4 or more on your Vicious Mockery, you may spend a Songweaver’s Inspiration charge\b/
const FIGHT_PICKER =
  /\bWhen an enemy is damaged by your Vicious Mockery, you may have one of your allies Taunt them\b/

/** Why Rhapsody of the Normal can't suppress the target now ('' when it can); null when not known. */
export function rhapsodyWhy(sheet: NimbleSheet, inspirationLeft: number): string | null {
  if (!has(sheet, RHAPSODY)) return null
  const roll = used(sheet, MOCKERY_ROLL)
  if (!roll) return 'Hit with Vicious Mockery first'
  if (roll < 4) return 'Needs a 4+ on the Mockery die'
  return inspirationLeft < 1 ? 'No Inspiration left' : ''
}

export function fightPickerWhy(sheet: NimbleSheet): string | null {
  if (!has(sheet, FIGHT_PICKER)) return null
  if (!used(sheet, MOCKERY_ROLL)) return 'Damage with Vicious Mockery first'
  return sheet.inEncounter && used(sheet, 'Fight Picker~used@turn') ? 'Used this turn' : ''
}

const STOMPY = /\bSummon a huge hill giant for 1 round\b/

/** Stompy's Stomp: a DC 10 Influence check; he deals LVL + the check to everything in his path. */
export function stompy(sheet: NimbleSheet, level: number, rng: () => number = Math.random): string {
  if (!has(sheet, STOMPY)) return ''
  const skill = sheet.skills.find((k) => k.name === 'Influence')
  const bonus = skill ? Math.min(12, sheet.stats[skill.stat] + skill.points) : 0
  if (sheet.ownDice)
    return ` Stompy's Stomp: roll Influence (d20${bonus < 0 ? '' : '+'}${bonus}) against DC 10: on a success he moves 6 spaces your way, on a failure toward YOU; everything in his path takes ${level} + the check. Any creature within 6 spaces of him may Stomp instead of attacking this round.`
  const d20 = Math.floor(rng() * 20) + 1
  const check = d20 + bonus
  const way =
    check >= 10
      ? 'he moves 6 spaces in the direction you choose'
      : 'he moves toward YOU (“YOU NOT FRIEND!”)'
  return ` Stompy's Stomp: Influence ${check} (d20 ${d20} ${bonus < 0 ? '−' : '+'} ${Math.abs(bonus)}) vs DC 10: ${way}, dealing ${level + check} damage to everything in his path. Any creature within 6 spaces of him may Stomp instead of attacking this round.`
}

// --- Stormshifter ----------------------------------------------------------------------

const BOONS = [
  'Beast of the Sea',
  'Climber',
  'Earthwalker',
  'Fleet Footed',
  'Keen Senses',
  'Leader of the Pack',
  'Phasebeast',
  'Prehensile Tail',
  'Winged',
]

/** The Direbeast form the hero is in (Beast of the Pack, Beast of Nightmares…), if any. */
export function direbeastForm(sheet: NimbleSheet) {
  return sheet.effects.find((e) => effectDef(e.source)?.form?.requires === 'Direbeast Form')
}

/** Chimeric Boons the hero knows. */
export function knownBoons(sheet: NimbleSheet): string[] {
  return BOONS.filter((b) => named(sheet, b))
}

/** Puts a known Chimeric Boon on the current Direbeast form (once per shift). */
export function takeBoon(sheet: NimbleSheet, boon: string): string {
  const form = direbeastForm(sheet)
  if (!form) return 'Chimeric Boon: shift into a Direbeast form first.'
  form.boon = boon
  sheet.effects = [...sheet.effects]
  const text = sheet.abilities.find((a) => abilityBaseName(a.name) === boon)?.desc ?? ''
  return `Chimeric Boon: your ${form.source} takes ${boon}. ${text}`
}

export const THUNDERFANG_STACKS = 'Thunderfang~stacks@encounter'

/** Beast of the Pack: a kill adds a cumulative +1d4 lightning to Thunderfang until combat ends. */
export function thunderfangKill(sheet: NimbleSheet): string {
  const stacks = used(sheet, THUNDERFANG_STACKS) + 1
  mark(sheet, THUNDERFANG_STACKS, stacks)
  return `Thunderfang: a kill: +${stacks}d4 lightning until combat ends.`
}

/** Stormborn (2): a Beastshift charge spent makes the next Wind spell deal its max. */
export const STORM_MAX = 'Stormborn~max@encounter'

// --- Zephyr ----------------------------------------------------------------------------

export const WINDSTEP_PASSED = 'Windstep~passed@turn'
const SHARE_MY_PAIN = /\bYour Swiftstrike can also target a 2nd creature within Reach 2\b/
const ECHOED_AGONY = /\bYour Swiftstrike can also target a 3rd creature within Reach 4\b/
const BLAZING = /\bGain \+2 speed while using Windstep\b/

/** A maneuver used from Burst of Speed: what it does past the Defend or attack it pays for. */
export function maneuver(sheet: NimbleSheet, name: string): string {
  if (name === 'Slipstream') {
    mark(sheet, SLIPSTREAM)
    return ' You Defend, and the attack misses.'
  }
  if (name === 'Whirling Defense') {
    mark(sheet, WHIRLING)
    return ' Your armor applies to every attack against you this round.'
  }
  if (name === 'Windstep') {
    const blazing = has(sheet, BLAZING) ? 2 : 0
    if (blazing) mark(sheet, WINDSTEP_PASSED)
    return ` ${moveSpaces(sheet, nimbleSpeed(sheet) + blazing)}${blazing ? ' Blazing Speed: +2 speed; enemies you passed through burn when you stop.' : ''}`
  }
  if (name === 'Swiftstrike') {
    const more = [
      has(sheet, SHARE_MY_PAIN) ? 'a 2nd creature within Reach 2' : '',
      has(sheet, ECHOED_AGONY) ? 'a 3rd within Reach 4' : '',
    ].filter(Boolean)
    return more.length ? ` It also hits ${more.join(' and ')} for the same damage.` : ''
  }
  return ''
}

/** Swiftstrike's extra targets (Share My Pain, Echoed Agony), said with the hit's damage. */
export function swiftstrikeAlso(sheet: NimbleSheet): string {
  const two = has(sheet, SHARE_MY_PAIN)
  const three = has(sheet, ECHOED_AGONY)
  if (!two && !three) return ''
  return `${three ? 'Share My Pain and Echoed Agony: a 2nd and a 3rd creature take' : 'Share My Pain: a 2nd creature takes'} the same`
}

/**
 * Blazing Speed: the burn when Windstep ends, STR+DEX fire (double on a Smoldering enemy), doubled
 * again by Burning Soul (Heroes p. 71).
 */
export function blazingBurn(sheet: NimbleSheet, smoldering: boolean): string {
  mark(sheet, WINDSTEP_PASSED, 0)
  const n = (sheet.stats.STR + sheet.stats.DEX) * (has(sheet, BURNING_SOUL) ? 2 : 1)
  return smoldering
    ? `Blazing Speed: Smoldering enemies you passed through take ${2 * n} fire (doubled), ending Smoldering; others take ${n}.`
    : `Blazing Speed: enemies you passed through take ${n} fire.`
}

/** Blur: when you Defend, first move up to half your speed away. */
export function blur(sheet: NimbleSheet): string {
  const half = Math.floor(nimbleSpeed(sheet) / 2)
  return ` ${moveSpaces(sheet, half)} If you are now out of range or behind full cover, mark it: you take no damage.`
}

export function blurDodge(sheet: NimbleSheet): string {
  mark(sheet, BLUR_DODGE)
  return 'Blur: out of range: the next hit deals you no damage.'
}
