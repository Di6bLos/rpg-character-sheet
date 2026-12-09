import { readdirSync } from 'node:fs'
import type { StatBlock } from '../../types'

/** One official `npcs` row a bestiary seed writes. */
export interface NpcSeedRow {
  system: string
  kind: string
  name: string
  level: string
  slug: string
  source: string
  source_ref: string
  stat_block: StatBlock
  image_path: string | null
}

const quote = (s: string) => `'${s.replace(/'/g, "''")}'`

/**
 * Migration file name stamp (YYYYMMDDHHMMSS): the current UTC time, or a second after the newest
 * migration in `dir` when that's later (some are dated ahead), so `supabase migration up` applies it.
 */
export function migrationTimestamp(dir: string): string {
  const now = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
  const last = readdirSync(dir)
    .map((f) => f.match(/^(\d{14})_/)?.[1])
    .filter((v): v is string => !!v)
    .sort()
    .at(-1)
  if (!last || now > last) return now
  const d = new Date(
    Date.UTC(
      +last.slice(0, 4),
      +last.slice(4, 6) - 1,
      +last.slice(6, 8),
      +last.slice(8, 10),
      +last.slice(10, 12),
      +last.slice(12, 14) + 1,
    ),
  )
  return d.toISOString().replace(/[-:T]/g, '').slice(0, 14)
}

/**
 * The upsert of official rows into `public.npcs`, under `header` (SQL comment lines). The
 * upsert on `slug` updates rows that already exist; a pool image staff chose stays.
 */
export function npcSeedSql(header: string, rows: NpcSeedRow[]): string {
  const values = rows
    .map(
      (r) =>
        `  (${[
          quote(r.system),
          quote(r.kind),
          quote(r.name),
          quote(r.level),
          quote(r.slug),
          quote(r.source),
          quote(r.source_ref),
          `${quote(JSON.stringify(r.stat_block))}::jsonb`,
          r.image_path ? quote(r.image_path) : 'null',
        ].join(', ')})`,
    )
    .join(',\n')
  return `${header}

insert into public.npcs (system, kind, name, level, slug, source, source_ref, stat_block, image_path)
values
${values}
on conflict (slug) do update set
  system = excluded.system,
  kind = excluded.kind,
  name = excluded.name,
  level = excluded.level,
  source = excluded.source,
  source_ref = excluded.source_ref,
  stat_block = excluded.stat_block,
  -- A pool image staff chose stays; the bundled portrait only fills an empty one.
  image_path = coalesce(public.npcs.image_path, excluded.image_path),
  updated_at = now();
`
}
