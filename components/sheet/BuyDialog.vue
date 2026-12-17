<script setup lang="ts">
// Confirms buying an item from a sheet's inventory: pay its price from the hero's coins
// (making change), or take it for free (found, a gift, the GM's call). Shared by the Nimble,
// 5e and PF2e inventories; the sheet pays and adds the item on `confirm`.
import type { GameSystem } from '~/types'
import { type Coins, coinsLabel, payCoins, priceText, toCp } from '~/utils/coins'

const props = defineProps<{
  system: GameSystem
  coins: Coins | undefined
  /** What's being bought, e.g. "2 × Healing Potion". */
  what: string
  /** The whole price in copper. */
  priceCp: number
}>()
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ confirm: [paid: boolean] }>()

const have = computed(() => toCp(props.coins, props.system))
const short = computed(() => props.priceCp > have.value)
const price = computed(() => priceText(props.priceCp, props.system))
const after = computed(() => {
  const left = payCoins({ ...props.coins }, props.priceCp, props.system)
  return left ? coinsLabel(left, props.system) : ''
})

function choose(paid: boolean) {
  if (paid && short.value) return
  emit('confirm', paid)
  open.value = false
}
</script>

<template>
  <UiDialog v-model="open" title="Buy this item?" width="460px" sheet>
    <div class="stack" style="gap: 10px">
      <p>
        <strong>{{ what }}</strong> costs <strong>{{ price }}</strong
        >.
      </p>
      <p class="small muted">
        You have {{ have ? coinsLabel(coins, system) : 'no coins'
        }}<template v-if="!short"> · you’ll have {{ after === '—' ? 'no coins' : after }}</template
        >.
      </p>
      <p v-if="short" class="small buy__short" role="alert">
        Not enough coins to pay for it. You can still take it for free.
      </p>
    </div>
    <template #actions>
      <button type="button" class="btn btn--ghost" @click="open = false">Cancel</button>
      <button type="button" class="btn btn--ghost" @click="choose(false)">It was free</button>
      <button
        type="button"
        class="btn"
        :disabled="short"
        :aria-disabled="short"
        @click="choose(true)"
      >
        Buy for {{ price }}
      </button>
    </template>
  </UiDialog>
</template>

<style scoped lang="scss">
.buy__short {
  color: var(--danger-text);
}
</style>
