<script setup lang="ts">
// The player's hero on the battle board (left column), top to bottom: who they are,
// HP and Wounds, Armor / Speed / Init / Hit dice, stats with save marks, mana or the class
// resource (with its controls from the sheet's resource panel: Rage, Fury and Judgment dice,
// Power dice, moves), the spell held in Concentration with End (as the 5e Hero), conditions,
// summons, and rests. Runs inside HeroScope's
// sheet editor and uses the sheet's own rules (composables and utils); read-only
// when the player can't edit. On touch every one-tap control here and in its parts is a
// 44px target with 8px between neighbours (the phone's Hero tab, tablets). Compact
// (phone): an Actions row with "+1 extra action", which the phone's one-row turn bar
// has no room for. Under the tiles, the body armor worn (armor inventions included), as the
// Inventory panel's Equip sets it.
import type { NimbleSheet, NimbleStat } from '~/types/sheets'
import { sign } from '~/utils/dice'
import { armorPiece, armorValue, wearItem } from '~/utils/nimbleItems'
import { endConcentration, isDead } from '~/utils/nimblePlay'

defineProps<{ compact?: boolean }>()

const { draft, canEdit, portrait, say } = useSheet<NimbleSheet>()
const { touch } = useBoardLayout()
// Statuses other heroes give and the GM's changes are applied by HeroScope (HeroLive).
const sheet = computed(() => draft.value.sheet)
const { diceLeft, speed, armor } = useNimbleVitals()

const dead = computed(() => isDead(sheet.value))
const identity = computed(() =>
  [
    [sheet.value.lineage, sheet.value.class].filter(Boolean).join(' '),
    sheet.value.subclass,
    `Lvl ${draft.value.level}`,
  ]
    .filter(Boolean)
    .join(' · '),
)

const tiles = computed(() => [
  {
    label: 'Armor',
    value: String(armor.value.value),
    title: armor.value.title,
    changed: armor.value.changed,
  },
  {
    label: 'Speed',
    value: String(speed.value.value),
    title: speed.value.note || 'Spaces per move',
    changed: speed.value.changed,
  },
  { label: 'Init', value: sign(sheet.value.initMod), title: 'Added to your Initiative roll' },
  {
    label: 'Hit dice',
    value: `${diceLeft.value}/${sheet.value.hitDice}`,
    title: `d${sheet.value.hitDie} each; they come back on a Safe Rest`,
  },
])

// --- Worn body armor: one at a time, chosen from the inventory -----------------------
const uid = useId()
const bodyArmor = computed(() =>
  sheet.value.inventory.flatMap((item, index) => {
    const piece = armorPiece(sheet.value, item)
    if (!piece || piece.shield) return []
    const value = armorValue(piece.formula, sheet.value.stats)
    return [{ index, item, label: `${item.name} (${value ?? piece.formula})` }]
  }),
)
const wornIndex = computed(() => String(bodyArmor.value.find((b) => b.item.worn)?.index ?? ''))
function wear(event: Event) {
  if (!canEdit.value) return
  const pick = (event.target as HTMLSelectElement).value
  const target = pick
    ? bodyArmor.value.find((b) => String(b.index) === pick)?.item
    : bodyArmor.value.find((b) => b.item.worn)?.item
  if (target) say(wearItem(sheet.value, target, draft.value.level))
}

// --- Mana or the class resource ---------------------------------------------------
const { hasMana, resource, resourceValue } = useNimbleResource()

function setMana(value: number) {
  if (!canEdit.value) return
  const m = sheet.value.mana
  m.current = Math.max(0, Math.min(m.max, value))
}

// --- Concentration: the spell held, ended as the sheet's Spells panel does ---------
const concentrating = computed(() => sheet.value.concentration.trim())
function stopConcentrating() {
  if (!canEdit.value) return
  const ended = endConcentration(sheet.value).trim()
  if (ended) say(ended)
}

// --- Actions (compact): the turn bar's +1, from the same turn steps ------------------
const { leftText: actionsText, extraAction } = useTurnSteps({ onResult: useAnnounce() })

// --- Stats: a click rolls the save (result bar and party chat) -----------------------
const checks = useBoardChecks()
function rollSave(k: NimbleStat) {
  const c = checks.saves.value.find((x) => x.name === k)
  if (c) checks.roll(c)
}
const STATS: NimbleStat[] = ['STR', 'DEX', 'INT', 'WIL']
const stats = computed(() =>
  STATS.map((k) => {
    const mode = checks.saves.value.find((x) => x.name === k)?.mode ?? ''
    return {
      k,
      v: sign(sheet.value.stats[k]),
      mode,
      label: mode === 'adv' ? `${k} ▲` : mode === 'dis' ? `${k} ▼` : k,
      title:
        mode === 'adv'
          ? `Roll a ${k} save (with advantage)`
          : mode === 'dis'
            ? `Roll a ${k} save (with disadvantage)`
            : `Roll a ${k} save`,
    }
  }),
)
</script>

<template>
  <section class="panel hero" :class="{ 'hero--touch': touch }" aria-label="Your hero">
    <header class="hero__id">
      <UiAvatar
        :name="draft.name"
        :src="portrait"
        :class-slug="sheet.classSlug || null"
        :dead="dead"
        :size="38"
      />
      <div class="hero__who">
        <h2 class="hero__name">
          {{ draft.name }}<span v-if="dead" class="hero__dead"> (dead)</span>
        </h2>
        <div class="hero__sub">{{ identity }}</div>
      </div>
    </header>

    <BattleHeroHp />

    <div class="hero__tiles">
      <div v-for="t in tiles" :key="t.label" class="hero__tile" :title="t.title">
        <b :class="{ 'is-changed': t.changed }">{{ t.value }}</b>
        <span>{{ t.label }}</span>
      </div>
    </div>

    <label v-if="bodyArmor.length" class="hero__armor" :for="`${uid}-armor`">
      <span class="sect">Wearing</span>
      <select
        :id="`${uid}-armor`"
        class="input"
        :value="wornIndex"
        :disabled="!canEdit"
        @change="wear"
      >
        <option value="">No armor</option>
        <option v-for="b in bodyArmor" :key="b.index" :value="String(b.index)">
          {{ b.label }}
        </option>
      </select>
    </label>

    <div class="hero__block">
      <span class="sect">Stats &amp; saves</span>
      <div class="hero__stats">
        <button
          v-for="s in stats"
          :key="s.k"
          type="button"
          class="hero__stat"
          :class="s.mode && `hero__stat--${s.mode}`"
          :title="s.title"
          :aria-label="`${s.title}, ${s.v}`"
          :disabled="!canEdit"
          @click="rollSave(s.k)"
        >
          <b>{{ s.v }}</b>
          <span>{{ s.label }}</span>
        </button>
      </div>
    </div>

    <div v-if="hasMana" class="hero__mana">
      <BoardManaGauge class="hero__gauge" :mana="sheet.mana" :name="draft.name" />
      <button
        type="button"
        class="step hero__mini"
        aria-label="Spend 1 mana"
        :disabled="!canEdit || sheet.mana.current <= 0"
        @click="setMana(sheet.mana.current - 1)"
      >
        −
      </button>
      <button
        type="button"
        class="step hero__mini"
        aria-label="Regain 1 mana"
        :disabled="!canEdit || sheet.mana.current >= sheet.mana.max"
        @click="setMana(sheet.mana.current + 1)"
      >
        +
      </button>
    </div>
    <div v-if="resource" class="hero__res">
      <span class="title-help">
        <span class="sect">{{ resource.name }}</span>
        <UiHelp v-if="resource.desc" :label="`About ${resource.name}`" :text="resource.desc" />
      </span>
      <b>{{ resourceValue }}</b>
    </div>
    <NimbleSheetResources v-if="resource" only="resource" />

    <div v-if="concentrating" class="hero__conc">
      <span
        >Concentrating on <strong>{{ concentrating }}</strong></span
      >
      <button
        type="button"
        class="btn btn--ghost btn--sm"
        :disabled="!canEdit"
        @click="stopConcentrating"
      >
        End
      </button>
    </div>

    <div v-if="compact" class="hero__acts">
      <span class="sect">Actions</span>
      <span class="hero__acts-left" role="status">{{ actionsText }}</span>
      <button
        type="button"
        class="btn btn--ghost btn--sm hero__extra"
        title="An ally or ability gave you an extra action (Stim Pack, Chorus of Champions…); it lasts until your turn ends."
        :disabled="!canEdit"
        @click="extraAction"
      >
        +1 extra action
      </button>
    </div>

    <BattleHeroConditions />
    <BattleHeroSummons />

    <BattleHeroRest />
  </section>
</template>

<style scoped lang="scss">
@use '../../assets/styles/battle-hero';

.hero__armor {
  display: flex;
  align-items: center;
  gap: 8px;

  .input {
    flex: 1 1 auto;
    min-width: 0;
    padding: 4px 8px;
    font-size: 13px;
  }
}

.hero--touch .hero__armor .input {
  min-height: 44px;
}

.hero__conc {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
  padding: 6px 10px;
  border-radius: min(var(--radius-control), 8px);
  border: 1px solid var(--secondary);
  background: color-mix(in srgb, var(--secondary) 12%, transparent);
}

.hero__mana {
  display: flex;
  align-items: center;
  gap: 4px;
}

.hero__gauge {
  flex: 1 1 auto;
  min-width: 0;

  :deep(.mana__bar) {
    max-width: none;
  }
}

.hero__mini {
  width: 24px;
  height: 24px;
  font-size: 14px;

  // Fading the whole button lost the glyph on Cursed parchment; mute the glyph instead.
  &:disabled {
    opacity: 1;
    color: var(--page-muted);
  }
}

.hero__res {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
}

.hero__acts {
  display: flex;
  align-items: center;
  gap: 8px;
}

.hero__acts-left {
  flex: 1 1 auto;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

.hero__extra {
  min-height: 44px;
  padding: 0 14px;
}

// --- Touch ------------------------------------------------------------------------------
// 44px targets, 8px apart. The parts (HeroHp, HeroConditions, HeroRest) are styled from
// here so the desktop column keeps its compact sizes. The amount field is 16px so phones
// don't zoom in when it takes focus.
.hero--touch {
  gap: 10px;
  padding: 12px 14px;

  .hero__mana {
    gap: 8px;
  }

  .hero__mini,
  :deep(.hp__mini),
  :deep(.hp__ctl .step) {
    width: 44px;
    height: 44px;
    font-size: 18px;
  }

  :deep(.hp__ctl),
  :deep(.hp__tempctl),
  :deep(.cond__chips),
  :deep(.rest__btns) {
    gap: 8px;
  }

  // The 16px value would clip the placeholder in a narrow column (240px, its minimum).
  :deep(.hp__amt) {
    min-height: 44px;
    padding-inline: 4px;
    font-size: 16px;

    &::placeholder {
      font-size: 13px;
    }
  }

  :deep(.hp__crit),
  :deep(.hp__notice .btn),
  .hero__conc .btn,
  :deep(.cond__add),
  :deep(.cond__chip),
  :deep(.rest__btns .btn) {
    min-height: 44px;
  }

  :deep(.cond__add) {
    padding: 0 14px;
  }

  :deep(.cond__chip) {
    padding: 0 14px;
    font-size: 13px;
  }

  // Wounds: each button is an upright 44px square to tap, 8px apart; the 20px diamond is
  // drawn inside it (::before), so the target stays square while the mark stays small.
  :deep(.hp__wounds) {
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
  }

  :deep(.wound) {
    position: relative;
    width: 44px;
    height: 44px;
    margin: 0;
    transform: none;
    border: 0;
    border-radius: 0;
    background: transparent;

    &::before {
      content: '';
      position: absolute;
      inset: 12px;
      transform: rotate(45deg);
      border: 1px solid var(--line-strong);
      border-radius: 2px;
    }

    &[aria-pressed='true'] {
      background: transparent;

      &::before {
        background: var(--danger);
        border-color: var(--danger);
      }
    }

    &:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: -4px;
    }
  }
}
</style>
