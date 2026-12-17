-- A player leaves a campaign they joined. The GM can't leave (they delete the campaign instead).
-- Their hero comes off the initiative tracker with its summons (the turn passes to nobody if it
-- was theirs; the GM's Next turn picks it up), and changes still waiting for that hero in this
-- campaign (GM HP and condition changes, allies' effects) are dropped. Their messages and the
-- journal stay; the hero stays on their account.
create or replace function public.leave_campaign(p_campaign uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  hero uuid;
begin
  select m.character_id into hero
  from public.campaign_members m
  where m.campaign_id = p_campaign and m.user_id = me and m.role = 'player';
  if not found then
    raise exception 'You are not a player in this campaign';
  end if;

  if hero is not null then
    update public.encounters e
    set active_combatant = null
    where e.campaign_id = p_campaign
      and e.active_combatant in (
        select c.id from public.combatants c
        where c.campaign_id = p_campaign
          and ((c.kind = 'pc' and c.character_id = hero)
            or (c.kind = 'summon' and c.summon_key like hero::text || ':%'))
      );
    delete from public.combatants c
    where c.campaign_id = p_campaign
      and ((c.kind = 'pc' and c.character_id = hero)
        or (c.kind = 'summon' and c.summon_key like hero::text || ':%'));
    delete from public.hero_effects where campaign_id = p_campaign and character_id = hero;
    delete from public.hero_hp_changes where campaign_id = p_campaign and character_id = hero;
    delete from public.hero_condition_changes
    where campaign_id = p_campaign and character_id = hero;
  end if;

  delete from public.campaign_members
  where campaign_id = p_campaign and user_id = me and role = 'player';
end $$;
revoke execute on function public.leave_campaign(uuid) from public, anon;
grant execute on function public.leave_campaign(uuid) to authenticated;
