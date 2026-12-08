<script setup lang="ts">
// The campaign board and GM console share this frame. It brings its own bar in place of
// the app's (design/screens/redesign/README "One bar, not two"): the battle bar, with the
// campaign name ▾ (switcher, Playing as, Table), the board's tabs and the account menu.
// The Battle tab's frames draw it themselves (with the round and turn tools); the other
// tabs (Journal, Maps & images, NPCs) get it here without them: BattleBar on desktop and
// tablets, BattlePhoneBar on phones, where the app's bottom nav stays.
// It also shares the dice tray with the table (`useBattleDiceShare`).
import { systemLabel } from '~/utils/systems'
import type { PhoneRole } from '~/utils/boardLayout'

const { mode, campaign, isGm, gmControls } = useCampaignBoard()
const { isCurrent, myOptions } = provideBoardNav()
const { layout } = useBoardLayout()

// The app's bar shows until the campaign has loaded and this frame can draw its own.
useOwnChrome(() => ({ bar: !!campaign.value }))

const battle = computed(() => isCurrent('battle'))
const role = computed<PhoneRole>(() =>
  gmControls.value ? 'gm' : campaign.value?.myCharacterId ? 'player' : 'watcher',
)
// Dice rolled at this board show on everyone's screen, whichever tab they're on.
useBattleDiceShare()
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
