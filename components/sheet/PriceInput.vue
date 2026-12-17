<script setup lang="ts">
// An optional price for a hand-written item: an amount and a coin, as copper on `v-model`.
import type { GameSystem } from '~/types'
import { COIN_DENOMS } from '~/utils/coins'

const props = defineProps<{ system: GameSystem; id: string }>()
const cp = defineModel<number>({ required: true })

const coins = computed(() => COIN_DENOMS[props.system].filter((d) => d.key !== 'ep'))
const amount = ref<number | ''>('')
const coin = ref<'pp' | 'gp' | 'sp' | 'cp'>('gp')
watch([amount, coin], () => {
  const worth = coins.value.find((d) => d.key === coin.value)?.cp ?? 100
  cp.value = Math.max(0, Math.round((Number(amount.value) || 0) * worth))
})
watch(cp, (v) => {
  if (!v) amount.value = ''
})
</script>

<template>
  <div class="field price">
    <label :for="id" class="caps">Price</label>
    <div class="price__row">
      <input
        :id="id"
        v-model.number="amount"
        class="input"
        type="number"
        inputmode="decimal"
        min="0"
        step="any"
        placeholder="—"
      />
      <select v-model="coin" class="input" aria-label="Coin">
        <option v-for="d in coins" :key="d.key" :value="d.key">{{ d.key }}</option>
      </select>
    </div>
  </div>
</template>

<style scoped lang="scss">
.price {
  width: 150px;
}

.price__row {
  display: flex;
  gap: 4px;

  input {
    min-width: 0;
    flex: 1;
  }

  select {
    width: 64px;
    padding-inline: 6px;
  }
}
</style>
