-- Airshift (Zephyr, Heroes p. 70): "You cannot be Grappled while conscious." The GM's
-- gm_set_hero_condition refuses Grappled on a conscious Nimble hero with Airshift, so the saved
-- sheet never holds it. At 0 HP it applies as before. Rewritten from the live definition so
-- earlier edits to its body are kept.
do $$
declare
  f oid := 'public.gm_set_hero_condition(uuid, uuid, text, boolean, text)'::regprocedure;
  def text := pg_get_functiondef(f);
  anchor text := E'raise exception ''Unknown condition end'';\n  end if;\n';
begin
  if position(anchor in def) = 0 then
    raise exception 'gm_set_hero_condition: no condition end check to add Airshift after';
  end if;
  execute replace(
    def,
    anchor,
    anchor || $add$
  if p_add and cond = 'Grappled' and exists (
    select 1 from public.characters c
    where c.id = p_character
      and c.system = 'nimble'
      and coalesce((c.sheet ->> 'hp')::numeric, 0) > 0
      and jsonb_typeof(c.sheet -> 'abilities') = 'array'
      and exists (
        select 1 from jsonb_array_elements(c.sheet -> 'abilities') a
        where a ->> 'name' = 'Airshift' or a ->> 'name' like 'Airshift (%'
      )
  ) then
    raise exception 'Airshift: this hero can''t be Grappled while conscious';
  end if;
$add$
  );
end $$;
