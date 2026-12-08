import { supabase } from '~/lib/supabase'
import { keyedQueue } from '~/utils/keyedQueue'

/**
 * Roster reloads after a change: soon, for a sheet that saved straight away, and later for
 * one that took longer. The GM's guess shows in between (`guessHp`).
 */
const ROSTER_AFTER_MS = [1200, 4000]

// Shared by every caller (encounter cards, stats modal), so one hero's changes go out in
// click order whichever control sent them.
const queue = keyedQueue()

/**
 * The GM's HP change for a hero: a `hero_hp_changes` pickup that the hero's own sheet
 * applies (useHeroHpChanges), so the sheet stays the one place hero HP lives. Each click
 * is its own row, queued per hero, so pressing −1 three times delivers −3. The GM sees a
 * guess at once (`guessHp`: temp HP first, down to 0, up to max), replaced when the roster
 * reloads with what the sheet saved (it saves as soon as it applies a GM change). Used by
 * the stats modal and the encounter grid's hero cards.
 */
export function useSendHeroHp() {
  const snackbar = useSnackbarStore()
  const { campaignId, reloadRoster, guessHp, dropHpGuess } = useCampaignBoard()
  const inFlight = ref(0)
  /** For the UI only: a change from this caller is still on its way. */
  const sending = computed(() => inFlight.value > 0)

  /**
   * `amount` < 0 is damage (with `crit`, and for PF2e its `typed` type, spell and Shield
   * Block), > 0 healing. False when it failed.
   */
  async function send(
    characterId: string,
    name: string,
    amount: number,
    crit = false,
    typed: { type?: string; spell?: boolean; shieldBlock?: boolean } = {},
  ) {
    if (!amount) return false
    const hurt = amount < 0
    const row = {
      campaign_id: campaignId.value,
      character_id: characterId,
      amount,
      crit: hurt && crit,
      ...(hurt && typed.type ? { damage_type: typed.type } : {}),
      ...(hurt && typed.spell ? { spell: true } : {}),
      ...(hurt && typed.shieldBlock ? { shield_block: true } : {}),
    }
    inFlight.value++
    guessHp(characterId, amount)
    try {
      const { error } = await queue.run(
        characterId,
        async () => await supabase.from('hero_hp_changes').insert(row),
      )
      if (error) {
        snackbar.error(error, `Could not send the HP change to ${name}`)
        return undoGuess(characterId)
      }
    } catch (err) {
      // The call itself threw (offline, a client error): report it the same way, since
      // callers fire and forget.
      snackbar.error(err, `Could not send the HP change to ${name}`)
      return undoGuess(characterId)
    } finally {
      inFlight.value--
    }
    for (const ms of ROSTER_AFTER_MS)
      setTimeout(() => void reloadRoster().catch(() => undefined), ms)
    return true
  }

  /** A send that failed: the guess goes and the roster shows the hero's real HP again. */
  function undoGuess(characterId: string): false {
    dropHpGuess(characterId)
    void reloadRoster().catch(() => undefined)
    return false
  }

  return { sending, send }
}
