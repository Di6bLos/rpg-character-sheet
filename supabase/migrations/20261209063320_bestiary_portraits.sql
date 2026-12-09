-- Painted portraits for the official Nimble GM's Guide monsters. The images are the app's own
-- static files (`public/monsters/<slug>.webp`, made by `npm run monsters:portraits`), so
-- `image_path` holds a site path starting with "/" (the client serves those as they are,
-- `npcImageUrl`) instead of a path in the npc-images bucket.
--
-- Each copy only gets a portrait where it has no image yet, so an image a GM or staff member
-- chose is kept. Later seeds (`npm run seed:bestiary`) write `image_path` themselves.

-- The shared pool's official rows (slug `nimble-gmg-<file>`). Every GM's Guide monster has a
-- portrait as of this migration.
update public.npcs
set image_path = '/monsters/' || substr(slug, length('nimble-gmg-') + 1) || '.webp',
    updated_at = now()
where slug like 'nimble-gmg-%'
  and source = 'official'
  and image_path is null;

-- Campaigns' copies of them.
update public.campaign_npcs c
set image_path = n.image_path,
    updated_at = now()
from public.npcs n
where c.pool_npc_id = n.id
  and c.image_path is null
  and n.image_path like '/monsters/%';

-- Creatures already in initiative, whose token copies the image when added.
update public.combatants cb
set portrait_path = c.image_path
from public.campaign_npcs c
where cb.campaign_npc_id = c.id
  and cb.portrait_path is null
  and c.image_path like '/monsters/%';

-- The party's journal entries for them (bestiary and NPC pages show the image).
update public.journal_entries j
set image_path = c.image_path
from public.campaign_npcs c
where j.campaign_npc_id = c.id
  and j.image_path is null
  and c.image_path like '/monsters/%';
