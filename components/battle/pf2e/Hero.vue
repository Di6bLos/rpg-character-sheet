<script setup lang="ts">
// A PF2e hero on the battle board (left column; the phone's Hero tab), beside the Nimble and 5e
// Heroes: who they are, the saves and Perception (a tap rolls them, useBoardChecks), the turn's
// actions and reaction on the phone (its one-row turn bar has no room), then the PF2e sheet's
// own Vitals panel (HP with Crit and Shield Block, AC with Raise shield, Dying / Wounded /
// Doomed, Hero Points, Speed / Initiative / Class DC, conditions, typed and persistent damage,
// rests) and its Resources (Focus Points, the hero's toggles like Rage). Runs inside HeroScope's
// sheet editor with the sheet's own rules; read-only when the player can't edit.
import type { Pf2eSheet } from '~/types/sheets'
import { isDead } from '~/utils/pf2ePlay'

defineProps<{ compact?: boolean }>()

const { draft, canEdit, portrait } = useSheet<Pf2eSheet>()
const { touch } = useBoardLayout()
const sheet = computed(() => draft.value.sheet)
const dead = computed(() => isDead(sheet.value))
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
</script>

<template>
  <div class="pf-hero" :class="{ 'hero--touch': touch }">
    <section class="panel hero" aria-label="Your hero">
      <header class="hero__id">
        <UiAvatar :name="draft.name" :src="portrait" :dead="dead" :size="38" />
        <div class="hero__who">
          <h2 class="hero__name">
            {{ draft.name }}<span v-if="dead" class="hero__dead"> (dead)</span>
          </h2>
          <div class="hero__sub">{{ identity }}</div>
        </div>
      </header>

      <div v-if="compact" class="hero__block">
        <span class="sect">This turn · {{ turn.leftText }}</span>
        <BattleDnd5eEconomy :turn="turn" compact />
        <span v-if="turn.note" class="hero__note">{{ turn.note }}</span>
      </div>

      <div class="hero__block">
        <span class="sect">Saves &amp; Perception</span>
        <div class="hero__stats pf-hero__saves">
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
    </section>
    <Pf2eSheetVitals />
    <Pf2eSheetResources />
  </div>
</template>

<style scoped lang="scss">
@use '../../../assets/styles/battle-hero';

.pf-hero {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.pf-hero__saves {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
</style>
