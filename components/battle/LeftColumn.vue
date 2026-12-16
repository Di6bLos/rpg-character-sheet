<script setup lang="ts">
// The desktop and tablet board's left column: the hero card or stat block (the slot) scrolls
// above a Dice bar at the bottom. A click on the bar slides the roller up, and again back down
// (`useBattleLeft().toggleDice`, remembered per browser; down at first). The bar is a row of the
// column, not drawn over it, so the card's scroll area ends where the bar starts and no part of
// a long card (the Artificer's Mana Accumulator with its inventions) sits under it.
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
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.lcol__body {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding-bottom: 8px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

// The open roller takes up to most of the column; the card keeps a strip to scroll in.
.lcol__dice {
  flex: none;
  max-height: 75%;
}
</style>
