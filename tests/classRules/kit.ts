// Shared setup for the per-class rules audits: a built hero at a level, put on its turn, and the
// board's tiles, the sheet's attacks and spells as the composables give them.
import { NIMBLE_CLASSES } from '../../data/nimble/classes'
import type { BattleTile } from '../../composables/useBattleActions'
import type { NimbleSheet } from '../../types/sheets'
import { beginEncounter, startTurn } from '../../utils/nimblePlay'
import { character, withSheet } from '../helpers/board'
import { build, levelTo } from '../helpers/nimble'

const g = globalThis as unknown as Record<string, (...a: unknown[]) => never>

export type Actions = ReturnType<typeof useNimbleActions>
export type Spells = ReturnType<typeof useNimbleSpells>

/** A `slug` hero at `level` in subclass `sub` (slug or index), with these pool options added. */
export function hero(slug: string, level: number, sub: string | number = 0, extra: string[] = []) {
  const cls = NIMBLE_CLASSES.find((c) => c.slug === slug)!
  const sheet = build(cls)
  const subclass =
    typeof sub === 'number' ? cls.subclasses[sub]! : cls.subclasses.find((s) => s.slug === sub)!
  levelTo(sheet, level, subclass.slug)
  for (const name of extra) {
    if (sheet.abilities.some((a) => a.name === name)) continue
    const o = cls.pools.flatMap((p) => p.options).find((x) => x.name === name)
    if (!o) throw new Error(`${slug} has no option ${name}`)
    sheet.abilities.push({ name: o.name, src: 'test', desc: o.desc })
  }
  return sheet
}

/** In an encounter, Initiative done, on the hero's turn with every action. */
export function onTurn(sheet: NimbleSheet, level: number): NimbleSheet {
  beginEncounter(sheet)
  sheet.awaitingInitiative = false
  sheet.initiative = 20
  startTurn(sheet, level)
  sheet.actionsSpent = 0
  return sheet
}

/** Runs `fn` with the sheet open: the board, the sheet's actions and spells, and what they said. */
export function play<T>(
  sheet: NimbleSheet,
  level: number,
  fn: (t: {
    tile: (name: string) => BattleTile | undefined
    board: BattleTile[]
    actions: Actions
    spells: Spells
    said: string[]
  }) => T,
): T {
  const said: string[] = []
  return withSheet(character(sheet, 'nimble', level), () => {
    const onResult = (m: string) => said.push(m)
    const board = g.useBattleActions!({ onResult }) as ReturnType<typeof useBattleActions>
    const actions = g.useNimbleActions!({ onResult }) as Actions
    const spells = g.useNimbleSpells!({ onResult }) as Spells
    return fn({
      tile: (name) => board.actions.value.find((x) => x.name === name),
      board: board.actions.value,
      actions,
      spells,
      said,
    })
  })
}

/** A fixed die roll sequence for Math.random: each value is the face wanted on a d`sides`. */
export function faces(sides: number, ...values: number[]): () => number {
  let i = 0
  return () => (values[i++ % values.length]! - 1 + 0.5) / sides
}
