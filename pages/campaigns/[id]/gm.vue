<script setup lang="ts">
// GM console: the board with GM controls always on, plus the NPCs tab (child routes). The GM's
// assistants (and site staff seated here) open it too, for the encounter and NPCs; the Journal
// and Maps tabs send them to the player board, where hidden entries and images stay hidden.
definePageMeta({ middleware: 'auth' })

const board = provideCampaignBoard('console')
provideCampaignChat(board.campaignId)
const { campaign, isGm, canAssist, loading, load, campaignId } = board
const route = useRoute()

// An assistant's console has no story tabs (their links already point at the board).
watchEffect(() => {
  if (loading.value || isGm.value || !canAssist.value) return
  const m = /\/gm\/(journal|maps)(\/.*)?$/.exec(route.path)
  if (m)
    void navigateTo(
      {
        path: `/campaigns/${campaignId.value}/board/${m[1]}${m[2] ?? ''}`,
        query: route.query,
        hash: route.hash,
      },
      { replace: true },
    )
})

useHead({ title: () => `${campaign.value?.name ?? 'GM console'} · Lantern` })

onMounted(load)
watch(campaignId, load)
</script>

<template>
  <div v-if="loading" class="spinner" role="status" aria-label="Loading GM console" />
  <div v-else-if="!campaign || !canAssist" class="page page--narrow">
    <div class="empty">
      <h1 style="font-size: 24px; margin-bottom: 8px">This console is for the Game Master</h1>
      <p style="margin-bottom: 16px">
        Only whoever runs the campaign, and the players they pick to assist, can open it.
      </p>
      <NuxtLink to="/campaigns" class="btn">Go to campaigns</NuxtLink>
    </div>
  </div>
  <BoardShell v-else>
    <NuxtPage />
  </BoardShell>
</template>
