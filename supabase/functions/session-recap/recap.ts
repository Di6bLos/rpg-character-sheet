// The session recap's pure logic: status moves, splitting the audio into parts, the
// prompts and schemas, and turning Gemini's answers into the Journal entry and the chat
// line. Pure TypeScript (no Deno APIs) so Vitest can test it (tests/sessionRecap.test.ts).

export type RecordingStatus = 'recording' | 'processing' | 'done' | 'failed'

const MOVES: Record<RecordingStatus, RecordingStatus[]> = {
  recording: ['processing', 'failed'],
  processing: ['done', 'failed'],
  failed: ['processing'],
  done: [],
}

export function canMove(from: RecordingStatus, to: RecordingStatus): boolean {
  return MOVES[from].includes(to)
}

/** How long a recording tab's heartbeat holds the recording before others call it interrupted. */
export const RECORDER_LEASE_MS = 3 * 60_000

export function recorderGone(heartbeatAt: string | null, now: number): boolean {
  return !heartbeatAt || now - new Date(heartbeatAt).getTime() > RECORDER_LEASE_MS
}

/** One call's whole budget, inside the gateway's 150 s. */
export const STEP_BUDGET_MS = 130_000
/** Below this a request is not worth starting. */
export const MIN_ATTEMPT_MS = 3_000

/** How long the next request may run before the step's deadline: 0 when there is no time left. */
export function attemptMs(deadline: number, now: number, cap: number): number {
  const left = Math.min(cap, deadline - now)
  return left >= MIN_ATTEMPT_MS ? left : 0
}

/** Whether a retry after `delay` still leaves time for an attempt. */
export function canRetryBy(deadline: number, now: number, delay: number): boolean {
  return deadline - now - delay >= MIN_ATTEMPT_MS
}

/** Chunks per transcription call: at 5 minutes a chunk, 10 minutes of audio. */
export const CHUNKS_PER_PART = 2
/** Past this many characters of transcript the summary works from each part's notes. */
export const MAX_SUMMARY_INPUT = 600_000
export const MAX_CHAT = 1200

/** The chunk files in recording order, grouped into the parts transcribed one call each. */
export function planParts(names: string[], perPart = CHUNKS_PER_PART): string[][] {
  const sorted = names.filter((n) => /^\d+\.\w+$/.test(n)).sort()
  const parts: string[][] = []
  for (let i = 0; i < sorted.length; i += perPart) parts.push(sorted.slice(i, i + perPart))
  return parts
}

export function mimeForName(name: string, fallback = 'audio/webm'): string {
  const ext = name.split('.').pop()?.toLowerCase()
  if (ext === 'webm') return 'audio/webm'
  if (ext === 'ogg') return 'audio/ogg'
  if (ext === 'm4a' || ext === 'mp4') return 'audio/mp4'
  return fallback
}

export interface ContextInput {
  name: string
  system: string
  pitch: string | null
  heroes: { player: string; character: string | null }[]
  npcs: string[]
}

/** Names worth spelling right in a transcript: heroes, players and the campaign's NPCs. */
export function contextNames(c: ContextInput, max = 60): string[] {
  const names = [...c.heroes.flatMap((h) => [h.character ?? '', h.player]), ...c.npcs]
    .map((n) => n.replace(/[<>\r\n]/g, ' ').trim())
    .filter((n) => n.length > 1 && n.length <= 60)
  return [...new Set(names)].slice(0, max)
}

export function campaignContext(c: ContextInput): string {
  const heroes = c.heroes
    .map((h) => (h.character ? `${h.character} (played by ${h.player})` : `${h.player} (GM)`))
    .join('; ')
  return [
    `Campaign: ${c.name} (${c.system})`,
    c.pitch ? `Pitch: ${c.pitch.slice(0, 600)}` : '',
    heroes ? `Table: ${heroes}` : '',
    c.npcs.length ? `Known NPCs and creatures: ${c.npcs.slice(0, 80).join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

export function transcribePrompt(context: string, part: number, total: number): string {
  return [
    'You are the scribe of a tabletop roleplaying game session.',
    `The audio that follows is part ${part} of ${total} of the session, in order.`,
    'Transcribe the speech faithfully. Start a new line for each speaker, labelled with the',
    "character's or player's name when it is clear from context, otherwise Speaker 1, Speaker 2…",
    'Use the spelling of names given below. Skip silence, dice clatter and crosstalk you cannot make out.',
    'Then write short notes on what happened in the game in this part (not table talk).',
    '',
    context,
  ].join('\n')
}

export function summaryPrompt(context: string, session: number, fromNotes: boolean): string {
  return [
    `You write the recap of session ${session} of a tabletop roleplaying campaign for its Journal.`,
    fromNotes
      ? 'Below are notes on each part of the session, in order.'
      : 'Below is the transcript of the session, in order.',
    'Write about what happened in the game world; leave out rules talk and table chatter.',
    'Name people and places as spelled below. Empty lists are fine when nothing fits.',
    '',
    context,
  ].join('\n')
}

// --- Whose AI does what ---------------------------------------------------------------------

export type AiProvider = 'anthropic' | 'google' | 'openai'
export type KeySource = 'own' | 'free'
export interface AiUse {
  provider: AiProvider
  source: KeySource
}
export interface RecapAi {
  /** Transcribes the audio: a provider that takes audio (Gemini or OpenAI). */
  listen: AiUse
  /** Writes the summary: the account's default provider. */
  write: AiUse
}

/** Providers that can transcribe audio, in the order an account's keys are tried. */
const LISTENERS: AiProvider[] = ['openai', 'google']

/**
 * Which key transcribes and which writes, from the recorder's AI keys (Settings → AI
 * providers), the same ones the Scribe uses. The summary goes to the default provider. Claude
 * can't take audio, so with Claude as the default another key of the account transcribes
 * (OpenAI, then Gemini), and only without one the site's free Gemini key. Returns the message
 * to show when nothing can.
 */
export function planRecapAi(input: {
  own: AiProvider[]
  defaultProvider: AiProvider | null
  freeAvailable: boolean
}): RecapAi | { error: string } {
  const own = new Set(input.own)
  const main =
    input.defaultProvider && own.has(input.defaultProvider)
      ? input.defaultProvider
      : (['anthropic', 'openai', 'google'] as AiProvider[]).find((p) => own.has(p))
  const write: AiUse | null = main
    ? { provider: main, source: 'own' }
    : input.freeAvailable
      ? { provider: 'google', source: 'free' }
      : null
  if (!write) return { error: 'Add an API key in Settings → AI providers first.' }
  const ownListener =
    write.source === 'own' && LISTENERS.includes(write.provider)
      ? write.provider
      : LISTENERS.find((p) => own.has(p))
  const listen: AiUse | null = ownListener
    ? { provider: ownListener, source: 'own' }
    : input.freeAvailable
      ? { provider: 'google', source: 'free' }
      : null
  if (!listen) {
    return {
      error:
        "Claude can't listen to audio. Add a ChatGPT (OpenAI) or Gemini key in Settings → AI providers to transcribe recordings.",
    }
  }
  return { listen, write }
}

export const TRANSCRIPT_SCHEMA = {
  type: 'object',
  properties: {
    transcript: { type: 'string' },
    notes: { type: 'string', description: 'What happened in the game in this part' },
  },
  required: ['transcript', 'notes'],
}

const list = (description: string) => ({ type: 'array', items: { type: 'string' }, description })

export const SUMMARY_SCHEMA = {
  type: 'object',
  properties: {
    recap: { type: 'string', description: 'One short paragraph recapping the session' },
    events: list('Key events, in order'),
    npcs: list('NPCs met, each with a few words on who they are'),
    locations: list('Places visited'),
    loot: list('Loot and rewards'),
    threads: list('Quests and open threads'),
    quotes: list('Memorable quotes, with who said them'),
    hooks: list('Hooks for the next session'),
  },
  required: ['recap', 'events', 'npcs', 'locations', 'loot', 'threads', 'quotes', 'hooks'],
  additionalProperties: false,
}

export interface PartResult {
  transcript: string
  notes: string
}

export interface RecapSummary {
  recap: string
  events: string[]
  npcs: string[]
  locations: string[]
  loot: string[]
  threads: string[]
  quotes: string[]
  hooks: string[]
}

function parseJson(text: string): Record<string, unknown> {
  const body = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
  const value: unknown = JSON.parse(body)
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('The answer was not a JSON object')
  }
  return value as Record<string, unknown>
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const strs = (v: unknown) =>
  Array.isArray(v)
    ? v.map(str).filter(Boolean)
    : typeof v === 'string' && v.trim()
      ? [v.trim()]
      : []

export function parsePart(text: string): PartResult {
  const data = parseJson(text)
  return { transcript: str(data.transcript), notes: str(data.notes) }
}

export function parseSummary(text: string): RecapSummary {
  const data = parseJson(text)
  const summary: RecapSummary = {
    recap: str(data.recap),
    events: strs(data.events),
    npcs: strs(data.npcs),
    locations: strs(data.locations),
    loot: strs(data.loot),
    threads: strs(data.threads),
    quotes: strs(data.quotes),
    hooks: strs(data.hooks),
  }
  if (!summary.recap) throw new Error('The summary had no recap')
  return summary
}

/** What the summary call reads: the transcripts, or each part's notes when they run too long. */
export function summaryInput(parts: PartResult[], max = MAX_SUMMARY_INPUT) {
  const transcript = parts.map((p, i) => `--- Part ${i + 1} ---\n${p.transcript}`).join('\n\n')
  if (transcript.length <= max) return { text: transcript, fromNotes: false }
  // A transcription service writes no notes: keep the start of the transcript instead.
  if (parts.every((p) => !p.notes.trim())) {
    return { text: transcript.slice(0, max), fromNotes: false }
  }
  return {
    text: parts.map((p, i) => `--- Part ${i + 1} ---\n${p.notes}`).join('\n\n'),
    fromNotes: true,
  }
}

export function transcriptText(title: string, parts: PartResult[]): string {
  return [title, ...parts.map((p) => p.transcript.trim()).filter(Boolean)].join('\n\n')
}

const SECTIONS: [keyof Omit<RecapSummary, 'recap'>, string][] = [
  ['events', 'Key events'],
  ['npcs', 'NPCs met'],
  ['locations', 'Locations'],
  ['loot', 'Loot and rewards'],
  ['threads', 'Quests and open threads'],
  ['quotes', 'Memorable quotes'],
  ['hooks', 'Hooks for next session'],
]

/** The Journal entry's text (the journal shows plain text with its line breaks). */
export function journalBody(s: RecapSummary): string {
  const blocks = [s.recap]
  for (const [key, heading] of SECTIONS) {
    const items = s[key]
    if (!items.length) continue
    const bullets =
      key === 'events' ? items.map((x, i) => `${i + 1}. ${x}`) : items.map((x) => `• ${x}`)
    blocks.push(`${heading.toUpperCase()}\n${bullets.join('\n')}`)
  }
  blocks.push('The full transcript is attached below.')
  return blocks.join('\n\n')
}

/** The short recap posted to party chat. */
export function chatRecap(session: number, s: RecapSummary, max = MAX_CHAT): string {
  const head = `Session ${session} recap: `
  const text = `${head}${s.recap}`
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

/** What a recording's `summary` checkpoint holds: the session number and Gemini's summary. */
export interface SavedSummary {
  session: number
  summary: RecapSummary
}

export function savedSummary(value: unknown): SavedSummary | null {
  const v = value as Partial<SavedSummary> | null
  if (!v || typeof v.session !== 'number' || !v.summary || typeof v.summary.recap !== 'string') {
    return null
  }
  return v as SavedSummary
}

export interface FinishCheckpoints {
  status: RecordingStatus
  summary: unknown
  journal_entry_id: string | null
  chat_message_id: string | null
  audio_deleted: boolean
}

export type FinishStep = 'summary' | 'entry' | 'transcript' | 'chat' | 'done' | 'audio'

/** What finishing a recording still has to do, so a retry reuses what an earlier call wrote. */
export function finishSteps(c: FinishCheckpoints): FinishStep[] {
  const steps: FinishStep[] = []
  if (c.status !== 'done') {
    if (!savedSummary(c.summary)) steps.push('summary')
    if (!c.journal_entry_id) steps.push('entry')
    steps.push('transcript')
    if (!c.chat_message_id) steps.push('chat')
    steps.push('done')
  }
  if (!c.audio_deleted) steps.push('audio')
  return steps
}

export function sessionTitle(session: number): string {
  return `Session ${session} recap`
}
