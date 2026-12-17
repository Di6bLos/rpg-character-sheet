// A hero's share of a loot split (Journal → Loot, `hero_loot`) put onto their sheet: the
// coins added coin by coin and each item stacked with one of the same name. Pure, covered by
// tests/heroLoot.test.ts; useHeroLoot picks the rows up and saves.
import type { GameSystem, HeroLoot, LootItem } from '~/types'
import type { AnySheet, InventoryItem } from '~/types/sheets'
import { addCoins, coinsLabel, noCoins } from '~/utils/coins'
import { itemState } from '~/utils/pf2eInventory'

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** A copy of the item to put in an inventory: a new stack, carried rather than worn. */
function fresh(system: GameSystem, it: LootItem): InventoryItem {
  const base: InventoryItem = it.item
    ? structuredClone(it.item)
    : { name: it.name, qty: system === 'pf2e' ? 'L' : '1' }
  delete base.worn
  delete base.attuned
  if (system === 'pf2e') {
    const st = itemState(base)
    base.pf2e = { ...st, count: it.count, carry: st.carry === 'held' ? 'held' : 'stowed' }
    delete base.pf2e.invested
  } else {
    base.qty = String(it.count)
  }
  return base
}

/** Adds one stack to the inventory, onto an item of the same name when there is one. */
export function addLootItem(system: GameSystem, inventory: InventoryItem[], it: LootItem): void {
  if (it.count <= 0) return
  const id = it.item?.pf2e?.id
  const match = inventory.find(
    (i) => same(i.name, it.name) && (system !== 'pf2e' || (i.pf2e?.id ?? undefined) === id),
  )
  if (!match) {
    inventory.push(fresh(system, it))
    return
  }
  if (system === 'pf2e') {
    match.pf2e = { ...itemState(match) }
    match.pf2e.count += it.count
  } else {
    match.qty = String((Number.parseInt(match.qty, 10) || 1) + it.count)
  }
}

/** What a share holds, as one line ("33 gp 3 sp, 2 × Healing Potion"). */
export function lootLine(system: GameSystem, loot: Pick<HeroLoot, 'coins' | 'items'>): string {
  const parts: string[] = []
  if (!noCoins(loot.coins)) parts.push(coinsLabel(loot.coins, system))
  for (const it of loot.items) if (it.count > 0) parts.push(`${it.count} × ${it.name}`)
  return parts.join(', ') || 'nothing'
}

/** Puts a share onto the sheet and returns the line the sheet shows. */
export function applyLootFor(
  system: GameSystem,
  sheet: AnySheet,
  loot: Pick<HeroLoot, 'coins' | 'items' | 'label' | 'from_name'>,
): string {
  const s = sheet as AnySheet & { coins?: Record<string, number>; inventory: InventoryItem[] }
  if (!noCoins(loot.coins)) s.coins = addCoins(s.coins ?? { gp: 0 }, loot.coins)
  s.inventory ??= []
  for (const it of loot.items) addLootItem(system, s.inventory, it)
  const from = loot.from_name ? ` from ${loot.from_name}` : ''
  const label = loot.label ? ` (${loot.label})` : ''
  return `Loot${from}${label}: +${lootLine(system, loot)}.`
}
