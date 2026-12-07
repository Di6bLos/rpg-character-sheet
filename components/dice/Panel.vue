<script setup lang="ts">
// The free dice roller as a folding panel at the top of the desktop battle board's left
// column, above the hero card or stat block. Starts folded (one line); remembered per
// browser by UiFold.
</script>

<template>
  <section class="panel dice-panel" aria-labelledby="dice-panel-h">
    <UiFold name="Dice" start-folded />
    <h2 id="dice-panel-h" class="dice-panel__h">Dice</h2>
    <DiceRoller chat />
  </section>
</template>

<style scoped lang="scss">
.dice-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: none;
}

.dice-panel__h {
  margin: 0;
  font-family: var(--font-heading);
  font-size: 15px;
}
</style>
