<script setup lang="ts">
// A weapon tile's toggles before its attack, as the sheet's weapon card has them. 5e: Two
// hands, Thrown, Off-hand, Long range, Sneak Attack and the riders (Divine Smite, maneuvers,
// Brutal Strike…; useDnd5eAttacks). Nimble: the optional extra die (Thunder Gauntlets) and
// Zealot's mana (useNimbleActions). A toggle that can't go on now is greyed with why; a 5e
// rider with a choice of damage type gets a select once on (as RiderPicks). In the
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
    <template v-for="g in grips" :key="g.key">
      <button
        type="button"
        class="chip grip"
        :aria-pressed="g.on"
        :title="g.why && !g.on ? `${g.why}\n${g.title}` : g.title"
        :disabled="disabled || (!!g.why && !g.on)"
        @click="g.toggle"
      >
        {{ g.label }}
      </button>
      <select
        v-if="g.on && g.types"
        class="input input--sm grip__type"
        :aria-label="`${g.label} damage type`"
        :value="g.types.at"
        :disabled="disabled"
        @change="g.types.set(($event.target as HTMLSelectElement).value)"
      >
        <option v-for="t in g.types.options" :key="t" :value="t">{{ t }}</option>
      </select>
    </template>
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

.grip__type {
  width: auto;
  min-height: 30px;
  font-size: 12px;
}

@media (pointer: coarse) {
  .grip,
  .grip__type {
    min-height: 44px;
  }
}
</style>
