<script setup lang="ts">
// The desktop board's left column, shared like the right column's Party and Chat: the hero
// card or stat block on top (the slot), Dice at the bottom, and a handle between them. Drag
// the handle up or down to share the column, all the way to closing either one (a panel
// dragged smaller than LEFT_CLOSE_PX snaps closed to its header line); a click on the handle
// shares it half and half; a click on either panel's header opens that panel fully or closes
// it. Remembered per browser (`useBattleLeft().state.split`).
import { LEFT_CLOSE_PX, LEFT_SPLIT } from '~/composables/useBattleLeft'

defineProps<{
  /** The top panel's name on its header: "Hero", "Creature", "Party". */
  label: string
}>()

const left = useBattleLeft()
const el = ref<HTMLElement | null>(null)
const split = computed(() => left.state.value.split)

/** The two panels' combined height: the column minus the handle's gap. */
function room() {
  return Math.max(1, (el.value?.clientHeight ?? 1) - 14)
}

let drag: number | null = null

/** Snaps a share that leaves either panel smaller than the close size to closing it. */
function apply(share: number, save: boolean) {
  const close = LEFT_CLOSE_PX / room()
  left.setSplit(share < close ? 0 : share > 1 - close ? 1 : share, save)
}
function onMove(delta: number) {
  drag = (drag ?? split.value) + delta / room()
  apply(drag, false)
}
function onKey(step: 'less' | 'more' | 'min' | 'max') {
  const now = split.value
  if (step === 'min') return left.setSplit(0, false)
  if (step === 'max') return left.setSplit(1, false)
  const close = LEFT_CLOSE_PX / room()
  // Out of a closed end, the first key press opens to the close size.
  if (now <= 0 && step === 'more') return left.setSplit(close, false)
  if (now >= 1 && step === 'less') return left.setSplit(1 - close, false)
  apply(now + (step === 'more' ? 0.05 : -0.05), false)
}
function onTap() {
  left.setSplit(LEFT_SPLIT.initial, false)
}
function onDrop() {
  drag = null
  left.save()
}
</script>

<template>
  <div ref="el" class="lsplit" :style="{ '--left-split': split }">
    <section
      class="lsplit__top"
      :class="{ 'is-folded': left.topClosed.value, 'is-fill': left.diceClosed.value }"
      :aria-label="label"
    >
      <header class="lsplit__head" @click="left.toggle('top')">
        <h2>
          <button
            type="button"
            class="lsplit__toggle"
            :aria-expanded="!left.topClosed.value"
            :aria-label="left.topClosed.value ? `${label}: open` : `${label}: close`"
            :title="
              left.topClosed.value
                ? `Open the ${label.toLowerCase()} panel`
                : `Close the ${label.toLowerCase()} panel`
            "
          >
            {{ label }}
          </button>
        </h2>
      </header>
      <div v-show="!left.topClosed.value" class="lsplit__body">
        <slot />
      </div>
    </section>
    <BattleSplitter
      class="lsplit__bar"
      orientation="horizontal"
      :label="`Resize the ${label.toLowerCase()} and dice panels: drag, or click to share them half and half`"
      :value="split * 100"
      :min="0"
      :max="100"
      @move="onMove"
      @key="onKey"
      @drop="onDrop"
      @tap="onTap"
    />
    <DicePanel :closed="left.diceClosed.value" @toggle="left.toggle('dice')" />
  </div>
</template>

<style scoped lang="scss">
.lsplit {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

// Its dragged share of the column; Dice takes the rest. The 14px is the handle's gap.
.lsplit__top {
  flex: 0 1 calc((100% - 14px) * var(--left-split, 1));
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;

  // Dice closed: the top takes the column.
  &.is-fill {
    flex: 1 1 0;
  }

  // Closed: just the header line.
  &.is-folded {
    flex: none;
  }
}

.lsplit__head {
  flex: none;
  display: flex;
  align-items: center;
  padding-inline: 4px;
  cursor: pointer;

  h2 {
    margin: 0;
    font-family: var(--font-heading);
    font-size: 15px;
  }
}

.lsplit__toggle {
  all: unset;
  cursor: pointer;
  border-radius: 4px;

  &:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
}

// The hero card or stat block scrolls inside its share.
.lsplit__body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

.lsplit__bar {
  flex: none;
  height: 14px;
}
</style>
