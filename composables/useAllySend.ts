import { supabase } from '~/lib/supabase'
import type { RosterEntry } from '~/types'
import { allyEffectCode, type AllyEffect } from '~/utils/allyEffects'
import { heroGone } from '~/utils/roster'

/**
 * A spell cast on another hero in the campaign (every system): `allies` lists the heroes
 * seated with this one, `heal` sends healing through `hero_hp_changes` and `give` a buff
 * through `hero_effects` (`utils/allyEffects.ts`). The ally's own sheet applies either with
 * its rules (useHeroHpChanges, useHeroEffects), live or the next time it loads. Each returns
 * whether the row went in, with the caster's line or a "Could not reach" one.
 */
/** Healing that counts more on a Dying ally (Merciful Healing: twice as much). */
export interface DyingHeal {
  times: number
  source: string
}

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

  /** Whether the ally is Dying now (0 HP, not dead), read fresh: the roster above is from load. */
  async function dyingNow(campaign: string, characterId: string): Promise<boolean> {
    const rows = await store.roster(campaign).catch(() => [] as RosterEntry[])
    roster.value = rows.length ? rows : roster.value
    const r = rows.find((x) => x.character_id === characterId)
    const s = r?.summary
    return !!s && s.hp !== undefined && s.hp <= 0 && !heroGone(s, r.character_system === 'nimble')
  }

  async function heal(
    characterId: string,
    amount: number,
    spell: string,
    dying?: DyingHeal | null,
  ): Promise<AllySendResult> {
    const campaign = campaignId.value
    if (!canEdit.value || !campaign || Math.floor(amount) < 1) return { ok: false, line: '' }
    const boost = dying && dying.times > 1 && (await dyingNow(campaign, characterId)) ? dying : null
    const n = Math.min(999, Math.floor(amount) * (boost?.times ?? 1))
    const { error } = await supabase.from('hero_hp_changes').insert({
      campaign_id: campaign,
      character_id: characterId,
      amount: n,
    })
    if (error)
      return { ok: false, line: `Could not reach ${nameOf(characterId)}: the healing wasn't sent.` }
    const why = boost ? ` (${boost.source}: ×${boost.times} on a Dying creature)` : ''
    return { ok: true, line: `${spell}: ${nameOf(characterId)} regains ${n} HP${why}.` }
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
