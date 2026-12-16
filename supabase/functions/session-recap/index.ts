// session-recap: turns a GM's session recording into a Journal recap with Gemini, on the
// GM's own Gemini key or, when they have none, the site's free key (one free question per
// recording). Each call does one step and says what is left, so no call runs long: it
// transcribes the next part (a few chunks, sent through Gemini's Files API), and once every
// part is transcribed it writes the summary, the "Session N recap" Journal entry (GM-only,
// the transcript attached), the chat recap, and deletes the audio. A failed step marks the
// recording failed and keeps the audio for a retry (body { retry: true }). GEMINI_API_BASE
// points it at another Gemini endpoint, such as a local mock for testing.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.98.0'
import {
  CHAT_MODELS,
  HttpError,
  cors,
  fetchWithRetry,
  json,
  providerError,
  type RetryOptions,
} from '../_shared/ai.ts'
import { freeAgentError, pickKeySource } from '../lore-master/context.ts'
import {
  SUMMARY_SCHEMA,
  TRANSCRIPT_SCHEMA,
  campaignContext,
  canMove,
  chatRecap,
  journalBody,
  mimeForName,
  parsePart,
  parseSummary,
  planParts,
  sessionTitle,
  summaryInput,
  summaryPrompt,
  transcribePrompt,
  transcriptText,
  type PartResult,
  type RecordingStatus,
} from './recap.ts'

const BUCKET = 'campaign-files'
const API = Deno.env.get('GEMINI_API_BASE') || 'https://generativelanguage.googleapis.com'
const FREE_MODEL = 'gemini-flash-latest'
/** A step's claim on the recording; a crashed call frees it after this long. */
const LOCK_MS = 4 * 60_000
/** Each Gemini call stays well inside the gateway's 150 s, retry included. */
const GENERATE: RetryOptions = { timeoutMs: 55_000, delays: [2000] }

interface Body {
  recordingId?: string
  retry?: boolean
}

const COLUMNS =
  'id, campaign_id, gm_id, status, mime, parts, free_ai, audio_deleted, started_at, journal_entry_id'

interface Recording {
  id: string
  campaign_id: string
  gm_id: string
  status: RecordingStatus
  mime: string
  parts: PartResult[]
  free_ai: boolean
  audio_deleted: boolean
  started_at: string
  journal_entry_id: string | null
}

interface GeminiFile {
  name: string
  uri: string
  mimeType: string
  state?: string
}

// --- Gemini ------------------------------------------------------------------------------

async function uploadFile(key: string, bytes: Uint8Array, mime: string, label: string) {
  const start = await fetchWithRetry(`${API}/upload/v1beta/files`, {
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
  })
  if (!start.ok) throw providerError('google', start.status, await start.text())
  const uploadUrl = start.headers.get('x-goog-upload-url')
  if (!uploadUrl) throw new HttpError(502, 'Gemini did not accept the audio upload.')
  const res = await fetchWithRetry(uploadUrl, {
    method: 'POST',
    headers: { 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' },
    body: bytes,
  })
  if (!res.ok) throw providerError('google', res.status, await res.text())
  let file = (await res.json())?.file as GeminiFile | undefined
  if (!file?.uri) throw new HttpError(502, 'Gemini did not accept the audio upload.')
  for (let i = 0; file.state === 'PROCESSING' && i < 15; i++) {
    await new Promise((r) => setTimeout(r, 1500))
    const poll = await fetch(`${API}/v1beta/${file.name}`, { headers: { 'x-goog-api-key': key } })
    if (!poll.ok) throw providerError('google', poll.status, await poll.text())
    file = (await poll.json()) as GeminiFile
  }
  if (file.state && file.state !== 'ACTIVE') {
    throw new HttpError(502, 'Gemini could not read this part of the audio.')
  }
  return file
}

async function deleteFile(key: string, name: string) {
  await fetch(`${API}/v1beta/${name}`, { method: 'DELETE', headers: { 'x-goog-api-key': key } })
    .then((r) => r.body?.cancel())
    .catch(() => undefined)
}

async function generate(
  key: string,
  model: string,
  system: string,
  parts: unknown[],
  schema: unknown,
): Promise<string> {
  const res = await fetchWithRetry(
    `${API}/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts }],
        generationConfig: {
          maxOutputTokens: 32768,
          responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema } },
        },
      }),
    },
    GENERATE,
  )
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
  return campaignContext({
    ...(campaign.data as { name: string; system: string; pitch: string | null }),
    heroes: ((roster.data ?? []) as { display_name: string; character_name: string | null }[]).map(
      (r) => ({ player: r.display_name, character: r.character_name }),
    ),
    npcs: ((npcs.data ?? []) as { name: string }[]).map((n) => n.name),
  })
}

async function transcribePart(
  admin: SupabaseClient,
  rec: Recording,
  folder: string,
  files: string[],
  part: number,
  total: number,
  key: string,
  model: string,
  ctx: string,
): Promise<PartResult> {
  const uploaded: GeminiFile[] = []
  try {
    for (const name of files) {
      const { data, error } = await admin.storage.from(BUCKET).download(`${folder}/${name}`)
      if (error || !data) throw new HttpError(500, 'A part of the audio could not be read.')
      const bytes = new Uint8Array(await data.arrayBuffer())
      uploaded.push(await uploadFile(key, bytes, mimeForName(name, rec.mime), `${rec.id}-${name}`))
    }
    const text = await generate(
      key,
      model,
      transcribePrompt(ctx, part, total),
      uploaded.map((f) => ({ fileData: { mimeType: f.mimeType, fileUri: f.uri } })),
      TRANSCRIPT_SCHEMA,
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

async function finish(
  admin: SupabaseClient,
  rec: Recording,
  folder: string,
  files: string[],
  key: string,
  model: string,
  ctx: string,
) {
  // Numbered by this campaign's recaps, not every log entry the GM wrote by hand.
  const { count } = await admin
    .from('session_recordings')
    .select('id', { count: 'exact', head: true })
    .eq('campaign_id', rec.campaign_id)
    .not('journal_entry_id', 'is', null)
  const session = (count ?? 0) + 1
  const input = summaryInput(rec.parts)
  const answer = await generate(
    key,
    model,
    summaryPrompt(ctx, session, input.fromNotes),
    [{ text: input.text || '(The recording had no speech.)' }],
    SUMMARY_SCHEMA,
  )
  let summary
  try {
    summary = parseSummary(answer)
  } catch {
    throw new HttpError(502, 'Gemini sent back a summary the app could not read. Try again.')
  }

  const title = sessionTitle(session)
  const { data: entry, error: entryError } = await admin
    .from('journal_entries')
    .insert({
      campaign_id: rec.campaign_id,
      author_id: rec.gm_id,
      section: 'log',
      title,
      body: journalBody(summary),
      visibility: 'gm',
    })
    .select('id')
    .single()
  if (entryError) throw entryError
  await admin.from('session_recordings').update({ journal_entry_id: entry.id }).eq('id', rec.id)

  const transcript = new TextEncoder().encode(transcriptText(title, rec.parts))
  const path = `${rec.campaign_id}/journal/${entry.id}/transcript.txt`
  const { error: upError } = await admin.storage
    .from(BUCKET)
    .upload(path, transcript, { contentType: 'text/plain; charset=utf-8', upsert: true })
  if (!upError) {
    await admin.from('journal_attachments').insert({
      entry_id: entry.id,
      file_path: path,
      name: `${title} transcript.txt`,
      size: transcript.byteLength,
    })
  }

  await admin.from('messages').insert({
    campaign_id: rec.campaign_id,
    sender_id: rec.gm_id,
    body: chatRecap(session, summary),
    kind: 'chat',
  })

  return complete(admin, rec, folder, files, entry.id as string)
}

/** The recap is in the Journal: delete the audio and mark the recording done. */
async function complete(
  admin: SupabaseClient,
  rec: Recording,
  folder: string,
  files: string[],
  entryId: string,
) {
  if (files.length) await admin.storage.from(BUCKET).remove(files.map((f) => `${folder}/${f}`))
  await admin
    .from('session_recordings')
    .update({
      status: 'done',
      journal_entry_id: entryId,
      audio_deleted: true,
      error: null,
      locked_until: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', rec.id)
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
  let rec: Recording | null = null
  let userId = ''
  let freeTaken = false

  try {
    const { data: userData } = await asUser.auth.getUser(authHeader.replace(/^Bearer\s+/i, ''))
    if (!userData?.user) throw new HttpError(401, 'Sign in first.')
    userId = userData.user.id

    const body = (await req.json()) as Body
    if (!body.recordingId) throw new HttpError(400, 'Missing recording.')

    const { data: row } = await asUser
      .from('session_recordings')
      .select(COLUMNS)
      .eq('id', body.recordingId)
      .maybeSingle()
    if (!row) throw new HttpError(403, 'Only the GM can process this recording.')
    const current = row as Recording

    if (current.status === 'done') return json({ status: 'done' })
    if (current.status === 'failed' && !body.retry) return json({ status: 'failed' })
    if (current.audio_deleted) throw new HttpError(410, 'The audio of this recording is gone.')
    if (current.status !== 'processing' && !canMove(current.status, 'processing')) {
      throw new HttpError(409, 'This recording cannot be processed now.')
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
    const folder = `${rec.campaign_id}/recordings/${rec.id}`

    // The recap is already in the Journal (a step after it failed): only finish the clean-up,
    // so a retry never writes a second recap or spends another question.
    if (rec.journal_entry_id) {
      const { data: left } = await admin.storage.from(BUCKET).list(folder, { limit: 1000 })
      const names = (left ?? []).map((f) => f.name)
      const journalEntryId = await complete(admin, rec, folder, names, rec.journal_entry_id)
      return json({ status: 'done', journalEntryId })
    }

    const { data: settings } = await admin
      .from('site_settings')
      .select('ai_enabled, free_ai_enabled')
      .maybeSingle()
    if (!settings?.ai_enabled) throw new HttpError(403, 'An admin has turned the AI features off.')

    const { data: keyRows, error: keyError } = await admin.rpc('ai_key_for', {
      p_user: userId,
      p_provider: 'google',
    })
    if (keyError) throw keyError
    const ownKey = (keyRows as { api_key: string }[] | null)?.[0]?.api_key
    const freeKey = Deno.env.get('FREE_AI_GEMINI_KEY') ?? ''
    const source = pickKeySource({
      hasOwnKey: !!ownKey,
      requestedProvider: null,
      freeEnabled: !!settings.free_ai_enabled,
      freeKeySet: !!freeKey,
    })
    if (source === 'none') {
      throw new HttpError(400, 'Add a Gemini API key in Settings → AI providers first.')
    }
    const key = source === 'own' ? ownKey! : freeKey
    const model = source === 'own' ? CHAT_MODELS.google : FREE_MODEL

    if (source === 'free' && !rec.free_ai) {
      const { data: left, error: quotaError } = await admin.rpc('use_free_ai', { p_user: userId })
      if (quotaError) throw quotaError
      if ((left as number) < 0) {
        throw new HttpError(
          429,
          "You've used today's free questions. Add your own Gemini key in Settings → AI providers.",
        )
      }
      freeTaken = true
      await admin.from('session_recordings').update({ free_ai: true }).eq('id', rec.id)
    }

    const { data: listed, error: listError } = await admin.storage
      .from(BUCKET)
      .list(folder, { limit: 1000, sortBy: { column: 'name', order: 'asc' } })
    if (listError) throw listError
    const names = (listed ?? []).map((f) => f.name)
    const plan = planParts(names)
    if (!plan.length) throw new HttpError(422, 'No audio was uploaded for this recording.')
    const ctx = await context(asUser, rec.campaign_id)
    const done = rec.parts.length
    const steps = plan.length + 1

    if (done < plan.length) {
      const part = await transcribePart(
        admin,
        rec,
        folder,
        plan[done]!,
        done + 1,
        plan.length,
        key,
        model,
        ctx,
      )
      await admin
        .from('session_recordings')
        .update({
          parts: [...rec.parts, part],
          locked_until: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', rec.id)
      return json({ status: 'processing', done: done + 1, steps })
    }

    const journalEntryId = await finish(admin, rec, folder, plan.flat(), key, model, ctx)
    return json({ status: 'done', done: steps, steps, journalEntryId })
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500
    let message =
      err instanceof HttpError ? err.message : 'Something went wrong making the session recap.'
    if (!(err instanceof HttpError)) console.error('session-recap failed', err)
    if (!rec) return json({ error: message }, status)

    if (rec.free_ai || freeTaken) {
      await admin.rpc('refund_free_ai', { p_user: userId })
      if (/Gemini/.test(message)) message = freeAgentError(status, message).message
    }
    await admin
      .from('session_recordings')
      .update({
        status: 'failed',
        error: message,
        free_ai: false,
        locked_until: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', rec.id)
    return json({ status: 'failed', error: message })
  }
})
