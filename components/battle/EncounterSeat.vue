<script setup lang="ts">
// Leave encounter / Rejoin encounter on the player's turn bar (`useEncounterSeat`): leaving
// keeps the hero's place, state and order on the tracker and turns go past them; rejoining
// takes them up again. Shown only while the hero is on the GM's tracker. `source` passes the
// editor where it isn't in scope (the PF2e turn line).
import type { SheetEditor } from '~/composables/useSheetEditor'

const props = defineProps<{ source?: () => SheetEditor | null }>()
const seat = useEncounterSeat(props.source)
</script>

<template>
  <button
    v-if="seat.away.value"
    type="button"
    class="btn btn--sm"
    :disabled="!seat.canLeave.value || seat.busy.value"
    title="Take up your place in the encounter again, as you left it"
    @click="seat.rejoin"
  >
    Rejoin encounter
  </button>
  <button
    v-else-if="seat.inGmEncounter.value"
    type="button"
    class="btn btn--ghost btn--sm"
    :disabled="!seat.canLeave.value || seat.busy.value"
    title="Step out of the fight: turns go past you, and your place, order and state wait for you to rejoin"
    @click="seat.leave"
  >
    Leave encounter
  </button>
</template>
