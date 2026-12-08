<script setup lang="ts">
// The Library (design/screens/redesign Lib, LibTablet, LibPhone): three panes. Desktop: the
// sections and the tab's filters in a rail | the list | the detail. Tablet: section chips and a
// Filters sheet over the list, the detail beside it. Phone: chips, the list, the detail pushed
// over it. Each tab (`components/library/*`) places its own search, filters and detail through
// `LibraryTools` and `LibraryDetail`; the URL keeps the tab, system, filters and open item.
import { ENTRY_SYSTEMS, entryTabLabel, isEntryTab, type EntryTab } from '~/utils/libraryEntries'

definePageMeta({ middleware: 'auth' })

const site = useSiteStore()
const route = useRoute()
const { layout } = useBoardLayout()

const TAB_TITLES = { rules: 'Rules', spells: 'Spells', classes: 'Classes' } as const
type CompendiumTab = keyof typeof TAB_TITLES
type Tab = CompendiumTab | EntryTab | 'npcs' | 'documents'

/**
 * Documents, the basic rules, spells, classes, feats, backgrounds, species, or the shared NPC
 * pool (hidden when admins switch it off).
 */
const tab = computed<Tab>(() => {
  const t = route.query.tab
  if (typeof t === 'string' && t in TAB_TITLES) return t as CompendiumTab
  if (isEntryTab(t)) return t
  return t === 'npcs' && site.settings.npc_pool_library ? 'npcs' : 'documents'
})

/** Feats, Backgrounds and Species show for the systems that have them, named for the system. */
const navSystem = useLibraryNavSystem()

const ICONS: Record<string, string> = {
  documents: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
  rules: 'M5 4h10a4 4 0 0 1 4 4v12H9a4 4 0 0 1-4-4zM5 16a4 4 0 0 1 4-4h10',
  spells: 'M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z',
  classes: 'M12 3l8 4v6c0 4.4-3.4 7.6-8 8-4.6-.4-8-3.6-8-8V7z',
  feats: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  backgrounds: 'M4 20V8l8-5 8 5v12M9 20v-6h6v6',
  species: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21c0-3.9 3.6-6 8-6s8 2.1 8 6',
  npcs: 'M12 3l8 9-8 9-8-9 8-9Z',
}

const sections = computed(() => {
  const list: { id: Tab; label: string }[] = [
    { id: 'documents', label: 'Documents' },
    { id: 'rules', label: 'Rules' },
    { id: 'spells', label: 'Spells' },
    { id: 'classes', label: 'Classes' },
  ]
  for (const t of Object.keys(ENTRY_SYSTEMS) as EntryTab[]) {
    if (t === tab.value || (navSystem.value && ENTRY_SYSTEMS[t].includes(navSystem.value)))
      list.push({ id: t, label: entryTabLabel(t, navSystem.value) })
  }
  if (site.settings.npc_pool_library) list.push({ id: 'npcs', label: 'NPCs & monsters' })
  return list
})

const link = (id: Tab) =>
  id === 'documents' ? '/library' : { path: '/library', query: { tab: id } }

const tabTitle = computed(() => sections.value.find((s) => s.id === tab.value)?.label ?? '')
useHead({ title: computed(() => `${tabTitle.value} · Library · Lantern`) })

/** What the detail pane says before anything is open. */
const emptyText = computed(() => {
  const t = tab.value
  if (t === 'documents') return 'Pick a document to see who shared it and read it.'
  if (t === 'npcs') return 'Pick an NPC or monster to read its stat block.'
  if (t === 'classes') return 'Pick a class to read its features, table and options.'
  if (t === 'spells') return 'Pick a spell to read it here.'
  return `Pick one to read it here.`
})

// Rules and Classes read best wide: their list narrows and the detail takes the room.
const wide = computed(() => ['rules', 'classes', 'documents'].includes(tab.value))

// --- Filters sheet (tablet and phone) -----------------------------------------------------
const sheet = ref<HTMLDialogElement | null>(null)
function openFilters() {
  sheet.value?.showModal()
}
function closeFilters() {
  sheet.value?.close()
}
function onSheetClick(event: MouseEvent) {
  if (event.target === sheet.value) closeFilters()
}
watch(layout, (l) => {
  if (l === 'desktop') closeFilters()
})

// Phones and tablets: the current section's chip stays in view.
const chips = ref<HTMLElement | null>(null)
function showChip() {
  const nav = chips.value
  const current = nav?.querySelector<HTMLElement>('[aria-current=page]')
  if (!nav || !current) return
  const left = current.getBoundingClientRect().left - nav.getBoundingClientRect().left
  nav.scrollLeft += left - (nav.clientWidth - current.offsetWidth) / 2
  onChipsScroll()
}
watch([tab, chips], () => nextTick(showChip), { flush: 'post' })

// Fade an edge of the chip row while there are more chips past it.
const fadeStart = ref(false)
const fadeEnd = ref(false)
function onChipsScroll() {
  const nav = chips.value
  if (!nav) return
  fadeStart.value = nav.scrollLeft > 2
  fadeEnd.value = nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 2
}
onMounted(() => window.addEventListener('resize', onChipsScroll))
onBeforeUnmount(() => window.removeEventListener('resize', onChipsScroll))

// Filters the URL holds (anything but the view's own keys), counted on the Filters button.
const VIEW_KEYS = new Set([
  'tab',
  'system',
  'q',
  'sort',
  'dir',
  'spell',
  'entry',
  'class',
  'doc',
  'topic',
])
const filterCount = computed(
  () =>
    Object.entries(route.query).filter(
      ([key, value]) => !VIEW_KEYS.has(key) && value !== '' && value != null,
    ).length,
)
</script>

<template>
  <div class="lib" :class="[`lib--${layout}`, { 'lib--wide': wide }]">
    <aside
      v-show="layout === 'desktop'"
      class="lib__rail"
      aria-label="Library sections and filters"
    >
      <nav aria-label="Library sections" class="lib__secs">
        <NuxtLink
          v-for="s in sections"
          :key="s.id"
          :to="link(s.id)"
          class="lib__sec"
          :aria-current="tab === s.id ? 'page' : undefined"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS[s.id]" /></svg>
          {{ s.label }}
        </NuxtLink>
      </nav>
      <div id="lib-filters-rail" class="lib__filters" />
    </aside>

    <div class="lib__list">
      <div v-if="layout !== 'desktop'" class="lib__top">
        <nav
          ref="chips"
          aria-label="Library sections"
          class="lib__chips"
          :class="{ 'is-fade-start': fadeStart, 'is-fade-end': fadeEnd }"
          @scroll.passive="onChipsScroll"
        >
          <NuxtLink
            v-for="s in sections"
            :key="s.id"
            :to="link(s.id)"
            class="chip lib__chip"
            :aria-current="tab === s.id ? 'page' : undefined"
          >
            {{ s.id === 'npcs' && layout === 'phone' ? 'NPCs' : s.label }}
          </NuxtLink>
        </nav>
        <button type="button" class="btn btn--ghost lib__filters-btn" @click="openFilters">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
          Filters<span v-if="filterCount" class="lib__filters-count"
            >{{ filterCount }}<span class="sr-only"> on</span></span
          >
        </button>
      </div>
      <div id="lib-search" class="lib__search" />

      <h1 class="lib__title">{{ tabTitle }}</h1>

      <LibraryNpcPool v-if="tab === 'npcs'" />
      <LibraryRules v-else-if="tab === 'rules'" />
      <LazyLibrarySpells v-else-if="tab === 'spells'" />
      <LazyLibraryClasses v-else-if="tab === 'classes'" />
      <LazyLibraryEntries v-else-if="isEntryTab(tab)" :key="tab" :tab="tab" />
      <LibraryDocuments v-else />
    </div>

    <aside class="lib__detail" aria-label="Details">
      <div id="lib-detail" class="lib__target" />
      <p class="lib__empty">{{ emptyText }}</p>
    </aside>

    <dialog
      ref="sheet"
      class="lib__sheet"
      :class="{ 'lib__sheet--phone': layout === 'phone' }"
      aria-labelledby="lib-sheet-h"
      @click="onSheetClick"
    >
      <div class="panel lib__sheet-body">
        <header class="lib__sheet-head">
          <h2 id="lib-sheet-h">Filters</h2>
          <button type="button" class="btn" @click="closeFilters">Done</button>
        </header>
        <div id="lib-filters-sheet" class="lib__sheet-scroll" />
      </div>
    </dialog>
  </div>
</template>

<style scoped lang="scss">
// Desktop and tablet: the page fills the screen under the bar and each pane scrolls itself.
.lib {
  box-sizing: border-box;
  height: calc(100dvh - var(--bar-h, 48px));
  display: grid;
  grid-template-columns: 240px minmax(0, 1fr) 420px;
  gap: 14px;
  padding: 16px 20px 20px;
}

.lib--wide {
  grid-template-columns: 240px minmax(260px, 340px) minmax(0, 1fr);
}

.lib__rail,
.lib__list,
.lib__detail {
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
}

// --- Rail ---
.lib__rail {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding-right: 2px;
}

.lib__secs {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.lib__sec {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 40px;
  padding: 0 11px;
  border-radius: 8px;
  color: var(--page-soft);
  font-size: 14px;
  font-weight: 500;
  text-decoration: none;

  svg {
    flex: none;
    width: 17px;
    height: 17px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  &:hover {
    background: var(--accent-tint);
    color: var(--page-text);
  }

  &[aria-current='page'] {
    background: var(--accent-tint);
    color: var(--accent-text);
    font-weight: 600;
  }
}

.lib__filters {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 14px;
  border: 1px solid var(--line);
  border-radius: min(var(--radius-panel), 14px);

  &:not(:has(*)) {
    display: none;
  }
}

// --- List ---
.lib__list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-right: 2px;
}

.lib__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: 22px;
  letter-spacing: var(--display-spacing, 0.06em);
}

.lib__search:not(:has(*)) {
  display: none;
}

.lib__top {
  display: flex;
  align-items: center;
  gap: 8px;
}

.lib__chips {
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  gap: 6px;
  overflow-x: auto;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }

  &.is-fade-start {
    mask-image: linear-gradient(90deg, transparent, #000 32px);
  }

  &.is-fade-end {
    mask-image: linear-gradient(90deg, #000 calc(100% - 32px), transparent);
  }

  &.is-fade-start.is-fade-end {
    mask-image: linear-gradient(90deg, transparent, #000 32px, #000 calc(100% - 32px), transparent);
  }
}

.lib__chip {
  flex: none;
  min-height: 44px;
  text-decoration: none;
  white-space: nowrap;

  &[aria-current='page'] {
    border-color: var(--accent-text);
    background: var(--accent-tint);
    color: var(--accent-text);
  }
}

.lib__filters-btn {
  flex: none;
  min-height: 44px;
  gap: 6px;

  .lib__filters-count {
    min-width: 20px;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 12px;
    font-weight: 700;
    text-align: center;
  }

  svg {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
  }
}

// --- Detail ---
.lib__detail {
  position: relative;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.lib__target {
  flex: 1 1 0;
  min-height: 0;

  &:not(:has(.ldetail)) {
    display: none;
  }
}

.lib__empty {
  flex: 1 1 0;
  display: grid;
  place-items: center;
  margin: 0;
  padding: 28px 20px;
  border: 1px dashed var(--line);
  border-radius: min(var(--radius-panel), 14px);
  color: var(--page-muted);
  text-align: center;
  font-size: 14px;
}

.lib__detail:has(.ldetail) .lib__empty {
  display: none;
}

// --- Filters sheet ---
.lib__sheet {
  box-sizing: border-box;
  width: min(380px, 100vw);
  max-width: none;
  height: 100dvh;
  max-height: none;
  margin: 0 0 0 auto;
  padding: 0;
  border: 0;
  background: transparent;

  &::backdrop {
    background: rgb(0 0 0 / 0.5);
  }
}

.lib__sheet--phone {
  width: 100vw;
  height: auto;
  max-height: 85dvh;
  margin: auto 0 0;
}

.lib__sheet-body {
  box-sizing: border-box;
  height: 100%;
  max-height: inherit;
  display: flex;
  flex-direction: column;
  padding: 0;
  border-radius: 0;
}

.lib__sheet--phone .lib__sheet-body {
  max-height: 85dvh;
  border-radius: min(var(--radius-panel), 16px) min(var(--radius-panel), 16px) 0 0;
}

.lib__sheet-head {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border-bottom: 1px solid var(--panel-line);

  h2 {
    margin: 0;
    font-size: 18px;
  }

  .btn {
    min-height: 44px;
  }
}

.lib__sheet-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 16px 20px;

  // The filters' captions sit on the panel here, not the page.
  :deep(.lfilter__cap) {
    color: var(--panel-muted);
  }
}

// --- Tablet: list and a 360px detail (LibTablet) ---
.lib--tablet {
  grid-template-columns: minmax(0, 1fr) 360px;
  padding: 14px 16px 16px;

  &.lib--wide {
    grid-template-columns: minmax(240px, 300px) minmax(0, 1fr);
  }
}

// --- Phone: one column; the detail is pushed over the list (LibPhone) ---
.lib--phone {
  height: auto;
  display: block;
  padding: 12px 12px 24px;

  .lib__list {
    overflow: visible;
  }

  .lib__title {
    font-size: 20px;
  }

  .lib__detail {
    position: fixed;
    inset: 0;
    z-index: 60;
    display: none;
    padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom);
    background: var(--page-base);

    &:has(.ldetail) {
      display: flex;
    }

    .lib__empty {
      display: none;
    }

    :deep(.ldetail) {
      border-radius: 0;
      border: 0;
    }
  }
}
</style>
