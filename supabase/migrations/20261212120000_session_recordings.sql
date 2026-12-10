-- Session recorder: the GM records a session's audio on the board, the `session-recap`
-- Edge Function has Gemini transcribe and summarise it into a Journal entry, then the
-- audio is deleted. Chunks live under campaign-files/{campaign}/recordings/{recording}/,
-- which only the campaign's GMs can read or write.

alter table public.campaigns
  -- Set when the GM confirms they told the players: the campaign then notes that
  -- sessions may be recorded.
  add column recording_notice_at timestamptz,
  -- Set while a recording runs, so a board opened mid-session shows the indicator.
  add column recording_since timestamptz;

create table public.session_recordings (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  gm_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  status text not null default 'recording'
    check (status in ('recording', 'processing', 'done', 'failed')),
  mime text not null default 'audio/webm' check (char_length(mime) between 1 and 80),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  duration_ms integer not null default 0 check (duration_ms >= 0),
  chunk_count integer not null default 0 check (chunk_count >= 0),
  -- Transcripts and notes per part, written by the Edge Function as it works through them.
  parts jsonb not null default '[]'::jsonb,
  journal_entry_id uuid references public.journal_entries (id) on delete set null,
  error text,
  -- A free Scribe question was taken for this recording (given back if it fails).
  free_ai boolean not null default false,
  -- One Edge Function call works on a recording at a time.
  locked_until timestamptz,
  audio_deleted boolean not null default false,
  updated_at timestamptz not null default now()
);
create index session_recordings_campaign_idx
  on public.session_recordings (campaign_id, started_at desc);
create index session_recordings_gm_idx on public.session_recordings (gm_id);
create index session_recordings_journal_idx on public.session_recordings (journal_entry_id);
create unique index session_recordings_one_live
  on public.session_recordings (campaign_id) where status = 'recording';

alter table public.session_recordings enable row level security;

create policy session_recordings_select on public.session_recordings for select to authenticated
  using ((select private.is_campaign_gm(campaign_id)));
create policy session_recordings_insert on public.session_recordings for insert to authenticated
  with check (
    gm_id = (select auth.uid())
    and status = 'recording'
    and (select private.is_campaign_gm(campaign_id))
  );
create policy session_recordings_update on public.session_recordings for update to authenticated
  using ((select private.is_campaign_gm(campaign_id)))
  with check ((select private.is_campaign_gm(campaign_id)));
create policy session_recordings_delete on public.session_recordings for delete to authenticated
  using ((select private.is_campaign_gm(campaign_id)));

-- ---------------------------------------------------------------------------
-- campaign-files: recordings are the GMs' alone, staff and the uploader's
-- ownership included, and only a GM may write under recordings/.
-- ---------------------------------------------------------------------------
create or replace function private.campaign_file_visible(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case split_part(p_name, '/', 2)
    when 'journal' then exists (
      select 1
      from public.journal_entries e
      where e.id::text = split_part(p_name, '/', 3)
        and e.campaign_id::text = split_part(p_name, '/', 1)
        and (e.visibility = 'party' or e.author_id = (select auth.uid()))
    )
    when 'board' then exists (
      select 1
      from public.board_items b
      where b.file_path = p_name
        and b.campaign_id::text = split_part(p_name, '/', 1)
        and not b.hidden
    ) and not exists (
      select 1
      from public.board_items b
      where b.file_path = p_name
        and b.campaign_id::text = split_part(p_name, '/', 1)
        and b.hidden
    )
    when 'recordings' then false
    else true
  end
$$;

drop policy campaign_files_select on storage.objects;
create policy campaign_files_select on storage.objects for select to authenticated
  using (
    bucket_id = 'campaign-files'
    and (
      split_part(name, '/', 2) <> 'recordings'
      or private.is_campaign_gm(((storage.foldername(name))[1])::uuid)
    )
    and (
      (select private.is_staff())
      or owner_id = (select auth.uid())::text
      or private.is_campaign_gm(((storage.foldername(name))[1])::uuid)
      or (
        private.is_campaign_member(((storage.foldername(name))[1])::uuid)
        and private.campaign_file_visible(name)
      )
    )
  );

drop policy campaign_files_insert on storage.objects;
create policy campaign_files_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'campaign-files'
    and private.is_campaign_member(((storage.foldername(name))[1])::uuid)
    and (select private.can('can_upload_documents'))
    and (
      split_part(name, '/', 2) <> 'recordings'
      or private.is_campaign_gm(((storage.foldername(name))[1])::uuid)
    )
  );
