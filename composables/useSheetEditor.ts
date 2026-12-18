import type { InjectionKey, Ref } from 'vue'
import type { Character } from '~/types'
import type { AnySheet, Dnd5eSheet, NimbleSheet, Pf2eSheet } from '~/types/sheets'
import { supabaseEnv } from '~/lib/supabase'
import { portraitUrl } from '~/stores/character'
import { showOutcome } from '~/utils/dice'
import {
  beginEncounter as beginDnd5eEncounter,
  endEncounter as endDnd5eEncounter,
  setInitiative as setDnd5eInitiative,
} from '~/utils/dnd5ePlay'
import { applyHpChangeFor } from '~/utils/heroHpChange'
import { jsonKey } from '~/utils/jsonKey'
import { beginEncounter, endEncounter, initiativePending, initiativeRoll } from '~/utils/nimblePlay'
import { endPf2eEncounter, inEncounter as pf2eInEncounter, newTurn } from '~/utils/pf2eActions'
import { acParts } from '~/utils/pf2ePlay'
import { seatChange, type Seat } from '~/utils/turnSteps'

export interface SheetEditor<T extends AnySheet = AnySheet> {
  /** Working copy; mutate freely, it autosaves for the owner. */
  draft: Ref<Character<T>>
  canEdit: Ref<boolean>
  dirty: Ref<boolean>
  saving: Ref<boolean>
  held: Ref<boolean>
  lastRoll: Ref<string>
  campaignName: Ref<string>
  campaignId: Ref<string | null>
  /** The hero is seated in the GM's encounter: the tracker runs it, not the player. */
  gmEncounter: Ref<boolean>
  /** The hero has a row on the GM's tracker (any system), away or not. */
  onTracker: Ref<boolean>
  /** The player left the GM's encounter; the hero's row waits for them to rejoin. */
  trackerAway: Ref<boolean>
  /** Whose turn the GM's tracker is on (a character id; null between turns or for a creature). */
  trackerTurnId: Ref<string | null>
  /** The tracker's round while a turn is running, else null. */
  trackerRound: Ref<number | null>
  portrait: Ref<string | null>
  uploadingPortrait: Ref<boolean>
  hpPct: Ref<number>
  xpPct: Ref<number>
  xpLabel: Ref<string>
  adjustHp: (delta: number) => void
  say: (message: string) => void
  save: () => Promise<void>
  /** Saves right away, even before the change watcher has marked the draft dirty. */
  saveNow: () => Promise<void>
  /**
   * Saves right away even when the draft matches the last save: the saved row changed under it
   * (a GM's RPC wrote a condition the sheet then refused).
   */
  saveOver: () => Promise<void>
  onPortrait: (event: Event) => Promise<void>
}

export const SHEET_EDITOR: InjectionKey<SheetEditor> = Symbol('sheet-editor')

export function useSheet<T extends AnySheet = AnySheet>(): SheetEditor<T> {
  const editor = inject(SHEET_EDITOR)
  if (!editor) throw new Error('useSheet() must be used inside a character sheet')
  return editor as unknown as SheetEditor<T>
}

const AUTOSAVE_MS = 1500
const KEEPALIVE_MAX = 60_000

/** Creates and provides the editing state for one character sheet page. */
export function provideSheetEditor(
  source: Character<AnySheet>,
  options: { canEdit: boolean; campaignName: string; campaignId?: string | null },
): SheetEditor {
  const store = useCharacterStore()
  const snackbar = useSnackbarStore()

  const draft = ref(structuredClone(toRaw(source))) as Ref<Character<AnySheet>>
  const canEdit = ref(options.canEdit)
  const dirty = ref(false)
  const saving = ref(false)
  const held = ref(false)
  const lastRoll = ref('')
  const campaignName = ref(options.campaignName)
  const campaignId = ref(options.campaignId ?? null)
  const uploadingPortrait = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined

  let pendingSave: Promise<void> | null = null

  /** The row's editable fields as a save writes them. */
  function changes() {
    const { name, level, sheet, portrait_path } = draft.value
    return {
      name: name.trim() || 'Unnamed',
      level,
      // The sheet is plain JSON (jsonb). A JSON round-trip copies it even when
      // reactive proxies ended up nested inside (e.g. arrays rebuilt with
      // .filter() on the reactive draft), which structuredClone rejects.
      sheet: JSON.parse(JSON.stringify(sheet)) as AnySheet,
      portrait_path,
    }
  }

  /** What the database holds, and as `jsonKey`: a save that would write the same is skipped. */
  let savedRow = changes()
  let saved = jsonKey(savedRow)

  /**
   * Saves the draft. A call made while a save is in flight runs after it. Each save is
   * tracked per character, so a load elsewhere (the board after a layout swap) waits for it.
   */
  function save(): Promise<void> {
    return sheetSaves.track(draft.value.id, saveInOrder())
  }

  async function saveInOrder(): Promise<void> {
    clearTimeout(timer)
    if (pendingSave) {
      await pendingSave
      return saveInOrder()
    }
    if (!canEdit.value || held.value || !dirty.value) return
    const next = changes()
    const key = jsonKey(next)
    if (key === saved) {
      dirty.value = false
      return
    }
    pendingSave = persist(next, key)
    try {
      await pendingSave
    } finally {
      pendingSave = null
    }
  }

  async function persist(next: ReturnType<typeof changes>, key: string) {
    saving.value = true
    // Cleared up front so edits made while the request is in flight re-mark it.
    dirty.value = false
    try {
      await store.save(draft.value.id, next)
      savedRow = next
      saved = key
    } catch (err) {
      dirty.value = true
      snackbar.error(err, 'Could not save the sheet')
      throw err
    } finally {
      saving.value = false
    }
  }

  function saveNow(): Promise<void> {
    dirty.value = true
    return save()
  }

  function saveOver(): Promise<void> {
    saved = ''
    return saveNow()
  }

  /** save() for fire-and-forget callers; errors are already shown as a toast. */
  function saveQuietly() {
    save().catch(() => {})
  }

  watch(
    draft,
    () => {
      if (!canEdit.value) return
      dirty.value = true
      clearTimeout(timer)
      timer = setTimeout(saveQuietly, AUTOSAVE_MS)
    },
    { deep: true },
  )

  onBeforeUnmount(saveQuietly)

  // "Manual dice" is the player's (account menu, `profiles.own_dice`); copy it
  // onto the Nimble or 5e sheet they edit, where the rules read `sheet.ownDice`.
  const auth = useAuthStore()
  watch(
    () => auth.profile?.own_dice,
    (on) => {
      const system = draft.value.system
      if (on === undefined || !canEdit.value || (system !== 'nimble' && system !== 'dnd5e')) return
      const sheet = draft.value.sheet as NimbleSheet | Dnd5eSheet
      if ((sheet.ownDice ?? false) !== on) sheet.ownDice = on
    },
    { immediate: true },
  )

  /**
   * The request that writes `next` within the browser's 64 KiB keepalive budget: the whole row,
   * or, when that is too big (a levelled sheet's `levelHistory`), only the sheet's changed
   * top-level keys through `merge_character_sheet`. Null when neither fits.
   */
  function keepaliveRequest(next: ReturnType<typeof changes>) {
    const fits = (body: string) => new TextEncoder().encode(body).length <= KEEPALIVE_MAX
    const id = draft.value.id
    const row = JSON.stringify(next)
    if (fits(row)) {
      return { path: `characters?id=eq.${encodeURIComponent(id)}`, method: 'PATCH', body: row }
    }
    const { sheet, ...columns } = next
    const { sheet: was, ...wasColumns } = savedRow
    if (jsonKey(columns) !== jsonKey(wasColumns)) return null
    const now = sheet as unknown as Record<string, unknown>
    const before = was as unknown as Record<string, unknown>
    const set = Object.fromEntries(
      Object.entries(now).filter(([k, v]) => jsonKey(v) !== jsonKey(before[k])),
    )
    const drop = Object.keys(before).filter((k) => !(k in now))
    const body = JSON.stringify({ p_id: id, p_set: set, p_drop: drop })
    return fits(body) ? { path: 'rpc/merge_character_sheet', method: 'POST', body } : null
  }

  /**
   * Last-chance save while the page hides or unloads (tab or browser close): a `keepalive`
   * request outlives the page, where the autosave timer and the supabase-js call would not.
   */
  function flushOnHide() {
    if (!canEdit.value || held.value || !dirty.value) return
    const next = changes()
    const key = jsonKey(next)
    if (key === saved) {
      dirty.value = false
      return
    }
    const token = auth.session?.access_token
    const { url, anonKey } = supabaseEnv()
    const request = keepaliveRequest(next)
    if (!token || !url || !anonKey || !request) {
      saveQuietly()
      return
    }
    clearTimeout(timer)
    dirty.value = false
    const was = { row: savedRow, key: saved }
    savedRow = next
    saved = key
    // A refused or lost request (an expired session, no network) while the page is still here
    // (a tab switch hides it too): back to unsaved, and the autosave tries again.
    const retry = () => {
      if (saved === key) {
        savedRow = was.row
        saved = was.key
      }
      dirty.value = true
      clearTimeout(timer)
      timer = setTimeout(saveQuietly, AUTOSAVE_MS)
    }
    void fetch(`${url}/rest/v1/${request.path}`, {
      method: request.method,
      keepalive: true,
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: request.body,
    })
      .then((res) => {
        if (!res.ok) retry()
      })
      .catch(retry)
  }

  function flushWhenHidden() {
    if (document.visibilityState === 'hidden') flushOnHide()
  }

  window.addEventListener('pagehide', flushOnHide)
  document.addEventListener('visibilitychange', flushWhenHidden)
  onBeforeUnmount(() => {
    window.removeEventListener('pagehide', flushOnHide)
    document.removeEventListener('visibilitychange', flushWhenHidden)
  })

  // PF2e: the AC parts the battle board stacks with the roster's conditions and shield
  // (`acParts`), kept in step with the sheet so the party sees the hero's AC as it is.
  watch(
    () =>
      canEdit.value && draft.value.system === 'pf2e'
        ? jsonKey(acParts(draft.value.sheet as Pf2eSheet))
        : null,
    (parts) => {
      if (parts === null) return
      const sheet = draft.value.sheet as Pf2eSheet
      if (jsonKey(sheet.acParts ?? null) !== parts) sheet.acParts = JSON.parse(parts)
    },
    { immediate: true },
  )

  // The GM's encounter, for a Nimble, PF2e or 5e hero the player edits in a campaign: its
  // initiative rules (Nimble: Classic starts heroes with full actions, read as
  // `sheet.classicInitiative`), and whether the hero is seated on the tracker. Being seated
  // joins the encounter (Nimble: New encounter, then Roll Initiative); leaving the tracker
  // ends it, and while seated the Nimble turn steps are only Roll Initiative, Start turn and
  // End turn (`gmEncounter`). PF2e: leaving ends the encounter (endPf2eEncounter: Rage and
  // the encounter's effects end), a new fight clears the last one's turn, and the tracker's
  // Initiative is the sheet's (`turn.initiative`). 5e follows Nimble's seat (dnd5eSeat).
  const nimble = computed(() => draft.value.system === 'nimble')
  const tracked = computed(
    () => canEdit.value && ['nimble', 'pf2e', 'dnd5e'].includes(draft.value.system),
  )
  const encounter = useCampaignEncounter(
    computed(() => (tracked.value ? campaignId.value : null)),
    computed(() => (tracked.value ? draft.value.id : null)),
  )
  watch(
    [encounter.mode, campaignId],
    ([mode, campaign]) => {
      if (!tracked.value || !nimble.value) return
      const sheet = draft.value.sheet as NimbleSheet
      // No campaign: the default Nimble rule. Unknown yet (loading, or a failed load):
      // keep what the sheet has.
      if (!campaign) {
        if (sheet.classicInitiative) sheet.classicInitiative = false
        return
      }
      if (mode === null) return
      const classic = mode === 'classic'
      if ((sheet.classicInitiative ?? false) !== classic) sheet.classicInitiative = classic
    },
    { immediate: true },
  )
  /** The player left the GM's encounter (`set_my_away`): out of combat until they rejoin. */
  const away = computed(
    () => encounter.seated.value === true && encounter.hero.value?.away === true,
  )
  // The seat (combatant id) is saved on the sheet as `gmCombatant`, so a later load can
  // tell the same fight from a new one, or from one the GM ended while the player was away.
  // Away counts as not seated, so leaving ends the encounter on the sheet as being taken off
  // the tracker does.
  const seat = computed<Seat>(() => {
    const seated = encounter.seated.value
    if (seated === null) return null
    if (seated && away.value) return false
    return seated ? (encounter.hero.value?.combatantId ?? null) : false
  })
  watch(
    seat,
    (now, before) => {
      if (!tracked.value) return
      if (awayChange(now)) return
      if (draft.value.system === 'pf2e') return pf2eSeat(now, before)
      if (draft.value.system === 'dnd5e') return dnd5eSeat(now, before)
      const sheet = draft.value.sheet as NimbleSheet
      const rolled = initiativePending(sheet) && encounter.hero.value?.rolled === false
      const change = seatChange(before, now, { ...sheet, rolled })
      if (change === 'begin') lastRoll.value = beginEncounter(sheet, draft.value.level)
      else if (change === 'end') lastRoll.value = endEncounter(sheet, draft.value.level)
      else if (change === 'join' && now && campaignId.value)
        void joinWithInitiative(campaignId.value, sheet.initiative!)
      if (now === null) return
      const joined = now || undefined
      if (sheet.gmCombatant !== joined) sheet.gmCombatant = joined
    },
    { immediate: true },
  )
  async function joinWithInitiative(campaign: string, total: number) {
    const { note } = await sendInitiative(campaign, draft.value.id, total)
    lastRoll.value = `Joined the encounter with your Initiative ${total}.${note}`
  }
  /**
   * Leaving the GM's encounter keeps the whole sheet first (`encounterSnapshot`), then ends
   * the encounter on it like any other unseating; rejoining puts that sheet back in place of
   * the new encounter a seat would start. True when it put one back.
   */
  function awayChange(now: Seat): boolean {
    const sheet = draft.value.sheet as AnySheet
    if (now === false && away.value && !sheet.encounterSnapshot) {
      const copy = JSON.parse(JSON.stringify(sheet)) as Record<string, unknown>
      sheet.encounterSnapshot = { sheet: copy, level: draft.value.level }
      return false
    }
    if (!now || !sheet.encounterSnapshot) return false
    const snap = sheet.encounterSnapshot
    // Another fight than the one left (the GM ended it while the sheet was closed and seated
    // the hero in a new one): what they did out of combat stands, the kept sheet goes.
    if (snap.sheet.gmCombatant !== now) {
      delete sheet.encounterSnapshot
      return false
    }
    draft.value.level = snap.level
    const back = snap.sheet as unknown as AnySheet
    // Left on their own turn, which the GM has since passed: that turn is over (nothing
    // refilled), so actions wait for the next one.
    if (encounter.turnCharacterId.value !== draft.value.id) endKeptTurn(back)
    draft.value.sheet = back
    lastRoll.value = 'Back in the encounter, as you left it.'
    return true
  }
  /** Ends a restored sheet's turn without End turn's refills or effects. */
  function endKeptTurn(sheet: AnySheet) {
    const system = draft.value.system
    if (system === 'nimble') {
      const s = sheet as NimbleSheet
      if (s.turnActive) Object.assign(s, { turnActive: false, turnDone: true })
    } else if (system === 'dnd5e') {
      const s = sheet as Dnd5eSheet
      if (s.turn?.active) {
        s.turn.active = false
        s.turnDone = true
      }
    } else if (system === 'pf2e') {
      const s = sheet as Pf2eSheet
      if (s.turn?.active) s.turn.active = false
    }
  }
  // The GM ended the encounter (or took the hero off) while they were away: what they did
  // out of combat stands, the kept sheet goes.
  watch(
    () => encounter.seated.value,
    (seated) => {
      if (seated !== false) return
      const sheet = draft.value.sheet as AnySheet
      if (sheet.encounterSnapshot) delete sheet.encounterSnapshot
    },
    { immediate: true },
  )
  /**
   * PF2e's seat: leaving the GM's tracker ends the encounter; a new fight (another seat than
   * the one saved) first clears the last one. A roll made before the GM seats the hero stays.
   */
  function pf2eSeat(now: Seat, before: Seat | undefined) {
    const sheet = draft.value.sheet as Pf2eSheet
    const state = {
      inEncounter: pf2eInEncounter(sheet),
      awaitingInitiative: sheet.turn?.initiative === undefined && !sheet.turn?.active,
      gmCombatant: sheet.gmCombatant,
    }
    const change = seatChange(before, now, state)
    if (change === 'end') lastRoll.value = endPf2eEncounter(sheet)
    else if (change === 'begin' && state.gmCombatant && state.gmCombatant !== now)
      endPf2eEncounter(sheet)
    if (now === null) return
    const joined = now || undefined
    if (sheet.gmCombatant !== joined) sheet.gmCombatant = joined
  }
  /**
   * 5e's seat, as Nimble's (the same sheet fields): being seated starts a new encounter that
   * waits for Initiative, leaving the tracker ends it (Rage, Dodge and the like end).
   */
  function dnd5eSeat(now: Seat, before: Seat | undefined) {
    const sheet = draft.value.sheet as Dnd5eSheet
    const change = seatChange(before, now, {
      inEncounter: !!sheet.inEncounter,
      awaitingInitiative: !!sheet.awaitingInitiative,
      ...(sheet.gmCombatant ? { gmCombatant: sheet.gmCombatant } : {}),
    })
    if (change === 'begin') lastRoll.value = beginDnd5eEncounter(sheet)
    else if (change === 'end') lastRoll.value = endDnd5eEncounter(sheet)
    if (now === null) return
    const joined = now || undefined
    if (sheet.gmCombatant !== joined) sheet.gmCombatant = joined
  }
  const gmEncounter = computed(
    () => tracked.value && encounter.seated.value === true && !away.value,
  )
  // The GM typed this hero's Initiative while the sheet waits for it: take that score
  // (starting actions and "when you roll Initiative" effects) instead of asking for a
  // roll that would overwrite it. Only on the change seen here, so an old score on the
  // tracker is never applied to a new encounter.
  watch(encounter.hero, (now, before) => {
    if (!tracked.value || !now?.rolled || now.away) return
    if (draft.value.system === 'pf2e') return pf2eTrackerInitiative(now.initiative)
    if (draft.value.system === 'dnd5e') {
      const sheet = draft.value.sheet as Dnd5eSheet
      if (before?.rolled !== false || !sheet.awaitingInitiative) return
      setDnd5eInitiative(sheet, now.initiative)
      lastRoll.value = `GM set your Initiative: ${now.initiative}.`
      return
    }
    if (before?.rolled !== false) return
    const sheet = draft.value.sheet as NimbleSheet
    if (!sheet.awaitingInitiative) return
    const { message } = initiativeRoll(sheet, draft.value.level, Math.random, now.initiative)
    lastRoll.value = `GM set your Initiative. ${message}`
  })

  /**
   * PF2e: the tracker's Initiative for the seated hero is the sheet's, rolled there, on the
   * board or typed by the GM, so the sheet won't roll another this encounter.
   */
  function pf2eTrackerInitiative(total: number) {
    const sheet = draft.value.sheet as Pf2eSheet
    const turn = (sheet.turn ??= newTurn())
    if (turn.initiative === total) return
    const was = turn.initiative
    turn.initiative = total
    lastRoll.value =
      was === undefined
        ? `Initiative ${total}, as the GM's tracker has it.`
        : `Initiative ${total}: the GM's tracker changed it from ${was}.`
  }

  /**
   * The sheet's ±1 HP buttons. 5e and PF2e follow the same rules as the GM's changes (temp HP
   * first, death saves / Dying at 0, healing from 0 resets them); Nimble just steps HP.
   */
  function adjustHp(delta: number) {
    if (!canEdit.value || !delta) return
    const { system, sheet, level } = draft.value
    if (system === 'dnd5e' || system === 'pf2e') {
      applyHpChangeFor(system, sheet, level, { id: '', amount: delta, crit: false })
      return
    }
    sheet.hp = Math.max(0, Math.min(sheet.hpMax, sheet.hp + delta))
  }

  async function onPortrait(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0] ?? null
    input.value = ''
    if (!file || !canEdit.value) return
    if (!file.type.startsWith('image/')) {
      snackbar.show('Portraits must be an image file', 'error')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      snackbar.show('Portraits can be up to 5 MB', 'error')
      return
    }
    if (held.value) {
      snackbar.show('Finish or cancel Reconfigure before changing the portrait', 'error')
      return
    }
    uploadingPortrait.value = true
    const previous = draft.value.portrait_path
    let uploaded: string | null = null
    try {
      uploaded = await store.uploadPortrait(draft.value.id, file)
      draft.value.portrait_path = uploaded
      await saveNow()
      // A hold that began during the upload kept the new path from saving yet.
      if (previous && previous !== uploaded && !held.value) await store.removePortrait(previous)
    } catch (err) {
      if (uploaded && draft.value.portrait_path === uploaded) {
        // The new path never reached the database; put the old one back and
        // drop the orphaned upload.
        draft.value.portrait_path = previous
        await store.removePortrait(uploaded)
      }
      snackbar.error(err, 'Could not update the portrait')
    } finally {
      uploadingPortrait.value = false
    }
  }

  const editor: SheetEditor = {
    draft,
    canEdit,
    dirty,
    saving,
    held,
    lastRoll,
    campaignName,
    campaignId,
    gmEncounter,
    onTracker: computed(() => encounter.seated.value === true),
    trackerAway: computed(() => encounter.hero.value?.away === true),
    // Away from the encounter the tracker's turns don't reach the sheet (it's out of combat).
    trackerTurnId: computed(() => (away.value ? null : encounter.turnCharacterId.value)),
    trackerRound: encounter.round,
    uploadingPortrait,
    portrait: computed(() => {
      const override = (draft.value.sheet as { portraitOverride?: string }).portraitOverride
      return portraitUrl(override || draft.value.portrait_path)
    }),
    hpPct: computed(() => {
      const { hp, hpMax } = draft.value.sheet
      return hpMax > 0 ? Math.round((Math.min(hp, hpMax) / hpMax) * 100) : 0
    }),
    xpPct: computed(() => {
      const { xp, xpNext } = draft.value.sheet
      return xpNext > 0 ? Math.min(100, Math.round((xp / xpNext) * 100)) : 0
    }),
    xpLabel: computed(() => {
      const { xp, xpNext } = draft.value.sheet
      return `${xp.toLocaleString()} / ${xpNext.toLocaleString()} XP`
    }),
    adjustHp,
    say: (message: string) => {
      lastRoll.value = message
      // Every result line goes to the dice tray (all systems). It only shows a line while
      // it has dice from the same click to throw, or is still open (see DiceTray's merge).
      showOutcome({ label: '', total: null, detail: message })
    },
    save,
    saveNow,
    saveOver,
    onPortrait,
  }

  provide(SHEET_EDITOR, editor)
  return editor
}
