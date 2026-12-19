import { supabase } from '~/lib/supabase'
import type { NimbleSheet } from '~/types/sheets'
import { warderOf } from '~/utils/nimbleAllyEffects'

/** The most one ward row can carry: half of the largest hit a GM can send (999). */
export const WARD_HALF_MAX = 500

/**
 * Warding Bond (Core p. 50): a Warded hero takes half of a hit and the warder is attacked for
 * the other half. The ward's sheet sends that half to the warder as a `ward` row in
 * `hero_hp_changes`, which the warder's own sheet applies (useHeroHpChanges), live or the next
 * time it loads. Resolves to the line to add: who takes it, or why it couldn't be sent ('' when
 * the warder isn't known, a status turned on by hand or given before the server named the hero).
 */
export function useSendWardHalf() {
  const { draft, campaignId } = useSheet<NimbleSheet>()
  return async function sendWardHalf(half: number): Promise<string> {
    const n = Math.min(WARD_HALF_MAX, Math.floor(half))
    const warder = warderOf(draft.value.sheet)
    const campaign = campaignId.value
    if (n < 1 || !warder || !campaign || warder.id === draft.value.id) return ''
    const { error } = await supabase.from('hero_hp_changes').insert({
      campaign_id: campaign,
      character_id: warder.id,
      amount: -n,
      ward: true,
    })
    return error
      ? `Could not reach ${warder.name}: their ${n} damage (Warding Bond) wasn't sent.`
      : `${warder.name} takes the other ${n} (Warding Bond).`
  }
}
