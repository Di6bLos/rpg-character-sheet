-- The colour of Nimble's Primary Die in the dice tray; null is the colour across from the dice.
alter table public.profiles
  add column primary_dice_color text check (primary_dice_color ~ '^#[0-9A-Fa-f]{6}$');
grant update (primary_dice_color) on public.profiles to authenticated;
