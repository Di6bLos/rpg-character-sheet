<script setup lang="ts">
// One colour choice on Settings (redesign `Settings`): round preset swatches, an optional
// "auto" swatch for null (the theme's accent, the accent, the colour across from the dice),
// and a custom hex with the native picker. Accent, dice and Primary Die colours share it.
import { isHex } from '~/utils/contrast'
import { ACCENTS } from '~/utils/themes'

const props = defineProps<{
  /** Names the group for screen readers ("Accent colour"). */
  label: string
  /** Prefix for the hex field's id. */
  id: string
  /** The swatch for null, with the colour it stands for now. */
  auto?: { name: string; hex: string }
  /** The custom colour shown before one is typed. */
  fallback: string
}>()

const model = defineModel<string | null>({ required: true })

const isPreset = (hex: string) => ACCENTS.some((a) => a.hex === hex)
const text = ref(model.value && !isPreset(model.value) ? model.value : props.fallback)
const isCustom = computed(() => model.value !== null && !isPreset(model.value))
const pickerHex = computed(() => (isHex(text.value) ? text.value : props.fallback))

function onText(event: Event) {
  let value = (event.target as HTMLInputElement).value.trim()
  if (value && value[0] !== '#') value = '#' + value
  text.value = value
  if (isHex(value)) model.value = value.toUpperCase()
}

function onPicker(event: Event) {
  text.value = (event.target as HTMLInputElement).value.toUpperCase()
  model.value = text.value
}
</script>

<template>
  <div class="cpick" role="group" :aria-label="label">
    <span v-if="auto" class="cpick__opt">
      <button
        type="button"
        class="cpick__sw cpick__sw--auto"
        :aria-pressed="model === null"
        :aria-label="`${auto.name}, ${auto.hex}`"
        :style="{ background: auto.hex }"
        @click="model = null"
      />
      <span class="cpick__name" aria-hidden="true">{{ auto.name }}</span>
    </span>
    <span v-for="a in ACCENTS" :key="a.id" class="cpick__opt">
      <button
        type="button"
        class="cpick__sw"
        :aria-pressed="model === a.hex"
        :aria-label="a.name"
        :style="{ background: a.hex }"
        @click="model = a.hex"
      />
      <span class="cpick__name" aria-hidden="true">{{ a.name }}</span>
    </span>
    <span class="cpick__custom" :class="{ 'is-on': isCustom }">
      <label :for="`${id}-hex`" class="cpick__cap">
        Custom hex<span v-if="isCustom" class="cpick__using"> · in use</span>
      </label>
      <span class="cpick__inputs">
        <input
          type="color"
          class="cpick__picker"
          :aria-label="`${label}: pick any colour`"
          :value="pickerHex"
          @input="onPicker"
        />
        <input
          :id="`${id}-hex`"
          class="input cpick__hex"
          type="text"
          maxlength="7"
          spellcheck="false"
          autocomplete="off"
          :value="text"
          @input="onText"
        />
      </span>
    </span>
  </div>
</template>

<style scoped lang="scss">
.cpick {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 12px;
}

.cpick__opt {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  width: 64px;
}

.cpick__sw {
  position: relative;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  cursor: pointer;
  box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.4);

  &[aria-pressed='true'] {
    outline: 2px solid var(--panel-text);
    outline-offset: 3px;
  }

  &:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 3px;
  }
}

// The auto swatch carries a ring so it reads as "follows something", not a preset.
.cpick__sw--auto::after {
  content: '';
  position: absolute;
  inset: 12px;
  border-radius: 50%;
  border: 2px dashed rgb(255 255 255 / 0.7);
  mix-blend-mode: difference;
}

.cpick__name {
  font-size: 11px;
  line-height: 1.2;
  text-align: center;
  color: var(--panel-muted);
}

.cpick__custom {
  margin-left: 4px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 4px 8px 6px;
  border-radius: min(var(--radius-control), 10px);
  border: 1px solid transparent;

  &.is-on {
    border-color: var(--accent-text);
    box-shadow: 0 0 0 3px var(--accent-tint);
  }
}

.cpick__cap {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--panel-muted);
}

.cpick__using {
  color: var(--accent-text);
}

.cpick__inputs {
  display: flex;
  align-items: center;
  gap: 8px;
}

.cpick__picker {
  width: 48px;
  height: 44px;
  padding: 0;
  border: 1px solid var(--panel-line);
  border-radius: 8px;
  background: none;
  cursor: pointer;
}

.cpick__hex {
  width: 110px;
  min-height: 44px;
}
</style>
