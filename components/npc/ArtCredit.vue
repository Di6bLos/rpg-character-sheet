<script setup lang="ts">
import { portraitCredit } from '~/utils/monsterArt'

const props = defineProps<{ src: string | null | undefined }>()

const credit = computed(() => portraitCredit(props.src))
</script>

<template>
  <p v-if="credit" class="art-credit" data-track="off">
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
