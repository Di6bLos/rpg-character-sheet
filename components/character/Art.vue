<script setup lang="ts">
// A hero's picture: the uploaded portrait, else the class sigil of a Nimble or 5e hero built
// from class data, else their initials. Fills its box; the caller sizes it.
import type { Character } from '~/types'
import type { AnySheet } from '~/types/sheets'
import { portraitUrl } from '~/stores/character'
import { initials } from '~/utils/systems'

const props = withDefaults(defineProps<{ character: Character<AnySheet>; sigil?: number }>(), {
  sigil: 64,
})

const classSlug = computed(
  () => (props.character.sheet as { classSlug?: string } | null)?.classSlug ?? '',
)
const src = computed(() => portraitUrl(props.character.portrait_path))
</script>

<template>
  <span class="art">
    <img v-if="src" :src="src" alt="" />
    <NimbleSigil
      v-else-if="character.system === 'nimble' && classSlug"
      :slug="classSlug"
      :size="sigil"
    />
    <Dnd5eSigil
      v-else-if="character.system === 'dnd5e' && classSlug"
      :slug="classSlug"
      :size="Math.round(sigil * 0.8)"
    />
    <span v-else class="art__initials">{{ initials(character.name) }}</span>
  </span>
</template>

<style scoped lang="scss">
.art {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  overflow: hidden;
  color: var(--accent-text);

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
}

.art__initials {
  font-family: var(--font-display);
  font-size: 1.6em;
  font-weight: 700;
}
</style>
