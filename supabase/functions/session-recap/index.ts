// session-recap: turns a GM's session recording into a Journal recap with Gemini, on the
// GM's own Gemini key or, when they have none, the site's free key (one free question per
// recording). Each call does one step and says what is left, so no call runs long: it
// transcribes the next part (a few chunks, sent through Gemini's Files API), and once every
// part is transcribed it writes the summary, the "Session N recap" Journal entry (GM-only,
// the transcript attached), the chat recap, and deletes the audio. Each of those is saved on
// the recording as it is written, so a retried finish reuses them; the audio goes only once
// they are all in, and `audio_deleted` is set only once it is gone. Every request a call makes
// runs inside one deadline under the gateway's 150 s. A failed step marks the recording failed
// and keeps the audio for a retry (body { retry: true }), giving a free question back to
// whoever it was taken from. GEMINI_API_BASE points it at another Gemini endpoint, such as a
// local mock for testing.
import Anthropic from 'npm:@anthropic-ai/sdk@1.8.0'
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.98.0'
import { CHAT_MODELS, HttpError, LABELS, cors, json, providerError } from '../_shared/ai.ts'
import { freeAgentError } from '../lore-master/context.ts'
import {
  STEP_BUDGET_MS,
  SUMMARY_SCHEMA,
  TRANSCRIPT_SCHEMA,
  attemptMs,
  campaignContext,
  contextNames,
  canMove,
  canRetryBy,
  chatRecap,
  journalBody,
  mimeForName,
  parsePart,
  parseSummary,
  finishSteps,
  planParts,
  planRecapAi,
  recorderGone,
  savedSummary,
  sessionTitle,
  summaryInput,
  summaryPrompt,
  transcribePrompt,
  transcriptText,
  type AiProvider,
  type AiUse,
  type PartResult,
  type RecordingStatus,
} from './recap.ts'

/** A provider with the key and model a step runs on. */
interface Ai extends AiUse {
  key: string
  model: string
}

/** OpenAI's transcription model (speech to text, webm up to 25 MB a file). */
const OPENAI_TRANSCRIBE = 'gpt-transcribe'

const BUCKET = 'campaign-files'
const API = Deno.env.get('GEMINI_API_BASE') || 'https://generativelanguage.googleapis.com'
const FREE_MODEL = 'gemini-flash-latest'
/**
 * Tried when the model asked for is overloaded or too slow (503s, or 50 s with no answer, as
 * happens to the flash models on busy days), so a step finishes instead of running out of time.
 */
const FALLBACK_MODEL = 'gemini-flash-lite-latest'
/** A step's claim on the recording; a crashed call frees it after this long. */
const LOCK_MS = 4 * 60_000
const TRANSIENT = new Set([500, 502, 503, 504, 529])
const TOO_LONG = 'This step ran out of time. Try again.'
const COLUMNS =
  'id, campaign_id, gm_id, status, mime, parts, summary, journal_entry_id, chat_message_id, free_ai, audio_deleted, started_at, heartbeat_at'

interface Body {
  recordingId?: string
  retry?: boolean
}

interface Recording {
  id: string
  campaign_id: string
  gm_id: string
  status: RecordingStatus
  mime: string
  parts: PartResult[]
  summary: unknown
  journal_entry_id: string | null
  chat_message_id: string | null
  free_ai: boolean
  audio_deleted: boolean
  started_at: string
  heartbeat_at: string | null
}

interface GeminiFile {
  name: string
  uri: string
  mimeType: string
  state?: string
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function check(query: PromiseLike<{ error: unknown }>) {
  const { error } = await query
  if (error) throw error
}

function beforeDeadline(deadline: number) {
  if (!attemptMs(deadline, Date.now(), Infinity)) throw new HttpError(504, TOO_LONG)
}

/** A request with retries on transient errors, each attempt bounded by the step's deadline. */
async function fetchWithin(
  url: string,
  init: RequestInit,
  deadline: number,
  cap: number,
  delays: number[] = [2000],
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const ms = attemptMs(deadline, Date.now(), cap)
    if (!ms) throw new HttpError(504, TOO_LONG)
    let res: Response
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(ms) })
    } catch (err) {
      if (!(err instanceof DOMException)) throw err
      res = new Response('timeout', { status: 504 })
    }
    const delay = delays[attempt]
    if (
      !TRANSIENT.has(res.status) ||
      delay === undefined ||
      !canRetryBy(deadline, Date.now(), delay)
    ) {
      return res
    }
    await res.body?.cancel()
    await sleep(delay)
  }
}

// --- Gemini ------------------------------------------------------------------------------

async function uploadFile(
  key: string,
  bytes: Uint8Array,
  mime: string,
  label: string,
  deadline: number,
) {
  const start = await fetchWithin(
    `${API}/upload/v1beta/files`,
    {
      method: 'POST',
      headers: {
        'x-goog-api-key': key,
        'X-Goog-Upload-Protocol': 'resumable',
        'X-Goog-Upload-Command': 'start',
        'X-Goog-Upload-Header-Content-Length': String(bytes.byteLength),
        'X-Goog-Upload-Header-Content-Type': mime,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ file: { display_name: label } }),
    },
    deadline,
    20_000,
  )
  if (!start.ok) throw providerError('google', start.status, await start.text())
  const uploadUrl = start.headers.get('x-goog-upload-url')
  if (!uploadUrl) throw new HttpError(502, 'Gemini did not accept the audio upload.')
  const res = await fetchWithin(
    uploadUrl,
    {
      method: 'POST',
      headers: { 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' },
      body: bytes,
    },
    deadline,
    45_000,
  )
  if (!res.ok) throw providerError('google', res.status, await res.text())
  let file = (await res.json())?.file as GeminiFile | undefined
  if (!file?.uri) throw new HttpError(502, 'Gemini did not accept the audio upload.')
  while (file.state === 'PROCESSING') {
    if (!canRetryBy(deadline, Date.now(), 1500)) throw new HttpError(504, TOO_LONG)
    await sleep(1500)
    const poll = await fetchWithin(
      `${API}/v1beta/${file.name}`,
      { headers: { 'x-goog-api-key': key } },
      deadline,
      10_000,
      [],
    )
    if (!poll.ok) throw providerError('google', poll.status, await poll.text())
    file = (await poll.json()) as GeminiFile
  }
  if (file.state && file.state !== 'ACTIVE') {
    throw new HttpError(502, 'Gemini could not read this part of the audio.')
  }
  return file
}

async function deleteFile(key: string, name: string) {
  await fetch(`${API}/v1beta/${name}`, {
    method: 'DELETE',
    headers: { 'x-goog-api-key': key },
    signal: AbortSignal.timeout(5000),
  })
    .then((r) => r.body?.cancel())
    .catch(() => undefined)
}

async function generate(
  key: string,
  model: string,
  system: string,
  parts: unknown[],
  schema: unknown,
  deadline: number,
): Promise<string> {
  const models = model === FALLBACK_MODEL ? [model] : [model, FALLBACK_MODEL]
  for (const [i, m] of models.entries()) {
    const last = i === models.length - 1
    // The first model gets one try and less time, leaving the fallback room inside the step.
    const res = await fetchWithin(
      `${API}/v1beta/models/${m}:generateContent`,
      request(key, system, parts, schema),
      deadline,
      last ? 55_000 : 50_000,
      last ? [2000] : [],
    )
    if (!last && TRANSIENT.has(res.status) && attemptMs(deadline, Date.now(), Infinity)) {
      console.warn(`session-recap: ${m} answered ${res.status}; trying ${FALLBACK_MODEL}`)
      await res.body?.cancel()
      continue
    }
    return answerText(res)
  }
  throw new HttpError(504, TOO_LONG)
}

/** Gemini's schema dialect is a JSON Schema subset without `additionalProperties`. */
function forGemini(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(forGemini)
  if (schema && typeof schema === 'object') {
    return Object.fromEntries(
      Object.entries(schema)
        .filter(([k]) => k !== 'additionalProperties')
        .map(([k, v]) => [k, forGemini(v)]),
    )
  }
  return schema
}

function request(key: string, system: string, parts: unknown[], schema: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts }],
      generationConfig: {
        maxOutputTokens: 32768,
        responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema: forGemini(schema) } },
      },
    }),
  }
}

async function answerText(res: Response): Promise<string> {
  if (!res.ok) throw providerError('google', res.status, await res.text())
  const data = await res.json()
  const candidate = data?.candidates?.[0]
  const text = candidate?.content?.parts
    ?.map((p: { text?: string }) => p.text ?? '')
    .join('')
    .trim()
  if (!text) {
    const reason = data?.promptFeedback?.blockReason ?? candidate?.finishReason
    throw new HttpError(422, `Gemini returned no answer${reason ? ` (${reason})` : ''}.`)
  }
  if (candidate?.finishReason === 'MAX_TOKENS') {
    throw new HttpError(502, 'Gemini ran out of room answering. Try again.')
  }
  return text
}

// --- Steps -------------------------------------------------------------------------------

async function context(asUser: SupabaseClient, campaignId: string) {
  const [campaign, roster, npcs] = await Promise.all([
    asUser.from('campaigns').select('name, system, pitch').eq('id', campaignId).single(),
    asUser.rpc('campaign_roster', { p_campaign: campaignId }),
    asUser.from('campaign_npcs').select('name').eq('campaign_id', campaignId).limit(80),
  ])
  if (campaign.error) throw campaign.error
  const input = {
    ...(campaign.data as { name: string; system: string; pitch: string | null }),
    heroes: ((roster.data ?? []) as { display_name: string; character_name: string | null }[]).map(
      (r) => ({ player: r.display_name, character: r.character_name }),
    ),
    npcs: ((npcs.data ?? []) as { name: string }[]).map((n) => n.name),
  }
  return { text: campaignContext(input), names: contextNames(input) }
}

type Ctx = Awaited<ReturnType<typeof context>>

// --- OpenAI and Claude -------------------------------------------------------------------

/** One audio file through OpenAI's speech to text, with the table's names as hints. */
async function transcribeWithOpenAI(
  key: string,
  bytes: Uint8Array,
  name: string,
  mime: string,
  ctx: Ctx,
  deadline: number,
): Promise<string> {
  const form = new FormData()
  form.append('model', OPENAI_TRANSCRIBE)
  form.append('file', new Blob([bytes], { type: mime }), name)
  form.append('prompt', `A tabletop roleplaying game session. ${ctx.text}`.slice(0, 900))
  for (const k of ctx.names) form.append('keywords[]', k)
  const res = await fetchWithin(
    'https://api.openai.com/v1/audio/transcriptions',
    { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form },
    deadline,
    90_000,
  )
  if (!res.ok) throw providerError('openai', res.status, await res.text())
  const data = await res.json()
  return typeof data?.text === 'string' ? data.text.trim() : ''
}

/** A JSON answer from ChatGPT (Responses API, strict schema). */
async function generateWithOpenAI(
  key: string,
  model: string,
  system: string,
  user: string,
  schema: unknown,
  deadline: number,
): Promise<string> {
  const res = await fetchWithin(
    'https://api.openai.com/v1/responses',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        input: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        text: { format: { type: 'json_schema', name: 'session_recap', schema, strict: true } },
      }),
    },
    deadline,
    110_000,
  )
  if (!res.ok) throw providerError('openai', res.status, await res.text())
  const data = await res.json()
  const parts: { type: string; text?: string }[] = (data?.output ?? [])
    .filter((o: { type: string }) => o.type === 'message')
    .flatMap((o: { content?: unknown[] }) => o.content ?? [])
  if (parts.some((p) => p.type === 'refusal')) {
    throw new HttpError(422, 'ChatGPT declined to write this recap.')
  }
  const text = parts
    .filter((p) => p.type === 'output_text')
    .map((p) => p.text ?? '')
    .join('')
    .trim()
  if (!text) throw new HttpError(502, 'ChatGPT returned an empty recap. Try again.')
  return text
}

/** A JSON answer from Claude (structured output), within the step's deadline. */
async function generateWithClaude(
  key: string,
  model: string,
  system: string,
  user: string,
  schema: Record<string, unknown>,
  deadline: number,
): Promise<string> {
  const ms = attemptMs(deadline, Date.now(), 120_000)
  if (!ms) throw new HttpError(504, TOO_LONG)
  const client = new Anthropic({ apiKey: key, maxRetries: 1, timeout: ms })
  let response: Anthropic.Beta.BetaMessage
  try {
    response = await client.beta.messages.create({
      model,
      max_tokens: 16000,
      // A recap from a transcript: low effort keeps a long session inside the step's time.
      output_config: { effort: 'low', format: { type: 'json_schema', schema } },
      // If a safety classifier declines, the API retries on a fallback model in the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system,
      messages: [{ role: 'user', content: user }],
    })
  } catch (err) {
    const status = err instanceof Anthropic.APIError ? (err.status ?? 502) : 502
    throw providerError('anthropic', status, String(err))
  }
  if (response.stop_reason === 'refusal') {
    throw new HttpError(422, 'Claude declined to write this recap.')
  }
  if (response.stop_reason === 'max_tokens') {
    throw new HttpError(502, 'Claude ran out of room writing the recap. Try again.')
  }
  const text = response.content
    .filter((b) => b.type === 'text')
    .map((b) => (b.type === 'text' ? b.text : ''))
    .join('')
    .trim()
  if (!text) throw new HttpError(502, 'Claude returned an empty recap. Try again.')
  return text
}

async function transcribePart(
  admin: SupabaseClient,
  rec: Recording,
  folder: string,
  files: string[],
  part: number,
  total: number,
  ai: Ai,
  ctx: Ctx,
  deadline: number,
): Promise<PartResult> {
  const read = async (name: string) => {
    beforeDeadline(deadline)
    const { data, error } = await admin.storage.from(BUCKET).download(`${folder}/${name}`)
    if (error || !data) throw new HttpError(500, 'A part of the audio could not be read.')
    return new Uint8Array(await data.arrayBuffer())
  }
  console.log(`session-recap: part ${part} transcribed by ${ai.provider} (${ai.source} key)`)
  if (ai.provider === 'openai') {
    // Speech to text gives the words without speakers or notes; the summary works from them.
    const texts = await Promise.all(
      files.map(async (name) =>
        transcribeWithOpenAI(
          ai.key,
          await read(name),
          name,
          mimeForName(name, rec.mime),
          ctx,
          deadline,
        ),
      ),
    )
    return { transcript: texts.filter(Boolean).join('\n'), notes: '' }
  }
  const { key, model } = ai
  const uploaded: GeminiFile[] = []
  try {
    for (const name of files) {
      const bytes = await read(name)
      const label = `${rec.id}-${name}`
      uploaded.push(await uploadFile(key, bytes, mimeForName(name, rec.mime), label, deadline))
    }
    const text = await generate(
      key,
      model,
      transcribePrompt(ctx.text, part, total),
      uploaded.map((f) => ({ fileData: { mimeType: f.mimeType, fileUri: f.uri } })),
      TRANSCRIPT_SCHEMA,
      deadline,
    )
    try {
      return parsePart(text)
    } catch {
      throw new HttpError(502, 'Gemini sent back a transcript the app could not read. Try again.')
    }
  } finally {
    await Promise.all(uploaded.map((f) => deleteFile(key, f.name)))
  }
}

/** Deletes the recording's audio; false when storage did not confirm it. */
async function deleteAudio(admin: SupabaseClient, rec: Recording, folder: string) {
  const { data, error } = await admin.storage.from(BUCKET).list(folder, { limit: 1000 })
  if (error) return false
  const paths = (data ?? []).map((f) => `${folder}/${f.name}`)
  if (paths.length) {
    const { error: removeError } = await admin.storage.from(BUCKET).remove(paths)
    if (removeError) return false
  }
  const { error: flagError } = await admin
    .from('session_recordings')
    .update({ audio_deleted: true, updated_at: new Date().toISOString() })
    .eq('id', rec.id)
  return !flagError
}

/**
 * Who the recap Journal entry belongs to: the campaign's GM, not the assistant who recorded
 * (`gm_id`). A 'gm' entry is read by its author and the GM, so this keeps recaps GM-only.
 */
async function campaignGm(admin: SupabaseClient, rec: Recording): Promise<string> {
  const { data, error } = await admin
    .from('campaign_members')
    .select('user_id')
    .eq('campaign_id', rec.campaign_id)
    .eq('role', 'gm')
    .order('joined_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return (data?.user_id as string | undefined) ?? rec.gm_id
}

const EMPTY_RECAP = {
  recap: '',
  events: [],
  npcs: [],
  locations: [],
  loot: [],
  threads: [],
  quotes: [],
  hooks: [],
}

async function finish(
  admin: SupabaseClient,
  rec: Recording,
  folder: string,
  ai: Ai,
  ctx: Ctx,
  deadline: number,
) {
  const steps = new Set(finishSteps(rec))
  const save = (patch: Record<string, unknown>) =>
    check(
      admin
        .from('session_recordings')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', rec.id),
    )

  let saved = savedSummary(rec.summary)
  if (!saved) {
    const { count, error: countError } = await admin
      .from('journal_entries')
      .select('id', { count: 'exact', head: true })
      .eq('campaign_id', rec.campaign_id)
      .eq('section', 'log')
    if (countError) throw countError
    const session = (count ?? 0) + 1
    const input = summaryInput(rec.parts)
    const system = summaryPrompt(ctx.text, session, input.fromNotes)
    const user = input.text || '(The recording had no speech.)'
    console.log(`session-recap: summary by ${ai.provider} (${ai.source} key)`)
    // Nothing was said: say so rather than let a model invent a session.
    const answer = !input.text.replace(/--- Part \d+ ---/g, '').trim()
      ? JSON.stringify({ ...EMPTY_RECAP, recap: 'No speech was heard in this recording.' })
      : ai.provider === 'anthropic'
        ? await generateWithClaude(ai.key, ai.model, system, user, SUMMARY_SCHEMA, deadline)
        : ai.provider === 'openai'
          ? await generateWithOpenAI(ai.key, ai.model, system, user, SUMMARY_SCHEMA, deadline)
          : await generate(ai.key, ai.model, system, [{ text: user }], SUMMARY_SCHEMA, deadline)
    try {
      saved = { session, summary: parseSummary(answer) }
    } catch {
      throw new HttpError(
        502,
        `${LABELS[ai.provider]} sent back a summary the app could not read. Try again.`,
      )
    }
    await save({ summary: saved })
  }
  const { session, summary } = saved
  const title = sessionTitle(session)

  let entryId = rec.journal_entry_id
  if (!entryId) {
    const author = await campaignGm(admin, rec)
    const { data: entry, error: entryError } = await admin
      .from('journal_entries')
      .insert({
        campaign_id: rec.campaign_id,
        author_id: author,
        section: 'log',
        title,
        body: journalBody(summary),
        visibility: 'gm',
      })
      .select('id')
      .single()
    if (entryError) throw entryError
    entryId = entry.id as string
    await save({ journal_entry_id: entryId })
  }

  if (steps.has('transcript')) {
    const path = `${rec.campaign_id}/journal/${entryId}/transcript.txt`
    const { data: attached, error: attachedError } = await admin
      .from('journal_attachments')
      .select('id')
      .eq('entry_id', entryId)
      .eq('file_path', path)
      .maybeSingle()
    if (attachedError) throw attachedError
    if (!attached) {
      const transcript = new TextEncoder().encode(transcriptText(title, rec.parts))
      await check(
        admin.storage
          .from(BUCKET)
          .upload(path, transcript, { contentType: 'text/plain; charset=utf-8', upsert: true }),
      )
      await check(
        admin.from('journal_attachments').insert({
          entry_id: entryId,
          file_path: path,
          name: `${title} transcript.txt`,
          size: transcript.byteLength,
        }),
      )
    }
  }

  if (steps.has('chat')) {
    const { data: message, error: chatError } = await admin
      .from('messages')
      .insert({
        campaign_id: rec.campaign_id,
        sender_id: rec.gm_id,
        body: chatRecap(session, summary),
        kind: 'chat',
      })
      .select('id')
      .single()
    if (chatError) throw chatError
    await save({ chat_message_id: message.id })
  }

  await save({ status: 'done', error: null, locked_until: null })
  if (!(await deleteAudio(admin, rec, folder))) {
    console.error('session-recap: the audio could not be deleted yet', rec.id)
  }
  return entryId
}

// --- Handler -----------------------------------------------------------------------------

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const authHeader = req.headers.get('Authorization') ?? ''
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
  })
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const deadline = Date.now() + STEP_BUDGET_MS
  let rec: Recording | null = null

  try {
    const { data: userData } = await asUser.auth.getUser(authHeader.replace(/^Bearer\s+/i, ''))
    if (!userData?.user) throw new HttpError(401, 'Sign in first.')
    const userId = userData.user.id

    const body = (await req.json()) as Body
    if (!body.recordingId) throw new HttpError(400, 'Missing recording.')

    const { data: row } = await asUser
      .from('session_recordings')
      .select(COLUMNS)
      .eq('id', body.recordingId)
      .maybeSingle()
    if (!row) throw new HttpError(403, 'Only the GM or an assistant can process this recording.')
    const current = row as Recording
    const folder = `${current.campaign_id}/recordings/${current.id}`

    if (current.status === 'done') {
      if (!current.audio_deleted) await deleteAudio(admin, current, folder)
      return json({ status: 'done', journalEntryId: current.journal_entry_id })
    }
    if (current.status === 'failed' && !body.retry) return json({ status: 'failed' })
    if (current.audio_deleted) throw new HttpError(410, 'The audio of this recording is gone.')
    if (current.status !== 'processing' && !canMove(current.status, 'processing')) {
      throw new HttpError(409, 'This recording cannot be processed now.')
    }
    if (current.status === 'recording' && !recorderGone(current.heartbeat_at, Date.now())) {
      throw new HttpError(409, 'This recording is still running.')
    }

    const { data: claimed } = await admin
      .from('session_recordings')
      .update({
        status: 'processing',
        error: null,
        ended_at: current.status === 'recording' ? new Date().toISOString() : undefined,
        locked_until: new Date(Date.now() + LOCK_MS).toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', current.id)
      .eq('status', current.status)
      .or(`locked_until.is.null,locked_until.lt.${new Date().toISOString()}`)
      .select(COLUMNS)
      .maybeSingle()
    if (!claimed) return json({ status: 'processing', busy: true })
    rec = claimed as Recording

    const { data: settings } = await admin
      .from('site_settings')
      .select('ai_enabled, free_ai_enabled')
      .maybeSingle()
    if (!settings?.ai_enabled) throw new HttpError(403, 'An admin has turned the AI features off.')

    // The recorder's own AI keys, as Settings → AI providers set them for the whole account.
    // Whoever presses Make recap or Retry, and whoever's browser runs each step, the recording's
    // recorder (`gm_id`) pays, so one recap never splits across accounts.
    const payer = rec.gm_id
    const whose = payer === userId ? 'Your' : "The recorder's"
    const { data: keyList, error: keyListError } = await admin
      .from('user_ai_keys')
      .select('provider, is_default')
      .eq('user_id', payer)
    if (keyListError) throw keyListError
    const rows = (keyList ?? []) as { provider: AiProvider; is_default: boolean }[]
    const freeKey = Deno.env.get('FREE_AI_GEMINI_KEY') ?? ''
    const plan = planRecapAi({
      own: rows.map((r) => r.provider),
      defaultProvider: rows.find((r) => r.is_default)?.provider ?? null,
      freeAvailable: !!settings.free_ai_enabled && !!freeKey,
    })
    if ('error' in plan) {
      throw new HttpError(
        400,
        payer === userId
          ? plan.error
          : `A recap runs on the AI keys of whoever recorded it. For them: ${plan.error}`,
      )
    }
    const keyOf = async (use: AiUse): Promise<Ai> => {
      if (use.source === 'free') return { ...use, key: freeKey, model: FREE_MODEL }
      const { data, error } = await admin.rpc('ai_key_for', {
        p_user: payer,
        p_provider: use.provider,
      })
      if (error) throw error
      const key = (data as { api_key: string }[] | null)?.[0]?.api_key
      if (!key)
        throw new HttpError(400, `${whose} ${LABELS[use.provider]} key is missing. Add it again.`)
      return { ...use, key, model: CHAT_MODELS[use.provider] }
    }
    const listenAi = await keyOf(plan.listen)
    const writeAi = await keyOf(plan.write)

    if ((listenAi.source === 'free' || writeAi.source === 'free') && !rec.free_ai) {
      const { data: left, error: quotaError } = await admin.rpc('charge_recording_free_ai', {
        p_recording: rec.id,
        p_user: payer,
      })
      if (quotaError) throw quotaError
      if ((left as number) < 0) {
        throw new HttpError(
          429,
          payer === userId
            ? "You've used today's free questions. Add your own AI key in Settings → AI providers."
            : "The person who recorded this has used today's free questions. They can add their own AI key in Settings → AI providers.",
        )
      }
      rec.free_ai = true
    }
    const { data: listed, error: listError } = await admin.storage
      .from(BUCKET)
      .list(folder, { limit: 1000, sortBy: { column: 'name', order: 'asc' } })
    if (listError) throw listError
    const names = (listed ?? []).map((f) => f.name)
    const audioParts = planParts(names)
    if (!audioParts.length) throw new HttpError(422, 'No audio was uploaded for this recording.')
    const ctx = await context(asUser, rec.campaign_id)
    const done = rec.parts.length
    const steps = audioParts.length + 1

    if (done < audioParts.length) {
      const part = await transcribePart(
        admin,
        rec,
        folder,
        audioParts[done]!,
        done + 1,
        audioParts.length,
        listenAi,
        ctx,
        deadline,
      )
      await check(
        admin
          .from('session_recordings')
          .update({
            parts: [...rec.parts, part],
            locked_until: null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', rec.id),
      )
      return json({ status: 'processing', done: done + 1, steps })
    }

    const journalEntryId = await finish(admin, rec, folder, writeAi, ctx, deadline)
    return json({ status: 'done', done: steps, steps, journalEntryId })
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500
    let message =
      err instanceof HttpError ? err.message : 'Something went wrong making the session recap.'
    if (!(err instanceof HttpError)) console.error('session-recap failed', err)
    if (!rec) return json({ error: message }, status)

    if (rec.free_ai) {
      const { error: refundError } = await admin.rpc('refund_recording_free_ai', {
        p_recording: rec.id,
      })
      if (refundError) console.error('session-recap: refund failed', rec.id, refundError)
      if (/Gemini/.test(message)) message = freeAgentError(status, message).message
    }
    const { error: failError } = await admin
      .from('session_recordings')
      .update({
        status: 'failed',
        error: message,
        locked_until: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', rec.id)
    if (failError) console.error('session-recap: could not mark the recording failed', failError)
    return json({ status: 'failed', error: message })
  }
})
