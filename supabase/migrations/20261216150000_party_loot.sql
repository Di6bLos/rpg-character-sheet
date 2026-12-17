-- Party loot (Journal → Loot): anyone at the table drops coins and items into a split, which
-- shares them evenly among the seated heroes they pick; what doesn't divide goes to the
-- party stash, which can be split later.
--
-- Sheets don't reload from the database while open, so nobody writes another hero's sheet:
-- each hero's share waits in `hero_loot` until the owner's sheet (or board) picks it up,
-- adds it with its own system's rules and marks it delivered. Rows stay as the history.

-- 1. The stash: one row per campaign, changed only through the RPCs below.
create table public.party_stash (
  campaign_id uuid primary key references public.campaigns (id) on delete cascade,
  coins jsonb not null default '{}'::jsonb,
  -- [{ name, count, item }]: `item` is the InventoryItem template a catalog pick made.
  items jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.party_stash enable row level security;
create policy party_stash_select on public.party_stash for select to authenticated
  using ((select private.is_campaign_member(campaign_id)));

-- 2. Each hero's share of a split.
create table public.hero_loot (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  share_id uuid not null,
  label text not null default '' check (char_length(label) <= 80),
  coins jsonb not null default '{}'::jsonb,
  items jsonb not null default '[]'::jsonb,
  created_by uuid default auth.uid(),
  -- Who split it: "GM", the sender's seated hero, or their display name.
  from_name text not null default '' check (char_length(from_name) <= 80),
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);
create index hero_loot_character_idx on public.hero_loot (character_id) where delivered_at is null;
create index hero_loot_campaign_idx on public.hero_loot (campaign_id, created_at desc);
alter table public.hero_loot enable row level security;

-- Everyone at the table reads the history.
create policy hero_loot_select on public.hero_loot for select to authenticated
  using ((select private.is_campaign_member(campaign_id)));
-- Only the hero's owner marks their share delivered, and only that column.
create policy hero_loot_deliver on public.hero_loot for update to authenticated
  using (
    exists (
      select 1 from public.characters c
      where c.id = hero_loot.character_id and c.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.characters c
      where c.id = hero_loot.character_id and c.user_id = (select auth.uid())
    )
  );
revoke insert, update, delete on public.hero_loot from authenticated, anon;
grant update (delivered_at) on public.hero_loot to authenticated;
revoke insert, update, delete on public.party_stash from authenticated, anon;

-- 3. Coin and item arithmetic on the jsonb shapes. A negative result raises.
create function private.loot_coins_add(a jsonb, b jsonb, sgn integer)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  k text;
  out jsonb := '{}'::jsonb;
  n bigint;
begin
  for k in
    select distinct key from (
      select jsonb_object_keys(coalesce(a, '{}'::jsonb)) as key
      union all select jsonb_object_keys(coalesce(b, '{}'::jsonb))
    ) keys
  loop
    if k not in ('pp', 'gp', 'ep', 'sp', 'cp') then
      raise exception 'Unknown coin %', k;
    end if;
    n := coalesce((a ->> k)::bigint, 0) + sgn * coalesce((b ->> k)::bigint, 0);
    if n < 0 then
      raise exception 'Not enough % in the stash', k;
    end if;
    if n > 0 then
      out := out || jsonb_build_object(k, n);
    end if;
  end loop;
  return out;
end $$;

create function private.loot_items_add(a jsonb, b jsonb, sgn integer)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  out jsonb := coalesce(a, '[]'::jsonb);
  it jsonb;
  i integer;
  found boolean;
  n integer;
begin
  for it in select value from jsonb_array_elements(coalesce(b, '[]'::jsonb)) loop
    if coalesce((it ->> 'count')::integer, 0) <= 0 then continue; end if;
    found := false;
    for i in 0 .. jsonb_array_length(out) - 1 loop
      if lower(out -> i ->> 'name') = lower(it ->> 'name') then
        n := (out -> i ->> 'count')::integer + sgn * (it ->> 'count')::integer;
        if n < 0 then
          raise exception 'Not enough % in the stash', it ->> 'name';
        end if;
        out := jsonb_set(out, array[i::text, 'count'], to_jsonb(n));
        found := true;
        exit;
      end if;
    end loop;
    if not found then
      if sgn < 0 then
        raise exception 'No % in the stash', it ->> 'name';
      end if;
      out := out || jsonb_build_array(it);
    end if;
  end loop;
  -- Spent stacks leave the stash.
  return coalesce(
    (select jsonb_agg(x) from jsonb_array_elements(out) x where (x ->> 'count')::integer > 0),
    '[]'::jsonb
  );
end $$;

-- Checks a coins object and an items array a client sent.
create function private.loot_check(coins jsonb, items jsonb)
returns void language plpgsql immutable set search_path = '' as $$
declare
  it jsonb;
begin
  if jsonb_typeof(coalesce(coins, '{}'::jsonb)) <> 'object' then
    raise exception 'Coins must be an object';
  end if;
  if exists (
    select 1 from jsonb_each_text(coalesce(coins, '{}'::jsonb)) c
    where c.key not in ('pp', 'gp', 'ep', 'sp', 'cp')
      or c.value !~ '^\d{1,8}$'
  ) then
    raise exception 'Coins must be whole numbers';
  end if;
  if jsonb_typeof(coalesce(items, '[]'::jsonb)) <> 'array'
    or jsonb_array_length(coalesce(items, '[]'::jsonb)) > 60 then
    raise exception 'Too many items';
  end if;
  for it in select value from jsonb_array_elements(coalesce(items, '[]'::jsonb)) loop
    if char_length(coalesce(it ->> 'name', '')) not between 1 and 120
      or coalesce(it ->> 'count', '') !~ '^\d{1,4}$' then
      raise exception 'Each item needs a name and a count';
    end if;
  end loop;
end $$;

-- What a sheet's coins are worth in copper (1 pp = 10 gp, 1 gp = 2 ep = 10 sp = 100 cp).
create function private.loot_wealth(coins jsonb)
returns bigint language sql immutable set search_path = '' as $$
  select coalesce((coins ->> 'pp')::numeric, 0)::bigint * 1000
    + coalesce((coins ->> 'gp')::numeric, 0)::bigint * 100
    + coalesce((coins ->> 'ep')::numeric, 0)::bigint * 50
    + coalesce((coins ->> 'sp')::numeric, 0)::bigint * 10
    + coalesce((coins ->> 'cp')::numeric, 0)::bigint
$$;

create function private.loot_from_name(cid uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when private.is_campaign_gm(cid) then 'GM'
    else coalesce(
      (
        select c.name from public.campaign_members m
        join public.characters c on c.id = m.character_id
        where m.campaign_id = cid and m.user_id = (select auth.uid())
      ),
      (select p.display_name from public.profiles p where p.id = (select auth.uid())),
      ''
    )
  end
$$;

-- 4. Splits loot. `p_shares` is [{ character_id, coins, items }], one per hero; `p_stash_add`
-- ({ coins, items }) is what didn't divide and goes to the stash; `p_stash_take` is what a
-- split of the stash takes out of it (it fails if the stash no longer holds it, so two people
-- splitting the same stash can't both spend it). `p_spare_cp` is the copper that wouldn't
-- divide (fewer than the heroes): 1 cp each goes to the heroes whose saved sheets hold the
-- fewest coins. A share that ends up empty isn't written. Returns the split's id.
create function public.share_loot(
  p_campaign uuid,
  p_label text,
  p_shares jsonb,
  p_stash_add jsonb default null,
  p_stash_take jsonb default null,
  p_spare_cp integer default 0
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  share uuid := gen_random_uuid();
  s jsonb;
  who text;
  st public.party_stash;
  lucky uuid[];
  c jsonb;
begin
  if not private.is_campaign_member(p_campaign) then
    raise exception 'Not a member of this campaign';
  end if;
  if coalesce(p_spare_cp, 0) < 0 or coalesce(p_spare_cp, 0) > greatest(jsonb_array_length(p_shares) - 1, 0) then
    raise exception 'Spare copper must be fewer than the heroes';
  end if;
  if jsonb_typeof(p_shares) <> 'array' or jsonb_array_length(p_shares) > 20 then
    raise exception 'Shares must be a list of at most 20 heroes';
  end if;
  if char_length(coalesce(p_label, '')) > 80 then
    raise exception 'The label is too long';
  end if;
  who := private.loot_from_name(p_campaign);
  lucky := array(
    select (x ->> 'character_id')::uuid
    from jsonb_array_elements(p_shares) x
    join public.characters ch on ch.id = (x ->> 'character_id')::uuid
    order by private.loot_wealth(ch.sheet -> 'coins'), random()
    limit coalesce(p_spare_cp, 0)
  );

  for s in select value from jsonb_array_elements(p_shares) loop
    perform private.loot_check(s -> 'coins', s -> 'items');
    if not exists (
      select 1 from public.campaign_members m
      where m.campaign_id = p_campaign and m.character_id = (s ->> 'character_id')::uuid
    ) then
      raise exception 'That hero is not seated in this campaign';
    end if;
    c := private.loot_coins_add(s -> 'coins', '{}'::jsonb, 1);
    if (s ->> 'character_id')::uuid = any (lucky) then
      c := private.loot_coins_add(c, '{"cp": 1}'::jsonb, 1);
    end if;
    if c = '{}'::jsonb and jsonb_array_length(coalesce(s -> 'items', '[]'::jsonb)) = 0 then
      continue;
    end if;
    insert into public.hero_loot (campaign_id, character_id, share_id, label, coins, items, from_name)
    values (
      p_campaign,
      (s ->> 'character_id')::uuid,
      share,
      coalesce(p_label, ''),
      c,
      coalesce(s -> 'items', '[]'::jsonb),
      who
    );
  end loop;

  if p_stash_add is not null or p_stash_take is not null then
    perform private.loot_check(p_stash_add -> 'coins', p_stash_add -> 'items');
    perform private.loot_check(p_stash_take -> 'coins', p_stash_take -> 'items');
    insert into public.party_stash (campaign_id) values (p_campaign) on conflict do nothing;
    select * into st from public.party_stash where campaign_id = p_campaign for update;
    update public.party_stash set
      coins = private.loot_coins_add(
        private.loot_coins_add(st.coins, p_stash_take -> 'coins', -1),
        p_stash_add -> 'coins', 1),
      items = private.loot_items_add(
        private.loot_items_add(st.items, p_stash_take -> 'items', -1),
        p_stash_add -> 'items', 1),
      updated_at = now()
    where campaign_id = p_campaign;
  end if;
  return share;
end $$;

-- Puts loot in the stash without splitting it (anyone at the table), or takes it out (the
-- GM and assistants, to correct it).
create function public.stash_change(p_campaign uuid, p_coins jsonb, p_items jsonb, p_take boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  st public.party_stash;
  sgn integer := case when p_take then -1 else 1 end;
begin
  if not private.is_campaign_member(p_campaign) then
    raise exception 'Not a member of this campaign';
  end if;
  if p_take and not private.can_assist_campaign(p_campaign) then
    raise exception 'Only the GM can take from the stash';
  end if;
  perform private.loot_check(p_coins, p_items);
  insert into public.party_stash (campaign_id) values (p_campaign) on conflict do nothing;
  select * into st from public.party_stash where campaign_id = p_campaign for update;
  update public.party_stash set
    coins = private.loot_coins_add(st.coins, p_coins, sgn),
    items = private.loot_items_add(st.items, p_items, sgn),
    updated_at = now()
  where campaign_id = p_campaign;
end $$;

revoke all on function public.share_loot(uuid, text, jsonb, jsonb, jsonb, integer) from public, anon;
grant execute on function public.share_loot(uuid, text, jsonb, jsonb, jsonb, integer) to authenticated;
revoke all on function public.stash_change(uuid, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.stash_change(uuid, jsonb, jsonb, boolean) to authenticated;
revoke all on function private.loot_from_name(uuid) from public;
grant execute on function private.loot_from_name(uuid) to authenticated;

alter publication supabase_realtime add table public.hero_loot;
alter publication supabase_realtime add table public.party_stash;
