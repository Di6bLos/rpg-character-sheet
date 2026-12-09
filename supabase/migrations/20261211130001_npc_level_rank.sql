-- A number to sort the NPC pool by level or Challenge Rating: the pool stores the level as text
-- ("1/4", "-1", "12"), which sorts as words. Fractions become decimals; any other text (or none)
-- is null and sorts last.
alter table public.npcs
  add column level_rank numeric generated always as (
    case
      when btrim(level) ~ '^-?[0-9]+(\.[0-9]+)?$' then btrim(level)::numeric
      when btrim(level) ~ '^[0-9]+/[1-9][0-9]*$'
        then split_part(btrim(level), '/', 1)::numeric / split_part(btrim(level), '/', 2)::numeric
    end
  ) stored;

create index npcs_system_level_idx on public.npcs (system, level_rank, name);
