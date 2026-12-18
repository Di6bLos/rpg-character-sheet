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
  fieldRest,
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

/** One round: everything Ready now on the turn, End turn, then every reaction off it. */
function playRound(sheet: NimbleSheet, level: number, round: number) {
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
    const riding = /^When(?:ever)? you (?:use )?(?:Defend|Interpose)\b/.test(
      t.desc.replace(/^\([^)]*\)\s*/, ''),
    )
    const spreads = t.kind === 'spell' && left > 0
    if (!riding && !spreads)
      expect(t.actions, `${t.name} is Ready with ${left} left`).toBeLessThanOrEqual(left)
    const pool = sheet.mana.current + sheet.mana.temp
    const said = use(sheet, level, t.name) ?? []
    if (t.mana) expect(pool - sheet.mana.current - sheet.mana.temp, `${t.name} mana`).toBe(t.mana)
    for (const line of said) expect(line, t.name).not.toMatch(/undefined|NaN|\[object/)
    expect(sheet.mana.current, t.name).toBeGreaterThanOrEqual(0)
    expect(sheet.mana.temp, t.name).toBeGreaterThanOrEqual(0)
    expect(sheet.casting.actions >= 0).toBe(true)
  }
  endTurn(sheet, level)
  if (!stolen(sheet)) expect(sheet.actionsSpent, `round ${round}: actions back`).toBe(0)
  expect(sheet.reactionsUsed).toEqual([])
  countersWithin(sheet, level)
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
  if (!sheet.dying) expect(sheet.actionsSpent, `round ${round}: reactions paid`).toBe(before + paid)
  expect(JSON.stringify(sheet.casting), 'a reaction never waits for a later turn').toBe(casting)
  newRound(sheet, level)
  expect(sheet.hp).toBeGreaterThanOrEqual(0)
  expect(sheet.hp).toBeLessThanOrEqual(sheet.hpMax)
}

/** A fight of `rounds` rounds, from New encounter and Initiative to End encounter. */
function fight(sheet: NimbleSheet, level: number, rounds = 3) {
  beginEncounter(sheet, level)
  rollInitiative(sheet, level, Math.random, sheet.ownDice ? 14 : undefined)
  for (let round = 1; round <= rounds; round++) playRound(sheet, level, round)
  endEncounter(sheet, level)
  expect(sheet.mana.temp).toBe(0)
  expect(sheet.casting.actions).toBe(0)
  expect(actionsLeft(sheet)).toBe(turnActions(sheet))
  expect(
    sheet.effects.filter((e) => e.ends.some((x) => ['encounter', 'turn', 'turnEnd'].includes(x))),
  ).toEqual([])
}

describe('Scripted rounds: the turn economy adds up', () => {
  it.each(CASES)(
    '%s (%s) level %i, %s',
    (slug, sub, level, dice) => {
      vi.spyOn(Math, 'random').mockImplementation(seeded(level * 31 + sub.length))
      const sheet = hero(slug, level, sub)
      sheet.ownDice = dice === 'Manual dice'
      sheet.mana.current = sheet.mana.max
      fight(sheet, level)
      safeRest(sheet, level)
      expect(sheet.mana.current).toBe(sheet.mana.max)
      for (const { ability, counters } of abilityCounters(sheet, level))
        for (const c of counters) expect(c.used, `${ability.name} after a Safe Rest`).toBe(0)
    },
    60_000,
  )
})

/** Every pool option the class offers, added to a built hero (the picks no pass had chosen). */
function allOptions(slug: string, level: number, sub: string): NimbleSheet {
  const cls = NIMBLE_CLASSES.find((c) => c.slug === slug)!
  const sheet = hero(slug, level, sub)
  const have = new Set(sheet.abilities.map((a) => a.name))
  for (const pool of cls.pools)
    for (const o of pool.options)
      if (!have.has(o.name)) sheet.abilities.push({ name: o.name, src: pool.name, desc: o.desc })
  return sheet
}

const usedOf = (sheet: NimbleSheet, level: number) =>
  abilityCounters(sheet, level).flatMap(({ counters }) => counters.map((c) => [c.id, c.used]))

const ALL_OPTIONS = [false, true].flatMap((ownDice) =>
  NIMBLE_CLASSES.flatMap((cls) =>
    cls.subclasses.map(
      (sub) => [cls.slug, sub.slug, ownDice ? 'Manual dice' : 'app dice'] as const,
    ),
  ),
)

describe('Every option picked, then Field Rest, Safe Rest and a new encounter', () => {
  it.each(ALL_OPTIONS)(
    '%s (%s) level 10, all options, %s',
    (slug, sub, dice) => {
      const level = 10
      vi.spyOn(Math, 'random').mockImplementation(seeded(97 + sub.length))
      const sheet = allOptions(slug, level, sub)
      sheet.ownDice = dice === 'Manual dice'
      sheet.mana.current = sheet.mana.max
      fight(sheet, level, 2)

      // Field Rest (Core p. 16): Hit Dice for HP, nothing else comes back.
      sheet.hp = Math.max(1, Math.floor(sheet.hpMax / 2))
      sheet.dying = false
      const uses = usedOf(sheet, level)
      const mana = sheet.mana.current
      const resource = JSON.stringify(sheet.resource)
      const hp = sheet.hp
      const hitDice = sheet.hitDiceUsed
      const said = fieldRest(sheet, { dice: 2, camp: false })
      expect(said).not.toMatch(/undefined|NaN/)
      expect(sheet.hp).toBeGreaterThanOrEqual(hp)
      expect(sheet.hitDiceUsed).toBe(hitDice + 2)
      expect(usedOf(sheet, level), 'a Field Rest restores no limited uses').toEqual(uses)
      expect(sheet.mana.current, 'a Field Rest restores no mana').toBe(mana)
      expect(JSON.stringify(sheet.resource), 'nor the class resource').toBe(resource)

      // Safe Rest: everything back, 1 Wound healed.
      sheet.wounds = 2
      safeRest(sheet, level)
      expect([sheet.hp, sheet.hitDiceUsed, sheet.wounds, sheet.tempHp]).toEqual([
        sheet.hpMax,
        0,
        1,
        0,
      ])
      expect(sheet.mana.current).toBe(sheet.mana.max)
      for (const [id, used] of usedOf(sheet, level)) expect(used, `${id} after a Safe Rest`).toBe(0)

      // A new encounter starts with every use and a fresh turn, then plays out.
      beginEncounter(sheet, level)
      expect([sheet.turnActive, sheet.turnDone, sheet.lastTurn]).toEqual([false, false, undefined])
      for (const [id, used] of usedOf(sheet, level))
        expect(used, `${id} in a new encounter`).toBe(0)
      endEncounter(sheet, level)
      fight(sheet, level, 2)
      safeRest(sheet, level)
    },
    60_000,
  )
})
