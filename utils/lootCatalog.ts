// The items each system's books list, for the loot form's name field (Journal → Loot): a
// name, a hint (price, level) and the inventory entry a pick makes, so the hero's sheet gets
// the item with its numbers without loading the data itself.
import { loadDnd5e } from '~/data/dnd5e'
import { loadPf2e } from '~/data/pf2e'
import type { GameSystem } from '~/types'
import type { InventoryItem } from '~/types/sheets'
import { priceText } from '~/utils/coins'
import { bookItem, catalog as nimbleCatalog } from '~/utils/nimbleItems'
import { itemFromDef, type Pf2eOwnable } from '~/utils/pf2eInventory'

export interface LootCatalogEntry {
  name: string
  hint: string
  item: () => InventoryItem
}

const cache = new Map<GameSystem, Promise<LootCatalogEntry[]>>()

/** One entry per name, first come first kept. */
function unique(list: LootCatalogEntry[]): LootCatalogEntry[] {
  const seen = new Set<string>()
  return list.filter((e) => {
    const k = e.name.toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

async function build(system: GameSystem): Promise<LootCatalogEntry[]> {
  if (system === 'nimble') {
    return unique(
      nimbleCatalog().flatMap((g) =>
        g.items.map((i) => ({
          name: i.name,
          hint: [g.label, i.hint].filter(Boolean).join(' · '),
          item: () => bookItem(i.name) ?? { name: i.name, qty: '1' },
        })),
      ),
    )
  }
  if (system === 'dnd5e') {
    const [weapons, armor, gear, magic] = await Promise.all([
      loadDnd5e('weapons'),
      loadDnd5e('armor'),
      loadDnd5e('gear'),
      loadDnd5e('magicItems').catch(() => []),
    ])
    const price = (cp: number) => (cp ? priceText(cp, 'dnd5e') : '')
    return unique([
      ...weapons.map((w) => ({
        name: w.name,
        hint: ['Weapon', price(w.cost)].filter(Boolean).join(' · '),
        item: () => ({ name: w.name, qty: '1', tag: 'Weapon' }),
      })),
      ...armor.map((a) => ({
        name: a.name,
        hint: [a.category, price(a.cost)].filter(Boolean).join(' · '),
        item: () => ({ name: a.name, qty: '1', tag: a.category === 'Shield' ? 'Shield' : 'Armor' }),
      })),
      ...gear.map((g) => ({
        name: g.name,
        hint: ['Gear', price(g.cost)].filter(Boolean).join(' · '),
        item: () => ({ name: g.name, qty: '1' }),
      })),
      ...magic.map((m) => ({
        name: m.name,
        hint: 'Magic item',
        item: () => ({ name: m.name, qty: '1' }),
      })),
    ])
  }
  const sets = ['gear', 'consumables', 'magicItems', 'arms', 'staves', 'wands', 'snares'] as const
  const [items, weapons, armor, shields] = await Promise.all([
    Promise.all(sets.map((s) => loadPf2e(s))),
    loadPf2e('weapons'),
    loadPf2e('armor'),
    loadPf2e('shields'),
  ])
  const owned: Pf2eOwnable[] = [
    ...items.flat().map((def) => ({ set: 'item' as const, def })),
    ...weapons
      .filter((def) => def.category !== 'Unarmed')
      .map((def) => ({ set: 'weapons' as const, def })),
    ...armor.map((def) => ({ set: 'armor' as const, def })),
    ...shields.map((def) => ({ set: 'shields' as const, def })),
  ]
  return unique(
    owned
      .sort((a, b) => a.def.level - b.def.level || a.def.name.localeCompare(b.def.name))
      .map((o) => ({
        name: o.def.name,
        hint: [`Item ${o.def.level}`, o.def.price ? priceText(o.def.price, 'pf2e') : '']
          .filter(Boolean)
          .join(' · '),
        item: () => itemFromDef(o, 1),
      })),
  )
}

/** The system's item list, loaded once. */
export function lootCatalog(system: GameSystem): Promise<LootCatalogEntry[]> {
  let p = cache.get(system)
  if (!p) {
    p = build(system).catch((err) => {
      cache.delete(system)
      throw err
    })
    cache.set(system, p)
  }
  return p
}
