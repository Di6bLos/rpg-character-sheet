import type { Ref } from 'vue'
import { supabase } from '~/lib/supabase'

/**
 * Each Nimble campaign NPC's Armor line (None / Medium / Heavy), keyed by campaign NPC id,
 * from the members-only `campaign_creature_armor` RPC, so players see it too (the stat blocks
 * themselves stay GM-only). Empty off Nimble: the RPC returns nothing there. Loads again when
 * the campaign or the set of NPC ids the caller shows changes (a creature entering initiative,
 * a new bestiary entry).
 */
export function useCreatureArmor(campaignId: Ref<string>, npcIds: () => (string | null)[]) {
  const armor = ref<Record<string, string>>({})

  const key = computed(
    () =>
      `${campaignId.value}:${[...new Set(npcIds().filter((id): id is string => !!id))].sort().join(',')}`,
  )

  let latest = 0
  async function load() {
    const cid = campaignId.value
    if (!cid || key.value.endsWith(':')) {
      armor.value = {}
      return
    }
    const call = ++latest
    const { data, error } = await supabase.rpc('campaign_creature_armor', { p_campaign: cid })
    // A newer load or another campaign took over; an error leaves the line out quietly.
    if (call !== latest || error) return
    armor.value = Object.fromEntries(
      ((data ?? []) as { campaign_npc_id: string; armor: string }[]).map((r) => [
        r.campaign_npc_id,
        r.armor,
      ]),
    )
  }
  watch(key, () => void load(), { immediate: true })

  /** The Armor line of the creature behind a campaign NPC id, or ''. */
  function armorOf(npcId: string | null | undefined): string {
    return npcId ? (armor.value[npcId] ?? '') : ''
  }

  return { armorOf, reload: load }
}
