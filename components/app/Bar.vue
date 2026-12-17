<script setup lang="ts">
// The app's one bar (design/screens/redesign Shell, ShellTablet, ShellPhone): full width,
// 48px on desktop, 56px on tablets (44px targets), 52px on phones. Desktop: the logo and
// wordmark, the sections as pills, the page's controls (AppBarSection), the account menu.
// Tablet: the logo's mark alone. Phone: the logo or the page's title (AppBarTitle) and the
// page's controls; the sections and the account live in the bottom nav there. A session
// recording running away from its campaign's board shows as AppRecordingChip.
import { APP_LINKS, navCurrent } from '~/utils/appNav'

const route = useRoute()
const { layout } = useBoardLayout()
const phone = computed(() => layout.value === 'phone')
</script>

<template>
  <header class="abar" :class="`abar--${layout}`" data-track-area="Top bar">
    <NuxtLink to="/dashboard" class="abar__logo" aria-label="Lantern dashboard">
      <LanternLogo :size="layout === 'tablet' ? 30 : 22" :word="layout !== 'tablet'" />
    </NuxtLink>
    <div id="app-bar-title" class="abar__title" />
    <nav v-if="!phone" aria-label="Primary" class="abar__nav">
      <NuxtLink
        v-for="link in APP_LINKS"
        :key="link.to"
        :to="link.to"
        :aria-current="navCurrent(route.path, link.match) ? 'page' : undefined"
        >{{ link.label }}</NuxtLink
      >
    </nav>
    <div id="app-bar-section" class="abar__section" />
    <AppRecordingChip :compact="phone" />
    <AppAccountMenu v-if="!phone" :size="layout === 'tablet' ? 40 : 36" />
  </header>
</template>

<style scoped lang="scss">
.abar {
  flex: none;
  box-sizing: border-box;
  min-height: 48px;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 4px 20px;
  border-bottom: 1px solid var(--line);
  background: var(--nav-bg);
  white-space: nowrap;
  position: relative;
  z-index: 40;
}

.abar--tablet {
  min-height: 56px;
  gap: 12px;
  padding: 6px 16px;
}

.abar--phone {
  min-height: calc(52px + env(safe-area-inset-top));
  gap: 10px;
  padding: env(safe-area-inset-top) max(12px, env(safe-area-inset-right)) 0
    max(12px, env(safe-area-inset-left));
}

.abar__logo {
  flex: none;
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  text-decoration: none;

  :deep(.logo) {
    gap: 8px;
  }

  :deep(.logo__word) {
    font-size: 15px;
    letter-spacing: 0.12em;
  }
}

// A page's title takes the logo's place on the phone.
.abar:has(.abar__title > *) .abar__logo {
  display: none;
}

.abar__title {
  display: contents;

  > :deep(*) {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}

.abar__nav {
  flex: none;
  display: flex;
  gap: 3px;

  a {
    display: inline-flex;
    align-items: center;
    min-height: 32px;
    padding: 0 12px;
    border-radius: 999px;
    color: var(--page-muted);
    font-size: 14px;
    font-weight: 600;
    text-decoration: none;

    &:hover {
      color: var(--page-text);
    }

    &[aria-current='page'] {
      background: var(--accent-tint);
      color: var(--accent-text);
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 45%, transparent);
    }
  }
}

.abar--tablet .abar__nav a {
  min-height: 44px;
  padding: 0 14px;
}

// The page's controls fill the rest of the bar, right-aligned; a control with
// `margin-right: auto` (a back link) sits at the left end.
.abar__section {
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
}
</style>
