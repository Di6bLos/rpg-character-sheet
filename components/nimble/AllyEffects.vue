<script setup lang="ts">
// "Ally effects": what other heroes gave this one and it still holds (utils/nimbleAllyEffects.ts),
// at the top of the hero column on the board and the phone's Hero tab, and on the sheet. One chip
// each: what it is, who gave it and when it ends, the full text in its tooltip. Shield Wall's
// chip can be dropped (out of its 2 spaces). An ally's reroll the last roll can take shows here
// too ("Reroll with Lark's Inspiration", as in the dice tray); with Manual dice the chip asks
// for the new roll instead. Renders nothing while the hero holds none.
import type { NimbleAllyEffect, NimbleSheet } from '~/types/sheets'
import { allyChips, dropAllyEffect, spendAllyEffect, rerollLabel } from '~/utils/nimbleAllyEffects'

const emit = defineEmits<{ result: [line: string] }>()

const { draft, canEdit } = useSheet<NimbleSheet>()
const sheet = computed(() => draft.value.sheet)
const chips = computed(() => allyChips(sheet.value))
const { offers } = useAllyReroll()
const typing = ref<NimbleAllyEffect | null>(null)
const typed = ref<number | null>(null)
const uid = useId()

const rerolls = (e: NimbleAllyEffect) => e.key === 'inspiration' || e.key === 'reroll'

function drop(e: NimbleAllyEffect) {
  if (!canEdit.value) return
  dropAllyEffect(sheet.value, e)
  emit('result', `${e.key === 'shield-wall' ? 'Shield Wall' : 'Ally effect'} from ${e.from} ended.`)
}

function ask(e: NimbleAllyEffect) {
  typing.value = typing.value === e ? null : e
  typed.value = null
}

function keepTyped() {
  const e = typing.value
  const n = Math.floor(Number(typed.value))
  if (!canEdit.value || !e || !Number.isFinite(n) || n < 1) return
  spendAllyEffect(sheet.value, e.key, e.from)
  typing.value = null
  emit(
    'result',
    `${rerollLabel(e)}: rerolled a die to ${n}${e.adv ? ' (the better of two)' : ''}; keep either result${e.value ? `, +${e.value} damage on a rerolled attack (Heroic Ballad)` : ''}.${e.sure ? ' It can’t fail: the attack hits or the save succeeds (I’m So Famous!).' : ''}`,
  )
}
</script>

<template>
  <section
    v-if="chips.length"
    class="ally-fx"
    aria-label="Ally effects"
    data-track-area="Ally effects"
  >
    <span class="ally-fx__title">Ally effects</span>
    <ul class="ally-fx__list">
      <li v-for="c in chips" :key="`${c.effect.key}:${c.from}:${c.effect.status ?? ''}`">
        <UiTooltip :title="c.label" :sub="`From ${c.from}`" :text="c.does" :keys="c.until">
          <span class="ally-fx__chip" tabindex="0">
            <b>{{ c.label }}</b>
            <small>{{ c.from }} · {{ c.until }}</small>
          </span>
        </UiTooltip>
        <button
          v-if="c.effect.key === 'shield-wall'"
          type="button"
          class="ally-fx__x"
          :aria-label="`End ${c.label} from ${c.from} (out of its 2 spaces)`"
          :disabled="!canEdit"
          @click="drop(c.effect)"
        >
          ×
        </button>
        <button
          v-if="rerolls(c.effect) && sheet.ownDice"
          type="button"
          class="btn btn--ghost btn--sm ally-fx__use"
          :disabled="!canEdit"
          @click="ask(c.effect)"
        >
          Reroll a die
        </button>
      </li>
    </ul>
    <form v-if="typing" class="ally-fx__typed" @submit.prevent="keepTyped">
      <label :for="`${uid}-die`"
        >{{ rerollLabel(typing) }}: your new roll{{
          typing.adv ? ' (roll two, the better)' : ''
        }}</label
      >
      <input
        :id="`${uid}-die`"
        v-model.number="typed"
        class="input ally-fx__die"
        type="number"
        inputmode="numeric"
        min="1"
        max="20"
        required
      />
      <button type="submit" class="btn btn--sm" :disabled="!canEdit">Use it</button>
    </form>
    <div v-if="offers.length" class="ally-fx__offers">
      <button
        v-for="o in offers"
        :key="o.label"
        type="button"
        class="btn btn--sm ally-fx__reroll"
        :disabled="!canEdit"
        @click="o.use()"
      >
        ⟳ {{ o.label }}
      </button>
    </div>
  </section>
</template>

<style scoped lang="scss">
.ally-fx {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border: 1px solid color-mix(in srgb, var(--accent) 55%, transparent);
  border-radius: var(--radius-control);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
}

.ally-fx__title {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--accent-text);
}

.ally-fx__list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;

  li {
    display: flex;
    align-items: center;
    gap: 4px;
  }
}

.ally-fx__chip {
  display: inline-flex;
  flex-direction: column;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--accent);
  color: var(--on-accent);
  line-height: 1.2;
  cursor: help;

  b {
    font-size: 13px;
  }

  small {
    font-size: 11px;
    opacity: 0.85;
  }
}

.ally-fx__x {
  min-width: 28px;
  min-height: 28px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--text);
  font-size: 18px;
  cursor: pointer;
}

.ally-fx__typed {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 13px;
}

.ally-fx__die {
  width: 72px;
}

.ally-fx__offers {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.ally-fx__reroll {
  background: var(--accent);
  color: var(--on-accent);
  font-weight: 700;
}

@media (hover: none) and (pointer: coarse) {
  .ally-fx__x,
  .ally-fx__use,
  .ally-fx__reroll {
    min-width: 44px;
    min-height: 44px;
  }
}
</style>
