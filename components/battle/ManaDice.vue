<script setup lang="ts">
// The Artificer's readied Mana Dice on a tile's details (the sheet's powered-weapon and
// invention stepper): how many of the held dice the next powered attack, invention or Roll
// spends. One count for the hero, so every powered tile shows the same.
import type { BattleTile } from '~/composables/useBattleActions'

defineProps<{ dice: NonNullable<BattleTile['manaDice']>; disabled?: boolean }>()
</script>

<template>
  <div class="mdice" role="group" :aria-label="`${dice.label} readied`">
    <span class="mdice__label">{{ dice.label }} readied</span>
    <button
      type="button"
      class="step step--sm"
      :aria-label="`Ready one fewer ${dice.label.replace(/Dice$/, 'Die')}`"
      :disabled="disabled || dice.at === 0"
      @click="dice.set(dice.at - 1)"
    >
      −
    </button>
    <strong class="mdice__at" aria-live="polite">{{ dice.at }}d{{ dice.die }}</strong>
    <button
      type="button"
      class="step step--sm"
      :aria-label="`Ready one more ${dice.label.replace(/Dice$/, 'Die')}`"
      :disabled="disabled || dice.at >= dice.max"
      @click="dice.set(dice.at + 1)"
    >
      +
    </button>
    <small class="mdice__of">of {{ dice.max }} held</small>
  </div>
</template>

<style scoped lang="scss">
.mdice {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}

.mdice__label {
  margin-right: auto;
  color: var(--page-soft);
}

.mdice__at {
  min-width: 36px;
  text-align: center;
  font-variant-numeric: tabular-nums;
  color: var(--accent-text);
}

.mdice__of {
  color: var(--page-muted);
}

@media (pointer: coarse) {
  .mdice .step {
    width: 44px;
    height: 44px;
  }
}
</style>
