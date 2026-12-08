<script setup lang="ts">
// A dice icon button that opens the free dice roller in a popover: on the tablet and phone
// battle bars and the sheet's action bar. `chat` offers "Post to party chat" (boards only).
defineProps<{
  chat?: boolean
  /** Icon only (the bars); otherwise "Dice" beside the icon. */
  icon?: boolean
}>()

const open = ref(false)
const anchor = ref<HTMLElement | null>(null)
</script>

<template>
  <button
    ref="anchor"
    type="button"
    class="btn btn--ghost btn--sm dice-btn"
    :class="{ 'btn--icon': icon }"
    :aria-expanded="open"
    aria-haspopup="true"
    :aria-label="icon ? 'Roll dice' : undefined"
    :title="icon ? 'Roll dice' : undefined"
    @click="open = !open"
  >
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <rect
        x="3.5"
        y="3.5"
        width="17"
        height="17"
        rx="4"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
      />
      <circle cx="8.5" cy="8.5" r="1.5" fill="currentColor" />
      <circle cx="15.5" cy="15.5" r="1.5" fill="currentColor" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" />
    </svg>
    <span v-if="!icon">Dice</span>
  </button>
  <BattleActionPop v-model="open" :anchor="anchor" label="Roll dice">
    <div class="dice-pop">
      <DiceRoller :chat="chat" />
    </div>
  </BattleActionPop>
</template>

<style scoped lang="scss">
.dice-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.dice-pop {
  width: min(300px, calc(100vw - 32px));
}
</style>
