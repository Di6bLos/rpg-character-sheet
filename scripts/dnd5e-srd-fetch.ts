// Downloads the 5e-bits SRD database's 2024 (SRD 5.2) monsters and spells at a pinned commit
// into `.local/dnd5e/5e-bits/` (gitignored): the monsters for `npm run seed:bestiary:dnd5e`,
// the spells for the cross-check of Lantern's SRD spells (`tests/dnd5eSrdCrossCheck.test.ts`).
// Pinned so an upstream change can't alter the pool on its own: to take a newer version,
// change COMMIT, fetch, re-seed and review the migration's diff.
// Data: github.com/5e-bits/5e-srd-api (MIT), SRD 5.2 text under CC-BY-4.0.
//
//   npm run dnd5e:srd:fetch

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const COMMIT = 'a2a71c47850b401b1b125c3fddae12aa1e83e4f9'
const FILES = ['5e-SRD-Monsters.json', '5e-SRD-Spells.json']
const BASE = `https://raw.githubusercontent.com/5e-bits/5e-srd-api/${COMMIT}/packages/5e-database/src/2024/en`

const DIR = join(import.meta.dirname, '..', '.local', 'dnd5e', '5e-bits')
mkdirSync(DIR, { recursive: true })

for (const file of FILES) {
  const url = `${BASE}/${file}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  const data: unknown = await res.json()
  if (!Array.isArray(data)) throw new Error(`${file} is not an array`)
  writeFileSync(join(DIR, file), JSON.stringify(data, null, 1))
  console.log(`Saved ${data.length} records to ${join(DIR, file)}`)
}
