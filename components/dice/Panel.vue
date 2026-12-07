<script setup lang="ts">
// The free dice roller as a bar at the bottom of the desktop battle board's left column
// (`BattleLeftColumn`), over the hero card or stat block: `closed` shows its header line,
// and a click on the header slides the roller up over the card or back down (`toggle`).
defineProps<{ closed: boolean }>()
const emit = defineEmits<{ toggle: [] }>()
</script>

<template>
  <section class="panel dice-panel" :class="{ 'is-open': !closed }" aria-labelledby="dice-panel-h">
    <header class="dice-panel__head" @click="emit('toggle')">
      <h2 id="dice-panel-h" class="dice-panel__h">
        <button
          type="button"
          class="dice-panel__toggle"
          :aria-expanded="!closed"
          aria-controls="dice-panel-body"
          :aria-label="closed ? 'Dice: open' : 'Dice: close'"
          :title="closed ? 'Open the dice roller' : 'Close the dice roller'"
        >
          Dice
        </button>
      </h2>
      <span class="dice-panel__chev" aria-hidden="true">▴</span>
    </header>
    <div id="dice-panel-body" class="dice-panel__slide" :inert="closed">
      <div class="dice-panel__body">
        <DiceRoller chat />
      </div>
    </div>
  </section>
</template>

<style scoped lang="scss">
.dice-panel {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  padding: 8px 14px;
  overflow-y: auto;
  box-shadow: 0 -8px 24px rgb(0 0 0 / 0.35);
}

.dice-panel__head {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 26px;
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

.dice-panel__chev {
  color: var(--page-muted);
  transition: transform 0.25s ease;

  .is-open & {
    transform: rotate(180deg);
  }
}

// Slides open by growing its row from nothing to the roller's height.
.dice-panel__slide {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows 0.25s ease;

  .is-open & {
    grid-template-rows: 1fr;
  }
}

.dice-panel__body {
  min-height: 0;
  overflow: hidden;

  .is-open & {
    padding-top: 8px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .dice-panel__slide,
  .dice-panel__chev {
    transition: none;
  }
}
</style>
