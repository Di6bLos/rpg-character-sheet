// The free dice roller (`components/dice/Roller.vue`): any dice outside the rules, such as
// "2d6+3", "1d8 + 2d6 - 1" or "d20" with advantage or disadvantage. Each group of dice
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

/** Whether advantage or disadvantage can apply: one d20 and nothing else rolled. */
export function canTakeOdds(expr: FreeExpr | null): boolean {
  return (
    !!expr &&
    expr.groups.length === 1 &&
    expr.groups[0]!.count === 1 &&
    expr.groups[0]!.sides === 20
  )
}

export interface FreeResult {
  total: number
  /** "2d6 + 3: 11 (4, 4 + 3)". */
  line: string
}

/** Rolls the expression, shows each group's dice in the tray and returns the result line. */
export function freeRoll(expr: FreeExpr, mode: FreeMode = '', rng: Rng = Math.random): FreeResult {
  const odds = canTakeOdds(expr) ? (mode === 'adv' ? -1 : mode === 'dis' ? 1 : 0) : 0
  const label = `${freeText(expr)}${odds < 0 ? ' with advantage' : odds > 0 ? ' with disadvantage' : ''}`
  let total = expr.mod
  const shown: string[] = []
  expr.groups.forEach((g, i) => {
    const thrown = odds ? 2 : g.count
    const dice = quietly(() => Array.from({ length: thrown }, () => rollDie(g.sides, rng)))
    let kept = dice
    let dropped: number[] = []
    if (odds) {
      const keep = odds < 0 ? Math.max(...dice) : Math.min(...dice)
      const at = dice.indexOf(keep)
      kept = [keep]
      dropped = [at === 0 ? 1 : 0]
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
      odds,
    })
    const list = odds ? `${dice.join(', ')}, kept ${kept[0]}` : dice.join(', ')
    shown.push(`${g.sign < 0 ? '−' : ''}${list}`)
  })
  const line = `${label}: ${total} (${shown.join('; ')}${expr.mod ? ` ${sign(expr.mod)}` : ''})`
  showOutcome({ label: freeText(expr), total, detail: line })
  return { total, line }
}
