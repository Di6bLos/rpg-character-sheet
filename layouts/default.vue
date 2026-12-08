<script setup lang="ts">
// The app shell (design/screens/redesign/README "One bar, not two"): AppBar across the top
// at every size and, on phones, AppBottomNav along the bottom. A screen that brings its own
// bar (the campaign board) or bottom (the phone battle frame, the hero builders) claims it
// with useOwnChrome and the layout steps aside. --bar-h and --bottom-ui on <html> tell
// fixed things (notifications, toasts, the dice tray) where the chrome is.
import { BAR_HEIGHT, BOTTOM_BAR_HEIGHT } from '~/utils/appNav'

const auth = useAuthStore()
const { layout } = useBoardLayout()
const owned = useChromeOwned()

// The phone battle board takes the whole screen (it says so itself).
const phoneBattle = usePhoneFrameMounted()

const showBar = computed(() => !owned.bar.value)
const showBottom = computed(() => layout.value === 'phone' && !owned.bottom.value)
/** Something (ours or the screen's) covers the bottom of a phone screen. */
const bottomCovered = computed(
  () => layout.value === 'phone' && (showBottom.value || owned.bottom.value),
)

watchEffect(() => {
  if (typeof document === 'undefined') return
  const root = document.documentElement.style
  root.setProperty('--bar-h', `${BAR_HEIGHT[layout.value]}px`)
  root.setProperty(
    '--bottom-ui',
    bottomCovered.value ? `calc(${BOTTOM_BAR_HEIGHT}px + env(safe-area-inset-bottom))` : '0px',
  )
})
</script>

<template>
  <div class="shell" :class="{ 'shell--phone': phoneBattle, 'shell--bottom-nav': showBottom }">
    <a class="skip" :href="phoneBattle ? '#battle-content' : '#main'">Skip to content</a>
    <AppBar v-if="showBar" />

    <div v-if="auth.isSuspended" class="suspended" role="alert">
      Your account is suspended. You can read your content but can’t make changes. Contact an admin
      if you think this is a mistake.
    </div>

    <main id="main" class="shell__main">
      <slot />
    </main>

    <AppBottomNav v-if="showBottom" />
  </div>
</template>

<style scoped lang="scss">
.shell {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}

.shell__main {
  flex: 1;
}

// The fixed bottom nav covers the end of the page: leave room for it.
.shell--bottom-nav {
  padding-bottom: calc(62px + env(safe-area-inset-bottom));
}

// The phone battle board is exactly the visible screen: 100vh is taller than that on
// phones while the browser bars show, which would let the page scroll.
.shell--phone {
  min-height: 0;
  height: 100dvh;
  overflow: hidden;

  // Whatever sits above the board (the suspended banner) takes its height from it.
  .shell__main {
    display: flex;
    flex-direction: column;
    min-height: 0;

    // The board's frame (board/Shell) fills it, and the phone frame fills that.
    > :deep(.page) {
      flex: 1 1 0;
      min-height: 0;
    }
  }
}

.skip {
  position: absolute;
  left: 12px;
  top: -60px;
  padding: 10px 16px;
  background: var(--accent);
  color: var(--on-accent);
  border-radius: 8px;
  z-index: 100;
  font-weight: 600;

  &:focus {
    top: 12px;
  }
}

.suspended {
  background: var(--danger-bg);
  color: var(--danger-text);
  padding: 12px clamp(16px, 4vw, 40px);
  text-align: center;
  font-size: 15px;
}
</style>
