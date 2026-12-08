import { supabase } from '~/lib/supabase'
import type { AnySheet, Dnd5eSheet, NimbleSheet, Pf2eSheet } from '~/types/sheets'
import { inEncounter as pf2eInEncounter } from '~/utils/pf2eActions'
import type { SheetEditor } from '~/composables/useSheetEditor'

/**
 * The hero's place in an encounter, for the sheet editor in scope (sheet or battle board):
 *
 * - Leave / Rejoin the GM's encounter (`set_my_away`): leaving keeps the hero's row on the
 *   tracker as it was (initiative, place in the order) while turns go past it, and the sheet
 *   editor keeps the whole sheet (`encounterSnapshot`) and ends the encounter on it, so the
 *   hero is out of combat and everything works as outside a fight. Rejoining puts that sheet
 *   back: HP, uses, spells and the turn exactly as they were when the player left.
 * - `restBlocked`: why the hero can't rest now (empty when they can): while in the GM's
 *   encounter (not away), or in an encounter of their own (the sheet's New encounter … End
 *   encounter).
 *
 * `source` gives the editor where it isn't in scope (the PF2e board's turn line reads it
 * through `BOARD_HERO`); null while it loads, when nothing is offered.
 */
export function useEncounterSeat(source?: () => SheetEditor | null) {
  const own = source ? null : useSheet<AnySheet>()
  const ed = () => (source ? source() : own)
  const draft = computed(() => ed()?.draft.value ?? null)
  const campaignId = computed(() => ed()?.campaignId.value ?? null)
  const onTracker = computed(() => !!ed()?.onTracker.value)
  const trackerAway = computed(() => !!ed()?.trackerAway.value)
  const canEdit = computed(() => !!ed()?.canEdit.value)
  const snackbar = useSnackbarStore()
  const busy = ref(false)

  /** In an encounter the hero's own turn tracker runs (no GM tracker). */
  const ownEncounter = computed(() => {
    const d = draft.value
    if (!d) return false
    if (d.system === 'nimble') return !!(d.sheet as NimbleSheet).inEncounter
    if (d.system === 'dnd5e') return !!(d.sheet as Dnd5eSheet).inEncounter
    if (d.system === 'pf2e') return pf2eInEncounter(d.sheet as Pf2eSheet)
    return false
  })

  const restBlocked = computed(() => {
    // Away from the GM's encounter is out of combat: rest as you like (rejoining puts the
    // sheet back as it was when you left).
    if (onTracker.value && !trackerAway.value) return 'Not during an encounter: rest once it ends'
    if (ownEncounter.value) return 'Not during an encounter: End encounter first'
    return ''
  })

  async function setAway(away: boolean) {
    const campaign = campaignId.value
    const hero = draft.value
    if (!campaign || !hero || !canEdit.value || busy.value) return
    busy.value = true
    try {
      const { error } = await supabase.rpc('set_my_away', {
        p_campaign: campaign,
        p_character: hero.id,
        p_away: away,
      })
      if (error) throw error
      snackbar.show(
        away
          ? 'You left the encounter: you are out of combat. Rejoin any time to come back exactly as you left.'
          : 'Back in the encounter, in your place and as you left it.',
        'info',
        4000,
      )
    } catch (e) {
      snackbar.error(e, away ? 'Could not leave the encounter' : 'Could not rejoin the encounter')
    } finally {
      busy.value = false
    }
  }

  return {
    /** On the GM's tracker and in the fight (not away). */
    inGmEncounter: computed(() => onTracker.value && !trackerAway.value),
    away: trackerAway,
    canLeave: computed(() => canEdit.value && !!campaignId.value),
    busy,
    restBlocked,
    leave: () => setAway(true),
    rejoin: () => setAway(false),
  }
}
