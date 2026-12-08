// The campaigns you sit at, as cards (`utils/dashboard.ts`): each campaign's turn order and
// party, kept live on `encounters` changes. Shared by the dashboard, Campaigns and Characters.
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from '~/lib/supabase'
import type { InitiativeRow, RosterEntry } from '~/types'
import { sortTables, tableCard, type TableEncounter } from '~/utils/dashboard'

export function useTables() {
  const campaigns = useCampaignStore()
  const characters = useCharacterStore()
  const encounters = ref<Record<string, TableEncounter | null>>({})
  const rosters = ref<Record<string, RosterEntry[]>>({})
  const loading = ref(true)
  let channel: RealtimeChannel | null = null

  const campaignIds = computed(() => campaigns.campaigns.map((c) => c.id))

  const heroNames = computed(() =>
    Object.fromEntries(characters.characters.map((c) => [c.id, c.name])),
  )

  const tables = computed(() =>
    sortTables(
      campaigns.campaigns.map((c) =>
        tableCard(
          {
            id: c.id,
            name: c.name,
            system: c.system,
            myRole: c.myRole,
            myCharacterId: c.myCharacterId,
            gmName: c.gmName,
            playerCount: c.playerCount,
            encounter: encounters.value[c.id] ?? null,
          },
          heroNames.value,
        ),
      ),
    ),
  )

  /** The players seated at a campaign (GM left out). */
  function party(campaignId: string) {
    return (rosters.value[campaignId] ?? []).filter((r) => r.role === 'player')
  }

  /** The board a member lands on: the GM console or the player board, on Battle. */
  function boardLink(campaignId: string) {
    const c = campaigns.byId(campaignId)
    return `/campaigns/${campaignId}/${c?.myRole === 'gm' ? 'gm' : 'board'}/battle`
  }

  function journalLink(campaignId: string) {
    const c = campaigns.byId(campaignId)
    return `/campaigns/${campaignId}/${c?.myRole === 'gm' ? 'gm' : 'board'}/journal`
  }

  async function loadEncounter(campaignId: string) {
    const [rows, enc] = await Promise.all([
      supabase.rpc('campaign_initiative', { p_campaign: campaignId }),
      supabase
        .from('encounters')
        .select('round, active_combatant')
        .eq('campaign_id', campaignId)
        .maybeSingle(),
    ])
    if (rows.error) throw rows.error
    const list = (rows.data ?? []) as InitiativeRow[]
    const e = enc.data as { round: number; active_combatant: string | null } | null
    encounters.value = {
      ...encounters.value,
      [campaignId]: {
        combatants: list.map((r) => ({ id: r.id, name: r.name, character_id: r.character_id })),
        round: e?.round ?? 1,
        activeId: e?.active_combatant ?? null,
      },
    }
  }

  async function loadRosters() {
    const ids = campaignIds.value
    const res = await Promise.allSettled(ids.map((id) => campaigns.roster(id)))
    ids.forEach((id, i) => {
      const row = res[i]
      if (row?.status === 'fulfilled') rosters.value[id] = row.value
    })
  }

  function subscribe() {
    if (channel) void supabase.removeChannel(channel)
    if (!campaignIds.value.length) return
    channel = supabase
      .channel(`tables-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'encounters' }, (payload) => {
        const id = ((payload.new ?? payload.old) as { campaign_id?: string }).campaign_id
        if (id && campaignIds.value.includes(id)) loadEncounter(id).catch(() => undefined)
      })
      .subscribe()
  }

  /** Loads the campaigns, heroes, turn orders and rosters, then listens for encounter changes. */
  async function load() {
    loading.value = true
    try {
      await Promise.all([campaigns.fetchMine(true), characters.fetchMine()])
      await Promise.allSettled([...campaignIds.value.map(loadEncounter), loadRosters()])
      subscribe()
    } finally {
      loading.value = false
    }
  }

  onBeforeUnmount(() => {
    if (channel) void supabase.removeChannel(channel)
  })

  return { tables, party, rosters, loading, load, boardLink, journalLink }
}
