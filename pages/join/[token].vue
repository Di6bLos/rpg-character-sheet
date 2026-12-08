<script setup lang="ts">
import { supabase } from '~/lib/supabase'
import type { GameSystem } from '~/types'
import { systemLabel } from '~/utils/systems'

definePageMeta({ middleware: 'auth' })
useHead({ title: 'Join a campaign · Lantern' })

const route = useRoute()
const store = useCampaignStore()
const snackbar = useSnackbarStore()

const token = String(route.params.token)
const preview = ref<{
  campaign_id: string
  name: string
  system: GameSystem
  gm_name: string
} | null>(null)
const loading = ref(true)
const joining = ref(false)

onMounted(async () => {
  const { data } = await supabase.rpc('invite_preview', { p_token: token })
  preview.value = (data as (typeof preview.value)[] | null)?.[0] ?? null
  loading.value = false
})

async function join() {
  joining.value = true
  try {
    const { data, error } = await supabase.rpc('join_by_token', { p_token: token })
    if (error) throw error
    await store.fetchMine(true)
    snackbar.show(`You joined ${preview.value?.name ?? 'the campaign'}`)
    await navigateTo(`/campaigns/${data as string}/board`)
  } catch (err) {
    snackbar.error(err, 'Could not join the campaign')
  } finally {
    joining.value = false
  }
}
</script>

<template>
  <div class="join">
    <div v-if="loading" class="spinner" role="status" aria-label="Checking invite" />
    <section v-else-if="!preview" class="panel join__card" role="alert">
      <h1>This invite link isn’t valid</h1>
      <p>It may have expired or been revoked. Ask the Game Master for a new one.</p>
      <div class="join__actions">
        <NuxtLink to="/campaigns" class="btn">Go to campaigns</NuxtLink>
      </div>
    </section>
    <section v-else class="panel join__card" aria-labelledby="join-h">
      <span class="join__eyebrow">You’re invited</span>
      <div class="join__title">
        <h1 id="join-h">{{ preview.name }}</h1>
        <span class="badge" :class="`badge--${preview.system}`">{{
          systemLabel(preview.system)
        }}</span>
      </div>
      <p>
        Run by {{ preview.gm_name }}. You’ll see its battle board, journal and party chat, and can
        seat a {{ systemLabel(preview.system) }} hero there.
      </p>
      <div class="join__actions">
        <button type="button" class="btn" :disabled="joining" @click="join">
          {{ joining ? 'Joining…' : 'Join campaign' }}
        </button>
        <NuxtLink to="/campaigns" class="btn btn--ghost">Not now</NuxtLink>
      </div>
    </section>
  </div>
</template>

<style scoped lang="scss">
.join {
  box-sizing: border-box;
  width: 100%;
  max-width: 560px;
  margin: 0 auto;
  padding: 48px 16px 32px;
}

.join__card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 22px;

  h1 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 26px;
    letter-spacing: var(--display-spacing, 0.06em);
  }

  p {
    margin: 0;
    color: var(--panel-soft);
    line-height: 1.5;
  }
}

.join__eyebrow {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--panel-muted);
}

.join__title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.join__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 6px;

  .btn {
    min-height: 44px;
  }
}
</style>
