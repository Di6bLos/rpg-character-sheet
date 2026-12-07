<script setup lang="ts">
// A Nimble summon kind's name, image or animal (the shared SheetLookEditor), and for a
// Beastmaster's companion the size it can switch to once unlocked.
import { beastsFor } from '~/data/nimble/beasts'
import { summonById, summonBySource } from '~/data/nimble/summons'
import type { NimbleSheet } from '~/types/sheets'
import { summonChoices } from '~/utils/nimbleBuild'
import { setSummonLook, summonBaseName, switchSummonOption } from '~/utils/nimbleSummons'

const props = defineProps<{ lookKey: string }>()
const emit = defineEmits<{ switch: [lookKey: string] }>()

const { draft, canEdit, say } = useSheet<NimbleSheet>()
const sheet = computed(() => draft.value.sheet)

const look = computed(() => sheet.value.summonLooks[props.lookKey] ?? {})
const base = computed(() => summonBaseName(sheet.value, props.lookKey))
const fallback = computed(
  () => summonById(props.lookKey)?.name ?? props.lookKey.replace(/^custom:/, ''),
)
const beasts = computed(() => beastsFor(props.lookKey))
const sizes = computed(
  () =>
    summonChoices(sheet.value).find((c) => summonBySource(c.held)?.id === props.lookKey) ?? null,
)

function switchTo(option: string) {
  const held = sizes.value?.held
  if (!canEdit.value || !held || held === option) return
  const message = switchSummonOption(sheet.value, held, option, draft.value.level)
  if (!message) return
  say(message)
  const next = summonBySource(option)?.id
  if (next) emit('switch', next)
}

function rename(name: string) {
  if (canEdit.value) setSummonLook(sheet.value, props.lookKey, { ...look.value, name })
}

function pickBeast(slug: string) {
  if (!canEdit.value) return
  setSummonLook(sheet.value, props.lookKey, {
    name: look.value.name,
    portrait: look.value.portrait,
    beast: slug,
  })
}

function setPortrait(portrait: string) {
  setSummonLook(sheet.value, props.lookKey, { ...look.value, portrait })
}
</script>

<template>
  <SheetLookEditor
    :name="base"
    :fallback="fallback"
    :portrait="look.portrait"
    :beast="look.beast"
    :beasts="beasts"
    @rename="rename"
    @portrait="setPortrait"
    @beast="pickBeast"
  >
    <div v-if="sizes" class="sizes" role="group" aria-label="Companion size">
      <button
        v-for="o in sizes.options"
        :key="o.name"
        type="button"
        class="btn btn--sm"
        :class="o.name === sizes.held ? '' : 'btn--ghost'"
        :aria-pressed="o.name === sizes.held"
        :disabled="!canEdit || draft.level < o.level"
        :title="draft.level < o.level ? `Unlocks at level ${o.level}` : undefined"
        @click="switchTo(o.name)"
      >
        {{ o.name.replace(/ Companion$/, '')
        }}<template v-if="draft.level < o.level"> · L{{ o.level }}</template>
      </button>
    </div>
  </SheetLookEditor>
</template>

<style scoped lang="scss">
.sizes {
  flex: 1 1 100%;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
</style>
