<script setup lang="ts">
// The phone's app-level bottom nav (design/screens/redesign ShellPhone): Dashboard,
// Characters, Campaigns, Library, and Me, which opens the account menu as a bottom sheet.
// It mirrors the bar's pills on bigger screens, so no route loses its place.
import { APP_LINKS, ME_ICON, navCurrent } from '~/utils/appNav'

const route = useRoute()
const auth = useAuthStore()
const me = ref(false)
const initial = computed(() => (auth.profile?.display_name?.[0] ?? '?').toUpperCase())
const meCurrent = computed(() => navCurrent(route.path, ['/settings', '/admin']))
watch(
  () => route.fullPath,
  () => (me.value = false),
)
</script>

<template>
  <nav class="bottom-bar bnav" aria-label="Primary" data-track-area="Bottom nav">
    <div class="bottom-bar__list">
      <NuxtLink
        v-for="link in APP_LINKS"
        :key="link.to"
        :to="link.to"
        class="bottom-bar__item"
        :aria-current="navCurrent(route.path, link.match) ? 'page' : undefined"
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
          <path :d="link.icon" />
        </svg>
        <span>{{ link.label }}</span>
      </NuxtLink>
      <button
        type="button"
        class="bottom-bar__item"
        aria-haspopup="dialog"
        :aria-expanded="me"
        :aria-current="meCurrent ? 'page' : undefined"
        :aria-label="`Me: account, signed in as ${auth.profile?.display_name ?? 'player'}`"
        @click="me = true"
      >
        <span v-if="auth.profile?.display_name" class="bnav__avatar" aria-hidden="true">{{
          initial
        }}</span>
        <svg
          v-else
          class="bottom-bar__icon"
          viewBox="0 0 24 24"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path :d="ME_ICON" />
        </svg>
        <span aria-hidden="true">Me</span>
      </button>
    </div>
    <UiDialog v-model="me" title="Account" sheet>
      <AppAccountItems role="group" @done="me = false" />
    </UiDialog>
  </nav>
</template>

<style scoped lang="scss">
@use '../../assets/styles/bottom-bar' as *;
@include bottom-bar;

// Fixed to the bottom of the screen; the layout pads its content by --bottom-ui.
.bnav {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 40;
  padding-left: env(safe-area-inset-left);
  padding-right: env(safe-area-inset-right);
}

.bnav__avatar {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 1px solid currentColor;
  display: grid;
  place-items: center;
  font-size: 11px;
  font-weight: 700;
}
</style>
