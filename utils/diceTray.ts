import type { RollOutcome, ShownRoll } from '~/utils/dice'

export type DieRole = 'primary' | 'kept' | 'dropped' | 'crit' | 'extra'
export interface TrayDie {
  sides: number
  value: number
  role: DieRole
}

/** The dice the 3D library can throw. */
export const TRAY_SIDES = new Set([4, 6, 8, 10, 12, 20])

/**
 * A plain result line keeps the total an attack or spell already sent, but takes its fuller
 * text: an attack's `showOutcome` and its `say` land in the same click.
 */
export function mergeOutcome(old: RollOutcome | null, next: RollOutcome): RollOutcome {
  if (!old || next.total !== null) return next
  return { ...old, detail: next.detail || old.detail }
}

/** Lone dice of one size in a row (minions, mana dice, NPC Initiative) share a line. */
export function compactRolls(list: ShownRoll[]): ShownRoll[] {
  const out: ShownRoll[] = []
  for (const r of list) {
    const prev = out.at(-1)
    if (r.bare && prev?.bare && prev.sides === r.sides)
      out[out.length - 1] = {
        ...prev,
        dice: [...prev.dice, ...r.dice],
        total: prev.total + r.total,
      }
    else out.push(r)
  }
  return out
}

/** Every die in throw order: each roll's dice, then the dice it added on a hit. */
export function diceOf(list: ShownRoll[]): TrayDie[] {
  return list.flatMap((r) => [
    ...r.dice.map((value, i) => ({
      sides: r.sides,
      value,
      role: (i === r.primary ? 'primary' : r.dropped.includes(i) ? 'dropped' : 'kept') as DieRole,
    })),
    ...(r.extra && TRAY_SIDES.has(r.extra.sides)
      ? r.extra.dice.map((value) => ({ sides: r.extra!.sides, value, role: 'extra' as DieRole }))
      : []),
  ])
}

/** "1d20+2d6@17,3,5": runs of one die size, then the values they land on, in order. */
export function notation(dice: TrayDie[]): string {
  const groups: string[] = []
  let run = 0
  dice.forEach((d, i) => {
    run += 1
    if (dice[i + 1]?.sides !== d.sides) {
      groups.push(`${run}d${d.sides}`)
      run = 0
    }
  })
  return `${groups.join('+')}@${dice.map((d) => d.value).join(',')}`
}

/** The strip under the table: kept dice left to right (the Primary first), then dropped. */
export function strip(r: ShownRoll): TrayDie[] {
  const own = diceOf([r])
  return [
    ...own.filter((d) => d.role === 'primary' || d.role === 'kept'),
    ...r.explosions.map((value) => ({ sides: r.sides, value, role: 'crit' as DieRole })),
    ...own.filter((d) => d.role === 'extra'),
    ...own.filter((d) => d.role === 'dropped'),
  ]
}

export function oddsText(odds: number): string {
  if (!odds) return ''
  const n = Math.abs(odds)
  return `${n > 1 ? `${n}× ` : ''}${odds > 0 ? 'disadvantage' : 'advantage'}`
}
