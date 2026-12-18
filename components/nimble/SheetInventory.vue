<script setup lang="ts">
// Inventory with Nimble's slot limit (10 + STR), coins and notes.
import type { CustomItem, InventoryItem, NimbleSheet, NimbleStat } from '~/types/sheets'
import {
  adjustItem,
  armorPiece,
  bookItem,
  bookPrice,
  catalog,
  customItem,
  editCustomItem,
  equipWeapon,
  hasItemBonus,
  isWeapon,
  ITEM_BONUS_MAX,
  ITEM_BONUS_MIN,
  itemStat,
  inventionLock,
  itemSummary,
  wearItem,
} from '~/utils/nimbleItems'
import { inventorySlots, itemSlots } from '~/utils/nimblePlay'
import { payCoins } from '~/utils/coins'

const MAX_COINS = 999_999
const STATS: NimbleStat[] = ['STR', 'DEX', 'INT', 'WIL']
const RARITIES = ['Uncommon', 'Rare', 'Very Rare', 'Legendary']

const { draft, canEdit, say } = useSheet<NimbleSheet>()
const sheet = computed(() => draft.value.sheet)

const slots = computed(() => inventorySlots(sheet.value))
const over = computed(() => slots.value.used > slots.value.max)
const pct = computed(() =>
  slots.value.max > 0 ? Math.min(100, Math.round((slots.value.used / slots.value.max) * 100)) : 100,
)

const SLOT_LABELS: Record<number, string> = { 0: 'small', 1: '1 slot', 2: '2 slots' }
const groups = catalog()

const items = computed(() =>
  sheet.value.inventory.map((item) => {
    const size = itemSlots(item)
    return {
      info: itemSummary(sheet.value, item, draft.value.level),
      item,
      qty: Number.parseInt(item.qty, 10) || 0,
      tag: item.custom?.rarity ?? item.tag ?? bookItem(item.name)?.tag ?? '',
      weapon: isWeapon(item),
      stat: itemStat(sheet.value, item, draft.value.level),
      equipped: sheet.value.attacks.some((a) => a.name === item.name),
      armor: armorPiece(sheet.value, item),
      charm: !armorPiece(sheet.value, item) && !isWeapon(item) && hasItemBonus(item.custom),
      size,
      sizeLabel: SLOT_LABELS[size] ?? `${size} slots`,
      lock: inventionLock(sheet.value, item),
    }
  }),
)

function adjust(item: InventoryItem, delta: number) {
  if (canEdit.value) adjustItem(sheet.value, item, delta, draft.value.level)
}

/** Wears or takes off armor or a shield; the hero's Armor follows what they wear. */
function wear(item: InventoryItem) {
  if (canEdit.value) say(wearItem(sheet.value, item, draft.value.level))
}

/** Cycles small → 1 slot → 2 slots. */
function cycleSize(item: InventoryItem) {
  if (canEdit.value) item.slots = (itemSlots(item) + 1) % 3
}

const uid = useId()
const building = ref(false)
const blank = (): CustomItem & { name: string } => ({
  name: '',
  kind: 'weapon',
  dice: '1d6',
  stat: 'STR',
  melee: true,
  damageType: '',
  props: '',
  armor: '',
  rarity: '',
  effects: [],
  desc: '',
  initiative: 0,
  damage: 0,
  skill: '',
  skillBonus: 0,
})
const draftItem = ref(blank())
const editing = ref<InventoryItem | null>(null)
const menuOpen = ref(false)
const skillNames = computed(() => sheet.value.skills.map((s) => s.name))
const badBonus = computed(() =>
  [draftItem.value.initiative, draftItem.value.damage, draftItem.value.skillBonus].some(
    (n) =>
      n !== undefined &&
      (!Number.isInteger(Number(n)) || Number(n) < ITEM_BONUS_MIN || Number(n) > ITEM_BONUS_MAX),
  ),
)
const customReady = computed(
  () => !badBonus.value && !!customItem(draftItem.value.name, draftItem.value),
)

const buy = useBuyConfirm()
const customPrice = ref(0)

/** Adds an item once it's bought (paying makes change) or taken for free. */
function purchase(item: InventoryItem, cost: number, then?: () => void) {
  buy.ask(item.name, cost, (paid) => {
    if (!canEdit.value) return
    if (paid) {
      const left = payCoins(sheet.value.coins, cost, 'nimble')
      if (!left) return
      sheet.value.coins = left
    }
    sheet.value.inventory.push(item)
    then?.()
  })
}

function addPicked(event: Event) {
  const select = event.target as HTMLSelectElement
  const name = select.value
  const item = canEdit.value ? bookItem(name) : null
  select.value = ''
  if (item) purchase(item, bookPrice(name))
}

function closeBuilder() {
  draftItem.value = blank()
  customPrice.value = 0
  building.value = false
  editing.value = null
}

function addCustom() {
  if (!canEdit.value || badBonus.value) return
  const { name, ...custom } = draftItem.value
  const item = customItem(name, custom)
  if (!item) return
  if (editing.value) {
    if (!editCustomItem(sheet.value, editing.value, item, draft.value.level)) {
      say(`${editing.value.name} is no longer in the inventory: nothing saved.`)
      return
    }
    say(`Saved ${item.name}.`)
    closeBuilder()
    return
  }
  purchase(item, customPrice.value, closeBuilder)
}

/** Opens the builder on a custom item to change it; saving updates its effects. */
function editItem(item: InventoryItem) {
  if (!canEdit.value || !item.custom) return
  draftItem.value = {
    ...blank(),
    ...(JSON.parse(JSON.stringify(item.custom)) as CustomItem),
    name: item.name,
  }
  editing.value = item
  building.value = true
  menuOpen.value = true
}

function toggleBuilder() {
  if (building.value) closeBuilder()
  else building.value = true
}

function toggleEquip(item: InventoryItem) {
  if (canEdit.value) equipWeapon(sheet.value, item, draft.value.level)
}

function setCoins(kind: 'gp' | 'sp' | 'cp', event: Event) {
  if (!canEdit.value) return
  const value = Math.floor(Number((event.target as HTMLInputElement).value)) || 0
  sheet.value.coins[kind] = Math.max(0, Math.min(MAX_COINS, value))
}
</script>

<template>
  <section class="panel stack" style="gap: 10px" aria-labelledby="inv-h">
    <UiFold name="Inventory" />
    <div class="panel-title" style="margin: 0">
      <h2 id="inv-h">Inventory</h2>
      <span class="slots" :class="{ over }">{{ slots.used }} / {{ slots.max }} slots</span>
    </div>
    <div class="meter meter--thin" :class="over ? 'meter--over' : 'meter--accent'">
      <span :style="{ width: pct + '%' }" />
    </div>
    <p v-if="over" class="notice notice--error" role="status">
      Carrying more than {{ slots.max }} slots (10 + STR).
    </p>

    <ul class="items">
      <li v-for="(row, i) in items" :key="i">
        <span class="items__name">
          <UiHelp v-if="row.info" :label="`About ${row.item.name}`" :text="row.info">
            {{ row.item.name }}
          </UiHelp>
          <template v-else>{{ row.item.name }}</template>
        </span>
        <span v-if="row.stat" class="stat">{{ row.stat }}</span>
        <span v-if="row.tag" class="tag">{{ row.tag }}</span>
        <span class="items__actions">
          <button
            v-if="row.weapon && canEdit"
            type="button"
            class="equip"
            :aria-pressed="row.equipped"
            :aria-label="`${row.equipped ? 'Unequip' : 'Equip'} ${row.item.name} as an attack`"
            @click="toggleEquip(row.item)"
          >
            {{ row.equipped ? 'Equipped' : 'Equip' }}
          </button>
          <button
            v-if="row.armor && canEdit"
            type="button"
            class="equip"
            :aria-pressed="!!row.item.worn"
            :aria-label="`${row.item.worn ? 'Take off' : 'Equip'} ${row.item.name} as ${row.armor.shield ? 'a shield' : 'armor'}`"
            @click="wear(row.item)"
          >
            {{ row.item.worn ? 'Equipped' : 'Equip' }}
          </button>
          <button
            v-if="row.charm && canEdit"
            type="button"
            class="equip"
            :aria-pressed="!!row.item.worn"
            :aria-label="`${row.item.worn ? 'Take off' : 'Equip'} ${row.item.name}`"
            @click="wear(row.item)"
          >
            {{ row.item.worn ? 'Equipped' : 'Equip' }}
          </button>
          <button
            v-if="row.item.custom && canEdit"
            type="button"
            class="equip"
            :aria-label="`Edit ${row.item.name}`"
            @click="editItem(row.item)"
          >
            Edit
          </button>
          <span v-if="row.lock" class="size size--class" :title="row.lock">class</span>
          <button
            v-else
            type="button"
            class="size"
            :aria-label="`${row.item.name}: ${row.sizeLabel}. Change size`"
            :disabled="!canEdit"
            @click="cycleSize(row.item)"
          >
            {{ row.sizeLabel }}
          </button>
          <button
            type="button"
            class="step step--xs"
            :aria-label="`One fewer ${row.item.name}`"
            :title="row.lock && row.qty <= 1 ? row.lock : undefined"
            :disabled="!canEdit || (!!row.lock && row.qty <= 1)"
            @click="adjust(row.item, -1)"
          >
            −
          </button>
          <span class="items__qty">{{ row.qty }}</span>
          <button
            type="button"
            class="step step--xs"
            :aria-label="`One more ${row.item.name}`"
            :disabled="!canEdit"
            @click="adjust(row.item, 1)"
          >
            +
          </button>
        </span>
      </li>
    </ul>
    <p v-if="!items.length" class="empty">Nothing carried yet.</p>

    <details
      v-if="canEdit"
      class="add-menu"
      :open="menuOpen"
      @toggle="menuOpen = ($event.target as HTMLDetailsElement).open"
    >
      <summary class="btn btn--ghost btn--sm">Add item</summary>
      <div class="add-menu__body">
        <div class="pickers">
          <label v-for="(g, gi) in groups" :key="g.label" class="field" :for="`${uid}-pick-${gi}`">
            <span class="caps">{{ g.label }}</span>
            <select :id="`${uid}-pick-${gi}`" class="input" value="" @change="addPicked">
              <option value="" disabled selected>Choose…</option>
              <option v-for="it in g.items" :key="it.name" :value="it.name">
                {{ it.name }}{{ it.hint ? ` · ${it.hint}` : '' }}
              </option>
            </select>
          </label>
        </div>
        <button
          type="button"
          class="btn btn--quiet btn--sm add-custom"
          :aria-expanded="building"
          @click="toggleBuilder"
        >
          {{
            building ? (editing ? 'Cancel editing' : 'Cancel custom item') : 'Build a custom item'
          }}
        </button>
        <form v-if="building" class="tile custom" @submit.prevent="addCustom">
          <div class="custom__row">
            <label class="field grow"
              ><span class="caps">Name</span
              ><input
                v-model="draftItem.name"
                class="input"
                maxlength="80"
                placeholder="Frostbite Axe"
            /></label>
            <label class="field"
              ><span class="caps">Type</span
              ><select v-model="draftItem.kind" class="input">
                <option value="weapon">Weapon</option>
                <option value="armor">Armor</option>
                <option value="shield">Shield</option>
                <option value="gear">Gear / item</option>
              </select></label
            >
          </div>
          <div v-if="draftItem.kind === 'weapon'" class="custom__row">
            <label class="field"
              ><span class="caps">Damage dice</span
              ><input v-model="draftItem.dice" class="input" placeholder="1d8" maxlength="8"
            /></label>
            <label class="field"
              ><span class="caps">Stat</span
              ><select v-model="draftItem.stat" class="input">
                <option v-for="st in STATS" :key="st" :value="st">{{ st }}</option>
              </select></label
            >
            <label class="field"
              ><span class="caps">Attack</span
              ><select v-model="draftItem.melee" class="input">
                <option :value="true">Melee</option>
                <option :value="false">Ranged</option>
              </select></label
            >
            <NimbleDamageTypes v-model="draftItem.damageType" class="field grow" />
            <NimbleWeaponProps v-model="draftItem.props" class="field custom__wide" />
          </div>
          <div v-else-if="draftItem.kind !== 'gear'" class="custom__row">
            <label class="field"
              ><span class="caps">Armor</span
              ><input
                v-model="draftItem.armor"
                class="input"
                :placeholder="draftItem.kind === 'shield' ? '+2' : '4+DEX (max 2)'"
                maxlength="30"
            /></label>
          </div>
          <div class="custom__row">
            <label class="field"
              ><span class="caps">Magic</span
              ><select v-model="draftItem.rarity" class="input">
                <option value="">Not magic</option>
                <option v-for="r in RARITIES" :key="r" :value="r">{{ r }}</option>
              </select></label
            >
            <NimbleItemEffects
              v-model="draftItem.effects"
              :kind="draftItem.kind"
              class="field custom__wide"
            />
          </div>
          <fieldset class="custom__row bonuses">
            <legend class="caps">While equipped</legend>
            <label class="field"
              ><span class="caps">Initiative</span
              ><input
                v-model.number="draftItem.initiative"
                type="number"
                class="input"
                :min="ITEM_BONUS_MIN"
                :max="ITEM_BONUS_MAX"
                step="1"
            /></label>
            <label class="field"
              ><span class="caps">{{
                draftItem.kind === 'weapon' ? 'Damage' : 'Weapon damage'
              }}</span
              ><input
                v-model.number="draftItem.damage"
                type="number"
                class="input"
                :min="ITEM_BONUS_MIN"
                :max="ITEM_BONUS_MAX"
                step="1"
            /></label>
            <label class="field grow"
              ><span class="caps">Skill</span
              ><select v-model="draftItem.skill" class="input">
                <option value="">No skill</option>
                <option v-for="sk in skillNames" :key="sk" :value="sk">{{ sk }}</option>
              </select></label
            >
            <label class="field"
              ><span class="caps">Skill bonus</span
              ><input
                v-model.number="draftItem.skillBonus"
                type="number"
                class="input"
                :min="ITEM_BONUS_MIN"
                :max="ITEM_BONUS_MAX"
                step="1"
                :disabled="!draftItem.skill"
            /></label>
          </fieldset>
          <p v-if="badBonus" class="small notice--error" role="alert">
            Bonuses are whole numbers from {{ ITEM_BONUS_MIN }} to +{{ ITEM_BONUS_MAX }}.
          </p>
          <label class="field"
            ><span class="caps">Notes</span
            ><textarea
              v-model="draftItem.desc"
              class="input"
              rows="2"
              maxlength="500"
              placeholder="Forged in the frost giants' halls; hums in cold weather."
            />
          </label>
          <p
            v-if="draftItem.kind === 'weapon' && !customReady && draftItem.name.trim()"
            class="small"
          >
            Damage dice look like 1d8 or 2d6.
          </p>
          <SheetPriceInput
            v-if="!editing"
            :id="`${uid}-price`"
            v-model="customPrice"
            system="nimble"
          />
          <button type="submit" class="btn btn--sm" :disabled="!customReady">
            {{ editing ? 'Save changes' : 'Add to inventory' }}
          </button>
        </form>
      </div>
    </details>
    <SheetBuyDialog
      v-model="buy.open.value"
      system="nimble"
      :coins="sheet.coins"
      :what="buy.what.value"
      :price-cp="buy.priceCp.value"
      @confirm="buy.confirm"
    />

    <div class="coins">
      <div v-for="k in ['gp', 'sp', 'cp'] as const" :key="k" class="tile coin">
        <input
          :id="`nb-coin-${k}`"
          type="number"
          min="0"
          :max="MAX_COINS"
          :value="sheet.coins[k]"
          :readonly="!canEdit"
          :class="k"
          @change="setCoins(k, $event)"
        />
        <label :for="`nb-coin-${k}`" class="tile__label">{{ k }}</label>
      </div>
    </div>

    <div class="field" style="margin-top: 6px">
      <label for="nb-notes" class="caps">Notes</label>
      <textarea
        id="nb-notes"
        v-model="sheet.notes"
        class="input"
        rows="3"
        style="min-height: 0; font-size: 14px"
        placeholder="Grudges, debts, oaths…"
        :readonly="!canEdit"
      />
    </div>
  </section>
</template>

<style scoped lang="scss">
.slots {
  font-size: 13px;
  font-weight: 600;
  color: var(--page-soft);

  &.over {
    color: var(--danger-text);
  }
}

.meter--over > span {
  background: var(--danger);
}

.items {
  list-style: none;
  margin: 0;
  padding: 0;

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 8px;
    min-height: 44px;
    border-bottom: 1px solid var(--track);
  }
}

.items__name {
  flex: 1 1 6rem;
  min-width: 0;
  font-size: 14px;
  overflow-wrap: anywhere;

  // A wrapped row keeps the name's 44px touch target off the buttons under it.
  @media (pointer: coarse) {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
  }
}

.items__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.items__qty {
  min-width: 20px;
  text-align: center;
  font-size: 14px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.tag {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  padding: 2px 6px;
  border-radius: 4px;
  background: var(--inset);
  color: var(--page-soft);
}

.size {
  min-width: 52px;
  padding: 4px 0;
  border: 0;
  background: none;
  text-align: right;
  font-size: 11px;
  color: var(--page-muted);
  text-decoration: underline dotted;
  text-underline-offset: 3px;

  &:disabled,
  &--class {
    text-decoration: none;
  }
}

.stat {
  font-size: 12px;
  font-weight: 700;
  color: var(--accent-text);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.equip {
  padding: 2px 8px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  background: none;
  color: var(--page-soft);
  font-size: 11px;
  font-weight: 700;

  &[aria-pressed='true'] {
    border-color: var(--accent);
    color: var(--accent-text);
  }

  @media (pointer: coarse) {
    min-height: 44px;
    padding: 2px 12px;
  }
}

.add-menu {
  > summary {
    list-style: none;
    align-self: flex-start;
    width: fit-content;

    &::-webkit-details-marker {
      display: none;
    }

    &::after {
      content: ' ▾';
    }
  }

  &[open] > summary::after {
    content: ' ▴';
  }
}

.add-menu__body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 10px;
}

.pickers {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(180px, 100%), 1fr));
  gap: 8px;

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }
}

.add-custom {
  align-self: flex-start;
}

.custom {
  --radius-control: var(--radius-menu);
  --radius-panel: var(--radius-menu);

  gap: 10px;
  padding: 12px;
}

.bonuses {
  margin: 0;
  padding: 8px 0 0;
  border: 0;
  border-top: 1px solid var(--track);

  legend {
    padding: 0 6px 0 0;
  }

  .field {
    flex: 1 1 90px;
    justify-content: flex-end;
  }
}

.custom__row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 90px;
  }

  .grow {
    flex: 1 1 140px;
  }
}

.custom__wide {
  flex: 1 1 100%;
}

.coins {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.coin {
  align-items: center;
  gap: 2px;
  padding: 8px;

  input {
    width: 100%;
    border: 0;
    background: transparent;
    text-align: center;
    font-size: 18px;
    font-weight: 700;
    color: var(--page-text);
    appearance: textfield;

    @media (pointer: coarse) {
      min-height: 44px;
    }

    &.gp {
      color: var(--accent-text);
    }

    &::-webkit-outer-spin-button,
    &::-webkit-inner-spin-button {
      appearance: none;
      margin: 0;
    }
  }
}

@media (pointer: coarse) {
  .size {
    min-height: 44px;
  }
}
</style>
