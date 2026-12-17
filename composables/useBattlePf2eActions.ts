// Every action of the PF2e hero in the current sheet editor as battle-board tiles, as
// useBattleActions does for Nimble and useBattleDnd5eActions for 5e. Nothing here is a rule:
// each tile's `unavailable` is the reason the sheet's own button shows (the Attacks panel's
// Strike reason, usePf2eActions' `why`, a spell's `why`), and its `use` is the call that button
// makes (usePf2eStrikes' attack, usePf2eActions' act, the Spells panel's cast). PF2e rolls damage
// after the degree (Player Core p. 401), so a Strike, or an ability that made Strikes, leaves a
// damage roll waiting (`damage`), as the sheet's Damage and Critical buttons under it.
import type { Pf2eSheet } from '~/types/sheets'
import type { BattleChoice, BattleGrip, BattleTile } from '~/composables/useBattleActions'
import type { Pf2eSpellAttack } from '~/composables/usePf2eSpellAttacks'
import type { Pf2eCost } from '~/utils/pf2eAbilityRules'
import { sign } from '~/utils/dice'
import {
  NOT_YOUR_TURN,
  type Pf2eActionEntry,
  type Pf2eRowState,
  cantAct,
  costGlyph,
  frequencyLabel,
  offTurn,
  usableOffTurn,
} from '~/utils/pf2eActions'

/** A manual-dice roll waiting for the player's dice: its prompt and where the dice go. */
interface Pending {
  name: string
  prompt: string
  submit: (values: number[]) => void
}

/** Damage waiting after a Strike: what made it, whether it was a critical hit, the roll. */
interface DamageNext {
  name: string
  crit: boolean
  roll: (crit: boolean) => void
}

const ORD = ['1st', '2nd', '3rd']

/** A cost as the tile shows it: pips for actions, else a word ("Reaction", "Free", "10 minutes"). */
function costOf(c: Pf2eCost | undefined): { actions: number; cost?: string } {
  if (!c) return { actions: 0, cost: 'Free' }
  if (c.kind === 'actions')
    return c.min === c.max
      ? { actions: c.min }
      : { actions: c.min, cost: `${c.min}–${c.max} actions` }
  if (c.kind === 'reaction') return { actions: 0, cost: 'Reaction' }
  if (c.kind === 'free') return { actions: 0, cost: 'Free' }
  return { actions: 0, cost: c.text }
}

export function useBattlePf2eActions(options: { onResult?: (message: string) => void } = {}) {
  const { draft, canEdit, lastRoll, say } = useSheet<Pf2eSheet>()
  const sheet = computed(() => draft.value.sheet)
  const auth = useAuthStore()
  const ownDice = computed(() => auth.profile?.own_dice ?? false)
  const result = useBattleResult()
  const strikesApi = usePf2eStrikes()
  const acting = usePf2eActions()
  const spellRegistry = usePf2eSpellAttacks()
  const { claim } = useResultOwner()
  const { model: turnModel } = usePf2eTurnSteps()

  const pending = shallowRef<Pending | null>(null)
  const damage = shallowRef<DamageNext | null>(null)

  function post(line: string) {
    if (!line) return
    result.set(line)
    options.onResult?.(line)
  }

  /** Runs a sheet call and posts what it said. */
  function run(call: () => void) {
    lastRoll.value = ''
    call()
    post(lastRoll.value)
  }

  const base = { tier: null, mana: 0, dice: '', detail: '', desc: '', school: null }
  const onTurn = computed(() => !offTurn(sheet.value))

  // --- Strikes ------------------------------------------------------------------------
  /** The Attacks panel's reason a Strike can't be made now (Player Core p. 418). */
  const strikeWhy = computed(() => {
    if (!canEdit.value) return 'Read only'
    const s = sheet.value
    const stopped = cantAct(s)
    if (stopped) return stopped
    if (offTurn(s)) return NOT_YOUR_TURN
    const t = s.turn
    if (t?.active && t.finisher) return 'Finisher used'
    if (t?.active && t.actions < 1) return 'No actions left'
    return ''
  })

  function strikeDamage(index: number, name: string) {
    return (crit: boolean) => {
      const roll = (dice?: number[]) =>
        run(() =>
          claim(`strike:${index}`, () => strikesApi.damage(index, crit, dice ? { dice } : {})),
        )
      if (ownDice.value) {
        pending.value = {
          name: `${name} damage`,
          prompt: `Dice you rolled: ${strikesApi.damageDice(index, crit).label}`,
          submit: (values) => {
            pending.value = null
            roll(values)
            damage.value = null
          },
        }
        return
      }
      roll()
      damage.value = null
    }
  }

  function strike(index: number, d20?: number) {
    const w = strikesApi.strikes.value[index]
    if (!w || strikeWhy.value) return
    const step = strikesApi.nextAttack.value
    if (ownDice.value && d20 === undefined) {
      pending.value = {
        name: w.name,
        prompt: `d20 you rolled for the ${ORD[step]} attack with ${w.name}`,
        submit: (values) => {
          pending.value = null
          strike(index, values[0])
        },
      }
      return
    }
    run(() =>
      claim(`strike:${index}`, () => {
        const t = sheet.value.turn
        if (t?.active) t.actions -= 1
        strikesApi.attack(index, { map: step, ...(d20 !== undefined ? { d20 } : {}) })
      }),
    )
    const degree = strikesApi.lastDegree.value[index]
    damage.value =
      degree === 'failure' || degree === 'critical failure'
        ? null
        : { name: w.name, crit: degree === 'critical success', roll: strikeDamage(index, w.name) }
  }

  const { traitText, runeText } = usePf2eRuleTexts()
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
  type Strike = (typeof strikesApi.strikes.value)[number]

  /** A Strike's damage type, traits and runes, each with its rules (the sheet card's lines). */
  const strikeParts = (w: Strike) => [
    ...(w.type ? [{ label: cap(w.type) }] : []),
    ...w.traits.map((t) => ({ label: cap(t), title: t, text: traitText(t) })),
    ...w.runes.map((r) => ({ label: r, title: r, text: runeText(r) })),
    ...(w.dmgNote ? [{ label: w.dmgNote }] : []),
  ]

  /** The sheet card's Two hands and Versatile toggles. */
  function strikeGrips(w: Strike): BattleGrip[] {
    const out: BattleGrip[] = []
    if (w.twoHandDie)
      out.push({
        key: 'twoHands',
        label: 'Two hands',
        short: '2H',
        title: `Two-hand: d${w.twoHandDie} damage dice while held in two hands`,
        on: w.twoHands,
        toggle: () => strikesApi.toggleTwoHands(w.index),
      })
    if (w.versatile)
      out.push({
        key: 'versatile',
        label: w.versatile,
        short: w.versatile.slice(0, 3),
        title: `Versatile: deal ${w.versatile.toLowerCase()} damage instead`,
        on: w.versatileOn,
        toggle: () => strikesApi.toggleVersatile(w.index),
      })
    return out
  }

  const strikeTiles = computed<BattleTile[]>(() =>
    strikesApi.strikes.value.map((w) => {
      // The attack the tile rolls (strike() uses nextAttack), so its numbers match the roll.
      const step = strikesApi.nextAttack.value
      const atk = w.atks[step]
      const c = atk?.chances
      const ac = strikesApi.targetAc.value
      return {
        ...base,
        key: `weapon:${w.index}`,
        name: w.name,
        kind: 'weapon' as const,
        group: 'attack' as const,
        actions: 1,
        dice: `${w.dice}${w.type ? ` ${w.type}` : ''}`,
        detail: `${atk?.text ?? sign(w.bonus)} to hit · ${ORD[step]} attack`,
        desc: [w.traits.join(', '), w.dmgNote, ...w.runes].filter(Boolean).join(' · '),
        offTurn: false,
        unavailable: strikeWhy.value,
        oddsText: c && ac ? `vs AC ${ac}: ${c.hit + c.crit}% hit · ${c.crit}% crit` : '',
        grips: strikeGrips(w),
        ruleParts: strikeParts(w),
        use: () => strike(w.index),
      }
    }),
  )

  // --- Abilities ----------------------------------------------------------------------
  /** Each ability's row state, as the sheet's rows keep theirs (weapon, skill, the Strikes made). */
  const rows = new Map<string, Pf2eRowState>()
  const rowOf = (e: Pf2eActionEntry) => {
    let st = rows.get(e.key)
    if (!st) rows.set(e.key, (st = {}))
    return st
  }

  function useEntry(e: Pf2eActionEntry, patch: Partial<Pf2eRowState> = {}) {
    const st = Object.assign(rowOf(e), patch, { struck: [] })
    run(() => acting.act(e, st))
    const prompt = acting.typedPrompt(e)
    pending.value = prompt
      ? {
          name: e.name,
          prompt,
          submit: (values) => {
            pending.value = null
            run(() => acting.typedSubmit(values))
            afterStrikes(e, st)
          },
        }
      : null
    afterStrikes(e, st)
  }

  /** Strikes the use made that landed: their damage waits, as under the sheet's row. */
  function afterStrikes(e: Pf2eActionEntry, st: Pf2eRowState) {
    const struck = st.struck ?? []
    const landed = struck.filter((x) => x.degree !== 'failure' && x.degree !== 'critical failure')
    damage.value = landed.length
      ? {
          name: e.name,
          crit: landed.some((x) => x.degree === 'critical success'),
          roll: (crit) => {
            run(() => acting.actDamage(e, crit, st))
            damage.value = null
          },
        }
      : null
  }

  /** Picks that complete a use: the weapon, the skill, Treat Wounds' DC, the actions spent. */
  function choicesOf(e: Pf2eActionEntry): BattleChoice[] | undefined {
    const pick = (key: string, label: string, patch: Partial<Pf2eRowState>) => ({
      key,
      label,
      unavailable: '',
      use: () => useEntry(e, patch),
    })
    if (e.rules.strike) {
      const weapons = acting.weaponsFor(e)
      if (weapons.length > 1 && !e.rules.strike.twoWeapons)
        return weapons.map((w) => pick(String(w.index), w.name, { weapon: w.index }))
    }
    const skills = acting.choicesFor(e)
    if (skills.length > 1)
      return skills.map((c) =>
        pick(c.skill, `${c.skill} ${sign(c.bonus)}${c.note ? ` (${c.note})` : ''}`, {
          skill: c.skill,
        }),
      )
    const tiers = acting.tiersFor(e)
    if (tiers.length > 1)
      return tiers.map((t) =>
        pick(t.rank, `DC ${t.dc}${t.bonus ? `, +${t.bonus} healing` : ''}`, { tier: t.rank }),
      )
    const c = e.rules.cost
    if (c?.kind === 'actions' && c.max > c.min)
      return Array.from({ length: c.max - c.min + 1 }, (_, i) => c.min + i).map((n) => ({
        ...pick(String(n), `${n} ${n === 1 ? 'action' : 'actions'}`, { actions: n }),
        unavailable: acting.why(e, n),
      }))
    return undefined
  }

  function entryTile(
    e: Pf2eActionEntry,
    kind: 'ability' | 'reaction' | 'core',
    group: 'attack' | 'support' | 'react',
  ): BattleTile {
    const why = acting.why(e)
    const f = e.rules.frequency
    const glyph = costGlyph(e.rules.cost)
    return {
      ...base,
      ...costOf(e.rules.cost),
      key: `${kind}:${e.key}`,
      name: e.name,
      kind,
      group,
      dice: acting.dmgPreview(e),
      detail: f
        ? `${acting.left(e)} left · ${frequencyLabel(f)}`
        : (e.rules.trigger ?? e.from ?? (glyph ? '' : (e.rules.costNote ?? ''))),
      desc: e.summary,
      offTurn: usableOffTurn(e.rules),
      unavailable: why,
      choices: choicesOf(e),
      use: () => useEntry(e),
    }
  }

  const entryTiles = computed<BattleTile[]>(() => {
    const out: BattleTile[] = []
    for (const g of acting.grouped.value)
      for (const e of g.entries) {
        if (g.id === 'reactions') out.push(entryTile(e, 'reaction', 'react'))
        else out.push(entryTile(e, 'ability', e.rules.strike ? 'attack' : 'support'))
      }
    for (const e of acting.basicReactions.value) out.push(entryTile(e, 'reaction', 'react'))
    for (const e of [
      ...acting.basic.value,
      ...acting.skillActions.value,
      ...acting.classActions.value,
    ]) {
      // The Strike basic action is the weapon tiles.
      if (e.name === 'Strike') continue
      out.push(
        e.rules.cost?.kind === 'reaction'
          ? entryTile(e, 'reaction', 'react')
          : entryTile(e, 'core', 'support'),
      )
    }
    return out
  })

  // --- Spells -------------------------------------------------------------------------
  /** The attack and damage spells the board's Spells panels list (as the sheet's Attacks has). */
  const spellAttacks = computed<Pf2eSpellAttack[]>(() => Object.values(spellRegistry.value).flat())
  const spellTiles = computed<BattleTile[]>(() =>
    spellAttacks.value.map((s) => ({
      ...base,
      ...costOf(s.cost),
      key: `spell:${s.key}`,
      name: s.name,
      kind: 'spell' as const,
      group: 'attack' as const,
      tierLabel: s.ranks ? `Rank ${s.ranks.at}` : s.group,
      detail: s.summary || s.line,
      ...(s.ranks
        ? {
            castWith: {
              options: s.ranks.options.map((o) => ({
                key: String(o.rank),
                label: `Rank ${o.rank} slot (${o.left} left)${o.heightened ? '' : ', not heightened'}`,
              })),
              at: String(s.ranks.at),
              short: `R${s.ranks.at}`,
              set: (k: string) => s.ranks!.set(Number(k)),
            },
          }
        : {}),
      desc: s.text.replace(/\*\*|_|#+ /g, '').slice(0, 280),
      offTurn: false,
      unavailable: canEdit.value ? s.why : 'Read only',
      use: () => {
        damage.value = null
        run(s.cast)
      },
    })),
  )
  /** A cast still waiting for typed dice (Manual dice), from the Spells panel that cast it. */
  const spellPending = computed(() => spellAttacks.value.find((s) => s.prompt) ?? null)

  const actions = computed<BattleTile[]>(() => [
    ...strikeTiles.value,
    ...spellTiles.value,
    ...entryTiles.value,
  ])

  const note = computed(() => {
    if (!onTurn.value) {
      const ready = turnModel.value.reaction?.ready !== false
      return `Not your turn · ${ready ? 'Reaction ready' : 'Reaction used'} · only reactions and free actions`
    }
    const hidden = actions.value.filter((a) => a.unavailable !== '').length
    return [turnModel.value.leftText, hidden ? `hiding ${hidden} you can't use now` : '']
      .filter(Boolean)
      .join(' · ')
  })

  const prompt = computed(() => pending.value?.prompt ?? spellPending.value?.prompt ?? '')
  function submitDice(values: number[]) {
    if (pending.value) return pending.value.submit(values)
    const s = spellPending.value
    if (s) run(() => s.typed(values))
  }

  // A new turn or the end of combat drops a damage roll still waiting.
  watch(
    () => sheet.value.turn?.active,
    () => (damage.value = null),
  )

  /** The sheet's Fortune / Misfortune chips for the next attack (p. 400). */
  const chips = computed(() =>
    (['fortune', 'misfortune'] as const).map((k) => ({
      key: k,
      label: k === 'fortune' ? 'Fortune' : 'Misfortune',
      on: strikesApi.situation.value.fortune === k,
    })),
  )
  function toggleMode(key: string) {
    const k = key as 'fortune' | 'misfortune'
    const now = strikesApi.situation.value
    strikesApi.situation.value = { ...now, fortune: now.fortune === k ? 'normal' : k }
  }

  /**
   * The sheet's steppers, Nimble's Advantage / Disadvantage in PF2e terms: which attack of the
   * turn the next Strike is (MAP, p. 402) and the GM's circumstance bonus or penalty (p. 400).
   */
  const circumstance = computed(
    () => strikesApi.situation.value.bonus - strikesApi.situation.value.penalty,
  )
  const steppers = computed(() => [
    {
      key: 'map',
      label: 'Attack',
      hint: 'of the turn',
      value: strikesApi.nextAttack.value,
      min: 0,
      max: 2,
      text: ORD[strikesApi.nextAttack.value],
      title: 'Which attack of your turn the next Strike is: 2nd −5, 3rd −10 (agile −4, −8)',
    },
    {
      key: 'circumstance',
      label: 'Circumstance',
      hint: 'to the attack',
      value: circumstance.value,
      min: -4,
      max: 4,
      text: circumstance.value ? sign(circumstance.value) : '0',
      title: 'A circumstance bonus (Aid) or penalty the GM calls, until your turn starts or ends',
    },
  ])
  function step(key: string, by: number) {
    if (key === 'map') return strikesApi.setNextAttack(strikesApi.nextAttack.value + by)
    const v = Math.max(-4, Math.min(4, circumstance.value + by))
    strikesApi.situation.value = {
      ...strikesApi.situation.value,
      bonus: Math.max(0, v),
      penalty: Math.max(0, -v),
    }
  }

  return {
    actions,
    onTurn,
    note,
    steppers,
    step,
    prompt,
    submitDice,
    damage,
    chips,
    toggleMode,
    say,
    lastResult: result.text,
    lastDetail: result.detail,
  }
}
