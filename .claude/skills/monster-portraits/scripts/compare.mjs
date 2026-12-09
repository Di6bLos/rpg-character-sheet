// Old | new pairs for portraits that were regenerated: the backup copy beside the current one,
// 12 pairs a page.
//
//   node .claude/skills/monster-portraits/scripts/compare.mjs <backup-dir> <out-dir> slug,slug,…
//
// <backup-dir> holds the <slug>.webp files copied before the redo. Writes <out-dir>/pairs-<n>.png.

import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url))
const sharp = createRequire(join(ROOT, 'package.json'))('sharp')
const DIR = join(ROOT, 'public', 'monsters')
const [before, out, list] = process.argv.slice(2)
if (!before || !out || !list) {
  console.error('Usage: compare.mjs <backup-dir> <out-dir> slug,slug,…')
  process.exit(1)
}
mkdirSync(out, { recursive: true })

const slugs = list.split(',').map((s) => s.trim())
const S = 220
const CAP = 22
const PAIRS = 3
const ROWS = 4
for (let p = 0; p * PAIRS * ROWS < slugs.length; p++) {
  const page = slugs.slice(p * PAIRS * ROWS, (p + 1) * PAIRS * ROWS)
  const comps = []
  for (const [i, s] of page.entries()) {
    const x = (i % PAIRS) * (2 * S + 12)
    const y = Math.floor(i / PAIRS) * (S + CAP)
    const old = await sharp(join(before, `${s}.webp`))
      .resize(S, S)
      .toBuffer()
    const now = await sharp(join(DIR, `${s}.webp`))
      .resize(S, S)
      .toBuffer()
    comps.push({ input: old, left: x, top: y + CAP }, { input: now, left: x + S, top: y + CAP })
    comps.push({
      input: Buffer.from(
        `<svg width="${2 * S}" height="${CAP}"><rect width="100%" height="100%" fill="#fff"/><text x="4" y="16" font-size="14" font-family="Arial">${s}  (old | new)</text></svg>`,
      ),
      left: x,
      top: y,
    })
  }
  await sharp({
    create: {
      width: PAIRS * (2 * S + 12),
      height: ROWS * (S + CAP),
      channels: 3,
      background: '#555',
    },
  })
    .composite(comps)
    .png()
    .toFile(join(out, `pairs-${p + 1}.png`))
}
console.log(`compared ${slugs.length} in ${out}`)
