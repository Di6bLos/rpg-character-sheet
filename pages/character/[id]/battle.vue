<script setup lang="ts">
// The solo battle screen (BattleSolo) for a hero of yours that sits at no table. A hero seated
// in a campaign plays on that campaign's board instead (its tracker drives the turns), so the
// page sends you there.
import { supabase } from '~/lib/supabase'
import type { Character } from '~/types'
import type { AnySheet } from '~/types/sheets'

definePageMeta({ middleware: 'auth' })

const route = useRoute()
const auth = useAuthStore()
const store = useCharacterStore()

const character = ref<Character<AnySheet> | null>(null)
const campaignId = ref<string | null>(null)
const loading = ref(true)
const failed = ref(false)

async function load() {
  loading.value = true
  failed.value = false
  try {
    const id = String(route.params.id)
    const [found, seat] = await Promise.all([
      store.fetchOne(id),
      supabase.from('campaign_members').select('campaign_id').eq('character_id', id).limit(1),
    ])
    // Unknown seating isn't "unseated": a failed lookup shows the retry screen.
    if (seat.error) throw seat.error
    character.value = found
    campaignId.value = (seat.data?.[0] as { campaign_id: string } | undefined)?.campaign_id ?? null
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}

onMounted(load)

const mine = computed(() => character.value?.user_id === auth.userId)
const canEdit = computed(() => mine.value && !auth.isSuspended)

useHead(() => ({
  title: character.value ? `${character.value.name} · Solo battle` : 'Solo battle',
}))
</script>

<template>
  <div v-if="loading" class="spinner" role="status" aria-label="Loading character" />
  <div v-else-if="!character || !mine || campaignId" class="page page--narrow">
    <div class="empty">
      <template v-if="character && mine && campaignId">
        <h1 style="font-size: 24px; margin-bottom: 8px">{{ character.name }} sits at a table</h1>
        <p style="margin-bottom: 16px">Play them on that campaign's battle board.</p>
        <NuxtLink :to="`/campaigns/${campaignId}/board/battle`" class="btn"
          >Open battle board</NuxtLink
        >
      </template>
      <template v-else>
        <h1 style="font-size: 24px; margin-bottom: 8px">
          {{ failed ? 'Could not load this character' : 'Character not found' }}
        </h1>
        <p style="margin-bottom: 16px">
          {{
            failed
              ? 'Check your connection and try again.'
              : 'Only your own heroes can be played here.'
          }}
        </p>
        <button v-if="failed" type="button" class="btn" @click="load">Try again</button>
        <NuxtLink v-else to="/characters" class="btn">All characters</NuxtLink>
      </template>
    </div>
  </div>
  <BattleSolo v-else :key="character.id" :character="character" :can-edit="canEdit" />
</template>
