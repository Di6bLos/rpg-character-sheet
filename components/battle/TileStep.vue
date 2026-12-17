<script setup lang="ts">
// A compact "− N +" on an action tile's face (`tileSteps`): readied Mana Dice, the upcast tier,
// a 5e cast-with option or an amount to spend, set without opening the details. It sits
// beside the tile button, never in it, so a press never uses the tile; + greys out with why
// at what the hero can pay for, and the tooltip says how much is available. 44px on touch.
import type { TileStep } from '~/utils/battleActions'

const props = defineProps<{ step: TileStep; name: string; disabled?: boolean }>()

const s = computed(() => props.step)
const title = computed(() =>
  s.value.at >= s.value.top ? `${s.value.hint} · ${s.value.upWhy}` : s.value.hint,
)
</script>

<template>
  <div class="tstep" role="group" :aria-label="`${s.label} for ${name}`" :title="title">
    <button
      type="button"
      class="tstep__btn"
      :aria-label="`Less ${s.label} for ${name}`"
      :disabled="disabled || s.at <= s.min"
      @click="s.set(s.at - 1)"
    >
      −
    </button>
    <strong class="tstep__at" aria-live="polite">{{ s.text }}</strong>
    <button
      type="button"
      class="tstep__btn"
      :aria-label="`More ${s.label} for ${name}`"
      :disabled="disabled || s.at >= s.top"
      @click="s.set(s.at + 1)"
    >
      +
    </button>
  </div>
</template>

<style scoped lang="scss">
.tstep {
  display: inline-flex;
  align-items: center;
  height: 20px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  background: var(--field);
  overflow: hidden;
}

.tstep__btn {
  width: 20px;
  height: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--page-soft);
  font-size: 13px;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;

  &:hover:not(:disabled),
  &:focus-visible {
    background: color-mix(in srgb, var(--accent) 18%, var(--field));
    color: var(--page-text);
  }

  &:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }

  &:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }
}

.tstep__at {
  min-width: 30px;
  padding: 0 2px;
  text-align: center;
  font-size: 10.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  color: var(--accent-text);
}

@media (pointer: coarse) {
  .tstep {
    height: 44px;
  }

  .tstep__btn {
    width: 44px;
    font-size: 18px;
  }

  .tstep__at {
    min-width: 40px;
    font-size: 13px;
  }
}
</style>
