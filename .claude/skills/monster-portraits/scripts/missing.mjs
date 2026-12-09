// Which bestiary monsters have no portrait yet, as a comma list ready for --slugs.
// Runs through tsx because the bestiary is TypeScript:
//
//   npx tsx .claude/skills/monster-portraits/scripts/missing.mjs

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BESTIARY } from '../../../../data/nimble/bestiary.ts'

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url))
const missing = BESTIARY.flatMap((f) => f.monsters)
  .map((m) => m.slug.replace(/^nimble-gmg-/, ''))
  .filter((s) => !existsSync(join(ROOT, 'public', 'monsters', `${s}.webp`)))
console.log(missing.length ? missing.join(',') : '(none missing)')
