-- Spells cast on allies: a hero's buff or healing spell can reach another hero seated in
-- the same campaign, through the same hand-offs the GM and Help use (the target's own sheet
-- applies the row and deletes it; nobody writes another player's sheet).
--
-- 1. hero_effects carries an ally buff as "ally:<system>:<effect>" with an optional
--    "#<value>" (a 5e effect key, a PF2e given effect's name such as "Heroism#2", a Nimble
--    spell status such as "Warded"). The target's sheet checks the name against its own
--    system's list before adding it.
alter table public.hero_effects drop constraint if exists hero_effects_effect_check;
alter table public.hero_effects add constraint hero_effects_effect_check
  check (
    effect = 'Helped'
    or effect ~ '^Bardic Inspiration d(6|8|10|12)( Valor)?$'
    or effect ~ '^ally:(nimble|dnd5e|pf2e):[A-Za-z0-9 ()''’+-]{1,60}(#[0-9]{1,2})?$'
  );

-- 2. hero_hp_changes: any seated member may send healing (never damage) to a hero seated in
--    the same campaign; the GM's own policy is unchanged. `from_name` says who it came from
--    ("Brother Tom: healed 7"), set on the server from the sender's seated hero, and left
--    empty for the GM's changes (their line reads "GM: …").
alter table public.hero_hp_changes
  add column if not exists from_name text not null default ''
    check (char_length(from_name) <= 80);

create policy hero_hp_changes_ally_heal on public.hero_hp_changes for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and amount > 0
    and not crit
    and damage_type is null
    and not coalesce(spell, false)
    and not coalesce(shield_block, false)
    and (select private.is_campaign_member(campaign_id))
    and exists (
      select 1 from public.campaign_members m
      where m.campaign_id = hero_hp_changes.campaign_id
        and m.character_id = hero_hp_changes.character_id
    )
  );

create or replace function private.hero_hp_changes_from_name()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select private.is_campaign_gm(new.campaign_id)) then
    new.from_name := '';
  else
    new.from_name := coalesce(
      (
        select c.name
        from public.campaign_members m
        join public.characters c on c.id = m.character_id
        where m.campaign_id = new.campaign_id and m.user_id = (select auth.uid())
      ),
      (select p.display_name from public.profiles p where p.id = (select auth.uid())),
      ''
    );
  end if;
  return new;
end $$;
drop trigger if exists hero_hp_changes_from_name on public.hero_hp_changes;
create trigger hero_hp_changes_from_name
  before insert on public.hero_hp_changes
  for each row execute function private.hero_hp_changes_from_name();
