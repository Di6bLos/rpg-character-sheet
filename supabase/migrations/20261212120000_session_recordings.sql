-- Session recorder: the GM records a session's audio on the board, the `session-recap`
-- Edge Function has Gemini transcribe and summarise it into a Journal entry, then the
-- audio is deleted. Chunks live under campaign-files/{campaign}/recordings/{recording}/,
-- which only the campaign's GMs can read or write.

alter table public.campaigns
  -- Set when the GM confirms they told the players: the campaign then notes that
  -- sessions may be recorded.
  add column if not exists recording_notice_at timestamptz,
  -- Set while a recording runs, so a board opened mid-session shows the indicator.
  add column if not exists recording_since timestamptz;

create table if not exists public.session_recordings (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  gm_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  status text not null default 'recording'
    check (status in ('recording', 'processing', 'done', 'failed')),
  mime text not null default 'audio/webm' check (char_length(mime) between 1 and 80),
  started_at timestamptz not null default now(),
  -- The recording tab's lease: it renews this while it holds the microphone, so other
  -- tabs call the recording interrupted only once it lapses.
  heartbeat_at timestamptz not null default now(),
  ended_at timestamptz,
  duration_ms integer not null default 0 check (duration_ms >= 0),
  chunk_count integer not null default 0 check (chunk_count >= 0),
  -- Transcripts and notes per part, written by the Edge Function as it works through them.
  parts jsonb not null default '[]'::jsonb,
  -- The Edge Function's checkpoints, so a retried finish reuses what it already wrote.
  summary jsonb,
  journal_entry_id uuid references public.journal_entries (id) on delete set null,
  chat_message_id uuid references public.messages (id) on delete set null,
  error text,
  -- A free Scribe question was taken for this recording: whose and on which UTC day, so a
  -- failure gives that exact question back, once.
  free_ai boolean not null default false,
  free_charge_user uuid references public.profiles (id) on delete set null,
  free_charge_day date,
  -- One Edge Function call works on a recording at a time.
  locked_until timestamptz,
  audio_deleted boolean not null default false,
  updated_at timestamptz not null default now()
);
create index if not exists session_recordings_campaign_idx
  on public.session_recordings (campaign_id, started_at desc);
create index if not exists session_recordings_gm_idx on public.session_recordings (gm_id);
create index if not exists session_recordings_journal_idx
  on public.session_recordings (journal_entry_id);
create index if not exists session_recordings_chat_idx
  on public.session_recordings (chat_message_id);
create index if not exists session_recordings_charge_idx
  on public.session_recordings (free_charge_user);
create unique index if not exists session_recordings_one_live
  on public.session_recordings (campaign_id) where status = 'recording';

alter table public.session_recordings enable row level security;

drop policy if exists session_recordings_select on public.session_recordings;
create policy session_recordings_select on public.session_recordings for select to authenticated
  using ((select private.is_campaign_gm(campaign_id)));
drop policy if exists session_recordings_insert on public.session_recordings;
create policy session_recordings_insert on public.session_recordings for insert to authenticated
  with check (
    gm_id = (select auth.uid())
    and status = 'recording'
    and (select private.is_campaign_gm(campaign_id))
  );
drop policy if exists session_recordings_update on public.session_recordings;
create policy session_recordings_update on public.session_recordings for update to authenticated
  using ((select private.is_campaign_gm(campaign_id)))
  with check ((select private.is_campaign_gm(campaign_id)));
drop policy if exists session_recordings_delete on public.session_recordings;
create policy session_recordings_delete on public.session_recordings for delete to authenticated
  using ((select private.is_campaign_gm(campaign_id)));

-- GMs write only what the recorder knows; the creator, the free-question charge and the
-- Edge Function's progress stay with the server.
revoke insert, update on public.session_recordings from anon, authenticated;
grant insert (campaign_id, mime) on public.session_recordings to authenticated;
grant update (status, heartbeat_at, ended_at, duration_ms, chunk_count, audio_deleted)
  on public.session_recordings to authenticated;

-- A GM may only end a live recording (recording -> processing) and mark its audio deleted.
create or replace function private.session_recordings_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if new.status <> old.status and not (old.status = 'recording' and new.status = 'processing') then
    raise exception 'A recording cannot move from % to %', old.status, new.status
      using errcode = '42501';
  end if;
  if old.audio_deleted and not new.audio_deleted then
    raise exception 'Deleted audio cannot come back' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists session_recordings_guard on public.session_recordings;
create trigger session_recordings_guard before update on public.session_recordings
  for each row execute function private.session_recordings_guard();

-- Takes a free question for a recording and records whose it was, in one statement.
-- Returns how many are left today, or -1 (nothing taken).
create or replace function public.charge_recording_free_ai(p_recording uuid, p_user uuid)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  left_today int;
begin
  left_today := public.use_free_ai(p_user);
  if left_today < 0 then
    return left_today;
  end if;
  update public.session_recordings
  set free_ai = true,
      free_charge_user = p_user,
      free_charge_day = (now() at time zone 'utc')::date
  where id = p_recording and free_charge_user is null;
  if not found then
    perform public.refund_free_ai(p_user);
  end if;
  return left_today;
end $$;

-- Gives a recording's free question back to the user and day it was taken from, once.
create or replace function public.refund_recording_free_ai(p_recording uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  charged uuid;
  charged_day date;
begin
  update public.session_recordings r
  set free_ai = false, free_charge_user = null, free_charge_day = null
  from (
    select id, free_charge_user, free_charge_day
    from public.session_recordings
    where id = p_recording and free_charge_user is not null
    for update
  ) old
  where r.id = old.id
  returning old.free_charge_user, old.free_charge_day into charged, charged_day;
  if charged is null then
    return;
  end if;
  update public.ai_free_usage
  set count = greatest(count - 1, 0)
  where user_id = charged and day = charged_day;
end $$;

revoke execute on function public.charge_recording_free_ai(uuid, uuid)
  from public, anon, authenticated;
revoke execute on function public.refund_recording_free_ai(uuid) from public, anon, authenticated;
grant execute on function public.charge_recording_free_ai(uuid, uuid) to service_role;
grant execute on function public.refund_recording_free_ai(uuid) to service_role;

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

drop policy if exists campaign_files_select on storage.objects;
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

drop policy if exists campaign_files_insert on storage.objects;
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
