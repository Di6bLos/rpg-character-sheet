<script setup lang="ts">
// The desktop board's left column: the hero card or stat block (the slot) scrolls under a Dice
// bar pinned to the bottom. A click on the bar slides the roller up over the card, and again
// back down (`useBattleLeft().toggleDice`, remembered per browser; down at first).
const left = useBattleLeft()
</script>

<template>
  <div class="lcol">
    <div class="lcol__body">
      <slot />
    </div>
    <DicePanel class="lcol__dice" :closed="!left.diceOpen.value" @toggle="left.toggleDice" />
  </div>
</template>

<style scoped lang="scss">
.lcol {
  position: relative;
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

// Leaves room under the card for the folded Dice bar, so nothing hides behind it.
.lcol__body {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding-bottom: 58px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

.lcol__dice {
  position: absolute;
  inset-inline: 0;
  bottom: 0;
  z-index: 2;
  max-height: 100%;
}
</style>
