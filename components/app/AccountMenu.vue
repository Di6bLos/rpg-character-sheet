<script setup lang="ts">
// The account button at the right end of a bar, opening the account menu (AppAccountItems).
// `nav` adds the app's sections, for bars that stand in for the app's (the campaign board).
withDefaults(defineProps<{ nav?: boolean; size?: number }>(), { nav: false, size: 36 })

const auth = useAuthStore()
const route = useRoute()
const open = ref(false)
const el = ref<HTMLElement | null>(null)
const btn = ref<HTMLButtonElement | null>(null)
const menuId = useId()

const initial = computed(() => (auth.profile?.display_name?.[0] ?? '?').toUpperCase())

/** Esc from the trigger or any item closes the menu and returns focus to the trigger. */
function close(refocus = false) {
  if (!open.value) return
  open.value = false
  if (refocus) btn.value?.focus()
}
function onDocClick(event: MouseEvent) {
  if (el.value && !el.value.contains(event.target as Node)) close()
}
const ITEMS = '[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled)'
const KEYS = ['ArrowDown', 'ArrowUp', 'Home', 'End']
/** Up / Down move through the items (wrapping), Home / End jump to the first or last. */
function onKey(event: KeyboardEvent) {
  if (!open.value || !KEYS.includes(event.key)) return
  const items = [...(el.value?.querySelectorAll<HTMLElement>(ITEMS) ?? [])]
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
/** Opening moves focus to the first item, as a menu button should. */
async function toggle() {
  open.value = !open.value
  if (open.value) {
    await nextTick()
    el.value?.querySelector<HTMLElement>(ITEMS)?.focus()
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
  <div ref="el" class="amenu" @keydown.esc="close(true)" @keydown="onKey" @focusout="onFocusOut">
    <button
      ref="btn"
      type="button"
      class="amenu__btn"
      :style="{ '--size': `${size}px` }"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-controls="menuId"
      :aria-label="`Account menu, signed in as ${auth.profile?.display_name ?? 'player'}`"
      @click="toggle"
    >
      {{ initial }}
    </button>
    <div v-if="open" :id="menuId" class="amenu__menu panel" role="menu">
      <AppAccountItems :nav="nav" @done="close()" />
    </div>
  </div>
</template>

<style scoped lang="scss">
.amenu {
  position: relative;
  flex: none;
}

// A 44px target around the drawn circle.
.amenu__btn {
  display: grid;
  place-items: center;
  width: max(44px, var(--size));
  height: max(44px, var(--size));
  margin: calc((var(--size) - max(44px, var(--size))) / 2);
  padding: 0;
  border: 0;
  background: none;
  color: var(--accent-text);
  font: 700 15px var(--font-body);
  cursor: pointer;

  &::before {
    content: '';
    position: absolute;
    width: var(--size);
    height: var(--size);
    border-radius: 50%;
    border: 1px solid var(--line-strong);
    background: var(--field);
    z-index: -1;
  }

  &[aria-expanded='true']::before {
    border-color: var(--accent);
  }

  &:focus-visible {
    outline: none;

    &::before {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
  }
}

.amenu__btn {
  position: relative;
  isolation: isolate;
}

.amenu__menu {
  position: absolute;
  right: 0;
  top: calc(100% + 10px);
  min-width: 240px;
  padding: 8px;
  z-index: 60;
  box-shadow: var(--shadow-pop, 0 16px 40px rgba(0, 0, 0, 0.55));
}
</style>
