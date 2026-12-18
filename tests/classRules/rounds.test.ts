// Scripted rounds for every class and subclass at levels 1, 3, 6, 10, 14 and 20: three rounds of
// play through the board's tiles (everything Ready now on the turn, then every reaction off it),
// with the turn economy checked at each step and at the end of the encounter and a Safe Rest.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BattleTile } from '../../composables/useBattleActions'
import { NIMBLE_CLASSES } from '../../data/nimble/classes'
import type { NimbleSheet } from '../../types/sheets'
import {
  abilityCounters,
  actionsLeft,
  beginEncounter,
  endEncounter,
  endTurn,
  newRound,
  rollInitiative,
  safeRest,
  startTurn,
  turnActions,
} from '../../utils/nimblePlay'
import { character, withSheet } from '../helpers/board'
import { hero } from './kit'

const LEVELS = [1, 3, 6, 10, 14, 20]
const CASES = [false, true].flatMap((ownDice) =>
  NIMBLE_CLASSES.flatMap((cls) =>
    cls.subclasses.flatMap((sub, i) =>
      LEVELS.filter((level) => i === 0 || level >= 3).map(
        (level) => [cls.slug, sub.slug, level, ownDice ? 'Manual dice' : 'app dice'] as const,
      ),
    ),
  ),
)
const g = globalThis as unknown as Record<
  string,
  (o: object) => { actions: { value: BattleTile[] } }
>

function seeded(seed: number) {
  let s = seed
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648
    return s / 2147483648
  }
}

/** The board's tiles right now, and what using one said. */
function tiles(sheet: NimbleSheet, level: number, said: string[] = []): BattleTile[] {
  return withSheet(character(sheet, 'nimble', level), () =>
    g.useBattleActions!({ onResult: (m: string) => said.push(m) }),
  ).actions.value
}

function use(sheet: NimbleSheet, level: number, name: string): string[] | null {
  const said: string[] = []
  const t = tiles(sheet, level, said).find((x) => x.name === name)
  if (!t || t.unavailable) return null
  t.use()
  return said
}

function countersWithin(sheet: NimbleSheet, level: number) {
  for (const { ability, counters } of abilityCounters(sheet, level))
    for (const c of counters) expect(c.used, `${ability.name} ${c.id}`).toBeLessThanOrEqual(c.max)
}

const stolen = (sheet: NimbleSheet) =>
  Object.entries(sheet.uses).some(([k, v]) => /@(?:stolen|cooldown)$/.test(k) && v.used)

afterEach(() => vi.restoreAllMocks())

describe('Scripted rounds: the turn economy adds up', () => {
  it.each(CASES)(
    '%s (%s) level %i, %s',
    (slug, sub, level, dice) => {
      vi.spyOn(Math, 'random').mockImplementation(seeded(level * 31 + sub.length))
      const sheet = hero(slug, level, sub)
      sheet.ownDice = dice === 'Manual dice'
      sheet.mana.current = sheet.mana.max
      beginEncounter(sheet)
      rollInitiative(sheet, level, Math.random, sheet.ownDice ? 14 : undefined)
      for (let round = 1; round <= 3; round++) {
        startTurn(sheet, level)
        const tried = new Set<string>()
        for (let step = 0; step < 10; step++) {
          const ready = tiles(sheet, level).filter(
            (t) => t.unavailable === '' && !t.choices && t.group !== 'react' && !tried.has(t.name),
          )
          const t = ready[0]
          if (!t) break
          tried.add(t.name)
          const left = actionsLeft(sheet)
          const riding = /^When(?:ever)? you (?:Defend|Interpose)\b/.test(
            t.desc.replace(/^\([^)]*\)\s*/, ''),
          )
          // A spell longer than the actions left starts casting and finishes on a later turn.
          const spreads = t.kind === 'spell' && left > 0
          if (!riding && !spreads)
            expect(t.actions, `${t.name} is Ready with ${left} left`).toBeLessThanOrEqual(left)
          const pool = sheet.mana.current + sheet.mana.temp
          const said = use(sheet, level, t.name) ?? []
          if (t.mana)
            expect(pool - sheet.mana.current - sheet.mana.temp, `${t.name} mana`).toBe(t.mana)
          for (const line of said) expect(line, t.name).not.toMatch(/undefined|NaN|\[object/)
          expect(sheet.mana.current, t.name).toBeGreaterThanOrEqual(0)
          expect(sheet.mana.temp, t.name).toBeGreaterThanOrEqual(0)
          expect(sheet.casting.actions >= 0).toBe(true)
        }
        endTurn(sheet, level)
        if (!stolen(sheet)) expect(sheet.actionsSpent, `round ${round}: actions back`).toBe(0)
        expect(sheet.reactionsUsed).toEqual([])
        countersWithin(sheet, level)

        // Off the turn: every reaction once; each one paid comes out of the next turn.
        const before = sheet.actionsSpent
        const casting = JSON.stringify(sheet.casting)
        let paid = 0
        for (const r of tiles(sheet, level).filter(
          (t) => t.group === 'react' && t.unavailable === '' && !t.choices,
        )) {
          const left = actionsLeft(sheet)
          const said = use(sheet, level, r.name)
          if (!said) continue
          for (const line of said) expect(line, r.name).not.toMatch(/undefined|NaN|\[object/)
          paid += left - actionsLeft(sheet)
          if (sheet.dying) break
        }
        if (!sheet.dying)
          expect(sheet.actionsSpent, `round ${round}: reactions paid`).toBe(before + paid)
        expect(JSON.stringify(sheet.casting), 'a reaction never waits for a later turn').toBe(
          casting,
        )
        newRound(sheet, level)
        expect(sheet.hp).toBeGreaterThanOrEqual(0)
        expect(sheet.hp).toBeLessThanOrEqual(sheet.hpMax)
      }

      endEncounter(sheet, level)
      expect(sheet.mana.temp).toBe(0)
      expect(sheet.casting.actions).toBe(0)
      expect(actionsLeft(sheet)).toBe(turnActions(sheet))
      expect(
        sheet.effects.filter((e) =>
          e.ends.some((x) => ['encounter', 'turn', 'turnEnd'].includes(x)),
        ),
      ).toEqual([])

      safeRest(sheet, level)
      expect(sheet.mana.current).toBe(sheet.mana.max)
      for (const { ability, counters } of abilityCounters(sheet, level))
        for (const c of counters) expect(c.used, `${ability.name} after a Safe Rest`).toBe(0)
    },
    60_000,
  )
})
