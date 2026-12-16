import type { InjectionKey, Ref } from 'vue'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from '~/lib/supabase'
import {
  onDiceShown,
  onRollOutcome,
  showRemoteDice,
  type RollOutcome,
  type SharedRoll,
  type ShownRoll,
} from '~/utils/dice'
import { sendsDice, showsSharedDice } from '~/utils/diceShare'

/** Rolls past this many in one click are not shared (a long stack of summons). */
const MAX_ROLLS = 24

/** The GM's "Share dice with the table" switch, for the menus under the board shell. */
export interface DiceShareSetting {
  on: Readonly<Ref<boolean>>
  /** A change is being saved; the switches wait for it. */
  saving: Readonly<Ref<boolean>>
  set: (on: boolean) => Promise<void>
}

const KEY: InjectionKey<DiceShareSetting> = Symbol('dice-share')

/** The table dice switch; null outside a board shell. */
export function useDiceShareSetting(): DiceShareSetting | null {
  return inject(KEY, null)
}

/**
 * Everyone at a campaign board sees each other's dice: the rolls this screen makes
 * (`onDiceShown`, with what they came to from `onRollOutcome`) go out on the campaign's
 * broadcast channel, one message per click, and rolls from the others come in through
 * `showRemoteDice` for the dice tray, headed with who rolled (the seated hero's name). The
 * GM's rolls stay private: their screen shows the players' dice but sends none, and the stat
 * block's rolls post nothing to chat. Rolls typed in by players who roll their own dice never reach the app, so
 * nothing is shared for them. The GM turns it on or off per campaign (`campaigns.share_dice`,
 * read when the board loads): the switch saves the column and sends a `dice-setting` event on
 * the same channel, so every open board follows it at once. Call once per board (the board
 * shell); it provides the switch to `useDiceShareSetting`. Each viewer can also hide others'
 * dice on their own screen (`useDiceAnimation().showOthers`); that never stops their sends.
 */
export function useBattleDiceShare() {
  const { campaignId, campaign, isGm, gmControls, roster } = useCampaignBoard()
  const auth = useAuthStore()
  const store = useCampaignStore()
  const snackbar = useSnackbarStore()
  const prefs = useDiceAnimation()
  let channel: RealtimeChannel | null = null
  const shareOn = ref(campaign.value?.share_dice ?? true)
  const saving = ref(false)

  /** Bumped by each read and each save; a read whose turn has passed is thrown away. */
  let revision = 0

  async function readSetting() {
    // While the GM's own change saves, a read could still see the old value and undo the switch.
    if (saving.value) return
    const mine = ++revision
    const id = campaignId.value
    const { data, error } = await supabase
      .from('campaigns')
      .select('share_dice')
      .eq('id', id)
      .maybeSingle()
    if (mine !== revision) return
    if (error) return snackbar.error(error, 'Could not read the table dice setting')
    if (data && id === campaignId.value) shareOn.value = data.share_dice !== false
  }

  async function set(on: boolean) {
    // One save at a time, so the saved setting and the other boards end where the switch does.
    if (saving.value) return
    saving.value = true
    // Any read still in flight started before this change: its answer is out of date.
    revision++
    const before = shareOn.value
    shareOn.value = on
    try {
      await store.setShareDice(campaignId.value, on)
      void channel?.send({ type: 'broadcast', event: 'dice-setting', payload: {} })
    } catch (err) {
      shareOn.value = before
      snackbar.error(err, 'Could not change the table dice setting')
    } finally {
      saving.value = false
    }
  }

  provide(KEY, { on: readonly(shareOn), saving: readonly(saving), set })

  const from = computed(() => {
    const mine = campaign.value?.myCharacterId
    const entry = roster.value.find((r) => r.character_id === mine)
    return (
      entry?.character_name ??
      roster.value.find((r) => r.user_id === auth.userId)?.display_name ??
      'A player'
    )
  })

  let batch: ShownRoll[] = []
  let outcome: RollOutcome | null = null
  let queued = false

  function flush() {
    queued = false
    const rolls = batch.slice(0, MAX_ROLLS)
    const payload: SharedRoll = { from: from.value, rolls, outcome }
    batch = []
    outcome = null
    if (rolls.length && channel && sendsDice(isGm.value || gmControls.value, shareOn.value))
      void channel.send({ type: 'broadcast', event: 'dice', payload })
  }

  function subscribe() {
    if (channel) void supabase.removeChannel(channel)
    channel = supabase
      .channel(`battle-dice-${campaignId.value}`)
      .on('broadcast', { event: 'dice' }, ({ payload }) => {
        const roll = payload as SharedRoll
        if (!showsSharedDice(shareOn.value, prefs.showOthers.value)) return
        if (Array.isArray(roll?.rolls) && roll.rolls.length)
          showRemoteDice({
            from: String(roll.from || 'A player').slice(0, 60),
            rolls: roll.rolls,
            outcome: roll.outcome ?? null,
          })
      })
      // Only a nudge: the saved column, which only the GM can change, says what the setting is.
      .on('broadcast', { event: 'dice-setting' }, () => void readSetting())
      // Read on every (re)connect: a board that dropped off missed any change broadcast meanwhile.
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') void readSetting()
      })
  }

  let stopDice: (() => void) | undefined
  let stopOutcome: (() => void) | undefined
  onMounted(() => {
    subscribe()
    // Batched like the dice tray: one click's rolls, and its outcome, go out together.
    stopDice = onDiceShown((roll) => {
      batch.push(roll)
      if (!queued) {
        queued = true
        queueMicrotask(flush)
      }
    })
    stopOutcome = onRollOutcome((next) => {
      if (!batch.length) return
      // Like the tray: a plain result line keeps the total already sent, with its fuller text.
      outcome =
        !outcome || next.total !== null
          ? next
          : { ...outcome, detail: next.detail || outcome.detail }
    })
  })
  watch(campaignId, subscribe)
  onBeforeUnmount(() => {
    stopDice?.()
    stopOutcome?.()
    if (channel) void supabase.removeChannel(channel)
    channel = null
  })
}
