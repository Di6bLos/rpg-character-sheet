-- campaign_creature_armor gave players the Armor of every campaign NPC the GM had prepared,
-- which tells them how many creatures are waiting and of what kind. Players now get only the
-- creatures they can already see: ones in this campaign's initiative or with a party-visible
-- journal entry (the two places the board shows Armor). The GM still gets every row.
create or replace function public.campaign_creature_armor(p_campaign uuid)
returns table (campaign_npc_id uuid, armor text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_gm boolean := private.is_campaign_gm(p_campaign);
begin
  if not private.is_campaign_member(p_campaign) then
    raise exception 'Not a member of this campaign';
  end if;
  return query
  select n.id, a.armor
  from public.campaign_npcs n
  join public.campaigns c on c.id = n.campaign_id and c.system = 'nimble'
  cross join lateral (
    select btrim(t ->> 1) as armor
    from jsonb_array_elements(
      case when jsonb_typeof(n.stat_block -> 'top') = 'array' then n.stat_block -> 'top'
      else '[]'::jsonb end
    ) t
    where jsonb_typeof(t) = 'array' and lower(btrim(t ->> 0)) = 'armor'
    limit 1
  ) a
  where n.campaign_id = p_campaign
    and coalesce(a.armor, '') <> ''
    and (
      v_gm
      or exists (
        select 1 from public.combatants cb
        where cb.campaign_id = p_campaign and cb.campaign_npc_id = n.id
      )
      or exists (
        select 1 from public.journal_entries j
        where j.campaign_id = p_campaign and j.campaign_npc_id = n.id and j.visibility = 'party'
      )
    );
end $$;
revoke execute on function public.campaign_creature_armor(uuid) from public, anon;
grant execute on function public.campaign_creature_armor(uuid) to authenticated;
