-- Players see a Nimble creature's Armor (None / Medium / Heavy): it decides how their damage
-- lands (Core p. 14), so it's table knowledge rather than a GM secret. Campaign NPCs stay
-- GM-only (RLS); this returns only each one's "Armor" line from the stat block's top lines,
-- and only in Nimble campaigns (a 5e or PF2e AC stays with the GM).
create or replace function public.campaign_creature_armor(p_campaign uuid)
returns table (campaign_npc_id uuid, armor text)
language plpgsql stable security definer set search_path = '' as $$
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
  where n.campaign_id = p_campaign and coalesce(a.armor, '') <> '';
end $$;
revoke execute on function public.campaign_creature_armor(uuid) from public, anon;
grant execute on function public.campaign_creature_armor(uuid) to authenticated;
