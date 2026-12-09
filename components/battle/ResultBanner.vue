<script setup lang="ts">
// The last result under the player's actions (`Actions`) and the GM's encounter (`Encounter`):
// the line, where it went ("Posted to party chat", "Only you see this") and a button whose
// border runs out around it as the banner's countdown: Undo while the action can be undone
// (with a Dismiss beside it, so the banner can go without waiting), otherwise Dismiss. When the border is gone the banner hides; hovering or focusing it pauses
// the countdown. `hold` (a roll prompt with Manual dice) keeps it up with no countdown. A new
// result (`seq`) shows it again and starts over.
const props = withDefaults(
  defineProps<{
    text: string
    detail?: string
    note: string
    /** Goes up with every result, so a repeat of the same line still shows again. */
    seq: number
    hold?: boolean
    /** What Undo would take back; empty: the button dismisses. */
    undoLabel?: string
    ms?: number
  }>(),
  { detail: '', hold: false, undoLabel: '', ms: 8000 },
)
const emit = defineEmits<{ undo: [] }>()

const shown = ref(!!props.text)
watch(
  () => props.seq,
  () => (shown.value = !!props.text),
)
watch(
  () => props.text,
  (t) => {
    if (!t) shown.value = false
  },
)

function onButton() {
  if (props.undoLabel) emit('undo')
  shown.value = false
}
</script>

<template>
  <p v-if="shown && text" :key="seq" class="rbanner" role="status" :class="{ 'is-held': hold }">
    <span class="rbanner__text" :title="detail || undefined">{{ text }}</span>
    <span class="rbanner__note">{{ note }}</span>
    <button
      type="button"
      class="rbanner__btn"
      :data-track="undoLabel ? 'Undo action' : 'Dismiss result'"
      :aria-label="undoLabel ? `Undo ${undoLabel}` : 'Dismiss this result'"
      :title="
        undoLabel
          ? `Put your sheet back as it was before ${undoLabel} (the dice stay rolled)`
          : 'Dismiss'
      "
      :style="{ '--rb-ms': `${ms}ms` }"
      @click="onButton"
    >
      <svg v-if="!hold" class="rbanner__ring" aria-hidden="true">
        <rect x="1" y="1" rx="6" pathLength="100" @animationend="shown = false" />
      </svg>
      {{ undoLabel ? 'Undo' : 'Dismiss' }}
    </button>
    <button
      v-if="undoLabel"
      type="button"
      class="rbanner__btn rbanner__btn--plain"
      data-track="Dismiss result"
      aria-label="Dismiss this result"
      title="Dismiss"
      @click="shown = false"
    >
      Dismiss
    </button>
  </p>
</template>

<style scoped lang="scss">
.rbanner {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 10px;
  margin: 0;
  padding: 8px 12px;
  border-radius: min(var(--radius-control), 8px);
  background: var(--ok-bg);
  color: var(--ok-text);
  font-size: 12px;
}

.rbanner__text {
  min-width: 0;
  font-weight: 600;
}

.rbanner__note {
  margin-left: auto;
  font-size: 11px;
  opacity: 0.85;
}

// A text button in the result's own colour; its border is the countdown.
.rbanner__btn {
  all: unset;
  position: relative;
  align-self: center;
  padding: 2px 8px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--ok-text) 20%, transparent);
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;

  &:hover {
    background: color-mix(in srgb, var(--ok-text) 12%, transparent);
  }

  &:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .is-held & {
    border-color: color-mix(in srgb, var(--ok-text) 45%, transparent);
  }

  // Dismiss beside Undo: no border, as it has no countdown of its own.
  &.rbanner__btn--plain {
    margin-left: -4px;
    border-color: transparent;
  }
}

// The countdown: a full border that runs out around the button, then the banner hides.
.rbanner__ring {
  position: absolute;
  inset: -1px;
  width: calc(100% + 2px);
  height: calc(100% + 2px);
  overflow: visible;
  pointer-events: none;

  rect {
    width: calc(100% - 2px);
    height: calc(100% - 2px);
    fill: none;
    stroke: var(--ok-text);
    stroke-width: 1.5;
    stroke-dasharray: 100;
    stroke-dashoffset: 0;
    animation: rb-run var(--rb-ms, 8s) linear forwards;
  }
}

// Reading or about to click: the countdown waits.
.rbanner:hover .rbanner__ring rect,
.rbanner:focus-within .rbanner__ring rect {
  animation-play-state: paused;
}

@keyframes rb-run {
  to {
    stroke-dashoffset: 100;
  }
}

@media (prefers-reduced-motion: reduce) {
  // No running border; the banner still hides when the time is up.
  .rbanner__ring rect {
    stroke: transparent;
  }
}
</style>
