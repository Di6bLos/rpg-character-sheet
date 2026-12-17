import type { RealtimeChannel } from '@supabase/supabase-js'
import type { Ref } from 'vue'
import { supabase } from '~/lib/supabase'
import type { HeroLoot, LootItem, PartyStash } from '~/types'
import type { Coins } from '~/utils/coins'

export interface LootShare {
  character_id: string
  coins: Coins
  items: LootItem[]
}

export interface LootPot {
  coins: Coins
  items: LootItem[]
}

/**
 * The campaign's party stash and loot history (Journal → Loot), live, and the RPCs that
 * change them: `share_loot` splits a pot among heroes (each share waits in `hero_loot` for
 * that hero's sheet, useHeroLoot), `stash_change` puts loot in the stash or (the GM) takes it
 * out.
 */
export function useLoot(campaignId: Ref<string>) {
  const stash = ref<PartyStash | null>(null)
  const history = ref<HeroLoot[]>([])
  const loading = ref(true)
  const busy = ref(false)
  let channel: RealtimeChannel | null = null

  async function load() {
    const id = campaignId.value
    const [s, h] = await Promise.all([
      supabase.from('party_stash').select('*').eq('campaign_id', id).maybeSingle(),
      supabase
        .from('hero_loot')
        .select('*')
        .eq('campaign_id', id)
        .order('created_at', { ascending: false })
        .limit(300),
    ])
    if (id !== campaignId.value) return
    stash.value = (s.data as PartyStash | null) ?? null
    history.value = (h.data ?? []) as HeroLoot[]
    loading.value = false
  }

  function subscribe() {
    if (channel) void supabase.removeChannel(channel)
    const id = campaignId.value
    channel = supabase
      .channel(`party-loot-${id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'party_stash', filter: `campaign_id=eq.${id}` },
        (p) => {
          if (p.eventType !== 'DELETE') stash.value = p.new as PartyStash
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'hero_loot', filter: `campaign_id=eq.${id}` },
        (p) => {
          const row = p.new as HeroLoot
          if (!row?.id) return
          const at = history.value.findIndex((r) => r.id === row.id)
          if (at >= 0) history.value.splice(at, 1, row)
          else history.value.unshift(row)
        },
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') void load()
      })
  }

  watch(
    campaignId,
    (id) => {
      if (!id) return
      loading.value = true
      void load()
      subscribe()
    },
    { immediate: true },
  )
  onBeforeUnmount(() => {
    if (channel) void supabase.removeChannel(channel)
  })

  /** Splits loot: one share per hero, `toStash` what didn't divide, `fromStash` what a split of the stash takes out of it. */
  async function share(
    label: string,
    shares: LootShare[],
    toStash: LootPot | null,
    fromStash: LootPot | null,
    spareCp = 0,
  ) {
    busy.value = true
    try {
      const { error } = await supabase.rpc('share_loot', {
        p_campaign: campaignId.value,
        p_label: label,
        p_shares: shares,
        p_stash_add: toStash,
        p_stash_take: fromStash,
        p_spare_cp: spareCp,
      })
      if (error) throw error
      await load()
    } finally {
      busy.value = false
    }
  }

  async function changeStash(pot: LootPot, take: boolean) {
    busy.value = true
    try {
      const { error } = await supabase.rpc('stash_change', {
        p_campaign: campaignId.value,
        p_coins: pot.coins,
        p_items: pot.items,
        p_take: take,
      })
      if (error) throw error
      await load()
    } finally {
      busy.value = false
    }
  }

  /** Splits, newest first, with each hero's share. */
  const splits = computed(() => {
    const by = new Map<string, HeroLoot[]>()
    for (const r of history.value) {
      const list = by.get(r.share_id)
      if (list) list.push(r)
      else by.set(r.share_id, [r])
    }
    return [...by.values()]
      .map((rows) => ({ id: rows[0]!.share_id, first: rows[0]!, rows }))
      .sort((a, b) => b.first.created_at.localeCompare(a.first.created_at))
  })

  const waiting = computed(() => history.value.filter((r) => !r.delivered_at).length)

  return { stash, history, splits, waiting, loading, busy, share, changeStash, reload: load }
}

export type Loot = ReturnType<typeof useLoot>
