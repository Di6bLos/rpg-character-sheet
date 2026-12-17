<script setup lang="ts">
// A "⋯" button opening a small menu of actions. Items go in the default slot as
// `<button role="menuitem" class="umenu__item">` or links with that class; the slot gets
// `close` to call after an action. Esc, an outside click or a route change closes it.
defineProps<{ label: string }>()

const route = useRoute()
const open = ref(false)
const el = ref<HTMLElement | null>(null)
const btn = ref<HTMLButtonElement | null>(null)
const menuId = useId()

function close(refocus = false) {
  if (!open.value) return
  open.value = false
  if (refocus) btn.value?.focus()
}
function onDocClick(event: MouseEvent) {
  if (el.value && !el.value.contains(event.target as Node)) close()
}
const KEYS = ['ArrowDown', 'ArrowUp', 'Home', 'End']
function onKey(event: KeyboardEvent) {
  if (!open.value || !KEYS.includes(event.key)) return
  const items = [...(el.value?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
  if (!items.length) return
  event.preventDefault()
  const at = items.indexOf(document.activeElement as HTMLElement)
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? items.length - 1
        : (at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
  items[next]?.focus()
}
/** Tabbing out of the menu closes it. */
function onFocusOut(event: FocusEvent) {
  const to = event.relatedTarget as Node | null
  if (to && el.value && !el.value.contains(to)) close()
}
async function toggle() {
  open.value = !open.value
  if (open.value) {
    await nextTick()
    el.value?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }
}
onMounted(() => document.addEventListener('click', onDocClick))
onBeforeUnmount(() => document.removeEventListener('click', onDocClick))
watch(
  () => route.fullPath,
  () => close(),
)
</script>

<template>
  <div ref="el" class="umenu" @keydown.esc="close(true)" @keydown="onKey" @focusout="onFocusOut">
    <button
      ref="btn"
      type="button"
      class="btn btn--ghost btn--sm umenu__btn"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-controls="menuId"
      :aria-label="label"
      @click="toggle"
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <circle cx="5" cy="12" r="1.8" />
        <circle cx="12" cy="12" r="1.8" />
        <circle cx="19" cy="12" r="1.8" />
      </svg>
    </button>
    <div v-if="open" :id="menuId" class="umenu__menu panel" role="menu">
      <slot :close="() => close(true)" />
    </div>
  </div>
</template>

<style scoped lang="scss">
.umenu {
  position: relative;
  flex: none;
}

.umenu__btn {
  width: 36px;
  padding: 0;
  justify-content: center;

  svg {
    fill: currentColor;
  }
}

.umenu__menu {
  position: absolute;
  z-index: 30;
  top: calc(100% + 6px);
  right: 0;
  min-width: 200px;
  padding: 6px;
  display: flex;
  flex-direction: column;
  box-shadow: var(--shadow-pop);

  :slotted(.umenu__item) {
    display: flex;
    align-items: center;
    min-height: 44px;
    padding: 0 12px;
    border: 0;
    border-radius: min(var(--radius-control), 8px);
    background: none;
    color: var(--panel-text);
    font: 500 14px var(--font-body);
    text-align: left;
    text-decoration: none;
    cursor: pointer;

    &:hover,
    &:focus-visible {
      background: var(--panel-track);
    }
  }

  :slotted(.umenu__item--danger) {
    color: var(--danger-ink);
  }
}
</style>
