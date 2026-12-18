/** Dice rules shared by the character sheets. `rng` is injectable for tests. */
export type Rng = () => number

export interface DiceExpr {
  count: number
  sides: number
  mod: number
}

const EXPR = /^\s*(\d+)\s*d\s*(\d+)\s*([+-]\s*\d+)?\s*$/i

export function parseDice(expr: string): DiceExpr | null {
  const m = EXPR.exec(expr)
  if (!m) return null
  const count = Number(m[1])
  const sides = Number(m[2])
  if (count < 1 || count > 100 || sides < 2 || sides > 1000) return null
  return { count, sides, mod: m[3] ? Number(m[3].replace(/\s+/g, '')) : 0 }
}

/**
 * The first dice expression in free text ("Stab. 1d6+2 (or Shoot, Range 8)." → 1d6+2),
 * for a stat block's Roll button. `text` is the expression as written, tidied.
 */
export function findDice(text: string): { text: string; dice: DiceExpr } | null {
  const m = /(\d+)\s*d\s*(\d+)(?:\s*([+\-\u2212])\s*(\d+)(?!\d|\s*d\s*\d))?/i.exec(text)
  if (!m) return null
  const op = m[3] === '\u2212' ? '-' : m[3]
  const expr = `${m[1]}d${m[2]}${op ? `${op}${m[4]}` : ''}`
  const dice = parseDice(expr)
  return dice ? { text: expr, dice } : null
}

let detailed = 0

/**
 * Manual dice for rules that roll inside (a PF2e ability's check and damage, a spell's attack,
 * damage and healing): while `withTypedDice` runs, every die comes from the player's values in
 * order instead of the rng. When they run out, the roll asking stops the run with `NeedDice`
 * (how many of which die, all of a roll at once), so the caller can ask for them and run again
 * from the start with more.
 */
let typed: { values: number[]; used: number } | null = null

export class NeedDice extends Error {
  constructor(
    public count: number,
    public sides: number,
  ) {
    super(`Needs ${count}d${sides}`)
  }
}

/**
 * Runs `fn` with the player's dice. Returns its result, or what it still needs; throws on dice
 * left over (more typed than the rules rolled) or out of range for their die.
 */
export function withTypedDice<T>(
  values: number[],
  fn: () => T,
): { done: true; result: T } | { done: false; need: { count: number; sides: number } } {
  const before = typed
  typed = { values, used: 0 }
  try {
    const result = fn()
    const extra = values.length - typed.used
    if (extra > 0) throw new RangeError(`${extra} more ${extra === 1 ? 'die' : 'dice'} than rolled`)
    return { done: true, result }
  } catch (e) {
    if (e instanceof NeedDice) return { done: false, need: { count: e.count, sides: e.sides } }
    throw e
  } finally {
    typed = before
  }
}

/** The next typed die for a die of `sides`; out of range is the player's mistake. */
function typedDie(sides: number, count = 1): number {
  const t = typed!
  if (t.values.length - t.used < count) throw new NeedDice(count, sides)
  const v = t.values[t.used++]!
  if (!Number.isInteger(v) || v < 1 || v > sides)
    throw new RangeError(`${v} isn’t a d${sides} roll (1–${sides})`)
  return v
}

/**
 * Every die a roll threw, for an ally's reroll (Songweaver's Inspiration): the first Nimble
 * attack or d20 check's own dice (`main`, with which were dropped and the Primary), a crit's
 * explosions, and every other die in order (`rest`: riders, Fury, bonus dice).
 */
export interface DiceRecord {
  main: number[] | null
  sides: number
  dropped: number[]
  primary: number
  explosions: number[]
  rest: { sides: number; value: number }[]
}

interface DiceSession {
  lead: boolean
  phase: 'main' | 'rest'
  record: DiceRecord
  replay: DiceRecord | null
  restAt: number
  explodeAt: number
}

let session: DiceSession | null = null

const emptyRecord = (): DiceRecord => ({
  main: null,
  sides: 0,
  dropped: [],
  primary: -1,
  explosions: [],
  rest: [],
})

function runSession(replay: DiceRecord | null, run: () => void): DiceRecord {
  const before = session
  const now: DiceSession = {
    lead: false,
    phase: 'rest',
    record: emptyRecord(),
    replay,
    restAt: 0,
    explodeAt: 0,
  }
  session = now
  try {
    run()
  } finally {
    session = before
  }
  return now.record
}

/** Runs a roll and keeps every die it threw, so an ally's reroll can play it again. */
export function recordDice(run: () => void): DiceRecord {
  return runSession(null, run)
}

/**
 * Plays a roll again with `plan`'s dice: the main dice as given (one of them rerolled), the
 * crit's explosions and other dice as before while they still fit, fresh ones after that.
 */
export function replayDice(plan: DiceRecord, run: () => void): DiceRecord {
  return runSession(plan, run)
}

/** The roll's own dice (a Nimble attack's, a check's d20s): the first in a recorded roll is kept. */
export function leadDice(count: number, sides: number, rng: Rng = Math.random): number[] {
  const s = session
  const lead = !!s && !s.lead
  if (s && lead) {
    s.lead = true
    s.phase = 'main'
  }
  try {
    const planned = lead ? s!.replay?.main : null
    const dice = Array.from({ length: count }, (_, i) =>
      planned && planned[i] !== undefined && s!.replay!.sides === sides
        ? planned[i]!
        : rollDie(sides, rng),
    )
    if (s && lead) s.record = { ...s.record, main: dice, sides }
    return dice
  } finally {
    if (s && lead) s.phase = 'rest'
  }
}

/** Marks which of the lead dice were dropped and which is the Primary. */
export function leadShape(dropped: number[], primary: number): void {
  if (session?.record.main) {
    session.record.dropped = dropped
    session.record.primary = primary
  }
}

/** A crit's explosion: as before on a replay while they last, recorded either way. */
export function explosionDie(sides: number, rng: Rng = Math.random): number {
  const s = session
  const planned = s?.replay?.explosions[s.explodeAt]
  if (s) s.phase = 'main'
  try {
    const value =
      planned !== undefined && s?.replay?.sides === sides
        ? (s.explodeAt++, planned)
        : rollDie(sides, rng)
    if (s && s.record.main) s.record.explosions.push(value)
    return value
  } finally {
    if (s) s.phase = 'rest'
  }
}

function sessionDie(sides: number): number | null {
  const s = session
  if (!s || s.phase !== 'rest' || !s.replay) return null
  const next = s.replay.rest[s.restAt]
  if (!next || next.sides !== sides) return null
  s.restAt++
  return next.value
}

/** One die. The dice tray is told about it unless a whole roll reports itself (`quietly`). */
export function rollDie(sides: number, rng: Rng = Math.random): number {
  const value = typed ? typedDie(sides) : (sessionDie(sides) ?? 1 + Math.floor(rng() * sides))
  if (session?.phase === 'rest') session.record.rest.push({ sides, value })
  if (!detailed)
    showDice({
      sides,
      dice: [value],
      dropped: [],
      primary: -1,
      explosions: [],
      extra: null,
      mod: 0,
      total: value,
      miss: false,
      crit: false,
      odds: 0,
      bare: true,
    })
  return value
}

/**
 * Rolls without reporting each die, for a roll that reports itself whole to the
 * dice tray (the Primary, dropped dice, explosions).
 */
export function quietly<T>(roll: () => T): T {
  detailed += 1
  try {
    return roll()
  } finally {
    detailed -= 1
  }
}

export function sign(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`
}

export interface RollResult {
  total: number
  rolls: number[]
}

/** Rolls a plain expression; the dice tray shows it as one roll with its total. */
export function rollDice(expr: DiceExpr, rng: Rng = Math.random): RollResult {
  // Typed dice: ask for all of this roll's dice at once.
  if (typed && expr.count > 0 && typed.values.length - typed.used < expr.count)
    throw new NeedDice(expr.count, expr.sides)
  const rolls = quietly(() => Array.from({ length: expr.count }, () => rollDie(expr.sides, rng)))
  const total = rolls.reduce((a, b) => a + b, 0) + expr.mod
  if (!detailed && rolls.length)
    showDice({
      sides: expr.sides,
      dice: rolls,
      dropped: [],
      primary: -1,
      explosions: [],
      extra: null,
      mod: expr.mod,
      total,
      miss: false,
      crit: false,
      odds: 0,
    })
  return { total, rolls }
}

/** D&D 5e critical hit: roll the damage dice twice; the flat modifier is added once. */
export function critDice(expr: DiceExpr): DiceExpr {
  return { ...expr, count: expr.count * 2 }
}

/** D&D 5e ability modifier from a score. */
export function abilityMod(score: number): number {
  return Math.floor((score - 10) / 2)
}

export interface AttackRoll {
  d20: number
  total: number
  natural: 20 | 1 | null
}

export function rollAttack(bonus: number, rng: Rng = Math.random): AttackRoll {
  const d20 = rollDie(20, rng)
  return { d20, total: d20 + bonus, natural: d20 === 20 ? 20 : d20 === 1 ? 1 : null }
}

/**
 * A d20 check with its modifier (Pathfinder 2e checks, saves, Strikes, flat checks): the dice
 * tray shows the die, the modifier and the total as one roll, not a lone die.
 */
export function rollCheck(bonus: number, rng: Rng = Math.random): AttackRoll {
  const r = quietly(() => rollAttack(bonus, rng))
  if (!detailed)
    showDice({
      sides: 20,
      dice: [r.d20],
      dropped: [],
      primary: -1,
      explosions: [],
      extra: null,
      mod: bonus,
      total: r.total,
      miss: false,
      crit: false,
      odds: 0,
    })
  return r
}

/** A d20 the player rolled at the table (Manual dice), with its modifier, as `rollCheck` gives one. */
export function typedCheck(d20: number, bonus: number): AttackRoll {
  const die = Math.max(1, Math.min(20, Math.round(d20)))
  return { d20: die, total: die + bonus, natural: die === 20 ? 20 : die === 1 ? 1 : null }
}

/**
 * Pathfinder 2e fortune or misfortune (Player Core p. 400): roll the d20 twice and keep the
 * higher (fortune) or the lower (misfortune). The tray shows both dice with the other dropped.
 */
export function rollCheckTwice(
  bonus: number,
  keep: 'higher' | 'lower',
  rng: Rng = Math.random,
): AttackRoll & { rolls: [number, number] } {
  const [a, b] = quietly(() => [rollDie(20, rng), rollDie(20, rng)] as const)
  const first = keep === 'higher' ? a >= b : a <= b
  const d20 = first ? a : b
  const r = typedCheck(d20, bonus)
  if (!detailed)
    showDice({
      sides: 20,
      dice: [a, b],
      dropped: [first ? 1 : 0],
      // The kept d20 of advantage or fortune is no Primary Die (that's Nimble's alone).
      primary: -1,
      explosions: [],
      extra: null,
      mod: bonus,
      total: r.total,
      miss: false,
      crit: false,
      odds: 0,
    })
  return { ...r, rolls: [a, b] }
}

/** One roll as the dice tray throws it: every die in order, the Primary, what was dropped. */
export interface ShownRoll {
  sides: number
  /** Every die thrown, in order, extra dice for advantage or disadvantage included. */
  dice: number[]
  /** Indexes into `dice` dropped by advantage or disadvantage. */
  dropped: number[]
  /** Index of the Primary Die (the first die kept); -1 when the roll has none (area spells). */
  primary: number
  /** Dice a crit rolled again, exploding. */
  explosions: number[]
  /** Dice added on a hit (Fury), with their own size. */
  extra: { sides: number; dice: number[] } | null
  mod: number
  total: number
  miss: boolean
  crit: boolean
  /** Disadvantage steps; negative is advantage. */
  odds: number
  /** A lone die with no rule around it; the app's result line has what it came to. */
  bare?: boolean
}

const diceWatchers = new Set<(roll: ShownRoll) => void>()

/** The dice tray watches rolls the app makes; returns the function that stops watching. */
export function onDiceShown(watch: (roll: ShownRoll) => void): () => void {
  diceWatchers.add(watch)
  return () => diceWatchers.delete(watch)
}

export function showDice(roll: ShownRoll): void {
  for (const watch of diceWatchers) watch(roll)
}

/**
 * What a roll came to once the app added everything up (bonuses, armor, crit
 * damage), shown under the dice: the final number and the app's result line.
 */
export interface RollOutcome {
  /** What was rolled: "Staff", "Ice Lance", "Initiative"; empty for a plain result line. */
  label: string
  /** The final number; null when the line says it (minions, a heal) or there is none. */
  total: number | null
  /** Pathfinder 2e: the degree of success ("Critical hit", "Failure"), shown with the total. */
  degree?: string
  /** The app's result line. */
  detail: string
}

const outcomeWatchers = new Set<(outcome: RollOutcome) => void>()

/** The dice tray watches what rolls came to; returns the function that stops watching. */
export function onRollOutcome(watch: (outcome: RollOutcome) => void): () => void {
  outcomeWatchers.add(watch)
  return () => outcomeWatchers.delete(watch)
}

export function showOutcome(outcome: RollOutcome): void {
  for (const watch of outcomeWatchers) watch(outcome)
}

/** One click's dice as shared with the rest of the table: who threw them and what it came to. */
export interface SharedRoll {
  /** "Iriel", "GM". */
  from: string
  rolls: ShownRoll[]
  outcome: RollOutcome | null
}

const remoteWatchers = new Set<(roll: SharedRoll) => void>()

/**
 * The dice tray watches rolls made on other players' screens (`useBattleDiceShare`). They
 * never reach `onDiceShown`, so they aren't shared again.
 */
export function onRemoteDice(watch: (roll: SharedRoll) => void): () => void {
  remoteWatchers.add(watch)
  return () => remoteWatchers.delete(watch)
}

export function showRemoteDice(roll: SharedRoll): void {
  for (const watch of remoteWatchers) watch(roll)
}

export interface NimbleRoll {
  miss: boolean
  crit: boolean
  total: number
  bonus: number
  dice: number[]
}

/**
 * Nimble attacks have no to-hit roll: roll damage. A 1 on the first die misses;
 * the first die's maximum rolls again (and keeps exploding) as a crit.
 * `bonusDice` are extra dice (e.g. Fury) added on a hit. Each `disadvantage`
 * (Rushed Attacks) rolls one more die and drops the highest; the first die
 * left is the one that can miss or crit.
 */
export function rollNimble(
  expr: DiceExpr,
  bonusDice: { count: number; sides: number } | null = null,
  rng: Rng = Math.random,
  disadvantage = 0,
  rules: NimbleRollRules = {},
): NimbleRoll {
  return quietly(() => nimbleRoll(expr, bonusDice, rng, disadvantage, rules))
}

/** A spell's own crit rules (Shatter against a Hampered target). */
export interface NimbleRollRules {
  /** Any kept die at its max counts as a crit, so the Primary Die rolls again and explodes. */
  critOnAnyMax?: boolean
  /**
   * Points to raise dice by ("Increase the result of ANY die by 1" per upcast tier): with
   * `critOnAnyMax` they first lift one die to its max for the crit; the rest add damage.
   */
  bump?: number
  /** Minions and flunkies never crit (GM's Guide p. 24): the max is just its value. */
  noCrit?: boolean
  /** On a hit the Primary Die is set to its max, a crit (Vicious Opportunist). */
  primaryMax?: boolean
  /** A 1 on the Primary Die doesn't miss (Heads I Win, Tails You Lose). */
  noMiss?: boolean
  /** The Primary Die crits this much below its max too (Heads I Win: 1). */
  critRange?: number
  /** Added to the Primary Die after a natural 1 misses (Juggernaut, Unerring Judgment); its max crits. */
  primaryPlus?: number
}

function nimbleRoll(
  expr: DiceExpr,
  bonusDice: { count: number; sides: number } | null,
  rng: Rng,
  disadvantage: number,
  rules: NimbleRollRules,
): NimbleRoll {
  const extra = Math.abs(Math.floor(disadvantage))
  const rolled = leadDice(Math.max(1, expr.count) + extra, expr.sides, rng)
  const dropped = new Set(
    rolled
      .map((value, index) => ({ value, index }))
      .sort((a, b) => (disadvantage > 0 ? b.value - a.value : a.value - b.value))
      .slice(0, extra)
      .map((d) => d.index),
  )
  const keptAt = rolled.map((_, i) => i).filter((i) => !dropped.has(i))
  leadShape([...dropped], keptAt[0] ?? -1)
  let bump = Math.max(0, Math.floor(rules.bump ?? 0))
  // A bump can lift the die nearest its max to it, if that's in reach and not a miss already.
  if (rules.critOnAnyMax && bump && rolled[keptAt[0]!] !== 1) {
    const reach = keptAt
      .filter((i) => rolled[i]! < expr.sides && expr.sides - rolled[i]! <= bump)
      .sort((a, b) => rolled[b]! - rolled[a]!)[0]
    if (reach !== undefined && !keptAt.some((i) => rolled[i] === expr.sides)) {
      bump -= expr.sides - rolled[reach]!
      rolled[reach] = expr.sides
    }
  }
  if (rules.primaryMax && keptAt.length && (rolled[keptAt[0]!] !== 1 || rules.noMiss))
    rolled[keptAt[0]!] = expr.sides
  const kept = keptAt.map((i) => rolled[i]!)
  const first = kept[0] ?? 1
  const shown = {
    sides: expr.sides,
    dice: rolled,
    dropped: [...dropped],
    primary: rolled.findIndex((_, i) => !dropped.has(i)),
    mod: expr.mod,
    odds: disadvantage,
  }
  if (first === 1 && !rules.noMiss) {
    showDice({ ...shown, explosions: [], extra: null, total: 0, miss: true, crit: false })
    return { miss: true, crit: false, total: 0, bonus: 0, dice: kept }
  }
  const plus = Math.min(Math.max(0, Math.floor(rules.primaryPlus ?? 0)), expr.sides - first)
  let total = kept.reduce((sum, v) => sum + v, 0) + bump + plus
  const explosions: number[] = []
  // "When you crit, roll the Primary Die again" (Core p. 13), however the crit came.
  const anyMax = !!rules.critOnAnyMax && kept.some((v) => v === expr.sides)
  const wide = first + plus >= expr.sides - Math.max(0, rules.critRange ?? 0) && expr.sides > 1
  let last = anyMax || wide ? expr.sides : first
  while (last === expr.sides && !rules.noCrit) {
    last = explosionDie(expr.sides, rng)
    explosions.push(last)
    total += last
  }
  const crit = explosions.length > 0
  const bonusRolls = bonusDice
    ? Array.from({ length: bonusDice.count }, () => rollDie(bonusDice.sides, rng))
    : []
  const bonus = bonusRolls.reduce((sum, v) => sum + v, 0)
  const sum = total + expr.mod + bonus
  showDice({
    ...shown,
    explosions,
    extra: bonusDice ? { sides: bonusDice.sides, dice: bonusRolls } : null,
    total: sum,
    miss: false,
    crit,
  })
  return { miss: false, crit, total: sum, bonus, dice: kept }
}
