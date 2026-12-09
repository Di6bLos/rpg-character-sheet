// Writes the seed migration for the open PF2e remaster creatures into the shared NPC pool as
// official `pf2e` rows, from the Archives of Nethys dump in `.local/pf2e/aon` (see
// `scripts/pf2e-data.ts`). Only creatures printed in an open rulebook (`OPEN_BOOKS`), not named
// for a deity or Golarion proper noun (`settingName`) and not unique (named characters such as
// Volnagur or Mother Mitera are Reserved Material) are taken; legacy (OGL) Bestiaries,
// Lost Omens, Adventure Paths and AoN's art stay out. Each run writes a NEW migration (applied
// migrations must never change); the upsert on `slug` updates rows that already exist. If you
// regenerate before applying, delete the unapplied file from the previous run.
//
//   npm run seed:bestiary:pf2e

import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BESTIARY_PORTRAITS } from '../data/bestiaryPortraits'
import { type Pf2eCreature, pf2eBestiaryRow, plain, strikeNames } from '../utils/pf2eBestiary'
import {
  type AonDoc,
  actionGlyph,
  cleanMarkdown,
  loadAon,
  openSource,
  page,
  settingName,
} from './lib/aon'
import { migrationTimestamp, npcSeedSql } from './lib/npcSeed'

const ROOT = join(import.meta.dirname, '..')
const SRC = process.argv[2] ?? join(ROOT, '.local', 'pf2e', 'aon')
if (!existsSync(SRC)) {
  console.error(`Missing ${SRC}: see scripts/pf2e-data.ts for fetching the AoN dump.`)
  process.exit(1)
}

const all = loadAon(SRC)
const byId = new Map(all.map((d) => [d.id, d]))
const DEITY_NAMES = all.filter((d) => d.category === 'deity').map((d) => d.name)

const creatures = all.filter(
  (d) =>
    d.category === 'creature' &&
    !d.exclude_from_search &&
    !!openSource(d) &&
    d.rarity !== 'unique' &&
    !settingName(d.name, DEITY_NAMES),
)

/**
 * The universal monster abilities a stat block names without rules text (Reactive Strike, Grab,
 * Troop Defenses), from their open printing: Monster Core first, then NPC Core and Rage of Elements.
 * A shared entry ("Improved Grab, Improved Knockdown, or Improved Push") files under each name.
 */
const RANK = ['Monster Core', 'NPC Core', 'Rage of Elements']
const UNIVERSAL: Record<string, string> = {}
const UNIVERSAL_ACTIONS: Record<string, string> = {}
for (const d of all
  .filter((x) => x.category === 'creature-ability' && RANK.includes(openSource(x) ?? ''))
  .sort((a, b) => RANK.indexOf(openSource(b)!) - RANK.indexOf(openSource(a)!))) {
  const text = cleanMarkdown(d.markdown ?? '', 1, new Map())
    .split('\n')
    .filter((l) => l.trim() && !/^#|^\*\*Source\*\*/.test(l))
    .join('\n')
  for (const name of d.name.trim().split(/,? or |, /)) {
    UNIVERSAL[name] = plain(text)
    UNIVERSAL_ACTIONS[name] = actionGlyph((d.actions as string | undefined) ?? '')
  }
}

/** Universal abilities a Strike names in its damage or effect: "plus 2d6 fire and Grab". */
function strikeAbilities(md: string): Record<string, string> {
  const riders = md.split('\n').filter((l) => /\*\*(Damage|Effect)\*\*/.test(l))
  const own = [...md.matchAll(/\*\*(.+?)\*\*/g)].map((m) => m[1]!.trim())
  return Object.fromEntries(
    Object.entries(UNIVERSAL_ACTIONS).filter(
      ([name]) => !own.includes(name) && riders.some((l) => strikeNames(l, name, own)),
    ),
  )
}

/** "**Drain Soul Cage** ◇ **Frequency** once per day; …" lines of an open family entry. */
function familyAbilities(d: AonDoc, md: string): Record<string, string> {
  const ids = (d.sub_document_id as string[] | undefined) ?? []
  const out: Record<string, string> = { ...UNIVERSAL }
  for (const id of ids) {
    const fam = byId.get(id)
    if (!fam?.markdown || fam.category !== 'creature-family' || !openSource(fam)) continue
    for (const line of cleanMarkdown(fam.markdown, 1, new Map()).split('\n')) {
      const m = /^\s*\*\*(.+?)\*\*\s*(.+)$/.exec(line)
      if (m) out[m[1]!.trim()] = plain(m[2]!.replace(/^[◆◇↺]+\s*/, ''))
    }
  }
  const riders = strikeAbilities(md)
  return Object.fromEntries(
    Object.entries(out).filter(([name]) => md.includes(`**${name}**`) || name in riders),
  )
}

function creature(d: AonDoc): Pf2eCreature {
  const book = openSource(d)!
  const at = page(d, book)
  const markdown = cleanMarkdown((d.markdown ?? '').replace(/<document[^>]*\/>/g, ''), 1, new Map())
  return {
    name: d.name.trim(),
    level: d.level ?? 0,
    traits: (d.trait ?? []).map((t) => t.trim()),
    perception: Number(d.perception ?? 0),
    ac: Number(d.ac ?? 10),
    hp: Number(d.hp ?? 1),
    book,
    page: at < 9999 ? at : undefined,
    markdown,
    familyAbilities: familyAbilities(d, markdown),
    abilityActions: strikeAbilities(markdown),
  }
}

// A creature printed in two open books (Howl of the Wild reprints Monster Core 2's Jorogumo)
// keeps its newest printing.
const newest = new Map<string, AonDoc>()
for (const d of creatures) {
  const seen = newest.get(d.name.trim())
  if (!seen || (d.release_date ?? '') > (seen.release_date ?? '')) newest.set(d.name.trim(), d)
}
const picked = [...newest.values()].sort((a, b) => a.name.localeCompare(b.name))
const rows = picked
  .map((d) => creature(d))
  .map((c) => pf2eBestiaryRow(c))
  .map((r) => ({ ...r, image_path: BESTIARY_PORTRAITS[r.slug]?.[0] ?? null }))

const DIR = join(ROOT, 'supabase', 'migrations')
const file = join(DIR, `${migrationTimestamp(DIR)}_pf2e_orc_bestiary.sql`)
const books = [...new Set(rows.map((r) => r.source_ref.replace(/ p\. \d+$/, '')))].sort()

const header = `-- Official Pathfinder 2e (remaster) creatures from the ORC-licensed rulebooks (${rows.length} rows).
-- Generated by \`npm run seed:bestiary:pf2e\` from the Archives of Nethys data;
-- edit utils/pf2eBestiary.ts, not this file.
--
-- This product contains Licensed Material from Paizo Inc. under the ORC License, located at
-- the Library of Congress at TX 9-307-067 and available online at various locations including
-- paizo.com/orclicense and azoralaw.com/orclicense. All warranties are disclaimed as set forth
-- therein. Based on the following Licensed Material, each © Paizo Inc.: ${books.join('; ')}.
-- Paizo's trademarks and Golarion setting material are Reserved Material and are not included.`

writeFileSync(file, npcSeedSql(header, rows))
console.log(`Wrote ${rows.length} creatures to ${file}`)
