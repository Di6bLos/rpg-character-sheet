import { spellByName } from '~/data/nimble/spells'
import type { ConditionEnd, NimbleSheet, NimbleStat } from '~/types/sheets'
import { abilityBaseName } from '~/utils/nimbleClassRules'
import { swiftFeet, wearsBodyArmor } from '~/utils/nimbleWornArmor'
import { allyArmor, allySpeed } from '~/utils/nimbleAllyEffects'

export const SPELL_STATUSES = [
  {
    name: 'Smoldering',
    desc: 'Does nothing on its own; some spells and abilities do more against Smoldering creatures. Ends when combat does.',
  },
  {
    name: 'Charged',
    desc: 'From taking lightning damage, for 1 minute; some spells (Overload) need it. Ends when combat does.',
  },
  {
    name: 'Electrocharge',
    desc: 'From the Electrocharge spell: Charged, +1 max action, +5 armor, 2× speed and advantage on DEX saves while its caster concentrates. Ends when combat does.',
  },
  {
    name: 'Flying',
    desc: 'A flying speed: 12 from Fly or Boisterous Winds, your speed otherwise.',
  },
  {
    name: 'True Strike',
    desc: 'From True Strike: advantage on your next attack. Ends at the end of your next turn.',
  },
  {
    name: 'Warded',
    desc: 'From Warding Bond: you take half damage from attacks and your warder takes the other half. Damage on your HP bar and from the GM is halved while it is on. Ends when combat does.',
  },
  {
    name: 'Distracted',
    desc: 'Adjacent to or Taunted by an enemy’s ally, or can’t see them. Ends when combat does.',
  },
  { name: 'Stunned', desc: 'Incapacitated: can’t do anything.' },
  { name: 'Paralyzed', desc: 'Incapacitated: can’t do anything.' },
  { name: 'Unconscious', desc: 'Incapacitated: can’t do anything.' },
  {
    name: 'Helped',
    desc: 'An ally used Help: advantage on your next roll. Your next attack or skill check uses it. Ends at the end of your next turn.',
  },
]

export const CONDITION_ENDS: Partial<Record<string, ConditionEnd>> = {
  Dazed: 'turnStart',
  Slowed: 'turnEnd',
  Taunted: 'turnEnd',
  Smoldering: 'encounter',
  Charged: 'encounter',
  Electrocharge: 'encounter',
  Distracted: 'encounter',
  Helped: 'turnEnd',
  'True Strike': 'turnEnd',
  Warded: 'encounter',
}

export const END_LABELS: Record<ConditionEnd | 'manual', string> = {
  turnStart: 'at the start of your next turn',
  turnEnd: 'at the end of your next turn',
  round: 'at the next round',
  encounter: 'when combat ends',
  manual: 'when you remove it',
}

export const INCAPACITATED = ['Incapacitated', 'Petrified', 'Stunned', 'Paralyzed', 'Unconscious']
const ATTACK_DISADVANTAGE = ['Blinded', 'Prone', 'Poisoned']

/** Conditions whose attack disadvantage depends on the target; the player says when they apply. */
export const SITUATIONAL = [
  { name: 'Taunted', when: 'not your taunter', hint: 'disadvantage except vs. your taunter' },
  { name: 'Frightened', when: 'source nearby', hint: 'disadvantage near its source' },
]

/** A status whose numbers come from another spell's text (Flying set by hand: Fly). */
const STATUS_SPELL: Partial<Record<string, string>> = { Flying: 'Fly' }
const ARMOR_PLUS = /\+(\d+) armor\b/
const LVL_ARMOR = /\bLVL Armor\b/
const MAX_ACTIONS = /\+(\d+) max actions?\b/
const BLINDSIGHT_RAGING = /\bBlindsight \d+ while Raging: you ignore the Blinded condition\b/
/** Direbeast forms' own speed: Beast of the Pack +DEX, Beast of Nightmares 2. */
const FORM_SPEED: Partial<Record<string, (sheet: NimbleSheet) => { plus?: number; set?: number }>> =
  {
    'Beast of the Pack': (sheet) => ({ plus: Math.max(0, sheet.stats.DEX) }),
    'Beast of Nightmares': () => ({ set: 2 }),
  }
const RAGE_SPEED = /\bWhile Raging, gain \+(\d+) speed\b/
const SPEED_TIMES = /\b(\d+)× speed\b/
const FLY_SPEED = /\bfly(?:ing)? speed of (\d+)\b/
const CAN_FLY = /\byou can fly\b/
const SAVE_ADVANTAGE = /\badvantage on (STR|DEX|INT|WIL) saves\b/

/** The status a spell gives the creature it touches (Electrocharge, Fly → Flying), or ''. */
export function statusFromSpell(spell: string): string {
  if (SPELL_STATUSES.some((s) => s.name === spell)) return spell
  return Object.entries(STATUS_SPELL).find(([, from]) => from === spell)?.[0] ?? ''
}

export interface StatusStats {
  armor: number
  actions: number
  speedTimes: number
  /** Fly speed: spaces, 'speed' (equal to your speed) or null. */
  fly: number | 'speed' | null
  saveAdvantage: NimbleStat[]
  /** "Electrocharge +5", for the tiles' tooltips. */
  armorNotes: string[]
  /** "2× (Electrocharge)". */
  speedNotes: string[]
  /** Spaces added to speed (Fleet Footed). */
  speedPlus: number
}

/** What each Chimeric Boon on a Direbeast form adds to the hero's numbers (Heroes p. 51). */
const BOON_STATS: Record<string, { armor?: number; speed?: number; fly?: boolean }> = {
  Earthwalker: { armor: 2 },
  'Fleet Footed': { speed: 2 },
  Winged: { fly: true },
}

/**
 * What the hero's active spell statuses change, read from the spell that caused each
 * one (its effect's source, or the spell of the same name): Electrocharge's armor,
 * max action, speed and DEX saves, Dragonform's LVL Armor and fly speed, Flying.
 */
export function statusStats(
  sheet: Pick<NimbleSheet, 'conditions' | 'effects' | 'allyEffects'>,
  level = 0,
): StatusStats {
  const out: StatusStats = {
    armor: 0,
    actions: 0,
    speedTimes: 1,
    fly: null,
    saveAdvantage: [],
    armorNotes: [],
    speedNotes: [],
    speedPlus: 0,
  }
  for (const e of sheet.effects) {
    const boon = e.boon ? BOON_STATS[e.boon] : undefined
    if (!boon) continue
    if (boon.armor) {
      out.armor += boon.armor
      out.armorNotes.push(`${e.boon} +${boon.armor}`)
    }
    if (boon.speed) {
      out.speedPlus += boon.speed
      out.speedNotes.push(`+${boon.speed} (${e.boon})`)
    }
    if (boon.fly && out.fly === null) out.fly = 'speed'
  }
  for (const c of sheet.conditions) {
    const source = sheet.effects.find((e) => e.condition === c)?.source ?? STATUS_SPELL[c] ?? c
    const text = spellByName(source)?.desc.split(/\bUpcast:/)[0] ?? ''
    const armor = LVL_ARMOR.test(text) ? level : Number(ARMOR_PLUS.exec(text)?.[1] ?? 0)
    if (armor) {
      out.armor += armor
      out.armorNotes.push(`${source} +${armor}`)
    }
    out.actions += Number(MAX_ACTIONS.exec(text)?.[1] ?? 0)
    const times = Number(SPEED_TIMES.exec(text)?.[1] ?? 1)
    if (times !== 1) {
      out.speedTimes *= times
      out.speedNotes.push(`${times}× (${source})`)
    }
    const fly = FLY_SPEED.exec(text)?.[1]
    if (fly) out.fly = Math.max(typeof out.fly === 'number' ? out.fly : 0, Number(fly))
    else if ((c === 'Flying' || CAN_FLY.test(text)) && out.fly === null) out.fly = 'speed'
    const save = SAVE_ADVANTAGE.exec(text)?.[1] as NimbleStat | undefined
    if (save && !out.saveAdvantage.includes(save)) out.saveAdvantage.push(save)
  }
  const wall = allyArmor(sheet)
  if (wall.armor) {
    out.armor += wall.armor
    out.armorNotes.push(wall.note)
  }
  const move = allySpeed(sheet)
  if (move.plus) {
    out.speedPlus += move.plus
    out.speedNotes.push(move.note)
  }
  if (move.fly && out.fly === null) out.fly = 'speed'
  return out
}

/**
 * A hero's armor as the party and GM see it (roster, cards, hero stats): the saved
 * base plus their spell statuses' armor (Electrocharge, Dragonform) and an ally's Shield Wall.
 */
export function heroArmor(
  ac: number | undefined,
  conditions: string[] = [],
  level: number | null = 0,
  allyEffects: NimbleSheet['allyEffects'] = [],
): number | undefined {
  return ac === undefined
    ? undefined
    : ac + statusStats({ conditions, effects: [], allyEffects }, level ?? 0).armor
}

export interface ConditionMods {
  disadvantage: number
  /** The advantage counted against `disadvantage` (Invisible, Helped, True Strike, Condemned, the GM's). */
  advantage: number
  /** Conditions behind `disadvantage`, by name ("Invisible (advantage)" counts against it). */
  reasons: string[]
  notes: string[]
  hints: string[]
  incapacitated: string
  speed: number | null
  speedNote: string
}

/** Odds the attack takes from outside the hero: the GM's calls, the target's cover, Condemn. */
export interface AttackOdds {
  /** Disadvantage the GM calls for. */
  disadvantage?: number
  /** Advantage the GM calls for. */
  advantage?: number
  /** The target is behind cover: +1 disadvantage. */
  covered?: boolean
  /** Condemn: advantage on the next attack against the target. */
  condemned?: number
  /** The target is Restrained (or Grappled): attacks against it have advantage (Core p. 11). */
  restrained?: boolean
}

export function conditionMods(
  sheet: NimbleSheet,
  applies: string[] = [],
  odds: AttackOdds = {},
): ConditionMods {
  const called = odds.disadvantage ?? 0
  const cover = odds.covered ? 1 : 0
  const granted = odds.advantage ?? 0
  const targetAdvantage = (odds.condemned ?? 0) + (odds.restrained ? 1 : 0)
  const has = (name: string) => sheet.conditions.includes(name)
  const present = SITUATIONAL.filter((s) => has(s.name))
  const helped = has('Helped') ? 1 : 0
  const strike = has('True Strike') ? 1 : 0
  const condemnAdvantage = odds.condemned ?? 0
  const condemned = [
    ...(condemnAdvantage > 1
      ? [`Condemned (${condemnAdvantage}× advantage)`]
      : condemnAdvantage
        ? ['Condemned (advantage)']
        : []),
    ...(odds.restrained ? ['Target Restrained (advantage)'] : []),
  ]
  const blindsight =
    !!sheet.resource?.active &&
    sheet.abilities.some((a) => BLINDSIGHT_RAGING.test(a.desc)) &&
    has('Blinded')
  const against = [
    ...ATTACK_DISADVANTAGE.filter((c) => has(c) && !(blindsight && c === 'Blinded')),
    ...present.filter((s) => applies.includes(s.name)).map((s) => s.name),
  ]
  const notes = [
    against.length ? `+${against.length} disadvantage: ${against.join(', ')}` : '',
    has('Invisible') ? 'Advantage: Invisible' : '',
    blindsight ? 'Blindsight 2 while Raging: Blinded ignored within 2 spaces' : '',
    helped ? 'Advantage: Helped' : '',
    strike ? 'Advantage: True Strike' : '',
  ].filter(Boolean)
  const disadvantage =
    against.length +
    called +
    cover -
    (has('Invisible') ? 1 : 0) -
    helped -
    strike -
    targetAdvantage -
    granted
  const reasons = [
    ...against,
    ...(has('Invisible') ? ['Invisible (advantage)'] : []),
    ...(helped ? ['Helped (advantage)'] : []),
    ...(strike ? ['True Strike (advantage)'] : []),
    ...condemned,
    ...(cover ? ['Covered'] : []),
    ...(called ? [called > 1 ? `Disadvantage (${called})` : 'Disadvantage'] : []),
    ...(granted ? [granted > 1 ? `Advantage (${granted})` : 'Advantage'] : []),
  ]
  const hints = present.filter((s) => !applies.includes(s.name)).map((s) => `${s.name}: ${s.hint}`)
  const stats = statusStats(sheet)
  const raging = sheet.resource?.active
    ? sheet.abilities.map((a) => RAGE_SPEED.exec(a.desc)).find(Boolean)
    : null
  const rageBonus = Number(raging?.[1] ?? 0)
  const form = sheet.effects.find((e) => FORM_SPEED[e.source])
  const formSpeed = form ? FORM_SPEED[form.source]!(sheet) : null
  const armored = wearsBodyArmor(sheet) ? swiftFeet(sheet, 0).speed : 0
  const bonus = rageBonus + (formSpeed?.plus ?? 0) + stats.speedPlus - armored
  const walk = formSpeed?.set ?? Number.parseInt(sheet.speed, 10) + bonus
  const base = Number.isFinite(walk) ? walk * stats.speedTimes : walk
  let speed: number | null =
    (stats.speedTimes !== 1 || bonus || formSpeed) && Number.isFinite(base) ? base : null
  let speedNote = [
    rageBonus ? `+${rageBonus} while Raging` : '',
    formSpeed ? `${form!.source}: ${formSpeed.set ?? `+${formSpeed.plus}`}` : '',
    armored ? `−${armored} Swift Feet (wearing armor)` : '',
    ...stats.speedNotes,
  ]
    .filter(Boolean)
    .join(' · ')
  if (has('Grappled') || has('Restrained')) {
    speed = 0
    speedNote = has('Grappled') ? 'Grappled: can’t move' : 'Restrained: can’t move'
  } else if (has('Slowed') && Number.isFinite(base)) {
    speed = Math.floor(base / 2)
    speedNote = [speedNote, 'Slowed: halved'].filter(Boolean).join(' · ')
  }
  if (stats.fly !== null)
    speedNote = [speedNote, `Fly ${stats.fly === 'speed' ? 'at your speed' : stats.fly}`]
      .filter(Boolean)
      .join(' · ')
  // Frightened (Core p. 6): speed halved when moving closer to the source of fear.
  if (has('Frightened') && !has('Grappled') && !has('Restrained'))
    speedNote = [speedNote, 'Frightened: halved toward the source of fear']
      .filter(Boolean)
      .join(' · ')
  if (has('Prone'))
    speedNote = [speedNote, 'Prone: moving costs double; standing costs 3']
      .filter(Boolean)
      .join(' · ')
  const incapacitated = INCAPACITATED.find(has) ?? ''
  const advantage = (has('Invisible') ? 1 : 0) + helped + strike + targetAdvantage + granted
  return { disadvantage, advantage, reasons, notes, hints, incapacitated, speed, speedNote }
}

/** An attack's net odds as the attack cards show them: "+2 disadvantage", "+1 advantage" or ''. */
export function oddsLabel(rushed: number, advantage: number): string {
  return rushed ? `+${rushed} disadvantage` : advantage ? `+${advantage} advantage` : ''
}

export function oddsReasons(rushed: number, cond: ConditionMods, extra = ''): string {
  return [rushed ? (rushed > 1 ? `Rushed (${rushed})` : 'Rushed') : '', ...cond.reasons, extra]
    .filter(Boolean)
    .join(', ')
}

export function setConditionEnd(sheet: NimbleSheet, name: string, end: ConditionEnd | 'manual') {
  const ends = { ...sheet.conditionEnds }
  if (end === 'manual') delete ends[name]
  else ends[name] = end
  sheet.conditionEnds = ends
  // Set during the hero's own turn, "the end of your next turn" skips this turn's end.
  const held = (sheet.conditionHold ?? []).filter((n) => n !== name)
  if (end === 'turnEnd' && sheet.turnActive) held.push(name)
  sheet.conditionHold = held
}

const GAINS_CONDITION = /\bgains the (\w+) condition\b/g

const AIRSHIFT = /\bYou cannot be Grappled while conscious\b/

/**
 * Why the hero can't gain `name` now, or '': Airshift (Zephyr, Heroes p. 70) bars Grappled
 * while conscious.
 */
export function conditionBarred(sheet: NimbleSheet, name: string): string {
  if (name === 'Grappled' && sheet.hp > 0 && sheet.abilities.some((a) => AIRSHIFT.test(a.desc)))
    return 'Airshift: you can’t be Grappled while conscious'
  return ''
}

/**
 * The GM's picker for another hero, from their roster summary: the conditions they can't gain
 * now, each with why. `gm_set_hero_condition` refuses the same.
 */
export function heroConditionsBarred(abilityNames: string[], hp: number): Record<string, string> {
  if (hp > 0 && abilityNames.some((n) => abilityBaseName(n) === 'Airshift'))
    return { Grappled: 'Airshift: can’t be Grappled while conscious' }
  return {}
}

export function addCondition(sheet: NimbleSheet, name: string) {
  if (sheet.conditions.includes(name)) return
  sheet.conditions = [...sheet.conditions, name]
  const end = CONDITION_ENDS[name]
  if (end) setConditionEnd(sheet, name, end)
  // A spell status brings the conditions its spell gives (Electrocharge: Charged), which
  // end on their own (Overload spends Charged; the armor and action stay).
  if (!statusFromSpell(STATUS_SPELL[name] ?? name)) return
  const text = spellByName(STATUS_SPELL[name] ?? name)?.desc ?? ''
  for (const m of text.matchAll(GAINS_CONDITION)) if (m[1] !== name) addCondition(sheet, m[1]!)
}

export function removeCondition(sheet: NimbleSheet, name: string) {
  sheet.conditions = sheet.conditions.filter((c) => c !== name)
  setConditionEnd(sheet, name, 'manual')
}

export function clearConditionsAt(sheet: NimbleSheet, when: ConditionEnd): string {
  const held = when === 'turnEnd' ? new Set(sheet.conditionHold ?? []) : new Set<string>()
  if (held.size) sheet.conditionHold = []
  const ending = Object.entries(sheet.conditionEnds ?? {})
    .filter(([name, end]) => end === when && sheet.conditions.includes(name) && !held.has(name))
    .map(([name]) => name)
  for (const name of ending) removeCondition(sheet, name)
  return ending.length ? ` No longer ${ending.join(' or ')}.` : ''
}

/** Warding Bond: a Warded hero takes half of an attack's damage; the warder takes the rest. */
export function wardedDamage(sheet: NimbleSheet, amount: number): { taken: number; note: string } {
  if (!sheet.conditions.includes('Warded')) return { taken: amount, note: '' }
  const taken = Math.floor(amount / 2)
  return { taken, note: ` Warded: you take ${taken}, your warder ${amount - taken}.` }
}

/** An attack spends Helped and True Strike, the advantage they gave it. */
export function spendHelp(sheet: NimbleSheet): string {
  const spent = ['Helped', 'True Strike'].filter((c) => sheet.conditions.includes(c))
  for (const c of spent) removeCondition(sheet, c)
  return spent.map((c) => (c === 'Helped' ? ' Help used.' : ' True Strike used.')).join('')
}

export function dazedAtTurnStart(sheet: NimbleSheet): string {
  if (!sheet.conditions.includes('Dazed')) return ''
  sheet.actionsSpent += 1
  return ' Dazed: you lose 1 action.'
}
