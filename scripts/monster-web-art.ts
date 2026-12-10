// Portraits for 5e and PF2e pool monsters from open-licensed web art, picked by hand in
// `data/monsterWebArt.json`: Wikimedia Commons (public domain, CC0, CC BY, CC BY-SA) and Pixabay
// (Pixabay Content License). `images` lists each picked image with its credit, `monsters` maps a
// pool monster's slug to one of them. Downloads each original once into the gitignored
// `.local/art/commons/files/`, crops it to the creature
// (`crop`: x, y, width, height as fractions of the original; the whole image when absent) and
// writes a 256×256 WebP to `public/monsters/<file>.webp` and a 768×768 one to
// `public/monsters/large/<file>.webp`, then lists each image's own credit in
// `public/monsters/credits.json` (`images`) and `public/monsters/CREDITS.md`.
// `data/bestiaryPortraits.ts` reads `monsters`; variants share one file. A crop of a CC BY-SA
// image stays CC BY-SA. After changing picks, run this, then `npm run seed:bestiary:portraits`.
//
//   npm run monsters:web-art          # needs ImageMagick (`magick`) on the PATH

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import picks from '../data/monsterWebArt.json'

const ROOT = join(import.meta.dirname, '..')
const OUTPUT_DIR = join(ROOT, 'public', 'monsters')
const CACHE_DIR = join(ROOT, '.local', 'art', 'commons', 'files')
const SMALL = 256
const LARGE = 768
const WEBP_QUALITY = 85
const LARGE_QUALITY = 72
/** Share of the square left empty around a cut-out subject. */
const MARGIN = 0.06
const USER_AGENT =
  'LanternMonsterArt/1.0 (portraits for a tabletop RPG app; https://github.com/Di6bLos/rpg-character-sheet)'
const SECTION = '## Wikimedia Commons images'

export interface WebArtPick {
  file: string
  source: 'Wikimedia Commons' | 'Pixabay'
  candidate?: string
  title: string
  artist: string
  licence: string
  licenceUrl: string
  pageUrl: string
  sourceFileUrl: string
  crop?: [x: number, y: number, width: number, height: number]
}

export const WEB_ART: WebArtPick[] = picks.images as WebArtPick[]
export const WEB_ART_MONSTERS: Record<string, string> = picks.monsters

export const webArtPath = (file: string) => `/monsters/${file}.webp`

async function download(pick: WebArtPick): Promise<string> {
  const ext = pick.sourceFileUrl.split('?')[0]!.split('.').pop()!.toLowerCase()
  const dest = join(CACHE_DIR, `${pick.file}.${ext}`)
  if (existsSync(dest)) return dest
  const res = await fetch(pick.sourceFileUrl, { headers: { 'User-Agent': USER_AGENT } })
  if (!res.ok) throw new Error(`${res.status} ${pick.sourceFileUrl}`)
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()))
  await new Promise((r) => setTimeout(r, 1000))
  return dest
}

function magick(args: string[]): string {
  return execFileSync('magick', args, { encoding: 'utf8' })
}

const corner = (at: string) => {
  const p = `p{${at}}`
  return `%[fx:${p}.a<0.1||(${p}.r>0.9&&${p}.g>0.9&&${p}.b>0.9)]`
}

/** True when every corner is transparent or near-white: a cut-out subject, fitted whole on white. */
function plainBackground(src: string, region: string): boolean {
  const corners = magick([
    `${src}[0]`,
    '-crop',
    region,
    '+repage',
    '-alpha',
    'on',
    '-format',
    ['0,0', 'w-1,0', '0,h-1', 'w-1,h-1'].map(corner).join(' '),
    'info:',
  ])
  return corners
    .trim()
    .split(/\s+/)
    .every((c) => c === '1')
}

function render(src: string, pick: WebArtPick, size: number, quality: number, dest: string) {
  const [w = 0, h = 0] = magick([`${src}[0]`, '-format', '%w %h', 'info:'])
    .trim()
    .split(' ')
    .map(Number)
  const [x, y, cw, ch] = pick.crop ?? [0, 0, 1, 1]
  const region = `${Math.round(cw * w)}x${Math.round(ch * h)}+${Math.round(x * w)}+${Math.round(y * h)}`
  const inner = size - 2 * Math.round(size * MARGIN)
  const fit = plainBackground(src, region)
    ? [
        '-background',
        'white',
        '-alpha',
        'remove',
        '-fuzz',
        '8%',
        '-trim',
        '+repage',
        '-resize',
        `${inner}x${inner}`,
        '-gravity',
        'center',
        '-extent',
        `${size}x${size}`,
      ]
    : ['-resize', `${size}x${size}^`, '-gravity', 'center', '-extent', `${size}x${size}`]
  magick([
    `${src}[0]`,
    '-auto-orient',
    '-colorspace',
    'sRGB',
    '-crop',
    region,
    '+repage',
    ...fit,
    '-strip',
    '-quality',
    String(quality),
    dest,
  ])
}

function creditsSection(): string {
  const rows = WEB_ART.map(
    (p) =>
      `| \`${p.file}.webp\` | [${p.title.replace(/\|/g, '\\|')}](${p.pageUrl}) | ${p.artist.replace(/\|/g, '\\|')} | [${p.licence}](${p.licenceUrl || p.pageUrl}) | ${p.source} |`,
  )
  return [
    SECTION,
    '',
    'The `web-*.webp` portraits (and their `large/` copies) are cropped and resized from images on Wikimedia Commons and Pixabay (`npm run monsters:web-art`, picks in `data/monsterWebArt.json`). Public-domain images stay public domain; a crop of a CC BY or CC BY-SA image keeps its licence and credit (CC BY-SA crops are shared under CC BY-SA). Pixabay images are used under the Pixabay Content License, which needs no credit; they are credited anyway.',
    '',
    '| File | Image | Artist | Licence | Source |',
    '| ---- | ----- | ------ | ------- | ------ |',
    ...rows,
    '',
  ].join('\n')
}

async function main() {
  mkdirSync(CACHE_DIR, { recursive: true })
  mkdirSync(join(OUTPUT_DIR, 'large'), { recursive: true })
  const used = new Set(Object.values(WEB_ART_MONSTERS))
  const unused = WEB_ART.filter((p) => !used.has(p.file)).map((p) => p.file)
  if (unused.length) console.warn(`Not used by any monster: ${unused.join(', ')}`)
  const unknown = [...used].filter((f) => !WEB_ART.some((p) => p.file === f))
  if (unknown.length)
    throw new Error(`Monsters point at images not in \`images\`: ${unknown.join(', ')}`)
  for (const pick of WEB_ART) {
    const src = await download(pick)
    render(src, pick, SMALL, WEBP_QUALITY, join(OUTPUT_DIR, `${pick.file}.webp`))
    render(src, pick, LARGE, LARGE_QUALITY, join(OUTPUT_DIR, 'large', `${pick.file}.webp`))
    console.log(`${pick.file} ← ${pick.title}`)
  }

  const creditsFile = join(OUTPUT_DIR, 'credits.json')
  const credits = JSON.parse(readFileSync(creditsFile, 'utf8'))
  credits.images = Object.fromEntries(
    WEB_ART.map((p) => [
      webArtPath(p.file),
      {
        title: p.title,
        artist: p.artist,
        license: p.licence,
        licenseUrl: p.licenceUrl,
        url: p.pageUrl,
        source: p.source,
      },
    ]),
  )
  writeFileSync(creditsFile, `${JSON.stringify(credits, null, 2)}\n`)

  const mdFile = join(OUTPUT_DIR, 'CREDITS.md')
  const md = readFileSync(mdFile, 'utf8')
  const head = md.includes(SECTION) ? md.slice(0, md.indexOf(SECTION)) : `${md.trimEnd()}\n\n`
  writeFileSync(mdFile, head + creditsSection())
}

if (process.argv[1]?.endsWith('monster-web-art.ts')) await main()
