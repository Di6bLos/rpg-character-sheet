<script setup lang="ts">
// Glorious Reprieve and Courage! both answer a fall to 0 HP; the book gives no order, so the
// player picks which goes first (`sheet.courageFirst`, read by takeDamage).
import type { NimbleSheet } from '~/types/sheets'
import { reprieveOrCourage } from '~/utils/nimblePlay'

const { draft, canEdit } = useSheet<NimbleSheet>()
const sheet = computed(() => draft.value.sheet)
const shown = computed(() => reprieveOrCourage(sheet.value))
const courageFirst = computed({
  get: () => !!sheet.value.courageFirst,
  set: (on: boolean) => {
    sheet.value.courageFirst = on
  },
})
</script>

<template>
  <label
    v-if="shown"
    class="reprieve"
    title="Off: Glorious Reprieve takes a Wound and Courage! is kept. On: Courage! is spent and no Wound is taken."
  >
    <input v-model="courageFirst" type="checkbox" :disabled="!canEdit" />
    At 0 HP, use Courage! before Glorious Reprieve
  </label>
</template>

<style scoped lang="scss">
.reprieve {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.8rem;
  color: var(--panel-muted);
  cursor: pointer;
}
</style>
