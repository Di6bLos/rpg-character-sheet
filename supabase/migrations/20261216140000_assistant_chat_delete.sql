-- Assistants delete only chat messages they can read (party messages and whispers they sent or
-- received), and never the GM's. Whispers between other players stay out of their reach. The
-- GM still deletes any message, and everyone their own.
create or replace function private.sent_by_campaign_gm(cid uuid, sender uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.campaign_members m
    where m.campaign_id = cid and m.user_id = sender and m.role = 'gm'
  )
$$;

drop policy messages_delete on public.messages;
create policy messages_delete on public.messages for delete to authenticated
  using (
    sender_id = (select auth.uid())
    or (select private.is_campaign_gm(campaign_id))
    or (
      (select private.can_assist_campaign(campaign_id))
      and (recipient_ids is null or (select auth.uid()) = any (recipient_ids))
      and not private.sent_by_campaign_gm(campaign_id, sender_id)
    )
  );
