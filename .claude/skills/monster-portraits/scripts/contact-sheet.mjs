// Labelled contact sheets of monster portraits, 12 a page (4×3, each tile at its real 256px),
// so a batch can be reviewed a page at a time. Also the cheapest backup: a tile is the exact
// image, so a portrait can be cut back out of a sheet.
//
//   node .claude/skills/monster-portraits/scripts/contact-sheet.mjs <out-dir> [slug,slug,…]
//
// With no slugs, every portrait in public/monsters. Writes <out-dir>/sheet-<n>.png.

import { createRequire } from 'node:module'
import { mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url))
const sharp = createRequire(join(ROOT, 'package.json'))('sharp')
const DIR = join(ROOT, 'public', 'monsters')
const [out, list] = process.argv.slice(2)
if (!out) {
  console.error('Usage: contact-sheet.mjs <out-dir> [slug,slug,…]')
  process.exit(1)
}
mkdirSync(out, { recursive: true })

const files = list
  ? list.split(',').map((s) => `${s.trim()}.webp`)
  : readdirSync(DIR)
      .filter((f) => f.endsWith('.webp'))
      .sort()
const S = 256
const COLS = 4
const ROWS = 3
const CAP = 24
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')

for (let p = 0; p * COLS * ROWS < files.length; p++) {
  const page = files.slice(p * COLS * ROWS, (p + 1) * COLS * ROWS)
  const comps = []
  for (const [i, f] of page.entries()) {
    const x = (i % COLS) * S
    const y = Math.floor(i / COLS) * (S + CAP)
    comps.push({ input: await sharp(join(DIR, f)).resize(S, S).toBuffer(), left: x, top: y + CAP })
    const label = esc(f.replace('.webp', '').slice(0, 34))
    comps.push({
      input: Buffer.from(
        `<svg width="${S}" height="${CAP}"><rect width="100%" height="100%" fill="#fff"/><text x="4" y="17" font-size="15" font-family="Arial">${label}</text></svg>`,
      ),
      left: x,
      top: y,
    })
  }
  await sharp({
    create: { width: COLS * S, height: ROWS * (S + CAP), channels: 3, background: '#888' },
  })
    .composite(comps)
    .png()
    .toFile(join(out, `sheet-${p + 1}.png`))
}
console.log(`${Math.ceil(files.length / (COLS * ROWS))} sheet(s) of ${files.length} in ${out}`)
