<script setup lang="ts">
// The GM's session recorder (useSessionRecorder): before the campaign's first recording the GM
// confirms they told the players; then Start, Pause / Resume and Stop with the elapsed time
// and a level meter; after Stop, pieces that would not upload wait for Retry or to be dropped.
// Below, past recordings with their status: live in another tab, interrupted (its tab stopped
// renewing the lease) with Make recap / Discard, processing, a link to the Journal recap, or
// the error with Retry while the audio is kept.
import type { SessionRecording } from '~/types'
import { formatElapsed, interrupted, recordingLabel } from '~/utils/sessionRecording'

const open = defineModel<boolean>({ required: true })

const rec = useSessionRecorder()!
const { base, isGm } = useCampaignBoard()
const snackbar = useSnackbarStore()

const told = ref(false)
const saving = ref(false)
const running = computed(() => rec.state.value === 'recording' || rec.state.value === 'paused')
const otherLive = computed(() => rec.live.value && rec.state.value === 'idle')

const now = ref(Date.now())
let refresh: ReturnType<typeof setInterval> | undefined

async function reload(cleanup: boolean) {
  await rec.loadRecordings(cleanup)
  now.value = Date.now()
}

watch(
  open,
  (isOpen) => {
    clearInterval(refresh)
    if (!isOpen) return
    void reload(true)
    refresh = setInterval(() => void reload(false), 30_000)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearInterval(refresh))

async function confirmAndStart() {
  saving.value = true
  try {
    if (!rec.noticeGiven.value) await rec.confirmNotice()
    await rec.start()
  } catch (err) {
    snackbar.error(err, 'Could not start the recording')
  } finally {
    saving.value = false
  }
}

function when(r: SessionRecording) {
  return new Date(r.started_at).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

function stepText(r: SessionRecording) {
  const p = rec.progress.value[r.id]
  return p ? `Step ${p.done} of ${p.steps}` : ''
}

const isCurrent = (r: SessionRecording) => rec.current.value?.id === r.id
const isInterrupted = (r: SessionRecording) => !isCurrent(r) && interrupted(r, now.value)
const elsewhere = (r: SessionRecording) =>
  r.status === 'recording' && !isCurrent(r) && !isInterrupted(r)
</script>

<template>
  <UiDialog v-model="open" title="Session recorder" width="520px">
    <div class="recd">
      <div v-if="rec.state.value === 'unsent'" class="recd__live" role="alert">
        <p class="recd__error">
          <template v-if="rec.unsent.value">
            {{ rec.unsent.value }} piece{{ rec.unsent.value === 1 ? '' : 's' }} of the recording
            could not be uploaded. The recap waits until they are uploaded or you leave them out.
          </template>
          <template v-else>{{
            rec.error.value || 'The recording could not be handed over.'
          }}</template>
        </p>
        <div class="row recd__buttons">
          <button v-if="rec.unsent.value" type="button" class="btn" @click="rec.retryUnsent()">
            Try the upload again
          </button>
          <button type="button" class="btn btn--ghost" @click="rec.dropUnsent()">
            {{ rec.unsent.value ? 'Make the recap without them' : 'Make the recap' }}
          </button>
        </div>
      </div>

      <template v-else-if="!running && rec.state.value !== 'stopping'">
        <p v-if="otherLive" class="recd__note recd__note--live" role="status">
          Someone else is already recording this session.
        </p>
        <template v-else>
          <p v-if="isGm" class="recd__note">
            Record the table’s audio: it’s transcribed, then your AI writes a recap into the Journal
            (only you see it until you share it) and posts a short version to party chat. It runs on
            your keys in Settings → AI providers (the recap on your default one), or a free Scribe
            question. Your browser will ask to use the microphone. The audio goes to your campaign’s
            private storage in 5-minute pieces that only you and your assistants can open, and is
            deleted once the recap is written.
          </p>
          <p v-else class="recd__note">
            Record the table’s audio: it’s transcribed, then your AI writes a recap into the GM’s
            Journal (the GM decides when to share it) and posts a short version to party chat. It
            runs on your keys in Settings → AI providers (the recap on your default one), or a free
            Scribe question. Your browser will ask to use the microphone. The audio goes to the
            campaign’s private storage in 5-minute pieces that only the GM and assistants can open,
            and is deleted once the recap is written.
          </p>
          <label v-if="!rec.noticeGiven.value" class="recd__consent">
            <input v-model="told" type="checkbox" />
            <span
              >I’ve told the players that sessions will be recorded. Everyone at the board sees a
              “Recording” sign while it runs.</span
            >
          </label>
          <button
            type="button"
            class="btn"
            :disabled="
              saving || rec.state.value === 'starting' || (!rec.noticeGiven.value && !told)
            "
            @click="confirmAndStart"
          >
            {{ rec.state.value === 'starting' ? 'Starting…' : '● Start recording' }}
          </button>
        </template>
        <p v-if="rec.error.value" class="recd__error" role="alert">{{ rec.error.value }}</p>
      </template>

      <div v-else class="recd__live">
        <div class="recd__clock" role="timer" aria-live="off">
          <span class="recd__dot" :class="{ 'recd__dot--paused': rec.state.value === 'paused' }" />
          {{ formatElapsed(rec.elapsedMs.value) }}
          <small>{{
            rec.state.value === 'paused'
              ? 'Paused'
              : rec.state.value === 'stopping'
                ? 'Saving the last piece…'
                : 'Recording'
          }}</small>
        </div>
        <div
          class="recd__meter"
          role="meter"
          aria-label="Microphone level"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-valuenow="Math.round(rec.meter.value * 100)"
        >
          <span :style="{ transform: `scaleX(${rec.meter.value})` }" />
        </div>
        <div class="row recd__buttons">
          <button
            v-if="rec.state.value === 'recording'"
            type="button"
            class="btn btn--ghost"
            @click="rec.pause()"
          >
            ❚❚ Pause
          </button>
          <button
            v-else-if="rec.state.value === 'paused'"
            type="button"
            class="btn btn--ghost"
            @click="rec.resume()"
          >
            ▶ Resume
          </button>
          <button
            type="button"
            class="btn btn--danger"
            :disabled="rec.state.value === 'stopping'"
            @click="rec.stop()"
          >
            ■ Stop and make the recap
          </button>
        </div>
      </div>

      <section v-if="rec.recordings.value.length" class="recd__past" aria-labelledby="recd-past">
        <h3 id="recd-past">Recordings</h3>
        <ul>
          <li v-for="r in rec.recordings.value" :key="r.id" class="recd__row">
            <div class="grow">
              <b>{{ when(r) }}</b>
              <span v-if="r.duration_ms" class="small muted">
                · {{ formatElapsed(r.duration_ms) }}</span
              >
              <p class="small" :class="r.status === 'failed' ? 'recd__error' : 'muted'">
                <template v-if="isInterrupted(r)"
                  >Interrupted: the recording stopped without Stop.</template
                >
                <template v-else-if="elsewhere(r)">Recording in another tab.</template>
                <template v-else>{{ recordingLabel(r) }}</template>
                <template v-if="r.status === 'processing' && stepText(r)">
                  · {{ stepText(r) }}</template
                >
              </p>
            </div>
            <NuxtLink
              v-if="isGm && r.status === 'done' && r.journal_entry_id"
              :to="`${base}/journal/log?entry=${r.journal_entry_id}`"
              class="btn btn--ghost btn--sm"
              @click="open = false"
              >Open recap</NuxtLink
            >
            <span v-else-if="r.status === 'done'" class="small muted">In the GM’s Journal</span>
            <template v-if="isInterrupted(r)">
              <button type="button" class="btn btn--sm" @click="rec.finish(r)">Make recap</button>
              <button type="button" class="btn btn--ghost btn--sm" @click="rec.discard(r)">
                Discard
              </button>
            </template>
            <template v-if="r.status === 'failed'">
              <button
                v-if="!r.audio_deleted"
                type="button"
                class="btn btn--sm"
                @click="rec.retry(r)"
              >
                Retry
              </button>
              <button type="button" class="btn btn--ghost btn--sm" @click="rec.discard(r)">
                Delete
              </button>
            </template>
          </li>
        </ul>
      </section>
    </div>
  </UiDialog>
</template>

<style scoped lang="scss">
.recd {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.recd__note {
  margin: 0;
  font-size: 14px;
  line-height: 1.5;
  color: var(--page-soft);
}

.recd__note--live {
  color: var(--danger);
  font-weight: 600;
}

.recd__consent {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  font-size: 14px;
  line-height: 1.4;

  input {
    margin-top: 3px;
  }
}

.recd__error {
  margin: 0;
  color: var(--danger);
}

.recd__live {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.recd__clock {
  display: flex;
  align-items: baseline;
  gap: 10px;
  font-size: 32px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;

  small {
    font-size: 14px;
    font-weight: 600;
    color: var(--page-muted);
  }
}

.recd__dot {
  align-self: center;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--danger);
}

.recd__dot--paused {
  border-radius: 3px;
  background: var(--page-muted);
}

.recd__meter {
  height: 8px;
  border-radius: 4px;
  background: var(--inset);
  overflow: hidden;

  span {
    display: block;
    height: 100%;
    background: var(--accent);
    transform-origin: left;
    transition: transform 80ms linear;
  }
}

.recd__buttons {
  gap: 8px;
  flex-wrap: wrap;
}

.recd__past {
  border-top: 1px solid var(--line);
  padding-top: 12px;

  h3 {
    margin: 0 0 8px;
    font-size: 15px;
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
}

.recd__row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;

  p {
    margin: 2px 0 0;
  }
}
</style>
