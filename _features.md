# Lantern overhaul — features & task list

Design reference: `design/README.md`. Check tasks off as they land.

## Phase 1 · Foundation

- [x] Remove Vuetify, Netlify config and the old pages/components
- [x] Theme system: Classic, Gothic, Eldritch, Cursed + accent colour (`assets/styles/_themes.scss`, `utils/themes.ts`)
- [x] Top-nav layout for players, side-nav layout for admin, auth layout
- [x] Login and signup (with unique username)
- [x] Settings: theme, accent presets, custom colour, notifications, live preview
- [x] Database schema with row-level security (`supabase/migrations/`)
- [x] Apply the migration to the hosted Supabase project and create the admin account
- [x] Vercel project, environment variables and first deploy

## Phase 2 · Characters

- [x] Five character slots, new character by system
- [x] D&D 5e sheet in Nimble's layout for every theme, with its play engine: turn tracker and action economy, attacks with masteries, spells with slots, upcasting and Concentration, features with uses, death saves, rests, conditions and Exhaustion
- [x] Pathfinder 2e sheet (ranks, shield, hero points, conditions, MAP strikes, focus, Bulk)
- [x] Nimble sheet (saves adv/dis, wounds, action tracker, class resource dice, heroic reactions)
- [x] Dice rollers per system, HP trackers, portrait upload, autosave
- [x] "Edit sheet" form for every stored value
- [x] Level-up dialog (system-aware; level and stats commit together)
- [x] 5e (2024) hero builder from data (class first, Custom background) and data-driven level-up with Reconfigure

## Phase 3 · Campaigns

- [x] Create a campaign (creator is GM), invite by email/username or link, accept/decline
- [x] Restricted state when campaign creation is turned off
- [x] Limit of 3 campaigns per creator (DB trigger + disabled form with notice)
- [x] Campaign board: pin maps/images, zoom, GM hide/reveal, player-view preview
- [x] Campaign journal: entries, attachments, party or private visibility, filters
- [x] GM console: initiative tracker, party and secret messages, roster, next session
- [x] Dashboard: messages, current campaign, library panel, invite banner
- [x] Live updates for messages, board and journal

## Phase 4 · Library & admin

- [x] Library: upload, system and category tags, filters, search, PDF viewer
- [x] Library Rules tab: basic rules by topic for Nimble and Pathfinder 2e (5e coming soon), system picker, search, deep links
- [x] Library Spells tab: searchable, sortable spell table for Nimble and Pathfinder 2e (filters, phone cards, spell modal, shareable links)
- [x] Library Classes tab: searchable class index (says what matched); a class opens in a modal with a jump nav, its advancement table, features, subclasses and spell slots; `class=` links
- [x] Report a file (library, board, journal attachment)
- [x] Admin: users table, roles, permission switches, restriction reason, moderation history, suspend
- [x] Admin: reports queue (dismiss, remove, remove + restrict), campaigns and documents lists

## Follow-ups (after first deploy)

- [x] Move the Nimble Core Rules and Heroes PDFs into the new library; delete the old `documents` bucket
- [x] Delete campaign (GM console, typed-name confirmation; also removes uploaded files)
- [x] Settings only in the avatar menu, not the top nav
- [x] Copilot review fixes on PR #6 (reports derived server-side, autosave race, portraits, session reset, PDF dialog, crits, usernames)
- [x] Apply `20261109000200_harden_reports_and_handles.sql` to the hosted database

## Phase 5 · Wrap-up

- [x] UI/UX review pass on every screen (run `ui-ux-reviewer`) and fixes
- [ ] Responsive and accessibility pass at phone width
- [x] Supabase security advisors on the hosted project
- [x] Production deploy on Vercel

## Phase 6 · Nimble heroes

- [x] Source PDFs in `.local/` (gitignored); class portraits are original SVG sigils (license forbids book art)
- [x] Typed rules data in `data/nimble/` (classes + subclasses levels 1–20, ancestries, backgrounds)
- [x] Sheet model: class/subclass/ancestry/background slugs, recorded choices, ability level
- [x] `utils/nimbleBuild.ts` (level 1 build, level plan, apply level) with tests
- [x] Hero creation flow `/characters/new/nimble` (hero → ancestry → background → stats → name & review)
- [x] Data-driven Nimble level-up (new abilities, subclass and ability choices, stat increases)
- [x] Class sigil as portrait fallback; abilities grouped by level; Spells panel with mana; Change subclass (story subclasses)
- [x] UI/UX review of creation and level-up (fixed: choice layout collision, save of rebuilt arrays, off-screen validation, detail panel scroll, solid action bar, stepper, locked backgrounds)

### Phase 6.1 · Nimble feedback

- [x] Max HP gained on level-up is editable (for rolls made at the table)
- [x] KEY in rules text shows the hero's number (higher Key Stat), highlighted
- [x] Opening a spell closes the other open spell
- [x] Changing subclass removes everything the old one granted (abilities, picks, spells, schools, bonuses); the Reaver's Bonescythe is a spell
- [x] Level only goes up through Level up; lowering it warns, then undoes the higher levels (level history snapshots)

### Phase 6.2 · Nimble sheet redesign (`design/screens/NimbleSheet.dc.html`)

- [x] Sheet model: temp HP, dying, Hit Dice used, temp mana, concentration, conditions, reactions used, Rushed Attacks, use counters, coins (gp/sp, migrated from the gold text), languages, height & weight
- [x] `utils/nimblePlay.ts` with tests: damage and dying, healing, mana, Catch Breath / Make Camp, Safe Rest, new turn, inventory slots
- [x] Class resource panels from class data (Rage, Combat Dice, Judgment Dice, Bursts of Speed, Thrill of the Hunt, Sneak Attack, Pilfered Power), counted by hand
- [x] Vitals: temp HP, dying and dead alerts, Wounds, Hit Dice rests, Save DC, Safe Rest (confirmed)
- [x] Mana panel with pips and temporary mana; Concentration
- [x] Attacks with Rushed Attack disadvantage; action tracker (1 action while Dying); reactions once per round
- [x] Ability cards with use counters (refilled on a Safe Rest)
- [x] Spell cards: cast spends actions and mana (or Pilfered Power), upcast, starts Concentration
- [x] Conditions (Bloodied, Dying and Wounded are automatic)
- [x] Inventory slots (10 + STR), quantity steppers, add item, coins
- [x] KEY stats marked on the stat tiles; size, height & weight and languages in the identity block
- [x] Feedback: basic turn actions removed; Actions lists only abilities with an action or limited uses; spells and abilities are toggle cards (one open at a time); spells in two columns; All abilities shows full descriptions
- [x] Feedback: Actions lists only abilities with limited uses (per turn/round, encounter, day/Safe Rest, or a pool), counted from their rules text (`abilityCounters`); "Track uses" removed from All abilities; "New encounter" refills per-encounter uses; pools (Lay on Hands) spend an amount

### Phase 6.3 - Updates

- [x] Journal entries and messages send a notification the player sees on every screen (`stores/notifications.ts`, `UiNotifications`; follows the Notifications settings)
- [x] Messages and journal entries show the character name with the player's display name smaller below it (`utils/roster.ts`)
- [x] Background story section (`backstory` on every sheet; Nimble "Background" panel, story field in the editor for 5e and PF2e)
- [x] Game systems ordered Nimble, Pathfinder 2e, Dungeons & Dragons (Nimble is the default)
- [x] Board ↔ character navigation: "Open sheet" beside "Playing as"; the sheet links back to its campaign board

### Phase 6.4 - Updates

- [] All players want to be able to see everyones portraits. Make an initiative tracker that whole party can see. on t
- [] Update the pdf viewer with page selection, and zoom functions
- [] Add click and drag feature to the map board
- [] Monster creator, with a text area to describe the monster and ai generates it.

## Phase 7 · Campaign board revamp (`design/screens/BoardShell.dc.html`)

Plan: board and GM console become routed pages on one shell; shared NPC pool; AI keys.

### 7.1 Data

- [x] Migration `20261112073855_board_revamp.sql`: `site_settings`, `npcs` (pool), `campaign_npcs`, combatant NPC links + portraits, journal sections / fields, `user_ai_keys` in Vault, `npc-images` bucket
- [x] Players read the turn order through `campaign_initiative()` (enemy HP shown as a band) and get live updates from `encounters`
- [x] Journal NPC / bestiary entries: members edit their notes, only the GM reveals facts (trigger)
- [x] Types, `utils/initiative.ts` (group letters, copies, HP band) and `utils/npcJournal.ts` (journal stub, facts) with tests
- [x] Apply the migration to the hosted project and run the security advisors (plus FK indexes; `generate-npc` deployed)

### 7.2 Routed board

- [x] `BoardShell` layout with routed tabs: `/board/{party,journal,maps}`, `/gm/{party,journal,maps,npcs}`
- [x] Shared initiative strip with portraits for the whole party
- [x] `UiAvatar`: character portraits (Nimble sigil fallback) instead of initials everywhere
- [x] Journal sections: session log, characters, NPCs, bestiary (GM reveals facts)
- [x] Party chat with private threads between any members and unread badges; map zoom with drag-to-pan

### 7.3 NPCs

- [x] GM NPC index (Monsters / Humanoids, source filter, search) and stat block per system
- [x] Manual NPC builder; every saved NPC goes to the shared pool
- [x] Add to initiative ×N (Goblin A–E) and the automatic journal entry; "Add to party journal" for NPCs met but not fought
- [x] Library NPCs tab with Official / Homebrew filters and "Add to campaign"
- [x] Admin "Site features": NPC pool and AI generator switches
- [x] Pool switches split: GM console, Library, publishing (`site_settings.npc_pool_{campaign,library,publish}`)
- [x] Admin NPCs: pool list and generator (any system, Official / Homebrew); staff draft with AI without a campaign

### 7.4 AI

- [x] Settings "AI providers": Claude, Gemini, ChatGPT keys (encrypted), default provider, test
- [x] `generate-npc` Edge Function and the AI assistant in the generator
- [x] Level picker and GM's Guide targets (Monster Builder, Legendary Monster Builder, minion dice) sent to the AI; drafts checked against them
- [ ] 5e CR table and PF2e creature-building targets

### 7.5 Official content

- [ ] Official monsters transcribed (Nimble 3PCL, SRD 5.2, PF2e ORC) with citations, seed script, attributions page

## Party quick-action panel · UI/UX review (PR #27)

From the ui-ux-reviewer pass (code read) plus browser checks on 2026-11-17 (chrome-devtools, local stack; Playwright was locked).

### High

- [x] Folded tab clipped off-screen below ~1320px: the shell now keeps a 40px shift while folded (tab at x = 21 at 1200)
- [x] Unavailable rows stay focusable (`aria-disabled`), say why on the sub line ("Finish casting first", "Needs N mana", "None left") and aren't dimmed (parchment: name 8.5:1, tag 6.7:1)
- [x] Stop casting in the panel, with the "Casting X: N more actions next turn" line (New turn left to the GM)
- [x] Focus moves to the unfold tab on collapse and back to the collapse button on unfold
- [x] Descriptions reachable without hover: attack properties on the sub line; spell, reaction and ability text via `aria-describedby` (hover `title` kept for mouse users)
- [x] 44px targets under `any-pointer: coarse`; edge tab 44px wide; Wound button min 56px, 12px text
- [x] ~~Cursed tags invisible~~: false alarm, my test switched `data-theme` without recomputing `--accent-ink`; through Settings they measure 6.65:1

### Medium

- [x] ~~`UiHelp` toggles the dropdown~~: false alarm; a real click, Enter or Space on "?" doesn't toggle (the first test clicked the wrapper span)
- [x] Edge tab no longer covers content on narrow screens (shell `padding-left: 52px` while the tab shows)
- [x] Result line under the header; each result re-renders its node so repeats are announced
- [ ] Decide: keep one-open-at-a-time dropdowns or allow several open
- [x] ~~Header meta label~~: actions left and mana removed from the panel header; the roster card beside it shows both
- [x] Shell shift animates (0.2s), skipped under reduced motion
- [x] Unfold button named by its visible "Actions", with `aria-expanded` + `aria-controls`

### Accessibility

- [x] `:focus-visible` outline inset on rows, summaries and the Wound button (the 3px global offset was clipped by the scrolling panel)
- [x] Attack and spell rows have explicit names ("Ignite, 1 mana, 2 actions")
- [x] Reaction rows are named "Mark Defend used, 1 action" (`aria-pressed` = used)
- [x] Mana gauge: `aria-valuetext` ("12 of 14, plus 3 temporary"); meter max includes temp, matching the bar
- [x] Dropdown arrow rotation only with `prefers-reduced-motion: no-preference`

### Visual

- [x] 12px sub lines and Wound button; tier captions 11px uppercase (matches the roster's caps labels, also kept for the mana label)
- [x] Long names wrap to two lines
- [x] SVG icons for collapse and close
- [ ] Edge tab shadow and drawer backdrop still use rgb() values, as UiHelp and UiDialog do; no shadow token exists yet
- [x] Temp mana segment striped, not just lighter

### Browser check

- [x] 1920 / 1440 / 1200: docked beside the content, no overlap, no horizontal scroll; folded tab on screen
- [x] 1024 / 500 (Chrome's minimum width): drawer opens, focus lands inside, closes back to the edge tab; no horizontal scroll or overlap
- [x] Cursed theme via Settings: panel text ≥ 6.6:1
- [ ] 390px on a real phone or device emulation
- [ ] GM view hides the panel (code: `!isGm`; not rechecked in the browser)

### Chat: game lines vs party messages

- [x] `messages.kind` (`chat` / `action`, migration `20261117100000_message_kind.sql`); the panel posts `action`
- [x] Chat shows game lines as a compact full-width log row (dice icon, bold name, 13px, accent rule); typed messages keep the bubbles
- [x] Game lines raise no notifications and don't show on the dashboard
- [x] "Battle log" switch beside the Messages heading: off by default, remembered per user in the browser; hidden game lines don't count as unread
- [x] Apply `20261117100000_message_kind.sql` to the hosted project

## Lore Master (AI chat on the Party tab)

- [x] `lore-master` Edge Function on the user's own key (Claude Sonnet 5.5, Gemini, ChatGPT); shared helpers moved to `supabase/functions/_shared/ai.ts`
- [x] Role worked out on the server from `campaign_members`; non-members get 403
- [x] GM context: campaign, live roster, character sheets, campaign NPCs (with GM notes), recent journal (both visibilities)
- [x] Player context: rules and their own character only; the prompt refuses monsters, surroundings, plot and published-adventure content
- [x] Nimble rules pack from `data/nimble` (`utils/loreContext.ts`): core rules plus the hero's class, subclass, ancestry, background and spells; the GM also gets the monster budgets, bestiary index and every spell
- [x] Panel docked in the right margin from 1200px (folds to a tab); below that a "Lore" edge tab under "Actions" opens a drawer from the left
- [x] Only shown when AI is on site-wide and the user has saved a key; history kept per browser session
- [x] Shared `useDockedPanel` for both side panels; shell shift for both margins in `assets/styles/_board-dock.scss`
- [x] Tests: rules pack contents and size, sheet serialization, turn trimming, prompt limits, escaped markdown (`tests/loreMaster.test.ts`)
- [x] Browser check (headless, local stack): 1440 / 1200 docked both sides, 1100 / 390 stacked tabs and drawer, Escape closes, GM console shows Lore alone, no horizontal scroll
- [ ] Answers checked with a real provider key (player refusals, GM context use)
- [ ] Deploy `lore-master` and redeploy `generate-npc` to the hosted project
- [ ] ui-ux-reviewer pass

## Desktop battle board (Nimble, ≥1200px)

- [x] The battle board has its own Battle tab, which Nimble campaigns open on; `useBoardLayout` picks its frame by width (phone, tablet, desktop) and touch, and the old Party tab stays as "Party (classic)" (retired since: Battle serves every system, old Party links redirect to Battle)
- [x] Frame and bar with shared tab state (`useBoardNav`); one-row initiative strip
- [x] Hero column (HP, conditions, rest, summons) and one shared sheet editor with the turn steps firing from initiative
- [x] Player turn bar and a "Ready now" action panel (tiles, details, pickers, filters) using the same availability rule as the sheet
- [x] Party cards, hero stats dialog (`campaign_hero_card`), Chat and Lore tabs
- [x] GM turn bar with New round, rename, add combatants; encounter grid and stat block with conditions and action pips
- [x] Monster conditions and actions (`combatants`); monsters' actions reset when their turn ends
- [x] GM hero HP changes reach the hero's sheet (`hero_hp_changes`)
- [x] Shared composables extracted from the sheet panels; `UiTooltip`
- [x] Tests: battle actions, turn steps, initiative helpers, HP change

### GM token menu (right-click an initiative token)

- [x] Right-click (or the context-menu key / Shift+F10) on a token opens a menu for the GM; players keep the browser's menu
- [x] Make active turn: jumps straight to that creature; the copy picked in the carousel sets the round (past the dashed line = next round); the ended turn refills actions like Next turn, skipped creatures don't
- [x] Undo in the toast puts the turn, round and refilled actions back
- [x] Change initiative from the menu
- [x] Remove from encounter, with a confirm step inside the menu
- [x] Tests: `turnTo` in `tests/initiative.test.ts`

### Initiative rules toggle (Nimble / Classic)

- [x] `encounters.initiative_mode` (`nimble` default, `classic`) and `combatants.initiative_rolled` (migration `20261120140000_initiative_mode.sql`); `campaign_initiative()` returns it, `set_my_initiative` marks the hero rolled
- [x] Nimble: heroes always act first (each group by its roll); the roll sets the hero's starting actions
- [x] Classic: the roll sets the turn order; heroes start with full actions (`sheet.classicInitiative`, copied live from the campaign by the sheet editor)
- [x] GM toggle under "Initiative rules" in the battle board's ⋯ menu; a select on the Party-tab tracker below 1200px
- [x] Add party seats heroes waiting ("–", top of the order) until the player rolls or the GM types their Initiative; no more placeholder d20
- [x] Tests: `sortOrder` by mode, Classic starting actions
- [ ] Apply `20261120140000_initiative_mode.sql` to the hosted project

### Players follow the GM's encounter

- [x] Seated by the GM (Add party, Add creatures' party), the hero's sheet joins on its own: New encounter runs and it asks for Initiative (`useCampaignEncounter` → `seatChange` in the sheet editor; sheet page, battle board and quick-action panel)
- [x] Taken off the tracker (removed, or End encounter) ends the hero's encounter
- [x] While seated the player's steps are only Roll Initiative (or the typed total), Start turn and End turn: no New encounter, New round or End encounter (`turnSteps` with `gmEncounter`)
- [x] Start turn waits (disabled) while someone else has the turn on the board
- [x] Tests: `seatChange` and the GM-encounter steps in `tests/turnSteps.test.ts`

### Skill checks follow-ups (future)

- [x] Post skill check results to party chat (from the battle board: skills and saves, `useBoardChecks`)
- [x] A skill check roll on the battle board (the dice roller's Skills button opens them in a modal)

### GM keyboard shortcuts (future)

- [x] `→` / `Space`: Next turn
- [x] `←`: Previous turn
- [x] `Esc`: re-centre the carousel on the acting token (`useGmShortcuts`; ignored while typing, in a dialog, on auto-repeat, and Space stays a focused button's)
- [ ] Ignore the keys while typing in an input, textarea or the chat, and while a dialog is open
- [ ] List the shortcuts somewhere the GM can find them (tooltip on Next turn or a "?" help)

## Future updates

- [x] conditions review https://nimble.nexus/rules/conditions (Poisoned also gives disadvantage on saves and Initiative, cancelling advantage; Frightened notes the halved speed toward the source; Hampered's text matches Core p. 6. Charmed and Riding stay as text: the GM settles who the charmer is and what the hero rides)
- [x] GM only backstory section (`secretBackstory`: the player writes it in the Background panel or the editor, only they and the GM read it; the GM sees it in the Journal's story dialog)
- [x] Fix the the delete campaign section text. its not wrapping, getting cut off my container an button (dialogs opened from the board's bars inherited `white-space: nowrap`)

## Usage analytics (playtest: Battle vs Party vs Sheet)

- [x] `analytics_events` table, `track_events` RPC, staff report RPCs, 180-day prune
- [x] "Usage analytics" switch in Site features (`site_settings.analytics_enabled`)
- [x] Client: page views, active time, auto-captured clicks with `data-track` / `data-track-area`
- [x] `/admin/analytics`: per-page tiles, active time per day, who plays where, top buttons
- [x] Reset analytics (admin only, confirmed, logged)
- [x] Apply the migration to the hosted project
- [ ] ui-ux-reviewer pass on `/admin/analytics`

## Phase 8 · Pathfinder 2e, data-driven (the Nimble treatment)

Plan: scrape Archives of Nethys, build a rules bible and library PDFs, then typed data, a builder, a play engine with structured effects, and the battle board. Each step is its own branch and PR.

### 8.1 Sources

- [x] Scrape every book from AoN's search backend in Chrome (46,796 entries in `.local/pf2e/aon/`)
- [x] Rules bible by topic, `.local/rules/pf2e/` (`scripts/pf2e-bible.ts`): book rules chapters in order, a file per class, ancestry and archetype, then feats, spells, equipment, creatures, GM; Remaster/Legacy tags with page citations
- [x] `rpg-rules/references/pf2e.md`: core math, DCs, encounter budget, creature-building tables, cited
- [x] ORC-only bible and 16 library PDFs under 50 MB each (`--orc`, `scripts/pf2e-pdf.ts`, `.local/pf2e/pdf/`)
- [ ] Upload the PDFs to the library
- [ ] Decide whether legacy (OGL) content may be committed or shared (local-only for now)
- [ ] Match the 44 heritages AoN lists without an ancestry (`ancestries/_unmatched-heritages.md`)

### 8.2 Typed data (`data/pf2e/`)

- [x] Types (`data/pf2e/types.ts`)
- [x] Generator from the AoN data (`npm run pf2e:data`): classes, ancestries and heritages, backgrounds, feats, spells, weapons, armor, shields, conditions, actions, traits (Remaster/ORC only, with citations and `data/pf2e/NOTICE.md`)
- [x] Each set a static file fetched on first use (`loadPf2e`), not bundled
- [x] Data integrity tests (`tests/pf2eData.test.ts`)
- [x] Other equipment (gear, consumables, magic items, runes) with their activations: `gear`, `consumables`, `magicItems`, `runes`, `staves`, `wands` (ORC open books, setting names out), the sheet's Inventory panel (Bulk with encumbered and overloaded, worn/held/stowed, investing up to 10, coins, add from the data with a search), runes on weapons and armor (potency, striking, resilient, property runes' damage; etching rules with the property-rune limit), Use for consumables (potions heal, elixir bonuses as effects, bombs as Strikes), scrolls, wands (overcharge) and staves (charges, daily prep), level 0–1 gear and consumables in the builder
- [x] The core books' other item categories (`snares`, `arms`; poisons, other consumables, companion and assistive items, Elixir of Rejuvenation): poisons with DC and stages (an injury poison on the held weapon, spent by the next hit), reinforcing runes on shields, specific and precious-material weapons, armor and shields with their base and runes
- [x] Review fixes: Shield Block needs the feat, physical damage and the reaction; temp HP while dying; worn backpack's 2 free Bulk; 10 investments a day; staves take fundamental runes; rune upgrades cost the difference; keen; persistent and conditional rune damage; grade crit numbers; mythic runes; two-hand and versatile toggles; consumable durations end by themselves; Superstition's two traditions; specific wands' own spells; legacy staff spells mapped
- [x] Licensing: closed-book sections cut by their lead (Dragon Form's Draconic Codex table), closed dedications stripped from prerequisites, Pathfinder Society notes stripped, Pactmaster's Grace out; the data run and the ORC bible fail on any closed book title
  - Partial: property runes other than extra damage show their text (crit effects, resistances, activations); persistent damage from bombs and runes is said, not tracked (8.4); talismans, oils, ammunition and other activations spend one and say so; conditional item bonuses ("to High Jump", "against poisons") are shown, not applied; mutagen drawbacks, shield runes, specific magic weapons and armor, handwraps, precious materials and item crafting are not in yet
- [x] Deities for clerics and champions (Reserved Material, under Paizo's Community Use Policy)
- [x] Structured effect model for feats and spells (built in 8.5)

### 8.3 Builder and level-up

- [x] `utils/pf2eBuild.ts`: level 1 build and its choices (boosts, skills, subclasses, deity, feats, gear)
- [x] `/characters/new/pf2e` builder
- [x] Spells and focus spells at creation
- [x] Level plan and level-up (`utils/pf2eLevelUp.ts`: `pf2eLevelPlan`, `applyPf2eLevel`; going back a level and Reconfigure replay the recorded picks)
  - Choices the class data can't describe stay notes for the player: signature spells, Blessing of the Devoted, Gate's Threshold, inventor modifications, Divine Access, implement adept/paragon, choices inside feats (Canny Acumen, Domain Initiate)
  - Not yet: swapping a repertoire spell, redoing level 1 through Reconfigure (the builder's steps live in its page)
- [x] Data-driven level-up in `LevelUpDialog` for PF2e sheets with a `classSlug` (`components/pf2e/LevelUp.vue`)
- [x] Review fixes: spellbook/familiar/dirge counts, wizard curriculum, sorcerer gifts, witch hex choice, bonus class feats at 1st, Raised by Belief's deity on the Background step, druidic orders (skill, feat, order spell), focus pool growth, bonus skill feats and increases (Skillful Lessons, Stylish Tricks), racket medium armor, animist apparition slots, stale Reconfigure picks flagged, hand-made feats and Strikes kept when lowering a level
- [ ] Golden level tables after a `rules-auditor` pass per class

### 8.4 Play engine

- [x] Proficiency, MAP, degrees of success, crits (Strikes against a target AC, ×2 crit damage)
- [x] Three actions per turn (turn tracker, `SheetTurn`, `utils/pf2eActions.ts`)
- [x] Valued conditions (frightened, clumsy, off-guard…) on every number, dying, wounded, doomed, recovery checks, Heroic Recovery
- [x] Shield Block (Hardness, broken threshold)
- [x] Persistent damage, resistances and weaknesses, deadly and fatal crit dice
- [x] Incredible Initiative's +2 on initiative rolls (Roll initiative in `SheetTurn`)
- [x] Spell slots (prepared and spontaneous), heightening, cantrips, divine font, focus spells and Refocus, daily preparations
- [x] Spell damage rolls and heightened effects from the spell text (`utils/pf2eSpellRules.ts`)
- [x] Dice tray: checks, saves, Strikes, spell attacks, flat checks and damage with their total and degree
- [ ] Target and odds rows

### 8.5 Abilities, spells and effects

- [x] Structured effect model (`data/pf2e/effects.ts`, `utils/pf2eEffects.ts`): modifiers, damage dice, temp HP, death and recovery changes; permanent, toggle and ally-given effects
- [x] First wave: Rage, Sneak Attack, Precision edge, Courageous Anthem, Bless, Heroism, Toughness, Diehard, Fleet, Incredible Initiative (note)
- [x] Abilities with an action get Use, daily frequencies tracked until daily preparations
- [x] Second wave: Hunt Prey with the Flurry and Outwit edges, Thief, Precise Strike, Strategic Strike and Devise a Stratagem, weapon specialization (and greater), Crane and Mountain Stance, Shield, Mystic Armor, Rallying Anthem, Enlarge, Haste, Guidance
- [x] Player Core classes: Strike-modifying actions (Vicious Swing, Double Slice, Flurry of Blows, finishers with panache and bravado), barbarian instincts' Rage damage, sorcerer blood magic, champion reactions
- [ ] Player Core 2 classes
- [ ] Other classes, archetypes, ancestry feats
  - [x] Archetypes: dedications and archetype feats in class slots, the dedication rule, feats that grant feats, multiclass dedications' skills, proficiencies and spellcasting (its own Spells panel, slots by level), the free archetype variant, archetype feats grouped on the sheet (`utils/pf2eArchetypes.ts`)
  - [ ] Archetype benefits the text can't give the sheet yet: Fighter Resiliency-style Hit Points, Arcane Breadth's extra slots, signature spells, a Lore of your choice, class DC for the archetype's class, dedication subclass choices (muse, school, bloodline) beyond a note
- [x] Spells that change numbers when cast on yourself, beyond the first wave (`effectOnSelf` in `utils/pf2eSpells.ts`, offered after a cast in `SheetSpells`)

### 8.6 Battle board

- [ ] PF2e heroes on the battle board (tiles, turn bar, GM HP and condition changes)

### 8.7 Sheet parity with Nimble (the PF2e sheet looks and works like the Nimble one)

- [x] Shared draggable HP bar (`SheetHpBar`, preview maths in `utils/hpPreview.ts`): PF2e drags with temp HP and Shield Block's Hardness; Crit and Shield Block beside Hit points; damage, healing and ±1 through the PF2e engine
- [x] PF2e Vitals: AC badge with the raised shield, Dying / Wounded / Doomed pips, Hero Points (with the recovery check and Heroic Recovery), Speed / Initiative / Class DC tiles, typed and persistent damage folded, Time passes and Rest for the night
- [x] Shared Turn panel (`SheetTurnPanel` + `TurnModel`): PF2e's tappable action circles and reaction, actions stunned or slowed took struck out, one step at a time (no New round), typed initiative with Manual dice and Resend, the GM's tracker driving the turn
- [x] "Not your turn" for PF2e Strikes, action spells, abilities and item activations off your turn in an encounter (reactions and triggered free actions stay); cost pills on Strikes, abilities and spells
- [x] Nimble's header and two-column layout (shared `_sheet-layout.scss`), every panel folds, Attacks and Reactions swap and fold with the turn
- [x] PF2e Reactions panel (`usePf2eActions` shared with Actions)
- [x] Shared conditions block (`SheetConditions`) with PF2e condition ends and what they do to the numbers; ally effects folded in
- [x] Dead overlay and "(dead)" (`SheetDeadOverlay`); PF2e Resurrect (the ritual's success)
- [x] PF2e Resources panel: Focus Points and the class toggles (Rage, Hunt Prey, Panache…)
- [x] Skills, saves and Perception rows with breakdown and "what it's for" tooltips, Fortune / Misfortune, a DC on every check, the Hero Point reroll
- [x] Attack cards (MAP step, degree odds vs Target AC, off-guard / concealed / hidden, shared Dmg and Situation, per-card results), no sideways table on phones
- [x] Tooltips and help sweep (`UiTooltip` for derived numbers; rules on hover for weapon traits and properties, runes and spell names on both sheets)
- [x] Spell cards with folding ranks; Spells and Abilities groups in Attacks
- [x] Feats as an ability card grid; inventory alignment
- [x] Manual dice for PF2e Strikes and their damage, checks, saves, Perception, initiative and the recovery check
- [x] Actions by category (Attacks & maneuvers, Movement, Defense, Senses & knowledge, Influence, Help & healing, Other) and skill actions by skill; Reactions in a card grid with Aid and Grab an Edge; any reaction used spends the reaction
- [x] Manual dice for PF2e ability uses (their checks, Strikes, damage and healing) and spell casts (attack, damage, healing): `withTypedDice` in utils/dice.ts, `usePf2eTypedRoll`
- [x] 44px touch areas for the "?" help words and rules words (pseudo-element, no layout change); the reaction circle filled in its own colour
- [x] Accessibility and touch sweep (44px skill rolls, group folds, full-text folds, coins)


## future updates
- [x] Add ability for players to cast help spells on their allies. (after a buff or healing spell, pick a seated ally: healing through `hero_hp_changes`, buffs through `hero_effects` as `ally:<system>:<name>`; 5e ally effects (Bless, Shield of Faith, Haste…), PF2e given effects (Bless, Heroism +N…), Nimble Heal and Warded / Flying / Electrocharge; on the sheet and the board)
- [x] Make sure the advantage and disadvantage functions are working properly in the battle board, and connected to the dice (5e already worked; Nimble now has the Target row, Taunted / Frightened chips and Disadvantage / Advantage steppers in a "Target & odds" fold above the tiles; the tray shows the dropped die)
- [x] if a creature is slain skip their token automatically in the turn order (Next turn, the automatic pass and New round go past monsters at 0 HP and dead heroes; dying heroes keep their turn)
- [x] add copper pieces to inventory (Nimble gains cp; 5e and PF2e already had it)
- make a party inventory option
- [x] add dice tray to roll any dice outside of combat, lets discuss the UI. Im thinking take up the spot in the initiative tracker above the player card (on desktop) (a Dice bar at the bottom of the desktop board's left column; a click slides the roller up over the hero card and back down; a dice button in the tablet and phone bars and the sheet's action bar; d4–d100 buttons, typed expressions like 1d8 + 2d6 - 1, Advantage / Disadvantage for a lone d20, optional post to party chat)
- [x] Dice tray Advantage / Disadvantage always clickable: keeps the highest or lowest of any number of d20s (adds a d20 when none is written)
- [x] Dice tray Advantage / Disadvantage on every kind of die: a lone die rolls two, d20s keep one, other dice roll one more and drop the worst
- [x] Advantage / Disadvantage stack: each click adds a die (×2, ×3), the other chip cancels a level, × clears the dice and the odds
- [x] Advantage / Disadvantage on the skill checks modal too (stacking in Nimble, once in 5e)
- [x] A Clear button beside Advantage / Disadvantage
- [x] Nimble's Primary Die in its own colour in the dice tray (the complement of the dice colour)
- [x] Dice tray as a toggle under the hero card on tablets; on phones a Dice bottom tab, and the Scribe a toggle inside the Chat tab
- [x] GM monster rolls in the GM's own battle log ("Only you"), never the party's
- [x] Monster roll banner in the Encounter panel, mirroring the player's; banners hide after a countdown drawn as a border running out around their Undo / Dismiss button
- [x] Desktop: side columns reach up to the top bar, the initiative strip slides behind them
- [x] add pulse animation to initiative buttons (`.btn--pulse`, a steady ring with reduced motion)
- [x] add skills to the action panel as another pill. make the search drop below the buttons when theres no room (Nimble and 5e; later moved into the dice tray: a Skills button opens the checks in a modal)
- [x] add summons as tokens to the tracker (smaller dashed tokens right after their summoner; slain ones leave the strip and come back when summoned again; several of one kind share a token with a ×N badge; no turn of their own)
- [x] allow GM to select multiple monsters from the index at once when adding to battle (Add creatures → Find a creature: pick several, each with how many, then add them all)
- [x] when gm changes the players hp, there is is a delay on the GM side (the GM sees a guess at once, `guessHp`; the hero's sheet saves as soon as it applies the change)
- [x] add tooltip to wounds/death saves (Nimble Wounds, 5e death saves, sheet and board)
- [x] nimble: casting shadowblast is removed from the ready now, shouldnt i be able to recast at a disadvantage? investigate rules (no: Shadow Blast is 1/turn, Core p. 8 allows one cast on your turn and another only on another creature's turn; Rushed disadvantage is for attacks you may still make. The mark clears when your turn ends, and the tile and message now say why)
- [x] easy way to roll saves (str, int, dex, wis) make them clickable in the character sheet and from the battle window (Nimble sheet stat tiles, `saveCheck`; the board's Nimble and 5e stat tiles)
- [x] remove monster rolls from battle log. those should be GM only