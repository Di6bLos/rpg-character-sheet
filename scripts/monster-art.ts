// Portraits for the monsters converted from the Cairn bestiary (`data/nimble/bestiaryCairn.ts`),
// from Oozejar's "Illustrated Bestiary" (CC BY-SA 4.0,
// https://gourdin-konbo-club.itch.io/illustrated-bestiary), which was drawn for Cairn. Matches the
// pack's file names to those monsters by name, writes each as a 256×256 WebP in
// `public/monsters/<slug>.webp` plus a 768×768 copy in `public/monsters/large/` for the enlarged
// view (`largePortrait`), and lists them with their credit in
// `public/monsters/credits.json` and `public/monsters/CREDITS.md`. The GM's Guide monsters keep
// their own portraits (`npm run monsters:portraits`).
//
//   npm run monsters:art             # needs ImageMagick (`magick`) on the PATH
//   npm run monsters:art -- --dry    # print the matches only
//   npm run monsters:art -- --dir <folder of the pack's PNGs>
//
// The pack (about 440 MB) stays in the gitignored `.local/art/oozejar/`; only the thumbnails
// are committed. A thumbnail is a derivative, so it stays CC BY-SA 4.0.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { BestiaryMonster } from '../data/nimble/bestiary'
import { CAIRN_BESTIARY } from '../data/nimble/bestiaryCairn'

const ROOT = join(import.meta.dirname, '..')
const OUTPUT_DIR = join(ROOT, 'public', 'monsters')
const DEFAULT_DIR = join(ROOT, '.local', 'art', 'oozejar', 'Illustrated_Bestiary_Illustrations')
const TARGET_SIZE = 256
const LARGE_SIZE = 768
const WEBP_QUALITY = 85
/** Share of the square left empty around the subject. */
const MARGIN = 0.06
/** A subject taller than this (height ÷ width) is framed from the top and sits on the bottom edge. */
const TALL = 1.25
/** How much of a tall subject's height the square keeps. */
const TALL_KEEP = 0.72
/** Parchment behind the cut-out art: reads as a bestiary page on the dark and light themes. */
const BACKGROUND = 'radial-gradient:#f3e9d2-#c8b28a'

export const CREDIT = {
  author: 'Oozejar',
  work: 'Illustrated Bestiary',
  url: 'https://gourdin-konbo-club.itch.io/illustrated-bestiary',
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
}

export function normalise(name: string): string {
  const n = name
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/^(.+), giant$/, 'giant $1')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  return n
    .split(' ')
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
    .join(' ')
}

/** "Black_Dragon_012_CC-BY-SA_Oozejar.png" → "Black Dragon". */
export function packName(file: string): string | null {
  const m = /^(.+?)_\d+_CC-BY-SA_Oozejar\.png$/.exec(file)
  return m ? m[1]!.replace(/_/g, ' ') : null
}

export interface Match {
  slug: string
  monster: string
  art: string
  file: string
}

export function matchArt(files: string[], monsters: BestiaryMonster[]): Match[] {
  const pack = new Map<string, { art: string; file: string }>()
  for (const file of files) {
    const art = packName(file)
    if (art) pack.set(normalise(art), { art, file })
  }
  const out: Match[] = []
  for (const m of monsters) {
    const hit = pack.get(normalise(m.name))
    if (hit) out.push({ slug: m.slug, monster: m.name, ...hit })
  }
  return out
}

function magick(args: string[]): string {
  return execFileSync('magick', args, { encoding: 'utf8' })
}

function thumbnail(src: string, dest: string, size = TARGET_SIZE) {
  const [w = 0, h = 0] = magick([src, '-trim', '+repage', '-format', '%w %h', 'info:'])
    .trim()
    .split(' ')
    .map(Number)
  const tall = h > w * TALL
  const side = tall ? Math.max(w, Math.round(h * TALL_KEEP)) : Math.max(w, h)
  const inner = size - 2 * Math.round(size * MARGIN)
  magick([
    '-size',
    `${size}x${size}`,
    BACKGROUND,
    '(',
    src,
    '-trim',
    '+repage',
    '-background',
    'none',
    '-gravity',
    tall ? 'north' : 'center',
    '-extent',
    `${side}x${side}`,
    '-resize',
    `${inner}x${inner}`,
    ')',
    '-gravity',
    tall ? 'south' : 'center',
    '-composite',
    '-quality',
    String(WEBP_QUALITY),
    dest,
  ])
}

function creditsMarkdown(matches: Match[]): string {
  const rows = matches.map(
    (m) => `| ${m.monster} | \`${m.slug}.webp\` | ${m.art} | \`${m.file}\` |`,
  )
  return [
    '# Monster portraits',
    '',
    `The portraits listed here are from the [${CREDIT.work}](${CREDIT.url}) by ${CREDIT.author}, licensed under [${CREDIT.license}](${CREDIT.licenseUrl}). Each was cropped to the creature, set on a parchment background and resized to 256×256 WebP (\`npm run monsters:art\`); these thumbnails are shared under the same licence.`,
    '',
    'They belong to the monsters converted from the Cairn RPG bestiary. Every other portrait in this folder is the app’s own, made by `npm run monsters:portraits`.',
    '',
    '| Monster | File | Illustration | Source file |',
    '| ------- | ---- | ------------ | ----------- |',
    ...rows,
    '',
  ].join('\n')
}

function main() {
  const i = process.argv.indexOf('--dir')
  const dir = i === -1 ? DEFAULT_DIR : process.argv[i + 1]!
  if (!existsSync(dir)) {
    console.error(`No illustrations in ${dir}. Download the pack from ${CREDIT.url} first.`)
    process.exit(1)
  }
  const monsters = CAIRN_BESTIARY.flatMap((f) => f.monsters)
  const matches = matchArt(readdirSync(dir), monsters)
  for (const m of matches) console.log(`${m.monster} ← ${m.art}`)
  console.log(`${matches.length} of ${monsters.length} monsters matched.`)
  const missing = monsters.filter((m) => !matches.some((x) => x.slug === m.slug))
  if (missing.length) {
    console.error(`No illustration for: ${missing.map((m) => m.name).join(', ')}`)
    process.exit(1)
  }
  if (process.argv.includes('--dry')) return

  // Every credited portrait gets its enlarged copy too, so `largePortrait` never points at a
  // missing or stale file.
  mkdirSync(join(OUTPUT_DIR, 'large'), { recursive: true })
  for (const m of matches) {
    thumbnail(join(dir, m.file), join(OUTPUT_DIR, `${m.slug}.webp`))
    thumbnail(join(dir, m.file), join(OUTPUT_DIR, 'large', `${m.slug}.webp`), LARGE_SIZE)
  }
  const portraits = Object.fromEntries(matches.map((m) => [`/monsters/${m.slug}.webp`, m.art]))
  const creditsFile = join(OUTPUT_DIR, 'credits.json')
  const { images = {} } = existsSync(creditsFile)
    ? JSON.parse(readFileSync(creditsFile, 'utf8'))
    : {}
  const credits = { credit: CREDIT, portraits, images }
  writeFileSync(creditsFile, `${JSON.stringify(credits, null, 2)}\n`)
  const mdFile = join(OUTPUT_DIR, 'CREDITS.md')
  const md = existsSync(mdFile) ? readFileSync(mdFile, 'utf8') : ''
  const commons = md.indexOf('## Wikimedia Commons images')
  const tail = commons === -1 ? '' : `\n${md.slice(commons)}`
  writeFileSync(mdFile, creditsMarkdown(matches) + tail)
}

if (process.argv[1]?.endsWith('monster-art.ts')) main()
