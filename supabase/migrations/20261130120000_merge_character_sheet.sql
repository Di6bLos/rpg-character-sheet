-- The sheet editor's last-chance save as the page closes (composables/useSheetEditor.ts) goes out
-- as a `keepalive` fetch, which browsers cap at 64 KiB. A levelled sheet is bigger than that
-- (5e `levelHistory` alone passes 100 KiB by level 10), so the editor sends only the top-level
-- sheet keys that changed since its last save: `p_set` is merged over the sheet and `p_drop`
-- removes keys the draft no longer has. Security invoker, so `characters_update` RLS applies.

create or replace function public.merge_character_sheet(p_id uuid, p_set jsonb, p_drop text[])
returns void
language sql security invoker set search_path = '' as $$
  update public.characters
  set sheet = (sheet || p_set) - p_drop
  where id = p_id
$$;

revoke execute on function public.merge_character_sheet(uuid, jsonb, text[]) from public, anon;
grant execute on function public.merge_character_sheet(uuid, jsonb, text[]) to authenticated;
