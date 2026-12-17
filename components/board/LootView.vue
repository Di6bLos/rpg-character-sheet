<script setup lang="ts">
// Journal → Loot: the party stash, a form that splits coins and items evenly among the seated
// heroes picked (coins as close as they go, the copper left over to the stash; items that
// don't divide ask who gets the extras, `BoardLootExtras`), and the history of splits with
// whether each share has reached its hero's sheet (useHeroLoot delivers them).
import type { LootItem } from '~/types'
import type { Loot, LootPot, LootShare } from '~/composables/useLoot'
import type { LootExtraRow } from '~/components/board/LootExtras.vue'
import {
  COIN_DENOMS,
  type CoinKey,
  type Coins,
  coinsLabel,
  noCoins,
  splitCoins,
  splitItems,
} from '~/utils/coins'
import { lootLine } from '~/utils/heroLoot'
import { type LootCatalogEntry, lootCatalog } from '~/utils/lootCatalog'
import { stamp } from '~/utils/format'

const props = defineProps<{ loot: Loot }>()

const snackbar = useSnackbarStore()
const { campaign, canAssist, roster } = useCampaignBoard()
const chat = useBoardChat()

const system = computed(() => campaign.value?.system ?? 'nimble')
const denoms = computed(() => COIN_DENOMS[system.value])

const heroes = computed(() =>
  roster.value
    .filter((r) => r.character_id)
    .map((r) => ({ id: r.character_id!, name: r.character_name ?? r.display_name })),
)
const heroName = (id: string) => heroes.value.find((h) => h.id === id)?.name ?? 'A hero'

// --- Catalog ---------------------------------------------------------------------
const catalog = shallowRef<LootCatalogEntry[]>([])
const uid = useId()
watch(
  system,
  async (s) => {
    catalog.value = []
    try {
      catalog.value = await lootCatalog(s)
    } catch {
      // Names stay hand-written until the data loads.
    }
  },
  { immediate: true },
)
const byName = computed(() => new Map(catalog.value.map((e) => [e.name.toLowerCase(), e])))

// --- The form ----------------------------------------------------------------------
interface Row {
  key: number
  name: string
  count: number
}
let nextKey = 1
const label = ref('')
const coins = ref<Partial<Record<CoinKey, number>>>({})
const rows = ref<Row[]>([{ key: nextKey++, name: '', count: 1 }])
const picked = ref<string[]>([])
/** The form holds the stash's contents: splitting it takes them out of the stash. */
const fromStash = ref(false)

watch(
  heroes,
  (list, old) => {
    const known = new Set((old ?? []).map((h) => h.id))
    // New heroes start ticked; heroes who left drop out.
    picked.value = [
      ...picked.value.filter((id) => list.some((h) => h.id === id)),
      ...list.filter((h) => !known.has(h.id) && !picked.value.includes(h.id)).map((h) => h.id),
    ]
  },
  { immediate: true },
)

function addRow() {
  rows.value.push({ key: nextKey++, name: '', count: 1 })
}
function removeRow(key: number) {
  rows.value = rows.value.filter((r) => r.key !== key)
  if (!rows.value.length) addRow()
}
function reset() {
  label.value = ''
  coins.value = {}
  rows.value = [{ key: nextKey++, name: '', count: 1 }]
  fromStash.value = false
}

const potCoins = computed<Coins>(() => {
  const out: Coins = {}
  for (const d of denoms.value) {
    const n = Math.max(0, Math.floor(Number(coins.value[d.key]) || 0))
    if (n) out[d.key] = n
  }
  return out
})
const potItems = computed<LootItem[]>(() => {
  const merged = new Map<string, LootItem>()
  for (const r of rows.value) {
    const name = r.name.trim()
    const count = Math.max(0, Math.floor(Number(r.count) || 0))
    if (!name || !count) continue
    const k = name.toLowerCase()
    const known = merged.get(k)
    if (known) {
      known.count += count
      continue
    }
    const hit = byName.value.get(k)
    merged.set(k, hit ? { name: hit.name, count, item: hit.item() } : { name, count })
  }
  return [...merged.values()]
})
const potEmpty = computed(() => noCoins(potCoins.value) && !potItems.value.length)

const n = computed(() => picked.value.length)
const coinSplit = computed(() => splitCoins(potCoins.value, n.value, system.value))
const itemSplits = computed(() =>
  potItems.value.map((it) => ({ it, ...splitItems(it.count, n.value) })),
)
const preview = computed(() => {
  if (!n.value) return ''
  const each = lootLine(system.value, {
    coins: coinSplit.value.each,
    items: itemSplits.value.filter((s) => s.each).map((s) => ({ ...s.it, count: s.each })),
  })
  const extras = itemSplits.value.filter((s) => s.extra)
  const parts = [`Each of ${n.value}: ${each}`]
  if (extras.length)
    parts.push(`left over: ${extras.map((s) => `${s.extra} × ${s.it.name}`).join(', ')}`)
  const spare = coinSplit.value.leftover.cp ?? 0
  if (spare)
    parts.push(
      `${spare} cp more to the ${spare === 1 ? 'hero' : `${spare} heroes`} with the fewest coins`,
    )
  return parts.join(' · ')
})

// --- Splitting -----------------------------------------------------------------------
const extrasOpen = ref(false)
const extraRows = computed<LootExtraRow[]>(() =>
  itemSplits.value
    .filter((s) => s.extra)
    .map((s) => ({ key: s.it.name.toLowerCase(), name: s.it.name, each: s.each, extra: s.extra })),
)
const pickedHeroes = computed(() => heroes.value.filter((h) => picked.value.includes(h.id)))

function split() {
  if (potEmpty.value || !n.value) return
  if (extraRows.value.length) extrasOpen.value = true
  else void send({})
}

async function send(extraPicks: Record<string, string[]>) {
  const stashItems: LootItem[] = []
  const shares: LootShare[] = picked.value.map((id) => ({
    character_id: id,
    coins: coinSplit.value.each,
    items: [],
  }))
  for (const s of itemSplits.value) {
    const lucky = extraPicks[s.it.name.toLowerCase()] ?? []
    for (const share of shares) {
      const count = s.each + (lucky.includes(share.character_id) ? 1 : 0)
      if (count) share.items.push({ ...s.it, count })
    }
    const left = s.extra - lucky.length
    if (left > 0) stashItems.push({ ...s.it, count: left })
  }
  const toStash: LootPot | null = stashItems.length ? { coins: {}, items: stashItems } : null
  // Copper that won't divide goes 1 cp each to the heroes with the fewest coins; the server
  // reads their saved sheets to find them.
  const spareCp = coinSplit.value.leftover.cp ?? 0
  const take: LootPot | null = fromStash.value
    ? { coins: potCoins.value, items: potItems.value }
    : null
  const title = label.value.trim()
  try {
    await props.loot.share(title, shares, toStash, take, spareCp)
    extrasOpen.value = false
    announce(title, shares, toStash, spareCp)
    snackbar.show(`Split among ${shares.length} heroes.`)
    reset()
  } catch (err) {
    snackbar.error(err, 'Could not split the loot')
  }
}

function announce(title: string, shares: LootShare[], toStash: LootPot | null, spareCp: number) {
  const named = title ? `“${title}”` : 'loot'
  const lines = shares.map((s) => `${heroName(s.character_id)}: ${lootLine(system.value, s)}`)
  const spare = spareCp ? ` ${spareCp} cp more to whoever has the fewest coins.` : ''
  const stash = toStash ? ` Stash: +${lootLine(system.value, toStash)}.` : ''
  void chat.send(`Split ${named}. ${lines.join('; ')}.${spare}${stash}`, 'party', 'chat')
}

async function putInStash() {
  if (potEmpty.value || fromStash.value) return
  try {
    await props.loot.changeStash({ coins: potCoins.value, items: potItems.value }, false)
    snackbar.show('Put in the party stash.')
    reset()
  } catch (err) {
    snackbar.error(err, 'Could not update the stash')
  }
}

// --- The stash -----------------------------------------------------------------------
const stash = computed(() => props.loot.stash.value)
const stashEmpty = computed(
  () => !stash.value || (noCoins(stash.value.coins) && !stash.value.items.length),
)

/** Fills the form with the whole stash, to split it. */
function splitStash() {
  const s = stash.value
  if (!s) return
  coins.value = { ...s.coins }
  rows.value = s.items.map((it) => ({ key: nextKey++, name: it.name, count: it.count }))
  if (!rows.value.length) addRow()
  label.value = label.value || 'Party stash'
  fromStash.value = true
  nextTick(() => document.getElementById(`${uid}-label`)?.focus())
}

async function takeFromStash(pot: LootPot, what: string) {
  try {
    await props.loot.changeStash(pot, true)
    snackbar.show(`Took ${what} out of the stash.`)
  } catch (err) {
    snackbar.error(err, 'Could not update the stash')
  }
}

const statusOf = (rows: { delivered_at: string | null }[]) => {
  const left = rows.filter((r) => !r.delivered_at).length
  return left ? `${left} waiting` : 'Delivered'
}
const totalStashCoins = computed<Coins>(() => stash.value?.coins ?? {})
</script>

<template>
  <div class="loot">
    <section class="panel loot__stash" aria-labelledby="loot-stash-h">
      <div class="row loot__stash-head">
        <h3 id="loot-stash-h" class="grow">Party stash</h3>
        <button
          type="button"
          class="btn btn--sm"
          :disabled="stashEmpty || loot.busy.value"
          @click="splitStash"
        >
          Split the stash
        </button>
      </div>
      <p v-if="loot.loading.value" class="small muted">Loading…</p>
      <p v-else-if="stashEmpty" class="small muted">
        Empty. Leftovers of a split, and loot you put aside, land here.
      </p>
      <template v-else>
        <div v-if="!noCoins(totalStashCoins)" class="loot__coinline">
          <strong>{{ coinsLabel(totalStashCoins, system) }}</strong>
          <button
            v-if="canAssist"
            type="button"
            class="btn btn--ghost btn--sm"
            :aria-label="`Take ${coinsLabel(totalStashCoins, system)} out of the stash`"
            @click="takeFromStash({ coins: totalStashCoins, items: [] }, 'the coins')"
          >
            Take out
          </button>
        </div>
        <ul class="loot__items">
          <li v-for="it in stash!.items" :key="it.name">
            <span class="grow">{{ it.count }} × {{ it.name }}</span>
            <button
              v-if="canAssist"
              type="button"
              class="btn btn--ghost btn--sm"
              :aria-label="`Take ${it.count} × ${it.name} out of the stash`"
              @click="takeFromStash({ coins: {}, items: [it] }, `${it.count} × ${it.name}`)"
            >
              Take out
            </button>
          </li>
        </ul>
      </template>
    </section>

    <form class="panel loot__form" aria-labelledby="loot-form-h" @submit.prevent="split">
      <div class="row">
        <h3 id="loot-form-h" class="grow">
          {{ fromStash ? 'Split the party stash' : 'Split loot' }}
        </h3>
        <button v-if="fromStash" type="button" class="btn btn--ghost btn--sm" @click="reset">
          Cancel
        </button>
      </div>
      <p class="small muted">
        Coins are split as evenly as they go; any copper left goes to whoever has the fewest coins.
        Each share lands on the hero’s sheet the next time it’s open.
      </p>
      <fieldset :disabled="loot.busy.value" class="stack" style="gap: 14px">
        <div class="field">
          <label :for="`${uid}-label`">What is it? (optional)</label>
          <input
            :id="`${uid}-label`"
            v-model="label"
            class="input"
            maxlength="80"
            placeholder="The dragon’s hoard"
          />
        </div>

        <div class="loot__coins" role="group" aria-label="Coins">
          <div v-for="d in denoms" :key="d.key" class="field loot__coin">
            <label :for="`${uid}-${d.key}`">{{ d.key }}</label>
            <input
              :id="`${uid}-${d.key}`"
              v-model.number="coins[d.key]"
              class="input"
              type="number"
              inputmode="numeric"
              min="0"
              max="99999999"
              placeholder="0"
            />
          </div>
        </div>

        <div class="stack" style="gap: 8px" role="group" aria-label="Items">
          <datalist :id="`${uid}-catalog`">
            <option v-for="e in catalog" :key="e.name" :value="e.name">{{ e.hint }}</option>
          </datalist>
          <div v-for="(r, i) in rows" :key="r.key" class="loot__row">
            <div class="field grow">
              <label :for="`${uid}-item-${r.key}`" :class="{ 'sr-only': i > 0 }"> Item </label>
              <input
                :id="`${uid}-item-${r.key}`"
                v-model="r.name"
                class="input"
                :list="`${uid}-catalog`"
                maxlength="120"
                placeholder="Healing potion, rope, a strange idol…"
                autocomplete="off"
              />
            </div>
            <div class="field loot__qty">
              <label :for="`${uid}-qty-${r.key}`" :class="{ 'sr-only': i > 0 }"> How many </label>
              <input
                :id="`${uid}-qty-${r.key}`"
                v-model.number="r.count"
                class="input"
                type="number"
                inputmode="numeric"
                min="1"
                max="9999"
              />
            </div>
            <button
              type="button"
              class="btn btn--ghost btn--sm loot__remove"
              :aria-label="`Remove ${r.name || 'this item'}`"
              @click="removeRow(r.key)"
            >
              ✕
            </button>
          </div>
          <button type="button" class="btn-dashed" @click="addRow">+ Add an item</button>
        </div>

        <fieldset class="loot__who">
          <legend class="small">Who shares it</legend>
          <p v-if="!heroes.length" class="small muted">No one has seated a hero yet.</p>
          <label v-for="h in heroes" :key="h.id" class="chip loot__hero">
            <input v-model="picked" type="checkbox" :value="h.id" />
            {{ h.name }}
          </label>
        </fieldset>

        <p v-if="preview && !potEmpty" class="small loot__preview" aria-live="polite">
          {{ preview }}
        </p>

        <div class="row loot__actions">
          <button
            v-if="!fromStash"
            type="button"
            class="btn btn--ghost"
            :disabled="potEmpty"
            @click="putInStash"
          >
            Put it all in the stash
          </button>
          <span class="grow" />
          <button type="submit" class="btn" :disabled="potEmpty || !n">
            Split among {{ n }} {{ n === 1 ? 'hero' : 'heroes' }}
          </button>
        </div>
      </fieldset>
    </form>

    <section class="loot__history" aria-labelledby="loot-history-h">
      <h3 id="loot-history-h">Past splits</h3>
      <p v-if="!loot.splits.value.length" class="small muted">No loot split yet.</p>
      <ol v-else class="stack" style="gap: 10px">
        <li v-for="s in loot.splits.value" :key="s.id" class="panel loot__split">
          <div class="row">
            <strong class="grow">{{ s.first.label || 'Loot' }}</strong>
            <span
              class="badge"
              :class="{ 'loot__badge--wait': s.rows.some((r) => !r.delivered_at) }"
            >
              {{ statusOf(s.rows) }}
            </span>
          </div>
          <span class="small muted">
            {{ s.first.from_name || 'Someone' }} · {{ stamp(s.first.created_at) }}
          </span>
          <ul class="loot__shares">
            <li v-for="r in s.rows" :key="r.id">
              <span class="loot__share-who">{{ heroName(r.character_id) }}</span>
              <span class="grow">{{ lootLine(system, r) }}</span>
              <span class="small muted">
                {{ r.delivered_at ? 'On their sheet' : 'Waiting for their sheet' }}
              </span>
            </li>
          </ul>
        </li>
      </ol>
    </section>

    <BoardLootExtras
      v-model="extrasOpen"
      :rows="extraRows"
      :heroes="pickedHeroes"
      :busy="loot.busy.value"
      @confirm="send"
    />
  </div>
</template>

<style scoped lang="scss">
.loot {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.loot__stash,
.loot__form {
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;

  fieldset {
    border: 0;
    margin: 0;
    padding: 0;
  }
}

.loot__coinline {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 18px;
}

.loot__items,
.loot__shares {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;

  li {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 36px;
    flex-wrap: wrap;
  }
}

.loot__coins {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(88px, 1fr));
  gap: 10px;
}

.loot__coin label {
  text-transform: uppercase;
}

.loot__row {
  display: flex;
  align-items: flex-end;
  gap: 8px;
}

.loot__qty {
  width: 96px;
}

.loot__remove {
  min-width: 44px;
  min-height: 44px;
}

.loot__who {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;

  legend {
    margin-bottom: 6px;
    font-weight: 600;
  }
}

.loot__hero {
  cursor: pointer;
  min-height: 44px;

  input {
    accent-color: var(--accent);
  }

  &:has(input:checked) {
    border-color: var(--accent);
    color: var(--accent-text);
  }
}

.loot__preview {
  padding: 10px 12px;
  border-radius: var(--radius-control);
  background: var(--inset);
}

.loot__actions {
  flex-wrap: wrap;
  gap: 10px;
}

.loot__history {
  display: flex;
  flex-direction: column;
  gap: 10px;

  ol {
    list-style: none;
    margin: 0;
    padding: 0;
  }
}

.loot__split {
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.loot__share-who {
  font-weight: 600;
  min-width: 110px;
}

// Phones: each share on two lines, name and status, then what they got at full width.
@media (max-width: 600px) {
  .loot__shares li {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 2px 10px;
    padding: 6px 0;
    border-bottom: 1px solid var(--panel-line, var(--line));

    > .grow {
      grid-column: 1 / -1;
      grid-row: 2;
    }
  }

  .loot__share-who {
    min-width: 0;
  }

  .loot__actions .btn {
    flex: 1 1 100%;
  }

  .loot__actions .grow {
    display: none;
  }
}

// Touch: the small buttons get the full 44px target.
@media (hover: none) and (pointer: coarse) {
  .loot .btn--sm {
    min-height: 44px;
  }
}

.loot__split .badge {
  font-size: 12px;
}

.loot__badge--wait {
  background: var(--warn-bg);
  color: var(--warn-text);
}
</style>
