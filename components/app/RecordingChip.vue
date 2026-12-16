<script setup lang="ts">
// The app bar's "● Recording" chip: a session recording keeps running while its GM or
// assistant is away from that campaign's board (dashboard, a sheet, the Library…). The chip
// links back to the campaign's console and has Stop, which makes the recap. On the recording
// campaign's own board the board bar's recorder button shows it instead.
import { campaignOfPath, formatElapsed } from '~/utils/sessionRecording'

defineProps<{ compact?: boolean }>()

const rec = useSessionRecorder()
const route = useRoute()

const active = computed(() => {
  const s = rec?.state.value
  return s === 'recording' || s === 'paused' || s === 'stopping' || s === 'unsent'
})
const onItsBoard = computed(() => campaignOfPath(route.path)?.id === rec?.campaignId.value)
const shown = computed(() => !!rec && active.value && !onItsBoard.value)
const name = computed(() => rec?.campaign.value?.name ?? 'your campaign')
const to = computed(() => `/campaigns/${rec?.campaignId.value}/gm/battle`)
const label = computed(() => {
  const s = rec?.state.value
  if (s === 'stopping') return 'Saving the recording…'
  if (s === 'unsent') return 'Recording needs you'
  return `${s === 'paused' ? 'Paused' : 'Recording'} ${formatElapsed(rec?.elapsedMs.value ?? 0)}`
})
</script>

<template>
  <div v-if="shown && rec" class="arec" role="status" data-track-area="Recording chip">
    <NuxtLink
      :to="to"
      class="arec__link"
      :title="`${label}: ${name}. Open its console.`"
      :aria-label="`${label}, ${name}. Open its console`"
    >
      <span class="arec__dot" :class="{ 'arec__dot--paused': rec.state.value === 'paused' }" />
      <span class="arec__time">{{ label }}</span>
      <span v-if="!compact" class="arec__name">{{ name }}</span>
    </NuxtLink>
    <button
      v-if="rec.state.value === 'recording' || rec.state.value === 'paused'"
      type="button"
      class="arec__stop"
      :aria-label="`Stop recording ${name} and make the recap`"
      title="Stop and make the recap"
      @click="rec.stop()"
    >
      <span aria-hidden="true">■</span><span v-if="!compact"> Stop</span>
    </button>
  </div>
</template>

<style scoped lang="scss">
.arec {
  flex: none;
  display: inline-flex;
  align-items: stretch;
  min-height: 30px;
  border: 1px solid var(--danger);
  border-radius: 999px;
  overflow: hidden;
  font-size: 13px;
  font-weight: 600;
}

.arec__link,
.arec__stop {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 10px;
  color: var(--page-text);
  text-decoration: none;
  background: var(--inset);
  font: inherit;
}

.arec__stop {
  border: 0;
  border-left: 1px solid var(--line-strong);
  cursor: pointer;

  &:hover {
    background: var(--line);
  }
}

.arec__name {
  max-width: 14ch;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--page-muted);
  font-weight: 500;
}

.arec__dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--danger);
  animation: arec-pulse 1.4s ease-in-out infinite;

  &--paused {
    animation: none;
    opacity: 0.5;
  }
}

@keyframes arec-pulse {
  50% {
    opacity: 0.35;
  }
}

@media (prefers-reduced-motion: reduce) {
  .arec__dot {
    animation: none;
  }
}

// Touch screens: 44px targets.
@media (hover: none) and (pointer: coarse) {
  .arec {
    min-height: 44px;
  }
}
</style>
