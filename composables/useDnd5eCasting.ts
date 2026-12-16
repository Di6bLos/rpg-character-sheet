import { type AllyEffect, dnd5eAllyEffect, dnd5eBuffTakesSeveral } from '~/utils/allyEffects'
import type { InjectionKey } from 'vue'
import type { Dnd5eSheetApi } from '~/composables/useDnd5eSheet'
import type { Dnd5eSpellDef } from '~/data/dnd5e/types'
import type { Dnd5eSheet, Dnd5eSpellRef } from '~/types/sheets'
import { showOutcome } from '~/utils/dice'
import { removeEffect } from '~/utils/dnd5eEffects'
import { heal, payCost } from '~/utils/dnd5ePlay'
import {
  type Dnd5eCastOption,
  castOptions,
  castSpell,
  castWhy,
  damageLine,
  spellCost,
} from '~/utils/dnd5eSpells'
import { summonFromSpell } from '~/utils/dnd5eSummons'
import { useStoredSpell } from '~/utils/dnd5eArtificer'

export interface Dnd5eCastingApi {
  /** The hero's spells, one per spell (a spell two features give shows once). */
  spells: ComputedRef<Dnd5eSpellRef[]>
  defOf: (slug: string) => Dnd5eSpellDef | undefined
  options: (ref: Dnd5eSpellRef) => Dnd5eCastOption[]
  /** The cast option picked for the spell (the upcast control), or the cheapest one left. */
  option: (ref: Dnd5eSpellRef) => Dnd5eCastOption | undefined
  choose: (ref: Dnd5eSpellRef, key: string) => void
  why: (ref: Dnd5eSpellRef) => string
  damage: (ref: Dnd5eSpellRef) => string
  cast: (ref: Dnd5eSpellRef) => void
  /** Healing the last cast rolled, offered to the caster ("Heal yourself"). */
  healed: Ref<{ key: string; amount: number } | null>
  healSelf: () => void
  /**
   * The ally effect the last cast gives (Bless, Shield of Faith…), offered for a seated ally.
   * `several`: the spell can take in the caster too, so sending it keeps the caster's.
   */
  allyFx: Ref<{
    key: string
    spell: string
    effect: AllyEffect & { label: string }
    several: boolean
  } | null>
  /**
   * The healing or the buff went to an ally (SheetAllyOffer): say it, and take it off offer. A
   * single-target buff comes off the caster, who keeps the Concentration.
   */
  allySent: (line: string, what: 'heal' | 'effect') => void
  typed: ReturnType<typeof useTypedRoll>
  storedWhy: () => string
  castStored: (key?: string) => void
}

/** The 5e sheet's casting (provideDnd5eCasting); the battle board provides it too. */
export const DND5E_CASTING: InjectionKey<Dnd5eCastingApi> = Symbol('dnd5e-casting')

/**
 * Casting for the 5e sheet in the current sheet editor, shared by the Spells panel and the
 * Attacks panel's Spells group: the spells with their options (slots, pact slots, free casts,
 * rituals), the upcast picked per spell, why one can't be cast, and Cast (it pays the action
 * on the turn, then castSpell in utils/dnd5eSpells.ts rolls against the Target row). The sheet
 * passes its own provideDnd5eSheet(), since a component can't inject what it provides. Manual dice
 * go through useTypedRoll; results show under the spell (`spell:<slug>`). A summoning spell
 * also calls its creature (summonFromSpell in utils/dnd5eSummons.ts).
 */
export function provideDnd5eCasting(sheetApi: Dnd5eSheetApi = useDnd5eSheet()): Dnd5eCastingApi {
  const { draft, canEdit, say, saveNow } = useSheet<Dnd5eSheet>()
  const { data, target, attackMode } = sheetApi
  const { claim } = useResultOwner()
  const typed = useTypedRoll()
  const sheet = computed(() => draft.value.sheet)
  const level = computed(() => draft.value.level)
  const defs = computed(() => new Map((data.value?.spells ?? []).map((s) => [s.slug, s])))
  const defOf = (slug: string) => defs.value.get(slug)

  const spells = computed(() => {
    const seen = new Map<string, Dnd5eSpellRef>()
    for (const r of sheet.value.spells ?? []) {
      const had = seen.get(r.slug)
      if (!had || (had.book && !r.book) || (!had.free && r.free)) seen.set(r.slug, r)
    }
    return [...seen.values()]
  })

  const picked = ref<Record<string, string>>({})

  function options(ref: Dnd5eSpellRef) {
    const def = defOf(ref.slug)
    return def ? castOptions(sheet.value, level.value, ref, def) : []
  }

  function option(ref: Dnd5eSpellRef) {
    const all = options(ref)
    const chosen = all.find((o) => o.key === picked.value[ref.slug])
    if (chosen) return chosen
    return all.find((o) => o.left === undefined || o.left > 0) ?? all[0]
  }

  function choose(ref: Dnd5eSpellRef, key: string) {
    picked.value = { ...picked.value, [ref.slug]: key }
  }

  function why(ref: Dnd5eSpellRef) {
    const def = defOf(ref.slug)
    if (!def) return data.value ? 'Not in the spell data' : 'Loading…'
    return castWhy(sheet.value, def, option(ref))
  }

  function damage(ref: Dnd5eSpellRef) {
    const def = defOf(ref.slug)
    const opt = option(ref)
    return def && opt ? damageLine(sheet.value, level.value, ref, def, opt.level) : ''
  }

  const healed = ref<{ key: string; amount: number } | null>(null)
  const allyFx = ref<Dnd5eCastingApi['allyFx']['value']>(null)

  function cast(ref: Dnd5eSpellRef) {
    castWith(ref, option(ref), `spell:${ref.slug}`)
  }

  function castWith(
    ref: Dnd5eSpellRef,
    opt: Dnd5eCastOption | undefined,
    key: string,
    pay?: () => string,
  ) {
    const def = defOf(ref.slug)
    if (!canEdit.value || !def || !opt) return
    const stop = castWhy(sheet.value, def, opt)
    if (stop) return claim(key, () => say(`${def.name}: ${stop}.`))
    if (def.slug === 'create-undead' && !nightOk()) return
    typed.run(key, def.name, () => {
      const paid = pay ? `${pay()} ` : ''
      payCost(sheet.value, level.value, opt.kind === 'ritual' ? 'time' : spellCost(def))
      const r = castSpell(sheet.value, level.value, ref, def, opt, {
        target: target.value,
        mode: attackMode.value,
      })
      healed.value = r.healing ? { key, amount: r.healing } : null
      const fx = dnd5eAllyEffect(def.slug)
      allyFx.value = fx
        ? { key, spell: def.name, effect: fx, several: dnd5eBuffTakesSeveral(def, opt.level) }
        : null
      const called = summonFromSpell(sheet.value, level.value, def, opt.level, {
        slot: opt.kind === 'slot' || opt.kind === 'pact',
      })
      claim(key, () => say(`${paid}${called ? `${r.line} ${called}` : r.line}`))
      if (called) void saveNow().catch(() => {})
      showOutcome({ label: def.name, total: r.damage ?? r.healing, detail: r.line })
    })
    if (def.attack) attackMode.value = 'normal'
    if (!pay && opt.kind !== 'slot') delete picked.value[ref.slug]
  }

  function storedCast(): { ref: Dnd5eSpellRef; opt: Dnd5eCastOption } | null {
    const st = sheet.value.storedSpell
    if (!st || st.uses < 1) return null
    const known = spells.value.find((r) => r.slug === st.slug)
    const ref: Dnd5eSpellRef = {
      ...(known ?? { slug: st.slug, name: st.name, level: st.level, ability: 'INT' as const }),
      from: known?.from ?? 'Spell-Storing Item',
      atWill: true,
      book: false,
      always: true,
    }
    delete ref.free
    const opt: Dnd5eCastOption = {
      key: 'stored',
      label: 'Spell-Storing Item',
      level: st.level,
      kind: 'atWill',
    }
    return { ref, opt }
  }

  function storedWhy() {
    const c = storedCast()
    if (!c) return 'No spell stored'
    const def = defOf(c.ref.slug)
    if (!def) return data.value ? 'Not in the spell data' : 'Loading…'
    return castWhy(sheet.value, def, c.opt)
  }

  function castStored(key?: string) {
    const c = storedCast()
    if (c) castWith(c.ref, c.opt, key ?? `spell:${c.ref.slug}`, () => useStoredSpell(sheet.value))
  }

  function healSelf() {
    const h = healed.value
    if (!canEdit.value || !h) return
    healed.value = null
    claim(h.key, () => say(heal(sheet.value, h.amount)))
  }

  function allySent(line: string, what: 'heal' | 'effect') {
    const key = what === 'heal' ? healed.value?.key : allyFx.value?.key
    if (!key) return
    const fx = allyFx.value
    if (what === 'heal') healed.value = null
    else allyFx.value = null
    // castSpell put the buff on the caster; a single-target one went to the ally instead.
    const off =
      what === 'effect' && fx && !fx.several ? removeEffect(sheet.value, fx.effect.name) : ''
    claim(key, () => say(off ? `${line} ${off} is off you.` : line))
  }

  const api: Dnd5eCastingApi = {
    spells,
    defOf,
    options,
    option,
    choose,
    why,
    damage,
    cast,
    healed,
    healSelf,
    allyFx,
    allySent,
    typed,
    storedWhy,
    castStored,
  }
  provide(DND5E_CASTING, api)
  return api
}

/** Create Undead can only be cast at night; the app doesn't keep the time of day, so the player confirms it. */
export function nightOk(): boolean {
  return window.confirm(
    'Create Undead can only be cast at night. Is it night where your hero is casting it?',
  )
}

export function useDnd5eCasting(): Dnd5eCastingApi {
  const api = inject(DND5E_CASTING)
  if (!api) throw new Error('useDnd5eCasting() must be used inside the 5e sheet')
  return api
}
