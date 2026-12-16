<script setup lang="ts">
// The campaign board and GM console share this frame. On desktop and tablets the app's bar
// (logo, sections, account menu) stays on top and the board's own bar sits under it: the
// battle bar, with the campaign name ▾ (switcher, Playing as, Table) and the board's tabs.
// The Battle tab's frames draw it themselves (with the round and turn tools); the other
// tabs (Journal, Maps & images, NPCs) get it here without them. Phones have room for one
// bar: BattlePhoneBar takes the app's place (its campaign menu holds the sections and
// account items), and the app's bottom nav stays off Battle.
// It also shares the dice tray with the table (`useBattleDiceShare`) and holds the session
// recorder (`provideSessionRecorder`), so a recording keeps running across the tabs.
import { systemLabel } from '~/utils/systems'
import type { PhoneRole } from '~/utils/boardLayout'

const { mode, campaign, isGm, gmControls } = useCampaignBoard()
const { isCurrent, myOptions } = provideBoardNav()
const { layout } = useBoardLayout()

// Phones: the app's bar shows until the campaign has loaded and this frame can draw its own.
useOwnChrome(() => ({ bar: !!campaign.value && layout.value === 'phone' }))

const battle = computed(() => isCurrent('battle'))
const role = computed<PhoneRole>(() =>
  gmControls.value ? 'gm' : campaign.value?.myCharacterId ? 'player' : 'watcher',
)
// Dice rolled at this board show on everyone's screen, whichever tab they're on.
useBattleDiceShare()
provideSessionRecorder()
</script>

<template>
  <div v-if="campaign" class="page shell" :class="{ 'shell--battle': battle }">
    <template v-if="!battle">
      <BattlePhoneBar v-if="layout === 'phone'" :role="role" :app-nav="false" />
      <BattleBar v-else :variant="layout === 'tablet' ? 'tablet' : 'desktop'" />
    </template>
    <div v-if="!battle" class="shell__body">
      <p v-if="mode === 'board' && !isGm && !myOptions.length" class="small muted">
        You have no {{ systemLabel(campaign.system) }} character yet.
        <NuxtLink to="/characters">Create one</NuxtLink> to seat it here.
      </p>
      <slot />
    </div>
    <slot v-else />
  </div>
</template>

<style scoped lang="scss">
// The bar runs the full width; the tab's content keeps a readable width under it.
.shell {
  max-width: none;
  padding: 0;
  gap: 0;
}

.shell__body {
  width: 100%;
  max-width: 1280px;
  margin: 0 auto;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 22px;
  padding: 24px clamp(16px, 4vw, 48px) 64px;
}
</style>
