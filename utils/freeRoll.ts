// The free dice roller (`components/dice/Roller.vue`): any dice outside the rules, such as
// "2d6+3", "1d8 + 2d6 - 1", with advantage or disadvantage on every kind of die (`oddsPlan`),
// stacked: once, only a lone die gets a second one (it rolls two and keeps one), d20s keep one
// of them ("3d20" keeps the best of three) and several dice of another size drop the worst one
// ("3d6" keeps the best two); each level more adds one die to every group ("2× advantage":
// "3d6" rolls four and keeps two). Each group of dice is shown in the tray as its own row; the result line has the
// dice and the total.
import { quietly, rollDie, showDice, showOutcome, sign, type Rng } from './dice'

export interface FreeGroup {
  /** +1 or -1: whether the group adds or takes away. */
  sign: 1 | -1
  count: number
  sides: number
}

export interface FreeExpr {
  groups: FreeGroup[]
  mod: number
}

/** Advantage and disadvantage as one number: −2 is 2× advantage, +1 is disadvantage. */
export const FREE_MAX_ODDS = 9

/** The most dice one roll may throw, and the largest die. */
export const FREE_MAX_DICE = 100
export const FREE_MAX_SIDES = 1000

const TERM = /([+-])?\s*(?:(\d*)\s*d\s*(\d+)|(\d+))/giy

/** Reads "2d6+3", "d20", "1d8 + 2d6 - 1"; null when it isn't dice or asks for too many. */
export function parseFreeRoll(text: string): FreeExpr | null {
  const src = text.trim()
  if (!src) return null
  const groups: FreeGroup[] = []
  let mod = 0
  let at = 0
  let first = true
  TERM.lastIndex = 0
  while (at < src.length) {
    while (src[at] === ' ') at += 1
    if (at >= src.length) break
    TERM.lastIndex = at
    const m = TERM.exec(src)
    if (!m || (!first && !m[1])) return null
    const s = m[1] === '-' ? -1 : 1
    if (m[3] !== undefined) {
      const count = m[2] ? Number(m[2]) : 1
      const sides = Number(m[3])
      if (count < 1 || sides < 2 || sides > FREE_MAX_SIDES) return null
      groups.push({ sign: s, count, sides })
    } else mod += s * Number(m[4])
    at = TERM.lastIndex
    first = false
  }
  const dice = groups.reduce((n, g) => n + g.count, 0)
  if (!groups.length || dice > FREE_MAX_DICE) return null
  return { groups, mod }
}

/** The expression written tidily: "2d6 + 1d4 - 1". */
export function freeText(expr: FreeExpr): string {
  const parts = expr.groups.map(
    (g, i) => `${i ? (g.sign < 0 ? ' - ' : ' + ') : g.sign < 0 ? '-' : ''}${g.count}d${g.sides}`,
  )
  if (expr.mod) parts.push(expr.mod < 0 ? ` - ${-expr.mod}` : ` + ${expr.mod}`)
  return parts.join('')
}

/**
 * How `level` advantage (or disadvantage) works on one group: the dice thrown and how many are
 * kept. Once, only a lone die gets a second one (rolls two, keeps one) and written dice roll as
 * written: d20s keep one of them (a d20 test takes one die), dice of another size drop the
 * worst one. Each level more throws one die more and keeps as many.
 */
export function oddsPlan(g: FreeGroup, level = 1): { thrown: number; keep: number } {
  const more = Math.max(1, level) - 1
  if (g.count === 1) return { thrown: 2 + more, keep: 1 }
  return { thrown: g.count + more, keep: g.sides === 20 ? 1 : g.count - 1 }
}

/** "with advantage", "with 2× disadvantage"; empty for none. */
export function oddsWords(odds: number): string {
  if (!odds) return ''
  const n = Math.abs(odds)
  return `with ${n > 1 ? `${n}× ` : ''}${odds < 0 ? 'advantage' : 'disadvantage'}`
}

/** The expression with one d20 more, for advantage picked with no dice written. */
export function withD20(expr: FreeExpr | null): FreeExpr {
  return expr
    ? { ...expr, groups: [...expr.groups, { sign: 1, count: 1, sides: 20 }] }
    : { groups: [{ sign: 1, count: 1, sides: 20 }], mod: 0 }
}

export interface FreeResult {
  total: number
  /** "2d6 + 3: 11 (4, 4 + 3)". */
  line: string
}

/** Rolls the expression, shows each group's dice in the tray and returns the result line. */
export function freeRoll(expr: FreeExpr, odds = 0, rng: Rng = Math.random): FreeResult {
  const label = `${freeText(expr)}${odds ? ` ${oddsWords(odds)}` : ''}`
  let total = expr.mod
  const shown: string[] = []
  expr.groups.forEach((g, i) => {
    // Advantage keeps the highest dice (disadvantage the lowest); on a group that is taken
    // away it's the other way round, so advantage always means the better total.
    const plan = odds ? oddsPlan(g, Math.abs(odds)) : { thrown: g.count, keep: g.count }
    const dice = quietly(() => Array.from({ length: plan.thrown }, () => rollDie(g.sides, rng)))
    const high = odds * g.sign < 0
    const order = dice
      .map((v, j) => ({ v, j }))
      .sort((a, b) => (high ? b.v - a.v : a.v - b.v) || a.j - b.j)
    const keptAt = new Set(order.slice(0, plan.keep).map((d) => d.j))
    const kept = dice.filter((_, j) => keptAt.has(j))
    const dropped = dice.map((_, j) => j).filter((j) => !keptAt.has(j))
    const trimmed = dropped.length > 0
    const sum = kept.reduce((a, b) => a + b, 0)
    total += g.sign * sum
    const last = i === expr.groups.length - 1
    showDice({
      sides: g.sides,
      dice,
      dropped,
      primary: -1,
      explosions: [],
      extra: null,
      mod: last ? expr.mod : 0,
      total: g.sign * sum + (last ? expr.mod : 0),
      miss: false,
      crit: false,
      odds: trimmed ? odds : 0,
    })
    const list = trimmed ? `${dice.join(', ')}, kept ${kept.join(', ')}` : dice.join(', ')
    shown.push(`${g.sign < 0 ? '−' : ''}${list}`)
  })
  const line = `${label}: ${total} (${shown.join('; ')}${expr.mod ? ` ${sign(expr.mod)}` : ''})`
  showOutcome({ label: freeText(expr), total, detail: line })
  return { total, line }
}
