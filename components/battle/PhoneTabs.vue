<script setup lang="ts">
// The phone board's bottom tabs (utils/boardLayout's phoneTabs for the viewer's role) on
// the shared AppBottomTabs: each an icon over its label, 62px tall plus the bottom safe area. Chat carries the same
// unread badge as the battle board's Chat tab (useChatBadge).
import type { PhoneTab } from '~/utils/boardLayout'
import { BATTLE_TAB_ICONS, type BottomTab } from '~/utils/appNav'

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

const unread = useChatBadge(() => tab.value === 'chat')

const items = computed<BottomTab<PhoneTab>[]>(() =>
  props.tabs.map((t) => ({
    id: t,
    label: LABELS[t],
    icon: BATTLE_TAB_ICONS[t],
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
