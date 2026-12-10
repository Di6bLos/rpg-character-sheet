// Every Nimble class and subclass at level 20, with every pool option and every summon it can
// call, in an encounter on its own turn: each board tile that says it's ready is used (its first
// pick when it has picks) on a fresh copy of the sheet, and must answer with a result line or a
// change to the sheet. A tile that offers itself and then does nothing is a dead button.
// PARITY_OUT=<file> writes each class's tiles and what they did (the PR's checklist).
import { appendFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { NIMBLE_CLASSES } from '../data/nimble/classes'
import type { BattleTile } from '../composables/useBattleActions'
import type { NimbleSheet } from '../types/sheets'
import { beginEncounter, startTurn } from '../utils/nimblePlay'
import { addSummon } from '../utils/nimbleSummons'
import { character, withSheet } from './helpers/board'
import { build, levelTo } from './helpers/nimble'

const g = globalThis as unknown as Record<string, (...a: unknown[]) => never>

function ready(cls: (typeof NIMBLE_CLASSES)[number], sub: string): NimbleSheet {
  const sheet = build(cls)
  levelTo(sheet, 20, sub)
  const have = new Set(sheet.abilities.map((a) => a.name))
  for (const pool of cls.pools)
    for (const o of pool.options)
      if (!have.has(o.name)) sheet.abilities.push({ name: o.name, src: pool.name, desc: o.desc })
  beginEncounter(sheet)
  sheet.inEncounter = true
  startTurn(sheet, 20)
  sheet.turnActive = true
  sheet.mana.current = sheet.mana.max
  sheet.resource.count = Math.max(sheet.resource.count, 3)
  sheet.resource.rolls = sheet.resource.kind === 'judgment' ? [4, 4] : sheet.resource.rolls
  return sheet
}

/** Each ready tile used on a fresh copy: [tile, what it said or changed]. */
function exercise(base: NimbleSheet, readied = 0): [string, string][] {
  /** Readies Mana Dice first (the Artificer's inventions and powered weapons need them). */
  const prep = () => {
    if (readied) (g.useNimbleActions!() as ReturnType<typeof useNimbleActions>).setReady(readied)
  }
  const out: [string, string][] = []
  withSheet(character(base, 'nimble', 20), () => {
    const summons = g.useNimbleSummons!() as ReturnType<typeof useNimbleSummons>
    for (const a of summons.available.value) addSummon(base, 20, a.id, { ignoreCap: true })
  })
  const runs = withSheet(character(structuredClone(base), 'nimble', 20), () => {
    prep()
    return (g.useBattleActions!() as ReturnType<typeof useBattleActions>).actions.value.flatMap(
      (t) =>
        t.unavailable !== ''
          ? []
          : t.choices
            ? t.choices.filter((c) => c.unavailable === '').map((c) => [t.key, c.key] as const)
            : [[t.key, ''] as const],
    )
  })
  for (const [key, choice] of runs) {
    const sheet = structuredClone(base)
    const said: string[] = []
    withSheet(character(sheet, 'nimble', 20), () => {
      prep()
      const board = g.useBattleActions!({ onResult: (m: string) => said.push(m) }) as ReturnType<
        typeof useBattleActions
      >
      const t: BattleTile | undefined = board.actions.value.find((x) => x.key === key)
      if (!t) return
      const pick = t.choices?.find((c) => c.key === choice)
      const before = JSON.stringify(sheet)
      try {
        if (pick) pick.use()
        else t.use()
      } catch (e) {
        out.push([t.name, `THREW ${(e as Error).message}`])
        return
      }
      const changed = JSON.stringify(sheet) !== before
      const line = said.join(' ').trim() || board.lastResult.value
      out.push([
        t.name + (pick ? ` (${pick.label})` : ''),
        line || (changed ? '(sheet changed)' : ''),
      ])
    })
  }
  return out
}

describe('every ready Nimble board tile does something', () => {
  for (const cls of NIMBLE_CLASSES)
    for (const sub of cls.subclasses)
      it(`${cls.name} · ${sub.name}`, () => {
        const sheet = ready(cls, sub.slug)
        const done = [
          ...exercise(sheet),
          ...(sheet.resource.kind === 'power' ? exercise(sheet, 2) : []),
        ]
        if (process.env.PARITY_OUT)
          appendFileSync(
            process.env.PARITY_OUT,
            done.map(([n, r]) => `${cls.name}\t${sub.name}\t${n}\t${r}`).join('\n') + '\n',
          )
        const dead = done
          .filter(([, r]) => !r || r.startsWith('THREW'))
          .map(([n, r]) => `${n} ${r}`)
        expect(dead).toEqual([])
        expect(done.length).toBeGreaterThan(3)
      })
})

/** What the rules say when they refuse: a tile that said it was ready shouldn't get these. */
const REFUSED =
  /already used a maneuver|takes \d+ actions?; you have|: not your turn|needs at least|is inoperable|needs \d+ mana|No actions left: they come back|works when you Defend, which needs/i

/** Uses every ready tile in turn on one sheet, as a player clicking down the list would. */
function inTurn(base: NimbleSheet): string[] {
  const refused: string[] = []
  withSheet(character(base, 'nimble', 20), () => {
    const said: string[] = []
    const board = g.useBattleActions!({ onResult: (m: string) => said.push(m) }) as ReturnType<
      typeof useBattleActions
    >
    const keys = board.actions.value.map((t) => t.key)
    for (const key of keys) {
      const t = board.actions.value.find((x) => x.key === key)
      if (!t || t.unavailable !== '') continue
      const pick = t.choices?.find((c) => c.unavailable === '')
      if (t.choices && !pick) continue
      said.length = 0
      if (pick) pick.use()
      else t.use()
      const line = said.join(' ')
      if (REFUSED.test(line)) refused.push(`${t.name}: ${line}`)
    }
  })
  return refused
}

describe('a tile that says it is ready is never refused', () => {
  for (const cls of NIMBLE_CLASSES)
    for (const sub of cls.subclasses)
      it(`${cls.name} · ${sub.name}`, () => {
        expect(inTurn(ready(cls, sub.slug))).toEqual([])
      })
})
