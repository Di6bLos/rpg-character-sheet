/**
 * Availability and grouping of the actions on the battle board. Pure presentation: rolls,
 * costs and triggers stay in the Nimble and 5e composables; `unavailable` only explains why
 * something is greyed out, and the sheet and the board share the same rule.
 */
import { oddsLabel } from './nimbleConditions'

export type ActionGroup = 'attack' | 'support' | 'react'
export type ActionKind = 'weapon' | 'spell' | 'ability' | 'reaction' | 'summon' | 'core'
/** `skill` lists the hero's skill checks (useBoardChecks), not action tiles. */
export type ActionFilter = 'ready' | 'all' | 'attack' | 'spell' | 'react' | 'ability'

export interface BattleAction {
  key: string
  name: string
  kind: ActionKind
  group: ActionGroup
  tier: number | null
  actions: number
  mana: number
  dice: string
  detail: string
  desc: string
  school: string | null
  /** 5e: what it takes ("Action", "Bonus Action", "Reaction"), shown in place of pips and mana. */
  cost?: string
  /** 5e: the spell level's name ("Cantrip", "2nd level"), in place of "Tier N". */
  tierLabel?: string
  /** Usable while it isn't your turn (reactions, paid off-turn casts). */
  offTurn: boolean
  /** Why it can't be used right now; '' when it can. */
  unavailable: string
  /**
   * Unavailable only until its own stepper is raised (a powered tile at 0 Mana Dice): it stays in
   * Ready now so the stepper can be reached.
   */
  stepFix?: boolean
}

export interface ActionSection {
  id: string
  title: string
  actions: BattleAction[]
}

/**
 * Why a spell can't be cast now, in priority order: a condition, not your turn, already used,
 * mid-cast, no actions, not enough mana (or minions); '' when it can be cast.
 */
export function castReason(
  s: {
    used?: boolean
    busy?: boolean
    noActions?: boolean
    short?: boolean
    usesMinions?: boolean
    cost?: string
    /** What the spell needs that isn't there (you Charged, a Smoldering target). */
    needs?: string
  },
  ctx: { turnActive: boolean; incapacitated: string },
): string {
  if (ctx.incapacitated) return ctx.incapacitated
  if (!ctx.turnActive) return 'Not your turn'
  if (s.needs) return s.needs
  if (s.used) return 'Used this turn (1/turn)'
  if (s.busy) return 'Finish casting first'
  if (s.noActions) return 'No actions left'
  if (s.short) return s.usesMinions ? `Needs ${s.cost}` : 'Not enough mana'
  return ''
}

/**
 * 'Not your turn' for a spell while the hero waits for their turn in combat; '' otherwise.
 * Reaction spells and free (0-action) casts stay allowed, but a damaging spell is an
 * attack and waits whatever it costs (as castReason does).
 */
export function spellNotNow(
  s: { reaction: boolean; actions: number; damaging: boolean },
  ctx: { inEncounter: boolean; turnActive: boolean },
): string {
  const waiting = ctx.inEncounter && !ctx.turnActive
  if (!waiting || s.reaction) return ''
  return s.actions > 0 || s.damaging ? 'Not your turn' : ''
}

/**
 * Rules text with "KEY" read as the hero's number, as NimbleRulesText shows it ("1d12+KEY" →
 * "1d12+2"), for plain-text places like a tile's tooltip; unchanged without a key value.
 */
export function keyedText(text: string, key: { value: number } | null | undefined): string {
  if (!key) return text
  const num = key.value < 0 ? `−${-key.value}` : String(key.value)
  return text.replace(
    /(\+)?\bKEY\b/g,
    (_m, plus?: string) => (plus && key.value >= 0 ? '+' : '') + num,
  )
}

/** One way to cast a Nimble spell, as SpellCard's buttons offer them. */
export interface CastWay {
  /** '' the plain cast, 'blood' My Blood, My Power's Wound, else the alternate cost's key. */
  key: string
  label: string
  unavailable: string
}

/**
 * SpellCard's cast buttons as picks: the plain cast (`plain`: why it can't be cast now), My
 * Blood, My Power's Wound and each alternate cost (Invoke Chaos, temp HP, half your HP…),
 * each with why it can't be used now; '' when it can. A free alternate skips the turn and
 * action checks, as on the card, but no way gets past what stops every cast
 * (`useNimbleSpells.cast`): a condition that incapacitates, a 1/turn spell already cast, what
 * the spell needs. `hold` stops every way but the plain one (a summon at its max): the plain
 * cast's own reason already says it.
 */
export function castWays(
  s: {
    label: string
    bloodLabel: string
    alts: { key: string; label: string; why: string; free?: boolean }[]
    notNow: string
    needs: string
    busy: boolean
    noActions: boolean
    used?: boolean
    /** The condition that stops the hero acting ('' or absent when none). */
    incapacitated?: string
  },
  plain: string,
  hold = '',
): CastWay[] {
  const stopped = hold || castStopped(s)
  const held =
    stopped || s.notNow || (s.busy ? 'Finish casting first' : s.noActions ? 'No actions left' : '')
  return [
    { key: '', label: s.label, unavailable: plain },
    ...(s.bloodLabel ? [{ key: 'blood', label: s.bloodLabel, unavailable: held }] : []),
    ...s.alts.map((a) => ({
      key: a.key,
      label: a.label,
      unavailable: stopped || a.why || (a.free ? '' : held),
    })),
  ]
}

/**
 * What stops a spell however it's paid for, free casts included (`useNimbleSpells.cast`):
 * an incapacitating condition, a 1/turn spell already cast, what the spell needs; '' if nothing.
 */
export function castStopped(s: { needs: string; used?: boolean; incapacitated?: string }): string {
  return s.incapacitated || (s.used ? 'Used this turn (1/turn)' : '') || s.needs
}

/**
 * A limited use's tile name: its option's name, or the ability's, with the limit added when
 * the ability has more than one unnamed limit ("Cheat (per round)", "Cheat (per day)").
 */
export function counterName(
  ability: { name: string; counters: { name: string }[] },
  counter: { name: string; label: string },
): string {
  if (counter.name) return counter.name
  const unnamed = ability.counters.filter((c) => !c.name).length
  return unnamed > 1 ? `${ability.name} (${counter.label})` : ability.name
}

/** Runs an action's click only when it is available; a dimmed tile does nothing. */
export function guarded(a: BattleAction & { use: () => void }): void {
  if (a.unavailable === '') a.use()
}

/** Why a weapon can't be used now; '' when it can. */
export function weaponReason(w: { why: string; blocked: boolean }): string {
  if (w.why) return w.why
  return w.blocked ? 'Unavailable' : ''
}

/** Why a reaction can't be used now; '' when it can. */
export function reactionReason(r: { used: boolean; blocked: boolean; barred?: string }): string {
  if (r.used) return 'Used this round'
  if (r.barred) return r.barred
  return r.blocked ? 'No actions left' : ''
}

function slug(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

function section(title: string, actions: BattleAction[]): ActionSection {
  return { id: slug(title), title, actions }
}

function matches(filter: ActionFilter, a: BattleAction): boolean {
  switch (filter) {
    case 'attack':
      return a.group === 'attack'
    case 'spell':
      return a.kind === 'spell'
    case 'react':
      return a.group === 'react'
    case 'ability':
      return a.kind === 'ability' || a.kind === 'summon' || a.kind === 'core'
    default:
      return true
  }
}

/** A spell level's section title: "Cantrips", "Tier 2", or the tile's own ("2nd level"). */
function tierTitle(t: number, spells: BattleAction[]): string {
  if (t === 0) return 'Cantrips'
  return spells.find((a) => (a.tier ?? 0) === t)?.tierLabel ?? `Tier ${t}`
}

/**
 * Group the actions into the board's sections; empty sections are left out. The 5e core
 * actions (Dash, Dodge…) get a section of their own after Boost & support. `keep` is the
 * tile whose details are open: it stays in Ready now even when it stops being usable (an
 * upcast past the hero's mana), so its details don't vanish under the finger.
 */
export function sectionsFor(
  list: BattleAction[],
  filter: ActionFilter,
  query: string,
  onTurn: boolean,
  keep: string | null = null,
): ActionSection[] {
  const q = query.trim().toLowerCase()
  const found = q
    ? list.filter((a) => a.name.toLowerCase().includes(q) || a.desc.toLowerCase().includes(q))
    : list

  let sections: ActionSection[]
  if (filter === 'ready') {
    const kept = (a: BattleAction) => a.key === keep
    const open = found.filter((a) => a.unavailable === '' || a.stepFix || kept(a))
    sections = onTurn
      ? [
          section(
            'Attack',
            open.filter((a) => a.group === 'attack'),
          ),
          section(
            'Boost & support',
            open.filter((a) => a.group === 'support' && a.kind !== 'core'),
          ),
          section(
            'Core actions',
            open.filter((a) => a.kind === 'core'),
          ),
          section(
            'Reactions',
            open.filter((a) => a.group === 'react'),
          ),
        ]
      : [
          section(
            'Attack',
            open.filter((a) => a.group === 'attack'),
          ),
          section(
            'Off-turn',
            open.filter((a) => a.group === 'support' && (a.offTurn || a.stepFix || kept(a))),
          ),
          section(
            'Reactions',
            open.filter((a) => a.group === 'react'),
          ),
        ]
  } else {
    const shown = found.filter((a) => matches(filter, a))
    const spells = shown.filter((a) => a.kind === 'spell')
    const tiers = [...new Set(spells.map((a) => a.tier ?? 0))].sort((x, y) => x - y)
    sections = [
      section(
        'Weapons',
        shown.filter((a) => a.kind === 'weapon'),
      ),
      section(
        'Class abilities',
        shown.filter((a) => a.kind === 'ability' || a.kind === 'summon'),
      ),
      section(
        'Core actions',
        shown.filter((a) => a.kind === 'core'),
      ),
      section(
        'Reactions',
        shown.filter((a) => a.group === 'react'),
      ),
      ...tiers.map((t) =>
        section(
          tierTitle(t, spells),
          spells.filter((a) => (a.tier ?? 0) === t),
        ),
      ),
    ]
  }
  return sections.filter((s) => s.actions.length > 0)
}

/** The one-line note under the Ready now list. */
export function readyNote(
  list: BattleAction[],
  ctx: { onTurn: boolean; actionsLeft: number; mana: number | null },
): string {
  if (!ctx.onTurn) return 'Not your turn · only reactions and off-turn options'
  const hidden = list.filter((a) => a.unavailable !== '').length
  const parts = [`${ctx.actionsLeft} ${ctx.actionsLeft === 1 ? 'action' : 'actions'} left`]
  if (ctx.mana !== null) parts.push(`${ctx.mana} mana`)
  if (hidden > 0) parts.push(`hiding ${hidden} you can't use now`)
  return parts.join(' · ')
}

/** What a 5e hero has left of the turn (SRD 5.2.1 p. 13). */
export interface Dnd5eTurnLeft {
  actions: number
  bonus: boolean
  reaction: boolean
  movement: { used: number; max: number } | null
}

/**
 * A 5e turn's economy as words: "1 action left · Bonus Action used · Reaction ready · 20 ft to
 * move" (the Turn panel's and turn bar's note, and the start of the Ready now line).
 */
export function dnd5eTurnLeft(t: Dnd5eTurnLeft): string {
  const parts = [
    t.actions > 0 ? `${t.actions} ${t.actions === 1 ? 'action' : 'actions'} left` : 'Action used',
    t.bonus ? 'Bonus Action ready' : 'Bonus Action used',
    t.reaction ? 'Reaction ready' : 'Reaction used',
  ]
  if (t.movement) parts.push(`${Math.max(0, t.movement.max - t.movement.used)} ft to move`)
  return parts.join(' · ')
}

/**
 * The 5e line under Ready now: the action, Bonus Action and Reaction left and the movement, or
 * what's open off your turn.
 */
export function dnd5eReadyNote(
  list: BattleAction[],
  ctx: Dnd5eTurnLeft & { onTurn: boolean },
): string {
  if (!ctx.onTurn)
    return `Not your turn · ${ctx.reaction ? 'Reaction ready' : 'Reaction used'} · only reactions and free options`
  const hidden = list.filter((a) => a.unavailable !== '').length
  const parts = [dnd5eTurnLeft(ctx)]
  if (hidden > 0) parts.push(`hiding ${hidden} you can't use now`)
  return parts.join(' · ')
}

const VERB: Record<ActionKind, string> = {
  spell: 'Cast',
  weapon: 'Attack with',
  reaction: 'React:',
  summon: 'Command',
  ability: 'Use',
  core: 'Take',
}

/**
 * The big button in an action's details (touch): what it does, e.g. "Cast Arc Lightning · 3d8",
 * disabled with the reason while the action is unavailable.
 */
export function tileButton(tile: BattleAction): {
  label: string
  disabled: boolean
  reason: string
} {
  const label = `${VERB[tile.kind]} ${tile.name}${tile.dice ? ` · ${tile.dice}` : ''}`
  return { label, disabled: tile.unavailable !== '', reason: tile.unavailable }
}

const KIND: Record<ActionKind, string> = {
  weapon: 'Weapon',
  spell: 'Spell',
  ability: 'Ability',
  reaction: 'Reaction',
  summon: 'Summon',
  core: 'Core action',
}

/** A tile's second line: the kind (or a spell's tier or level), school and one detail. */
export function tileSub(a: BattleAction): string {
  const t = a.tier
  const spell = t === null ? '' : t === 0 ? 'Cantrip' : (a.tierLabel ?? `Tier ${t}`)
  return [a.kind === 'spell' ? spell : KIND[a.kind], a.school, a.detail].filter(Boolean).join(' · ')
}

/** An attack's odds as the sheet computes them (the attack card's Odds: rushed, advantage, why). */
export interface ActionOdds {
  rushed: number
  advantage: number
  why: string
}

/** The odds line under the details' Use button: "+1 disadvantage (Rushed)"; '' for even odds. */
export function oddsLine(odds: ActionOdds | undefined): string {
  const text = odds ? oddsLabel(odds.rushed, odds.advantage) : ''
  return text && odds?.why ? `${text} (${odds.why})` : text
}

/** What a tile lets the player choose an amount of before using it (see `tileSteps`). */
export interface StepSource {
  upcast?: {
    at: number
    min?: number
    max: number
    cap?: number
    capWhy?: string
    set: (n: number) => void
  }
  castWith?: {
    options: { key: string; label: string }[]
    at: string
    short: string
    set: (key: string) => void
  }
  amount?: {
    at: number
    min?: number
    max: number
    set: (n: number) => void
    label?: string
    show?: string
  }
  manaDice?: { at: number; max: number; die: number; label: string; set: (n: number) => void }
}

/**
 * One "− N +" control on a tile's face: `text` is what it shows ("2d4", "T3", "L2", "×4"),
 * `hint` its tooltip ("2 / 3 available"); − stops at `min`, + at `top`, greyed with `upWhy`.
 */
export interface TileStep {
  key: string
  label: string
  text: string
  hint: string
  at: number
  min: number
  top: number
  upWhy: string
  set: (n: number) => void
}

/**
 * The tile-face steppers of a tile: readied Mana Dice, an upcast tier (up to what the hero can
 * pay for), a 5e cast-with option and a chosen amount to spend. Each drives the same field the
 * details card and the hero column set, so all of them stay in step.
 */
export function tileSteps(t: StepSource): TileStep[] {
  const out: TileStep[] = []
  const m = t.manaDice
  if (m)
    out.push({
      key: 'manaDice',
      label: `${m.label} readied`,
      text: `${m.at}d${m.die}`,
      hint: `${m.label}: ${m.at} / ${m.max} available`,
      at: m.at,
      min: 0,
      top: m.max,
      upWhy: m.max ? `All ${m.max} ${m.label} readied` : `No ${m.label} left`,
      set: m.set,
    })
  const u = t.upcast
  if (u) {
    const top = Math.min(u.max, Math.max(u.at, u.cap ?? u.max))
    out.push({
      key: 'upcast',
      label: 'Cast tier',
      text: `T${u.at}`,
      hint: `Cast at tier ${u.at} (tier ${u.min ?? 0}–${u.max})`,
      at: u.at,
      min: u.min ?? 0,
      top,
      upWhy: top < u.max ? (u.capWhy ?? 'Not enough mana') : `Tier ${u.max} is your highest`,
      set: u.set,
    })
  }
  const c = t.castWith
  if (c && c.options.length > 1) {
    const at = Math.max(
      0,
      c.options.findIndex((o) => o.key === c.at),
    )
    out.push({
      key: 'castWith',
      label: 'Cast with',
      text: c.short,
      hint: `Cast with: ${c.options[at]?.label ?? c.short}`,
      at,
      min: 0,
      top: c.options.length - 1,
      upWhy: 'No higher way to cast it',
      set: (n) => {
        const o = c.options[n]
        if (o) c.set(o.key)
      },
    })
  }
  const a = t.amount
  if (a)
    out.push({
      key: 'amount',
      label: a.label ?? 'Amount to spend',
      text: a.show ?? `×${a.at}`,
      hint: `${a.label ?? 'Amount to spend'}: ${a.at} / ${a.max} available`,
      at: a.at,
      min: a.min ?? 1,
      top: a.max,
      upWhy: `${a.max} is the most`,
      set: a.set,
    })
  return out
}
