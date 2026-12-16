-- The session recorder for assistant GMs: anyone who can assist (`can_assist_campaign`) may
-- record, see the campaign's recordings and their audio chunks, end, retry or discard them.
-- `session_recordings.gm_id` stays "who recorded"; the recap Journal entry is written as the
-- campaign's GM (session-recap), so it stays GM-only. The indicator and the consent note go
-- through RPCs, since the campaigns row is the GM's to update.

drop policy if exists session_recordings_select on public.session_recordings;
create policy session_recordings_select on public.session_recordings for select to authenticated
  using ((select private.can_assist_campaign(campaign_id)));

drop policy if exists session_recordings_insert on public.session_recordings;
create policy session_recordings_insert on public.session_recordings for insert to authenticated
  with check (
    gm_id = (select auth.uid())
    and status = 'recording'
    and (select private.can_assist_campaign(campaign_id))
  );

drop policy if exists session_recordings_update on public.session_recordings;
create policy session_recordings_update on public.session_recordings for update to authenticated
  using ((select private.can_assist_campaign(campaign_id)))
  with check ((select private.can_assist_campaign(campaign_id)));

drop policy if exists session_recordings_delete on public.session_recordings;
create policy session_recordings_delete on public.session_recordings for delete to authenticated
  using ((select private.can_assist_campaign(campaign_id)));

-- campaign-files: recordings/ belongs to everyone who can assist (it stays closed to other
-- players, and to staff who don't sit at the table).
drop policy if exists campaign_files_select on storage.objects;
create policy campaign_files_select on storage.objects for select to authenticated
  using (
    bucket_id = 'campaign-files'
    and (
      split_part(name, '/', 2) <> 'recordings'
      or private.can_assist_campaign(((storage.foldername(name))[1])::uuid)
    )
    and (
      (select private.is_staff())
      or owner_id = (select auth.uid())::text
      or private.is_campaign_gm(((storage.foldername(name))[1])::uuid)
      or (
        split_part(name, '/', 2) = 'recordings'
        and private.can_assist_campaign(((storage.foldername(name))[1])::uuid)
      )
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
      or private.can_assist_campaign(((storage.foldername(name))[1])::uuid)
    )
  );

drop policy if exists campaign_files_delete on storage.objects;
create policy campaign_files_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'campaign-files'
    and (
      owner = (select auth.uid())
      or (select private.is_staff())
      or private.is_campaign_gm(((storage.foldername(name))[1])::uuid)
      or (
        split_part(name, '/', 2) = 'recordings'
        and private.can_assist_campaign(((storage.foldername(name))[1])::uuid)
      )
    )
  );

-- The "● Recording" sign every member sees: set while a recording runs.
create or replace function public.set_campaign_recording(p_campaign uuid, p_on boolean)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_assist_campaign(p_campaign) then
    raise exception 'Only the GM or an assistant can record this campaign';
  end if;
  update public.campaigns
  set recording_since = case when p_on then coalesce(recording_since, now()) else null end
  where id = p_campaign;
end $$;
revoke all on function public.set_campaign_recording(uuid, boolean) from public, anon;
grant execute on function public.set_campaign_recording(uuid, boolean) to authenticated;

-- "I've told the players": once per campaign, before its first recording.
create or replace function public.confirm_recording_notice(p_campaign uuid)
returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  at timestamptz;
begin
  if not private.can_assist_campaign(p_campaign) then
    raise exception 'Only the GM or an assistant can record this campaign';
  end if;
  update public.campaigns
  set recording_notice_at = coalesce(recording_notice_at, now())
  where id = p_campaign
  returning recording_notice_at into at;
  return at;
end $$;
revoke all on function public.confirm_recording_notice(uuid) from public, anon;
grant execute on function public.confirm_recording_notice(uuid) to authenticated;
