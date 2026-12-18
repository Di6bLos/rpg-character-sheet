// Every action of the Nimble hero in the current sheet editor as one flat list of
// battle-board tiles. Nothing here is a rule: availability comes from the fields
// the sheet panels already read (via utils/battleActions.ts), and each tile's
// `use` is the exact call the matching sheet button makes.
import { WEAPON_PROPERTIES } from '~/data/nimble/core'
import type { NimbleSheet, NimbleStat } from '~/types/sheets'
import {
  castStopped,
  castWays,
  counterName,
  reactionReason,
  weaponReason,
  type ActionOdds,
  type BattleAction,
} from '~/utils/battleActions'
import { abilityBaseName, keyStatValue } from '~/utils/nimbleBuild'
import { conditionMods } from '~/utils/nimbleConditions'
import {
  abilityCounters,
  namedTrigger,
  triggerWhy,
  costLabel,
  costShort,
  counterCost,
  encounterMana,
  freeMove,
  isDead,
  manaCost,
  manaPool,
  spellshape,
  spellshapeCost,
  spellshapeMax,
  usedUpLabel,
  moveCounter,
  usableOffTurn,
  addDiceWhy,
  furyMax,
  rageWhy,
  turnUsed,
  judgmentWhenHeld,
  orderUpgrade,
} from '~/utils/nimblePlay'
import { ruleKey } from '~/utils/ruleTips'
import { summonById } from '~/data/nimble/summons'
import { abilityRollDice, isAttackRoll, rollsEither } from '~/utils/nimbleEffects'
import { armorDice, armorDiceWhy, ignoresArmor } from '~/utils/nimbleTargetArmor'
import { targetNeed } from '~/utils/nimbleSpellRules'
import { upgradesFor, type UpgradeTarget } from '~/utils/nimbleUpgrades'
import { nimbleAllyCode } from '~/utils/allyEffects'
import { coordinatedGifts, inspirationGifts, type AllyGift } from '~/utils/nimbleAllyEffects'
import type { NimbleResultOptions } from './useNimbleActions'

/** A pick that completes a tile (Opportunity Attack's weapon, Help's ally). */
export interface BattleChoice {
  key: string
  label: string
  unavailable: string
  use: () => void
  mishap?: { name: string; text: string }
}

/**
 * A toggle a weapon tile offers before its attack: 5e grips, Sneak Attack and riders; Nimble's
 * optional extra die (Thunder Gauntlets) and Zealot mana.
 */
export interface BattleGrip {
  key: string
  label: string
  /** Its label in the tile's corner button ("2H"). */
  short: string
  title: string
  on: boolean
  toggle: () => void
  /** Why it can't be turned on now; '' or absent when it can. */
  why?: string
  /** 5e: a rider's damage type to choose while it's on (RiderPicks' select). */
  types?: { options: string[]; at: string; set: (type: string) => void }
}

export type BattleTile = BattleAction & {
  use: () => void
  /** When set, the tile opens these picks instead of acting on a click (the sheet's dropdown). */
  choices?: BattleChoice[]
  /**
   * The spell's upcast control, for spells the sheet lets you upcast: `min` is its own tier,
   * `cap` the highest tier the hero can pay for now, with `capWhy` saying so.
   */
  upcast?: {
    at: number
    min?: number
    max: number
    cap?: number
    capWhy?: string
    set: (tier: number) => void
  }
  /** The attack's odds as its sheet card shows them (weapons, inventions, attack spells). */
  odds?: ActionOdds
  /**
   * 5e: how the spell is cast (a slot level, a Pact slot, a free cast, a ritual), the sheet's
   * upcast select; `short` labels the tile's button ("L2").
   */
  castWith?: {
    options: { key: string; label: string }[]
    at: string
    short: string
    set: (key: string) => void
  }
  /** 5e: the odds line the sheet's card shows ("vs AC 15: 60% hit · 5% crit · Advantage"). */
  oddsText?: string
  /** The weapon card's toggles (5e: Two hands, Off-hand, Sneak Attack, riders; Nimble: +1d4). */
  grips?: BattleGrip[]
  /** A weapon's properties (5e: and its mastery) with their rules, the sheet card's SheetRuleList. */
  ruleParts?: { label: string; title?: string; text?: string }[]
  /** Nimble: the hero's Key Stat, so the details read "KEY" as a number (NimbleRulesText). */
  keyValue?: { value: number; stats: NimbleStat[] } | null
  /** Nimble: what its sheet card's "Upgraded by" lists (NimbleModifiers), with their names. */
  upgrades?: UpgradeTarget & { names: string[] }
  /**
   * Nimble: the readied Mana Dice it rolls (powered weapons, inventions), the sheet card's
   * stepper: `at` readied of `max` held, shared by every powered tile as on the sheet.
   */
  manaDice?: { at: number; max: number; die: number; label: string; set: (n: number) => void }
  /** Nimble: the damage that lands through the target's armor (SheetDmg), and why. */
  armorDice?: string
  armorWhy?: string
  /** Nimble: the mishap a powered weapon or invention risks. */
  mishap?: { name: string; text: string }
  /**
   * Nimble: what it spends and how much of it the hero has (mana, the class resource, shadow
   * minions), shown on its card so the player needn't look at the hero column first.
   */
  pool?: { label: string; left: number; max: number }
  /**
   * How much of a resource the use spends, chosen before it (an "any amount" pool, Zealot mana,
   * a Spellshaper's mana, 5e Lay on Hands, a Font of Magic slot level): `label` names it and
   * `show` is the tile's text for it ("3 mana", "L2"); `min` defaults to 1.
   */
  amount?: {
    at: number
    min?: number
    max: number
    set: (n: number) => void
    label?: string
    show?: string
  }
}

/** The odds fields of a sheet attack, as the tile's `odds`. */
function oddsOf(a: { rushed: number; advantage: number; oddsWhy: string }): ActionOdds {
  return { rushed: a.rushed, advantage: a.advantage, why: a.oddsWhy }
}

/** "2 actions · 3 mana" → the number before the word; 0 when the text doesn't say. */
function count(text: string, word: string): number {
  return Number(new RegExp(`(?<!Gain )(\\d+) ${word}`).exec(text)?.[1] ?? 0)
}

/** The first part of a "Range 8 · fire · 1/turn" line. */
function first(text: string): string {
  return text.split(' · ')[0] ?? ''
}

const RANGE = /^(Range|Reach|Line|Cone)[^.]*/

export function useBattleActions(options: NimbleResultOptions = {}) {
  const { draft, canEdit } = useSheet<NimbleSheet>()
  const sheet = computed(() => draft.value.sheet)
  // Shared with the phone's result bar (one per hero editor, see useBattleResult).
  const result = useBattleResult()
  const undo = useActionUndo()
  /** The tile being used, while its click runs. */
  let using = ''
  const onResult = (message: string) => {
    // Rolling their own dice, the player gets "Iriel: use Staff" instead of what to roll
    // (the dice are on the tile; the full text stays in the tooltip). The party sees
    // the same short line in chat.
    if (using && sheet.value.ownDice && /\byourself\b/.test(message)) {
      result.set(`${draft.value.name}: use ${using}`, message)
      options.onResult?.(`uses ${using}`)
      return
    }
    result.set(message)
    options.onResult?.(message)
  }
  function undoable(name: string, use: () => void): () => void {
    return () => {
      using = name
      try {
        // The sheet from before the click, for the result line's Undo.
        if (undo) undo.run(name, use)
        else use()
      } finally {
        using = ''
      }
    }
  }

  const pending = shallowRef<{
    name: string
    label: string
    action: string
    submit: (values: number[]) => void
  } | null>(null)
  function askDice(name: string, label: string, action: string, submit: (v: number[]) => void) {
    pending.value = { name, label, action, submit }
    result.set(`${draft.value.name}: roll for ${name}`, label)
  }
  function submitDice(values: number[]) {
    const p = pending.value
    if (!p || !values.length) return
    pending.value = null
    undoable(p.name, () => p.submit(values))()
  }

  const nimble = useNimbleActions({ onResult })
  const spells = useNimbleSpells({ onResult })
  const summons = useNimbleSummons({ onResult })
  const { allies, help, send } = useHelpAlly({ onResult })

  /** Sends what an ability gives (`AllyGift`s) to the ally picked, or every seated ally. */
  function giveAllies(allyId: string, gifts: AllyGift[], label: string) {
    for (const g of gifts)
      void send(
        g.to === 'all' ? allies.value.map((a) => a.id) : [allyId],
        nimbleAllyCode(g.name, g.value),
        label,
      )
  }
  const tracked = useTrackedTiles(onResult, nimble, allies, spells, giveAllies)

  /** A limited use aimed at a seated ally: one pick each, paying the use, then sending `gifts`. */
  function allyUse(
    c: { id: string },
    name: string,
    gifts: (ally: { id: string; name: string }) => { gifts: AllyGift[]; line: string },
  ): Partial<BattleTile> {
    if (!allies.value.length) return {}
    return {
      choices: allies.value.map((ally) => ({
        key: ally.id,
        label: ally.name,
        unavailable: '',
        use: () => {
          const counter = nimble.abilities.value
            .flatMap((a) => a.counters)
            .find((x) => x.id === c.id)
          if (!counter) return
          const out = gifts(ally)
          nimble.spend(counter, name, 1)
          giveAllies(ally.id, out.gifts, abilityBaseName(name))
          onResult(out.line)
        },
      })),
    }
  }

  /** Unparalleled Tactics (or its upgrade) not yet used this encounter: Coordinated Strike rallies. */
  function rallies(): boolean {
    const rally = sheet.value.abilities.find((a) =>
      /\bThe first time each encounter you use Coordinated Strike\b/.test(a.desc),
    )
    return (
      !!rally &&
      sheet.value.inEncounter &&
      !sheet.value.uses[`${abilityBaseName(rally.name)}@encounter`]?.used
    )
  }

  const onTurn = computed(() => !sheet.value.inEncounter || sheet.value.turnActive)
  const waiting = computed(() => sheet.value.inEncounter && !sheet.value.turnActive)

  const base = { tier: null, actions: 0, mana: 0, dice: '', detail: '', desc: '', school: null }

  /** A weapon's properties, each with its rules (Core p. 34), as the sheet's attack card. */
  const propParts = (props: string) =>
    props
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)
      .map((label) => ({ label, title: label, text: WEAPON_PROPERTIES[ruleKey(label)] }))

  /** The weapon card's toggle: "may roll +1d4" (Thunder Gauntlets). */
  function weaponGrips(w: (typeof nimble.attacks.value)[number]): BattleGrip[] {
    const out: BattleGrip[] = []
    if (w.optionalDice)
      out.push({
        key: 'extra',
        label: `Roll ${w.optionalDice}`,
        short: w.optionalDice,
        title:
          'Roll the extra die on this attack: each 1 pushes you back 1 space and knocks you Prone',
        on: w.extraOn,
        toggle: w.toggleExtra,
      })
    if (w.zealot && nimble.zealMax.value > 0)
      out.push({
        key: 'aim',
        label: `Blessed Aim${w.aimed ? ` ×${w.aimed}` : ''}`,
        short: w.aimed ? `Aim ×${w.aimed}` : 'Aim',
        title:
          'Blessed Aim: each Zealot mana put here lowers the target’s armor 1 step for this attack instead of +5 radiant (tap to cycle)',
        on: w.aimed > 0,
        toggle: nimble.cycleAim,
      })
    if (w.assist)
      out.push({
        key: 'assist',
        label: `Assist Me, My Friend! (+${w.assist})`,
        short: 'Spirit',
        title: 'Add your Lifebinding Spirit’s damage to your first melee attack this round',
        on: w.assistOn,
        toggle: w.toggleAssist,
      })
    if (w.altDice)
      out.push({
        key: 'alt',
        label: `Roll ${w.altDice} (Versatile Bowmaster)`,
        short: w.altDice,
        title: "Versatile Bowmaster: roll the bow's other dice on this attack",
        on: w.altOn,
        toggle: w.toggleAlt,
      })
    if (w.throwable)
      out.push({
        key: 'throw',
        label: 'Throw it (Trickshot)',
        short: 'Throw',
        title: 'Throw the dagger: a hit ricochets to another creature within 2 spaces for half',
        on: w.thrown,
        toggle: w.toggleThrow,
      })
    return out
  }

  /** Zealot's mana on a melee weapon: 0 up to what the hero may spend, +5 radiant each. */
  const zealotAmount = computed<BattleTile['amount']>(() => ({
    at: nimble.zealot.value,
    min: 0,
    max: nimble.zealMax.value,
    set: nimble.setZealot,
    label: 'Zealot mana (+5 radiant each)',
    show: `${nimble.zealot.value} mana`,
  }))

  type Castable = (typeof spells.tiers.value)[number]['spells'][number]
  const target = useAttackTarget()
  const situation = useAttackSituation()
  /** The condition that stops every cast, however it's paid for ('' when none). */
  const incapacitated = computed(() => conditionMods(sheet.value, situation.value).incapacitated)

  /** The tile's "Upgraded by", when anything upgrades it. */
  function up(t: UpgradeTarget): { upgrades?: BattleTile['upgrades'] } {
    const names = upgradesFor(sheet.value, t, draft.value.level).map((m) => m.name)
    return names.length ? { upgrades: { ...t, names } } : {}
  }

  /** TargetNeed's checkbox (Ignite: "Target is Smoldering"), the Target row's same chip. */
  function needGrips(s: Castable): BattleGrip[] {
    const need = targetNeed(s)
    if (!need) return []
    const on = !!target.value[need.key]
    return [
      {
        key: `need:${need.key}`,
        label: `Target is ${need.label}`,
        short: need.label,
        title: `${s.name} needs a ${need.label} target: set it here or on the Target row`,
        on,
        toggle: () => {
          target.value = { ...target.value, [need.key]: !on }
        },
      },
    ]
  }
  type AltKey = Parameters<typeof spells.cast>[2]

  /**
   * SpellCard's other cast buttons (alternate costs, My Blood, My Power) as the tile's picks;
   * nothing when the plain cast is the only one.
   */
  function castChoices(
    s: Castable,
    plain: string,
    use: () => void,
    roll = false,
    hold = '',
  ): { unavailable?: string; choices?: BattleChoice[] } {
    const ways = castWays({ ...s, incapacitated: incapacitated.value }, plain, hold)
    if (ways.length < 2) return {}
    return {
      unavailable: ways.some((w) => w.unavailable === '') ? '' : plain,
      choices: ways.map((w) => ({
        ...w,
        use:
          w.key === ''
            ? use
            : w.key === 'blood'
              ? () => spells.cast(s, true, undefined, roll)
              : () => spells.cast(s, false, w.key as AltKey, roll),
      })),
    }
  }

  /**
   * Rolling their own dice, the attacks that just landed with a crit trigger get an "It crit"
   * tile, the sheet's CritButton: it sets off what the app does on its own crit, once.
   */
  const critTiles = computed<BattleTile[]>(() => {
    if (!sheet.value.ownDice) return []
    const ready = [
      ...nimble.attacks.value.map((w) => ({ ...w, key: `w:${w.name}` })),
      ...spells.spellAttacks.value,
      ...summons.summonAttacks.value,
    ].filter((a) => a.critReady && a.critBy?.length && a.crit)
    return ready.map((a) => ({
      ...base,
      key: `crit:${a.key}`,
      name: `${a.name}: It crit`,
      kind: 'ability' as const,
      group: 'attack' as const,
      detail: a.critBy!.join(', '),
      desc: `A crit sets off: ${a.critBy!.join(', ')}`,
      offTurn: waiting.value,
      unavailable: '',
      use: a.crit!,
    }))
  })

  /** The readied Mana Dice stepper, for the Artificer's powered weapons and inventions. */
  const manaDice = computed<BattleTile['manaDice']>(() => {
    const r = nimble.resource.value
    if (r?.kind !== 'power') return undefined
    return {
      at: nimble.readied.value,
      max: sheet.value.resource.count,
      die: r.die,
      label: `${r.diceName} Dice`,
      set: nimble.setReady,
    }
  })

  const manaLeft = computed<BattleTile['pool']>(() => {
    const m = sheet.value.mana
    // A Spellblade has no pool, only the INT mana each Initiative brings.
    const max = Math.max(m.max, encounterMana(sheet.value))
    return max > 0 || m.temp > 0 ? { label: 'Mana', left: manaPool(sheet.value), max } : undefined
  })
  /** The class resource as a pool: a 'uses' resource counts what's spent, the rest what's left. */
  const resourceLeft = computed<BattleTile['pool']>(() => {
    const r = nimble.resource.value
    if (!r || r.kind === 'info') return undefined
    const res = sheet.value.resource
    if (r.kind === 'crit') return { label: r.name, left: res.count ? 0 : 1, max: 1 }
    if (r.kind === 'uses')
      return { label: r.name, left: Math.max(0, r.max - res.count), max: r.max }
    if (r.kind === 'rage')
      return { label: `${r.diceName} Dice`, left: res.rolls.length, max: furyMax(sheet.value) }
    if (r.kind === 'judgment')
      return { label: `${r.diceName} Dice`, left: res.rolls.length, max: r.max }
    return { label: r.name, left: res.count, max: r.max }
  })
  /** A spell's payment: mana, its pact's uses, or the Reaver's shadow minions. */
  function spellPool(s: Castable): BattleTile['pool'] {
    if (s.tier === 0) return undefined
    if (s.usesMinions) {
      const n = sheet.value.summons.filter((m) => m.def === 'shadow-minion').length
      return { label: 'Shadow minions', left: n, max: n }
    }
    return s.usesPact ? resourceLeft.value : manaLeft.value
  }

  const weapons = computed<BattleTile[]>(() => [
    ...nimble.attacks.value.map((w, i) => ({
      ...base,
      key: `weapon:${i}:${w.name}`,
      name: w.name,
      kind: 'weapon' as const,
      group: 'attack' as const,
      actions: 1,
      dice: w.dmg,
      detail: first(w.props),
      desc: [w.props, w.boost].filter(Boolean).join(' · '),
      offTurn: false,
      unavailable: weaponReason(w),
      odds: oddsOf(w),
      grips: weaponGrips(w),
      ruleParts: [...propParts(w.props), ...(w.boost ? [{ label: w.boost }] : [])],
      armorDice: w.armorDmg,
      armorWhy: w.armorWhy,
      ...(w.poweredBy ? { manaDice: manaDice.value } : {}),
      ...(w.zealot ? { pool: manaLeft.value, amount: zealotAmount.value } : {}),
      ...(w.supercharge
        ? {
            pool: manaLeft.value,
            amount: {
              at: Math.min(nimble.charge.value, nimble.chargeMax.value),
              min: 0,
              max: nimble.chargeMax.value,
              set: nimble.setCharge,
              label: 'Supercharge mana (+1d8 lightning each; yours on a miss)',
              show: `${Math.min(nimble.charge.value, nimble.chargeMax.value)} mana`,
            },
          }
        : {}),
      ...(w.mishap ? { mishap: w.mishap } : {}),
      use: w.roll,
      ...up({ target: w.name, weapon: w.props }),
    })),
    ...nimble.inventionAttacks.value.map((inv) => ({
      ...base,
      key: `weapon:inv:${inv.name}`,
      name: inv.name,
      kind: 'weapon' as const,
      group: 'attack' as const,
      actions: count(inv.cost, 'action'),
      dice: inv.dmg,
      detail: first(inv.props),
      desc: inv.props,
      offTurn: false,
      unavailable: inv.why,
      odds: oddsOf(inv),
      armorDice: inv.armorDmg,
      armorWhy: inv.armorWhy,
      manaDice: manaDice.value,
      ...(inv.mishap ? { mishap: inv.mishap } : {}),
      use: inv.run,
      ...up({ target: inv.name }),
    })),
  ])

  /** Each tier above the cast tier costs 1 more mana; the cap is the tier the pool pays for. */
  function upcastOf(s: Castable): NonNullable<BattleTile['upcast']> {
    const cap = s.at + manaPool(sheet.value) - s.mana
    return {
      at: s.at,
      min: s.tier,
      max: spells.maxTier.value,
      cap,
      capWhy: `Needs ${s.mana + 1} mana`,
      set: (t: number) => spells.setUpcast(s, t),
    }
  }

  const spellTiles = computed<BattleTile[]>(() => {
    const attackNames = new Set(spells.spellAttacks.value.map((a) => a.name))
    const reactionNames = new Set(spells.reactionSpells.value.map((s) => s.name))
    const summonOf = new Map(spells.summonSpells.value.map((s) => [s.name, s]))
    const full = (summon: string) => !!summons.available.value.find((a) => a.id === summon)?.full
    const fields = (s: Castable) => ({
      pool: spellPool(s),
      tier: s.tier,
      actions: s.actions,
      mana: s.tier > 0 && !s.usesPact && !s.usesMinions ? s.mana : 0,
      desc: s.desc,
      school: s.school,
      upcast: s.canUpcast ? upcastOf(s) : undefined,
    })
    const attacks = spells.spellAttacks.value.map((a) => ({
      ...base,
      ...fields(a.spell),
      key: a.key,
      name: a.name,
      kind: 'spell' as const,
      group: 'attack' as const,
      dice: a.dmg,
      detail: first(a.props),
      offTurn: false,
      unavailable: a.why,
      odds: oddsOf(a),
      armorDice: a.armorDmg,
      armorWhy: a.armorWhy,
      grips: needGrips(a.spell),
      use: a.run,
      ...up({ target: a.name, kind: 'attack' }),
      ...castChoices(a.spell, a.why, a.run, true),
    }))
    const support = spells.tiers.value
      .flatMap((g) => g.spells)
      .filter((s) => !attackNames.has(s.name) && !reactionNames.has(s.name))
      .map((s) => {
        // Summoning spells: exactly the Summons panel's card (its `blocked`, then At the max).
        // Others: exactly SpellCard's cast button (notNow, needs, busy, no actions, short).
        const summon = summonOf.get(s.name)
        // A free cast (Firebrand after rolling Initiative) skips the turn and action checks.
        const free = s.alts.find((a) => a.free && !a.why)
        const unavailable = summon
          ? summon.blocked || (full(summon.summon) ? 'At the max' : '')
          : free
            ? castStopped({ ...s, incapacitated: incapacitated.value })
            : s.notNow ||
              s.needs ||
              (s.busy
                ? 'Finish casting first'
                : s.noActions
                  ? 'No actions left'
                  : s.short
                    ? s.usesMinions
                      ? `Needs ${s.cost}`
                      : 'Not enough mana'
                    : '')
        // A summon keeps its Wound payment (Greater Shadow with My Blood, My Power), which needs
        // no minions, but nothing past the max or a second cast this turn.
        const hold = summon
          ? full(summon.summon)
            ? 'At the max'
            : s.used
              ? 'Used this turn'
              : ''
          : ''
        const picks = free ? {} : castChoices(s, unavailable, () => spells.cast(s), false, hold)
        const open = picks.unavailable ?? unavailable
        return {
          ...base,
          ...fields(s),
          key: `spell:${s.name}`,
          name: s.name,
          kind: 'spell' as const,
          group: 'support' as const,
          // A free cast (Firebrand) pays only for its upcast.
          ...(free ? { mana: Math.max(0, s.at - s.tier), actions: 0 } : {}),
          detail: RANGE.exec(s.desc)?.[0] ?? '',
          offTurn: waiting.value && open === '',
          unavailable: open,
          grips: needGrips(s),
          use: free ? () => spells.cast(s, false, free.key) : () => spells.cast(s),
          ...up({ target: s.name }),
          ...(picks.choices ? { choices: picks.choices } : {}),
        }
      })
    const reacts = spells.reactionSpells.value.map((s) => ({
      ...base,
      ...fields(s),
      key: `react:spell:${s.name}`,
      name: s.name,
      // 'reaction', not 'spell': All lists it once, under Reactions.
      kind: 'reaction' as const,
      group: 'react' as const,
      detail: s.trigger,
      offTurn: true,
      // The sheet's Reactions panel reads `blocked` (no turn or condition check there).
      unavailable: s.blocked,
      use: () => spells.cast(s),
      ...up({ target: s.name }),
      ...castChoices(s, s.blocked, () => spells.cast(s)),
    }))
    // A spell an ability lets the hero cast as a reaction (Opportunistic Snark's Vicious Mockery)
    // also sits in Reactions under that ability's name, usable off your turn.
    const reactionCasts = spells.tiers.value
      .flatMap((g) => g.spells)
      .flatMap((s) => {
        const alt = s.alts.find((a) => a.key === 'reaction')
        if (!alt) return []
        const owner = /\(([^)]+)\)\s*$/.exec(alt.label)?.[1] ?? `${s.name} (reaction)`
        const roll = attackNames.has(s.name)
        const way = castWays({ ...s, incapacitated: incapacitated.value }, '').find(
          (w) => w.key === 'reaction',
        )
        return [
          {
            ...base,
            ...fields(s),
            key: `react:cast:${s.name}`,
            name: owner,
            kind: 'reaction' as const,
            group: 'react' as const,
            detail: `Cast ${s.name} · ${alt.label.replace(/^Cast · /, '')}`,
            offTurn: true,
            unavailable: way?.unavailable ?? alt.why,
            use: () => spells.cast(s, false, 'reaction', roll),
            ...up({ target: s.name }),
          },
        ]
      })
    return [...attacks, ...support, ...reacts, ...reactionCasts]
  })

  const reactionTiles = computed<BattleTile[]>(() =>
    nimble.reactions.value.map((r) => {
      const choices: BattleChoice[] | undefined =
        r.name === 'Opportunity Attack' && nimble.opportunityOptions.value.length
          ? nimble.opportunityOptions.value.map((o) => ({
              key: o.name,
              label: `${o.name} · ${o.dmg}`,
              unavailable: o.why,
              use: o.roll,
            }))
          : r.name === 'Defend' && nimble.peerless.value
            ? [
                {
                  key: 'quarry',
                  label: 'Attacked by your quarry · free',
                  unavailable: r.used ? 'Used this round' : '',
                  use: nimble.defendQuarry,
                },
                {
                  key: 'other',
                  label: `Another attacker · ${r.free ? 'free' : '1 action'}`,
                  unavailable: reactionReason(r),
                  use: () => void nimble.toggleReaction(r.name),
                },
              ]
            : r.name === 'Help' && allies.value.length
              ? allies.value.map((a) => ({
                  key: a.id,
                  label: a.name,
                  unavailable: reactionReason(r),
                  use: () => void help(a.id),
                }))
              : undefined
      return {
        ...base,
        key: `react:${r.name}`,
        name: r.name,
        kind: 'reaction' as const,
        group: 'react' as const,
        actions: r.free ? 0 : 1,
        detail: r.costText,
        desc: r.desc,
        offTurn: true,
        unavailable:
          reactionReason(r) ||
          (choices?.length && choices.every((c) => c.unavailable) ? choices[0]!.unavailable : ''),
        choices,
        use: () => void nimble.toggleReaction(r.name),
        ...up({ target: r.name }),
      }
    }),
  )

  const rerollTiles = computed<BattleTile[]>(() => {
    const r = nimble.reroll.value
    if (!r) return []
    const open = r.options.find((o) => !o.why)
    return [
      {
        ...base,
        key: `react:reroll:${r.name}`,
        name: `${r.name}: force a reroll`,
        kind: 'reaction' as const,
        group: 'react' as const,
        mana: r.mana,
        detail: `Spend ${r.mana} mana with Defend or Interpose`,
        desc: `Whenever you Interpose or Defend, you may spend ${r.mana} mana to force the attacker to reroll the attack; you choose either result.`,
        offTurn: true,
        unavailable: open ? '' : (r.options[0]?.why ?? ''),
        choices: r.options.map((o) => ({
          key: o.name,
          label: `${o.label} · ${r.mana} mana`,
          unavailable: o.why,
          use: () => nimble.forceRerollWith(o.name),
        })),
        use: () => {},
      },
    ]
  })

  /**
   * The Mage's Spellshaper options (the sheet's Spellshaper panel), 1/turn: an option with a
   * variable cost sets its mana with `amount`; each calls the sheet's `spellshape`.
   */
  function shaperTiles() {
    const level = draft.value.level
    const counter = abilityCounters(sheet.value, level).find(
      (e) => abilityBaseName(e.ability.name) === 'Spellshaper',
    )?.counters[0]
    const spent = !!counter && counter.used >= counter.max
    const pool = manaPool(sheet.value)
    const shape = (name: string, amount: number) => () => {
      if (canEdit.value) onResult(spellshape(sheet.value, level, name, amount))
    }
    return sheet.value.abilities.flatMap((a) => {
      const cost = spellshapeCost(a.desc)
      if (!cost) return []
      const upFront = cost.refund || cost.perSpell ? 0 : cost.min
      const why = spent ? 'Used this turn' : upFront > pool ? `Needs ${upFront} mana` : ''
      const most = spellshapeMax(sheet.value, a.desc)
      const pick: Partial<Pick<BattleTile, 'amount' | 'use'>> =
        most > cost.min && cost.more
          ? poolAmount(`shape:${a.name}`, most, (n) => shape(a.name, n)(), {
              min: cost.min,
              label: 'Mana to spend',
              unit: 'mana',
            })
          : {}
      return [
        {
          ...base,
          key: `shape:${a.name}`,
          name: a.name,
          mana: pick.amount?.at ?? upFront,
          detail: cost.refund
            ? `next spell −${cost.refund} mana · +1 action`
            : cost.perSpell
              ? `${cost.perSpell}× the spell’s mana · 1/turn`
              : 'Spellshaper · 1/turn',
          desc: a.desc.replace(/^\([^)]*\)\s*/, ''),
          unavailable: why,
          use: shape(a.name, cost.min),
          ...pick,
        },
      ]
    })
  }

  /**
   * The sheet's Trigger buttons: an ability whose text grants something the app tracks (temp
   * HP, actions, Fury Dice, charges, minions) applies it when it triggers, at any time.
   */
  function triggerTiles(): BattleTile[] {
    const level = draft.value.level
    return sheet.value.abilities.flatMap((a) => {
      const trigger = namedTrigger(sheet.value, level, a.name, a.desc)
      if (!trigger) return []
      const why =
        /Fury Di/.test(trigger.label) && !sheet.value.resource.active
          ? 'Not raging'
          : triggerWhy(sheet.value, a.name, a.desc)
      return [
        {
          ...base,
          key: `trigger:${a.name}`,
          name: a.name,
          kind: 'ability' as const,
          group: 'support' as const,
          detail: trigger.label,
          desc: a.desc,
          offTurn: waiting.value,
          unavailable: why,
          use: () => {
            if (canEdit.value && !why) onResult(`${a.name}: ${trigger.fire()}`)
          },
        },
      ]
    })
  }

  const abilityTiles = computed<BattleTile[]>(() => {
    const attacks = [
      ...summons.summonAttacks.value.map((a) => ({
        ...base,
        key: `summon:${a.key}`,
        name: a.name,
        kind: 'summon' as const,
        actions: count(a.cost, 'action'),
        dice: a.dmg,
        detail: first(a.props),
        desc: [a.who, a.props].filter(Boolean).join(' · '),
        armorDice: a.armorDmg,
        armorWhy: a.armorWhy,
        unavailable: a.why,
        use: a.run,
        ...(a.rush
          ? {
              amount: {
                at: a.rush.at,
                min: 0,
                max: a.rush.max,
                set: a.rush.set,
                label: 'Shadow Rush: minions that deal the max, then die',
                show: `${a.rush.at} rush`,
              },
            }
          : {}),
        ...(a.summon ? up({ summon: a.summon }) : {}),
      })),
      ...nimble.attackAbilities.value.map((a) => ({
        ...base,
        key: `ability:${a.key}`,
        name: a.name,
        kind: 'ability' as const,
        actions: count(a.costText, 'action'),
        mana: count(a.costText, 'mana'),
        detail: a.costText,
        desc: a.desc,
        unavailable: a.why,
        use: a.use,
        ...(a.move ? { pool: resourceLeft.value } : {}),
        ...up({ target: a.name }),
      })),
    ].map((a) => ({ ...a, group: 'attack' as const, offTurn: false }))
    const actions = nimble.abilityActions.value
      .filter((a) => !a.attack)
      .map((a) => ({
        ...base,
        key: `ability:${a.key}`,
        name: a.name,
        actions: count(a.costText, 'action'),
        mana: count(a.costText, 'mana'),
        detail: a.costText,
        desc: a.desc,
        unavailable: a.why,
        use: a.use,
        ...(a.amounts && a.amounts.length > 1
          ? {
              choices: a.amounts.map((n) => ({
                key: String(n),
                label: `Steal ${n} action${n === 1 ? '' : 's'}`,
                unavailable: '',
                use: () => a.useAmount?.(n),
              })),
            }
          : {}),
        ...up({ target: a.name }),
      }))
    // The Actions panel's limited-use abilities (SheetActions `mine`), one tile per counter.
    const counters = nimble.abilities.value
      .filter(
        (a) =>
          !a.linked &&
          !a.companion &&
          !nimble.attackAbilityKeys.value.has(a.key) &&
          !TRACKED_COUNTERS.has(a.key),
      )
      .flatMap((a) =>
        a.counters
          .filter((c) => !TRACKED_COUNTERS.has(c.name))
          .map((c) => {
            const mana = manaCost(c.text || a.desc)
            return {
              ...base,
              key: `counter:${c.id}`,
              name: counterName(a, c),
              actions: c.cost?.actions ?? 0,
              mana,
              detail: `${c.left}/${c.max} ${c.label}`,
              desc: a.desc,
              unavailable:
                c.left === 0
                  ? usedUpLabel(c)
                  : c.notNow ||
                    c.needs ||
                    (mana > manaPool(sheet.value)
                      ? `Needs ${mana} mana`
                      : c.short
                        ? 'Not enough actions'
                        : ''),
              use: () => nimble.spend(c, a.name, 1),
              ...(abilityBaseName(a.name) === 'Lay on Hands' && c.left > 0
                ? layOnHandsPicks(c, a.name)
                : {}),
              ...(abilityBaseName(a.name) === 'Songweaver’s Inspiration' && c.left > 0
                ? allyUse(c, a.name, (ally) => ({
                    gifts: inspirationGifts(sheet.value),
                    line: `Songweaver’s Inspiration: ${ally.name} may reroll a single die of an attack or save (keeping either result); it shows on their sheet and in their dice tray.`,
                  }))
                : {}),
              ...(abilityBaseName(a.name) === 'Courage!' && c.left > 0
                ? allyUse(c, a.name, (ally) => ({
                    gifts: [{ name: 'Courage', to: 'ally' }],
                    line: `Courage!: if ${ally.name} would drop to 0 HP this encounter, they stay at 1 HP instead (on their sheet).`,
                  }))
                : {}),
              ...(abilityBaseName(a.name) === 'Hold the Line!' && c.left > 0
                ? allyUse(c, a.name, (ally) => ({
                    gifts: [
                      { name: 'Hold the Line', value: 3 * draft.value.level, to: 'ally' },
                      ...(/\btemp HP\b/.test(
                        orderUpgrade(sheet.value, 'Hold the Line!')?.text ?? '',
                      )
                        ? [{ name: 'Temp HP', value: 3 * draft.value.level, to: 'ally' as const }]
                        : []),
                    ],
                    line: `Hold the Line!: ${ally.name} is set to ${3 * draft.value.level} HP.`,
                  }))
                : {}),
              ...(abilityBaseName(a.name) === 'Coordinated Strike!' && c.left > 0
                ? allyUse(c, a.name, (ally) => ({
                    gifts: coordinatedGifts(sheet.value, rallies()),
                    line: `Coordinated Strike!: ${ally.name} attacks or casts a cantrip for free too (on their sheet).`,
                  }))
                : {}),
              ...(abilityBaseName(a.name) === 'Chorus of Champions' &&
              c.left > 0 &&
              allies.value.length
                ? {
                    use: () => {
                      nimble.spend(c, a.name, 1)
                      giveAllies(
                        '',
                        [{ name: 'Action', value: 1, to: 'all' }],
                        'Chorus of Champions',
                      )
                      onResult('Chorus of Champions: every seated ally gains 1 action.')
                    },
                  }
                : {}),
              ...(rollsEither(sheet.value, abilityBaseName(a.name))
                ? {
                    choices: (['healing', 'damage'] as const).map((as) => ({
                      key: as,
                      label: as === 'healing' ? 'Heal' : 'Harm (an attack)',
                      unavailable: '',
                      use: () => nimble.spend(c, a.name, 1, [], as),
                    })),
                  }
                : {}),
              ...(c.pips || c.left < 2 || !/\bany amount\b/i.test(c.text || a.desc)
                ? {}
                : poolAmount(c.id, c.left, (n) => nimble.spend(c, a.name, n))),
              ...up({ target: a.name }),
            }
          }),
      )
    const support = [...actions, ...counters, ...shaperTiles()].map((a) => ({
      ...a,
      kind: 'ability' as const,
      group: 'support' as const,
      offTurn: waiting.value && a.unavailable === '',
    }))
    // The Lifebinding Spirit's heal (the Summons panel's card), beside its attack.
    const spirit = summons.spirit.value
    const heal: BattleTile[] = spirit
      ? [
          {
            ...base,
            key: 'summon:spirit-heal',
            name: `${spirit.name} heals`,
            kind: 'summon',
            group: 'support',
            actions: summons.spiritCost(),
            detail: `${spirit.charges ?? 0} left`,
            desc: summonById('lifebinding-spirit')?.desc ?? '',
            offTurn: false,
            pool: { label: 'Heals', left: spirit.charges ?? 0, max: spirit.charges ?? 0 },
            unavailable: !spirit.charges
              ? 'No heals left'
              : sheet.value.inEncounter && !sheet.value.turnActive
                ? 'Not your turn'
                : summons.left.value < summons.spiritCost()
                  ? 'No actions left'
                  : '',
            use: summons.spiritHeal,
          },
        ]
      : []
    return [...attacks, ...support, ...heal, ...triggerTiles()]
  })

  /**
   * The class resource panel's play controls (SheetResources): Rage and its Fury Dice, Judgment
   * Dice, the resource's moves and the options that spend it. Readied Mana Dice are set on each
   * powered tile (`manaDice`), since readying is no action of its own; counting the pool up or
   * down by hand stays in the hero column.
   */
  const resourceTiles = computed<BattleTile[]>(() => {
    const r = nimble.resource.value
    const res = sheet.value.resource
    const out: BattleTile[] = []
    const tile = (t: Partial<BattleTile> & Pick<BattleTile, 'key' | 'name' | 'use'>) =>
      out.push({
        ...base,
        kind: 'ability',
        group: 'support',
        offTurn: false,
        unavailable: '',
        desc: r?.desc ?? '',
        pool: resourceLeft.value,
        ...t,
      })
    if (r?.kind === 'rage') {
      const fury = res.rolls.reduce((a, b) => a + b, 0)
      tile({
        key: 'res:rage',
        name: r.name,
        actions: 1,
        detail: res.active ? `${r.name} again · +${fury} Fury` : `d${r.die} Fury Die`,
        unavailable: rageWhy(sheet.value),
        use: sheet.value.ownDice
          ? () =>
              askDice(r.name, `Fury Dice you rolled (d${r.die})`, `${r.name} · 1 action`, (v) =>
                nimble.rage(v),
              )
          : () => nimble.rage(),
      })
      if (res.active)
        tile({
          key: 'res:end-rage',
          name: `End ${r.name}`,
          offTurn: true,
          use: nimble.endRage,
        })
      if (res.rolls.length)
        tile({
          key: 'res:fury',
          name: `Spend a ${r.diceName} Die`,
          kind: 'reaction',
          group: 'react',
          offTurn: true,
          detail: 'That all you got?!',
          desc: 'Spend it: That all you got?! (−STR+DEX damage when attacked)',
          choices: res.rolls.map((v, i) => ({
            key: String(i),
            label: `The ${v}`,
            unavailable: '',
            use: () => nimble.spendFury(i),
          })),
          use: () => {},
        })
    }
    if (r?.kind === 'judgment') {
      tile({
        key: 'res:judgment',
        name:
          res.rolls.length && judgmentWhenHeld(sheet.value)
            ? 'Attacked: max a Judgment Die'
            : `Roll ${r.diceName} Dice`,
        dice: `${r.roll}d${r.die}`,
        offTurn: true,
        unavailable:
          res.rolls.length && !judgmentWhenHeld(sheet.value) ? `${r.diceName} Dice held` : '',
        use: sheet.value.ownDice
          ? () =>
              askDice(
                `${r.diceName} Dice`,
                `${r.diceName} Dice you rolled (${r.roll}d${r.die})`,
                'Hold them',
                (v) => nimble.rollJudgment(v),
              )
          : () => nimble.rollJudgment(),
      })
      if (res.rolls.length)
        tile({
          key: 'res:expend',
          name: `Expend ${r.diceName} Dice`,
          detail: `+${nimble.held.value} held`,
          offTurn: true,
          use: nimble.expendJudgment,
        })
    }
    const attackMoves = new Set(
      nimble.attackAbilities.value.filter((a) => a.move).map((a) => a.name),
    )
    for (const m of (r?.moves ?? []).filter((x) => !attackMoves.has(x.name))) {
      const cost = counterCost(m.desc)
      const short = costShort(sheet.value, cost)
      const own = moveCounter(sheet.value, draft.value.level, m.name)
      tile({
        key: `move:${m.name}`,
        name: m.name,
        ...(/^(?:\([^)]*\)\s*)?Reaction\b/.test(m.desc) ? { group: 'react' as const } : {}),
        actions: cost?.actions ?? 0,
        detail: [
          costLabel(cost) || r!.name,
          own ? `${own.max - own.used}/${own.max} ${own.label}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        desc: m.desc,
        unavailable:
          own && own.used >= own.max
            ? usedUpLabel(own)
            : waiting.value && !usableOffTurn(cost, m.desc)
              ? 'Not your turn'
              : m.src === 'Maneuver' && turnUsed(sheet.value, `${abilityBaseName(r!.ability)}@turn`)
                ? 'A maneuver already this turn'
                : nimble.moveWhy(m.name)
                  ? nimble.moveWhy(m.name)
                  : short
                    ? 'Not enough actions left'
                    : res.count === 0 && !freeMove(m.desc)
                      ? `No ${r!.name} left`
                      : '',
        pool: resourceLeft.value,
        use: () => nimble.useMove(m.name),
        ...up({ target: m.name }),
      })
    }
    const option = (o: (typeof nimble.linkedOptions.value)[number], prefix: string) =>
      tile({
        key: `${prefix}:${o.key}`,
        name: o.name,
        detail: [o.uses, o.costText].filter(Boolean).join(' · '),
        desc: o.text,
        unavailable: o.why,
        pool: resourceLeft.value,
        use: o.use,
        ...up({ target: o.name }),
      })
    const attacked = (o: { name: string }) =>
      summons.summonAttacks.value.some((a) => a.name.endsWith(`: ${o.name}`))
    const companion = new Set(nimble.companionOptions.value.map((o) => o.key))
    for (const o of nimble.linkedOptions.value)
      if (!TRACKED_COUNTERS.has(abilityBaseName(o.name)) && !companion.has(o.key) && !attacked(o))
        option(o, 'linked')
    for (const o of nimble.companionOptions.value) if (!attacked(o)) option(o, 'companion')
    return out.map((t) => ({
      ...t,
      offTurn: t.offTurn || (waiting.value && t.unavailable === ''),
    }))
  })

  /**
   * The Artificer's inventions that aren't attacks (InventionCard, InventionUse): Plate and
   * Jerkin ride a Defend (a reaction: Defend is taken with it unless it already was), Tethercoil
   * picks Tether or Coil; each with the readied Mana Dice and its mishap.
   */
  const inventionTiles = computed<BattleTile[]>(() => {
    const r = nimble.resource.value
    const defend = nimble.reactions.value.find((x) => x.name === 'Defend')
    const readied = nimble.readied.value
    return nimble.inventions.value
      .filter((i) => !i.attack)
      .map((i) => {
        const desc = [
          i.stats,
          ...i.modes.map((m) => [m.name, m.cost, m.text].filter(Boolean).join(' · ')),
        ].join('. ')
        const mishaps = [i.mishap, ...i.modes.map((m) => m.mishap)].filter(
          (m): m is { name: string; text: string } => !!m,
        )
        const shared = {
          ...base,
          key: `invention:${i.name}`,
          name: i.name,
          desc,
          manaDice: manaDice.value,
          ...(mishaps.length === 1 ? { mishap: mishaps[0] } : {}),
          ...up({ target: i.name }),
        }
        const dice = readied ? `${readied}d${r?.die ?? 0}` : ''
        if (i.use === 'plate' || i.use === 'jerkin') {
          const paid = !!defend?.used
          return {
            ...shared,
            kind: 'reaction' as const,
            group: 'react' as const,
            actions: paid || defend?.free ? 0 : 1,
            dice,
            detail: paid ? 'with the Defend you took' : 'with Defend',
            offTurn: true,
            unavailable: i.inoperable
              ? 'Inoperable'
              : readied < i.min
                ? addDiceWhy(i.min, r?.diceName ?? 'Mana')
                : paid || !defend
                  ? ''
                  : reactionReason(defend),
            use: () => {
              if (!paid) nimble.toggleReaction('Defend')
              nimble.operate(i.name)
            },
          }
        }
        const modeWhy = (actions: number) =>
          i.inoperable
            ? 'Inoperable'
            : waiting.value
              ? 'Not your turn'
              : readied < i.min
                ? i.why
                : nimble.left.value < actions
                  ? 'Not enough actions'
                  : ''
        const modes = [
          { key: 'tether' as const, label: 'Tether · 1 action', actions: 1, name: 'Tether' },
          { key: 'coil' as const, label: 'Coil · 2 actions', actions: 2, name: 'Coil' },
        ]
        const choices = modes.map((m) => {
          const mishap = i.modes.find((x) => x.name === m.name)?.mishap
          return {
            key: m.key,
            label: m.label,
            unavailable: modeWhy(m.actions),
            use: () => nimble.operate(i.name, m.key),
            ...(mishap ? { mishap } : {}),
          }
        })
        return {
          ...shared,
          kind: 'ability' as const,
          group: 'support' as const,
          actions: 1,
          dice,
          detail: i.cost,
          offTurn: false,
          unavailable: choices.some((c) => c.unavailable === '') ? '' : modeWhy(1),
          choices,
          use: () => {},
        }
      })
  })

  /**
   * What the sheet's All abilities and Transformations panels did: become a status or shift into
   * a form (`useEffect`), end a form (`stopEffect`), and flip an invention's or gadget's
   * malfunction switch (shown while it's on, or always to players rolling their own dice, who
   * set it after a mishap themselves).
   */
  const statusTiles = computed<BattleTile[]>(() => {
    const out: BattleTile[] = []
    for (const e of nimble.effects.value) {
      const desc =
        sheet.value.abilities.find((a) => abilityBaseName(a.name) === e.source)?.desc ?? e.until
      out.push({
        ...base,
        key: `effect:${e.source}`,
        name: e.source,
        kind: 'ability',
        group: 'support',
        detail: e.on
          ? `${e.condition} now`
          : `Become ${e.condition}${e.initiative ? ` · free (${e.initiative})` : ''}`,
        desc,
        actions: e.pays?.actions ?? 0,
        offTurn: waiting.value && !e.notNow && !e.on,
        unavailable: e.on
          ? `${e.condition} now`
          : e.notNow ||
            (e.cost && e.cost.left < 1
              ? 'No charges left'
              : costShort(sheet.value, e.pays)
                ? 'Not enough actions'
                : ''),
        use: () => nimble.useEffect(e.source),
        ...up({ target: e.source }),
      })
      if (e.on && e.transform)
        out.push({
          ...base,
          key: `effect-end:${e.source}`,
          name: `End ${e.source}`,
          kind: 'ability',
          group: 'support',
          detail: e.until,
          desc,
          offTurn: false,
          unavailable: e.endWhy,
          use: () => nimble.stopEffect(e.source),
        })
    }
    for (const m of nimble.malfunctions.value) {
      if (!m.on && !sheet.value.ownDice) continue
      out.push({
        ...base,
        key: `malfunction:${m.name}`,
        name: `${m.name}: ${m.label}`,
        kind: 'ability',
        group: 'support',
        detail: m.on ? `Repair: ${m.fix}` : 'Set it after a mishap',
        desc: m.on ? `Turn it off once repaired (${m.fix}).` : 'You rolled a mishap: turn it on.',
        offTurn: true,
        unavailable: '',
        use: () => nimble.toggleMalfunction(m.name),
      })
    }
    return out
  })

  /** Utility spells (the Spells panel's list): no damage, cast for their effect. */
  const utilityTiles = computed<BattleTile[]>(() =>
    spells.utilityCasts.value.map(({ spell: s, reaction, actions, why }) => ({
      ...base,
      key: `utility:${s.name}`,
      name: s.name,
      kind: reaction ? ('reaction' as const) : ('spell' as const),
      group: reaction ? ('react' as const) : ('support' as const),
      tier: s.tier,
      actions,
      school: s.school,
      detail: s.cast,
      desc: s.desc,
      offTurn: reaction,
      unavailable: why,
      use: () => spells.castUtility(s.name),
      ...up({ target: s.name }),
    })),
  )

  /**
   * A gadget's or rolling ability's dice on its tile (Stim Pack, Scrapbot Swarm, Homing Missile),
   * and for an attack what lands through the Target row's armor, as its roll counts it.
   */
  function gadgetDice(t: BattleTile): Partial<BattleTile> {
    if (t.dice || (t.kind !== 'ability' && t.kind !== 'reaction')) return {}
    const name = abilityBaseName(t.name.split(' — ')[0] ?? t.name)
    const dice = abilityRollDice(sheet.value, name)
    if (!dice) return {}
    if (!isAttackRoll(sheet.value, name)) return { dice }
    const armor = { armor: target.value.armor, vulnerable: target.value.vulnerable }
    const text = sheet.value.abilities.find((a) => abilityBaseName(a.name) === name)?.desc ?? ''
    const ctx = { ...armor, ignore: ignoresArmor(text) ? 'ignores armor' : '' }
    return { dice, armorDice: armorDice(dice, ctx), armorWhy: armorDiceWhy(dice, ctx) }
  }

  /** Lay on Hands' picks: yourself, an ally, or (Torment) your next hit; the amount on the tile. */
  function layOnHandsPicks(
    c: (typeof nimble.abilities.value)[number]['counters'][number],
    name: string,
  ): Partial<BattleTile> {
    const torment = sheet.value.abilities.some((a) => abilityBaseName(a.name) === 'Torment')
    const at = Math.max(1, Math.min(c.left, amounts.value[c.id] ?? 1))
    const picks: BattleChoice[] = [
      {
        key: 'self',
        label: torment ? `Heal yourself ${2 * at}` : `Heal yourself ${at}`,
        unavailable: '',
        use: () => nimble.layOnHands(c, name, at, 'self'),
      },
      {
        key: 'ally',
        label: torment ? `Heal an ally ${Math.floor(at / 2)}` : `Heal an ally ${at}`,
        unavailable: '',
        use: () => nimble.layOnHands(c, name, at, 'ally'),
      },
    ]
    if (torment)
      picks.push({
        key: 'harm',
        label: `Torment: +${at} to your next hit`,
        unavailable: '',
        use: () => nimble.layOnHands(c, name, at, 'harm'),
      })
    return { choices: picks }
  }

  const amounts = ref<Record<string, number>>({})
  /** The amount a use spends, `min` (1) up to `left`, kept per tile and spent by its use. */
  function poolAmount(
    id: string,
    left: number,
    spend: (n: number) => void,
    o: { min?: number; label?: string; unit?: string } = {},
  ): Pick<BattleTile, 'amount' | 'use'> {
    const min = o.min ?? 1
    const clamp = (n: number) => Math.max(min, Math.min(left, Math.floor(n) || min))
    const at = clamp(amounts.value[id] ?? min)
    return {
      amount: {
        at,
        min,
        max: left,
        set: (n) => {
          amounts.value = { ...amounts.value, [id]: clamp(n) }
        },
        ...(o.label ? { label: o.label } : {}),
        ...(o.unit ? { show: `${at} ${o.unit}` } : {}),
      },
      use: () => spend(at),
    }
  }

  const actions = computed<BattleTile[]>(() => {
    const rest = [
      ...weapons.value,
      ...critTiles.value,
      ...spellTiles.value,
      ...utilityTiles.value,
      ...abilityTiles.value,
      ...resourceTiles.value,
      ...inventionTiles.value,
      ...reactionTiles.value,
      ...rerollTiles.value,
      ...tracked.value,
    ]
    // An ability tile that already applies its status (useEffect's own path) stands for it.
    const named = new Set(rest.map((t) => abilityBaseName(t.name)))
    const status = statusTiles.value.filter(
      (t) => !t.key.startsWith('effect:') || !named.has(abilityBaseName(t.name)),
    )
    // Incapacitated (Stunned, Paralyzed…) or dead: no attack, cast, use or reaction.
    const stop = isDead(sheet.value) ? 'Dead' : incapacitated.value
    return [...rest, ...status]
      .map((t) =>
        stop
          ? {
              ...t,
              unavailable: t.unavailable || stop,
              offTurn: false,
              choices: t.choices?.map((c) => ({ ...c, unavailable: c.unavailable || stop })),
            }
          : t,
      )
      .map((t) => ({
        ...t,
        ...gadgetDice(t),
        pool: t.pool ?? (t.mana > 0 ? manaLeft.value : undefined),
        ...(t.manaDice && t.unavailable.startsWith('Add ') ? { stepFix: true } : {}),
        keyValue: keyStatValue(sheet.value),
        use: undoable(t.name, t.use),
        choices: t.choices?.map((c) => ({ ...c, use: undoable(t.name, c.use) })),
      }))
  })

  const mana = computed(() => {
    const { current, max, temp } = sheet.value.mana
    return max <= 0 && temp <= 0 ? null : current + temp
  })

  return {
    actions,
    onTurn,
    actionsLeft: computed(() => nimble.left.value),
    mana,
    lastResult: result.text,
    lastDetail: result.detail,
    prompt: computed(() => pending.value?.label ?? ''),
    promptAction: computed(() => pending.value?.action ?? ''),
    submitDice,
  }
}
