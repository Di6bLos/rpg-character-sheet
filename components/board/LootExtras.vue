<script setup lang="ts">
// The leftovers window of a loot split (Journal → Loot): for each item that doesn't divide
// evenly, everyone gets the even share and this asks who gets the extras, one tick per extra.
// Extras nobody gets go to the party stash.
export interface LootExtraRow {
  key: string
  name: string
  each: number
  extra: number
}

const props = defineProps<{
  rows: LootExtraRow[]
  heroes: { id: string; name: string }[]
  busy?: boolean
}>()
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ confirm: [picks: Record<string, string[]>] }>()

const picks = ref<Record<string, string[]>>({})
watch(open, (o) => {
  if (o) picks.value = Object.fromEntries(props.rows.map((r) => [r.key, []]))
})

function toggle(row: LootExtraRow, id: string) {
  const list = picks.value[row.key] ?? []
  picks.value[row.key] = list.includes(id)
    ? list.filter((x) => x !== id)
    : list.length < row.extra
      ? [...list, id]
      : row.extra === 1
        ? [id] // One extra: picking someone else moves it to them.
        : list
}
const full = (row: LootExtraRow, id: string) =>
  row.extra > 1 &&
  !(picks.value[row.key] ?? []).includes(id) &&
  (picks.value[row.key]?.length ?? 0) >= row.extra

const toStash = computed(() =>
  props.rows
    .map((r) => ({ name: r.name, n: r.extra - (picks.value[r.key]?.length ?? 0) }))
    .filter((r) => r.n > 0),
)
</script>

<template>
  <UiDialog v-model="open" title="Who gets the extras?" width="560px" sheet>
    <div class="stack" style="gap: 18px">
      <fieldset v-for="row in rows" :key="row.key" class="extra">
        <legend>
          <strong>{{ row.name }}</strong>
          <span class="small muted">
            {{
              row.each
                ? `Everyone gets ${row.each}, ${row.extra} left over.`
                : `${row.extra} for ${heroes.length} heroes.`
            }}
            Tick up to {{ row.extra }}.
          </span>
        </legend>
        <label
          v-for="h in heroes"
          :key="h.id"
          class="extra__hero"
          :class="{ 'is-off': full(row, h.id) }"
        >
          <input
            type="checkbox"
            :checked="(picks[row.key] ?? []).includes(h.id)"
            :disabled="full(row, h.id)"
            @change="toggle(row, h.id)"
          />
          <span class="grow">{{ h.name }}</span>
          <span class="small muted">
            gets {{ row.each + ((picks[row.key] ?? []).includes(h.id) ? 1 : 0) }}
          </span>
        </label>
      </fieldset>
      <p class="small muted" aria-live="polite">
        <template v-if="toStash.length">
          To the party stash:
          {{ toStash.map((r) => `${r.n} × ${r.name}`).join(', ') }}.
        </template>
        <template v-else>Nothing goes to the stash.</template>
      </p>
    </div>
    <template #actions>
      <button type="button" class="btn btn--ghost" @click="open = false">Cancel</button>
      <button type="button" class="btn" :disabled="busy" @click="emit('confirm', picks)">
        Split the loot
      </button>
    </template>
  </UiDialog>
</template>

<style scoped lang="scss">
.extra {
  border: 0;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;

  legend {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-bottom: 6px;
    padding: 0;
  }
}

.extra__hero {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 0 10px;
  border-radius: var(--radius-control);
  cursor: pointer;

  &:hover {
    background: var(--inset);
  }

  input {
    accent-color: var(--accent);
  }

  // Past the limit only the box dims; the name and count stay readable.
  &.is-off {
    cursor: default;

    input {
      opacity: 0.45;
    }
  }
}
</style>
