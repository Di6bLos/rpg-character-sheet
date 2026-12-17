<script setup lang="ts">
// The session recorder's place on the board bars (Bar, PhoneBar). Players and watchers see a
// "● Recording" chip while the GM records. The GM gets a button that opens the recorder
// (RecorderDialog): "Record" when idle, the elapsed time while recording, and a count of
// recaps still processing; it opens by itself when pieces of a stopped recording wait for Retry.
// Compact (phone): the chip and button shrink to a dot and the time.
import { formatElapsed } from '~/utils/sessionRecording'

defineProps<{ compact?: boolean }>()

const rec = useSessionRecorder()
const open = ref(false)
/** The recorder's controls for this board (off while it records another campaign). */
const controls = computed(() => !!rec?.gmControls.value && !rec.elsewhere.value)

const busy = computed(
  () => rec?.recordings.value.filter((r) => r.status === 'processing').length ?? 0,
)
const running = computed(() => rec?.state.value === 'recording' || rec?.state.value === 'paused')
watch(
  () => rec?.state.value,
  (state) => {
    if (state === 'unsent' && controls.value) open.value = true
  },
  { immediate: true },
)
</script>

<template>
  <template v-if="rec">
    <!-- Recording another campaign: a chip back to it, no controls here. -->
    <NuxtLink
      v-if="rec.elsewhere.value"
      :to="`/campaigns/${rec.campaignId.value}/gm/battle`"
      class="rec rec--live"
      :class="{ 'rec--compact': compact }"
      :title="`Recording ${rec.campaign.value?.name ?? 'another campaign'}: open it`"
      :aria-label="`Recording ${rec.campaign.value?.name ?? 'another campaign'}, ${formatElapsed(rec.elapsedMs.value)}: open it`"
    >
      <span class="rec__dot" :class="{ 'rec__dot--paused': rec.state.value === 'paused' }" />
      <span class="rec__time">{{ formatElapsed(rec.elapsedMs.value) }}</span>
      <span v-if="!compact">{{ rec.campaign.value?.name }}</span>
    </NuxtLink>
    <template v-else-if="controls">
      <button
        type="button"
        class="rec"
        :class="{ 'rec--live': running || rec.live.value, 'rec--compact': compact }"
        aria-haspopup="dialog"
        :aria-label="
          running
            ? `Session recorder, ${rec.state.value === 'paused' ? 'paused' : 'recording'} ${formatElapsed(rec.elapsedMs.value)}`
            : 'Session recorder'
        "
        title="Record the session for an AI recap"
        data-track="Session recorder"
        @click="open = true"
      >
        <span class="rec__dot" :class="{ 'rec__dot--paused': rec.state.value === 'paused' }" />
        <span v-if="running" class="rec__time">{{ formatElapsed(rec.elapsedMs.value) }}</span>
        <span v-else-if="rec.live.value">Recording</span>
        <span v-else-if="!compact">Record</span>
        <span v-if="busy && !running" class="rec__busy" aria-hidden="true">…</span>
      </button>
      <BoardRecorderDialog v-model="open" />
    </template>
    <span
      v-else-if="rec.live.value"
      class="rec rec--live rec--chip"
      :class="{ 'rec--compact': compact }"
      role="status"
      title="The GM is recording this session for a recap"
    >
      <span class="rec__dot" />
      <span>Recording</span>
    </span>
  </template>
</template>

<style scoped lang="scss">
.rec {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 30px;
  padding: 0 10px;
  border: 1px solid var(--line-strong);
  border-radius: 999px;
  background: var(--inset);
  color: var(--page-text);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  text-decoration: none;

  &:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
}

button.rec {
  cursor: pointer;
}

.rec--live {
  border-color: var(--danger);
  background: var(--danger-bg);
  color: var(--danger-text);
}

.rec--chip {
  cursor: default;
}

.rec--compact {
  min-height: 32px;
  padding: 0 8px;
  font-size: 12px;
}

.rec__dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--danger);

  .rec--live & {
    animation: rec-pulse 1.6s ease-in-out infinite;
  }
}

.rec__dot--paused {
  border-radius: 2px;
  animation: none !important;
}

.rec__time {
  font-variant-numeric: tabular-nums;
}

.rec__busy {
  color: var(--page-muted);
}

@keyframes rec-pulse {
  50% {
    opacity: 0.35;
  }
}

@media (prefers-reduced-motion: reduce) {
  .rec__dot {
    animation: none !important;
  }
}
</style>
