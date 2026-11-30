import type { Dnd5eSummonDef } from '~/data/dnd5e/summons'
import type { Dnd5eSheet, Dnd5eSpellRef, Dnd5eSummonLook } from '~/types/sheets'
import { showOutcome } from '~/utils/dice'
import {
  type Dnd5eSummonActionView,
  type Dnd5eSummonView,
  attackWhy,
  changeSummonHp,
  dismissSummon,
  dropConcentration,
  dropSummon,
  featureSummons,
  kindsFor,
  makeIllusion,
  makeWhy,
  modificationsFor,
  pickNextKind,
  reassertSlot,
  reassertUndead,
  reviveSummon,
  setSummonKind,
  setSummonLook,
  setSummonPick,
  spellSummons,
  splitSummon,
  summonAct,
  summonAttack,
  summonCap,
  summonFromFeature,
  summonMultiattack,
  summonTricks,
  summonView,
} from '~/utils/dnd5eSummons'
import type { SheetEditor } from '~/composables/useSheetEditor'

/**
 * The 5e companions and summons of the hero in the current sheet editor (utils/dnd5eSummons.ts):
 * the stat cards out now, the companions the features make and the summoning spells the hero
 * knows (cast through the sheet's casting, which calls the creature), commanding them (attacks
 * against the Target row, their other actions), HP, the option they take, picks, the features'
 * tricks (no Concentration, Illusion, splitting) and the look. Shared by the sheet's Companions
 * panel and the battle board's hero column; results show where they were made
 * (`summon:<id>`) and go to `onResult` too. Manual dice go through useTypedRoll.
 */
export function useDnd5eSummons(o: { onResult?: (line: string) => void } = {}) {
  const { draft, canEdit, say, saveNow } = useSheet<Dnd5eSheet>()
  const { target } = useDnd5eSheet()
  const casting = inject(DND5E_CASTING, null)
  const { claim, resultFor } = useResultOwner()
  const typed = useTypedRoll()
  const sheet = computed(() => draft.value.sheet)
  const level = computed(() => draft.value.level)

  const views = computed(() =>
    (sheet.value.summons ?? [])
      .map((m) => summonView(sheet.value, level.value, m))
      .filter((v): v is Dnd5eSummonView => !!v),
  )

  function report(key: string, line: string) {
    if (!line) return
    claim(key, () => say(line))
    o.onResult?.(line)
    void saveNow().catch(() => {})
  }

  /** The companions the hero's features make, with why one can't be made now. */
  const makers = computed(() =>
    featureSummons(sheet.value, level.value).map((def) => {
      const out = (sheet.value.summons ?? []).filter((m) => m.def === def.id).length
      return {
        def,
        out,
        cap: summonCap(sheet.value, level.value, def),
        why: makeWhy(sheet.value, level.value, def, 'use'),
        slotWhy: def.make?.slot ? makeWhy(sheet.value, level.value, def, 'slot') : 'No',
        kinds: kindsFor(sheet.value, level.value, def),
        next: sheet.value.summonPicks?.[def.id] ?? '',
      }
    }),
  )

  /** The summoning spells the hero knows, with their spell ref for casting. */
  const spells = computed(() =>
    spellSummons(sheet.value).map((def) => {
      const slug = 'spell' in def.from ? def.from.spell : ''
      const ref = casting?.spells.value.find((r) => r.slug === slug)
      return {
        def,
        ref,
        kinds: kindsFor(sheet.value, level.value, def),
        next: sheet.value.summonPicks?.[def.id] ?? '',
      }
    }),
  )

  function make(def: Dnd5eSummonDef, how: 'use' | 'slot' = 'use') {
    if (!canEdit.value) return
    report(`make:${def.id}`, summonFromFeature(sheet.value, level.value, def, how))
  }

  function cast(ref: Dnd5eSpellRef | undefined) {
    if (canEdit.value && ref && casting) casting.cast(ref)
  }

  function setNext(defId: string, kind: string) {
    if (canEdit.value) pickNextKind(sheet.value, defId, kind)
  }

  function attack(v: Dnd5eSummonView, key: string, swap = false) {
    if (!canEdit.value) return
    const k = `summon:${v.summon.id}`
    typed.run(k, `${v.summon.name}: attack`, () => {
      const r = summonAttack(sheet.value, level.value, v.summon.id, key, {
        swap,
        target: target.value,
      })
      report(k, r.line)
      if (r.damage !== null) showOutcome({ label: v.summon.name, total: r.damage, detail: r.line })
    })
  }

  function multiattack(v: Dnd5eSummonView, keys: string[]) {
    if (!canEdit.value) return
    const k = `summon:${v.summon.id}`
    typed.run(k, `${v.summon.name}: Multiattack`, () => {
      const r = summonMultiattack(sheet.value, level.value, v.summon.id, keys, {
        target: target.value,
      })
      report(k, r.line)
      if (r.damage !== null) showOutcome({ label: v.summon.name, total: r.damage, detail: r.line })
    })
  }

  /** The slot reasserting control over Create Undead's creatures of the card's kind takes (0: none). */
  const reassertWith = (v: Dnd5eSummonView) =>
    v.def.id === 'create-undead' && v.summon.kind ? reassertSlot(sheet.value, v.summon.kind) : 0

  function reassert(v: Dnd5eSummonView) {
    if (!canEdit.value || !v.summon.kind || !nightOk()) return
    report(`summon:${v.summon.id}`, reassertUndead(sheet.value, v.summon.kind))
  }

  function act(v: Dnd5eSummonView, key: string) {
    if (!canEdit.value) return
    const k = `summon:${v.summon.id}`
    typed.run(k, v.summon.name, () =>
      report(k, summonAct(sheet.value, level.value, v.summon.id, key)),
    )
  }

  function hp(v: Dnd5eSummonView, delta: number) {
    if (canEdit.value)
      report(`summon:${v.summon.id}`, changeSummonHp(sheet.value, level.value, v.summon.id, delta))
  }

  function slay(v: Dnd5eSummonView) {
    if (canEdit.value)
      report(`summon:${v.summon.id}`, dropSummon(sheet.value, level.value, v.summon.id))
  }

  function dismiss(v: Dnd5eSummonView) {
    if (canEdit.value) report(`summon:${v.summon.id}`, dismissSummon(sheet.value, v.summon.id))
  }

  function revive(v: Dnd5eSummonView) {
    if (canEdit.value)
      report(`summon:${v.summon.id}`, reviveSummon(sheet.value, level.value, v.summon.id))
  }

  function kind(v: Dnd5eSummonView, name: string) {
    if (canEdit.value)
      report(`summon:${v.summon.id}`, setSummonKind(sheet.value, level.value, v.summon.id, name))
  }

  function pick(v: Dnd5eSummonView, name: string, values: string[]) {
    if (!canEdit.value) return
    setSummonPick(sheet.value, v.summon.id, name, values)
    void saveNow().catch(() => {})
  }

  /** Why it can't attack now (`swap`: with one of your attacks), or ''. */
  const why = (v: Dnd5eSummonView, swap = false) => attackWhy(sheet.value, level.value, v, swap)

  /** Why it can't take this action now, or ''. */
  function actWhy(v: Dnd5eSummonView, a: Dnd5eSummonActionView): string {
    if (v.down) return 'Down'
    if (a.left !== undefined && a.left < 1) return 'None left'
    if (a.cost === 'action' && (v.command === 'bonus' || v.def.acts === 'your-turn')) return why(v)
    if (a.cost === 'bonus' && v.def.acts === 'object') return why(v)
    return ''
  }

  const mods = computed(() => modificationsFor(sheet.value, level.value))
  const kindsOf = (v: Dnd5eSummonView) => kindsFor(sheet.value, level.value, v.def)
  const tricks = (v: Dnd5eSummonView) => summonTricks(sheet.value, level.value, v.summon)

  function trick(v: Dnd5eSummonView, which: 'noConcentration' | 'illusion' | 'split') {
    if (!canEdit.value) return
    const run = { noConcentration: dropConcentration, illusion: makeIllusion, split: splitSummon }[
      which
    ]
    report(`summon:${v.summon.id}`, run(sheet.value, level.value, v.summon.id))
  }

  function look(defId: string, next: Dnd5eSummonLook) {
    if (canEdit.value) setSummonLook(sheet.value, defId, next)
  }

  return {
    draft,
    canEdit,
    sheet,
    level,
    views,
    makers,
    spells,
    casting,
    typed,
    resultFor,
    why,
    actWhy,
    make,
    cast,
    setNext,
    attack,
    multiattack,
    reassertWith,
    reassert,
    act,
    hp,
    slay,
    dismiss,
    revive,
    kind,
    pick,
    mods,
    tricks,
    trick,
    look,
    kindsOf,
  }
}

/**
 * On the battle board: a summon the GM dropped to 0 HP in the tracker drops on the player's own
 * sheet too (a Steel Defender stays down to revive, a spirit vanishes), said in party chat. Call
 * once per board sheet editor, as Nimble's useBoardTurnSteps does.
 */
export function useDnd5eBoardSummons(
  editor: SheetEditor,
  props: { characterId: string; downSummons: Ref<string[]> },
): void {
  const chat = useBoardChat()
  watch(
    props.downSummons,
    (keys) => {
      if (!editor.canEdit.value) return
      const sheet = editor.draft.value.sheet as Dnd5eSheet
      const prefix = `${props.characterId}:`
      for (const key of keys) {
        if (!key.startsWith(prefix)) continue
        const m = sheet.summons?.find((s) => s.id === key.slice(prefix.length))
        if (!m || m.hp <= 0) continue
        const message = dropSummon(sheet, editor.draft.value.level, m.id)
        editor.say(message)
        void editor.saveNow().catch(() => {})
        void chat.send(`${editor.draft.value.name} · ${message}`, 'party', 'action')
      }
    },
    { immediate: true },
  )
}
