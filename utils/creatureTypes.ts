import type { CreatureType, NpcKind, NpcSource, NpcSourceFilter, PoolSort } from '~/types'

export const CREATURE_TYPES: CreatureType[] = [
  'Aberration',
  'Beast',
  'Celestial',
  'Construct',
  'Dragon',
  'Elemental',
  'Fey',
  'Fiend',
  'Giant',
  'Humanoid',
  'Monstrosity',
  'Ooze',
  'Plant',
  'Undead',
]

export function isCreatureType(value: unknown): value is CreatureType {
  return typeof value === 'string' && (CREATURE_TYPES as string[]).includes(value)
}

/**
 * Best guess from a free-text type ("Undead knight", "humanoid (any)"), falling back to
 * Humanoid for humanoid NPCs. Mirrors the backfill in the `npc_creature_type` migration.
 */
export function inferCreatureType(
  type: string | undefined,
  kind?: NpcKind,
): CreatureType | undefined {
  const text = (type ?? '').trim().toLowerCase()
  const hit = CREATURE_TYPES.find((t) => text.startsWith(t.toLowerCase()))
  return hit ?? (kind === 'humanoid' ? 'Humanoid' : undefined)
}

/** Options for the Source dropdown. */
export const SOURCE_FILTERS: { value: NpcSourceFilter | null; label: string }[] = [
  { value: null, label: 'All sources' },
  { value: 'official', label: 'Official' },
  { value: 'homebrew', label: 'Homebrew' },
  { value: 'ai', label: 'AI drafts' },
]

/** Pool label for an NPC's source: converted monsters say where they came from. */
export function npcSourceLabel(n: { source: NpcSource; source_ref?: string | null }): string {
  if (n.source_ref?.startsWith('Cairn (converted)')) return 'Cairn (converted)'
  return n.source === 'official' ? 'Official' : 'Homebrew'
}

/** Options for the pool's Sort dropdown; "Level" is the Challenge Rating for 5e. */
export const POOL_SORTS: { value: PoolSort; label: string }[] = [
  { value: 'name', label: 'Name' },
  { value: 'level', label: 'Level / CR, lowest first' },
  { value: 'level-desc', label: 'Level / CR, highest first' },
]
