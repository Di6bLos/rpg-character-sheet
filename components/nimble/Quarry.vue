<script setup lang="ts">
// The Hunter's quarry pick for the next attacks (Hunter's Mark): not the quarry, +LVL damage,
// or advantage (useNimbleActions' `quarry`). On the sheet's Attacks panel and the battle
// board's Target & odds; nothing without the Mark.
import type { NimbleSheet } from '~/types/sheets'

const { draft, canEdit } = useSheet<NimbleSheet>()
const { quarry, hasMark } = useNimbleActions()
const options = computed(
  () =>
    [
      { value: '', label: 'Not your quarry' },
      { value: 'damage', label: `Quarry · +${draft.value.level} damage` },
      { value: 'advantage', label: 'Quarry · advantage' },
    ] as const,
)
</script>

<template>
  <div v-if="hasMark" class="quarry" role="radiogroup" aria-label="Target">
    <span class="caps">Target</span>
    <button
      v-for="q in options"
      :key="q.value"
      type="button"
      role="radio"
      class="chip"
      :aria-checked="quarry === q.value"
      :class="{ 'chip--on': quarry === q.value }"
      :disabled="!canEdit"
      @click="quarry = q.value"
    >
      {{ q.label }}
    </button>
  </div>
</template>

<style scoped lang="scss">
.quarry {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;

  .chip--on {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 18%, transparent);
    color: var(--page-text);
  }

  @media (pointer: coarse) {
    .chip {
      min-height: 44px;
    }
  }
}
</style>
