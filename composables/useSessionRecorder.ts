import type { InjectionKey } from 'vue'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase, supabaseEnv } from '~/lib/supabase'
import type { SessionRecording } from '~/types'
import { functionError } from '~/stores/aiKeys'
import { CAMPAIGN_BUCKET } from './useBoardItems'
import {
  AUDIO_BITS_PER_SECOND,
  CHUNK_MS,
  chunkPath,
  expired,
  extFor,
  level,
  pickFormat,
} from '~/utils/sessionRecording'

export type RecorderState = 'idle' | 'starting' | 'recording' | 'paused' | 'stopping'

const COLUMNS =
  'id, campaign_id, gm_id, status, mime, started_at, ended_at, duration_ms, chunk_count, journal_entry_id, error, audio_deleted'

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
 * The session recorder, one per board shell. Everyone gets `live`: a recording runs
 * (`campaigns.recording_since`, re-read on a `recording` broadcast and on every reconnect, so
 * a board opened mid-session shows it too). The GM records: the microphone goes through a
 * MediaRecorder restarted every `CHUNK_MS`, so each chunk is a file of its own, uploaded to
 * campaign-files/{campaign}/recordings/{recording}/ as it ends; Stop hands the recording to
 * the `session-recap` Edge Function, called step by step until the recap is in the Journal.
 */
function createRecorder() {
  const { campaignId, campaign, gmControls } = useCampaignBoard()
  const store = useCampaignStore()
  const snackbar = useSnackbarStore()
  const auth = useAuthStore()

  const live = ref(false)
  const state = ref<RecorderState>('idle')
  const current = ref<SessionRecording | null>(null)
  const recordings = ref<SessionRecording[]>([])
  const elapsedMs = ref(0)
  const meter = ref(0)
  const error = ref('')
  const progress = ref<Record<string, { done: number; steps: number }>>({})
  const noticeGiven = computed(() => !!campaign.value?.recording_notice_at)

  let channel: RealtimeChannel | null = null
  let stream: MediaStream | null = null
  let recorder: MediaRecorder | null = null
  let audio: AudioContext | null = null
  let analyser: AnalyserNode | null = null
  let frame = 0
  let ticker: ReturnType<typeof setInterval> | undefined
  let format = { mime: '', ext: 'webm' }
  let chunkNo = 0
  let chunkStartedMs = 0
  let runStart = 0
  let banked = 0
  let uploads: Promise<void> = Promise.resolve()
  const processing = new Set<string>()

  async function readLive() {
    const { data } = await supabase
      .from('campaigns')
      .select('recording_since')
      .eq('id', campaignId.value)
      .maybeSingle()
    live.value = !!data?.recording_since
  }

  function nudge() {
    void channel?.send({ type: 'broadcast', event: 'recording', payload: {} })
  }

  function subscribe() {
    if (channel) void supabase.removeChannel(channel)
    channel = supabase
      .channel(`session-recording-${campaignId.value}`)
      .on('broadcast', { event: 'recording' }, () => void readLive())
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') void readLive()
      })
  }

  async function setLive(on: boolean) {
    await store.update(campaignId.value, { recording_since: on ? new Date().toISOString() : null })
    live.value = on
    nudge()
  }

  // --- The GM's list ---------------------------------------------------------------------

  async function removeAudio(r: Pick<SessionRecording, 'id' | 'campaign_id'>) {
    const folder = `${r.campaign_id}/recordings/${r.id}`
    const { data } = await supabase.storage.from(CAMPAIGN_BUCKET).list(folder, { limit: 1000 })
    const paths = (data ?? []).map((f) => `${folder}/${f.name}`)
    if (paths.length) await supabase.storage.from(CAMPAIGN_BUCKET).remove(paths)
  }

  async function loadRecordings() {
    if (!gmControls.value) return
    const { data, error: loadError } = await supabase
      .from('session_recordings')
      .select(COLUMNS)
      .eq('campaign_id', campaignId.value)
      .order('started_at', { ascending: false })
      .limit(20)
    if (loadError) return snackbar.error(loadError, 'Could not load the session recordings')
    const rows = (data ?? []) as SessionRecording[]
    const now = Date.now()
    for (const r of rows.filter((x) => !x.audio_deleted && expired(x, now))) {
      await removeAudio(r)
      const error = 'The audio was deleted after 7 days.'
      await supabase
        .from('session_recordings')
        .update({ audio_deleted: true, error })
        .eq('id', r.id)
      Object.assign(r, { audio_deleted: true, error })
    }
    recordings.value = rows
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

  async function uploadChunk(rec: SessionRecording, n: number, blob: Blob) {
    const path = chunkPath(rec.campaign_id, rec.id, n, extFor(blob.type || format.mime))
    for (let attempt = 0; ; attempt++) {
      const { error: upError } = await supabase.storage
        .from(CAMPAIGN_BUCKET)
        .upload(path, blob, { contentType: blob.type || 'audio/webm', upsert: true })
      if (!upError) break
      if (attempt >= 4) {
        snackbar.error(upError, 'A piece of the recording could not be uploaded')
        return
      }
      await wait(2000 * (attempt + 1))
    }
    await supabase
      .from('session_recordings')
      .update({ chunk_count: n, duration_ms: Math.round(elapsedNow()) })
      .eq('id', rec.id)
    patchLocal(rec.id, { chunk_count: n })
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
    await store.update(campaignId.value, { recording_notice_at: new Date().toISOString() })
  }

  async function start() {
    if (state.value !== 'idle' || !gmControls.value) return
    error.value = ''
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      error.value = 'This browser cannot record audio.'
      return
    }
    state.value = 'starting'
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (err) {
      error.value = micMessage(err)
      state.value = 'idle'
      return
    }
    format = pickFormat((m) => MediaRecorder.isTypeSupported(m))
    const { data, error: insertError } = await supabase
      .from('session_recordings')
      .insert({ campaign_id: campaignId.value, mime: format.mime || 'audio/webm' })
      .select(COLUMNS)
      .single()
    if (insertError || !data) {
      releaseMic()
      state.value = 'idle'
      error.value =
        insertError?.code === '23505'
          ? 'A recording of this session is still open. If it was interrupted, make its recap or discard it under Recordings first.'
          : (insertError?.message ?? 'Could not start the recording.')
      return
    }
    const rec = data as SessionRecording
    current.value = rec
    recordings.value = [rec, ...recordings.value]
    chunkNo = 0
    banked = 0
    uploads = Promise.resolve()
    runStart = performance.now()
    state.value = 'recording'
    startChunk(rec)
    startMeter()
    ticker = setInterval(() => {
      elapsedMs.value = elapsedNow()
      rotate()
    }, 500)
    try {
      await setLive(true)
    } catch (err) {
      snackbar.error(err, 'Could not show the recording indicator to the table')
    }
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
    const duration = Math.round(elapsedNow())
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
    const ended = {
      status: 'processing' as const,
      ended_at: new Date().toISOString(),
      duration_ms: duration,
    }
    await supabase.from('session_recordings').update(ended).eq('id', rec.id)
    patchLocal(rec.id, ended)
    current.value = null
    state.value = 'idle'
    elapsedMs.value = 0
    void process(rec.id)
  }

  /** Runs the Edge Function's steps until the recap is written or a step fails. */
  async function process(id: string, retry = false) {
    if (processing.has(id)) return
    processing.add(id)
    patchLocal(id, { status: 'processing', error: null })
    let first = true
    try {
      for (;;) {
        const { data, error: invokeError } = await supabase.functions.invoke('session-recap', {
          body: { recordingId: id, retry: retry && first },
        })
        first = false
        if (invokeError) {
          const message = await functionError(invokeError)
          await supabase
            .from('session_recordings')
            .update({ status: 'failed', error: message, locked_until: null })
            .eq('id', id)
            .eq('status', 'processing')
          throw new Error(message)
        }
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

  /** A recording whose tab closed mid-session: recap what was uploaded. */
  async function finish(r: SessionRecording) {
    await supabase
      .from('session_recordings')
      .update({ status: 'processing', ended_at: new Date().toISOString() })
      .eq('id', r.id)
    await setLive(false).catch(() => undefined)
    await process(r.id)
  }

  async function discard(r: SessionRecording) {
    await removeAudio(r)
    const { error: delError } = await supabase.from('session_recordings').delete().eq('id', r.id)
    if (delError) return snackbar.error(delError, 'Could not discard the recording')
    if (r.status === 'recording') await setLive(false).catch(() => undefined)
    recordings.value = recordings.value.filter((x) => x.id !== r.id)
  }

  function warnUnload(event: BeforeUnloadEvent) {
    if (state.value === 'recording' || state.value === 'paused' || state.value === 'stopping') {
      event.preventDefault()
    }
  }

  const running = () => state.value === 'recording' || state.value === 'paused'

  /**
   * The tab closes mid-recording: clear the players' "Recording" indicator with a `keepalive`
   * request, which outlives the page where the supabase-js call would be cut off. The row
   * stays `recording`, so the GM sees it as Interrupted and can make its recap.
   */
  function clearLiveOnUnload(event: PageTransitionEvent) {
    const token = auth.session?.access_token
    if (event.persisted || !running() || !token) return
    const { url, anonKey: key } = supabaseEnv()
    if (!url || !key) return
    void fetch(`${url}/rest/v1/campaigns?id=eq.${campaignId.value}`, {
      method: 'PATCH',
      keepalive: true,
      headers: {
        apikey: key,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({ recording_since: null }),
    }).catch(() => undefined)
  }

  // Leaving the board (Library, a sheet, the dashboard) unmounts the recorder, which stops the
  // recording and starts its recap: ask first, so one session isn't split into several recaps.
  onBeforeRouteLeave(() => {
    if (!running()) return true
    return window.confirm(
      'A session recording is running. Leaving the board stops it and makes its recap now. Leave anyway?',
    )
  })

  onMounted(() => {
    subscribe()
    void loadRecordings().then(() => {
      for (const r of recordings.value) if (r.status === 'processing') void process(r.id)
    })
    window.addEventListener('beforeunload', warnUnload)
    window.addEventListener('pagehide', clearLiveOnUnload)
  })
  watch(campaignId, () => {
    subscribe()
    void loadRecordings()
  })
  onBeforeUnmount(() => {
    window.removeEventListener('beforeunload', warnUnload)
    window.removeEventListener('pagehide', clearLiveOnUnload)
    const done = running() ? stop() : Promise.resolve()
    void done.finally(() => {
      if (channel) void supabase.removeChannel(channel)
      channel = null
    })
  })

  return {
    live: readonly(live),
    state: readonly(state),
    current,
    recordings,
    elapsedMs: readonly(elapsedMs),
    meter: readonly(meter),
    error,
    progress: readonly(progress),
    noticeGiven,
    confirmNotice,
    start,
    pause,
    resume,
    stop,
    retry,
    finish,
    discard,
    loadRecordings,
  }
}

export type SessionRecorder = ReturnType<typeof createRecorder>

const KEY: InjectionKey<SessionRecorder> = Symbol('session-recorder')

/** Call once per board shell; the bars' recorder buttons read it with `useSessionRecorder`. */
export function provideSessionRecorder() {
  const recorder = createRecorder()
  provide(KEY, recorder)
  return recorder
}

export function useSessionRecorder(): SessionRecorder | null {
  return inject(KEY, null)
}
