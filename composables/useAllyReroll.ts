import type { NimbleAllyEffect, NimbleSheet } from '~/types/sheets'
import { recordDice, replayDice, rollDie, quietly, type DiceRecord } from '~/utils/dice'
import {
  allyRerolls,
  rerollLabel,
  rerollPick,
  spendAllyEffect,
  type RerollKind,
} from '~/utils/nimbleAllyEffects'

/** A reroll an ally gave that the last roll can take: the dice tray and the Ally effects strip offer it. */
export interface RerollOffer {
  hero: string
  label: string
  effect: NimbleAllyEffect
  use: () => void
}

/** `stamp` changes whenever a roll sets new offers, so the tray ties them to that roll's panel. */
const offers = shallowRef<{ stamp: number; list: RerollOffer[] }>({ stamp: 0, list: [] })

function setOffers(list: RerollOffer[], fresh = false) {
  offers.value = { stamp: offers.value.stamp + (fresh ? 1 : 0), list }
}

/** The rerolls the last roll can take (every sheet editor's), for the dice tray. */
export function useRerollOffers() {
  return offers
}

function nuxtState(): Record<string, unknown> | null {
  try {
    const state = (useNuxtApp() as { payload?: { state?: Record<string, unknown> } }).payload?.state
    return state ?? null
  } catch {
    return null
  }
}

/**
 * An ally's reroll (Songweaver's Inspiration, the Gnome's Optimistic) for the open hero: a roll
 * run through `rerollable` keeps its dice; while the hero holds a reroll for that kind of roll,
 * `offers` (the dice tray's "Reroll with Lark's Inspiration" button) can take it. The reroll puts
 * the sheet and its panel state back as they were before the roll, spends the effect, rerolls one
 * die (the Primary Die if it missed, else the lowest kept die; twice, keeping the better, with
 * Unfailing Courage; a missed attack's Primary Die can't come up 1 again with I'm So Famous!, and a
 * save succeeds), keeps the better of the two results and, when that changed anything, plays
 * the roll again with the same dice but that one, so every bonus, crit and armor is counted again.
 * Heroic Ballad's +WIL damage goes on a rerolled attack. If the sheet changed since the roll, the
 * new die is only reported. With Manual dice nothing is offered here (the strip asks instead).
 */
export function useAllyReroll() {
  const { draft, canEdit } = useSheet<NimbleSheet>()

  function snapshot() {
    const id = draft.value.id
    const state = nuxtState()
    const keys = state ? Object.keys(state).filter((k) => k.endsWith(`-${id}`)) : []
    return {
      sheet: JSON.stringify(draft.value.sheet),
      state: keys.map((k) => [k, JSON.stringify(state![k] ?? null)] as const),
    }
  }

  function restore(snap: ReturnType<typeof snapshot>) {
    const live = draft.value.sheet as unknown as Record<string, unknown>
    const copy = JSON.parse(snap.sheet) as Record<string, unknown>
    for (const k of Object.keys(live)) if (!(k in copy)) delete live[k]
    Object.assign(live, copy)
    const state = nuxtState()
    if (state) for (const [k, v] of snap.state) state[k] = JSON.parse(v)
  }

  function rerollable(
    kind: RerollKind,
    run: () => void,
    report: (line: string) => void,
    extraDamage?: (n: number) => void,
  ) {
    const hero = draft.value.id
    setOffers(offers.value.list.filter((o) => o.hero !== hero))
    if (!canEdit.value || draft.value.sheet.ownDice || !allyRerolls(draft.value.sheet, kind).length)
      return run()
    const before = snapshot()
    const record = recordDice(run)
    if (!record.main) return
    const after = JSON.stringify(draft.value.sheet)
    setOffers(
      [
        ...offers.value.list,
        ...allyRerolls(draft.value.sheet, kind).map((effect) => ({
          hero,
          label: rerollLabel(effect),
          effect,
          use: () => reroll(effect, { record, before, after, kind, run, report, extraDamage }),
        })),
      ],
      true,
    )
  }

  function reroll(
    effect: NimbleAllyEffect,
    roll: {
      record: DiceRecord
      before: ReturnType<typeof snapshot>
      after: string
      kind: RerollKind
      run: () => void
      report: (line: string) => void
      extraDamage?: (n: number) => void
    },
  ) {
    const { record, before, after, kind, run, report, extraDamage } = roll
    setOffers(offers.value.list.filter((o) => o.hero !== draft.value.id))
    if (!canEdit.value || !record.main) return
    const at = rerollPick(record.main, record.dropped, record.primary)
    const old = record.main[at]
    if (old === undefined) return
    const throws = quietly(() =>
      Array.from({ length: effect.adv ? 2 : 1 }, () => rollDie(record.sides, Math.random)),
    )
    const missed = kind === 'attack' && at === record.primary && old === 1
    const fresh = Math.max(...throws, effect.sure && missed ? 2 : 1)
    const sure =
      effect.sure && (missed || kind === 'save') ? ' It can’t fail (I’m So Famous!).' : ''
    const thrown = throws.length > 1 ? ` (with advantage: ${throws.join(', ')})` : ''
    const label = rerollLabel(effect)
    const changed = JSON.stringify(draft.value.sheet) !== after
    if (fresh <= old || changed) {
      spendAllyEffect(draft.value.sheet, effect.key, effect.from)
      const line = changed
        ? `${label}: the ${old} rerolled to ${fresh}${thrown}; the sheet changed since that roll, so apply it yourself (keep either).`
        : `${label}: the ${old} rerolled to ${fresh}${thrown}; you keep the ${old}.`
      report(`${line}${kind === 'save' ? sure : ''}`)
      return
    }
    restore(before)
    spendAllyEffect(draft.value.sheet, effect.key, effect.from)
    if (kind === 'attack' && effect.value && extraDamage) extraDamage(effect.value)
    const main = [...record.main]
    main[at] = fresh
    report(
      `${label}: the ${old} rerolled to ${fresh}${thrown}${kind === 'attack' && effect.value ? `, +${effect.value} damage (Heroic Ballad)` : ''}.${sure}`,
    )
    replayDice({ ...record, main }, run)
  }

  /** This hero's rerolls the last roll can take (the Ally effects strip offers them too). */
  const mine = computed(() => offers.value.list.filter((o) => o.hero === draft.value.id))

  return { rerollable, offers: mine }
}
