<script setup lang="ts">
// A PF2e hero's HP in the battle board's hero column, the Nimble and 5e HeroHp's twin: the
// draggable bar with temp HP, an amount with − (damage) and + (healing), Crit and Shield Block
// for the next damage (the raised shield's Hardness, Player Core p. 262), temp HP, then at 0 HP
// or with any of them on Dying (to death, doomed bringing it sooner), Wounded and Doomed with the
// recovery check and Heroic Recovery. Same rules and state as the sheet's Vitals
// (usePf2eVitals, Player Core pp. 406–413); typed damage and healing (the type meets the hero's
// immunities, weaknesses and resistances, p. 408) fold under it, so Crit and Shield Block apply
// there too. The last of those results shows beneath.
import { PF2E_DAMAGE_TYPES } from '~/utils/pf2eDamage'
import { recoveryDc } from '~/utils/pf2ePlay'

const {
  canEdit,
  sheet,
  dead,
  dying,
  maxHp,
  hpTone,
  crit,
  block,
  shieldUp,
  blockProblem,
  takes,
  hpState,
  hurt,
  mend,
  changeHp,
  healOne,
  adjustTemp,
  dyingMax,
  death,
  TRACK_MAX,
  setTrack,
  typingRecovery,
  recover,
  heroic,
  revive,
  resultIn,
  amount: typedAmount,
  dmgType,
  fromSpell,
  tradition,
  spellMatters,
  traditionMatters,
  typedHurt,
  typedHeal,
} = usePf2eVitals()

const uid = useId()
const amount = ref<number | null>(null)

/** What − and + apply: the amount typed, whole (1 when empty). */
const step = computed(() => Math.max(1, Math.floor(Number(amount.value) || 1)))

/** − deals the amount as damage, + heals it; an empty field means 1 (a quiet +1). */
function apply(by: 1 | -1) {
  const typed = !!amount.value
  if (by < 0) hurt(step.value)
  else if (typed) mend(step.value)
  else healOne()
  amount.value = null
}

const showTracks = computed(
  () =>
    sheet.value.hp === 0 ||
    sheet.value.dying > 0 ||
    sheet.value.wounded > 0 ||
    (sheet.value.doomed ?? 0) > 0,
)
const TRACKS = [
  { key: 'wounded' as const, label: 'Wounded' },
  { key: 'doomed' as const, label: 'Doomed' },
]
const last = computed(() => resultIn('vit:hp'))
</script>

<template>
  <div class="hp">
    <div v-if="dead" class="notice notice--error hp__notice" role="alert">
      <strong>Dying {{ sheet.dying }}: your hero has died.</strong>
      <button
        type="button"
        class="btn btn--sm"
        :disabled="!canEdit"
        title="The Resurrect ritual's success (Player Core p. 394): 1 HP, clumsy 1, drained 1 and enfeebled 1 for a week"
        @click="revive"
      >
        Resurrect
      </button>
    </div>
    <div v-else-if="dying" class="notice notice--error hp__notice" role="alert">
      <span
        ><strong>Dying {{ sheet.dying }}.</strong> You die at dying {{ death }}. Roll a recovery
        check (DC {{ recoveryDc(sheet) }}) at the start of your turn.</span
      >
    </div>

    <div class="hp__head">
      <span class="sect">Hit points</span>
      <span class="hp__value" aria-live="polite">
        {{ sheet.hp }}<span> / {{ maxHp }}</span>
        <b v-if="sheet.tempHp" class="hp__temp">+{{ sheet.tempHp }} temp</b>
      </span>
    </div>
    <SheetHpBar
      :hp="sheet.hp"
      :max="maxHp"
      :temp="sheet.tempHp"
      :tone="hpTone"
      :disabled="!canEdit || dead"
      :takes="takes"
      @change="changeHp"
    />
    <div class="hp__ctl">
      <button
        type="button"
        class="step step--xs"
        :aria-label="`Take ${step} damage`"
        :disabled="!canEdit"
        @click="apply(-1)"
      >
        −
      </button>
      <label class="sr-only" :for="`${uid}-amt`">HP amount</label>
      <input
        :id="`${uid}-amt`"
        v-model.number="amount"
        class="input hp__amt"
        type="number"
        min="1"
        inputmode="numeric"
        placeholder="amount"
        :disabled="!canEdit"
      />
      <button
        type="button"
        class="step step--xs"
        :aria-label="`Heal ${step}`"
        :disabled="!canEdit || dead"
        @click="apply(1)"
      >
        +
      </button>
      <button
        type="button"
        class="btn btn--ghost btn--sm hp__crit"
        :aria-pressed="crit"
        :title="`Your next damage is from a critical hit (at 0 HP: dying ${2 + sheet.wounded})`"
        :disabled="!canEdit"
        @click="crit = !crit"
      >
        Crit
      </button>
    </div>
    <div v-if="shieldUp" class="hp__react">
      <button
        type="button"
        class="btn btn--ghost btn--sm hp__crit hp__block"
        :aria-pressed="block"
        :title="
          blockProblem ||
          'Your reaction: the raised shield takes up to its Hardness, then you both take the rest'
        "
        :disabled="!canEdit || !!blockProblem"
        @click="block = !block"
      >
        Shield Block
      </button>
    </div>
    <div class="hp__row">
      <span class="hp__hint">{{ hpState }}</span>
      <span class="hp__tempctl">
        <span class="hp__hint">Temp</span>
        <button
          type="button"
          class="step hp__mini"
          aria-label="Lower temp HP"
          :disabled="!canEdit || !sheet.tempHp"
          @click="adjustTemp(-1)"
        >
          −
        </button>
        <span class="hp__num">{{ sheet.tempHp ?? 0 }}</span>
        <button
          type="button"
          class="step hp__mini"
          aria-label="Raise temp HP"
          :disabled="!canEdit"
          @click="adjustTemp(1)"
        >
          +
        </button>
      </span>
    </div>

    <div v-if="showTracks" class="hp__tracks">
      <div class="hp__row">
        <span class="hp__hint">Dying {{ sheet.dying }} / {{ death }}</span>
        <span class="hp__pips" role="group" :aria-label="`Dying ${sheet.dying}`">
          <button
            v-for="n in dyingMax"
            :key="n"
            type="button"
            class="track"
            :class="{ 'is-doomed': n > death }"
            :aria-label="n > death ? `Dying ${n}: doomed brings death sooner` : `Dying ${n}`"
            :aria-pressed="sheet.dying >= n"
            :disabled="!canEdit || (n > death && sheet.dying < n)"
            @click="setTrack('dying', n)"
          />
        </span>
      </div>
      <div v-for="t in TRACKS" :key="t.key" class="hp__row">
        <span class="hp__hint">{{ t.label }} {{ sheet[t.key] ?? 0 }}</span>
        <span class="hp__pips" role="group" :aria-label="`${t.label} ${sheet[t.key] ?? 0}`">
          <button
            v-for="n in TRACK_MAX"
            :key="n"
            type="button"
            class="track track--soft"
            :aria-label="`${t.label} ${n}`"
            :aria-pressed="(sheet[t.key] ?? 0) >= n"
            :disabled="!canEdit"
            @click="setTrack(t.key, n)"
          />
        </span>
      </div>
      <div v-if="dying" class="hp__btns">
        <button
          type="button"
          class="btn btn--sm"
          :disabled="!canEdit"
          :title="`A flat check against DC ${recoveryDc(sheet)} (p. 411)`"
          @click="recover()"
        >
          Recovery check
        </button>
        <button
          type="button"
          class="btn btn--ghost btn--sm"
          :disabled="!canEdit || sheet.heroPoints < 1"
          :title="
            sheet.heroPoints < 1
              ? 'No Hero Points left'
              : 'Spend all your Hero Points to stabilize at 0 HP (p. 413)'
          "
          @click="heroic"
        >
          Heroic recovery
        </button>
      </div>
      <NimbleDiceEntry
        v-if="typingRecovery"
        label="d20 you rolled"
        action="Recovery check"
        :disabled="!canEdit"
        @submit="recover"
      />
    </div>

    <details class="hp__typed">
      <summary>Typed damage &amp; healing</summary>
      <form class="hp__typedform" @submit.prevent="typedHurt">
        <label class="sr-only" :for="`${uid}-typed`">Damage or healing</label>
        <input
          :id="`${uid}-typed`"
          v-model.number="typedAmount"
          class="input hp__amt hp__typedn"
          type="number"
          inputmode="numeric"
          min="1"
          placeholder="HP"
          :disabled="!canEdit"
        />
        <label class="sr-only" :for="`${uid}-type`">Damage type</label>
        <select
          :id="`${uid}-type`"
          v-model="dmgType"
          class="input hp__type"
          :disabled="!canEdit"
          title="Damage type, for your immunities, weaknesses and resistances"
        >
          <option value="">Untyped</option>
          <option v-for="t in PF2E_DAMAGE_TYPES" :key="t" :value="t">{{ t }}</option>
        </select>
        <button type="submit" class="btn btn--sm" :disabled="!canEdit || !typedAmount">
          Damage
        </button>
        <button
          type="button"
          class="btn btn--ghost btn--sm"
          :disabled="!canEdit || !typedAmount || dead"
          :title="dead ? 'Your hero has died' : undefined"
          @click="typedHeal"
        >
          Heal
        </button>
        <label v-if="spellMatters" class="hp__check" title="A resistance of yours is to spells">
          <input v-model="fromSpell" type="checkbox" :disabled="!canEdit" />
          From a spell
        </label>
        <template v-if="fromSpell && traditionMatters">
          <label class="sr-only" :for="`${uid}-trad`">The spell's tradition</label>
          <select :id="`${uid}-trad`" v-model="tradition" class="input hp__type">
            <option value="">Tradition?</option>
            <option v-for="t in ['Arcane', 'Divine', 'Occult', 'Primal']" :key="t" :value="t">
              {{ t }}
            </option>
          </select>
        </template>
      </form>
    </details>
    <p v-if="last" class="hp__last" role="status">{{ last }}</p>
  </div>
</template>

<style scoped lang="scss">
@use '../../../assets/styles/battle-hp';

.hp__react,
.hp__btns {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.hp__block[aria-pressed='true'] {
  background: color-mix(in srgb, var(--secondary) 16%, transparent);
  color: var(--page-text);
  border-color: var(--secondary);
}

.hp__tracks {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.hp__pips {
  display: inline-flex;
  gap: 6px;
}

.track {
  width: 16px;
  height: 16px;
  padding: 0;
  border-radius: 50%;
  border: 1px solid var(--line-strong);
  background: transparent;

  &[aria-pressed='true'] {
    background: var(--danger);
    border-color: var(--danger);
  }

  &--soft[aria-pressed='true'] {
    background: var(--warn-text);
    border-color: var(--warn-text);
  }

  &.is-doomed {
    border-style: dashed;
    opacity: 0.55;
  }
}

.hp__typed > summary {
  min-height: 28px;
  display: flex;
  align-items: center;
  font-size: 12px;
  font-weight: 600;
  color: var(--page-soft);
  cursor: pointer;
}

.hp__typedform {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
}

.hp__typedn {
  width: 72px;
}

.hp__type {
  width: auto;
  min-width: 0;
  flex: 1 1 100px;
  min-height: 32px;
  padding: 4px 8px;
  text-transform: capitalize;
}

.hp__check {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 600;

  input {
    accent-color: var(--accent);
  }
}

.hp__last {
  margin: 0;
  font-size: 12px;
  color: var(--page-soft);
}

@media (pointer: coarse) {
  .hp__pips {
    gap: 8px;
  }

  .track {
    position: relative;
    width: 44px;
    height: 44px;
    border: 0;
    background: transparent;

    &::before {
      content: '';
      position: absolute;
      inset: 13px;
      border-radius: 50%;
      border: 1px solid var(--line-strong);
    }

    &.is-doomed::before {
      border-style: dashed;
    }

    &[aria-pressed='true'] {
      background: transparent;

      &::before {
        background: var(--danger);
        border-color: var(--danger);
      }
    }

    &--soft[aria-pressed='true']::before {
      background: var(--warn-text);
      border-color: var(--warn-text);
    }
  }

  .hp__react .btn,
  .hp__btns .btn,
  .hp__typedform .btn,
  .hp__typed > summary,
  .hp__check,
  .hp__type {
    min-height: 44px;
  }
}
</style>
