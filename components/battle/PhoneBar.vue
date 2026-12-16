<script setup lang="ts">
// The phone board's 52px top bar: the campaign name opens a menu that stands in for the
// app nav (hidden on the phone board) and the desktop bar's tabs: the board sections,
// the campaign switcher and Playing as (CampaignMenu), the
// app nav's links (Dashboard, Characters, Campaigns, Library) and the account items
// (Settings, Manual dice, Sign out); a GM on the player board also gets
// "Open GM console", and the GM console gets Table (invites, session, players). Then the
// round chip and, for players, a link to the full sheet; for the GM, a ⋯ menu with the
// encounter tools, End encounter and the initiative rules (GmPhoneMenu).
// Then the session recorder (BoardRecorder, compact). The `tools` slot holds the frame's own
// buttons at the right end.
import type { useInitiative } from '~/composables/useInitiative'
import type { PhoneRole } from '~/utils/boardLayout'

const props = withDefaults(
  defineProps<{
    /** The battle tab's initiative; the board's other tabs (Journal, Maps) have none. */
    init?: ReturnType<typeof useInitiative>
    role?: PhoneRole
    /** List the app's sections in the menu (off where the app's bottom nav shows them). */
    appNav?: boolean
  }>(),
  { init: undefined, role: undefined, appNav: true },
)
defineSlots<{ tools?: () => unknown }>()

const route = useRoute()
const auth = useAuthStore()
const { campaign, campaignId, isGm, gmControls, base } = useCampaignBoard()
const { tabs, isCurrent } = useBoardNav()

const hasOrder = computed(() => (props.init?.order.value.length ?? 0) > 0)

/** The board's sections, with the shorter Maps label for the phone menu. */
const SECTION_LABELS: Record<string, string> = { maps: 'Maps' }
const sections = computed(() =>
  tabs.value.map((t) => ({ ...t, label: SECTION_LABELS[t.id] ?? t.label })),
)

// --- Menu -------------------------------------------------------------------------------
const open = ref(false)
const menuEl = ref<HTMLElement | null>(null)
const btn = ref<HTMLButtonElement | null>(null)
const menuId = useId()

function close(refocus = false) {
  if (!open.value) return
  open.value = false
  if (refocus) btn.value?.focus()
}
function onDocClick(event: MouseEvent) {
  if (menuEl.value && !menuEl.value.contains(event.target as Node)) close()
}
onMounted(() => document.addEventListener('click', onDocClick))
onBeforeUnmount(() => document.removeEventListener('click', onDocClick))
watch(
  () => route.fullPath,
  () => close(),
)

// GM: Table (invites, session, players), as the desktop bar's campaign name opens.
const tableOpen = ref(false)
// The account items (and the app's sections, unless the bottom nav shows them) open as a
// sheet, so the menu stays short enough to see its end.
const accountOpen = ref(false)
function openAccount() {
  open.value = false
  accountOpen.value = true
}
function openTable() {
  open.value = false
  tableOpen.value = true
}
</script>

<template>
  <header v-if="campaign" class="pbar" data-track-area="Top bar">
    <div ref="menuEl" class="pbar__camp" @keydown.esc="close(true)">
      <button
        ref="btn"
        type="button"
        class="pbar__title"
        :aria-expanded="open"
        :aria-controls="menuId"
        @click="open = !open"
      >
        <span class="pbar__name">{{ campaign.name }}</span>
        <span class="pbar__caret" aria-hidden="true">▾</span>
      </button>
      <div v-if="open" :id="menuId" class="pbar__menu panel">
        <nav aria-label="Board sections" class="pbar__links">
          <NuxtLink
            v-for="t in sections"
            :key="t.id"
            :to="`${base}/${t.id}`"
            :aria-current="isCurrent(t.id) ? 'page' : undefined"
          >
            {{ t.label }}
          </NuxtLink>
          <NuxtLink v-if="isGm && !gmControls" :to="`/campaigns/${campaignId}/gm/battle`">
            Open GM console
          </NuxtLink>
          <button v-if="gmControls" type="button" aria-haspopup="dialog" @click="openTable">
            Table
          </button>
        </nav>
        <BattleCampaignMenu @navigate="close()" />
        <div class="pbar__links pbar__account">
          <button type="button" aria-haspopup="dialog" @click="openAccount">
            Account<span class="pbar__who">{{ auth.profile?.display_name }}</span>
          </button>
        </div>
      </div>
    </div>

    <span class="pbar__space" />

    <BoardRecorder compact />

    <span v-if="init && hasOrder" class="pbar__round" role="status">
      <span>Round</span> <b>{{ init.round.value }}</b>
    </span>

    <NuxtLink
      v-if="role === 'player' && campaign.myCharacterId"
      :to="`/character/${campaign.myCharacterId}?campaign=${campaign.id}`"
      class="pbar__icon"
      aria-label="Open full sheet"
      title="Open full sheet"
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M7 3h8l4 4v14H7V3ZM15 3v4h4M10 12h6M10 16h6" />
      </svg>
    </NuxtLink>
    <BattleGmPhoneMenu v-if="role === 'gm' && init" :init="init" />
    <slot name="tools" />
    <BattleUndoButton
      v-if="init && (role === 'gm' || (role === 'player' && campaign.myCharacterId))"
      icon
    />
    <UiDialog v-model="accountOpen" title="Account" sheet>
      <AppAccountItems role="group" :nav="appNav" @done="accountOpen = false" />
    </UiDialog>
    <UiDialog v-if="gmControls" v-model="tableOpen" title="Table" width="960px">
      <BoardTableAdmin />
    </UiDialog>
  </header>
</template>

<style scoped lang="scss">
.pbar {
  flex: none;
  height: calc(52px + env(safe-area-inset-top));
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px 0 12px;
  padding-top: env(safe-area-inset-top);
  border-bottom: 1px solid var(--line);
  background: var(--nav-bg);
  white-space: nowrap;
}

.pbar__camp {
  min-width: 0;
  flex: 0 1 auto;
}

.pbar__title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  min-height: 44px;
  padding: 0 8px;
  margin-left: -8px;
  border: 0;
  border-radius: min(var(--radius-control), 8px);
  background: none;
  color: var(--page-text);
  font-family: var(--font-display);
  font-size: 16px;
  font-weight: 700;
  letter-spacing: var(--display-spacing, 0.04em);

  &[aria-expanded='true'] {
    background: var(--accent-tint);
  }
}

.pbar__name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pbar__caret {
  font-size: 12px;
  color: var(--page-muted);
}

// A sheet under the bar, the screen's width less a margin; long menus scroll inside.
.pbar__menu {
  position: absolute;
  left: 8px;
  right: 8px;
  top: calc(52px + env(safe-area-inset-top) + 6px);
  z-index: 50;
  max-height: calc(100dvh - 52px - env(safe-area-inset-top) - 16px);
  overflow-y: auto;
  overscroll-behavior: contain;
  box-sizing: border-box;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  white-space: normal;
  box-shadow: var(--shadow-pop);
  // Opaque: the panel colour is translucent in some themes, and the board shows through.
  // A solid nav colour underneath, the panel's own background laid over it.
  isolation: isolate;
  background: var(--nav-bg);

  &::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: -1;
    border-radius: inherit;
    background: var(--panel-bg);
  }
}

.pbar__links {
  display: flex;
  flex-direction: column;
  gap: 2px;

  & + & {
    border-top: 1px solid var(--line);
    padding-top: 10px;
  }

  a,
  button {
    display: flex;
    align-items: center;
    min-height: 44px;
    padding: 0 12px;
    border: 0;
    border-radius: min(var(--radius-control), 8px);
    background: none;
    color: var(--page-text);
    font: inherit;
    text-align: left;
    text-decoration: none;

    &[aria-current='page'] {
      font-weight: 700;
      box-shadow: inset 3px 0 0 var(--accent);
    }
  }
}

// CampaignMenu's rows sit between the link groups.
.pbar__menu > :deep(.bar__meta) {
  border-top: 1px solid var(--line);
  padding-top: 10px;
}

.pbar__account {
  border-top: 1px solid var(--line);
  padding-top: 10px;
}

.pbar__account button {
  justify-content: space-between;
  gap: 12px;
}

.pbar__who {
  font-size: 13px;
  color: var(--page-muted);
}

.pbar__space {
  flex: 1 1 0;
}

.pbar__round {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 28px;
  padding: 0 10px;
  border: 1px solid var(--line-strong);
  border-radius: 999px;
  font-size: 12px;
  color: var(--page-soft);

  b {
    font-family: var(--font-display);
    color: color-mix(in srgb, var(--accent) 70%, var(--page-text));
  }
}

.pbar__icon {
  flex: none;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  color: var(--page-text);

  svg {
    width: 34px;
    height: 34px;
    padding: 7px;
    box-sizing: border-box;
    border-radius: 50%;
    border: 1px solid var(--line-strong);
    background: var(--inset);
  }

  &:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
}
</style>
