---
name: monster-portraits
description: Generate, quality-check and fix the painted monster portraits in public/monsters for Lantern's bestiary (Gemini via `npm run monsters:portraits`). Use when monsters were added to data/nimble/bestiary.ts and need portraits, when a portrait looks wrong (missing limbs, wrong creature, text, a frame), when swapping in a hand-supplied portrait, or for "do portraits for the new monsters".
---

# Monster portraits

The generator is `scripts/monster-portraits.ts` (`npm run monsters:portraits`). It paints a
256×256 WebP per monster in `data/nimble/bestiary.ts` into `public/monsters/<slug>.webp`
(the slug without `nimble-gmg-`) and rewrites `public/monsters/manifest.json` (name → path)
from the files on disk. Read the script's header for its flags. QC rules are in
`references/qc-checklist.md`.

Every image costs money. Before any call: know exactly how many images will be made, and say
it. Ask the user before making more than they asked for.

Use a scratch folder for backups and sheets (below, `$Q`: a new folder in the session
scratchpad). Run `nvm use 22.18.0` first.

## 1. Check the setup

- `GEMINI_API_KEY` comes from the shell or `.env.local`. A free-tier key has **no** image
  quota for `gemini-2.5-flash-image` ("limit: 0"): the script stops and says so; the user
  must turn on billing in Google AI Studio. Don't retry.
- Look at the script's `LOOKS`, `PINNED` and `GEAR` tables so you know the current state.

## 2. Find what needs a portrait

```bash
npx tsx .claude/skills/monster-portraits/scripts/missing.mjs
```

That lists the slugs with no file. For each new monster read its entry (name, `type`,
`creatureType`, size, abilities). For a classic creature the model may get wrong from the
name (anything not a plain humanoid), add a `LOOKS` entry **before** generating: a short
visual description, the parts that must show ("shown whole: wings, talons"), and what to
avoid ("no armor", "never standing upright"). A key ending in `*` matches by prefix, and the
first match wins, so a specific key (`goblin-ratrider*`) goes before a general one (`goblin*`).
Look up how the creature looks first (web search) if you aren't sure.

## 3. Generate

```bash
npm run monsters:portraits -- --slugs <slug,slug,…>
```

**Read the first lines before letting it run:** `N monsters, M to generate.` M must equal
the number you meant. If it doesn't, stop it at once (`--force` with no `--slugs` redoes
everything; a filter bug once remade all 89 portraits). For one new monster, generate it
alone first and look at it before doing the rest.

Run it in the background and wait for `Made …`; about 10 s an image plus `DELAY_MS`
(2.5 s). Failures are listed at the end; running the same command again retries them.

## 4. Review

```bash
node .claude/skills/monster-portraits/scripts/contact-sheet.mjs $Q/review <slug,slug,…>
```

Read every sheet image and go through `references/qc-checklist.md` for each portrait:
text, frames, anatomy, wrong creature, armor on beasts, limbs on oozes, families that look
alike. Check classic creatures against what the web says they look like; Nimble originals
against their stat block. Report what you flagged and why before redoing anything (step 5
costs money; with "redo all flagged" already given, go ahead).

## 5. Fix

1. **Back up first:** copy the files you'll replace to `$Q/before/`. Contact sheets are a
   backup too: each tile is the exact 256px image (crop it out with sharp `extract`).
2. Fix the cause in the script, not just the image: a `LOOKS` entry for a wrong creature or
   anatomy; never put ability names or the armor rating back into the prompt (they came out
   as captions and as plate armor on beasts).
3. Redo just those: `npm run monsters:portraits -- --slugs <flagged>` (check M again).
4. Compare: `node .claude/skills/monster-portraits/scripts/compare.mjs $Q/before $Q/compare <flagged>`
   and read the pairs. Loop on what's still wrong, smaller each time.

**Frames:** `unframe` in the script trims a border found on all four sides, then cuts 6%
more for rounded corners. For an image already on disk, run the same function over it
(import `unframe` from the script in a tsx `.mts` file, then resize to 256 cover). For
paint that misses only one corner, crop by hand:

```bash
node -e "require('sharp')('public/monsters/<slug>.webp').extract({left:8,top:0,width:212,height:212}).resize(256,256).webp({quality:85}).toFile('$Q/<slug>.webp')"
```

then look at it and copy it over the original.

## 6. A portrait the user supplies

Resize it with sharp (`resize(256, 256, { fit: 'cover' })`, `webp({ quality: 85 })`) to
`public/monsters/<slug>.webp`, and add the slug to `PINNED` in the script so no run, not even
`--force`, replaces it.

## 7. Put them in the app

The app shows a portrait wherever an NPC image shows (stat blocks, initiative tokens,
encounter cards, the NPC lists and the journal) from `image_path`: a path starting with `/`
is a static file, served as is (`npcImageUrl` in `composables/useJournal.ts`). The pool's
official rows get it from the seed, campaigns copy it from the pool, tokens from the copy.

- **New monsters:** run `npm run seed:bestiary` _after_ their portraits exist (it writes
  `image_path` only for files on disk, `bestiaryRows(…, hasPortrait)`), then apply the new
  migration. A rerun keeps an image already set when a portrait is missing.
- **A portrait added for a monster already in the pool** (made before its file existed):
  campaigns may already hold copies without it. Write a backfill migration like
  `supabase/migrations/20261209063320_bestiary_portraits.sql` (pool row, then
  `campaign_npcs`, `combatants`, `journal_entries`, each only where the image is null).
- **A regenerated portrait** keeps its path, so nothing else changes (browsers may cache the
  old file for a while).
- Migrations go to the local stack first (`npx supabase migration up --local`); ask before
  applying to the hosted project.

## 8. Finish

- `public/monsters/manifest.json` lists every portrait (the script rewrites it; check the count).
- Note the change in `CHANGELOG.md` (new monsters' portraits, script changes).
- Don't commit images unless the user asks. Never put the books' art in `style-refs/` or use it
  as a reference.
- Tell the user what was made, what was fixed and how, what you'd still look at, and how many
  images were spent.
