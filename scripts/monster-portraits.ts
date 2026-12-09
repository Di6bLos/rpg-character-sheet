// Generates a square painted portrait for every Nimble GM's Guide monster
// (`data/nimble/bestiary.ts`) with Gemini, saved as 256×256 WebP thumbnails in
// `public/monsters/<slug>.webp`, plus `public/monsters/manifest.json` (name → path).
// The portraits are new images made from each monster's name and stat block; the
// books' own art is never used, so don't put it in `style-refs/` either.
//
//   npm run monsters:portraits   # GEMINI_API_KEY from the environment or .env.local
//   npm run monsters:portraits -- --only "goblin"   # names containing "goblin"
//   npm run monsters:portraits -- --force           # redo existing files
//   npm run monsters:portraits -- --slugs roc,worg  # redo just these files
//
// Existing files are skipped, so a run that stops can be started again. Optional
// style references: up to 4 .png/.jpg/.webp images in `style-refs/` at the repo root.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { GoogleGenAI, type Part } from '@google/genai'
import sharp, { type OutputInfo } from 'sharp'
import { BESTIARY, type BestiaryMonster } from '../data/nimble/bestiary'

const ROOT = join(import.meta.dirname, '..')
const OUTPUT_DIR = join(ROOT, 'public', 'monsters')
const STYLE_REF_DIR = join(ROOT, 'style-refs')
const MODEL = 'gemini-2.5-flash-image'
const TARGET_SIZE = 256
const WEBP_QUALITY = 85
const DELAY_MS = Number(process.env.DELAY_MS ?? 2500)
const MAX_TRIES = 3

const FALLBACK_STYLE =
  'Painterly digital fantasy illustration in the style of a tabletop RPG bestiary: ' +
  'visible textured brushstrokes, rich colour, dramatic atmospheric rim lighting, ' +
  'a soft painterly background that falls away behind the subject, detailed face and materials.'

const REF_STYLE =
  'Match the painterly digital fantasy brushwork, textured strokes, palette handling and ' +
  'atmospheric lighting of the attached style reference images. Copy only their style: ' +
  'never their subjects, characters, composition or any text in them.'

export interface Target {
  monster: BestiaryMonster
  family: string
  file: string
  path: string
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i === -1 ? undefined : process.argv[i + 1]
}

/** "nimble-gmg-krogg-goblin-king" → "krogg-goblin-king". */
const fileSlug = (m: BestiaryMonster) => m.slug.replace(/^nimble-gmg-/, '')

function loadStyleReferences(): Part[] {
  if (!existsSync(STYLE_REF_DIR)) return []
  return readdirSync(STYLE_REF_DIR)
    .filter((f) => /\.(png|jpe?g|webp)$/i.test(f))
    .sort()
    .slice(0, 4)
    .map((f) => {
      const ext = extname(f).toLowerCase()
      const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg'
      return {
        inlineData: { mimeType, data: readFileSync(join(STYLE_REF_DIR, f)).toString('base64') },
      }
    })
}

/** Open-licensed art from `npm run monsters:art`, by file slug. */
function creditedSlugs(): string[] {
  const file = join(OUTPUT_DIR, 'credits.json')
  if (!existsSync(file)) return []
  const { portraits } = JSON.parse(readFileSync(file, 'utf8')) as {
    portraits: Record<string, string>
  }
  return Object.keys(portraits).map((p) => p.replace(/^\/monsters\/|\.webp$/g, ''))
}

/** Portraits supplied by hand or by `npm run monsters:art`: never regenerated, not even with --force. */
const PINNED = new Set(['azriel-lord-of-pain-flame', ...creditedSlugs()])

/**
 * What the classic creatures look like, for those the model gets wrong from the name alone.
 * Keyed by file slug; a key ending in "*" matches every slug starting with it.
 */
const LOOKS: Record<string, string> = {
  'roc*':
    'a gargantuan bird of prey like a colossal eagle, shown whole: huge outspread feathered wings, hooked beak, enormous talons; no armor, no clothing',
  'basilisk*':
    'a low, heavy reptile on eight thick clawed legs, crystalline spines along its back, mighty jaws and glowing petrifying eyes; a beast on all eights, never a humanoid, no armor or weapons',
  'glabrezu*':
    'a towering muscular demon with a dog-like head full of fangs, goat horns, four arms: an upper pair ending in huge crab-like pincers and a smaller pair of clawed humanoid hands from its chest; no armor',
  'worg*':
    'a huge evil wolf on four legs, larger than a horse, shaggy dark fur, glowing red eyes and a cruel snarl; a quadruped beast, never standing upright like a werewolf',
  'umber-hulk*':
    'a hulking bipedal insectoid with a blocky beetle-like head, ivory mandibles, two large compound eyes and two smaller eyes between them, chitinous dark brown hide and huge digging claws; no horns, no armor',
  'ettercap*':
    'a lanky, hunched humanoid with long skinny limbs ending in hooked claws and a spider-like head with mandibles and clusters of small red eyes, strands of web around it; two legs, not a spider body',
  'gray-ooze*':
    'an amorphous puddle of slick grey slime rising in a glistening mound, no face, no limbs, no hands, only bubbling acidic ooze',
  'elder-ooze*':
    'a vast amorphous mass of translucent green-black slime filling the frame, half-dissolved bones floating inside it, no face, no limbs, no hands',
  'ochre-jelly*':
    'an amorphous glob of translucent ochre-yellow jelly creeping across stone, no face, no limbs, no hands',
  'black-pudding*': 'an amorphous heaving mass of glossy black sludge, no face, no limbs, no hands',
  'bulette*':
    'a huge plated burrowing predator shaped like a land shark crossed with an armadillo: a dorsal fin of plates, a wedge-shaped head with a gaping jaw, short powerful clawed legs, bursting from the earth',
  'kobold*':
    'a small reptilian kobold: scaly rust-red skin, a dog-like draconic snout, small horns, a long lizard tail, clawed hands; no big pointed goblin ears',
  'bugbear*':
    'a big hairy goblinoid covered in coarse brown fur, bear-like snout and nose, pointed ears, long arms',
  'krogg-goblin-king*':
    'a huge furious bugbear: a big goblinoid covered in coarse brown fur with a bear-like snout and pointed ears, wearing a crude crown, swinging a spiked maul',
  'troll*':
    'a tall, lanky, gangly troll with rubbery mottled green skin, a long hooked nose, wild dark hair, long arms ending in claws, hunched posture; no weapons',
  'giant-cobra*':
    'a giant cobra with its hood spread wide, coiled and rearing up to strike, scaled body; only a snake: no arms, no armor, no chains',
  'griffon*':
    'a griffon: the head, wings and taloned forelegs of a great eagle, the hindquarters and tail of a lion',
  'skeleton*':
    'an animated human skeleton archer with bare bones and glowing eye sockets, holding a bow',
  'mummy-lord*':
    'a regal undead mummy lord in gold-trimmed burial wrappings and an ancient crown, scarab beetles swarming around it',
  'mummy*': 'an undead mummy wrapped in rotting linen bandages',
  'ravager-of-the-lowlands*':
    "a manticore: a lion's body, a scowling humanlike face with a lion mane, bat-like wings and a tail ending in a cluster of spikes",
  'queen-aranya-broodmother*':
    'an enormous queen spider with a bloated egg-laden abdomen, long barbed legs, many glowing red eyes, tiny spiderlings swarming beneath her',
  'gnoll*': 'a hyena-headed humanoid with spotted fur',
  'cultist*': 'a hooded blood cultist with a curved sacrificial blade',
  'goblin-ratrider*':
    'a small green goblin with big pointed ears riding a giant snarling rat, stabbing with a dagger',
  'goblin*': 'a small green goblin with big pointed ears',
}

const lookFor = (slug: string) =>
  Object.entries(LOOKS).find(([k]) =>
    k.endsWith('*') ? slug.startsWith(k.slice(0, -1)) : slug === k,
  )?.[1]

/**
 * What the abilities show, as visual phrases read from the ability names only (their rules
 * text is about damage and saves, not looks). Names themselves never reach the prompt: the
 * model paints them as captions. The armor rating is left out too: it's a rules number, and
 * the model turns it into plate on beasts.
 */
const GEAR: [RegExp, string][] = [
  [/crossbow/i, 'a crossbow'],
  [/\bbow\b|arrow|shoot(?! web| spine)/i, 'a bow'],
  [/rapier|sword|blade|slice|slash|cleave/i, 'a blade'],
  [/whip/i, 'a whip'],
  [/club|maul|smash|bash|smack/i, 'a heavy club'],
  [/javelin|spear|impale/i, 'a spear'],
  [/stab|dagger/i, 'a dagger'],
  [/web/i, 'webs'],
  [/breath/i, 'a breath weapon'],
  [/lightning|shock|crackling/i, 'crackling lightning'],
  [/fire|flame|inferno|molten/i, 'fire'],
  [/rot|decay|sicken|poison|venom|acid/i, 'dripping venom or acid'],
  [/ray|gaze/i, 'glowing eyes'],
  [/summon|swarm|brood/i, 'small minions around it'],
]

function gearOf(m: BestiaryMonster): string[] {
  const text = m.actions.map((a) => a.n).join(' ')
  const found = GEAR.filter(([re]) => re.test(text)).map(([, g]) => g)
  return [...new Set(found)].slice(0, 3)
}

export function buildPrompt(t: Target, hasRefs: boolean): string {
  const m = t.monster
  const look = lookFor(t.file.replace(/\.webp$/, ''))
  const gear = gearOf(m)
  const cues = [
    look
      ? `Subject: ${look}.`
      : `Subject: a ${m.type ?? m.name.replace(/,.*/, '')}, a ${m.creatureType.toLowerCase()} monster.`,
    m.size ? `Size: ${m.size}.` : '',
    m.hp === null ? 'A lowly minion: scrappy and expendable-looking.' : '',
    gear.length && !look ? `It may show ${gear.join(', ')}.` : '',
  ]
  return [
    'Square character portrait of a monster for a fantasy tabletop RPG bestiary.',
    ...cues,
    hasRefs ? REF_STYLE : FALLBACK_STYLE,
    'Centered bust-to-three-quarter framing, the creature facing slightly toward the viewer, ' +
      'with a strong readable silhouette and high focal contrast so it reads clearly as a small ' +
      '256px thumbnail.',
    'Full-bleed painting: the painted scene fills the whole square edge to edge, with no border, ' +
      'frame, mat, vignette, white background or card layout.',
    'Absolutely no text of any kind: no words, letters, captions, titles, labels, runes that look ' +
      'like writing, watermarks, signatures or logos.',
  ]
    .filter(Boolean)
    .join(' ')
}

/** Share of each side cut past a frame, for rounded corners and edges the paint doesn't reach. */
const FRAME_INSET = 0.06

/**
 * The model sometimes paints a border, mat or card around the picture despite the prompt.
 * Trims edges of one flat colour, then cuts a little further in. Only a frame counts: flat
 * edges on all four sides, none more than 3× another (a dark painting can have one or two
 * flat sides, which aren't a frame).
 */
export async function unframe(img: Buffer): Promise<Buffer> {
  const { width = 0, height = 0 } = await sharp(img).metadata()
  let trimmed: { data: Buffer; info: OutputInfo }
  try {
    trimmed = await sharp(img).trim({ threshold: 30 }).toBuffer({ resolveWithObject: true })
  } catch {
    return img
  }
  const { width: w, height: h, trimOffsetLeft = 0, trimOffsetTop = 0 } = trimmed.info
  const left = -trimOffsetLeft
  const top = -trimOffsetTop
  const sides = [left, top, width - left - w, height - top - h]
  const least = Math.min(...sides)
  const most = Math.max(...sides)
  if (least < Math.max(2, width * 0.006) || most > least * 3) return img
  const dx = Math.round(w * FRAME_INSET)
  const dy = Math.round(h * FRAME_INSET)
  return sharp(trimmed.data)
    .extract({ left: dx, top: dy, width: w - 2 * dx, height: h - 2 * dy })
    .toBuffer()
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** The API's own message, without the JSON envelope and its quota details. */
function errorText(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err)
  try {
    const msg = (JSON.parse(raw) as { error?: { message?: string } }).error?.message
    return (msg ?? raw).split('\n')[0]!.slice(0, 200)
  } catch {
    return raw.slice(0, 200)
  }
}

/** A quota no retry will get past: the free tier has none for this model, or the day's is spent. */
const hardQuota = (err: unknown) =>
  /limit: 0|per day limit|PerDay/i.test(err instanceof Error ? err.message : String(err))

async function generate(ai: GoogleGenAI, contents: Part[]): Promise<Buffer | null> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await ai.models.generateContent({
        model: MODEL,
        contents,
        config: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '1:1' } },
      })
      const part = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)
      const data = part?.inlineData?.data
      if (data) return Buffer.from(data, 'base64')
      const why = res.candidates?.[0]?.finishReason ?? res.promptFeedback?.blockReason ?? 'unknown'
      console.warn(`  -> no image returned (${why})`)
      return null
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      const retryable = /429|RESOURCE_EXHAUSTED|500|503|UNAVAILABLE|fetch failed/i.test(msg)
      if (!retryable || hardQuota(err) || attempt >= MAX_TRIES) throw err
      const wait = DELAY_MS * 2 ** attempt
      console.warn(`  -> ${errorText(err)}; retrying in ${Math.round(wait / 1000)}s`)
      await sleep(wait)
    }
  }
}

/** Built from the files on disk, so it's right even after an interrupted run. */
function writeManifest(targets: Target[]) {
  const manifest: Record<string, string> = {}
  for (const t of targets) if (existsSync(t.path)) manifest[t.monster.name] = `/monsters/${t.file}`
  writeFileSync(join(OUTPUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  return Object.keys(manifest).length
}

async function main() {
  const envFile = join(ROOT, '.env.local')
  if (!process.env.GEMINI_API_KEY && existsSync(envFile)) process.loadEnvFile(envFile)
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) {
    console.error('Set GEMINI_API_KEY first.')
    process.exit(1)
  }
  const ai = new GoogleGenAI({ apiKey })
  const only = arg('--only')?.toLowerCase()
  const slugs = arg('--slugs')
    ?.split(',')
    .map((x) => x.trim())
    .filter(Boolean)
  const force = process.argv.includes('--force') || !!slugs

  mkdirSync(OUTPUT_DIR, { recursive: true })
  const styleParts = loadStyleReferences()
  console.log(`Loaded ${styleParts.length} style reference image(s).`)

  const all: Target[] = BESTIARY.flatMap((f) =>
    f.monsters.map((monster) => {
      const file = `${fileSlug(monster)}.webp`
      return { monster, family: f.name, file, path: join(OUTPUT_DIR, file) }
    }),
  )
  if (slugs) {
    const known = new Set(all.map((t) => t.file.replace(/\.webp$/, '')))
    const unknown = slugs.filter((x) => !known.has(x))
    if (unknown.length) {
      console.error(`Unknown slugs: ${unknown.join(', ')}`)
      process.exit(1)
    }
  }
  const todo = all.filter((t) => {
    const slug = t.file.replace(/\.webp$/, '')
    if (slugs && !slugs.includes(slug)) return false
    if (only && !t.monster.name.toLowerCase().includes(only)) return false
    if (PINNED.has(slug) && existsSync(t.path)) return false
    return force || !existsSync(t.path)
  })
  console.log(`${all.length} monsters, ${todo.length} to generate.`)

  let made = 0
  const failed: string[] = []
  for (const [i, t] of todo.entries()) {
    console.log(`[${i + 1}/${todo.length}] ${t.monster.name}`)
    try {
      const raw = await generate(ai, [
        ...styleParts,
        { text: buildPrompt(t, styleParts.length > 0) },
      ])
      if (raw) {
        await sharp(await unframe(raw))
          .resize(TARGET_SIZE, TARGET_SIZE, { fit: 'cover' })
          .webp({ quality: WEBP_QUALITY })
          .toFile(t.path)
        made++
        console.log(`  -> public/monsters/${t.file}`)
      } else failed.push(t.monster.name)
    } catch (err) {
      failed.push(t.monster.name)
      console.error(`  -> failed: ${errorText(err)}`)
      if (hardQuota(err)) {
        console.error(
          'Stopping: this key has no image quota left (the free tier has none for this model; ' +
            'enable billing on its Google AI Studio project).',
        )
        break
      }
    }
    if (i < todo.length - 1) await sleep(DELAY_MS)
  }

  const listed = writeManifest(all)
  console.log(`Made ${made}; manifest lists ${listed} of ${all.length}.`)
  if (failed.length) console.log(`Failed (run again to retry): ${failed.join(', ')}`)
}

if (process.argv[1]?.endsWith('monster-portraits.ts'))
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
