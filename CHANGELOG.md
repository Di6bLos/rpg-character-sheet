# Changelog

Dates below are commit dates for the cited milestones, not release dates. Phases could span
multiple commits; later changes to an earlier phase are listed under their own dates.

## Unreleased

The following items were still open in the former feature list; some may need re-evaluation
against later work.

- When i rolled highest initiative in an encounter the GM still had to maually make it my turn even tho it said i was "acting"
- [x] `/stage-pr` skill: grouped commits, migrations applied, PR to stage; `--prod` releases to
      main (2026-12-16)
- [x] Players can leave a campaign they joined: Leave campaign in its ⋯ menu on Campaigns, with a
      confirm; `leave_campaign` takes their hero and its summons off the tracker (2026-12-16)
- [x] party loot that distributes money evenly to all party members (2026-12-16, Party loot)
- Make the custom NPC generator a toggle, default closed so the GMs dont get confused when adding monsters
  and make it more obvious to use the library/index first
- Add the ability to make an NPC an ally when adding creatures
- Make all journal entries fully editable after submission by any player
- Add a custom item creator to inventory
- Add player selection to the 'Add Party' button, every player is checked by default and GM and go through and remove players from an encounter before starting
- Add portrait to summons
- [x] Refresh a campaign creature before adding it to initiative, so new tokens and journal entries
      use its latest portrait instead of a stale cached copy.
- [ ] Complete the responsive and accessibility pass at phone width.
- [ ] Review the older Phase 6.4 requests: a party-visible portrait initiative tracker, PDF page
      selection and zoom, map drag-to-pan, and an AI monster creator. Phase 7 later recorded a
      shared initiative strip, map drag-to-pan, and an AI NPC generator as completed.
- [ ] Add 5e CR and PF2e creature-building targets to the AI NPC generator.
- [x] Seed the official PF2e ORC monsters (1,377 from the open rulebooks, cited by book and
      page; `npm run seed:bestiary:pf2e`), give 5e and PF2e pool monsters the closest existing
      portrait (`data/bestiaryPortraits.ts`), and sort the pool by level or CR.
- [ ] Add more distinct bestiary portraits, especially for adult and ancient Pathfinder dragons
      that currently share images, so different creatures are easier to distinguish.
- [x] Apply `20261211130001`–`20261211130003` (level sort, PF2e bestiary and portraits) to
      the hosted project.
- [ ] Run `npm run dnd5e:data` in a checkout with the SRD PDF and wikidot cache and check it
      writes `spells.json` as committed: the 17 fixed SRD spells were patched with the
      generator's new stat-line code (`splitDuration`, `mendSpill`, the "Component:" label),
      since this checkout has neither source.
- [x] Apply `20261210140000_dnd5e_srd_bestiary.sql` to the hosted project.
- [ ] Review the old quick-action panel's open questions: one versus multiple open dropdowns,
      shadow tokens, a 390px phone check, and a browser check that the GM view hides the panel.
      The classic Party page has since been retired.
- [ ] Check Scribe answers with a real provider key, including player refusals and GM context.
- [ ] Confirm hosted deployment of `lore-master` and redeployment of `generate-npc`.
- [ ] Run a UI/UX review of Scribe and `/admin/analytics`.
- [ ] Confirm application of `20261120140000_initiative_mode.sql` to the hosted project.
- [ ] Make GM keyboard shortcuts discoverable. Verify the old open item about ignoring shortcuts
      while typing or in a dialog; a later completed item already says this is implemented.
- [ ] Add a party inventory option.
- [ ] Upload the PF2e ORC library PDFs, decide whether legacy OGL content may be shared or
      committed, and match the 44 heritages AoN lists without an ancestry.
- [ ] Audit PF2e classes and record golden level tables.
- [ ] Extend PF2e ability effects to Player Core 2 classes, other classes, archetypes, and ancestry
      feats. Remaining archetype benefits include Fighter Resiliency-style HP, Arcane Breadth's
      extra slots, signature spells, a Lore of choice, archetype class DC, and dedication subclass
      choices.
- [ ] Review remaining PF2e level-up choices: repertoire spell swaps, level 1 Reconfigure, and
      choices that currently remain as notes, including Blessing of the Devoted, Gate's Threshold,
      inventor modifications, Divine Access, implement adept/paragon, Canny Acumen, and Domain
      Initiate.
- [ ] Review the remaining PF2e equipment limitations noted in the old list: non-damage property
      rune effects, conditional item bonuses, mutagen drawbacks, handwraps, and crafting. Some
      other items in that note, including shield runes and specific weapons and armor, were later
      marked complete.
- [ ] Complete PF2e battle-board action tiles and turn bar. The old list also requested GM HP and
      condition changes and target/odds rows; later entries record those as implemented.
- [ ] Site redesign (`design/screens/redesign/`), one PR per page after the shell: dashboard,
      campaigns and characters, settings, the 3-pane library, the hero builders, PF2e board
      action tiles, a solo battle screen, then the info-only sheet (play moves to the board).

## 2026-12-16 — Party loot and buying items

- [x] **Journal → Loot**: anyone at the table splits coins and items among the seated heroes they
      tick. Coins split evenly. What doesn't divide is broken into smaller coins (1 gp = 10 sp =
      100 cp), and the last few copper go 1 cp each to the heroes with the fewest coins on their
      saved sheets. Shares are never traded up into bigger coins: 100 sp and 600 cp among two
      is 50 sp and 300 cp each, not 8 gp.
- [x] Items that don't divide open **Who gets the extras?**: everyone gets the even share, and
      you tick who gets each leftover. Unticked leftovers go to the **party stash**, which can be
      split later or topped up with **Put it all in the stash**. The GM and assistants can
      remove things from the stash.
- [x] Item names autocomplete from the system's books, so a catalog item reaches the sheet with
      its numbers (PF2e Bulk, runes, healing…).
- [x] Each share waits until the hero's sheet or board is open (`hero_loot`, `useHeroLoot`). The
      coins are added and items stack with ones of the same name. The Journal shows **Past
      splits** with what each hero got, whether it has reached their sheet, and a line in party
      chat.
- [x] The desktop sheet puts the inventory at the top of the middle column (vitals | inventory,
      abilities and skills | story and spells).
- [x] **Buying from the inventory** (all three systems): adding a book item with a price, or a
      hand-written one with the new **Price** field, asks **Buy for X** (paying makes change) or
      **It was free**. Buy is off when the coins are short. PF2e's "Pay from your coins" checkbox
      is gone.
- Migration `20261216150000_party_loot.sql` (`party_stash`, `hero_loot`, `share_loot`,
  `stash_change`). Applied to the hosted project.

## 2026-12-16 — Assistant GMs

- [x] The GM can make any player an **Assistant** (Table → Assistant switch, with a help tip).
      Site moderators and admins seated in a campaign assist without being picked; their switch
      is locked on.
- [x] Assistants open the GM console for Battle and NPCs. Their Journal and Maps tabs go to the
      player board, and they have no Table. The campaign menu says "Assisting the GM" and
      switches between **Assist the GM** and **Play my hero**, so they keep playing their hero.
- [x] From the console they run initiative, turns and rounds (Next turn, New round, Undo, Add
      party, Sync summons, initiative mode), change monster and hero HP and conditions, create
      and edit campaign NPCs (and add pool NPCs from the Library), and flip "Share dice with the
      table" (`set_campaign_share_dice`). Their console rolls stay private, like the GM's.
- [x] Chat messages have a ⋯ **Delete message**: your own messages; anyone's for the GM; for an
      assistant, the messages they can read except the GM's.
- [x] Assistant tag on the party cards.
- [x] `20261216120000_campaign_assistants.sql`: `campaign_members.assistant`,
      `private.can_assist_campaign`, `set_member_assistant`, `set_campaign_share_dice`. The
      encounter, combatant, campaign NPC, hero HP and hero condition policies, and
      `messages_delete`, are widened to assistants. `campaign_initiative`,
      `campaign_creature_armor`, `gm_set_hero_condition` and `gm_set_hero_persistent` are
      rewritten from their live definitions. Hidden journal entries and images, invites, roles,
      campaign settings and the Scribe's GM context stay GM-only.
- [x] Local seed: wren assists at Test Table.
- [x] Review fixes (Evan's review of #147):
  - A recap runs on the recorder's AI keys and free questions, whoever presses Make recap or
    Retry, so one recap never splits across accounts.
  - Assistants delete only chat messages they can read, and never the GM's
    (`20261216140000_assistant_chat_delete.sql`); the chat hides Delete to match.
  - `tests/assistantAccess.test.ts` fails if a later migration recreates an assist RPC or
    policy without `can_assist_campaign`.
- [x] Applied `20261216140000_assistant_chat_delete.sql` to the hosted project and redeployed
      `session-recap` (2026-12-16).
- [x] Applied `20261216120000_campaign_assistants.sql` to the hosted project (2026-12-16).
- [x] Released `stage` to `main` (#148) and applied
      `20261211130004_bestiary_portraits_5e_pf2e.sql` to the hosted project once production
      served its images (2026-12-16): 863 5e and PF2e pool monsters now have portraits.
- [x] Assistants record sessions too (`20261216130000_assistant_recorder.sql`). The
      `session_recordings` rules and the `recordings/` storage rules are widened to
      `can_assist_campaign`; the "● Recording" sign and the consent note go through
      `set_campaign_recording` and `confirm_recording_notice`. `session-recap` writes the recap
      entry as the campaign's GM, so it stays GM-only, and runs on the recorder's Gemini key.
      The assistant's dialog explains this and shows "In the GM's Journal" in place of Open
      recap.
- [x] Leaving the campaign no longer stops a recording. The recorder now lives in `app.vue`
      and stays on its campaign until Stop. Away from that board, the app bar shows a
      "● Recording 12:04 · Test Table" chip that links back to the console and has Stop, so
      the GM can check a sheet, the dashboard or the Library mid-session. Signing out still
      stops it, and closing the tab still asks first.
- [x] A recap no longer fails when Gemini is overloaded. When the model answers 503 or gives
      nothing for 50 s, as `gemini-flash-latest` did today (52 s to say "ok"), `session-recap`
      asks `gemini-flash-lite-latest` within the same step.
- [x] Session recaps run on the recorder's own AI keys (Settings → AI providers), as the Scribe
      does. The audio is transcribed first, then the default provider writes the recap from
      the text, so Claude can write recaps. Claude can't take audio, so transcription uses the
      account's ChatGPT key (`gpt-transcribe`, with the table's names as hints) or its Gemini
      key, and the free Gemini key only when the account has neither. A recording with no
      speech gets "No speech was heard" rather than an invented session. The recorder dialog
      and Settings say this.
- [ ] Try a Claude-written recap with a working Claude key. The local `player` account's
      saved key was rejected; the step reached Claude, and Gemini transcribed fine.
- [x] Applied `20261212120000_session_recordings.sql` and `20261216130000_assistant_recorder.sql`
      to the hosted project (dry run first, then one transaction with their history rows), and
      deployed `session-recap` (2026-12-16).
- [x] A full recap ran locally: two steps, the GM's "Session 1 recap" entry, audio deleted.
      A stack started before #142 answers 404 for `session-recap` ("Edge Function returned a
      non-2xx status code"); `supabase stop && supabase start` keeps the data and serves it.

## 2026-12-16 — No automatic Claude review on PRs

- Removed `.github/workflows/claude-code-review.yml`, which started a Claude review on every
  pull request. The Claude GitHub app was taken off the repo, so the job could only fail. The
  workflow is also disabled in GitHub, so branches that still have the file don't run it.

## 2026-12-15 — dev:local applies new migrations

- [x] `npm run dev:local` applies the migrations a running local stack hasn't run before seeding.
      A stack started before a pull kept its old schema, so the campaign list's query (asking
      for newer columns) failed and the seeded campaigns didn't show. A database ahead of the
      checkout (another branch's migrations) is a warning that suggests `supabase db reset`.

## 2026-12-09 — 5e SRD bestiary

- [x] 341 official 5e (2024 rules) monsters in the shared NPC pool, from the SRD 5.2.1 as the
      5e-bits SRD database structures it (github.com/5e-bits/5e-srd-api, MIT). They're read at
      build time, never from dnd5eapi.co at run time: `npm run dnd5e:srd:fetch` saves
      `5e-SRD-Monsters.json` from a pinned commit into `.local/`, and `npm run
seed:bestiary:dnd5e` writes the upsert migration (`dnd5e-srd-<index>` slugs, no images).
- [x] `utils/dnd5eBestiary.ts` turns each record into the manual builder's 5e stat block:
      Armor Class with armor, Hit Points with dice, Speed (hover), Challenge with XP (in lair)
      and PB, scores with modifiers, saves, skills, defences, gear, senses, languages, then
      Traits, Actions, Bonus Actions, Reactions and Legendary Actions with recharges and uses
      per day. A Spellcasting entry lists its spells as the SRD prints them, marking upcast ones
      "(level 4 version)" from Lantern's own spell data. HP, AC and DEX initiative feed the
      tracker, so GMs find them in Add creatures → Library (`tests/dnd5eBestiary.test.ts`).
- [x] 5e creatures show "CR 1/4" where other systems say "Level 3" (`creatureLevel`): the stat
      block, Add creatures, token tooltips and journal NPC cards.
- [x] Bestiary seeds share their SQL (`scripts/lib/npcSeed.ts`) and stamp a new migration a
      second after the newest one when some are dated ahead, so `supabase migration up` applies
      it.
- [x] Lantern's 339 SRD spells are cross-checked against the 5e-bits database's 2024 spells
      (`tests/dnd5eSrdCrossCheck.test.ts`: the same spells, level, school, Concentration, Ritual,
      casting time, range, duration and V/S/M), a second reading of the SRD that catches PDF
      parsing slips; it runs once `npm run dnd5e:srd:fetch` (renamed from the monsters-only
      fetch) has saved the file. A check that every SRD spell has its stat lines always runs.
- [x] The slips it found are fixed in `scripts/dnd5e-data.ts` and the data. Instant Summons'
      unbolded stat line is now read (it is a Ritual, Touch, V, S, M, Until dispelled). Twelve
      spells printed "Component:" (Barkskin, Guidance, Resistance, Jump, Contagion, Find Steed,
      the smites, the power words, Sorcerous Burst) and had no components, so Silence didn't
      stop them. Divine Word, Prismatic Wall and Teleport had a table row's end glued onto
      their Duration; it goes back in its row (`DURATION_SPILLS` in `scripts/lib/dnd5eRules.ts`,
      each matching once). "Concentration up to" gets its comma.

## 2026-12-10 — Release review fixes

- [x] `npcImageUrl` passes through only the bundled `/monsters/<slug>.webp` shape; any other
      path (`//host/x.gif`) stays a path in the `npc-images` bucket, so a journal entry can't
      point the party's browsers at another site.
- [x] The `monster-portraits` scripts find the repo with `fileURLToPath`, so a checkout path
      with spaces or non-ASCII characters works.
- [x] The account menu works from the keyboard like `UiMenu`: opening it focuses the first item,
      Up / Down / Home / End move through the items, and tabbing out closes it.
- [x] The Nimble sheet's Limited uses panel only changes the counts (`countOnly`): Use and Undo
      no longer pay actions or mana, run the ability or wait for your turn.
- [x] The HP bar leaves room for max HP plus temp HP, so a heal to full keeps the temp HP
      segment inside the bar.
- [x] The sheet and solo battle pages show the retry screen when the seat lookup fails, instead
      of treating the hero as unseated.
- [x] `npm run seed:bestiary` keeps a pool image staff chose; the bundled portrait only fills an
      empty one.
- [x] `campaign_creature_armor` gives players only creatures in the initiative or with a
      party-visible journal entry; the GM still gets every one (migration
      `20261210130000_creature_armor_visible`, applied to the hosted project).
- [x] A spell tile's alternate costs (Invoke Chaos, a free cast after Initiative…) and My
      Blood, My Power stay unavailable while the hero is incapacitated or has already cast that
      1/turn spell, as the cast itself refuses (`castStopped` in `utils/battleActions.ts`).

## 2026-12-08 — Monster portrait generator

- [x] `npm run monsters:portraits` (`scripts/monster-portraits.ts`) paints a portrait for each of the
      89 Nimble GM's Guide monsters in `data/nimble/bestiary.ts` with Gemini
      (`gemini-2.5-flash-image`, `GEMINI_API_KEY` from the environment or `.env.local`), saved as 256×256 WebP in
      `public/monsters/<slug>.webp` with `public/monsters/manifest.json` (name → path). Existing
      files are skipped so a stopped run resumes; `--only <text>` and `--force` redo some. Optional
      style references go in the gitignored `style-refs/` (never the books' art).
- [x] Node.js 22.12 or later is required (`engines`, README, CLAUDE.md): Node 20 reached its end
      of life in April 2026, Vercel already builds on 26.x, and `@google/genai` 3.x needs 22.
- [x] The portrait prompt describes the classic creatures it got wrong (roc, basilisk, glabrezu,
      worg, umber hulk, ettercap, oozes, kobolds…), reads weapon and magic hints from ability
      names only, never puts the names themselves or the armor rating in the prompt (they came
      out as captions and as plate on beasts), and asks for full-bleed paintings with no text.
      `--slugs a,b` redoes just those files; Azriel's hand-supplied portrait is pinned.
- [x] Frames the model paints anyway (a border, mat or card) are trimmed off before the resize
      (`unframe`: flat edges on all four sides, then a 6% inset for rounded corners).
- [x] The GM's Guide monsters show their portraits in the app: the shared pool's official rows
      carry `image_path` `/monsters/<slug>.webp` (the seed writes it for portraits on disk;
      `npcImageUrl` serves a path starting with `/` as a static file), so stat blocks, the
      initiative strip's tokens, encounter cards, the NPC lists and the journal show them, and
      the board's stat block now has the creature's portrait beside its name. Migration
      `20261209063320_bestiary_portraits` backfills the pool, campaign copies, tokens and
      journal entries that had no image.
- [x] `monster-portraits` skill (`.claude/skills/monster-portraits/`): the whole loop for new
      monsters (find the missing, generate, review on contact sheets with a QC checklist, back
      up, fix the prompt, redo only the flagged, compare old and new), with helper scripts for
      the missing list, contact sheets and old/new pairs.

## 2026-12-08 — My Blood, My Power on the board's spell tiles

- [x] A damaging spell cast with My Blood, My Power from a battle tile rolls its damage (and asks
      for Manual dice) like the plain cast, instead of only spending the Wound and actions.
- [x] Summoning spells (Greater Shadow) keep their My Blood, My Power choice on the board: the
      Wound payment needs no minions, and nothing past the summon's max or a second cast that
      turn goes through.

## 2026-12-08 — Stats and saves up the hero column

- [x] The battle board's Nimble hero column shows Stats & saves straight under the Armor / Speed /
      Init / Hit dice tiles, above mana or the class resource; the 5e column's Abilities & saves
      sit under its AC / Speed / Init tiles the same way (PF2e already had its saves there).

## 2026-12-08 — 20 heroes per player

- [x] Players may keep up to 20 characters (was 5): the `characters` insert trigger and
      `MAX_CHARACTERS`.
- [x] The local seed gives `player@test.local` a level 7 hero of every Nimble class, each named
      for its class ("Mage", "Berserker"…) so they're easy to switch between; a Nimble hero they
      already have of a class is renamed and levelled up to 7 with its picks kept (`levelTo`'s
      `from`) instead of made again. The seated Mage (formerly "Iriel") is level 7; the rest of
      the Test Table party stays at 5.

## 2026-12-08 — Board columns stay under the bar

- [x] On desktop boards in windows 820px tall or less, the left and right columns' backdrop
      no longer paints 6px over the board's top bar (it reached up 12px while the gap above
      the columns shrinks to 6px there).

## 2026-12-08 — Players see Nimble creature armor

- [x] In Nimble campaigns players see each creature's Armor (None / Medium / Heavy): in the
      initiative token's hover box (and its screen-reader label) and as a fixed first line on
      its Bestiary entry, outside the facts the GM reveals. The stat blocks stay GM-only: the
      members-only `campaign_creature_armor` RPC returns only the Armor line, and nothing in
      5e or PF2e campaigns, where AC stays with the GM.
- [ ] Apply `20261209130000_creature_armor.sql` to the hosted project.

## 2026-12-08 — End turn passes the turn

- [x] A player pressing End turn on their own turn on the battle board (Nimble, 5e, PF2e) now
      passes the GM's initiative to the next combatant at once, as running out of actions
      already did. Before, the sheet ended its turn ("waiting for your next turn") while the
      tracker stayed on the hero until the GM pressed Next turn.
- [x] The result banner under the actions has a Dismiss button beside Undo, so it can go
      without waiting out the Undo countdown.

## 2026-12-08 — App bar on the campaign board

- [x] On desktop and tablets the campaign board (Battle, Journal, Maps & images, NPCs) keeps the
      app's top bar: logo, Dashboard / Characters / Campaigns / Library and the account menu,
      with the board's own bar (campaign name, tabs, round and turn tools) under it. The board
      bar loses its duplicate logo and account menu. Phones keep the one board bar, whose
      campaign menu already holds the sections.

## 2026-12-08 — Redesign: the sheet is for reference

- [x] The character sheet of every system is for reference, and play happens on the battle
      board (the campaign's, or the solo screen). Turn, Attacks, Reactions and Actions leave the
      sheet, along with its tracker turn steps. It keeps HP, temp HP and conditions, rests,
      resources and limited-use counters (Nimble's in a "Limited uses" panel), skill and save
      rolls, and spells to read and prepare (no Cast).
- [x] One layout for all three systems (`SheetLayout`). Desktop has three columns: Vitals and
      Inventory | Abilities and Skills | Background and Spells. Tablet has two. Phones have Hero
      (the identity band with a thumbnail portrait, Vitals, Skills) / Items / Abilities / Spells /
      Story tabs in the bottom bar, with the sheet's actions in a ⋯ menu beside Battle board and Level up.
- [x] PF2e sheets show the background story and secret backstory (Story), as Nimble and 5e do.

## 2026-12-08 — Solo battle screen

- [x] `/character/:id/battle` plays one hero from the battle board without a campaign, for every
      system: the hero column, turn bar (the sheet's own New encounter → Initiative → Start / End
      turn steps), action tiles, dice roller with Skills, and Undo. Phones get Actions / Hero / Dice
      tabs. No initiative strip, party, chat or Scribe; results show in the result bar.
- [x] The sheet's bar links to it ("Play solo") for a hero at no table, and to the campaign's
      battle board ("Battle board") for a seated one; a seated hero's solo URL points to its board.
- [x] The Vitals panels' AC badge wraps under HP in a narrow column instead of covering the HP +
      button (the battle board's hero column).

## 2026-12-08 — PF2e on the battle board

PF2e heroes now play from the battle board the way Nimble and 5e heroes do, so the sheet can
stop being a play surface.

- [x] The PF2e sheet state (Strikes, abilities, spell attacks) runs under the board's hero
      editor (`hostBoardPf2e` / `provideBoardPf2e`); `heroEditor` is on for every system.
- [x] Hero column: name and class, saves and Perception to roll, the sheet's Vitals and
      Resources panels; the phone's Hero tab adds the turn's action and reaction circles.
- [x] Turn bar: the 5e bar runs PF2e's turn model (actions, reaction, Initiative, Start and End
      turn); the Initiative roll goes to the result bar and chat.
- [x] Action tiles: Strikes at the turn's multiple attack penalty with a Damage / Critical row
      after a hit, abilities with their picks, basic, skill and class actions, reactions, attack
      spells; the Spells panels sit folded under the tiles for slots, focus and other spells.
- [x] Board skill checks and saves roll PF2e checks (Fortune / Misfortune from the odds chips).
- [x] The phone hero strip shows a PF2e hero's AC and Hero Points (Dying while dying).
- [x] Fix: reloading the board while away from the encounter no longer starts the hero's turn
      before their tracker row has loaded.

## 2026-12-08 — Redesign: hero builders

- [x] The Nimble, Pathfinder 2e and 5e builders share one frame (`BuilderFlow`): a step rail with
      what each step picked, the step, and a "Your hero" preview that fills in as you pick
      (stats with the key ones marked, Hit Points, what the class gives at level 1, a Library
      link). Tablet turns the rail into a strip; phones get a progress strip and no preview.
- [x] The app bar names the builder and step and offers Discard, which asks first once anything
      is picked (Reconfigure: Cancel, back to the sheet). The Back / status / Continue footer
      owns the bottom on every size.
- [x] Steps you haven't reached yet are no longer marked done.
- [x] The footer says what the current step still needs ("To continue: Choose a hero class")
      before showing the picks so far; long Nimble class names keep their card margins.

## 2026-12-08 — Redesign: library

- [x] The Library is three panes (redesign `Lib*`): a rail with the sections, the system picker and
      the section's filters; the list; and a detail pane that replaces the modals. Rules, Classes
      and Documents give the detail the wider column.
- [x] The search moves into the app bar (over the list on phones). On tablet the sections are a
      chip row (its edges fade while more chips are past them) and the filters open in a side
      drawer, the Filters button counting the ones on; on phones a bottom sheet.
- [x] Phones open an entry as a full-screen view with Back; Rules stays inline there.
- [x] Spells, Feats, Backgrounds and Species use one card list at every size, with a sort select,
      in place of the sortable tables. The open entry is marked in the list.
- [x] Documents is its own tab (`?doc=`): Upload in the header, the document's facts in the detail
      pane with Read, Report and Remove. Removing the open document closes it.
- [x] Removed the unused `useStuck` composable and `.sticky-bar` styles.

## 2026-12-08 — Redesign: settings

- Settings is one page of sections with a sticky list beside it that follows the scroll
  (Appearance, Dice, Notifications, AI providers, NPC suggestions, Account); a chip row on
  phones, theme previews 2×2 on tablets.
- Changes save as you make them; the bar says Saving… / Saved just now (Retry if it fails).
  The Save and Reset buttons and the separate live preview are gone: the app itself changes.
- Theme cards preview each theme in its own colours, corners and display face. Accent, dice and
  Primary Die colours share one picker (round swatches, an auto swatch, custom hex);
  Theme default replaces Reset to theme default.
- Manual dice can be switched here as well as in the account menu; Account shows who you're
  signed in as, with Sign out.

## 2026-12-08 — Redesign: campaigns, characters and join

- Campaigns: one row per table (system, live encounter state, round and who is acting, the
  party) with Open board or GM console, Journal and a ⋯ menu (Copy invite link for the GM, Open
  your hero); a rail with Invites (Accept / Decline), Join a table (paste an invite link) and,
  for a GM, Seats to fill (no players yet, players without a hero, invites waiting) with Copy
  invite link. The create form moved into a New campaign dialog (`CampaignCreateDialog`),
  opened from the page on desktop and the bar on tablet and phone; tablet puts the rail under
  the list.
- Characters: a grid of hero cards with their system and where each sits, then the tables your
  heroes are seated at; New hero in the header (desktop) or the bar. The blank-sheet dialog the
  PF2e and 5e builders link to (`?blank=`) moved here; `CharacterSlots` is gone.
- Join: the invite page in the new style.
- Shared: `useTables` (turn orders and rosters, live), `CampaignTableCard`, `CharacterCard` and
  `UiMenu`; the dashboard uses them too. Pure parts in `utils/campaigns.ts`
  (`tests/campaigns.test.ts`).

## 2026-12-08 — Redesign: dashboard

- Rebuilt the dashboard on the new shell (desktop: main column and a 360px rail; tablet: tables
  across the top, heroes beside a 300px rail; phone: the most pressing table, hero rows, Needs
  you). At the table: one card per campaign with its system, "In an encounter" (live from the
  turn order), the round and who is acting, the party and Open board / Open <hero> or GM
  console. Your heroes: portrait or sigil with "Acting now · <table>", the table, or "No table".
  Needs you: your turn, invites, unread chat per campaign and heroes without a backstory.
  Latest at your tables: the newest chat lines across campaigns. The document library panel
  is gone (it lives in Library); New hero sits in the rail on desktop and in the bar on tablet
  and phone (`CharacterNewHero`). Pure parts in `utils/dashboard.ts`, `tests/dashboard.test.ts`.

## 2026-12-08 — Redesign: app shell

- Replaced the 69px topbar with one full-width bar (48px desktop, 56px tablet, 52px phone;
  `AppBar`) and a phone bottom nav (Dashboard, Characters, Campaigns, Library, Me; `AppBottomNav`).
  The account menu is one component (`AppAccountMenu`, `AppAccountItems`) shared by the bar, the
  phone's Me sheet and the phone battle bar.
- The campaign board's bar is now the app's bar on every tab: the battle bar carries the logo and
  the account menu (with the app's sections), and Journal, Maps & images and NPCs use it too in
  place of their big header and underline tabs.
- Screens claim the bar or the phone's bottom with `useOwnChrome` (the board, the phone battle
  frame, the hero builders); toasts and notifications follow the chrome (`--bar-h`,
  `--bottom-ui`). The battle board's bottom tabs are built on the shared `AppBottomTabs`.

## 2026-12-07 — Battle board and table play

- Added leaving and rejoining an encounter, and blocked rests during encounters (`da2211a`).
  Leaving takes the hero out of combat (everything works as outside a fight, rests included)
  while the tracker keeps their place; rejoining restores the sheet exactly as it was when they
  left: HP, uses, spells, conditions and turn. While away, Rejoin is the only way back in (no New or Join
  encounter).
- Added a free dice roller on the sheet and board, with expressions, advantage/disadvantage,
  optional party chat posting, and a Skills dialog (`509b020`, `9b8da70`).
- Added stacking advantage and disadvantage for every kind of die in the dice roller (a lone die
  rolls two, a d20 group keeps one, other dice roll one more per level and drop the worst), on
  the skill checks dialog too (stacking in Nimble, once in 5e), with a Clear button; Nimble's
  Primary Die shows in its own colour in the dice tray (`ea57d71`, `f53550e`, `a6fde2a`,
  `52cc6a2`).
- Removed the Primary tag from Nimble's Primary Die in the dice tray (its colour marks it) and
  added a Primary Die colour to Settings: the colour across from the dice by default, a preset,
  or a custom hex, saved on the profile (`profiles.primary_dice_color`).
- Made the 3D dice throw 1.5× faster by default: Settings' 1× is now that pace
  (`DICE_BASE_SPEED` in `composables/useDiceAnimation.ts`), and the slider scales from it.
- Added ally healing and buffs across the three systems (`f8aad22`).
- Added shared summon tokens, multi-creature selection, GM keyboard shortcuts, and automatic
  skipping of slain monsters and dead heroes (`c189c50`, `b5fa4c9`, `42bce85`, `b65e617`,
  `fff040a`).
- Added player-private backstory, save and skill rolls, and Nimble target and odds controls
  (`cc8f4f3`, `1d58dd5`, `aecb9ed`).
- Reviewed Nimble conditions and polished board result banners, dice placement and layout
  (`06c9c08`, `0981822`).
- Fixed review findings on the release: a failed ally send keeps the healing or buff on offer
  and says so; PF2e Bless (always on the caster) offers itself for an ally too; a single-target
  5e buff sent to an ally comes off the caster, who keeps the Concentration; the automatic turn
  pass checks the round as well, so two GM tabs can't pass a lone survivor's turn twice; a 5e
  hero at Exhaustion 6 counts as dead (turns skip them); the GM's last monster roll no longer
  shows on another campaign's board; the death save help says a Stable hero stops rolling.

## 2026-12-06 — Board and sheet fixes

- Made GM HP changes visible immediately and kept monster rolls private to the GM's battle log.
- Fixed dialog wrapping, initiative button feedback, wounds/death-save help, Nimble copper, and
  equipped-weapon and armor behavior (`44c69cd`, `8637b9d`, `79f9a8d`, `fa9c357`).

## 2026-11-30 — 5e companions

- Added 5e companions, summons, and choices recorded during play, including conjuration spells
  (`05ed2a9`, `d745184`).

## 2026-11-26 — 5e builder, sheet, and battle board

- Added the data-driven 5e hero builder, level-up, Custom background, multiclassing, and
  Reconfigure (`1673351`, `48cb708`, `2a47b66`).
- Added the 5e play engine and Nimble-style sheet, including action economy, attacks, spells,
  features, conditions, death saves, rests, defenses, rerolls, and attack riders (`81eb762`,
  `c8c6dbc`, `4415e2f`, `67b16e1`).
- Added 5e heroes to the battle board, including the hero column, turn bar, and action tiles
  (`9fb17ed`).
- Expanded 5e Library content and organized spells and feats into folding sections (`f23d2d5`,
  `b7e21a8`, `f0011c2`).

## 2026-11-25 — Phase 8: PF2e level-up and sheet parity

- Added data-driven PF2e level-ups, level history, Reconfigure, archetypes, and inventory
  (`688c072`, `23bc614`, `447eedf`).
- Brought the PF2e sheet closer to the Nimble layout with shared panels, reactions, resources,
  attack cards, condition timing, and manual dice (`eca8f9d`, `9fe09a2`, `f1a5f42`).
- Added Library Rules, Spells, Classes, Feats, Backgrounds, and Species content across systems,
  including 5e SRD rules and player options (`1214480`, `bb943d7`, `2edea6f`, `59c55e1`,
  `d6d4b7a`).
- Added shared dice animations on the campaign board (`ebe7704`).

## 2026-11-24 — Phase 8: PF2e data and play

- Generated setting-neutral PF2e Remaster data from Archives of Nethys and built local rules
  references and library PDFs (`1d3b25e`, `ccea441`).
- Added the PF2e hero builder, play engine, spellcasting, and structured ability effects
  (`3e0b83a`, `aae3760`, `c5e3319`, `db5ee20`).
- Made the battle board available for 5e and PF2e and retired the classic Party page
  (`305ef9d`, `a6a4ca9`).
- Added armor and shield equipment handling (`f8711bc`).

## 2026-11-23 — Mobile battle board and analytics

- Added phone and tablet battle-board layouts for players, watchers, and GMs (`66bff02`,
  `a2465fe`, `1809a86`, `b3950fb`).
- Added opt-in site usage analytics and staff reports for the playtest (`e54de66`).

## 2026-11-19–2026-11-20 — Desktop battle board

- Added the desktop battle board's hero column, turn controls, action panel, encounter grid, and
  stat block (`4161715`, `083568b`, `e301671`, `95d8c79`).
- Added the GM token menu and Nimble/Classic initiative modes; seated players' sheets follow the
  GM's encounter (`0ffd39b`, `dd9f999`).
- Renamed the player-facing Lore Master to Scribe (`2fb3cf0`).

## 2026-11-18 — Nimble Reconfigure

- Added Reconfigure from an earlier level, including the hero's level 1 choices (`a5754cf`,
  `a979e40`).

## 2026-11-17 — Quick actions and Lore Master

- Improved the party quick-action panel's availability messages, keyboard focus, touch targets,
  accessibility, and result announcements; separated battle-log lines from chat (`902de57`).
- Added the Lore Master AI chat, with role-specific context and an optional free agent
  (`5c8315d`, `353b2f0`).
- Added Nimble table-play rules for combat, resources, rests, and inventory (`fecbf97`).

## 2026-11-12 — Phase 7: Campaign board revamp

- Added routed campaign and GM boards, a shared initiative strip, journal sections, private chat,
  map panning, and NPC/bestiary journal entries (`e03cad6`).
- Added NPC management, the shared pool, site feature switches, and the AI-assisted NPC generator
  (`652dc14`, `f001113`, `691dce9`).

## 2026-11-11 — Phase 6.2: Nimble sheet redesign

- Added Nimble vitals, action and reaction tracking, class resources, mana, concentration,
  conditions, attacks, spell use, and inventory tracking (`4187b51`).
- Added character backstories, journal and message notifications, character names in messages,
  and navigation between character sheets and the campaign board (Phase 6.3, `3182e1e`).

## 2026-11-10 — Phase 6: Nimble heroes

- Added typed Nimble class, subclass, ancestry, and background data, a hero builder, level-by-level
  progression, class sigils, and data-driven level-up (`6cf32c8`).
- Added level-up and subclass feedback improvements, including editable HP gain and level history.

## 2026-11-09 — Phases 1–5: Lantern overhaul

- Rebuilt the app with themes, authentication, settings, character sheets, campaigns, a library,
  administration, and Supabase row-level security (`aa27cc7`).
- Configured the hosted database and Vercel deployment (`98f18f0`, `8415dd1`).
- Completed the initial UI review and production deployment; later additions to characters and
  the Library are recorded above rather than attributed to the initial overhaul.
