// Every action of the 5e hero in the current sheet editor as battle-board tiles, as
// useBattleActions does for Nimble. Nothing here is a rule: each tile's `unavailable` is the
// reason the sheet's own button shows (costWhy, casting.why, entryWhy, a reaction
// attack's), and its `use` is the call that button makes (useDnd5eAttacks, useDnd5eReactions,
// useDnd5eActions, useDnd5eCasting, useEntry, takeCoreAction).
import type { Dnd5eSheet, Dnd5eSpellRef } from '~/types/sheets'
import type { Dnd5eAttackCard } from '~/composables/useDnd5eAttacks'
import { MASTERY_TEXT, type Dnd5eGrip } from '~/utils/dnd5eAttacks'
import type { BattleGrip, BattleTile } from '~/composables/useBattleActions'
import { sign } from '~/utils/dice'
import { DND5E_CORE_ACTIONS, type Dnd5eEntry, entryWhy, useEntry } from '~/utils/dnd5eFeatures'
import { COST_LABEL, type Dnd5eCost, costWhy, newTurn, payCost, usesLeft } from '~/utils/dnd5ePlay'
import {
  FONT_COST,
  SORCERY_POINTS,
  type Dnd5eCastOption,
  type Dnd5eRestoreCost,
  arcaneRecovery,
  levelName,
  magicalCunning,
  pointsToSlot,
  restoreCost,
  restoreSlots,
  restoreUse,
  slotToPoints,
  slotsLeft,
  slotsMax,
  spellCost,
} from '~/utils/dnd5eSpells'
import { activeForm, assumeForm, leaveForm, shapeWhy } from '~/utils/dnd5eWildShape'
import { dnd5eHero } from '~/utils/dnd5ePlay'
import { dnd5eReadyNote } from '~/utils/battleActions'

/** A manual-dice roll waiting for the player's dice: whose prompt to show, and where. */
interface Pending {
  name: string
  prompt: (key: string) => string
  submit: (values: number[]) => void
  key: string
}

/** The cast option's label on the tile's button: "L2", "Pact", "Free", "Rit". */
function shortOf(o: Dnd5eCastOption | undefined): string {
  if (!o) return ''
  if (o.kind === 'ritual') return 'Rit'
  if (o.kind === 'pact') return 'Pact'
  if (o.kind === 'free' || o.kind === 'resource' || o.kind === 'atWill') return 'Free'
  return o.level ? `L${o.level}` : '—'
}

export function useBattleDnd5eActions(options: { onResult?: (message: string) => void } = {}) {
  const { draft, lastRoll, say, canEdit } = useSheet<Dnd5eSheet>()
  const { restBlocked } = useEncounterSeat()
  const sheet = computed(() => draft.value.sheet)
  const level = computed(() => draft.value.level)
  const result = useBattleResult()
  const attacks = useDnd5eAttacks()
  const reactions = useDnd5eReactions()
  const acting = useDnd5eActions()
  const casting = useDnd5eCasting()
  const typed = useTypedRoll()

  const pending = shallowRef<Pending | null>(null)
  const recoverPick = ref<string[] | null>(null)

  /** Posts what the sheet said while `run` ran: to the result bar and party chat. */
  function post(line: string) {
    if (!line) return
    result.set(line)
    options.onResult?.(line)
  }

  /** Runs a sheet call and posts the line it said; a manual-dice roll waits for its dice. */
  function run(name: string, roll: Omit<Pending, 'name'> | null, call: () => void) {
    if (!canEdit.value) return
    lastRoll.value = ''
    call()
    const said = lastRoll.value
    pending.value = roll && roll.prompt(roll.key) ? { name, ...roll } : null
    if (pending.value) {
      result.set(`${draft.value.name}: roll for ${name}`, pending.value.prompt(roll!.key))
      return
    }
    post(said)
  }

  /** The dice the player typed for the waiting roll. */
  function submitDice(values: number[]) {
    const p = pending.value
    if (!p) return
    run(p.name, p, () => p.submit(values))
  }

  const prompt = computed(() => pending.value?.prompt(pending.value.key) ?? '')

  const turn = computed(() => sheet.value.turn ?? newTurn())
  const onTurn = computed(() => !sheet.value.inEncounter || !!sheet.value.turn?.active)
  const waiting = computed(() => !!sheet.value.inEncounter && !sheet.value.turn?.active)

  const base = { tier: null, actions: 0, mana: 0, dice: '', detail: '', desc: '', school: null }
  const costOf = (c: Dnd5eCost | null | undefined) => (c ? COST_LABEL[c] : 'Free')

  /** The toggles the sheet's weapon card shows above Roll, with its labels, and its rider chips. */
  function gripsOf(c: Dnd5eAttackCard): BattleGrip[] {
    const now = attacks.grips.value[c.key] ?? {}
    const grip = (part: keyof Dnd5eGrip, label: string, short: string, title: string) => ({
      key: part,
      label,
      short,
      title,
      on: !!now[part],
      toggle: () => attacks.setGrip(c.key, part),
    })
    const out: BattleGrip[] = []
    if (c.canGrip.twoHands)
      out.push(grip('twoHands', 'Two hands', '2H', 'Versatile: the bigger damage die in two hands'))
    if (c.canGrip.thrown)
      out.push(grip('thrown', 'Thrown', 'Thr', 'Thrown: a ranged attack with the same ability'))
    if (c.canGrip.offhand)
      out.push(
        grip(
          'offhand',
          'Off-hand',
          'Off',
          'Light: the extra attack with a second Light weapon (a Bonus Action, or part of the Attack action with Nick)',
        ),
      )
    if (c.canGrip.long || now.thrown)
      out.push(grip('long', 'Long range', 'Far', 'Beyond normal range: Disadvantage'))
    if (attacks.sneakable(c.plan)) {
      const on = attacks.sneakOn(c)
      out.push({
        key: 'sneak',
        label: 'Sneak Attack',
        short: 'SA',
        title:
          'Sneak Attack, once a turn: with Advantage, or an ally within 5 ft of the target and no Disadvantage',
        on,
        toggle: () => {
          attacks.sneakPick.value = { ...attacks.sneakPick.value, [c.key]: !on }
        },
      })
    }
    const picks = attacks.picksOf(c)
    for (const o of attacks.ridersOf(c).filter((r) => r.fits)) {
      const on = picks.some((p) => p.key === o.def.key)
      out.push({
        key: `rider:${o.def.key}`,
        label: o.def.name,
        short: o.def.name
          .split(/\s+/)
          .map((w) => w[0])
          .join('')
          .slice(0, 3),
        title: o.title,
        why: o.why,
        on,
        ...(o.types.length > 1
          ? {
              types: {
                options: o.types,
                at: picks.find((p) => p.key === o.def.key)?.type ?? o.types[0]!,
                set: (type: string) =>
                  attacks.setPicks(
                    c,
                    picks.map((p) => (p.key === o.def.key ? { ...p, type } : p)),
                  ),
              },
            }
          : {}),
        toggle: () =>
          attacks.setPicks(
            c,
            on
              ? picks.filter((p) => p.key !== o.def.key)
              : [...picks, { key: o.def.key, ...(o.types.length > 1 ? { type: o.types[0] } : {}) }],
          ),
      })
    }
    return out
  }

  const weaponTiles = computed<BattleTile[]>(() =>
    attacks.cards.value.map((c) => ({
      ...base,
      key: `weapon:${c.key}`,
      name: c.plan.name,
      kind: 'weapon' as const,
      group: 'attack' as const,
      cost: c.plan.cost === 'attack' ? 'Attack action' : costOf(c.plan.cost),
      dice: attacks.damageOf(c),
      detail: `${sign(c.plan.test.bonus)} to hit`,
      desc: [
        ...c.props.map((p) => p.label),
        c.plan.mastery && c.masteryName
          ? `Mastery ${c.masteryName}: ${MASTERY_TEXT[c.masteryName as keyof typeof MASTERY_TEXT]}`
          : '',
      ]
        .filter(Boolean)
        .join(' · '),
      offTurn: false,
      unavailable: costWhy(sheet.value, c.plan.cost),
      oddsText: [attacks.oddsText(c.plan), attacks.modeLabel(c.plan)].filter(Boolean).join(' · '),
      ruleParts: [
        ...c.props,
        ...(c.masteryName
          ? [
              {
                label: `${c.masteryName}${c.plan.mastery ? '' : ' (no mastery)'}`,
                title: c.masteryName,
                text: MASTERY_TEXT[c.masteryName as keyof typeof MASTERY_TEXT],
              },
            ]
          : []),
      ],
      grips: gripsOf(c),
      use: () => run(c.plan.name, { ...attacks.typed, key: c.key }, () => attacks.attack(c)),
    })),
  )

  function spellTile(r: Dnd5eSpellRef, group: 'attack' | 'support' | 'react'): BattleTile | null {
    const def = casting.defOf(r.slug)
    if (!def) return null
    const opts = casting.options(r)
    const at = casting.option(r)
    const key = `spell:${r.slug}`
    return {
      ...base,
      key: group === 'react' ? `react:${key}` : key,
      name: r.name,
      kind: group === 'react' ? ('reaction' as const) : ('spell' as const),
      group,
      tier: r.level,
      tierLabel: levelName(r.level),
      school: def.school,
      cost: costOf(spellCost(def)),
      dice: casting.damage(r),
      detail: group === 'react' ? (def.trigger ?? '') : def.range,
      desc: [def.concentration ? 'Concentration' : '', def.duration, def.summary ?? def.text]
        .filter(Boolean)
        .join(' · '),
      offTurn: group === 'react' || (waiting.value && !casting.why(r)),
      unavailable: casting.why(r),
      castWith: {
        options: opts.map((o) => ({
          key: o.key,
          label: `${o.label}${o.left !== undefined ? ` (${o.left} left)` : ''}`,
        })),
        at: at?.key ?? '',
        short: shortOf(at),
        set: (k: string) => casting.choose(r, k),
      },
      use: () => run(r.name, { ...casting.typed, key }, () => casting.cast(r)),
    }
  }

  const spellTiles = computed<BattleTile[]>(() => {
    const attackSlugs = new Set(attacks.spellAttacks.value.map((r) => r.slug))
    return casting.spells.value
      .filter((r) => !r.book)
      .map((r) => {
        const reaction = casting.defOf(r.slug)?.activation === 'reaction'
        return spellTile(r, reaction ? 'react' : attackSlugs.has(r.slug) ? 'attack' : 'support')
      })
      .filter((t): t is BattleTile => t !== null)
  })

  const amounts = ref<Record<string, number>>({})
  /** The tile's chosen amount, kept per tile and clamped to `min`…`max`. */
  function amountOf(id: string, min: number, max: number) {
    const clamp = (n: number) => Math.max(min, Math.min(max, Math.floor(n) || min))
    return {
      at: clamp(amounts.value[id] ?? min),
      set: (n: number) => {
        amounts.value = { ...amounts.value, [id]: clamp(n) }
      },
    }
  }

  function entryTile(e: Dnd5eEntry, group: 'attack' | 'support' | 'react'): BattleTile {
    const key = `act:${e.key}`
    const why = entryWhy(sheet.value, e)
    const left = e.resource ? usesLeft(sheet.value, e.resource) : 0
    const max = sheet.value.resources?.find((x) => x.name === e.resource)?.max ?? 0
    const useWith = (amount: number) => () =>
      run(e.name, { ...typed, key }, () =>
        typed.run(key, e.name, () => say(useEntry(sheet.value, level.value, e, { amount }))),
      )
    const spend = e.rule?.pool && left > 0 ? amountOf(key, 1, left) : null
    return {
      ...base,
      key: `${group === 'react' ? 'react' : 'ability'}:${e.key}`,
      name: e.name,
      kind: group === 'react' ? ('reaction' as const) : ('ability' as const),
      group,
      cost: costOf(e.cost),
      dice: e.dice ? `${e.dice}${e.damageType ? ` ${e.damageType}` : ''}` : '',
      detail: e.resource
        ? `${left}/${max} ${e.resource === e.name ? 'left' : e.resource}`
        : e.save
          ? `DC ${e.save.dc} ${e.save.ability}`
          : e.from,
      desc: e.text,
      offTurn: group === 'react' || (waiting.value && why === ''),
      unavailable: why || (e.rule?.pool && left < 1 ? 'None left' : ''),
      ...(spend
        ? {
            amount: { ...spend, min: 1, max: left, label: `${e.resource ?? e.name} to spend` },
            use: useWith(spend.at),
          }
        : { use: useWith(1) }),
    }
  }

  const entryTiles = computed<BattleTile[]>(() => [
    ...attacks.abilities.value.map((e) => entryTile(e, 'attack')),
    ...acting.usable.value.map((e) => entryTile(e, 'support')),
    ...attacks.riders.value.map((e) => entryTile(e, 'support')),
    ...reactions.shown.value.map((e) => entryTile(e, 'react')),
  ])

  const reactionAttackTiles = computed<BattleTile[]>(() =>
    reactions.attacks.value.map((r) => {
      const key = `rea:${r.key}`
      const list = reactions.usable(r)
      const fire = () => run(r.name, { ...reactions.typed, key }, () => reactions.reactionAttack(r))
      return {
        ...base,
        key: `react:attack:${r.key}`,
        name: r.name,
        kind: 'reaction' as const,
        group: 'react' as const,
        cost: 'Reaction',
        dice: r.dice ?? '',
        detail: r.spend ? `1 ${r.spend}` : '',
        desc: r.note,
        offTurn: true,
        unavailable: reactions.why(r),
        choices:
          list.length > 1
            ? list.map((m) => ({
                key: String(m.i),
                label: m.w.name,
                unavailable: '',
                use: () => {
                  reactions.picked.value = { ...reactions.picked.value, [r.key]: m.i }
                  fire()
                },
              }))
            : undefined,
        use: fire,
      }
    }),
  )

  const meetTiles = computed<BattleTile[]>(() =>
    reactions.meet.value.map((m) => ({
      ...base,
      key: `react:meet:${m.key}`,
      name: m.ac ? `${m.name} +${m.ac}` : m.name,
      kind: 'reaction' as const,
      group: 'react' as const,
      cost: 'Reaction',
      detail: 'An attack comes at you',
      desc: m.note,
      offTurn: true,
      unavailable: m.why,
      use: () => run(m.name, null, () => reactions.meetAttack(m.key)),
    })),
  )

  const coreTiles = computed<BattleTile[]>(() =>
    DND5E_CORE_ACTIONS.filter((a) => a.id !== 'attack' && a.id !== 'magic').map((a) => {
      const help = a.id === 'help' && acting.helping.allies.value.length > 0
      return {
        ...base,
        key: `core:${a.id}`,
        name: a.name,
        kind: 'core' as const,
        group: 'support' as const,
        cost: costOf(a.cost),
        desc: a.text,
        offTurn: false,
        unavailable: help ? acting.helping.why.value : costWhy(sheet.value, a.cost),
        choices: help
          ? acting.helping.allies.value.map((ally) => ({
              key: ally.id,
              label: ally.name,
              unavailable: '',
              use: () => void acting.helping.help(ally.id).then(post),
            }))
          : undefined,
        use: () => run(a.name, null, () => acting.core(a.id)),
      }
    }),
  )

  const summons = useDnd5eSummons()
  const { entries } = useDnd5eSheet()
  const extra = (
    t: Partial<BattleTile> & Pick<BattleTile, 'key' | 'name' | 'use'>,
  ): BattleTile => ({
    ...base,
    kind: 'ability',
    group: 'support',
    offTurn: false,
    unavailable: '',
    ...t,
  })
  /** Runs a rules call that returns its line, through `say` so it posts like the rest. */
  const said = (name: string, line: () => string) => () => run(name, null, () => say(line()))

  /**
   * The Companions panel's play controls beside the attacks the hero column has: each
   * creature's other actions (with uses left), the features' tricks, Reassert control, and making
   * a feature's companion (its option, or with a spell slot).
   */
  const summonTiles = computed<BattleTile[]>(() => {
    const out: BattleTile[] = []
    const COST: Record<string, string> = {
      action: 'Action',
      bonus: 'Bonus Action',
      reaction: 'Reaction',
      free: 'Free',
    }
    for (const v of summons.views.value) {
      for (const a of v.actions.filter((x) => x.cost !== 'reaction'))
        out.push(
          extra({
            key: `summon:${v.summon.id}:${a.key}`,
            name: `${v.summon.name}: ${a.name}`,
            kind: 'summon',
            cost: COST[a.cost] ?? 'Free',
            dice: a.roll ?? '',
            detail: a.max !== undefined ? `${a.left}/${a.max} left` : '',
            desc: a.text,
            unavailable: summons.actWhy(v, a),
            use: () =>
              run(a.name, { ...summons.typed, key: `summon:${v.summon.id}` }, () =>
                summons.act(v, a.key),
              ),
          }),
        )
      const tricks = summons.tricks(v)
      const TRICKS = {
        noConcentration: 'Without Concentration',
        illusion: 'Cast as an Illusion',
        split: 'Split in two',
      } as const
      for (const k of Object.keys(TRICKS) as (keyof typeof TRICKS)[])
        if (tricks[k])
          out.push(
            extra({
              key: `summon:${v.summon.id}:trick:${k}`,
              name: `${v.summon.name}: ${TRICKS[k]}`,
              kind: 'summon',
              cost: 'Free',
              offTurn: true,
              use: () => run(TRICKS[k], null, () => summons.trick(v, k)),
            }),
          )
      if (v.def.id === 'create-undead')
        out.push(
          extra({
            key: `summon:${v.summon.id}:reassert`,
            name: `${v.summon.name}: Reassert control`,
            kind: 'summon',
            cost: 'Action',
            unavailable: summons.reassertWith(v) ? '' : 'No spell slot left that controls them',
            use: () => run('Reassert control', null, () => summons.reassert(v)),
          }),
        )
    }
    for (const m of summons.makers.value) {
      const viaSlot = m.why === 'None left' && !m.slotWhy
      out.push(
        extra({
          key: `make:${m.def.id}`,
          name: `Make ${m.def.name}`,
          kind: 'summon',
          cost: m.def.make?.cost === 'magic' ? 'Magic action' : 'Free',
          detail: `${m.out}/${m.cap} out`,
          desc: m.def.summary ?? '',
          unavailable: viaSlot ? '' : m.why,
          choices:
            m.kinds.length > 1 || viaSlot
              ? (m.kinds.length ? m.kinds : [{ name: '' }]).map((k) => ({
                  key: k.name || 'make',
                  label: `${k.name || m.def.name}${viaSlot ? ' · with a spell slot' : ''}`,
                  unavailable: '',
                  use: () =>
                    run(m.def.name, null, () => {
                      if (k.name) summons.setNext(m.def.id, k.name)
                      summons.make(m.def, viaSlot ? 'slot' : 'use')
                    }),
                }))
              : undefined,
          use: () => run(m.def.name, null, () => summons.make(m.def)),
        }),
      )
    }
    return out
  })

  /**
   * The Resources panel's and Wild Shape panel's play controls: Wild Shape into a known form and
   * out, Font of Magic both ways by slot level, Arcane Recovery a slot level at a time, Magical
   * Cunning, buying a use back with a slot, and the Spell-Storing Item's stored spell.
   */
  const resourceTiles = computed<BattleTile[]>(() => {
    const out: BattleTile[] = []
    const s = sheet.value
    const hero = dnd5eHero(s, level.value)
    const form = activeForm(s)
    for (const f of s.beastForms ?? [])
      if (f.name !== form?.name)
        out.push(
          extra({
            key: `wild:${f.name}`,
            name: `Wild Shape: ${f.name}`,
            cost: 'Bonus Action',
            detail: `AC ${f.ac} · ${f.speed}`,
            desc: f.attacks
              .map((a) => `${a.name} ${sign(a.bonus)}, ${a.damage} ${a.type}`)
              .join(' · '),
            offTurn: false,
            unavailable: shapeWhy(s),
            use: said('Wild Shape', () => assumeForm(s, level.value, f.name)),
          }),
        )
    if (form)
      out.push(
        extra({
          key: 'wild:leave',
          name: `Leave ${form.name} form`,
          cost: 'Bonus Action',
          offTurn: true,
          unavailable: costWhy(s, 'bonus'),
          use: said('Wild Shape', () => leaveForm(s, level.value)),
        }),
      )
    const levels = slotsMax(s)
      .map((n, i) => ({ level: i + 1, max: n, left: slotsLeft(s)[i] ?? 0 }))
      .filter((x) => x.max > 0)
    const points = usesLeft(s, SORCERY_POINTS)
    if (s.resources?.some((r) => r.name === SORCERY_POINTS) && levels.length) {
      const font = levels.filter((x) => x.level <= 5)
      const lo = font[0]?.level ?? 1
      const hi = font.at(-1)?.level ?? 1
      const slotPick = amountOf('font:slot', lo, hi)
      const pointPick = amountOf('font:points', lo, hi)
      const slotAt = font.find((x) => x.level === slotPick.at)
      const cost = FONT_COST[pointPick.at] ?? 99
      out.push(
        extra({
          key: 'font:slot',
          name: 'Font of Magic: slot → points',
          cost: 'Free',
          detail: `${points} Sorcery Points`,
          offTurn: true,
          unavailable: !font.some((x) => x.left > 0)
            ? 'No slots left'
            : slotAt && slotAt.left > 0
              ? ''
              : `No ${levelName(slotPick.at)} slots left`,
          amount: {
            ...slotPick,
            min: lo,
            max: hi,
            label: `Slot level (${slotAt?.left ?? 0} left) → ${slotPick.at} points`,
            show: `L${slotPick.at}`,
          },
          use: said('Font of Magic', () => slotToPoints(s, slotPick.at)),
        }),
        extra({
          key: 'font:points',
          name: 'Font of Magic: points → slot',
          cost: 'Bonus Action',
          detail: `${points} Sorcery Points`,
          unavailable: costWhy(s, 'bonus') || (points >= cost ? '' : `Needs ${cost} points`),
          amount: {
            ...pointPick,
            min: lo,
            max: hi,
            label: `Slot level · ${cost} points`,
            show: `L${pointPick.at}`,
          },
          use: said('Font of Magic', () => {
            const why = costWhy(s, 'bonus')
            if (why) return `Font of Magic: ${why}.`
            const line = pointsToSlot(s, pointPick.at)
            if (line.startsWith('Font of Magic:')) payCost(s, level.value, 'bonus')
            return line
          }),
        }),
      )
    }
    if (s.resources?.some((r) => r.name === 'Arcane Recovery')) {
      const budget = Math.ceil(hero.levelOf('Arcane Recovery') / 2)
      const spent = levels
        .filter((x) => x.level < 6 && x.level <= budget)
        .flatMap((x) =>
          Array.from({ length: x.max - x.left }, (_, i) => ({ key: `${x.level}:${i}`, ...x })),
        )
      const greedy: string[] = []
      let room = budget
      for (const x of [...spent].reverse())
        if (x.level <= room) {
          greedy.push(x.key)
          room -= x.level
        }
      const keys = new Set(spent.map((x) => x.key))
      const chosen = new Set((recoverPick.value ?? greedy).filter((k) => keys.has(k)))
      const picked = spent.filter((x) => chosen.has(x.key))
      const total = picked.reduce((n, x) => n + x.level, 0)
      out.push(
        extra({
          key: 'arcane-recovery',
          name: 'Arcane Recovery',
          cost: 'Short Rest',
          detail: picked.length
            ? `Recover ${picked.map((x) => levelName(x.level)).join(', ')}`
            : `Up to ${budget} slot levels`,
          offTurn: false,
          unavailable:
            usesLeft(s, 'Arcane Recovery') < 1
              ? 'Used'
              : restBlocked.value
                ? restBlocked.value
                : !spent.length
                  ? 'No slots to recover'
                  : !picked.length
                    ? 'Choose the slots to recover'
                    : '',
          grips: spent.map((x) => {
            const on = chosen.has(x.key)
            return {
              key: x.key,
              label: `${levelName(x.level)} slot`,
              short: `L${x.level}`,
              title: `Recover a ${levelName(x.level)} slot`,
              on,
              why: !on && total + x.level > budget ? `Over the ${budget}-level budget` : '',
              toggle: () => {
                const next = new Set(chosen)
                if (on) next.delete(x.key)
                else next.add(x.key)
                recoverPick.value = [...next]
              },
            }
          }),
          use: said('Arcane Recovery', () => {
            if (restBlocked.value) return `Arcane Recovery: ${restBlocked.value}.`
            const line = arcaneRecovery(
              s,
              level.value,
              picked.map((x) => x.level),
            )
            recoverPick.value = null
            return line
          }),
        }),
      )
    }
    if (s.resources?.some((r) => r.name === 'Magical Cunning'))
      out.push(
        extra({
          key: 'magical-cunning',
          name: 'Magical Cunning',
          cost: '1 minute',
          detail: `${usesLeft(s, 'Magical Cunning')} left`,
          offTurn: true,
          unavailable:
            usesLeft(s, 'Magical Cunning') < 1 ? 'Used' : !s.pactUsed ? 'No Pact slots spent' : '',
          use: said('Magical Cunning', () => magicalCunning(s)),
        }),
      )
    const restores: Record<string, Dnd5eRestoreCost> = {}
    for (const e of entries.value) {
      const c = e.resource === e.name ? restoreCost(e.restore) : null
      if (c && !restores[e.name]) restores[e.name] = c
    }
    if (hero.has('Font of Inspiration')) restores['Bardic Inspiration'] = { slot: 1, n: 1 }
    if (hero.has('Mystic Focus')) restores['Monk’s Focus'] = { slot: 1, n: 1, perLevel: true }
    if (hero.has('Wild Resurgence')) restores['Wild Shape'] = { slot: 1, n: 1 }
    if (hero.has('Distant Transposition')) restores['Benign Transposition'] = { slot: 3, n: 1 }
    for (const [name, c] of Object.entries(restores)) {
      const r = s.resources?.find((x) => x.name === name)
      if (!r) continue
      const left = usesLeft(s, name)
      const at = restoreSlots(s, c)
      out.push(
        extra({
          key: `restore:${name}`,
          name: `Restore ${name}`,
          cost: 'Free',
          detail: `${left}/${r.max} left`,
          offTurn: true,
          unavailable: left >= r.max ? 'Full' : c.slot && !at.length ? 'No slot to spend' : '',
          ...(c.slot
            ? {
                choices: at.map((l) => ({
                  key: String(l),
                  label: `With a ${levelName(l)} slot`,
                  unavailable: '',
                  use: said(name, () => restoreUse(s, name, c, l)),
                })),
              }
            : {}),
          use: said(name, () => restoreUse(s, name, c, at[0] ?? 0)),
        }),
      )
    }
    const st = s.storedSpell
    if (st) {
      const ref = casting.spells.value.find((r) => r.slug === st.slug) ?? {
        slug: st.slug,
        name: st.name,
        level: st.level,
        from: 'Spell-Storing Item',
        ability: 'INT' as const,
        atWill: true,
      }
      const stored = { ...ref, atWill: true, book: false, always: true }
      delete stored.free
      out.push(
        extra({
          key: 'stored-spell',
          name: `Spell-Storing Item: ${st.name}`,
          kind: 'spell',
          cost: 'Action',
          detail: `${st.uses ?? ''} uses`.trim(),
          unavailable: casting.storedWhy(),
          use: () =>
            run(st.name, { ...casting.typed, key: `spell:${st.slug}` }, () => casting.castStored()),
        }),
      )
    }
    return out
  })

  const actions = computed<BattleTile[]>(() => [
    ...weaponTiles.value,
    ...spellTiles.value,
    ...entryTiles.value,
    ...reactionAttackTiles.value,
    ...meetTiles.value,
    ...coreTiles.value,
    ...summonTiles.value,
    ...resourceTiles.value,
  ])

  const turnModel = useDnd5eTurnSteps().model
  const movement = computed(() =>
    sheet.value.inEncounter && turn.value.active ? (turnModel.value.movement ?? null) : null,
  )

  const note = computed(() =>
    dnd5eReadyNote(actions.value, {
      onTurn: onTurn.value,
      actions: turn.value.actions,
      bonus: turn.value.bonus,
      reaction: turn.value.reaction,
      movement: movement.value,
    }),
  )

  /** Healing the last spell rolled, offered to the caster (the sheet's "Heal yourself"). */
  const healed = computed(() => casting.healed.value?.amount ?? 0)
  function healSelf() {
    run('Heal yourself', null, () => casting.healSelf())
  }

  return {
    actions,
    onTurn,
    note,
    prompt,
    submitDice,
    healed,
    healSelf,
    chips: attacks.chips,
    toggleMode: attacks.toggleMode,
    lastResult: result.text,
    lastDetail: result.detail,
  }
}
