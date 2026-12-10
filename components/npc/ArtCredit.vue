<script setup lang="ts">
import { portraitCredit } from '~/utils/monsterArt'

const props = defineProps<{ src: string | null | undefined }>()

const credit = computed(() => portraitCredit(props.src))
</script>

<template>
  <p v-if="credit?.work === 'Pixabay'" class="art-credit" data-track="off">
    Image by {{ credit.author }} from
    <a :href="credit.url" target="_blank" rel="noopener">Pixabay</a>
  </p>
  <p v-else-if="credit?.work === 'Wikimedia Commons'" class="art-credit" data-track="off">
    Image:
    <a :href="credit.url" target="_blank" rel="noopener">{{ credit.illustration }}</a>
    <template v-if="credit.publicDomain">
      ({{ credit.license === 'CC0' ? 'CC0' : credit.license.toLowerCase() }}, Wikimedia Commons)
    </template>
    <template v-else>
      by {{ credit.author }},
      <a :href="credit.licenseUrl" target="_blank" rel="noopener">{{ credit.license }}</a>
      (Wikimedia Commons)
    </template>
  </p>
  <p v-else-if="credit" class="art-credit" data-track="off">
    Illustration by
    <a :href="credit.url" target="_blank" rel="noopener">{{ credit.author }}</a
    >,
    <a :href="credit.licenseUrl" target="_blank" rel="noopener">{{ credit.license }}</a>
  </p>
</template>

<style scoped lang="scss">
.art-credit {
  margin: 0;
  font-size: 12px;
  color: var(--page-muted);

  a {
    color: inherit;
    text-decoration: underline;
  }
}
</style>
