// Effects one Nimble hero gives another that the receiving hero's own sheet keeps and applies:
// Songweaver's Inspiration and the Gnome's Optimistic reroll a die, Shining Mandate adds a
// Judgment Die to the next attack, Courage! keeps the hero at 1 HP, Shield Wall lends the
// Commander's shield, Move it! Move it! gives advantage on Initiative and +3 speed for 1 round,
// and an action given for the next turn (Unparalleled Tactics, As One!) waits for it. They
// arrive through `hero_effects` as "ally:nimble:<name>#<value>" (utils/allyEffects.ts) and are
// kept in `sheet.allyEffects`.
import type { NimbleAllyEffect, NimbleAllyEffectKey, NimbleSheet } from '~/types/sheets'

type Holder = Pick<NimbleSheet, 'conditions'> & { allyEffects?: NimbleAllyEffect[] }

/** When an ally effect ends on its own, besides being spent. */
export type AllyEffectEnd = 'turnStart' | 'round' | 'encounter' | 'rest'

/** The names a giver sends, by what they become on the receiving sheet. */
export const ALLY_EFFECT_NAMES = {
  inspiration: 'Inspiration',
  inspirationAdvantage: 'Inspiration (advantage)',
  inspirationSure: 'Inspiration (can’t fail)',
  reroll: 'Optimistic',
  mandate: 'Shining Mandate',
  courage: 'Courage',
  shieldWall: 'Shield Wall',
  moveIt: 'Move it',
  moveItFly: 'Move it (fly)',
  action: 'Action',
  nextAction: 'Action next turn',
  tempHp: 'Temp HP',
  holdTheLine: 'Hold the Line',
  coordinated: 'Coordinated Strike',
  coordinatedAdvantage: 'Coordinated Strike (advantage)',
  coordinatedClean: 'Coordinated Strike (no disadvantage)',
} as const

interface AllyEffectRule {
  /** The ability's name as the books print it. */
  name: string
  ends: AllyEffectEnd[]
  /** What it does, for the chip and its tooltip. */
  does: (e: NimbleAllyEffect) => string
  /** When it ends, said on the chip. */
  until: string
}

export const ALLY_EFFECT_RULES: Record<NimbleAllyEffectKey, AllyEffectRule> = {
  inspiration: {
    name: 'Songweaver’s Inspiration',
    ends: ['encounter', 'rest'],
    does: (e) =>
      `Reroll a single die of an attack or save and keep either result${e.adv ? ', rolling the reroll with advantage' : ''}${e.sure ? '; it can’t fail: the attack hits or the save succeeds (I’m So Famous!)' : ''}${e.value ? `; on a rerolled attack, +${e.value} damage (Heroic Ballad)` : ''}.`,
    until: 'Until used or the encounter ends',
  },
  reroll: {
    name: 'Optimistic',
    ends: ['encounter', 'rest'],
    does: () => 'Reroll any single die and keep either result.',
    until: 'Until used or the encounter ends',
  },
  mandate: {
    name: 'Shining Mandate',
    ends: ['encounter', 'rest'],
    does: (e) => `Roll a d${e.value ?? 6} Judgment Die and add it to your next attack.`,
    until: 'Until your next attack',
  },
  courage: {
    name: 'Courage!',
    ends: ['encounter', 'rest'],
    does: () => 'When you would drop to 0 HP, your HP is set to 1 instead.',
    until: 'Until it saves you or the encounter ends',
  },
  'shield-wall': {
    name: 'Shield Wall',
    ends: ['encounter', 'rest'],
    does: (e) =>
      `+${e.value ?? 0} armor: the benefits of their shield while you are within 2 spaces of them.`,
    until: 'Within 2 spaces, this encounter',
  },
  'move-it': {
    name: 'Move it! Move it!',
    ends: ['round', 'encounter', 'rest'],
    does: (e) =>
      `Advantage on your Initiative roll and +${e.value ?? 3} speed${e.fly ? '; you can fly' : ''}.`,
    until: 'For 1 round',
  },
  'next-action': {
    name: 'An extra action',
    ends: ['encounter', 'rest'],
    does: (e) => `+${e.value ?? 1} action${(e.value ?? 1) === 1 ? '' : 's'} on your next turn.`,
    until: 'At the start of your next turn',
  },
  status: {
    name: 'Status',
    ends: [],
    does: (e) => `${e.status} is on in your conditions.`,
    until: 'Until it ends in your conditions',
  },
}

/** The ally effects the hero holds now (statuses only while their condition is on). */
export function allyEffects(sheet: Holder): NimbleAllyEffect[] {
  return (sheet.allyEffects ?? []).filter(
    (e) => e.key !== 'status' || (!!e.status && sheet.conditions.includes(e.status)),
  )
}

/** Warding Bond's warder (the latest one), while Warded is on and the server named their hero. */
export function warderOf(sheet: Holder): { id: string; name: string } | null {
  const held = allyEffects(sheet).filter((e) => e.status === 'Warded' && e.fromId)
  const last = held[held.length - 1]
  return last?.fromId ? { id: last.fromId, name: last.from } : null
}

/** Keeps an ally effect; a second one of the same kind from the same giver replaces the first. */
export function holdAllyEffect(sheet: NimbleSheet, e: NimbleAllyEffect): void {
  const kept = (sheet.allyEffects ?? []).filter(
    (x) => !(x.key === e.key && x.from === e.from && x.status === e.status),
  )
  sheet.allyEffects = [...kept, e]
}

/** Takes the first held effect of a kind off the sheet (it was spent); null if none. */
export function spendAllyEffect(
  sheet: NimbleSheet,
  key: NimbleAllyEffectKey,
  from?: string,
): NimbleAllyEffect | null {
  const list = sheet.allyEffects ?? []
  const i = list.findIndex((e) => e.key === key && (from === undefined || e.from === from))
  if (i < 0) return null
  const [spent] = list.splice(i, 1)
  sheet.allyEffects = [...list]
  return spent ?? null
}

/** Removes one held effect (the player stepped out of Shield Wall's 2 spaces). */
export function dropAllyEffect(sheet: NimbleSheet, e: NimbleAllyEffect): void {
  sheet.allyEffects = (sheet.allyEffects ?? []).filter(
    (x) => !(x.key === e.key && x.from === e.from && x.status === e.status),
  )
}

/** Ends the effects that end at `when`; returns the sheet's line (empty when none ended). */
export function expireAllyEffects(sheet: NimbleSheet, when: AllyEffectEnd): string {
  const list = sheet.allyEffects ?? []
  const gone = list.filter(
    (e) =>
      ALLY_EFFECT_RULES[e.key].ends.includes(when) ||
      (e.key === 'status' && (!e.status || !sheet.conditions.includes(e.status))),
  )
  if (!gone.length) return ''
  sheet.allyEffects = list.filter((e) => !gone.includes(e))
  const named = gone.filter((e) => e.key !== 'status')
  return named.length
    ? ` Ended: ${named.map((e) => `${ALLY_EFFECT_RULES[e.key].name} (${e.from})`).join(', ')}.`
    : ''
}

/** Actions given for this turn (Unparalleled Tactics, As One!): taken off the sheet at Start turn. */
export function takeNextTurnActions(sheet: NimbleSheet): { actions: number; note: string } {
  const list = (sheet.allyEffects ?? []).filter((e) => e.key === 'next-action')
  if (!list.length) return { actions: 0, note: '' }
  sheet.allyEffects = (sheet.allyEffects ?? []).filter((e) => e.key !== 'next-action')
  const actions = list.reduce((n, e) => n + (e.value ?? 1), 0)
  return {
    actions,
    note: ` +${actions} action${actions === 1 ? '' : 's'} from ${list.map((e) => e.from).join(', ')}.`,
  }
}

/** Shield Wall's armor: the best shield an ally lends (shields don't stack). */
export function allyArmor(sheet: Holder): { armor: number; note: string } {
  const wall = allyEffects(sheet)
    .filter((e) => e.key === 'shield-wall')
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0))[0]
  return wall?.value
    ? { armor: wall.value, note: `Shield Wall from ${wall.from} +${wall.value}` }
    : { armor: 0, note: '' }
}

/** Move it! Move it!'s speed and flying, while it lasts. */
export function allySpeed(sheet: Holder): { plus: number; fly: boolean; note: string } {
  const move = allyEffects(sheet).find((e) => e.key === 'move-it')
  if (!move) return { plus: 0, fly: false, note: '' }
  const plus = move.value ?? 3
  return { plus, fly: !!move.fly, note: `+${plus} (Move it! Move it! from ${move.from})` }
}

/** Move it! Move it!: advantage on the Initiative roll. */
export function allyInitiativeAdvantage(sheet: Holder): string {
  return allyEffects(sheet).find((e) => e.key === 'move-it')?.from ?? ''
}

export type RerollKind = 'attack' | 'save' | 'skill'

/** Held effects that can reroll a die of this kind of roll: Inspiration (attacks, saves), Optimistic (any). */
export function allyRerolls(sheet: Holder, kind: RerollKind): NimbleAllyEffect[] {
  return allyEffects(sheet).filter(
    (e) => e.key === 'reroll' || (e.key === 'inspiration' && kind !== 'skill'),
  )
}

/** "Reroll with Lark's Inspiration". */
export function rerollLabel(e: NimbleAllyEffect): string {
  return `Reroll with ${e.from}’s ${e.key === 'reroll' ? 'Optimistic' : 'Inspiration'}`
}

/** The kept die a reroll should take: the Primary Die when it missed, else the lowest kept die. */
export function rerollPick(dice: number[], dropped: number[], primary: number): number {
  const kept = dice.map((v, i) => ({ v, i })).filter((d) => !dropped.includes(d.i))
  if (!kept.length) return -1
  const first = kept.find((d) => d.i === primary)
  if (first && first.v === 1) return first.i
  return kept.reduce((low, d) => (d.v < low.v ? d : low)).i
}

/** One chip for the "Ally effects" strip: who gave it, what it does and when it ends. */
export interface AllyChip {
  effect: NimbleAllyEffect
  label: string
  from: string
  does: string
  until: string
}

export function allyChips(sheet: Holder): AllyChip[] {
  return allyEffects(sheet).map((e) => {
    const rule = ALLY_EFFECT_RULES[e.key]
    const label =
      e.key === 'status'
        ? (e.status ?? '')
        : e.key === 'mandate'
          ? `${rule.name} d${e.value ?? 6}`
          : e.key === 'shield-wall'
            ? `${rule.name} +${e.value ?? 0}`
            : e.key === 'next-action'
              ? `+${e.value ?? 1} action next turn`
              : e.key === 'inspiration'
                ? 'Inspiration'
                : rule.name
    return { effect: e, label, from: e.from, does: rule.does(e), until: rule.until }
  })
}

// --- What a giver sends ---------------------------------------------------------------

const has = (sheet: NimbleSheet, pattern: RegExp) =>
  sheet.abilities.some((a) => pattern.test(a.desc))

const HEROIC_BALLAD =
  /\bWhen used to reroll an ally’s attack, your Songweaver’s Inspiration also grants them \+WIL damage\b/
const UNFAILING_COURAGE =
  /\bYour Songweaver’s Inspiration allows your target to roll with advantage\b/
const FIRE_IN_MY_BONES =
  /\bYour Songweaver’s Inspiration also grants your target 1 additional action\b/
const SO_FAMOUS = /\bYour Songweaver’s Inspiration cannot fail \(your target succeeds\)/
const INSPIRING_PRESENCE =
  /\bWhenever you use Songweaver’s Inspiration, your allies within 12 spaces who can hear you gain WIL temp HP\b/

/** One `hero_effects` row to send: its name and value, and who gets it. */
export interface AllyGift {
  name: string
  value?: number
  to: 'ally' | 'all'
}

/**
 * Songweaver's Inspiration for an ally: the reroll (with advantage from Unfailing Courage, sure to
 * succeed from I'm So Famous!, +WIL damage from Heroic Ballad), an action (Fire in my Bones) and WIL temp HP to every ally
 * (Inspiring Presence).
 */
export function inspirationGifts(sheet: NimbleSheet): AllyGift[] {
  const wil = Math.max(0, sheet.stats.WIL)
  return [
    {
      name: has(sheet, SO_FAMOUS)
        ? ALLY_EFFECT_NAMES.inspirationSure
        : has(sheet, UNFAILING_COURAGE)
          ? ALLY_EFFECT_NAMES.inspirationAdvantage
          : ALLY_EFFECT_NAMES.inspiration,
      ...(has(sheet, HEROIC_BALLAD) && wil ? { value: wil } : {}),
      to: 'ally',
    },
    ...(has(sheet, FIRE_IN_MY_BONES)
      ? [{ name: ALLY_EFFECT_NAMES.action, value: 1, to: 'ally' as const }]
      : []),
    ...(has(sheet, INSPIRING_PRESENCE) && wil
      ? [{ name: ALLY_EFFECT_NAMES.tempHp, value: wil, to: 'all' as const }]
      : []),
  ]
}

const COORDINATED_ADVANTAGE =
  /\bAttacks made (?:from|with) your Coordinated Strikes? (?:also )?grant advantage\b/
const COORDINATED_CLEAN =
  /\bAttacks made (?:from|with) your Coordinated Strikes? (?:also )?(?:grant advantage and )?ignore (?:all )?disadvantage\b/
const AS_ONE = /\bYour chosen allies gain 1 additional action to use on their next turn\b/
const EVERY_ALLY =
  /\bThe first time each encounter you use Coordinated Strike, EVERY ally within 12 spaces gains \+1 action\b/
const ONE_ALLY =
  /\bThe first time each encounter you use Coordinated Strike, an ally who can hear you also gains 1 action to use on their next turn\b/

/**
 * Coordinated Strike! with an ally: their free attack (with advantage or ignoring disadvantage,
 * as the Commander's options say), and an action for their next turn (As One!, and Unparalleled
 * Tactics the first time each encounter, `rallied`) or one for every ally (its upgrade).
 */
export function coordinatedGifts(sheet: NimbleSheet, rallied: boolean): AllyGift[] {
  const advantage = has(sheet, COORDINATED_ADVANTAGE)
  const clean = has(sheet, COORDINATED_CLEAN)
  const next = (has(sheet, AS_ONE) ? 1 : 0) + (rallied && has(sheet, ONE_ALLY) ? 1 : 0)
  return [
    {
      name: advantage
        ? ALLY_EFFECT_NAMES.coordinatedAdvantage
        : clean
          ? ALLY_EFFECT_NAMES.coordinatedClean
          : ALLY_EFFECT_NAMES.coordinated,
      to: 'ally',
    },
    ...(next ? [{ name: ALLY_EFFECT_NAMES.nextAction, value: next, to: 'ally' as const }] : []),
    ...(rallied && has(sheet, EVERY_ALLY)
      ? [{ name: ALLY_EFFECT_NAMES.action, value: 1, to: 'all' as const }]
      : []),
  ]
}

const MOVE_IT =
  /\bWhen you roll Initiative you may give yourself and an ally advantage on the roll and \+3 speed for 1 round\b/
const STAND_FAST = /\bWhen you roll Initiative, grant allies temp HP equal to your STR\+WIL\b/
const OPTIMISTIC =
  /\bAllow an ally within Reach 6 to reroll any single die; resets when you are healed to your max HP\b/
export const OPTIMISTIC_USED = 'Optimistic~used'

/** Move it! Move it! (Borne upon the Wind: flying too), when the hero has it. */
export function moveItGift(sheet: NimbleSheet, fly: boolean): AllyGift | null {
  if (!has(sheet, MOVE_IT)) return null
  return {
    name: fly ? ALLY_EFFECT_NAMES.moveItFly : ALLY_EFFECT_NAMES.moveIt,
    value: 3,
    to: 'ally',
  }
}

/** Stand Fast, Friends!: STR+WIL temp HP for every ally, when the hero has it. */
export function standFastGift(sheet: NimbleSheet): AllyGift | null {
  if (!has(sheet, STAND_FAST)) return null
  const n = Math.max(0, sheet.stats.STR + sheet.stats.WIL)
  return n ? { name: ALLY_EFFECT_NAMES.tempHp, value: n, to: 'all' } : null
}

/** The Gnome's Optimistic: whether the hero has it, and why it can't be given now. */
export function optimistic(sheet: NimbleSheet): { why: string } | null {
  if (!has(sheet, OPTIMISTIC) && sheet.ancestrySlug !== 'gnome') return null
  return { why: sheet.uses[OPTIMISTIC_USED]?.used ? 'Used until healed to max HP' : '' }
}
