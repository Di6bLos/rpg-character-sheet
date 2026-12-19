<script setup lang="ts">
// The battle board's action panel (centre column): every action of the player's hero as
// a tile, filtered to Ready now (the default), All or a category, with a search box.
// The tiles come from useBattleActions (Nimble), useBattleDnd5eActions (5e) or
// useBattlePf2eActions (PF2e: Strikes at the turn's MAP, abilities, basic and skill actions,
// reactions, attack spells; a Damage / Critical row after a Strike lands, the sheet's Spells
// panels folded under the tiles for slots, focus and other spells) and the sections
// from sectionsFor, so Ready now, All and the sheet agree; clicking does what the sheet does
// and posts to party chat. A Nimble hero gets the sheet's Target row and the Taunted /
// Frightened chips with the Disadvantage / Advantage steppers (the same state the tiles roll
// with). A 5e hero also gets the sheet's Target row and the next attack's
// Advantage / Disadvantage above the tiles with the sheet's pre-roll buys (Luck Point, Tides of
// Chaos), a dice entry while a Manual dice roll waits, and "Heal yourself" after a healing
// spell. A PF2e hero gets the sheet's Target row, Fortune / Misfortune and its Attack (MAP) and
// Circumstance steppers.
import type { BattleTile } from '~/composables/useBattleActions'
import type { AnySheet, Pf2eSheet } from '~/types/sheets'
import { readyNote, sectionsFor, type ActionFilter } from '~/utils/battleActions'

defineProps<{
  /**
   * Phone and tablet layouts: two tiles per row (three on a tablet 1024px or wider),
   * touch-sized filter chips that scroll sideways.
   */
  compact?: boolean
  /**
   * Phone frame: the panel takes its natural height (the phone's tab scrolls, not the list)
   * and the tiles open their details as a bottom sheet instead of a popover.
   */
  sheet?: boolean
}>()

const FILTER_KEY = 'lantern-battle-filter'
const FILTERS: ActionFilter[] = ['ready', 'all', 'attack', 'spell', 'react', 'ability']

const { canEdit, draft } = useSheet<AnySheet>()
const undo = useActionUndo()
const battleResult = useBattleResult()
// On touch (touch desktops too) the filter chips and search are touch-sized too.
const { touch } = useBoardLayout()
const announce = useAnnounce()
/** The solo screen posts nowhere (useAnnounce goes to a chat that drops it). */
const solo = useSoloBattle()

/** The hero's system, fixed for this panel's life (HeroScope remounts it for a new hero). */
const dnd5e = draft.value.system === 'dnd5e'
const pf2e = draft.value.system === 'pf2e'
const pfSheet = computed(() => draft.value.sheet as Pf2eSheet)
/** PF2e: the Spells panels the board keeps (slots, focus, other spells; they fill the spell tiles). */
const pfSpells = computed(() => !!(pfSheet.value.spellcasting || pfSheet.value.focusSpells?.length))

/** Nimble's tiles with the note under Ready now. */
function nimbleTiles() {
  const n = useBattleActions({ onResult: announce })
  return {
    ...n,
    note: computed(() =>
      readyNote(n.actions.value, {
        onTurn: n.onTurn.value,
        actionsLeft: n.actionsLeft.value,
        mana: n.mana.value,
      }),
    ),
  }
}

const five = dnd5e ? useBattleDnd5eActions({ onResult: announce }) : null
const pf = pf2e ? useBattlePf2eActions({ onResult: announce }) : null
const nim = dnd5e || pf2e ? null : nimbleTiles()

// A buff or healing spell just cast: the healing or buff for a seated ally (SheetAllyOffer),
// as the sheet's spell card offers it.
const casting5e = dnd5e ? useDnd5eCasting() : null
const nimbleAlly = dnd5e || pf2e ? null : useNimbleAllyOffer()
const allyNow = computed(() => {
  if (casting5e) {
    const h = casting5e.healed.value
    const fx = casting5e.allyFx.value
    if (!h && !fx) return null
    const slug = (h?.key ?? fx?.key ?? '').replace(/^spell:/, '')
    return {
      spell: fx?.spell ?? casting5e.defOf(slug)?.name ?? 'Spell',
      heal: h?.amount,
      dying: null,
      effect: fx?.effect ?? null,
    }
  }
  const o = nimbleAlly?.value
  return o && o.hero === draft.value.id
    ? { spell: o.spell, heal: o.heal, dying: o.dying, effect: o.effect ?? null }
    : null
})
function allySent(line: string, what: 'heal' | 'effect') {
  if (casting5e) casting5e.allySent(line, what)
  else if (nimbleAlly) allyOfferSent(nimbleAlly, what)
  announce(line)
}

/** Nimble: the GM's Advantage / Disadvantage calls, on the folded summary so they show. */
const nimbleOdds = dnd5e || pf2e ? null : useAttackOdds()
const oddsNote = computed(() => {
  const o = nimbleOdds?.value
  if (!o) return ''
  const net = o.advantage - o.disadvantage
  if (net > 0) return `+${net} advantage`
  if (net < 0) return `+${-net} disadvantage`
  return ''
})
const source: {
  actions: ComputedRef<BattleTile[]>
  onTurn: ComputedRef<boolean>
  note: ComputedRef<string>
  lastResult: Ref<string>
  lastDetail: Ref<string>
} = five ?? pf ?? nim!
const { actions, onTurn, note, lastResult, lastDetail } = source

function savedFilter(): ActionFilter {
  try {
    const v = localStorage.getItem(FILTER_KEY)
    return FILTERS.find((f) => f === v) ?? 'ready'
  } catch {
    return 'ready'
  }
}

const filter = ref<ActionFilter>(savedFilter())
watch(filter, (f) => {
  try {
    localStorage.setItem(FILTER_KEY, f)
  } catch {
    // Storage blocked: the filter just isn't remembered.
  }
})
const query = ref('')

/** The tile whose details are open (touch); it stays in Ready now while they are. */
const openKey = ref<string | null>(null)
function onDetails(key: string, open: boolean) {
  if (open) openKey.value = key
  else if (openKey.value === key) openKey.value = null
}
const sections = computed(() =>
  sectionsFor(actions.value, filter.value, query.value, onTurn.value, openKey.value),
)
const readyCount = computed(() =>
  sectionsFor(actions.value, 'ready', query.value, onTurn.value).reduce(
    (n, s) => n + s.actions.length,
    0,
  ),
)
const byKey = computed(() => new Map(actions.value.map((a) => [a.key, a])))
const empty = computed(() =>
  query.value.trim()
    ? 'No action matches that search.'
    : filter.value === 'ready'
      ? 'Nothing you can use right now.'
      : 'No actions here.',
)
</script>

<template>
  <section
    class="panel actions"
    :class="{
      'actions--compact': compact,
      'actions--sheet': sheet,
      'actions--touch': touch,
    }"
    aria-labelledby="battle-actions-h"
  >
    <h2 id="battle-actions-h" class="sr-only">Actions</h2>
    <details v-if="five" class="actions__target">
      <summary>Target &amp; odds</summary>
      <Dnd5eTargetAc />
      <SheetSituation
        chips-label="Next attack"
        :chips="five.chips.value"
        :steppers="[]"
        @toggle="five.toggleMode"
      />
      <Dnd5eAfterRoll pre />
    </details>
    <details v-else-if="pf" class="actions__target">
      <summary>Target &amp; odds</summary>
      <Pf2eTargetAc />
      <SheetSituation
        chips-label="Next attack"
        :chips="pf.chips.value"
        :steppers="pf.steppers.value"
        @toggle="pf.toggleMode"
        @step="pf.step"
      />
    </details>
    <details v-else class="actions__target">
      <summary>
        Target &amp; odds<span v-if="oddsNote" class="actions__odds"> · {{ oddsNote }}</span>
      </summary>
      <NimbleQuarry />
      <NimbleTargetArmor />
      <NimbleAttackSituation />
    </details>
    <BattleActionFilters v-model:filter="filter" v-model:query="query" :ready-count="readyCount" />
    <p v-if="filter === 'ready'" class="actions__note">{{ note }}</p>
    <div class="actions__list">
      <section v-for="s in sections" :key="s.id" class="actions__group">
        <h3 class="actions__title">{{ s.title }}</h3>
        <div class="actions__tiles">
          <template v-for="t in s.actions" :key="t.key">
            <BattleActionTile
              v-if="byKey.get(t.key)"
              :action="byKey.get(t.key)!"
              :show-reason="filter !== 'ready'"
              :readonly="!canEdit"
              :sheet="sheet"
              @details="(open: boolean) => onDetails(t.key, open)"
            />
          </template>
        </div>
      </section>
      <p v-if="!sections.length" class="actions__empty">{{ empty }}</p>
      <!-- PF2e: the sheet's Spells panels (slots, focus, every spell); mounted while folded,
           since they fill the spell tiles above. -->
      <details v-if="pf && (pfSpells || pfSheet.archetypeCasting?.length)" class="actions__spells">
        <summary>Spells, slots &amp; focus</summary>
        <Pf2eSheetSpells v-if="pfSpells" />
        <Pf2eSheetSpells
          v-for="c in pfSheet.archetypeCasting ?? []"
          :key="c.archetype"
          :archetype="c.archetype"
        />
      </details>
    </div>
    <div
      v-if="pf?.damage.value"
      class="actions__damage"
      role="group"
      :aria-label="`${pf.damage.value.name} damage`"
    >
      <span>{{ pf.damage.value.name }}: roll damage</span>
      <button
        type="button"
        class="btn btn--sm"
        :class="{ 'btn--ghost': pf.damage.value.crit }"
        :disabled="!canEdit"
        @click="pf.damage.value.roll(false)"
      >
        Damage
      </button>
      <button
        type="button"
        class="btn btn--sm"
        :class="{ 'btn--ghost': !pf.damage.value.crit }"
        :disabled="!canEdit"
        @click="pf.damage.value.roll(true)"
      >
        Critical
      </button>
    </div>
    <NimbleDiceEntry
      v-if="pf?.prompt.value"
      :label="pf.prompt.value"
      action="Roll"
      :disabled="!canEdit"
      @submit="pf.submitDice"
    />
    <NimbleDiceEntry
      v-if="nim?.prompt.value"
      :label="nim.prompt.value"
      :action="nim.promptAction.value"
      :disabled="!canEdit"
      @submit="nim.submitDice"
    />
    <NimbleDiceEntry
      v-if="five?.prompt.value"
      :label="five.prompt.value"
      action="Roll"
      :disabled="!canEdit"
      @submit="five.submitDice"
    />
    <button
      v-if="five && five.healed.value > 0"
      type="button"
      class="btn btn--ghost btn--sm actions__heal"
      :disabled="!canEdit"
      @click="five.healSelf"
    >
      Heal yourself {{ five.healed.value }}
    </button>
    <SheetAllyOffer
      v-if="allyNow"
      class="actions__heal"
      :spell="allyNow.spell"
      :heal="allyNow.heal"
      :dying="allyNow.dying"
      :effect="allyNow.effect"
      :disabled="!canEdit"
      @sent="allySent"
    />
    <!-- The phone shows it in its own result bar under the tab. -->
    <BattleResultBanner
      v-if="!sheet"
      :text="lastResult"
      :detail="lastDetail"
      :note="solo ? '' : 'Posted to party chat'"
      :seq="battleResult.seq.value"
      :hold="!!(draft.sheet as { ownDice?: boolean }).ownDice || !!pf?.prompt.value"
      :undo-label="undo?.label.value ?? ''"
      @undo="undo?.undo()"
    />
  </section>
</template>

<style scoped lang="scss">
.actions__spells {
  margin-top: 6px;

  > summary {
    cursor: pointer;
    padding: 6px 0;
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--panel-muted);
  }

  > :deep(.panel) {
    margin-top: 8px;
  }
}

.actions__damage {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 13px;

  > span {
    flex: 1 1 auto;
  }
}

.actions__odds {
  color: var(--accent);
}

.actions {
  flex: 1 1 0;
  min-height: 240px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
}

.actions__target {
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 13px;

  > summary {
    cursor: pointer;
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--page-muted);
  }

  &[open] > summary {
    margin-bottom: 4px;
  }
}

.actions__heal {
  align-self: flex-start;
}

.actions__note {
  margin: 0;
  font-size: 12px;
  color: var(--page-muted);
}

.actions__list {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-right: 2px;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

.actions__title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 6px;
  font-family: var(--font-body, inherit);
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--page-muted);

  &::after {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--line);
  }
}

.actions__tiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 6px;
}

.actions__empty {
  margin: 0;
  font-size: 13px;
  color: var(--page-muted);
}

// --- Compact (phone, tablet) -------------------------------------------------------------
.actions--compact {
  padding: 12px;

  .actions__tiles {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

// A tablet 1024px or wider (landscape) has room for three per row.
@media (min-width: 1024px) {
  .actions--compact:not(.actions--sheet) .actions__tiles {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

// One row of chips that scrolls sideways, the search after them; both touch-sized.
// The search is 16px so phones don't zoom in when it takes focus.
.actions--compact,
.actions--touch {
  // Tiles are 44px touch targets, 8px apart.
  .actions__tiles {
    gap: 8px;
  }

  :deep(.act__btn) {
    min-height: 44px;
  }

  :deep(.filters__chip) {
    min-height: 44px;
    padding: 0 14px;
    font-size: 13px;
  }

  :deep(.filters__search) {
    min-height: 44px;
    flex-basis: 96px;
    font-size: 16px;

    &:focus,
    &:not(:placeholder-shown) {
      flex-basis: 150px;
    }
  }
}

// --- Sheet (phone) ---------------------------------------------------------------------
// The phone's tab scrolls, so the panel takes its natural height.
.actions--sheet {
  flex: none;
  min-height: 0;

  .actions__list {
    flex: none;
    overflow: visible;
    padding-right: 0;
  }
}
</style>
