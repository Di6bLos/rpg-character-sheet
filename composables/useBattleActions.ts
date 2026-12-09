// Every action of the Nimble hero in the current sheet editor as one flat list of
// battle-board tiles. Nothing here is a rule: availability comes from the fields
// the sheet panels already read (via utils/battleActions.ts), and each tile's
// `use` is the exact call the matching sheet button makes.
import { WEAPON_PROPERTIES } from '~/data/nimble/core'
import type { NimbleSheet, NimbleStat } from '~/types/sheets'
import {
  castStopped,
  castWays,
  reactionReason,
  weaponReason,
  type ActionOdds,
  type BattleAction,
} from '~/utils/battleActions'
import { abilityBaseName, keyStatValue } from '~/utils/nimbleBuild'
import { conditionMods } from '~/utils/nimbleConditions'
import {
  abilityCounters,
  abilityTrigger,
  manaPool,
  spellshape,
  spellshapeCost,
  usedUpLabel,
} from '~/utils/nimblePlay'
import { ruleKey } from '~/utils/ruleTips'
import { targetNeed } from '~/utils/nimbleSpellRules'
import { upgradesFor, type UpgradeTarget } from '~/utils/nimbleUpgrades'
import type { NimbleResultOptions } from './useNimbleActions'

/** A pick that completes a tile (Opportunity Attack's weapon, Help's ally). */
export interface BattleChoice {
  key: string
  label: string
  unavailable: string
  use: () => void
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
  /** The spell's upcast control, for spells the sheet lets you upcast. */
  upcast?: { at: number; max: number; set: (tier: number) => void }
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
  /** The weapon card's toggles (5e: Two hands, Off-hand, Sneak Attack, riders; Nimble: +1d4, Zealot). */
  grips?: BattleGrip[]
  /** A weapon's properties (5e: and its mastery) with their rules, the sheet card's SheetRuleList. */
  ruleParts?: { label: string; title?: string; text?: string }[]
  /** Nimble: the hero's Key Stat, so the details read "KEY" as a number (NimbleRulesText). */
  keyValue?: { value: number; stats: NimbleStat[] } | null
  /** Nimble: what its sheet card's "Upgraded by" lists (NimbleModifiers), with their names. */
  upgrades?: UpgradeTarget & { names: string[] }
}

/** The odds fields of a sheet attack, as the tile's `odds`. */
function oddsOf(a: { rushed: number; advantage: number; oddsWhy: string }): ActionOdds {
  return { rushed: a.rushed, advantage: a.advantage, why: a.oddsWhy }
}

/** "2 actions · 3 mana" → the number before the word; 0 when the text doesn't say. */
function count(text: string, word: string): number {
  return Number(new RegExp(`(\\d+) ${word}`).exec(text)?.[1] ?? 0)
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
  function named(name: string, use: () => void): () => void {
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

  const nimble = useNimbleActions({ onResult })
  const spells = useNimbleSpells({ onResult })
  const summons = useNimbleSummons({ onResult })
  const { allies, help } = useHelpAlly({ onResult })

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

  /** The weapon card's toggles: "may roll +1d4" (Thunder Gauntlets) and Zealot's mana on melee. */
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
    if (w.zealot)
      for (let n = 1; n <= nimble.zealMax.value; n++)
        out.push({
          key: `zealot:${n}`,
          label: `Zealot ${n} mana`,
          short: `Z${n}`,
          title: `Spend ${n} mana on Zealot: +${n * 5} radiant damage`,
          on: nimble.zealot.value === n,
          toggle: () => nimble.setZealot(nimble.zealot.value === n ? 0 : n),
        })
    return out
  }

  type Castable = (typeof spells.tiers.value)[number]['spells'][number]
  const target = useAttackTarget()
  const situation = useAttackSituation()
  /** The condition that stops every cast, however it's paid for ('' when none). */
  const incapacitated = computed(() => conditionMods(sheet.value, situation.value).incapacitated)

  /** The tile's "Upgraded by", when anything upgrades it. */
  function up(t: UpgradeTarget): { upgrades?: BattleTile['upgrades'] } {
    const names = upgradesFor(sheet.value, t).map((m) => m.name)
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
      use: inv.run,
      ...up({ target: inv.name }),
    })),
  ])

  const spellTiles = computed<BattleTile[]>(() => {
    const attackNames = new Set(spells.spellAttacks.value.map((a) => a.name))
    const reactionNames = new Set(spells.reactionSpells.value.map((s) => s.name))
    const summonOf = new Map(spells.summonSpells.value.map((s) => [s.name, s]))
    const full = (summon: string) => !!summons.available.value.find((a) => a.id === summon)?.full
    const fields = (s: Castable) => ({
      tier: s.tier,
      actions: s.actions,
      mana: s.tier > 0 && !s.usesPact && !s.usesMinions ? s.mana : 0,
      desc: s.desc,
      school: s.school,
      upcast: s.canUpcast
        ? { at: s.at, max: spells.maxTier.value, set: (t: number) => spells.setUpcast(s, t) }
        : undefined,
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
      grips: needGrips(a.spell),
      use: a.run,
      ...up({ target: a.name }),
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
    return [...attacks, ...support, ...reacts]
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
        unavailable: reactionReason(r),
        choices,
        use: () => void nimble.toggleReaction(r.name),
        ...up({ target: r.name }),
      }
    }),
  )

  /**
   * The Mage's Spellshaper options (the sheet's Spellshaper panel), 1/turn: an option with a
   * variable cost picks its mana; each calls the sheet's `spellshape`.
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
      const why = spent ? 'Used this turn' : cost.min > pool ? `Needs ${cost.min} mana` : ''
      const amounts = cost.more
        ? Array.from({ length: Math.max(0, pool - cost.min + 1) }, (_, i) => cost.min + i)
        : []
      return [
        {
          ...base,
          key: `shape:${a.name}`,
          name: a.name,
          mana: cost.refund ? 0 : cost.min,
          detail: cost.refund ? `−${cost.refund} mana · +1 action` : 'Spellshaper · 1/turn',
          desc: a.desc.replace(/^\([^)]*\)\s*/, ''),
          unavailable: why,
          use: shape(a.name, cost.min),
          ...(amounts.length > 1
            ? {
                choices: amounts.map((n) => ({
                  key: String(n),
                  label: `${n} mana`,
                  unavailable: why,
                  use: shape(a.name, n),
                })),
              }
            : {}),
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
      const trigger = abilityTrigger(sheet.value, level, a.desc)
      if (!trigger) return []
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
          unavailable: '',
          use: () => {
            if (canEdit.value) onResult(`${a.name}: ${trigger.fire()}`)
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
        unavailable: a.why,
        use: a.run,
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
        ...up({ target: a.name }),
      }))
    // The Actions panel's limited-use abilities (SheetActions `mine`), one tile per counter.
    const counters = nimble.abilities.value
      .filter((a) => !a.linked && !a.companion && !nimble.attackAbilityKeys.value.has(a.key))
      .flatMap((a) =>
        a.counters.map((c) => ({
          ...base,
          key: `counter:${c.id}`,
          name: c.name || a.name,
          actions: c.cost?.actions ?? 0,
          mana: 0,
          detail: `${c.left}/${c.max} ${c.label}`,
          desc: a.desc,
          unavailable:
            c.left === 0 ? usedUpLabel(c) : c.notNow || (c.short ? 'Not enough actions' : ''),
          use: () => nimble.spend(c, a.name, 1),
          ...up({ target: a.name }),
        })),
      )
    const support = [...actions, ...counters, ...shaperTiles()].map((a) => ({
      ...a,
      kind: 'ability' as const,
      group: 'support' as const,
      offTurn: waiting.value && a.unavailable === '',
    }))
    return [...attacks, ...support, ...triggerTiles()]
  })

  const actions = computed<BattleTile[]>(() =>
    [
      ...weapons.value,
      ...critTiles.value,
      ...spellTiles.value,
      ...abilityTiles.value,
      ...reactionTiles.value,
    ].map((t) => ({
      ...t,
      keyValue: keyStatValue(sheet.value),
      use: named(t.name, t.use),
      choices: t.choices?.map((c) => ({ ...c, use: named(t.name, c.use) })),
    })),
  )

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
  }
}
