-- Warding Bond's other half (Core p. 50: the ward takes half of an attack's damage, the warder
-- is attacked for the other half). The ward's own sheet sends that half to the warder through
-- hero_hp_changes, which the warder's sheet applies and deletes like the GM's changes.
--
-- 1. hero_effects records the giver's seated hero (`from_character`, set on the server like
--    `from_name`), so a Warded hero knows who their warder is.
alter table public.hero_effects
  add column if not exists from_character uuid references public.characters (id) on delete set null;

create or replace function private.hero_effects_from_name()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  seated uuid;
  seated_name text;
begin
  select c.id, c.name into seated, seated_name
  from public.campaign_members m
  join public.characters c on c.id = m.character_id
  where m.campaign_id = new.campaign_id and m.user_id = (select auth.uid());
  new.from_character := seated;
  new.from_name := coalesce(
    seated_name,
    (select p.display_name from public.profiles p where p.id = (select auth.uid())),
    ''
  );
  return new;
end $$;

-- 2. hero_hp_changes: a `ward` row is a warder's share. Any member seated with a hero may send
--    one, as damage only (no crit or PF2e typing), at most 500 (half the GM's 999 cap), to a
--    hero seated in the same campaign other than their own. `from_name` (the trigger from
--    20261207120000) names the ward.
alter table public.hero_hp_changes
  add column if not exists ward boolean not null default false;

drop policy if exists hero_hp_changes_ward_share on public.hero_hp_changes;
create policy hero_hp_changes_ward_share on public.hero_hp_changes for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and ward
    and amount < 0
    and amount >= -500
    and not crit
    and damage_type is null
    and not coalesce(spell, false)
    and not coalesce(shield_block, false)
    and (select private.is_campaign_member(campaign_id))
    and exists (
      select 1 from public.campaign_members m
      where m.campaign_id = hero_hp_changes.campaign_id
        and m.user_id = (select auth.uid())
        and m.character_id is not null
        and m.character_id <> hero_hp_changes.character_id
    )
    and exists (
      select 1 from public.campaign_members m
      where m.campaign_id = hero_hp_changes.campaign_id
        and m.character_id = hero_hp_changes.character_id
    )
  );
