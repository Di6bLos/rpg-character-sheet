// The free dice roller (`components/dice/Roller.vue`): any dice outside the rules, such as
// "2d6+3", "1d8 + 2d6 - 1" or d20s with advantage or disadvantage (the highest or lowest d20
// kept: a lone d20 rolls two, "3d20" keeps one of the three). Each group of dice
// is shown in the tray as its own row; the result line has the dice and the total.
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

export type FreeMode = '' | 'adv' | 'dis'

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

/** Whether advantage or disadvantage has a d20 to work on (one added d20 group or more). */
export function hasD20(expr: FreeExpr | null): boolean {
  return !!expr && expr.groups.some((g) => g.sides === 20 && g.sign > 0)
}

/** The expression with one d20 more, for advantage picked with no d20 written. */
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
export function freeRoll(expr: FreeExpr, mode: FreeMode = '', rng: Rng = Math.random): FreeResult {
  const odds = hasD20(expr) ? (mode === 'adv' ? -1 : mode === 'dis' ? 1 : 0) : 0
  const label = `${freeText(expr)}${odds < 0 ? ' with advantage' : odds > 0 ? ' with disadvantage' : ''}`
  let total = expr.mod
  const shown: string[] = []
  expr.groups.forEach((g, i) => {
    // Advantage on a d20 group keeps its highest (disadvantage its lowest) die of at least two.
    const keepOne = !!odds && g.sides === 20 && g.sign > 0
    const thrown = keepOne ? Math.max(2, g.count) : g.count
    const dice = quietly(() => Array.from({ length: thrown }, () => rollDie(g.sides, rng)))
    let kept = dice
    let dropped: number[] = []
    if (keepOne) {
      const keep = odds < 0 ? Math.max(...dice) : Math.min(...dice)
      const at = dice.indexOf(keep)
      kept = [keep]
      dropped = dice.map((_, j) => j).filter((j) => j !== at)
    }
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
      odds: keepOne ? odds : 0,
    })
    const list = keepOne ? `${dice.join(', ')}, kept ${kept[0]}` : dice.join(', ')
    shown.push(`${g.sign < 0 ? '−' : ''}${list}`)
  })
  const line = `${label}: ${total} (${shown.join('; ')}${expr.mod ? ` ${sign(expr.mod)}` : ''})`
  showOutcome({ label: freeText(expr), total, detail: line })
  return { total, line }
}
