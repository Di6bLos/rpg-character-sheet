<script setup lang="ts" generic="T extends string">
// A phone bottom bar of tabs (design/screens/redesign SheetPhone; the battle board's
// PhoneTabs): an ARIA tablist with arrow-key focus, each tab an icon over its label with an
// optional count badge. The app's own bottom nav is AppBottomNav (links, not tabs).
import { plural } from '~/utils/format'
import type { BottomTab } from '~/utils/appNav'

const props = defineProps<{
  tabs: BottomTab<T>[]
  /** The content panel the tabs control (aria-controls). */
  panelId: string
  /** The nav's accessible name. */
  label: string
  /** Prefix for each tab's element id. */
  idPrefix?: string
}>()
const tab = defineModel<T>({ required: true })

const prefix = computed(() => props.idPrefix ?? 'bottom-tab')

function onKey(event: KeyboardEvent) {
  const ids = props.tabs.map((t) => t.id)
  const i = ids.indexOf(tab.value)
  const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
  if (!step || i < 0) return
  event.preventDefault()
  const next = ids[(i + step + ids.length) % ids.length]
  if (!next) return
  tab.value = next
  nextTick(() => document.getElementById(`${prefix.value}-${next}`)?.focus())
}
</script>

<template>
  <nav class="bottom-bar" :aria-label="label">
    <div role="tablist" class="bottom-bar__list" @keydown="onKey">
      <button
        v-for="t in tabs"
        :id="`${prefix}-${t.id}`"
        :key="t.id"
        type="button"
        role="tab"
        class="bottom-bar__item"
        :data-track="t.track ?? `Tab ${t.label}`"
        :aria-selected="tab === t.id"
        :aria-controls="panelId"
        :tabindex="tab === t.id ? 0 : -1"
        @click="tab = t.id"
      >
        <svg
          class="bottom-bar__icon"
          viewBox="0 0 24 24"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path :d="t.icon" />
        </svg>
        <span>{{ t.label }}</span>
        <template v-if="t.badge">
          <span class="bottom-bar__badge" aria-hidden="true">{{ t.badge }}</span>
          <span class="sr-only">, {{ plural(t.badge, t.badgeLabel ?? 'new item') }}</span>
        </template>
      </button>
    </div>
  </nav>
</template>

<style scoped lang="scss">
@use '../../assets/styles/bottom-bar' as *;
@include bottom-bar;
</style>
