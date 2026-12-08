-- A player may leave the GM's encounter and come back: their hero's row stays on the
-- tracker as it was (initiative, place in the order, actions, conditions, HP) with `away`
-- set, which turns go past (and its summons with it, by `summon_key`, on the client); coming
-- back clears it, so the hero takes up the same place and state. Only the player moves their
-- own hero, through `set_my_away`, as `set_my_initiative` does; the GM can still remove the
-- row. Every combatant change touches the encounter row (`combatants_touch_encounter`), so
-- every screen sees it live.
alter table public.combatants
  add column away boolean not null default false;

create or replace function public.set_my_away(
  p_campaign uuid,
  p_character uuid,
  p_away boolean
)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  moved integer;
begin
  if not exists (
    select 1
    from public.campaign_members m
    join public.characters c on c.id = m.character_id
    where m.campaign_id = p_campaign
      and m.user_id = (select auth.uid())
      and m.character_id = p_character
      and c.user_id = (select auth.uid())
  ) then
    raise exception 'Not your hero in this campaign';
  end if;
  update public.combatants
  set away = p_away
  where campaign_id = p_campaign and kind = 'pc' and character_id = p_character
    and away is distinct from p_away;
  get diagnostics moved = row_count;
  return moved;
end $$;
revoke execute on function public.set_my_away(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_my_away(uuid, uuid, boolean) to authenticated;

-- The board's turn order read for players, now with `away`.
drop function public.campaign_initiative(uuid);
create function public.campaign_initiative(p_campaign uuid)
returns table (
  id uuid,
  name text,
  kind text,
  initiative integer,
  character_id uuid,
  campaign_npc_id uuid,
  portrait_path text,
  group_label text,
  hp integer,
  hp_max integer,
  ac integer,
  hp_band text,
  summon_key text,
  conditions text[],
  actions_max smallint,
  actions_used smallint,
  initiative_rolled boolean,
  away boolean
)
language plpgsql stable security definer set search_path = '' as $$
declare
  gm boolean := private.is_campaign_gm(p_campaign);
begin
  if not private.is_campaign_member(p_campaign) then
    raise exception 'Not a member of this campaign';
  end if;
  return query
  select
    c.id, c.name, c.kind, c.initiative, c.character_id, c.campaign_npc_id,
    c.portrait_path, c.group_label,
    case when gm then c.hp end,
    case when gm then c.hp_max end,
    case when gm then c.ac end,
    case
      when c.kind = 'pc' or c.hp_max <= 0 then null
      when c.hp <= 0 then 'Down'
      when not gm then null
      when c.hp * 2 <= c.hp_max then 'Bloodied'
      when c.hp < c.hp_max then 'Hurt'
      else 'Unhurt'
    end,
    c.summon_key,
    c.conditions,
    case when gm then c.actions_max end,
    case when gm then c.actions_used end,
    c.initiative_rolled,
    c.away
  from public.combatants c
  where c.campaign_id = p_campaign
  -- The client sorts by the campaign's mode (`sortOrder`); this is the tiebreak it keeps.
  order by c.initiative desc, c.created_at, c.name collate "C", c.id::text collate "C";
end $$;
revoke execute on function public.campaign_initiative(uuid) from public, anon;
grant execute on function public.campaign_initiative(uuid) to authenticated;
