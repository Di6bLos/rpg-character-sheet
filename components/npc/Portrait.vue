<script setup lang="ts">
// A creature's portrait that opens enlarged on click: the open-licensed art's bigger copy
// (`largePortrait`, public/monsters/large/), else the same image, with its credit. The stat
// blocks and journal NPC cards use it; `imgClass` keeps each place's own thumbnail styling.
import { largePortrait } from '~/utils/monsterArt'

const props = defineProps<{ src: string; name?: string; imgClass?: string; lazy?: boolean }>()

const open = ref(false)
const large = computed(() => largePortrait(props.src) ?? props.src)
</script>

<template>
  <button
    type="button"
    class="portrait-btn"
    :aria-label="`Enlarge ${name || 'portrait'}`"
    @click="open = true"
  >
    <img :src="src" alt="" :class="imgClass" :loading="lazy ? 'lazy' : undefined" />
  </button>
  <UiDialog v-model="open" :title="name || 'Portrait'" width="640px">
    <img :src="large" :alt="name || ''" class="portrait-big" />
    <NpcArtCredit :src="src" />
  </UiDialog>
</template>

<style scoped lang="scss">
.portrait-btn {
  display: contents;
  cursor: zoom-in;

  img {
    cursor: zoom-in;
  }

  &:focus-visible img {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
}

.portrait-big {
  display: block;
  width: 100%;
  max-width: 560px;
  aspect-ratio: 1;
  margin: 0 auto 8px;
  object-fit: contain;
  border-radius: 8px;
}
</style>
