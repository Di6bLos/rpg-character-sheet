-- Players may keep up to 20 characters (was 5).
create or replace function private.enforce_character_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.characters c where c.user_id = new.user_id) >= 20 then
    raise exception 'Character limit reached (20 per player)' using errcode = 'P0001';
  end if;
  return new;
end $$;
