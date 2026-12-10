// The session recorder's pure helpers: which audio format to record, where each chunk is
// stored, and how a recording reads in the GM's list. Covered by tests/sessionRecap.test.ts.
import type { SessionRecording } from '~/types'

/** A new chunk (its own playable file) starts this often, so a closed tab loses at most this. */
export const CHUNK_MS = 5 * 60_000
export const AUDIO_BITS_PER_SECOND = 32_000
/** Failed recordings keep their audio this long for a retry. */
export const KEEP_FAILED_MS = 7 * 24 * 60 * 60_000

export const RECORDING_NOTICE = 'Sessions in this campaign may be recorded for an AI recap.'

const FORMATS = [
  { mime: 'audio/webm;codecs=opus', ext: 'webm' },
  { mime: 'audio/ogg;codecs=opus', ext: 'ogg' },
  { mime: 'audio/mp4', ext: 'm4a' },
  { mime: 'audio/webm', ext: 'webm' },
] as const

export interface AudioFormat {
  /** What MediaRecorder is asked for; '' lets the browser choose. */
  mime: string
  ext: string
}

/** Opus in WebM where the browser can, then the others (Safari records audio/mp4). */
export function pickFormat(supported: (mime: string) => boolean): AudioFormat {
  return FORMATS.find((f) => supported(f.mime)) ?? { mime: '', ext: 'webm' }
}

/** The chunk's file extension for what the browser actually recorded. */
export function extFor(mime: string): string {
  if (mime.includes('mp4') || mime.includes('aac')) return 'm4a'
  if (mime.includes('ogg')) return 'ogg'
  return 'webm'
}

export function chunkPath(campaignId: string, recordingId: string, n: number, ext: string): string {
  return `${campaignId}/recordings/${recordingId}/${String(n).padStart(4, '0')}.${ext}`
}

export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

export function recordingLabel(r: Pick<SessionRecording, 'status' | 'error'>): string {
  if (r.status === 'recording') return 'Recording'
  if (r.status === 'processing') return 'Processing… ready in a few minutes'
  if (r.status === 'done') return 'Recap ready'
  return r.error ? `Failed: ${r.error}` : 'Failed'
}

/** A failed recording's audio is past keeping. */
export function expired(
  r: Pick<SessionRecording, 'status' | 'ended_at' | 'started_at'>,
  now: number,
) {
  if (r.status !== 'failed') return false
  return now - new Date(r.ended_at ?? r.started_at).getTime() > KEEP_FAILED_MS
}

/** Level meter: RMS of the time-domain samples (0..255, 128 = silence) as 0..1. */
export function level(samples: ArrayLike<number>): number {
  if (!samples.length) return 0
  let sum = 0
  for (let i = 0; i < samples.length; i++) {
    const v = ((samples[i] ?? 128) - 128) / 128
    sum += v * v
  }
  return Math.min(1, Math.sqrt(sum / samples.length) * 3)
}
