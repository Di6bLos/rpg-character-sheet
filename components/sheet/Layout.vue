<script setup lang="ts">
// The character sheet's layout (redesign Shell / ShellTablet / SheetPhone), shared by the three
// systems' sheets. The sheet is for reference: play happens on the battle board, so it leads with
// what the board can't reach (inventory, abilities in full, the story) and keeps a compact copy of
// what both have (HP and conditions, rests, resources, skills, spells to prepare), each marked
// "On the board too". `provideSheetReference` tells the shared panels they're on the sheet (the
// Spells panels drop Cast).
//
// Each system fills the slots: `band` (portrait, name, identity, stat tiles), `vitals` (the Vitals
// panel and resources), `skills`, `items` (inventory and coins), `abilities`, `spells` (spells,
// summons, forms), `story` (background and notes). Desktop: vitals | items, abilities and
// skills | story and spells. Tablet: vitals, skills and story | items,
// abilities and spells. Phones: Hero (the band, vitals and skills) · Items · Abilities · Spells ·
// Story tabs in the bottom bar.
import type { BottomTab } from '~/utils/appNav'

const props = defineProps<{ hasSpells?: boolean }>()
const slots = useSlots()

provideSheetReference()

const { layout } = useBoardLayout()
const phone = computed(() => layout.value === 'phone')

type SheetTab = 'hero' | 'items' | 'abilities' | 'spells' | 'story'

// 24×24 outline icons for the sheet's tabs.
const ICONS: Record<SheetTab, string> = {
  hero: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z',
  items: 'M5 8h14l-1 12H6L5 8ZM9 8V6a3 3 0 0 1 6 0v2',
  abilities: 'M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6-4.5-4.2 6.1-.7L12 3Z',
  spells:
    'M5 19 19 5M15 4l1 3 3 1-3 1-1 3-1-3-3-1 3-1 1-3ZM6 6l.6 1.4L8 8l-1.4.6L6 10l-.6-1.4L4 8l1.4-.6L6 6Z',
  story: 'M6 4h9l3 3v13H6V4ZM9 10h6M9 14h6M9 18h4',
}
const LABELS: Record<SheetTab, string> = {
  hero: 'Hero',
  items: 'Items',
  abilities: 'Abilities',
  spells: 'Spells',
  story: 'Story',
}

const tab = ref<SheetTab>('hero')
const tabs = computed<BottomTab<SheetTab>[]>(() =>
  (['hero', 'items', 'abilities', 'spells', 'story'] as const)
    .filter((t) => t !== 'spells' || (props.hasSpells && !!slots.spells))
    .map((t) => ({ id: t, label: LABELS[t], icon: ICONS[t], track: `Sheet tab ${LABELS[t]}` })),
)
watch(tabs, (list) => {
  if (!list.some((t) => t.id === tab.value)) tab.value = 'hero'
})
// A new tab starts at its top, not where the last one was scrolled to.
watch(tab, () => window.scrollTo({ top: 0 }))

useOwnChrome(() => ({ bottom: phone.value }))
</script>

<template>
  <!-- Phones: the band only on Hero, so the other tabs open on their content. -->
  <slot v-if="!phone || tab === 'hero'" name="band" />

  <template v-if="phone">
    <div id="sheet-tab" class="sheet-tab" role="tabpanel" :aria-label="LABELS[tab]">
      <template v-if="tab === 'hero'">
        <slot name="vitals" />
        <slot name="skills" />
      </template>
      <slot v-else-if="tab === 'items'" name="items" />
      <slot v-else-if="tab === 'abilities'" name="abilities" />
      <slot v-else-if="tab === 'spells'" name="spells" />
      <slot v-else name="story" />
    </div>
    <div class="sheet-tabs">
      <AppBottomTabs
        v-model="tab"
        :tabs="tabs"
        panel-id="sheet-tab"
        label="Character sheet"
        id-prefix="sheet-tab"
      />
    </div>
  </template>

  <div v-else-if="layout === 'tablet'" class="sheet-cols sheet-cols--2">
    <div class="sheet-col">
      <slot name="vitals" />
      <slot name="skills" />
      <slot name="story" />
    </div>
    <div class="sheet-col">
      <slot name="items" />
      <slot name="abilities" />
      <slot v-if="hasSpells" name="spells" />
    </div>
  </div>

  <!-- The inventory heads the middle column; Spells under the story balance the right one. -->
  <div v-else class="sheet-cols sheet-cols--3">
    <div class="sheet-col">
      <slot name="vitals" />
    </div>
    <div class="sheet-col">
      <slot name="items" />
      <slot name="abilities" />
      <slot name="skills" />
    </div>
    <div class="sheet-col">
      <slot name="story" />
      <slot v-if="hasSpells" name="spells" />
    </div>
  </div>
</template>

<style scoped lang="scss">
.sheet-cols {
  display: grid;
  gap: 20px;
  align-items: start;
}

.sheet-cols--3 {
  grid-template-columns: minmax(340px, 400px) minmax(0, 1fr) minmax(340px, 400px);
}

.sheet-cols--2 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.sheet-col,
.sheet-tab {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.sheet-tab {
  gap: 12px;
}

// A panel with nothing to show for this hero leaves an empty wrapper; it takes no gap.
.sheet-col > :empty,
.sheet-tab > :empty {
  display: none;
}

.sheet-tabs {
  position: fixed;
  inset: auto 0 0;
  z-index: 40;
}
</style>
