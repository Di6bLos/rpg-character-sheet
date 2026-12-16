import type { InjectionKey } from 'vue'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from '~/lib/supabase'
import type { SessionRecording } from '~/types'
import { functionError } from '~/stores/aiKeys'
import { CAMPAIGN_BUCKET } from './useBoardItems'
import {
  AUDIO_BITS_PER_SECOND,
  CHUNK_MS,
  campaignOfPath,
  CLEANUP_PAGE,
  HEARTBEAT_MS,
  UPLOAD_ATTEMPTS,
  chunkPath,
  cleanupFilter,
  extFor,
  interrupted,
  invokeMayStillRun,
  level,
  pickFormat,
} from '~/utils/sessionRecording'

export type RecorderState = 'idle' | 'starting' | 'recording' | 'paused' | 'stopping' | 'unsent'

const COLUMNS =
  'id, campaign_id, gm_id, status, mime, started_at, heartbeat_at, ended_at, duration_ms, chunk_count, journal_entry_id, error, audio_deleted'
/** How long a call that errored in transit is waited on before the GM is told to check back. */
const RECONCILE_MS = 5 * 60_000

function micMessage(err: unknown): string {
  const name = (err as { name?: string })?.name
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Microphone access was blocked. Allow it in your browser’s site settings, then try again.'
  }
  if (name === 'NotFoundError') return 'No microphone was found on this device.'
  if (name === 'NotReadableError') return 'The microphone is in use by another app.'
  return 'Could not start the microphone.'
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * The session recorder, one for the whole app (`app.vue`), so a recording keeps running while
 * the GM or an assistant looks at the dashboard, a sheet or the Library: only Stop (or closing
 * the tab) ends it. It follows the campaign board on screen until a recording starts, then
 * stays on that campaign (`lockedId`) until it is idle again. Everyone gets `live`: a recording runs
 * (`campaigns.recording_since`, re-read on a `recording` broadcast and on every reconnect, so
 * a board opened mid-session shows it too). The GM records: the microphone goes through a
 * MediaRecorder restarted every `CHUNK_MS`, so each chunk is a file of its own, uploaded to
 * campaign-files/{campaign}/recordings/{recording}/ as it ends. The table's indicator goes up
 * before the microphone records, and the recording tab renews `heartbeat_at` while it holds
 * the recording, so other tabs see it as live rather than interrupted. A chunk that will not
 * upload is kept for Retry, and Stop waits until each one is uploaded or the GM drops it,
 * then hands the recording to the `session-recap` Edge Function, called step by step until
 * the recap is in the Journal.
 */
function createRecorder() {
  const route = useRoute()
  const store = useCampaignStore()
  const snackbar = useSnackbarStore()

  const live = ref(false)
  const state = ref<RecorderState>('idle')
  /** The campaign a running (or stopping) recording belongs to; null while idle. */
  const lockedId = ref<string | null>(null)
  const onScreen = computed(() => campaignOfPath(route.path))
  const campaignId = computed(() => lockedId.value ?? onScreen.value?.id ?? '')
  const campaign = computed(() => (campaignId.value ? store.byId(campaignId.value) : null))
  /**
   * The recorder's controls: the GM or an assistant of the campaign, in its console (or with
   * their recording running, wherever they are).
   */
  const gmControls = computed(
    () =>
      !!campaign.value &&
      (campaign.value.myRole === 'gm' || campaign.value.myAssist) &&
      (!!lockedId.value || !!onScreen.value?.console),
  )
  /** A recording is held for another campaign than the board on screen. */
  const elsewhere = computed(
    () => !!lockedId.value && !!onScreen.value && onScreen.value.id !== lockedId.value,
  )
  watch(state, (s) => {
    if (s === 'idle') lockedId.value = null
  })
  const current = ref<SessionRecording | null>(null)
  const recordings = ref<SessionRecording[]>([])
  const elapsedMs = ref(0)
  const meter = ref(0)
  const error = ref('')
  const progress = ref<Record<string, { done: number; steps: number }>>({})
  const unsent = ref(0)
  const noticeGiven = computed(() => !!campaign.value?.recording_notice_at)

  let channel: RealtimeChannel | null = null
  let stream: MediaStream | null = null
  let recorder: MediaRecorder | null = null
  let audio: AudioContext | null = null
  let analyser: AnalyserNode | null = null
  let frame = 0
  let ticker: ReturnType<typeof setInterval> | undefined
  let heartbeat: ReturnType<typeof setInterval> | undefined
  let format = { mime: '', ext: 'webm' }
  let chunkNo = 0
  let chunkStartedMs = 0
  let runStart = 0
  let banked = 0
  let stoppedMs = 0
  let uploaded = 0
  let uploads: Promise<unknown> = Promise.resolve()
  let startGen = 0
  let disposed = false
  const pending = new Map<number, Blob>()
  const processing = new Set<string>()

  async function readLive() {
    if (!campaignId.value) return void (live.value = false)
    const id = campaignId.value
    const { data } = await supabase
      .from('campaigns')
      .select('recording_since')
      .eq('id', id)
      .maybeSingle()
    if (id === campaignId.value) live.value = !!data?.recording_since
  }

  function nudge() {
    void channel?.send({ type: 'broadcast', event: 'recording', payload: {} })
  }

  function subscribe() {
    if (channel) void supabase.removeChannel(channel)
    channel = null
    live.value = false
    if (!campaignId.value) return
    channel = supabase
      .channel(`session-recording-${campaignId.value}`)
      .on('broadcast', { event: 'recording' }, () => void readLive())
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') void readLive()
      })
  }

  async function setLive(on: boolean) {
    await store.setRecording(campaignId.value, on)
    live.value = on
    nudge()
  }

  // --- The GM's list ---------------------------------------------------------------------

  /** Deletes a recording's audio, throwing unless storage confirms it. */
  async function removeAudio(r: Pick<SessionRecording, 'id' | 'campaign_id'>) {
    const folder = `${r.campaign_id}/recordings/${r.id}`
    const bucket = supabase.storage.from(CAMPAIGN_BUCKET)
    const { data, error: listError } = await bucket.list(folder, { limit: 1000 })
    if (listError) throw listError
    const paths = (data ?? []).map((f) => `${folder}/${f.name}`)
    if (!paths.length) return
    const { error: removeError } = await bucket.remove(paths)
    if (removeError) throw removeError
  }

  /** Deletes the audio of every recapped or long-failed recording, a page at a time. */
  async function cleanupAudio() {
    let after = ''
    let failed = 0
    for (;;) {
      let query = supabase
        .from('session_recordings')
        .select('id, campaign_id')
        .eq('campaign_id', campaignId.value)
        .eq('audio_deleted', false)
        .or(cleanupFilter(Date.now()))
        .order('id')
        .limit(CLEANUP_PAGE)
      if (after) query = query.gt('id', after)
      const { data, error: listError } = await query
      if (listError) throw listError
      const rows = (data ?? []) as Pick<SessionRecording, 'id' | 'campaign_id'>[]
      for (const r of rows) {
        try {
          await removeAudio(r)
          const { error: flagError } = await supabase
            .from('session_recordings')
            .update({ audio_deleted: true })
            .eq('id', r.id)
          if (flagError) throw flagError
          patchLocal(r.id, { audio_deleted: true })
        } catch {
          failed++
        }
      }
      if (rows.length < CLEANUP_PAGE) break
      after = rows[rows.length - 1]!.id
    }
    if (failed) throw new Error(`The audio of ${failed} old recording(s) could not be deleted yet.`)
  }

  async function loadRecordings(cleanup = true) {
    if (!gmControls.value) return
    const { data, error: loadError } = await supabase
      .from('session_recordings')
      .select(COLUMNS)
      .eq('campaign_id', campaignId.value)
      .order('started_at', { ascending: false })
      .limit(20)
    if (loadError) return snackbar.error(loadError, 'Could not load the session recordings')
    recordings.value = (data ?? []) as SessionRecording[]
    if (cleanup) {
      await cleanupAudio().catch((err) => snackbar.error(err, 'Could not delete old audio'))
    }
  }

  function patchLocal(id: string, patch: Partial<SessionRecording>) {
    const row = recordings.value.find((r) => r.id === id)
    if (row) Object.assign(row, patch)
    if (current.value?.id === id) Object.assign(current.value, patch)
  }

  // --- Recording -------------------------------------------------------------------------

  function elapsedNow() {
    return banked + (state.value === 'recording' ? performance.now() - runStart : 0)
  }

  /** Uploads one chunk; one that keeps failing stays in `pending` for Retry. */
  async function uploadChunk(rec: SessionRecording, n: number, blob: Blob) {
    const path = chunkPath(rec.campaign_id, rec.id, n, extFor(blob.type || format.mime))
    for (let attempt = 1; ; attempt++) {
      const { error: upError } = await supabase.storage
        .from(CAMPAIGN_BUCKET)
        .upload(path, blob, { contentType: blob.type || 'audio/webm', upsert: true })
      if (!upError) break
      if (attempt >= UPLOAD_ATTEMPTS) {
        pending.set(n, blob)
        unsent.value = pending.size
        snackbar.error(
          upError,
          'A piece of the recording could not be uploaded; it is kept for Retry',
        )
        return
      }
      await wait(2000 * attempt)
    }
    pending.delete(n)
    unsent.value = pending.size
    uploaded++
    await supabase
      .from('session_recordings')
      .update({ chunk_count: uploaded, duration_ms: Math.round(elapsedNow()) })
      .eq('id', rec.id)
    patchLocal(rec.id, { chunk_count: uploaded })
  }

  async function retryPending(rec: SessionRecording) {
    for (const [n, blob] of [...pending].sort((a, b) => a[0] - b[0])) {
      await uploadChunk(rec, n, blob)
    }
  }

  function startHeartbeat(id: string) {
    clearInterval(heartbeat)
    heartbeat = setInterval(() => {
      void supabase
        .from('session_recordings')
        .update({ heartbeat_at: new Date().toISOString() })
        .eq('id', id)
        .eq('status', 'recording')
        .then(({ error: beatError }) => {
          if (beatError) console.warn('Recording heartbeat failed', beatError.message)
        })
    }, HEARTBEAT_MS)
  }

  function stopHeartbeat() {
    clearInterval(heartbeat)
    heartbeat = undefined
  }

  async function deleteRow(id: string) {
    await supabase.from('session_recordings').delete().eq('id', id)
  }

  function startChunk(rec: SessionRecording) {
    if (!stream) return
    const options: MediaRecorderOptions = { audioBitsPerSecond: AUDIO_BITS_PER_SECOND }
    if (format.mime) options.mimeType = format.mime
    const next = new MediaRecorder(stream, options)
    const parts: Blob[] = []
    const n = ++chunkNo
    next.ondataavailable = (e) => {
      if (e.data.size) parts.push(e.data)
    }
    next.onstop = () => {
      if (!parts.length) return
      const blob = new Blob(parts, { type: parts[0]!.type || next.mimeType || format.mime })
      uploads = uploads.then(() => uploadChunk(rec, n, blob))
    }
    next.start()
    recorder = next
    chunkStartedMs = elapsedNow()
  }

  function rotate() {
    const rec = current.value
    if (!rec || state.value !== 'recording' || !recorder) return
    if (elapsedNow() - chunkStartedMs < CHUNK_MS) return
    recorder.stop()
    startChunk(rec)
  }

  function startMeter() {
    if (!stream) return
    try {
      audio = new AudioContext()
      analyser = audio.createAnalyser()
      analyser.fftSize = 1024
      audio.createMediaStreamSource(stream).connect(analyser)
      const samples = new Uint8Array(analyser.fftSize)
      const draw = () => {
        if (!analyser) return
        analyser.getByteTimeDomainData(samples)
        meter.value = state.value === 'recording' ? level(samples) : 0
        frame = requestAnimationFrame(draw)
      }
      draw()
    } catch {
      meter.value = 0
    }
  }

  function releaseMic() {
    cancelAnimationFrame(frame)
    clearInterval(ticker)
    stream?.getTracks().forEach((t) => t.stop())
    void audio?.close().catch(() => undefined)
    stream = null
    audio = null
    analyser = null
    recorder = null
    meter.value = 0
  }

  async function confirmNotice() {
    await store.confirmRecordingNotice(campaignId.value)
  }

  /** Start: microphone, then the recording row, then the table's sign, and only then record. */
  async function start() {
    if (state.value !== 'idle' || !gmControls.value) return
    error.value = ''
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      error.value = 'This browser cannot record audio.'
      return
    }
    const gen = ++startGen
    const cancelled = () => gen !== startGen
    // From here the recorder stays on this campaign, wherever the app goes, until it's idle.
    lockedId.value = campaignId.value
    state.value = 'starting'
    let acquired: MediaStream
    try {
      acquired = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (err) {
      if (cancelled()) return
      error.value = micMessage(err)
      state.value = 'idle'
      return
    }
    if (cancelled()) {
      acquired.getTracks().forEach((t) => t.stop())
      return
    }
    stream = acquired
    format = pickFormat((m) => MediaRecorder.isTypeSupported(m))
    const { data, error: insertError } = await supabase
      .from('session_recordings')
      .insert({ campaign_id: campaignId.value, mime: format.mime || 'audio/webm' })
      .select(COLUMNS)
      .single()
    if (cancelled()) {
      releaseMic()
      if (data) await deleteRow((data as SessionRecording).id)
      return
    }
    if (insertError || !data) {
      releaseMic()
      state.value = 'idle'
      error.value =
        insertError?.code === '23505'
          ? 'Another GM is already recording this session.'
          : (insertError?.message ?? 'Could not start the recording.')
      return
    }
    const rec = data as SessionRecording
    try {
      await setLive(true)
    } catch (err) {
      releaseMic()
      await deleteRow(rec.id)
      if (cancelled()) return
      state.value = 'idle'
      error.value = `The table’s “Recording” sign could not be shown, so nothing was recorded. ${
        err instanceof Error ? err.message : ''
      }`.trim()
      return
    }
    if (cancelled()) {
      releaseMic()
      await deleteRow(rec.id)
      await setLive(false).catch(() => undefined)
      return
    }
    current.value = rec
    recordings.value = [rec, ...recordings.value]
    chunkNo = 0
    banked = 0
    uploaded = 0
    pending.clear()
    unsent.value = 0
    uploads = Promise.resolve()
    runStart = performance.now()
    state.value = 'recording'
    startChunk(rec)
    startMeter()
    startHeartbeat(rec.id)
    ticker = setInterval(() => {
      elapsedMs.value = elapsedNow()
      rotate()
    }, 500)
  }

  function pause() {
    if (state.value !== 'recording' || !recorder) return
    banked = elapsedNow()
    recorder.pause()
    state.value = 'paused'
    elapsedMs.value = banked
  }

  function resume() {
    if (state.value !== 'paused' || !recorder) return
    recorder.resume()
    runStart = performance.now()
    state.value = 'recording'
  }

  async function stop() {
    const rec = current.value
    if (!rec || (state.value !== 'recording' && state.value !== 'paused')) return
    stoppedMs = Math.round(elapsedNow())
    state.value = 'stopping'
    const last = recorder
    if (last && last.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        last.addEventListener('stop', () => resolve(), { once: true })
        last.stop()
      })
    }
    releaseMic()
    await uploads
    await setLive(false).catch((err) => snackbar.error(err, 'Could not clear the indicator'))
    if (pending.size) await retryPending(rec)
    if (pending.size) {
      state.value = 'unsent'
      if (disposed) stopHeartbeat()
      return
    }
    await handOver(rec)
  }

  /** Ends the recording row and starts the recap; on failure the GM can try again. */
  async function handOver(rec: SessionRecording) {
    const ended = {
      status: 'processing' as const,
      ended_at: new Date().toISOString(),
      duration_ms: stoppedMs,
    }
    const { error: endError } = await supabase
      .from('session_recordings')
      .update(ended)
      .eq('id', rec.id)
    if (endError) {
      state.value = 'unsent'
      error.value = endError.message
      if (disposed) stopHeartbeat()
      return
    }
    stopHeartbeat()
    patchLocal(rec.id, ended)
    current.value = null
    state.value = 'idle'
    error.value = ''
    elapsedMs.value = 0
    void process(rec.id)
  }

  /** After Stop: upload the pieces that failed again, then make the recap if they all went. */
  async function retryUnsent() {
    const rec = current.value
    if (!rec || state.value !== 'unsent') return
    state.value = 'stopping'
    await retryPending(rec)
    if (pending.size) {
      state.value = 'unsent'
      return
    }
    await handOver(rec)
  }

  /** After Stop: make the recap without the pieces that would not upload. */
  async function dropUnsent() {
    const rec = current.value
    if (!rec || state.value !== 'unsent') return
    pending.clear()
    unsent.value = 0
    state.value = 'stopping'
    await handOver(rec)
  }

  /** Runs the Edge Function's steps until the recap is written or a step fails. */
  async function process(id: string, retry = false) {
    if (processing.has(id)) return
    processing.add(id)
    patchLocal(id, { status: 'processing', error: null })
    let first = true
    let stalledSince: number | null = null
    try {
      for (;;) {
        const { data, error: invokeError } = await supabase.functions.invoke('session-recap', {
          body: { recordingId: id, retry: retry && first },
        })
        first = false
        if (invokeError) {
          const message = await functionError(invokeError)
          const status = (invokeError as { context?: { status?: number } }).context?.status
          if (!invokeMayStillRun(status)) throw new Error(message)
          stalledSince ??= Date.now()
          if (Date.now() - stalledSince > RECONCILE_MS) {
            throw new Error(`${message} The recap may still finish; check back in a few minutes.`)
          }
          await wait(10_000)
          continue
        }
        stalledSince = null
        const result = data as {
          status: string
          busy?: boolean
          done?: number
          steps?: number
          journalEntryId?: string
          error?: string
        }
        if (result.done && result.steps) {
          progress.value = { ...progress.value, [id]: { done: result.done, steps: result.steps } }
        }
        if (result.status === 'done') {
          snackbar.show('Session recap ready in the Journal')
          break
        }
        if (result.status === 'failed') throw new Error(result.error || 'The recap failed.')
        if (result.busy) await wait(5000)
      }
    } catch (err) {
      snackbar.error(err, 'The session recap failed')
    } finally {
      processing.delete(id)
      await loadRecordings()
    }
  }

  async function retry(r: SessionRecording) {
    await process(r.id, r.status === 'failed')
  }

  /** A live row nobody holds any more (`interrupted`): fresh data decides, not the list. */
  async function stillInterrupted(r: SessionRecording) {
    const { data, error: readError } = await supabase
      .from('session_recordings')
      .select(COLUMNS)
      .eq('id', r.id)
      .maybeSingle()
    if (readError) throw readError
    const row = data as SessionRecording | null
    if (row && row.status === 'recording' && !interrupted(row, Date.now())) {
      patchLocal(r.id, row)
      throw new Error('This recording is still running.')
    }
    return row
  }

  /** A recording whose tab closed mid-session: recap what was uploaded. */
  async function finish(r: SessionRecording) {
    try {
      if (!(await stillInterrupted(r))) return void (await loadRecordings(false))
      const { error: endError } = await supabase
        .from('session_recordings')
        .update({ status: 'processing', ended_at: new Date().toISOString() })
        .eq('id', r.id)
        .eq('status', 'recording')
      if (endError) throw endError
    } catch (err) {
      return snackbar.error(err, 'Could not make the recap')
    }
    await setLive(false).catch(() => undefined)
    await process(r.id)
  }

  async function discard(r: SessionRecording) {
    try {
      if (r.status === 'recording' && !(await stillInterrupted(r))) {
        return void (await loadRecordings(false))
      }
      await removeAudio(r)
      const { error: delError } = await supabase.from('session_recordings').delete().eq('id', r.id)
      if (delError) throw delError
    } catch (err) {
      return snackbar.error(err, 'Could not discard the recording')
    }
    if (r.status === 'recording') await setLive(false).catch(() => undefined)
    recordings.value = recordings.value.filter((x) => x.id !== r.id)
  }

  function warnUnload(event: BeforeUnloadEvent) {
    if (state.value !== 'idle' && state.value !== 'starting') event.preventDefault()
  }

  onMounted(() => window.addEventListener('beforeunload', warnUnload))
  // The board on screen changed (or the recording's lock let go): follow that campaign, and
  // pick up recaps a closed tab left processing.
  watch(
    [campaignId, gmControls],
    ([id], [before]) => {
      if (id !== before) subscribe()
      if (!id) return void (recordings.value = [])
      void loadRecordings().then(() => {
        for (const r of recordings.value) if (r.status === 'processing') void process(r.id)
      })
    },
    { immediate: true },
  )
  // Signing out ends a recording: its uploads would fail without the session.
  const auth = useAuthStore()
  watch(
    () => auth.userId,
    (id) => {
      if (!id && (state.value === 'recording' || state.value === 'paused')) void stop()
    },
  )
  onBeforeUnmount(() => {
    disposed = true
    window.removeEventListener('beforeunload', warnUnload)
    if (state.value === 'starting') {
      startGen++
      state.value = 'idle'
    }
    if (state.value === 'unsent') stopHeartbeat()
    const done =
      state.value === 'recording' || state.value === 'paused' ? stop() : Promise.resolve()
    void done.finally(() => {
      if (channel) void supabase.removeChannel(channel)
      channel = null
    })
  })

  return {
    campaignId,
    campaign,
    gmControls,
    elsewhere,
    live: readonly(live),
    state: readonly(state),
    current,
    recordings,
    elapsedMs: readonly(elapsedMs),
    meter: readonly(meter),
    error,
    progress: readonly(progress),
    unsent: readonly(unsent),
    noticeGiven,
    confirmNotice,
    start,
    pause,
    resume,
    stop,
    retryUnsent,
    dropUnsent,
    retry,
    finish,
    discard,
    loadRecordings,
  }
}

export type SessionRecorder = ReturnType<typeof createRecorder>

const KEY: InjectionKey<SessionRecorder> = Symbol('session-recorder')

/** Called once in `app.vue`; the bars' recorder buttons read it with `useSessionRecorder`. */
export function provideSessionRecorder() {
  const recorder = createRecorder()
  provide(KEY, recorder)
  return recorder
}

export function useSessionRecorder(): SessionRecorder | null {
  return inject(KEY, null)
}
