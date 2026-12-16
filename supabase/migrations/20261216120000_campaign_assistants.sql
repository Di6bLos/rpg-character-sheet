-- Assistant GMs: players the GM trusts to help run the table (initiative, turns and rounds,
-- monster and hero HP, hero conditions, campaign NPCs, dice sharing, chat clean-up). Site
-- staff who belong to a campaign get the same powers. Story secrets (hidden journal entries
-- and maps, secret backstories), invites, roles and campaign settings stay the GM's.

alter table public.campaign_members
  add column assistant boolean not null default false;
alter table public.campaign_members
  add constraint campaign_members_gm_not_assistant check (role = 'player' or not assistant);

-- Members read the roster's columns one by one (see the schema's column grants).
grant select (assistant) on public.campaign_members to authenticated;

-- GM of the campaign, or a member who is an assistant or site staff.
create function private.can_assist_campaign(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_campaign_gm(cid) or exists (
    select 1 from public.campaign_members m
    where m.campaign_id = cid and m.user_id = (select auth.uid())
      and (m.assistant or private.is_staff())
  )
$$;
revoke all on function private.can_assist_campaign(uuid) from public;
grant execute on function private.can_assist_campaign(uuid) to authenticated, service_role;

create function public.set_member_assistant(p_campaign uuid, p_user uuid, p_on boolean)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_campaign_gm(p_campaign) then
    raise exception 'Only the Game Master can choose assistants';
  end if;
  if p_user = (select auth.uid()) then
    raise exception 'You cannot make yourself an assistant';
  end if;
  update public.campaign_members m set assistant = coalesce(p_on, false)
  where m.campaign_id = p_campaign and m.user_id = p_user and m.role = 'player';
  if not found then
    raise exception 'Only a player of this campaign can be an assistant';
  end if;
end $$;
revoke all on function public.set_member_assistant(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_member_assistant(uuid, uuid, boolean) to authenticated;

-- Dice sharing without opening the rest of the campaign row to assistants.
create function public.set_campaign_share_dice(p_campaign uuid, p_on boolean)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_assist_campaign(p_campaign) then
    raise exception 'Only the GM or an assistant can change dice sharing';
  end if;
  update public.campaigns set share_dice = coalesce(p_on, true) where id = p_campaign;
end $$;
revoke all on function public.set_campaign_share_dice(uuid, boolean) from public, anon;
grant execute on function public.set_campaign_share_dice(uuid, boolean) to authenticated;

-- Initiative and the encounter.
drop policy encounters_gm on public.encounters;
create policy encounters_gm on public.encounters for all to authenticated
  using ((select private.can_assist_campaign(campaign_id)))
  with check ((select private.can_assist_campaign(campaign_id)));

drop policy combatants_gm on public.combatants;
create policy combatants_gm on public.combatants for all to authenticated
  using ((select private.can_assist_campaign(campaign_id)))
  with check ((select private.can_assist_campaign(campaign_id)));

-- Campaign NPCs and monsters (GM notes included: an assistant runs them).
drop policy campaign_npcs_gm on public.campaign_npcs;
create policy campaign_npcs_gm on public.campaign_npcs for all to authenticated
  using ((select private.can_assist_campaign(campaign_id)))
  with check ((select private.can_assist_campaign(campaign_id)));

-- HP and condition changes to heroes.
drop policy hero_hp_changes_insert on public.hero_hp_changes;
create policy hero_hp_changes_insert on public.hero_hp_changes for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (select private.can_assist_campaign(campaign_id))
    and exists (
      select 1 from public.campaign_members m
      where m.campaign_id = hero_hp_changes.campaign_id
        and m.character_id = hero_hp_changes.character_id
    )
  );

drop policy hero_condition_changes_insert on public.hero_condition_changes;
create policy hero_condition_changes_insert on public.hero_condition_changes for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (select private.can_assist_campaign(campaign_id))
    and exists (
      select 1 from public.campaign_members m
      where m.campaign_id = hero_condition_changes.campaign_id
        and m.character_id = hero_condition_changes.character_id
    )
  );

-- Chat clean-up.
drop policy messages_delete on public.messages;
create policy messages_delete on public.messages for delete to authenticated
  using (
    sender_id = (select auth.uid())
    or (select private.can_assist_campaign(campaign_id))
  );

-- The RPCs that run the encounter: the GM check becomes the assist check. Rewritten from
-- their live definitions so later edits to their bodies aren't lost.
do $$
declare
  f oid;
  def text;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in (
      'campaign_initiative', 'gm_set_hero_condition', 'gm_set_hero_persistent',
      'campaign_creature_armor'
    )
  loop
    def := pg_get_functiondef(f);
    if position('private.is_campaign_gm(' in def) = 0 then
      raise exception 'No GM check left to widen in %', f::regprocedure;
    end if;
    execute replace(def, 'private.is_campaign_gm(', 'private.can_assist_campaign(');
  end loop;
end $$;

-- The GM-only messages these RPCs raise now read "GM or an assistant".
do $$
declare
  f oid;
  def text;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('gm_set_hero_condition', 'gm_set_hero_persistent')
  loop
    def := pg_get_functiondef(f);
    execute replace(
      def,
      'Only the GM can change a hero''''s conditions',
      'Only the GM or an assistant can change a hero''''s conditions'
    );
  end loop;
end $$;
