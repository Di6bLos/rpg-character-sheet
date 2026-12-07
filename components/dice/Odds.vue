<script setup lang="ts">
// Advantage / Disadvantage as a stacking counter (`v-model`, signed like the rules' odds:
// −2 is 2× advantage, +1 disadvantage). Each click adds a level, shown as "×2"; a click on the
// other chip takes a level off first, as they cancel out; `max` caps the levels (1 where
// advantage doesn't stack, 5e). The free dice roller (`DiceRoller`) and the skill checks modal
// (`BattleSkillDialog`) use it; clearing is the parent's (the roller's ×).
import { FREE_MAX_ODDS } from '~/utils/freeRoll'

const props = withDefaults(
  defineProps<{
    max?: number
    /** The chips' tooltips: what a level does here. */
    advTitle?: string
    disTitle?: string
  }>(),
  { max: FREE_MAX_ODDS, advTitle: 'Keep the highest', disTitle: 'Keep the lowest' },
)
const odds = defineModel<number>({ default: 0 })

const advLevel = computed(() => Math.max(0, -odds.value))
const disLevel = computed(() => Math.max(0, odds.value))

function step(by: -1 | 1) {
  odds.value = Math.max(-props.max, Math.min(props.max, odds.value + by))
}
</script>

<template>
  <div class="odds" role="group" aria-label="Advantage or disadvantage">
    <button
      type="button"
      class="chip odds__chip"
      :aria-pressed="advLevel > 0"
      :aria-label="advLevel > 1 ? `Advantage, ${advLevel} times` : 'Advantage'"
      :title="advTitle"
      @click="step(-1)"
    >
      Advantage<span v-if="advLevel > 1" class="odds__count">×{{ advLevel }}</span>
    </button>
    <button
      type="button"
      class="chip odds__chip"
      :aria-pressed="disLevel > 0"
      :aria-label="disLevel > 1 ? `Disadvantage, ${disLevel} times` : 'Disadvantage'"
      :title="disTitle"
      @click="step(1)"
    >
      Disadvantage<span v-if="disLevel > 1" class="odds__count">×{{ disLevel }}</span>
    </button>
  </div>
</template>

<style scoped lang="scss">
.odds {
  display: flex;
  gap: 4px;
}

.odds__count {
  margin-left: 6px;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
}

@media (hover: none) and (pointer: coarse) {
  .odds__chip {
    min-height: 44px;
  }
}
</style>
