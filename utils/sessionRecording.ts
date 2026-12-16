// The session recorder's pure helpers: which audio format to record, where each chunk is
// stored, and how a recording reads in the GM's list. Covered by tests/sessionRecap.test.ts.
import type { SessionRecording } from '~/types'
import { recorderGone } from '~/supabase/functions/session-recap/recap'

/** A new chunk (its own playable file) starts this often, so a closed tab loses at most this. */
export const CHUNK_MS = 5 * 60_000
export const AUDIO_BITS_PER_SECOND = 32_000
/** Failed recordings keep their audio this long for a retry. */
export const KEEP_FAILED_MS = 7 * 24 * 60 * 60_000

/** The recording tab renews its lease this often (`RECORDER_LEASE_MS` in recap.ts). */
export const HEARTBEAT_MS = 30_000
/** Uploading a chunk tries this many times before it waits for Retry. */
export const UPLOAD_ATTEMPTS = 5
export const CLEANUP_PAGE = 50
export const EXPIRED_AUDIO = 'The audio was deleted after 7 days.'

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

export function recordingLabel(
  r: Pick<SessionRecording, 'status' | 'error' | 'audio_deleted'>,
): string {
  if (r.status === 'recording') return 'Recording'
  if (r.status === 'processing') return 'Processing… ready in a few minutes'
  if (r.status === 'done') return 'Recap ready'
  if (r.audio_deleted) return `Failed: ${EXPIRED_AUDIO}`
  return r.error ? `Failed: ${r.error}` : 'Failed'
}

/** A live row whose recording tab stopped renewing its lease: the tab closed or crashed. */
export function interrupted(
  r: Pick<SessionRecording, 'status' | 'heartbeat_at'>,
  now: number,
): boolean {
  return r.status === 'recording' && recorderGone(r.heartbeat_at, now)
}

/** The PostgREST filter for rows whose audio is due for deletion: recapped, or failed and past keeping. */
export function cleanupFilter(now: number): string {
  const cutoff = new Date(now - KEEP_FAILED_MS).toISOString()
  return [
    'status.eq.done',
    `and(status.eq.failed,ended_at.lt.${cutoff})`,
    `and(status.eq.failed,ended_at.is.null,started_at.lt.${cutoff})`,
  ].join(',')
}

/**
 * An Edge Function call that errored may still be running (a dropped connection, the
 * gateway's timeout), so its recording is left to the server's lease; only an answer the
 * function itself gave (a 4xx) is final.
 */
export function invokeMayStillRun(status: number | undefined): boolean {
  return status === undefined || status >= 500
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

/**
 * The campaign board a path shows: `/campaigns/:id/board…` or the console `/campaigns/:id/gm…`.
 * The app-wide recorder follows it until a recording starts.
 */
export function campaignOfPath(path: string): { id: string; console: boolean } | null {
  const m = /^\/campaigns\/([^/]+)\/(board|gm)(?:\/|$)/.exec(path)
  return m ? { id: m[1]!, console: m[2] === 'gm' } : null
}
