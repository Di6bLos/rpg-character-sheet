<script setup lang="ts">
// After a buff or healing spell, in a campaign: pick a seated ally and send them the healing
// or the buff (useAllySend); their own sheet applies it. Shown beside the spell's "Heal
// yourself" / "on yourself" offers on every system's sheet; renders nothing outside a
// campaign or with no one else seated. `sent` carries the caster's line and what went, only once
// the row went in; a failed send says so here and keeps the offer, so it can be tried again.
import type { DyingHeal } from '~/composables/useAllySend'
import type { AllyEffect } from '~/utils/allyEffects'

const props = defineProps<{
  /** The spell, for the lines ("Heal: Bram regains 7 HP."). */
  spell: string
  heal?: number
  /** Healing that counts more on a Dying ally (Merciful Healing), checked when it's sent. */
  dying?: DyingHeal | null
  effect?: (AllyEffect & { label: string }) | null
  disabled?: boolean
}>()
const emit = defineEmits<{ sent: [line: string, what: 'heal' | 'effect'] }>()

const uid = useId()
const { allies, heal: sendHeal, give } = useAllySend()
const to = ref('')
const busy = ref(false)
const failed = ref('')

watch(
  allies,
  (list) => {
    if (!list.some((a) => a.id === to.value)) to.value = list[0]?.id ?? ''
  },
  { immediate: true },
)

const name = computed(() => allies.value.find((a) => a.id === to.value)?.name ?? '')

async function send(what: 'heal' | 'effect') {
  if (!to.value || busy.value) return
  busy.value = true
  failed.value = ''
  try {
    const r =
      what === 'heal'
        ? await sendHeal(to.value, props.heal ?? 0, props.spell, props.dying)
        : props.effect
          ? await give(to.value, props.effect, props.effect.label)
          : null
    if (r?.ok) emit('sent', r.line, what)
    else if (r?.line) failed.value = r.line
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div
    v-if="allies.length && (heal || effect)"
    class="ally-offer"
    role="group"
    :aria-label="`${spell} on an ally`"
  >
    <label class="sr-only" :for="`${uid}-to`">Ally</label>
    <select :id="`${uid}-to`" v-model="to" class="input ally-offer__to">
      <option v-for="a in allies" :key="a.id" :value="a.id">{{ a.name }}</option>
    </select>
    <button
      v-if="heal"
      type="button"
      class="btn btn--ghost btn--sm"
      :disabled="disabled || busy || !to"
      @click="send('heal')"
    >
      Heal {{ name }} {{ heal }} HP
    </button>
    <button
      v-if="effect"
      type="button"
      class="btn btn--ghost btn--sm"
      :disabled="disabled || busy || !to"
      @click="send('effect')"
    >
      {{ effect.label }} on {{ name }}
    </button>
    <p v-if="failed" class="ally-offer__failed" role="alert">{{ failed }}</p>
  </div>
</template>

<style scoped lang="scss">
.ally-offer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.ally-offer__failed {
  flex-basis: 100%;
  margin: 0;
  font-size: 0.875rem;
  color: var(--danger-ink);
}

.ally-offer__to {
  width: auto;
  max-width: 180px;
  min-height: 32px;
  padding: 2px 8px;
}

@media (hover: none) and (pointer: coarse) {
  .ally-offer__to,
  .ally-offer .btn {
    min-height: 44px;
  }
}
</style>
