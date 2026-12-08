<script setup lang="ts">
// "Find a creature" in the GM's Add to initiative dialog: search this campaign's index
// or the shared library (Official / Homebrew, when the site allows it) by name, pick one
// or several (from either list; a pick stays while the search changes), each with how many,
// and add them all at once: each a group of copies with its stat block, portrait and a party
// journal entry, as the NPCs page does (a library entry is first copied into the campaign).
import type { CampaignNpc, PoolNpc } from '~/types'
import { plural } from '~/utils/format'
import { statBlockSubtitle } from '~/utils/npcStatBlock'

const emit = defineEmits<{ added: [] }>()

const snackbar = useSnackbarStore()
const site = useSiteStore()
const npcs = useNpcStore()
const { campaign, campaignId } = useCampaignBoard()
const uid = useId()

type Where = 'campaign' | 'pool'
const poolOn = computed(() => site.settings.npc_pool_campaign)
const where = ref<Where>('campaign')
watch(poolOn, (on) => {
  if (!on) where.value = 'campaign'
})
const q = ref('')

// --- Campaign index (loaded once per campaign) ----------------------------------------
onMounted(async () => {
  if (npcs.campaignId === campaignId.value) return
  try {
    await npcs.fetchCampaign(campaignId.value)
  } catch (err) {
    snackbar.error(err, 'Could not load your NPCs')
  }
})

const needle = computed(() => q.value.trim().toLowerCase())
const campaignList = computed(() =>
  npcs.campaignNpcs.filter(
    (n) =>
      !needle.value ||
      n.name.toLowerCase().includes(needle.value) ||
      (n.stat_block.type ?? '').toLowerCase().includes(needle.value),
  ),
)

// --- Library (searched as the GM types) -----------------------------------------------
const pool = ref<PoolNpc[]>([])
const poolLoading = ref(false)
let poolTimer: ReturnType<typeof setTimeout> | undefined
let poolRequest = 0

async function loadPool() {
  if (where.value !== 'pool' || !campaign.value) return
  const n = ++poolRequest
  poolLoading.value = true
  try {
    const found = await npcs.searchPool({ system: campaign.value.system, q: q.value }, 30)
    if (n === poolRequest) pool.value = found
  } catch (err) {
    snackbar.error(err, 'Could not search the library')
  } finally {
    if (n === poolRequest) poolLoading.value = false
  }
}
watch(where, () => void loadPool())
watch(q, () => {
  if (where.value !== 'pool') return
  clearTimeout(poolTimer)
  poolTimer = setTimeout(() => void loadPool(), 250)
})
onBeforeUnmount(() => clearTimeout(poolTimer))

// --- Results and the pick -------------------------------------------------------------
type Item = { from: 'campaign'; npc: CampaignNpc } | { from: 'pool'; npc: PoolNpc }
const results = computed<Item[]>(() =>
  where.value === 'campaign'
    ? campaignList.value.slice(0, 30).map((npc) => ({ from: 'campaign' as const, npc }))
    : pool.value.map((npc) => ({ from: 'pool' as const, npc })),
)
/** The creatures picked, in the order they were picked, each with how many to add. */
const picks = ref<{ item: Item; count: number }[]>([])
const isPicked = (id: string) => picks.value.some((p) => p.item.npc.id === id)

function toggle(item: Item) {
  picks.value = isPicked(item.npc.id)
    ? picks.value.filter((p) => p.item.npc.id !== item.npc.id)
    : [...picks.value, { item, count: 1 }]
}

function unpick(id: string) {
  picks.value = picks.value.filter((p) => p.item.npc.id !== id)
}

const clampCount = (n: number) => Math.min(20, Math.max(1, Math.floor(n || 1)))
const total = computed(() => picks.value.reduce((sum, p) => sum + clampCount(p.count), 0))

function sub(item: Item): string {
  return [statBlockSubtitle(item.npc.stat_block), item.npc.level ? `Level ${item.npc.level}` : '']
    .filter(Boolean)
    .join(' · ')
}

const sharedRoll = ref(false)
const busy = ref(false)

async function campaignCopy(item: Item): Promise<CampaignNpc> {
  if (item.from === 'campaign') return item.npc
  const pulled = npcs.campaignNpcs.find((n) => n.pool_npc_id === item.npc.id)
  return pulled ?? (await npcs.pull(campaignId.value, item.npc))
}

/** Adds every pick in turn (one group each); what failed stays picked to try again. */
async function add() {
  if (!picks.value.length) return
  busy.value = true
  const done: string[] = []
  const notes: string[] = []
  let failed: unknown = null
  // unpick() replaces the array, so this loop keeps going over the picks as they were.
  for (const p of picks.value) {
    try {
      const npc = await campaignCopy(p.item)
      const { added, journaled, journalError } = await npcs.addToInitiative(
        npc,
        clampCount(p.count),
        sharedRoll.value,
      )
      done.push(plural(added, npc.name))
      if (journaled) notes.push('new party journal entry')
      if (journalError) notes.push(`the journal entry for ${npc.name} could not be added`)
      unpick(p.item.npc.id)
    } catch (err) {
      failed ??= err
    }
  }
  busy.value = false
  if (done.length) {
    const text = `${done.join(', ')} added to initiative${notes.length ? ` · ${[...new Set(notes)].join(' · ')}` : ''}`
    snackbar.show(text)
    sharedRoll.value = false
    emit('added')
  }
  if (failed)
    snackbar.error(
      failed,
      done.length
        ? 'Some creatures could not be added; they are still picked'
        : 'Could not add to initiative',
    )
}
</script>

<template>
  <section class="afi" :aria-labelledby="`${uid}-h`">
    <div class="afi__head">
      <h3 :id="`${uid}-h`">Find a creature</h3>
      <div v-if="poolOn" class="afi__where" role="radiogroup" aria-label="Search in">
        <button
          type="button"
          role="radio"
          :aria-checked="where === 'campaign'"
          @click="where = 'campaign'"
        >
          This campaign
        </button>
        <button type="button" role="radio" :aria-checked="where === 'pool'" @click="where = 'pool'">
          Library
        </button>
      </div>
    </div>
    <label class="sr-only" :for="`${uid}-q`">Search by name or type</label>
    <input
      :id="`${uid}-q`"
      v-model="q"
      class="input afi__q"
      type="search"
      autocomplete="off"
      :placeholder="where === 'pool' ? 'Search the library…' : 'Search this campaign’s creatures…'"
    />
    <p v-if="where === 'pool' && poolLoading && !results.length" class="afi__note" role="status">
      Searching…
    </p>
    <p v-else-if="!results.length" class="afi__note">
      {{
        where === 'pool'
          ? 'Nothing in the library matches.'
          : needle
            ? 'No creature in this campaign matches.'
            : 'This campaign has no creatures yet. Search the library, or add a custom one below.'
      }}
    </p>
    <ul
      v-else
      class="afi__list"
      role="listbox"
      aria-multiselectable="true"
      :aria-label="`Results (${results.length}); pick one or more`"
    >
      <li v-for="item in results" :key="item.npc.id">
        <button
          type="button"
          role="option"
          class="afi__item"
          :aria-selected="isPicked(item.npc.id)"
          @click="toggle(item)"
        >
          <span class="afi__check" aria-hidden="true">{{ isPicked(item.npc.id) ? '✓' : '' }}</span>
          <b>{{ item.npc.name }}</b>
          <span>{{ sub(item) }}</span>
        </button>
      </li>
    </ul>
    <div v-if="picks.length" class="afi__picked" :aria-labelledby="`${uid}-p`" role="group">
      <h4 :id="`${uid}-p`" class="afi__lbl">Picked</h4>
      <ul class="afi__rows">
        <li v-for="p in picks" :key="p.item.npc.id" class="afi__row">
          <span class="afi__name">{{ p.item.npc.name }}</span>
          <label class="sr-only" :for="`${uid}-n-${p.item.npc.id}`"
            >How many {{ p.item.npc.name }}</label
          >
          <input
            :id="`${uid}-n-${p.item.npc.id}`"
            v-model.number="p.count"
            class="input afi__n"
            type="number"
            min="1"
            max="20"
          />
          <button
            type="button"
            class="btn btn--ghost btn--sm btn--icon"
            :aria-label="`Remove ${p.item.npc.name}`"
            @click="unpick(p.item.npc.id)"
          >
            ×
          </button>
        </li>
      </ul>
      <div class="afi__add">
        <label class="afi__shared">
          <input v-model="sharedRoll" type="checkbox" />
          One initiative roll per creature kind
        </label>
        <button type="button" class="btn btn--sm afi__go" :disabled="busy" @click="add">
          Add
          {{ picks.length === 1 && total === 1 ? picks[0]!.item.npc.name : `${total} creatures` }}
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped lang="scss">
.afi {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.afi__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;

  h3 {
    margin: 0;
    font-family: var(--font-heading);
    font-size: 15px;
  }
}

.afi__where {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border-radius: 999px;
  background: var(--inset);

  button {
    min-height: 28px;
    padding: 0 10px;
    border: 0;
    border-radius: 999px;
    background: none;
    font-size: 12px;
    font-weight: 600;
    color: var(--page-muted);
    cursor: pointer;

    &[aria-checked='true'] {
      background: color-mix(in srgb, var(--accent) 24%, transparent);
      color: var(--page-text);
    }

    &:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 1px;
    }
  }
}

.afi__note {
  margin: 0;
  font-size: 13px;
  color: var(--page-muted);
}

.afi__list {
  list-style: none;
  margin: 0;
  padding: 2px;
  max-height: 220px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

.afi__item {
  width: 100%;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  min-height: 36px;
  padding: 6px 10px;
  border: 1px solid var(--line);
  border-radius: min(var(--radius-control), 10px);
  background: var(--field);
  color: var(--page-text);
  text-align: left;
  cursor: pointer;

  b {
    flex: 1 1 auto;
    min-width: 0;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  span {
    flex: none;
    max-width: 60%;
    font-size: 12px;
    color: var(--page-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  &:hover {
    border-color: var(--line-strong);
  }

  &[aria-selected='true'] {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 14%, var(--field));
  }

  &:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
}

.afi__picked {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--line);

  h4 {
    margin: 0;
    font-weight: 600;
  }
}

.afi__rows {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.afi__row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.afi__name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
}

.afi__check {
  flex: none;
  width: 14px;
  color: var(--accent);
  font-weight: 700;
}

.afi__add {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.afi__lbl,
.afi__shared {
  font-size: 13px;
  color: var(--page-soft);
}

.afi__shared {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.afi__n {
  width: 72px;
  min-height: 36px;
  padding: 4px 8px;
}

.afi__go {
  margin-left: auto;
}
</style>
