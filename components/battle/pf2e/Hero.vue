<script setup lang="ts">
// A PF2e hero on the battle board (left column; the phone's Hero tab; Solo), the Nimble and 5e
// Heroes' twin, top to bottom: who they are, HP with Crit, Shield Block, Dying / Wounded /
// Doomed and typed damage (HeroHp), AC / Speed / Initiative / Class DC, the
// shield with Raise shield, the saves and Perception (a tap rolls them, useBoardChecks), the
// turn's actions and reaction on the phone (its one-row turn bar has no room), Hero and Focus
// Points, the hero's toggles (Rage, Hunt Prey, Panache…), conditions and persistent damage (Edit
// opens the sheet's own Conditions and Defenses panels), and Time passes / Rest for the night.
// Runs inside HeroScope's sheet editor with the sheet's own rules (usePf2eVitals,
// utils/pf2ePlay.ts, utils/pf2eEffects.ts); read-only when the player can't edit. On touch every
// one-tap control is a 44px target.
import type { Pf2eSheet } from '~/types/sheets'
import { activeEffects, ownEffects, toggleEffect } from '~/utils/pf2eEffects'
import { shieldAc } from '~/utils/pf2ePlay'
import { conditionLabels } from '~/utils/roster'

defineProps<{ compact?: boolean }>()

const { draft, canEdit, portrait, say } = useSheet<Pf2eSheet>()
const { touch } = useBoardLayout()
const {
  sheet,
  dead,
  ac,
  acTitle,
  hasShield,
  broken,
  shieldPct,
  toggleShield,
  tiles: vitalTiles,
  setHero,
  rest,
  restBlocked,
  restOpen,
  confirmRest,
  claim,
  resultIn,
} = usePf2eVitals()
const { model: turn } = usePf2eTurnSteps()
const checks = useBoardChecks()

const identity = computed(() =>
  [
    [sheet.value.lineage, sheet.value.class].filter((x) => x?.trim()).join(' '),
    `Lvl ${draft.value.level}`,
  ]
    .filter(Boolean)
    .join(' · '),
)

const SHORT: Record<string, string> = { Initiative: 'Init' }
const tiles = computed(() => [
  {
    label: 'AC',
    value: String(ac.value.value),
    title: acTitle.value,
    changed: ac.value.changed,
  },
  ...vitalTiles.value.map((t) => ({
    label: SHORT[t.label] ?? t.label,
    value: t.value.replace(/ ?(ft\.?|feet)$/, ''),
    title: t.why,
    changed: t.changed,
  })),
])

const shieldLabel = computed(() =>
  broken.value
    ? 'Broken'
    : sheet.value.shield.raised
      ? `Raised +${shieldAc(sheet.value)}`
      : 'Raise shield',
)

// --- Focus Points and the hero's own toggles (as the sheet's Resources panel) ----------
function setFocus(n: number) {
  if (!canEdit.value) return
  sheet.value.focus.current = sheet.value.focus.current === n ? n - 1 : n
}

const toggles = computed(() => ownEffects(sheet.value).filter((e) => e.mode === 'toggle'))
const on = computed(() => new Set(sheet.value.effects?.on ?? []))
const values = computed(() => new Map(activeEffects(sheet.value).map((a) => [a.def.name, a.value])))

function toggle(name: string) {
  if (canEdit.value)
    claim(`res:${name}`, () => say(toggleEffect(sheet.value, name, draft.value.level)))
}

// --- Conditions and persistent damage -------------------------------------------------
const conditionsOpen = ref(false)
const chips = computed(() => [
  ...conditionLabels(sheet.value.conditions, 'pf2e', sheet.value.conditionValues).map((label) => ({
    key: `c:${label}`,
    label,
    status: false,
  })),
  ...(sheet.value.persistent ?? []).map((p) => ({
    key: `p:${p.type}`,
    label: `Persistent ${p.dice} ${p.type}`,
    status: true,
  })),
])
</script>

<template>
  <section class="panel hero" :class="{ 'hero--touch': touch }" aria-label="Your hero">
    <header class="hero__id">
      <UiAvatar :name="draft.name" :src="portrait" :dead="dead" :size="38" />
      <div class="hero__who">
        <h2 class="hero__name">
          {{ draft.name }}<span v-if="dead" class="hero__dead"> (dead)</span>
        </h2>
        <div class="hero__sub">{{ identity }}</div>
      </div>
    </header>

    <BattlePf2eHeroHp />

    <div class="hero__tiles">
      <UiTooltip v-for="t in tiles" :key="t.label" :title="`${t.label} ${t.value}`" :text="t.title">
        <div class="hero__tile" tabindex="0">
          <b :class="{ 'is-changed': t.changed }">{{ t.value }}</b>
          <span>{{ t.label }}</span>
        </div>
      </UiTooltip>
    </div>

    <div v-if="hasShield" class="hero__res hero__shield">
      <span class="hero__res-name" :title="sheet.shield.name">{{ sheet.shield.name }}</span>
      <span class="hero__res-ctl">
        <span
          class="hero__shieldhp"
          :title="`Hardness ${sheet.shield.hardness}, HP ${sheet.shield.hp} / ${sheet.shield.hpMax}, Broken Threshold ${sheet.shield.bt}`"
        >
          <span class="meter meter--thin"><span :style="{ width: shieldPct + '%' }" /></span>
          <small
            >{{ sheet.shield.hp }}/{{ sheet.shield.hpMax }} · H{{ sheet.shield.hardness }}</small
          >
        </span>
        <button
          type="button"
          class="btn btn--ghost btn--sm hero__raise"
          :aria-pressed="sheet.shield.raised && !broken"
          :disabled="!canEdit || broken"
          :title="
            broken
              ? 'Broken (HP at or below its Broken Threshold): it can’t be raised until Repaired'
              : `${sheet.shield.name}: Raise a Shield (1 action) for its bonus until your next turn`
          "
          @click="toggleShield"
        >
          {{ shieldLabel }}
        </button>
      </span>
    </div>

    <div class="hero__block">
      <span class="sect">Saves &amp; Perception</span>
      <div class="hero__stats hero__stats--four">
        <button
          v-for="c in checks.saves.value"
          :key="c.key"
          type="button"
          class="hero__stat"
          :title="`Roll ${c.name} ${c.value}`"
          :aria-label="`Roll ${c.name} ${c.value}`"
          :disabled="!canEdit"
          @click="checks.roll(c)"
        >
          <b>{{ c.value }}</b>
          <span>{{ c.sub }}</span>
        </button>
      </div>
    </div>

    <div v-if="compact" class="hero__block">
      <span class="sect">This turn · {{ turn.leftText }}</span>
      <BattleDnd5eEconomy :turn="turn" compact />
      <span v-if="turn.note" class="hero__note">{{ turn.note }}</span>
    </div>

    <div class="hero__block">
      <span class="sect">Points</span>
      <div class="hero__res">
        <span
          class="hero__res-name"
          title="Spend 1 to reroll a check, or all of them to avoid death (Player Core p. 413)"
          >Hero Points</span
        >
        <span class="hero__pts" role="group" :aria-label="`${sheet.heroPoints} of 3 Hero Points`">
          <button
            v-for="n in 3"
            :key="n"
            type="button"
            class="hero__pt hero__pt--hero"
            :aria-label="`Hero Point ${n}`"
            :aria-pressed="sheet.heroPoints >= n"
            :disabled="!canEdit"
            @click="setHero(n)"
          />
        </span>
      </div>
      <div v-if="sheet.focus.max > 0" class="hero__res">
        <span class="hero__res-name" :title="sheet.focus.note || undefined">Focus Points</span>
        <span
          class="hero__pts"
          role="group"
          :aria-label="`${sheet.focus.current} of ${sheet.focus.max} Focus Points`"
        >
          <button
            v-for="n in sheet.focus.max"
            :key="n"
            type="button"
            class="hero__pt"
            :aria-label="`Focus Point ${n}`"
            :aria-pressed="sheet.focus.current >= n"
            :disabled="!canEdit"
            @click="setFocus(n)"
          />
        </span>
      </div>
    </div>

    <div v-if="toggles.length" class="hero__block">
      <span class="sect">Abilities on</span>
      <div v-for="e in toggles" :key="e.name" class="hero__res">
        <span class="title-help hero__res-name">
          <span>{{ e.name }}</span>
          <UiHelp v-if="e.note" :label="`About ${e.name}`" :text="e.note" />
        </span>
        <button
          type="button"
          class="btn btn--ghost btn--sm hero__toggle"
          :aria-pressed="on.has(e.name)"
          :title="
            on.has(e.name)
              ? `End ${e.name}`
              : `Turn ${e.name} on (using it from Actions also pays its cost)`
          "
          :disabled="!canEdit"
          @click="toggle(e.name)"
        >
          {{ on.has(e.name) ? (values.get(e.name) ? `On · +${values.get(e.name)}` : 'On') : 'Off' }}
        </button>
      </div>
      <p v-if="resultIn('res:')" class="hero__note" role="status">{{ resultIn('res:') }}</p>
    </div>

    <div class="hero__block">
      <div class="hero__head">
        <span class="sect">Conditions</span>
        <button
          type="button"
          class="btn btn--ghost btn--sm hero__add"
          :disabled="!canEdit"
          @click="conditionsOpen = true"
        >
          Edit
        </button>
      </div>
      <div v-if="chips.length" class="hero__chips">
        <span
          v-for="c in chips"
          :key="c.key"
          class="hero__chip"
          :class="c.status ? 'hero__chip--status' : 'hero__chip--set'"
          >{{ c.label }}</span
        >
      </div>
      <p v-else class="hero__none">No conditions</p>
      <UiDialog v-model="conditionsOpen" title="Conditions" width="560px">
        <Pf2eSheetConditions />
        <h3 class="hero__dlg-h">Persistent damage &amp; resistances</h3>
        <Pf2eSheetDefenses />
      </UiDialog>
    </div>

    <div class="hero__block">
      <span class="sect">Time passes</span>
      <div class="hero__rest">
        <button
          type="button"
          class="btn btn--ghost btn--sm"
          :disabled="!canEdit"
          @click="rest('minute')"
        >
          1 min
        </button>
        <button
          type="button"
          class="btn btn--ghost btn--sm"
          :disabled="!canEdit"
          @click="rest('10min')"
        >
          10 min
        </button>
        <button
          type="button"
          class="btn btn--ghost btn--sm"
          :disabled="!canEdit"
          @click="rest('hour')"
        >
          1 hour
        </button>
        <button
          type="button"
          class="btn btn--ghost btn--sm"
          :disabled="!canEdit || !!restBlocked"
          :title="restBlocked || undefined"
          @click="restOpen = true"
        >
          Rest for the night
        </button>
      </div>
      <p v-if="resultIn('vit:rest')" class="hero__note" role="status">{{ resultIn('vit:rest') }}</p>
    </div>

    <UiDialog v-model="restOpen" title="Rest for the night?" width="460px">
      <p>
        8 hours of rest: you regain {{ Math.max(1, sheet.attrs.CON) * draft.level }} HP
        (Constitution modifier × level), doomed and drained drop by 1 and fatigue ends (Player Core
        p. 439). Then your daily preparations: spell slots, Focus Points and daily abilities come
        back.
      </p>
      <template #actions>
        <button type="button" class="btn btn--ghost" @click="restOpen = false">Not yet</button>
        <button type="button" class="btn" @click="confirmRest">Rest</button>
      </template>
    </UiDialog>
  </section>
</template>

<style scoped lang="scss">
@use '../../../assets/styles/battle-hero';

.hero__tiles .hero__tile {
  height: 100%;
}

.hero__stats--four {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.hero__note {
  margin: 0;
  font-size: 12px;
  color: var(--page-soft);
}

.hero__res,
.hero__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
}

.hero__res-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hero__res-ctl {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.hero__shieldhp {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;

  .meter {
    width: 64px;
  }

  small {
    font-size: 11px;
    color: var(--page-muted);
    font-variant-numeric: tabular-nums;
  }
}

.hero__pts {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
}

.hero__pt {
  width: 14px;
  height: 14px;
  padding: 0;
  border-radius: 50%;
  border: 1.5px solid var(--secondary);
  background: transparent;
  cursor: pointer;

  &[aria-pressed='true'] {
    background: var(--secondary);
  }

  &--hero {
    border-color: var(--accent);

    &[aria-pressed='true'] {
      background: var(--accent);
    }
  }

  &:disabled {
    cursor: default;
  }
}

.hero__raise[aria-pressed='true'],
.hero__toggle[aria-pressed='true'] {
  background: color-mix(in srgb, var(--secondary) 16%, transparent);
  border-color: var(--secondary);
  color: var(--page-text);
}

.hero__toggle {
  flex: none;
  min-width: 56px;
}

.hero__add {
  min-height: 26px;
  padding: 0 8px;
  font-size: 12px;
}

.hero__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.hero__chip {
  display: inline-flex;
  align-items: center;
  min-height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--line-strong);
  font-size: 12px;
  font-weight: 600;
  text-transform: capitalize;

  &--set {
    background: var(--warn-bg);
    color: var(--warn-text);
    border-color: var(--accent);
  }

  &--status {
    background: color-mix(in srgb, var(--secondary) 16%, transparent);
    border-color: var(--secondary);
    color: var(--page-text);
  }
}

.hero__none {
  margin: 0;
  font-size: 12px;
  color: var(--page-muted);
}

.hero__dlg-h {
  margin: 16px 0 8px;
  font-size: 15px;
}

.hero__rest {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

// --- Touch: 44px targets, 8px apart; the HP block's controls too. -----------------------
.hero--touch {
  gap: 10px;
  padding: 12px 14px;

  .hero__pts {
    gap: 0;
  }

  .hero__pt {
    position: relative;
    width: 44px;
    height: 44px;
    border: 0;
    background: transparent;

    &::before {
      content: '';
      position: absolute;
      inset: 14px;
      border-radius: 50%;
      border: 1.5px solid var(--secondary);
    }

    &[aria-pressed='true']::before {
      background: var(--secondary);
    }

    &--hero::before {
      border-color: var(--accent);
    }

    &--hero[aria-pressed='true']::before {
      background: var(--accent);
    }
  }

  :deep(.hp__mini),
  :deep(.hp__ctl .step) {
    width: 44px;
    height: 44px;
    font-size: 18px;
  }

  .hero__rest,
  :deep(.hp__ctl),
  :deep(.hp__tempctl) {
    gap: 8px;
  }

  :deep(.hp__amt) {
    min-height: 44px;
    padding-inline: 4px;
    font-size: 16px;

    &::placeholder {
      font-size: 13px;
    }
  }

  .hero__add,
  .hero__raise,
  .hero__toggle,
  .hero__rest .btn,
  :deep(.hp__crit),
  :deep(.hp__notice .btn) {
    min-height: 44px;
  }
}
</style>
