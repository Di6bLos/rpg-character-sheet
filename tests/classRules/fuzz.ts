// A seeded random player for the class fuzz test: builds a hero with random picks, then plays
// long runs of legal board moves (Ready tiles, turn steps, rests, the GM's damage and
// conditions, allies' effects, level changes) and checks the sheet's invariants after each.
import { NIMBLE_CLASSES } from '../../data/nimble/classes'
import { AUTO_CONDITIONS, CONDITIONS } from '../../data/nimble/core'
import type { BattleTile } from '../../composables/useBattleActions'
import type { NimbleSheet } from '../../types/sheets'
import { nimbleAllyCode, parseAllyEffect, receiveNimbleAlly } from '../../utils/allyEffects'
import { applyConditionChange } from '../../utils/heroConditionChange'
import { applyHpChange } from '../../utils/heroHpChange'
import { canRestore, keepPlayState, restoreLevel } from '../../utils/levelHistory'
import { ALLY_EFFECT_NAMES, ALLY_EFFECT_RULES } from '../../utils/nimbleAllyEffects'
import { autoPick, build } from '../../utils/nimbleAutoBuild'
import {
  applyNimbleLevel,
  keepResource,
  lowerNimbleLevel,
  nimbleLevelPlan,
  resourceState,
  sheetResource,
  syncCompanions,
  validatePicks,
  type Picks,
  type ResolvedChoice,
} from '../../utils/nimbleBuild'
import { normalizeSheet } from '../../utils/sheetDefaults'
import {
  abilityCounters,
  beginEncounter,
  endEncounter,
  endTurn,
  fieldRest,
  initiativeRoll,
  newRound,
  resumeTurn,
  safeRest,
  startTurn,
  turnActions,
  turnToResume,
  isDead,
  MAX_EXTRA_ACTIONS,
} from '../../utils/nimblePlay'
import { guarded } from '../../utils/battleActions'
import { turnSteps } from '../../utils/turnSteps'
import { shallowRef } from 'vue'
import { provideActionUndo } from '../../composables/useActionUndo'
import { character, withSheet } from '../helpers/board'

const g = globalThis as unknown as Record<string, (...a: unknown[]) => never>

/** mulberry32: a small seeded PRNG, so a failing run replays from its seed. */
export function prng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Rng = () => number
const pick = <T>(r: Rng, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!
const int = (r: Rng, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1))

/** Random valid picks for one level, one choice at a time (first valid when random fails). */
function randomPicks(r: Rng, sheet: NimbleSheet, level: number, sub?: string): Picks {
  const picks: Picks = {}
  const plan = nimbleLevelPlan(sheet, level, { subclassSlug: sub })!
  for (let i = 0; i < plan.choices.length; i++) {
    const c: ResolvedChoice = nimbleLevelPlan(sheet, level, { subclassSlug: sub, pending: picks })!
      .choices[i]!
    if (!c.text && !c.perGroup && c.options.length > c.count) {
      const shuffled = [...c.options].sort(() => r() - 0.5)
      for (let tries = 0; tries < 6; tries++) {
        const values = shuffled.slice(0, c.count).map((o) => o.value)
        if (validatePicks(c, values) === null) {
          picks[c.key] = values
          break
        }
        shuffled.push(shuffled.shift()!)
      }
    }
    if (!picks[c.key]) Object.assign(picks, autoPick([c]))
  }
  return picks
}

function levelUp(r: Rng, sheet: NimbleSheet, level: number, sub: string) {
  const plan = nimbleLevelPlan(sheet, level)!
  const s = plan.subclassChoice ? sub : undefined
  const picks = randomPicks(r, sheet, level, s)
  const bumps: Partial<Record<string, number>> = {}
  if (plan.statIncrease) {
    const stats = [...plan.statIncrease.stats].sort(() => r() - 0.5)
    stats.slice(0, plan.statIncrease.count).forEach((x) => (bumps[x] = 1))
  }
  applyNimbleLevel(sheet, level, {
    hpGain: int(r, 1, sheet.hitDie),
    statBumps: bumps,
    subclassSlug: s,
    picks,
  })
}

export interface Run {
  seed: number
  slug: string
  sub: string
  level: number
  ownDice: boolean
}

/** The hero and settings a seed picks for a subclass. */
export function runFor(seed: number, slug: string, sub: string): Run {
  const r = prng(seed)
  return { seed, slug, sub, level: int(r, 1, 20), ownDice: r() < 0.3 }
}

/** Every class's subclasses, as [slug, subclass slug]. */
export const SUBCLASSES = NIMBLE_CLASSES.flatMap((c) =>
  c.subclasses.map((s) => [c.slug, s.slug] as const),
)

const ALLY = [...Object.values(ALLY_EFFECT_NAMES), 'Electrocharge', 'Flying', 'Warded']
const GM_CONDITIONS = [
  ...CONDITIONS.map((c) => c.name).filter((n) => !AUTO_CONDITIONS.includes(n)),
  'Helped',
]

const json = (s: unknown) => JSON.stringify(s)

/** What the board offers, to tell whether a move changed what's Ready. */
const offer = (tiles: BattleTile[]) => tiles.map((t) => `${t.key}:${t.unavailable}`).join('|')

const FAILED = /^(?:No |Not |Can’t|Can't|You can’t|Nothing|Needs? )/

/**
 * Plays `steps` random moves with the hero `run` picks and returns every invariant broken,
 * each with the step and the move that broke it.
 */
export function fuzz(run: Run, steps: number, trace = false): string[] {
  const r = prng(run.seed * 7919 + 17)
  const dice = prng(run.seed ^ 0x9e3779b9)
  const real = Math.random
  Math.random = dice
  try {
    return play(run, steps, r, trace)
  } finally {
    Math.random = real
  }
}

function play(run: Run, steps: number, r: Rng, trace: boolean): string[] {
  const cls = NIMBLE_CLASSES.find((c) => c.slug === run.slug)!
  const sheet0 = build(cls)
  for (let l = 2; l <= run.level; l++) levelUp(r, sheet0, l, run.sub)
  sheet0.ownDice = run.ownDice
  const problems: string[] = []
  const log: string[] = []

  withSheet(character(sheet0, 'nimble', run.level), () => {
    const { draft } = g.useSheet!() as unknown as {
      draft: { value: { level: number; sheet: NimbleSheet } }
    }
    const undo = provideActionUndo(shallowRef(g.useSheet!()) as never, () => {})
    const said: string[] = []
    const board = g.useBattleActions!({ onResult: (m: string) => said.push(m) }) as unknown as {
      actions: { value: BattleTile[] }
      prompt: { value: string }
      submitDice: (v: number[]) => void
    }
    const S = () => draft.value.sheet
    const L = () => draft.value.level
    let round = 1
    let hold: string[] = []
    // After a level is taken back, maximums can drop under play state the sheet keeps (spent
    // Hit Dice, Wounds), and a replayed level-up may raise other stats.
    let lowered = false
    let step = 0
    let move = ''

    const fail = (what: string) => {
      problems.push(`seed ${run.seed} step ${step} [${move}]: ${what}`)
    }

    function check(after: string) {
      const s = S()
      const level = L()
      const max = turnActions({ ...s, dying: false })
      if (s.actionsSpent > max && !lowered) fail(`actionsSpent ${s.actionsSpent} > ${max}`)
      if (s.actionsSpent < -MAX_EXTRA_ACTIONS) fail(`actionsSpent ${s.actionsSpent}`)
      const gained = s.actionsGained ?? 0
      if (gained < 0 || gained > MAX_EXTRA_ACTIONS) fail(`actionsGained ${gained}`)
      if (new Set(s.reactionsUsed).size !== s.reactionsUsed.length)
        fail(`a reaction twice: ${s.reactionsUsed.join(', ')}`)
      for (const { ability, counters } of abilityCounters(s, level))
        for (const c of counters)
          if (c.used < 0 || c.used > c.max) fail(`${ability.name} ${c.id} used ${c.used}/${c.max}`)
      for (const [k, u] of Object.entries(s.uses)) if (u.used < 0) fail(`uses ${k} ${u.used}`)
      if (s.mana.current < 0 || s.mana.current > s.mana.max)
        fail(`mana ${s.mana.current}/${s.mana.max}`)
      if (s.mana.temp < 0) fail(`temp mana ${s.mana.temp}`)
      if (s.tempHp < 0) fail(`temp HP ${s.tempHp}`)
      if (s.hp < 0 || s.hp > s.hpMax) fail(`HP ${s.hp}/${s.hpMax}`)
      if (s.wounds < 0 || (s.wounds > s.woundsMax && !lowered))
        fail(`wounds ${s.wounds}/${s.woundsMax}`)
      const soul = s.uses['Enduring Soul@hitDice']?.used ?? 0
      if (s.hitDiceUsed < -soul) fail(`hit dice ${s.hitDiceUsed}/${s.hitDice}`)
      if (s.dying && s.hp > 0) fail(`dying at ${s.hp} HP`)
      const res = sheetResource(s, level)
      if (s.resource.count < 0) fail(`resource count ${s.resource.count}`)
      const unbounded =
        res?.kind === 'uses' ||
        res?.kind === 'dice' ||
        s.abilities.some((a) => a.name === 'Kinetic Momentum')
      if (res && !unbounded && res.max > 0 && s.resource.count > res.max)
        fail(`${res.name} ${s.resource.count}/${res.max}`)
      if (s.resource.dice < 0) fail(`fury dice ${s.resource.dice}`)
      if (s.casting.actions < 0) fail(`casting ${s.casting.actions}`)
      if (s.summons.some((m) => m.hp < 0)) fail('a summon below 0 HP')
      if (!s.concentration && s.effects.some((e) => e.ends.includes('concentration')))
        fail(`concentration effect without concentration: ${s.effects.map((e) => e.source)}`)
      if (s.hp === 0 && s.effects.some((e) => e.ends.includes('zeroHp')))
        fail(`zeroHp effect at 0 HP: ${s.effects.map((e) => e.source)}`)
      if (!s.inEncounter) {
        const left = s.effects.filter((e) =>
          e.ends.some((x) => ['encounter', 'turn', 'turnEnd'].includes(x)),
        )
        if (left.length && after === 'endEncounter')
          fail(`effects after combat: ${left.map((e) => e.source)}`)
        if (after === 'endEncounter') {
          const still = Object.entries(s.conditionEnds).filter(([n]) => s.conditions.includes(n))
          if (still.length) fail(`conditions after combat: ${still.map(([n, e]) => `${n}:${e}`)}`)
          const enc = (s.allyEffects ?? []).filter((e) =>
            ALLY_EFFECT_RULES[e.key].ends.includes('encounter'),
          )
          if (enc.length) fail(`ally effects after combat: ${enc.map((e) => e.key)}`)
        }
      }
      if (after === 'start') {
        const left = s.effects.filter((e) => e.ends.includes('turn'))
        if (left.length) fail(`turn effects after Start turn: ${left.map((e) => e.source)}`)
        const c = Object.entries(s.conditionEnds).filter(
          ([n, e]) => e === 'turnStart' && s.conditions.includes(n),
        )
        if (c.length) fail(`turnStart conditions after Start turn: ${c.map(([n]) => n)}`)
      }
      if (after === 'end') {
        const left = s.effects.filter((e) => e.ends.includes('turnEnd'))
        if (left.length) fail(`turnEnd effects after End turn: ${left.map((e) => e.source)}`)
        const c = Object.entries(s.conditionEnds).filter(
          ([n, e]) => e === 'turnEnd' && s.conditions.includes(n) && !hold.includes(n),
        )
        if (c.length) fail(`turnEnd conditions after End turn: ${c.map(([n]) => n)}`)
        if (s.actionsSpent > 0 && !Object.keys(s.uses).some((k) => /@(?:stolen|cooldown)$/.test(k)))
          fail(`actions not back at End turn: ${s.actionsSpent}`)
      }
      // A dead hero's Safe Rest does nothing (party session 2): only Resurrect brings them back.
      if (after === 'rest' && !isDead(s)) {
        if (s.effects.length) fail(`effects after a Safe Rest: ${s.effects.map((e) => e.source)}`)
        for (const { ability, counters } of abilityCounters(s, level))
          for (const c of counters) if (c.used) fail(`${ability.name} not back after a Safe Rest`)
        if (s.mana.current !== s.mana.max) fail('mana not back after a Safe Rest')
      }
      const text = json(s)
      const loaded = JSON.parse(text)
      if (json(loaded) !== text) fail('sheet does not round-trip through JSON')
      const normal = normalizeSheet('nimble', JSON.parse(text))
      if (json(normal) !== text) fail(`sheet changes on load: ${diff(loaded, normal)}`)
      for (const line of said) if (/undefined|NaN|\[object/.test(line)) fail(`said: ${line}`)
      said.length = 0
    }

    function useTile(t: BattleTile) {
      if (t.upcast) {
        const top = t.upcast.cap ?? t.upcast.max
        t.upcast.set(int(r, t.upcast.min ?? t.upcast.at, Math.max(t.upcast.min ?? 0, top)))
      }
      if (t.amount)
        t.amount.set(int(r, t.amount.min ?? 1, Math.max(t.amount.min ?? 1, t.amount.max)))
      const fresh = board.actions.value.find((x) => x.key === t.key)
      if (!fresh || fresh.unavailable) return
      if (fresh.choices) {
        const ok = fresh.choices.filter((c) => !c.unavailable)
        if (!ok.length) return
        const c = pick(r, ok)
        move = `${t.name} → ${c.label}`
        c.use()
        return
      }
      fresh.use()
      if (board.prompt.value) board.submitDice(Array.from({ length: 6 }, () => int(r, 1, 6)))
    }

    for (step = 0; step < steps; step++) {
      const s = S()
      const level = L()
      const roll = r()
      const tiles = board.actions.value
      const ready = tiles.filter((t) => t.unavailable === '' && !t.stepFix)
      const offered = turnSteps({
        inEncounter: s.inEncounter,
        turnActive: s.turnActive,
        turnDone: s.turnDone,
        ownDice: s.ownDice,
        awaitingInitiative: s.awaitingInitiative,
        gmEncounter: false,
        myTurn: false,
      })
      let after = ''
      hold = [...(s.conditionHold ?? [])]
      if (roll < 0.45 && ready.length) {
        const t = pick(r, ready)
        move = t.name
        const before = json(s)
        const undoing = r() < 0.15
        const shown = undoing ? offer(tiles) : ''
        said.length = 0
        useTile(t)
        const changed = json(S()) !== before
        const failed = (m: string) => FAILED.test(m.replace(/^[^:]{1,40}:\s*/, ''))
        if (!changed && (!said.length || said.every(failed)))
          fail(`Ready tile did nothing${said.length ? `: ${said.join(' / ')}` : ''}`)
        if (undoing && changed) {
          if (undo.label.value) undo.undo()
          else fail('a change with no Undo')
          if (json(S()) !== before)
            fail(`Undo did not restore the sheet: ${diff(JSON.parse(before), S())}`)
          const back = offer(board.actions.value)
          if (back !== shown) fail(`Undo left the board different: ${diffOffer(shown, back)}`)
          move += ' + Undo'
        }
      } else if (roll < 0.52) {
        const blocked = tiles.filter((t) => t.unavailable !== '' && !t.stepFix)
        if (!blocked.length) continue
        const t = pick(r, blocked)
        move = `blocked ${t.name} (${t.unavailable})`
        const before = json(s)
        guarded(t)
        if (json(S()) !== before)
          fail(`a blocked tile changed the sheet: ${diff(JSON.parse(before), S())}`)
      } else if (roll < 0.7 && offered.length) {
        const st = pick(r, offered)
        move = st
        if (st === 'encounter') say(beginEncounter(s, level))
        else if (st === 'initiative')
          say(initiativeRoll(s, level, Math.random, s.ownDice ? int(r, 1, 25) : undefined).message)
        else if (st === 'start') say(startTurn(s, level))
        else if (st === 'end') {
          say(endTurn(s, level))
          if (S().lastTurn) S().lastTurn!.round = round
        } else if (st === 'round') {
          round++
          say(newRound(s, level))
        } else if (st === 'endEncounter') {
          round = 1
          say(endEncounter(s, level))
        }
        after = st
      } else if (roll < 0.74 && s.lastTurn && turnToResume(s, round)) {
        move = 'GM Previous turn'
        say(resumeTurn(s))
      } else if (roll < 0.8) {
        const amount = r() < 0.75 ? -int(r, 1, Math.max(2, Math.ceil(s.hpMax / 2))) : int(r, 1, 20)
        const crit = amount < 0 && r() < 0.2
        move = `GM ${amount < 0 ? 'damage' : 'heal'} ${Math.abs(amount)}${crit ? ' crit' : ''}`
        say(applyHpChange(s, level, { amount, crit } as never))
      } else if (roll < 0.85) {
        const name = pick(r, GM_CONDITIONS)
        const add = !s.conditions.includes(name) || r() < 0.2
        move = `GM ${add ? 'adds' : 'removes'} ${name}`
        say(applyConditionChange(s, { condition: name, add } as never))
      } else if (roll < 0.89) {
        const name =
          r() < 0.15 ? `Ends ${pick(r, ['Electrocharge', 'Flying', 'Warded'])}` : pick(r, ALLY)
        const value = r() < 0.6 ? int(r, 1, 8) : undefined
        move = `ally ${name}${value ? ` #${value}` : ''}`
        const e = parseAllyEffect(nimbleAllyCode(name, value))
        if (e) say(receiveNimbleAlly(s, e, pick(r, ['Thorne', 'Lark'])).line)
      } else if (roll < 0.92 && !s.inEncounter) {
        if (r() < 0.6) {
          move = 'Field Rest'
          say(fieldRest(s, { dice: int(r, 1, 3), camp: r() < 0.3 }))
        } else {
          move = 'Safe Rest'
          say(safeRest(s, level))
          after = 'rest'
        }
      } else if (roll < 0.95) {
        move = 'Reconfigure'
        reconfigure()
      } else if (roll < 0.975 && level < 20) {
        move = `level up to ${level + 1}`
        levelUp(r, s, level + 1, run.sub)
        draft.value.level = level + 1
      } else if (level > 1 && canRestore(s, level - 1)) {
        move = `level down to ${level - 1}`
        lowerNimbleLevel(s, level, level - 1)
        draft.value.level = level - 1
        lowered = true
      } else continue
      if (trace) log.push(`${step} ${move}`)
      check(after)
      if (problems.length) break
    }

    function say(m: string) {
      if (m) said.push(m)
    }

    function reconfigure() {
      const s = S()
      const level = L()
      if (level < 2) return
      const target = int(r, 1, level - 1)
      if (!canRestore(s, target)) return
      const before = json(s)
      const recorded = Object.fromEntries((s.levelHistory ?? []).map((e) => [e.level, e.nimble!]))
      const copy = JSON.parse(before) as NimbleSheet
      restoreLevel(copy, target)
      syncCompanions(copy)
      for (let l = target + 1; l <= level; l++) applyNimbleLevel(copy, l, recorded[l]!)
      keepPlayState(copy, JSON.parse(before))
      keepResource(copy, level, resourceState(JSON.parse(before), level))
      const after = replayed(copy)
      if (after !== replayed(JSON.parse(before)))
        fail(`Reconfigure to ${target} and back changed: ${diff(JSON.parse(before), copy)}`)
    }
  })
  if (trace && problems.length) problems.push(...log.slice(-25))
  return problems
}

/** A sheet with its level snapshots' live fields left out: a restore never reads them. */
function replayed(sheet: NimbleSheet): string {
  const live = (b: Record<string, unknown>) => {
    const { mana, resource, ...rest } = b as { mana?: object; resource?: object }
    void mana
    void resource
    return rest
  }
  return json({
    ...sheet,
    levelHistory: (sheet.levelHistory ?? []).map((e) => ({ ...e, before: live(e.before) })),
  })
}

function diffOffer(a: string, b: string): string {
  const x = a.split('|')
  const y = b.split('|')
  const out = [
    ...x.filter((t) => !y.includes(t)).map((t) => `-${t}`),
    ...y.filter((t) => !x.includes(t)).map((t) => `+${t}`),
  ]
  return out.slice(0, 6).join(' ')
}

/** The top-level fields (and `uses` keys) that differ between two sheets. */
export function diff(a: Record<string, unknown>, b: object): string {
  const bb = b as Record<string, unknown>
  const out: string[] = []
  for (const k of new Set([...Object.keys(a), ...Object.keys(bb)])) {
    if (json(a[k]) === json(bb[k])) continue
    if (k === 'uses' || k === 'levelHistory') {
      const x = (a[k] ?? {}) as Record<string, unknown>
      const y = (bb[k] ?? {}) as Record<string, unknown>
      for (const u of new Set([...Object.keys(x), ...Object.keys(y)])) {
        if (json(x[u]) === json(y[u])) continue
        if (k === 'levelHistory') {
          const xb = ((x[u] ?? {}) as { before?: Record<string, unknown> }).before ?? {}
          const yb = ((y[u] ?? {}) as { before?: Record<string, unknown> }).before ?? {}
          out.push(`${k}.${u}.before {${diff(xb, yb)}}`)
        } else out.push(`${k}.${u}: ${json(x[u])} → ${json(y[u])}`)
      }
    } else out.push(`${k}: ${json(a[k])?.slice(0, 160)} → ${json(bb[k])?.slice(0, 160)}`)
  }
  return out.slice(0, 5).join('; ')
}
