-- Session recordings: the GM's client writes only the columns it needs. `free_ai` (a free
-- Scribe question was taken), `parts`, `journal_entry_id` and `gm_id` are the Edge
-- Function's (service role) alone, so a GM can't mark a recording as paid for and have a
-- failed call give back a question that was never taken.

revoke insert, update on public.session_recordings from anon, authenticated;

grant insert (campaign_id, mime) on public.session_recordings to authenticated;
grant update (status, ended_at, duration_ms, chunk_count, error, audio_deleted, locked_until)
  on public.session_recordings to authenticated;
