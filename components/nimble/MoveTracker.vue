<script setup lang="ts">
// Spaces moved this turn, which movement abilities read (Thunderous Steps, Advance!, Blur…):
// − / + count free or forced moves by hand, Move spends the action and adds your speed.
import type { NimbleSheet } from '~/types/sheets'
import { moveAction, moveSpaces, nimbleSpeed, spacesMoved } from '~/utils/nimbleTracked'

defineProps<{ compact?: boolean }>()

const { draft, canEdit, say } = useSheet<NimbleSheet>()
const sheet = computed(() => draft.value.sheet)
const moved = computed(() => spacesMoved(sheet.value))
const speed = computed(() => nimbleSpeed(sheet.value))

function step(n: number) {
  if (canEdit.value) say(moveSpaces(sheet.value, n))
}
function move() {
  if (canEdit.value) say(moveAction(sheet.value))
}
</script>

<template>
  <div class="moves" :class="{ 'moves--compact': compact }" role="group" aria-label="Movement">
    <span class="caps">Moved</span>
    <button
      type="button"
      class="btn btn--ghost btn--sm"
      aria-label="One space less"
      :disabled="!canEdit || moved === 0"
      @click="step(-1)"
    >
      −
    </button>
    <span class="moves__n" aria-live="polite">{{ moved }}</span>
    <button
      type="button"
      class="btn btn--ghost btn--sm"
      aria-label="One space more"
      :disabled="!canEdit"
      @click="step(1)"
    >
      +
    </button>
    <UiTooltip
      v-if="!compact"
      title="Move"
      :text="`The Move action: 1 action, up to your speed (${speed}). Free moves count with + instead.`"
    >
      <button type="button" class="btn btn--sm" :disabled="!canEdit" @click="move">
        Move {{ speed }}
      </button>
    </UiTooltip>
  </div>
</template>

<style scoped lang="scss">
.moves {
  display: flex;
  align-items: center;
  gap: 6px;
}

.moves__n {
  min-width: 2ch;
  text-align: center;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
</style>
