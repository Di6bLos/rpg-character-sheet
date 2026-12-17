import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from '~/lib/supabase'
import type { HeroLoot } from '~/types'
import { freshChanges } from '~/utils/heroHpChange'
import { applyLootFor } from '~/utils/heroLoot'

type Row = Pick<
  HeroLoot,
  'id' | 'coins' | 'items' | 'label' | 'from_name' | 'created_at' | 'delivered_at'
>

const COLUMNS = 'id, coins, items, label, from_name, created_at, delivered_at'

/**
 * Picks up this hero's shares of loot splits (`hero_loot`, Journal → Loot) while its sheet
 * or board is open or the next time it loads, adds them with `applyLootFor`, saves at once
 * and marks them delivered. Same pattern as useHeroHpChanges, but a share is claimed by
 * setting `delivered_at` (where it's still null) instead of deleting it, so the Journal keeps
 * the history.
 */
export function useHeroLoot() {
  const { draft, canEdit, held, say, saveNow } = useSheet()
  const snackbar = useSnackbarStore()
  let channel: RealtimeChannel | null = null
  const taken = new Set<string>()

  async function take(rows: Row[]) {
    if (!canEdit.value || held.value) return
    const fresh = freshChanges(
      rows.filter((r) => !r.delivered_at),
      taken,
    )
    if (!fresh.length) return
    // Claim first: only the rows this client marked are applied, so a second open copy of
    // the sheet can't add them twice.
    const { data, error } = await supabase
      .from('hero_loot')
      .update({ delivered_at: new Date().toISOString() })
      .in(
        'id',
        fresh.map((r) => r.id),
      )
      .is('delivered_at', null)
      .select('id')
    if (error) {
      for (const r of fresh) taken.delete(r.id)
      return
    }
    const claimed = new Set((data ?? []).map((r: { id: string }) => r.id))
    apply(fresh.filter((r) => claimed.has(r.id)))
  }

  // Claimed while a Reconfigure held the sheet: added once it lets go.
  const parked: Row[] = []
  function apply(rows: Row[]) {
    if (held.value) {
      parked.push(...rows)
      return
    }
    const all = [...parked.splice(0), ...rows]
    for (const row of all) {
      const { system, sheet } = draft.value
      const line = applyLootFor(system, sheet, row)
      say(line)
      // No dice come with it, so the dice tray wouldn't show the line: a toast does.
      snackbar.show(`${draft.value.name}: ${line}`)
    }
    if (all.length) void saveNow().catch(() => undefined)
  }

  let queue: Promise<void> = Promise.resolve()
  function serial(job: () => Promise<void>) {
    queue = queue.then(job).catch(() => undefined)
  }

  async function catchUp(id: string) {
    const { data } = await supabase
      .from('hero_loot')
      .select(COLUMNS)
      .eq('character_id', id)
      .is('delivered_at', null)
      .order('created_at')
    await take((data ?? []) as Row[])
  }

  function start() {
    if (channel) return
    const id = draft.value.id
    serial(() => catchUp(id))
    channel = supabase
      .channel(`hero-loot-${id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'hero_loot',
          filter: `character_id=eq.${id}`,
        },
        (payload) => serial(() => take([payload.new as Row])),
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') serial(() => catchUp(id))
      })
  }

  onMounted(() => {
    watch(
      canEdit,
      (on) => {
        if (on) start()
      },
      { immediate: true },
    )
    watch(held, (on) => {
      if (on) return
      serial(async () => {
        apply([])
        if (channel) await catchUp(draft.value.id)
      })
    })
  })

  onBeforeUnmount(() => {
    if (channel) void supabase.removeChannel(channel)
  })
}
