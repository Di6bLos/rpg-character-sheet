<script setup lang="ts">
// A 5e summon kind's name and picture (the shared SheetLookEditor), copied onto each one out
// (setSummonLook in utils/dnd5eSummons.ts). Animal kinds (a Primal Companion, a familiar, a
// steed, a bestial spirit) can take one of the game-icons.net animals instead of an image.
import { BEASTS } from '~/data/nimble/beasts'
import { summonDef } from '~/data/dnd5e/summons'
import type { Dnd5eSheet } from '~/types/sheets'
import { summonBaseName } from '~/utils/dnd5eSummons'

const props = defineProps<{ defId: string }>()

const { draft } = useSheet<Dnd5eSheet>()
const { look: setLook } = useDnd5eSummons()
const sheet = computed(() => draft.value.sheet)
const def = computed(() => summonDef(props.defId))
const look = computed(() => sheet.value.summonLooks?.[props.defId] ?? {})
const name = computed(() => (def.value ? summonBaseName(sheet.value, def.value) : ''))
const ANIMALS = [
  'primal-companion',
  'find-familiar',
  'find-steed',
  'summon-beast',
  'battle-familiar',
]
const beasts = computed(() => (ANIMALS.includes(props.defId) ? BEASTS : []))
</script>

<template>
  <SheetLookEditor
    v-if="def"
    :name="name"
    :fallback="def.name"
    :portrait="look.portrait"
    :beast="look.beast"
    :beasts="beasts"
    @rename="setLook(defId, { ...look, name: $event })"
    @portrait="setLook(defId, { ...look, portrait: $event })"
    @beast="setLook(defId, { ...look, beast: $event })"
  />
</template>
