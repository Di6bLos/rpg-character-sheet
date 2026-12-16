import { describe, expect, it } from 'vitest'
import {
  MIN_ATTEMPT_MS,
  RECORDER_LEASE_MS,
  attemptMs,
  campaignContext,
  canMove,
  canRetryBy,
  finishSteps,
  recorderGone,
  savedSummary,
  chatRecap,
  journalBody,
  mimeForName,
  parsePart,
  parseSummary,
  planParts,
  summaryInput,
  summaryPrompt,
  transcribePrompt,
  transcriptText,
  type RecapSummary,
  contextNames,
  planRecapAi,
} from '~/supabase/functions/session-recap/recap'
import {
  EXPIRED_AUDIO,
  KEEP_FAILED_MS,
  campaignOfPath,
  chunkPath,
  cleanupFilter,
  expired,
  interrupted,
  invokeMayStillRun,
  extFor,
  formatElapsed,
  level,
  pickFormat,
  recordingLabel,
} from '~/utils/sessionRecording'

const summary: RecapSummary = {
  recap: 'The party reached Emberfall and bargained with the ferryman.',
  events: ['Crossed the river', 'Fought the bog hag'],
  npcs: ['Old Tam, the ferryman'],
  locations: ['Emberfall'],
  loot: [],
  threads: ['Find the missing lantern'],
  quotes: ['"Pay the toll or swim." (Old Tam)'],
  hooks: ['A stranger waits at the inn'],
}

describe('recording status', () => {
  it('moves only forward, or back to processing on a retry', () => {
    expect(canMove('recording', 'processing')).toBe(true)
    expect(canMove('processing', 'done')).toBe(true)
    expect(canMove('processing', 'failed')).toBe(true)
    expect(canMove('failed', 'processing')).toBe(true)
    expect(canMove('done', 'processing')).toBe(false)
    expect(canMove('failed', 'done')).toBe(false)
    expect(canMove('recording', 'done')).toBe(false)
  })
})

describe('chunks', () => {
  it('names each chunk in recording order under the GM-only recordings folder', () => {
    expect(chunkPath('camp', 'rec', 3, 'webm')).toBe('camp/recordings/rec/0003.webm')
    expect(chunkPath('camp', 'rec', 12, 'm4a')).toBe('camp/recordings/rec/0012.m4a')
  })

  it('groups the chunks into parts in order and ignores other files', () => {
    const names = ['0003.webm', '0001.webm', 'notes.txt', '0002.webm', '.emptyFolderPlaceholder']
    expect(planParts(names, 2)).toEqual([['0001.webm', '0002.webm'], ['0003.webm']])
    expect(planParts([])).toEqual([])
  })

  it('reads the audio type from the file name', () => {
    expect(mimeForName('0001.webm')).toBe('audio/webm')
    expect(mimeForName('0001.m4a')).toBe('audio/mp4')
    expect(mimeForName('0001.ogg')).toBe('audio/ogg')
    expect(mimeForName('0001.bin', 'audio/x')).toBe('audio/x')
  })

  it('prefers Opus in WebM, falls back to what the browser records', () => {
    expect(pickFormat(() => true).mime).toBe('audio/webm;codecs=opus')
    expect(pickFormat((m) => m === 'audio/mp4')).toEqual({ mime: 'audio/mp4', ext: 'm4a' })
    expect(pickFormat(() => false)).toEqual({ mime: '', ext: 'webm' })
    expect(extFor('audio/mp4;codecs=mp4a.40.2')).toBe('m4a')
    expect(extFor('audio/webm;codecs=opus')).toBe('webm')
  })
})

describe('recorder display', () => {
  it('formats the elapsed time', () => {
    expect(formatElapsed(0)).toBe('0:00')
    expect(formatElapsed(65_000)).toBe('1:05')
    expect(formatElapsed(3_725_000)).toBe('1:02:05')
  })

  it('labels each status, with the error when it failed', () => {
    expect(recordingLabel({ status: 'processing', error: null, audio_deleted: false })).toMatch(
      /few minutes/,
    )
    expect(recordingLabel({ status: 'failed', error: 'No key', audio_deleted: false })).toBe(
      'Failed: No key',
    )
    expect(recordingLabel({ status: 'failed', error: 'No key', audio_deleted: true })).toBe(
      `Failed: ${EXPIRED_AUDIO}`,
    )
  })

  it('lets a failed recording’s audio go after 7 days', () => {
    const at = '2026-12-01T00:00:00Z'
    const day = 24 * 60 * 60_000
    const base = Date.parse(at)
    const row = { status: 'failed' as const, ended_at: at, started_at: at }
    expect(expired(row, base + 6 * day)).toBe(false)
    expect(expired(row, base + 8 * day)).toBe(true)
    expect(expired({ ...row, status: 'done' }, base + 8 * day)).toBe(false)
  })

  it('reads silence as 0 and a loud signal as up to 1', () => {
    expect(level(new Uint8Array(64).fill(128))).toBe(0)
    expect(level(Uint8Array.from({ length: 64 }, (_, i) => (i % 2 ? 255 : 0)))).toBe(1)
  })
})

describe('prompts', () => {
  const ctx = campaignContext({
    name: 'Test Table',
    system: 'nimble',
    pitch: null,
    heroes: [
      { player: 'Gemma', character: null },
      { player: 'Pat', character: 'Iriel' },
    ],
    npcs: ['Old Tam'],
  })

  it('names the table and the NPCs so the model spells them right', () => {
    expect(ctx).toContain('Iriel (played by Pat)')
    expect(ctx).toContain('Gemma (GM)')
    expect(ctx).toContain('Known NPCs and creatures: Old Tam')
    expect(ctx).not.toContain('Pitch')
  })

  it('tells each transcription which part it is', () => {
    expect(transcribePrompt(ctx, 2, 5)).toContain('part 2 of 5')
    expect(transcribePrompt(ctx, 2, 5)).toContain('Iriel')
  })

  it('says whether the summary reads transcripts or notes', () => {
    expect(summaryPrompt(ctx, 4, false)).toContain('session 4')
    expect(summaryPrompt(ctx, 4, false)).toContain('transcript')
    expect(summaryPrompt(ctx, 4, true)).toContain('notes on each part')
  })

  it('falls back to the parts’ notes when the transcript is too long', () => {
    const parts = [
      { transcript: 'a'.repeat(50), notes: 'first' },
      { transcript: 'b'.repeat(50), notes: 'second' },
    ]
    expect(summaryInput(parts, 1000).fromNotes).toBe(false)
    const short = summaryInput(parts, 60)
    expect(short.fromNotes).toBe(true)
    expect(short.text).toContain('--- Part 2 ---\nsecond')
  })
})

describe('parsing the answers', () => {
  it('reads a part, fenced or not', () => {
    expect(parsePart('```json\n{"transcript":"Pat: hi","notes":"x"}\n```')).toEqual({
      transcript: 'Pat: hi',
      notes: 'x',
    })
  })

  it('reads the summary and tidies its lists', () => {
    const parsed = parseSummary(
      JSON.stringify({ ...summary, loot: '50 gold', quotes: ['', ' "Hi" '], extra: 1 }),
    )
    expect(parsed.loot).toEqual(['50 gold'])
    expect(parsed.quotes).toEqual(['"Hi"'])
    expect(parsed.events).toEqual(summary.events)
  })

  it('refuses an answer without a recap or that is not JSON', () => {
    expect(() => parseSummary('{"events":[]}')).toThrow()
    expect(() => parseSummary('Here is your summary')).toThrow()
    expect(() => parsePart('[]')).toThrow()
  })
})

describe('what the recap writes', () => {
  it('lays out the Journal entry with only the sections that have something', () => {
    const body = journalBody(summary)
    expect(body.startsWith(summary.recap)).toBe(true)
    expect(body).toContain('KEY EVENTS\n1. Crossed the river\n2. Fought the bog hag')
    expect(body).toContain('NPCS MET\n• Old Tam, the ferryman')
    expect(body).not.toContain('LOOT')
    expect(body).toContain('transcript is attached')
  })

  it('keeps the chat recap short', () => {
    expect(chatRecap(3, summary)).toBe(`Session 3 recap: ${summary.recap}`)
    const long = chatRecap(3, { ...summary, recap: 'x'.repeat(5000) })
    expect(long.length).toBe(1200)
    expect(long.endsWith('…')).toBe(true)
  })

  it('joins the transcript parts under the title', () => {
    expect(
      transcriptText('Session 3 recap', [
        { transcript: 'A', notes: '' },
        { transcript: ' ', notes: '' },
        { transcript: 'B', notes: '' },
      ]),
    ).toBe('Session 3 recap\n\nA\n\nB')
  })
})

describe('the recorder lease', () => {
  const now = Date.parse('2026-12-16T12:00:00Z')
  const ago = (ms: number) => new Date(now - ms).toISOString()

  it('keeps a recording live while its tab renews the heartbeat', () => {
    expect(recorderGone(ago(30_000), now)).toBe(false)
    expect(interrupted({ status: 'recording', heartbeat_at: ago(30_000) }, now)).toBe(false)
  })

  it('calls it interrupted only once the lease has lapsed', () => {
    expect(recorderGone(ago(RECORDER_LEASE_MS + 1), now)).toBe(true)
    expect(recorderGone(null, now)).toBe(true)
    expect(
      interrupted({ status: 'recording', heartbeat_at: ago(RECORDER_LEASE_MS + 1) }, now),
    ).toBe(true)
    expect(interrupted({ status: 'failed', heartbeat_at: ago(RECORDER_LEASE_MS + 1) }, now)).toBe(
      false,
    )
  })
})

describe('audio cleanup', () => {
  it('asks for recapped rows and failed ones past keeping, by end or start time', () => {
    const now = Date.parse('2026-12-16T12:00:00Z')
    const cutoff = new Date(now - KEEP_FAILED_MS).toISOString()
    expect(cleanupFilter(now)).toBe(
      `status.eq.done,and(status.eq.failed,ended_at.lt.${cutoff}),and(status.eq.failed,ended_at.is.null,started_at.lt.${cutoff})`,
    )
  })
})

describe('an Edge Function call that errored', () => {
  it('is left to the server lease unless the function itself answered', () => {
    expect(invokeMayStillRun(undefined)).toBe(true)
    expect(invokeMayStillRun(504)).toBe(true)
    expect(invokeMayStillRun(500)).toBe(true)
    expect(invokeMayStillRun(403)).toBe(false)
    expect(invokeMayStillRun(409)).toBe(false)
  })
})

describe('the step deadline', () => {
  const deadline = 100_000

  it('bounds each request by the time left', () => {
    expect(attemptMs(deadline, 0, 55_000)).toBe(55_000)
    expect(attemptMs(deadline, 80_000, 55_000)).toBe(20_000)
    expect(attemptMs(deadline, deadline - MIN_ATTEMPT_MS + 1, 55_000)).toBe(0)
    expect(attemptMs(deadline, deadline + 1, 55_000)).toBe(0)
  })

  it('retries only when an attempt still fits after the delay', () => {
    expect(canRetryBy(deadline, 50_000, 2000)).toBe(true)
    expect(canRetryBy(deadline, deadline - 4000, 2000)).toBe(false)
  })
})

describe('finishing a recording', () => {
  const fresh = {
    status: 'processing' as const,
    summary: null,
    journal_entry_id: null,
    chat_message_id: null,
    audio_deleted: false,
  }

  it('writes everything, then deletes the audio last', () => {
    expect(finishSteps(fresh)).toEqual(['summary', 'entry', 'transcript', 'chat', 'done', 'audio'])
  })

  it('reuses the summary, entry and chat message a failed finish already wrote', () => {
    expect(
      finishSteps({
        ...fresh,
        status: 'failed',
        summary: { session: 3, summary },
        journal_entry_id: 'entry',
        chat_message_id: 'message',
      }),
    ).toEqual(['transcript', 'done', 'audio'])
  })

  it('only retries the audio deletion once the recap is done', () => {
    expect(finishSteps({ ...fresh, status: 'done' })).toEqual(['audio'])
    expect(finishSteps({ ...fresh, status: 'done', audio_deleted: true })).toEqual([])
  })

  it('reads a saved summary back, or none', () => {
    expect(savedSummary({ session: 3, summary })).toEqual({ session: 3, summary })
    expect(savedSummary(null)).toBeNull()
    expect(savedSummary({ session: '3', summary })).toBeNull()
    expect(savedSummary({ session: 3, summary: {} })).toBeNull()
  })
})

describe('campaignOfPath', () => {
  it('reads the board and the console of a campaign', () => {
    expect(campaignOfPath('/campaigns/abc/board/battle')).toEqual({ id: 'abc', console: false })
    expect(campaignOfPath('/campaigns/abc/gm')).toEqual({ id: 'abc', console: true })
    expect(campaignOfPath('/campaigns/abc/gm/journal/log')).toEqual({ id: 'abc', console: true })
  })
  it('is null off a campaign board', () => {
    expect(campaignOfPath('/dashboard')).toBeNull()
    expect(campaignOfPath('/campaigns')).toBeNull()
    expect(campaignOfPath('/campaigns/abc/gmail')).toBeNull()
    expect(campaignOfPath('/character/abc')).toBeNull()
  })
})

describe('planRecapAi', () => {
  const free = { freeAvailable: true }
  it('transcribes with another key when Claude writes', () => {
    expect(
      planRecapAi({ own: ['anthropic', 'openai'], defaultProvider: 'anthropic', ...free }),
    ).toEqual({
      listen: { provider: 'openai', source: 'own' },
      write: { provider: 'anthropic', source: 'own' },
    })
    expect(
      planRecapAi({ own: ['anthropic', 'google'], defaultProvider: 'anthropic', ...free }),
    ).toEqual({
      listen: { provider: 'google', source: 'own' },
      write: { provider: 'anthropic', source: 'own' },
    })
  })
  it('falls back to the free key to listen only when the account has no audio key', () => {
    expect(planRecapAi({ own: ['anthropic'], defaultProvider: 'anthropic', ...free })).toEqual({
      listen: { provider: 'google', source: 'free' },
      write: { provider: 'anthropic', source: 'own' },
    })
    const none = planRecapAi({
      own: ['anthropic'],
      defaultProvider: 'anthropic',
      freeAvailable: false,
    })
    expect('error' in none && none.error).toMatch(/can't listen to audio/)
  })
  it('uses one provider for both when the default takes audio', () => {
    expect(
      planRecapAi({ own: ['openai', 'anthropic'], defaultProvider: 'openai', ...free }),
    ).toEqual({
      listen: { provider: 'openai', source: 'own' },
      write: { provider: 'openai', source: 'own' },
    })
  })
  it('runs on the free key without keys, and asks for one when that is off', () => {
    expect(planRecapAi({ own: [], defaultProvider: null, ...free })).toEqual({
      listen: { provider: 'google', source: 'free' },
      write: { provider: 'google', source: 'free' },
    })
    const none = planRecapAi({ own: [], defaultProvider: null, freeAvailable: false })
    expect('error' in none && none.error).toMatch(/Add an API key/)
  })
  it('picks a key when none is marked default', () => {
    const plan = planRecapAi({
      own: ['google', 'anthropic'],
      defaultProvider: null,
      freeAvailable: false,
    })
    expect(plan).toEqual({
      listen: { provider: 'google', source: 'own' },
      write: { provider: 'anthropic', source: 'own' },
    })
  })
})

describe('contextNames', () => {
  it('lists heroes, players and NPCs once, without characters a keyword may not hold', () => {
    expect(
      contextNames({
        name: 'T',
        system: 'nimble',
        pitch: null,
        heroes: [
          { player: 'Wren', character: 'Iriel' },
          { player: 'gm', character: null },
        ],
        npcs: ['Goblin <Boss>', 'Iriel', 'x'],
      }),
    ).toEqual(['Iriel', 'Wren', 'gm', 'Goblin  Boss'])
  })
})

describe('summaryInput without notes', () => {
  it('keeps the start of a long transcript when no part has notes', () => {
    const parts = [{ transcript: 'a'.repeat(30), notes: '' }]
    expect(summaryInput(parts, 20)).toEqual({
      text: ('--- Part 1 ---\n' + 'a'.repeat(30)).slice(0, 20),
      fromNotes: false,
    })
  })
})
