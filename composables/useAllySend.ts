import { supabase } from '~/lib/supabase'
import type { RosterEntry } from '~/types'
import { allyEffectCode, type AllyEffect } from '~/utils/allyEffects'

/**
 * A spell cast on another hero in the campaign (every system): `allies` lists the heroes
 * seated with this one, `heal` sends healing through `hero_hp_changes` and `give` a buff
 * through `hero_effects` (`utils/allyEffects.ts`). The ally's own sheet applies either with
 * its rules (useHeroHpChanges, useHeroEffects), live or the next time it loads. Each returns
 * whether the row went in, with the caster's line or a "Could not reach" one.
 */
export interface AllySendResult {
  ok: boolean
  line: string
}

export function useAllySend() {
  const { draft, campaignId, canEdit } = useSheet()
  const store = useCampaignStore()
  const roster = ref<RosterEntry[]>([])

  watch(
    campaignId,
    async (id) => {
      roster.value = id ? await store.roster(id).catch(() => []) : []
    },
    { immediate: true },
  )

  const allies = computed(() =>
    roster.value
      .filter((r) => r.character_id && r.character_id !== draft.value.id)
      .map((r) => ({ id: r.character_id!, name: r.character_name ?? r.display_name })),
  )

  const nameOf = (id: string) => allies.value.find((a) => a.id === id)?.name ?? 'your ally'

  async function heal(characterId: string, amount: number, spell: string): Promise<AllySendResult> {
    const campaign = campaignId.value
    const n = Math.min(999, Math.floor(amount))
    if (!canEdit.value || !campaign || n < 1) return { ok: false, line: '' }
    const { error } = await supabase.from('hero_hp_changes').insert({
      campaign_id: campaign,
      character_id: characterId,
      amount: n,
    })
    if (error)
      return { ok: false, line: `Could not reach ${nameOf(characterId)}: the healing wasn't sent.` }
    return { ok: true, line: `${spell}: ${nameOf(characterId)} regains ${n} HP.` }
  }

  async function give(
    characterId: string,
    effect: AllyEffect,
    label: string,
  ): Promise<AllySendResult> {
    const campaign = campaignId.value
    if (!canEdit.value || !campaign) return { ok: false, line: '' }
    const { error } = await supabase.from('hero_effects').insert({
      campaign_id: campaign,
      character_id: characterId,
      effect: allyEffectCode(effect),
    })
    if (error)
      return { ok: false, line: `Could not reach ${nameOf(characterId)}: ${label} wasn't sent.` }
    return { ok: true, line: `${label} is on ${nameOf(characterId)}.` }
  }

  return { allies, heal, give }
}
