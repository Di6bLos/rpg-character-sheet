<script setup lang="ts">
// The free dice roller as the bottom panel of the desktop battle board's left column
// (`BattleLeftSplit`), under the hero card or stat block. Like Chat under Party: it takes
// what the top panel leaves, `closed` shows its header line only, and a click on the header
// opens it fully or closes it (`toggle`).
defineProps<{ closed: boolean }>()
const emit = defineEmits<{ toggle: [] }>()
</script>

<template>
  <section class="panel dice-panel" :class="{ 'is-folded': closed }" aria-labelledby="dice-panel-h">
    <header class="dice-panel__head" @click="emit('toggle')">
      <h2 id="dice-panel-h" class="dice-panel__h">
        <button
          type="button"
          class="dice-panel__toggle"
          :aria-expanded="!closed"
          :aria-label="closed ? 'Dice: open' : 'Dice: close'"
          :title="closed ? 'Open the dice roller' : 'Close the dice roller'"
        >
          Dice
        </button>
      </h2>
    </header>
    <div v-show="!closed" class="dice-panel__body">
      <DiceRoller chat />
    </div>
  </section>
</template>

<style scoped lang="scss">
// What the top panel leaves of the column.
.dice-panel {
  flex: 1 1 0;
  box-sizing: border-box;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 14px;

  &.is-folded {
    flex: none;
    padding-block: 8px;
  }
}

.dice-panel__head {
  flex: none;
  display: flex;
  align-items: center;
  cursor: pointer;
}

.dice-panel__h {
  margin: 0;
  font-family: var(--font-heading);
  font-size: 15px;
}

.dice-panel__toggle {
  all: unset;
  cursor: pointer;
  border-radius: 4px;

  &:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
}

.dice-panel__body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
}
</style>
