# Lantern Repository Instructions

## Stack and entry points

- Nuxt 3 SPA (`ssr: false`), Vue 3 Composition API, TypeScript, Pinia, and Supabase.
- The app uses custom SCSS and CSS variables, not a component library.
- `nuxt.config.ts` defines runtime configuration, SPA settings, and Nuxt auto-import behavior.
- `pages/` contains routes; `components/` contains reusable UI; `composables/` and `utils/`
  hold shared state and rules logic; `stores/` contains Pinia state; `types/` contains
  database and sheet models.
- `assets/styles/main.scss` contains shared classes. Theme tokens live in
  `assets/styles/_themes.scss` and `utils/themes.ts`.
- `supabase/migrations/` owns the database schema, RLS policies, RPCs, and storage setup.
  Edge Functions live in `supabase/functions/`.

## Setup and commands

Requires Node.js `^20.19.0 || >=22.12.0`; use Node 22.18.0 when needed.

```bash
npm install
npm run dev          # Hosted/local Supabase values from .env.local at :3000
npm run dev:local    # Supabase stack, seed accounts, app at :3100
npm run dev:seed     # Re-seed local test data
npm run build
npm run generate
npm run preview
npm run type-check
npm run lint         # Oxlint, then ESLint; both modify files with --fix
npm run format
npm run test         # Vitest suite
```

Run one test file:

```bash
npx vitest run tests/nimblePlay.test.ts
```

Run one test by name:

```bash
npx vitest run tests/nimblePlay.test.ts -t "damage"
```

Vitest configuration and alias setup are in `vitest.config.ts`; tests are under `tests/**/*.test.ts`.
For hosted development, copy `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` into `.env.local`.

## Architecture

### Character systems

Three systems share a sheet shell and JSON model but have separate rules engines:

- Nimble: `utils/nimbleBuild.ts`, `utils/nimblePlay.ts`, `data/nimble/`, and
  `components/nimble/`.
- Pathfinder 2e: `utils/pf2eBuild.ts`, `utils/pf2ePlay.ts`, `data/pf2e/`, and
  `components/pf2e/`.
- D&D 5e: `utils/dnd5eBuild.ts`, `utils/dnd5eLevelUp.ts`, `utils/dnd5ePlay.ts`,
  `data/dnd5e/`, and `components/dnd5e/`.

`types/sheets.ts` is the system-specific JSON contract stored in `characters.sheet`.
Sheet-specific pages dispatch to `components/sheet/NimbleSheet.vue`,
`components/sheet/Pf2eSheet.vue`, or `components/sheet/Dnd5eSheet.vue`.
Builder and level-up logic must stay separate from Vue components: put pure rules decisions in
`utils/` and cover them with Vitest tests.

Data-driven 5e/PF2e/Nimble records are loaded through their system-specific loaders or build
utilities. Changes to generated data, source parsing, or licensing-sensitive rule text require
running the corresponding generator or data integrity test; do not manually edit generated JSON
unless the task specifically concerns the generator.

### Sheet editing and persistence

`composables/useSheetEditor.ts` owns the character working copy, debounced autosave, and save
deduplication. Its JSON comparison intentionally skips writes when the database already contains
the same data.

- Mutate `editor.draft`; the deep watcher marks and autosaves it.
- Use `saveNow()` for a change that must persist immediately.
- Read sheet state with `useSheet()`; do not create a second editor for a sheet.
- Board and sheet views share the live editor rather than maintaining duplicate turn or HP state.
- HP, conditions, rests, turn economy, and level changes belong in the system rules utilities,
  not in presentation components.

Supabase access normally goes through `lib/supabase.ts`, Pinia stores, or a composable. RLS
policies and RPCs in `supabase/migrations/` are part of the feature behavior; do not weaken
authorization in the client to compensate for a server restriction.

### Campaign board

`components/battle/View.vue` chooses the phone, tablet, or desktop battle frame. It mounts a
single `HeroScope`/`HeroEditor` so the seated hero's sheet state is shared across board columns.
The initiative strip, party views, GM controls, and sheet panels consume separate system-specific
composables but share board layout and live campaign state.

Live changes use Supabase realtime and the campaign broadcast channel. Do not add direct polling
when an existing `useBattleLive*`, `useHeroHpChanges`, or `useHeroConditionChanges` mechanism
applies.

## Rules data conventions

- Game data is committed code in `data/nimble/`, `data/pf2e/`, and `data/dnd5e/`; source PDFs and
  downloaded source caches belong under gitignored `.local/`.
- PF2e data is generated from AoN/ORC data and must remain setting-neutral under the repository's
  licensing rules.
- 5e source data and authored mechanics are tracked in `data/dnd5e/`; SRD and non-SRD behavior
  must remain distinguishable through the existing types and source metadata.
- Keep citations, source names, and licensed summaries with the data or generator when changing
  rules text. Do not copy third-party art or copy out-of-scope rules text.
- Pure rules parsers and engines have tests in `tests/`; when an existing rules parser matches
  a text pattern, extend the existing pattern and allowlist rather than replacing it with ad hoc
  component logic.

## Component conventions

- Use `<script setup lang="ts">` in Vue components.
- Use Nuxt auto-imports for stores/composables, but ambiguous exports are deliberately removed
  by `scripts/lib/autoImports.ts`. Import system-specific names such as `takeDamage`, `heal`,
  `conditionMods`, or `proficiency` explicitly from their utility file when the name exists in
  multiple systems.
- Preserve Nuxt folder-prefix auto-registration for components, such as
  `components/ui/Dialog.vue` becoming `<UiDialog>`.
- `UiDialog` is a native dialog, `UiFold` is the shared fold control, and `UiTooltip`/`UiHelp`
  are the shared tooltip and heading-help patterns.
- Theme all UI through `assets/styles/_themes.scss`, CSS variables, and `.panel`/shared classes.
  Inside `.panel`, do not reset `--page-*` outside its remapping; Cursed parchment depends on
  nested text using `--panel-*` values.
- Use the design reference under `design/` for screen structure and exact visual states, but treat
  Vue components as the source of behavior. Do not edit `.dc.html` captures manually.

## Testing and verification

- Add or update focused Vitest coverage when changing pure rules, persistence behavior,
  level-up/build behavior, or board mechanics.
- Run the smallest relevant test file first, then `npm run type-check` or `npm run lint` for the
  affected change. Run `npm run test` when the change crosses shared rules or data boundaries.
- Test single files with `npx vitest run tests/<name>.test.ts`.
- After a feature or UI change, smoke-test the local app with `npm run dev:local`, using
  `admin@test.local`, `gm@test.local`, or `player@test.local` as appropriate.
- For major layout, new page, or new component work, use the UI/UX review workflow after the
  implementation. Minor fixes do not require a separate UI review.

## Branches and features

- Before repository updates, start a new branch from an up-to-date `stage`:
  `git checkout stage && git pull && git checkout -b <type>/<short-name>`.
- Never commit directly to `stage` or `main`; pull requests target `stage`.
- Record completed changes and update relevant pending items in `CHANGELOG.md`.
- Follow `.github/commit-instructions.md`: 50-character titles, 72-character body lines, and a
  `TAG: ` commit prefix.
