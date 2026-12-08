<script setup lang="ts">
// The phone board's bottom tabs (utils/boardLayout's phoneTabs for the viewer's role) on
// the shared AppBottomTabs: each an icon over its label, 62px tall plus the bottom safe area. Chat carries the same
// unread badge as the battle board's Chat tab (useChatBadge).
import type { PhoneTab } from '~/utils/boardLayout'
import type { BottomTab } from '~/utils/appNav'

const props = defineProps<{
  tabs: PhoneTab[]
  /** The content panel the tabs control (aria-controls). */
  panelId: string
}>()
const tab = defineModel<PhoneTab>({ required: true })

const LABELS: Record<PhoneTab, string> = {
  actions: 'Actions',
  hero: 'Hero',
  party: 'Party',
  chat: 'Chat',
  dice: 'Dice',
  encounter: 'Encounter',
  creature: 'Creature',
}

// 24×24 outline icons, drawn for these tabs.
const ICONS: Record<PhoneTab, string> = {
  actions:
    'M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2M9.5 17.5 21 6V3h-3L6.5 14.5M11 19l-6-6M8 16l-4 4M5 21l-2-2',
  hero: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z',
  party: 'M12 3 5 6v5c0 4.4 3 8.2 7 10 4-1.8 7-5.6 7-10V6l-7-3Z',
  chat: 'M4 5h16v11H9l-5 4V5Z',
  dice: 'M7 3.5h10A3.5 3.5 0 0 1 20.5 7v10a3.5 3.5 0 0 1-3.5 3.5H7A3.5 3.5 0 0 1 3.5 17V7A3.5 3.5 0 0 1 7 3.5ZM8.5 8.5h.01M15.5 15.5h.01M12 12h.01',
  encounter: 'M4 6h16M4 12h16M4 18h16',
  creature: 'M12 3l8 9-8 9-8-9 8-9Z',
}

const unread = useChatBadge(() => tab.value === 'chat')

const items = computed<BottomTab<PhoneTab>[]>(() =>
  props.tabs.map((t) => ({
    id: t,
    label: LABELS[t],
    icon: ICONS[t],
    track: `Phone tab ${LABELS[t]}`,
    ...(t === 'chat' && unread.value ? { badge: unread.value, badgeLabel: 'unread message' } : {}),
  })),
)
</script>

<template>
  <AppBottomTabs
    v-model="tab"
    :tabs="items"
    :panel-id="panelId"
    label="Battle board"
    id-prefix="phone-tab"
  />
</template>
