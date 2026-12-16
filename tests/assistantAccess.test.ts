import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// `20261216120000_campaign_assistants.sql` widened these to assistants by rewriting their live
// definitions (GM check → `can_assist_campaign`), so their source never shows it. A later
// migration that recreates one from an older copy with `is_campaign_gm` would quietly shut
// assistants out: these tests fail instead.
const ASSISTANTS = '20261216120000'
const RPCS = [
  'campaign_initiative',
  'gm_set_hero_condition',
  'gm_set_hero_persistent',
  'campaign_creature_armor',
]
const POLICIES = [
  'encounters_gm',
  'combatants_gm',
  'campaign_npcs_gm',
  'hero_hp_changes_insert',
  'hero_condition_changes_insert',
  'messages_delete',
  'session_recordings_select',
  'session_recordings_insert',
  'session_recordings_update',
  'session_recordings_delete',
]

const dir = join(__dirname, '..', 'supabase', 'migrations')
const later = readdirSync(dir)
  .filter((f) => f.endsWith('.sql') && f.slice(0, 14) > ASSISTANTS)
  .sort()
  .map((f) => ({ file: f, sql: readFileSync(join(dir, f), 'utf8') }))

/** Each `create … function public.<name>` or `create policy <name>` statement, up to its end. */
function statements(sql: string, head: RegExp): string[] {
  const out: string[] = []
  for (const m of sql.matchAll(head)) {
    const start = m.index ?? 0
    const body = sql.slice(start)
    // A function body ends at its closing dollar quote; a policy at the first semicolon.
    const end = /\$\$/.test(body.slice(0, 400))
      ? body.indexOf('$$', body.indexOf('$$') + 2) + 2
      : body.indexOf(';') + 1
    out.push(body.slice(0, end > 0 ? end : undefined))
  }
  return out
}

describe('assistant access survives later migrations', () => {
  it.each(RPCS)('%s keeps the assist check when recreated', (name) => {
    for (const { file, sql } of later) {
      for (const def of statements(
        sql,
        new RegExp(`create\\s+(or\\s+replace\\s+)?function\\s+public\\.${name}\\s*\\(`, 'gi'),
      )) {
        expect(def, `${file} recreates ${name}`).toContain('private.can_assist_campaign(')
      }
    }
  })

  it.each(POLICIES)('%s keeps the assist check when recreated', (name) => {
    for (const { file, sql } of later) {
      for (const def of statements(sql, new RegExp(`create\\s+policy\\s+${name}\\b`, 'gi'))) {
        expect(def, `${file} recreates ${name}`).toContain('private.can_assist_campaign(')
      }
    }
  })

  it('reads the chat delete policy that came after the assistants migration', () => {
    const defs = later.flatMap(({ sql }) =>
      statements(sql, /create\s+policy\s+messages_delete\b/gi),
    )
    expect(defs.length).toBeGreaterThan(0)
  })
})
