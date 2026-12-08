<script setup lang="ts">
// A weapon tile's toggles before its attack, as the sheet's weapon card has them. 5e: Two
// hands, Thrown, Off-hand, Long range, Sneak Attack and the riders (Divine Smite, maneuvers,
// Brutal Strike…; useDnd5eAttacks). Nimble: the optional extra die (Thunder Gauntlets) and
// Zealot's mana (useNimbleActions). A toggle that can't go on now is greyed with why. In the
// tile's popover and in ActionDetails.
import type { BattleGrip } from '~/composables/useBattleActions'

defineProps<{
  name: string
  grips: BattleGrip[]
  disabled?: boolean
}>()
</script>

<template>
  <div class="grips" role="group" :aria-label="`Options for ${name}`">
    <button
      v-for="g in grips"
      :key="g.key"
      type="button"
      class="chip grip"
      :aria-pressed="g.on"
      :title="g.why && !g.on ? `${g.why}\n${g.title}` : g.title"
      :disabled="disabled || (!!g.why && !g.on)"
      @click="g.toggle"
    >
      {{ g.label }}
    </button>
  </div>
</template>

<style scoped lang="scss">
.grips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.grip {
  min-height: 30px;
  padding: 0 10px;
  font-size: 12px;

  &[aria-pressed='true'] {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 18%, transparent);
    color: var(--page-text);
  }
}

@media (pointer: coarse) {
  .grip {
    min-height: 44px;
  }
}
</style>
