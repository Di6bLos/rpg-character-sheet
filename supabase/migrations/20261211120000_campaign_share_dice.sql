-- Shared table dice: the GM's switch for showing players' rolls on every board in the
-- campaign. On by default so current tables keep sharing; campaigns_update already limits
-- the change to the GM.
alter table public.campaigns add column share_dice boolean not null default true;
