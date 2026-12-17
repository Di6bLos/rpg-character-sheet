<script setup lang="ts">
// One action on the battle board: element dot, name, cost (action pips, mana), dice and
// one detail, with the full text, costs and the reason it's greyed out in a tooltip.
// A click does what the sheet's button does (through `guarded`, so a dimmed tile does
// nothing); a tile with picks (Opportunity Attack, Help, Tethercoil's modes, a Nimble spell's
// other costs) opens a picker of them instead. A tile that spends an amount the player picks
// (readied Mana Dice, the upcast tier, a 5e slot, an "any amount" pool) has a "− N +" on its
// face (BattleTileStep) beside the button; on a phone that stays in the details sheet. The corner button (desktop)
// opens the full card, ActionDetails: the rules text, "Upgraded by" with its Use buttons, the
// damage through the target's armor, odds, mishap, the upcast or 5e cast-with control, the
// toggles (BattleGrips: 5e grips, Sneak Attack and riders; Nimble's +1d4, a target
// status), readied Mana Dice, the picks and a Use button; its label names what's set ("T2",
// "2H", "2d4"). A 5e tile shows its cost ("Bonus Action") where a Nimble one shows its action
// pips. On touch a tap only opens the details (a bottom sheet on a phone, a popover
// elsewhere); the tile then renders no tooltip, corner button or picker of its own.
import type { FunctionalComponent } from 'vue'
import type { BattleTile } from '~/composables/useBattleActions'
import { guarded, keyedText, oddsLine, tileSteps, tileSub } from '~/utils/battleActions'

const props = defineProps<{
  action: BattleTile
  /** Show why it can't be used under the name (the All and category filters). */
  showReason?: boolean
  readonly?: boolean
  /** Phone layout: the details open as a bottom sheet instead of a popover. */
  sheet?: boolean
}>()
/** Its details opened or closed (touch). */
const emit = defineEmits<{ details: [open: boolean] }>()

const { touch } = useBoardLayout()

const a = computed(() => props.action)
const off = computed(() => props.readonly || a.value.unavailable !== '')

const tone = computed(() => {
  if (a.value.kind === 'spell' && a.value.school) return a.value.school
  if (a.value.kind === 'reaction') return 'react'
  if (a.value.kind === 'weapon') return 'weapon'
  return 'ability'
})

const sub = computed(() => tileSub(a.value))
/** The face's steppers; a phone's two-column tiles leave them to the details sheet. */
const steps = computed(() => (props.sheet ? [] : tileSteps(a.value)))

const gripsOn = computed(() => a.value.grips?.filter((g) => g.on) ?? [])
/** What the toggles are called: a 5e weapon's grip, else options (+1d4, a target status). */
const gripWord = computed(() => (a.value.kind === 'weapon' && a.value.cost ? 'Grip' : 'Options'))
/** The grips button's label: the one toggle on ("2H"), how many, or "Grip" / "Options". */
const gripShort = computed(() => {
  const on = gripsOn.value
  if (on.length > 1) return `${on.length} on`
  return on[0]?.short ?? gripWord.value
})

const keys = computed(() => {
  const n = a.value.actions
  return [
    a.value.cost ?? (n ? `${n} ${n === 1 ? 'action' : 'actions'}` : 'No action'),
    a.value.castWith?.options.find((o) => o.key === a.value.castWith?.at)?.label ?? '',
    a.value.oddsText ?? oddsLine(a.value.odds),
    gripsOn.value.map((g) => g.label).join(', '),
    a.value.mana ? `${a.value.mana} mana` : '',
    a.value.unavailable ||
      (touch.value ? 'Tap for details' : a.value.choices ? 'Click to choose' : 'Click to use'),
  ]
    .filter(Boolean)
    .join(' · ')
})

const pips = computed(() => (a.value.cost ? 0 : Math.min(3, a.value.actions)))
/** A 5e cost as the tile's tag: "Attack action" → "Attack", "Bonus Action" → "Bonus". */
const costTag = computed(() => a.value.cost?.replace(/ [Aa]ction$/, '') ?? '')

const btn = ref<HTMLButtonElement | null>(null)
const upBtn = ref<HTMLButtonElement | null>(null)
const picking = ref(false)
const details = ref(false)

/**
 * The corner button's label: what's set on the tile (the upcast tier "T2", a 5e cast "L2", the
 * toggles on, readied Mana Dice "2d4") unless a face stepper shows it, else ⋯; it opens the
 * details on desktop.
 */
const corner = computed(() => {
  const x = a.value
  // What a face stepper already shows isn't repeated here.
  if (steps.value.length) return gripsOn.value.length ? gripShort.value : '⋯'
  if (x.castWith && x.castWith.options.length > 1) return x.castWith.short
  if (x.upcast) return `T${x.upcast.at}`
  if (x.amount) return `×${x.amount.at}`
  if (gripsOn.value.length) return gripShort.value
  if (x.manaDice?.at) return `${x.manaDice.at}d${x.manaDice.die}`
  return '⋯'
})
const cornerSay = computed(() =>
  [
    a.value.castWith?.options.find((o) => o.key === a.value.castWith?.at)?.label ?? '',
    a.value.upcast ? `tier ${a.value.upcast.at}` : '',
    a.value.amount ? `spend ${a.value.amount.at}` : '',
    gripsOn.value.map((g) => g.label).join(', '),
    a.value.manaDice?.at ? `${a.value.manaDice.at} ${a.value.manaDice.label} readied` : '',
  ]
    .filter(Boolean)
    .join(', '),
)
// Actions keeps a tile with open details in Ready now while it is unusable.
watch(details, (on) => emit('details', on))

/** Stands in for the tooltip on touch: renders the tile button alone. */
const Bare: FunctionalComponent = (_, { slots }) => slots.default?.()
const Tooltip = resolveComponent('UiTooltip')
const wrap = computed(() => (touch.value ? Bare : Tooltip))
const tipProps = computed(() =>
  touch.value
    ? {}
    : {
        title: a.value.name,
        sub: sub.value,
        text: [
          keyedText(a.value.desc, a.value.keyValue),
          a.value.upgrades && `Upgraded by: ${a.value.upgrades.names.join(', ')}.`,
        ]
          .filter(Boolean)
          .join(' '),
        keys: keys.value,
      },
)

function onClick() {
  if (touch.value) {
    details.value = !details.value
    return
  }
  if (props.readonly) return
  if (a.value.choices) {
    // A dimmed tile opens nothing, but still closes a picker it opened before it dimmed
    // (the picker leaves clicks on its own tile to this handler).
    if (!off.value || picking.value) picking.value = !picking.value
    return
  }
  guarded(a.value)
}
</script>

<template>
  <div
    class="act"
    :class="{ 'act--off': off, 'act--react': a.group === 'react', 'act--steps': steps.length }"
  >
    <component :is="wrap" v-bind="tipProps">
      <button
        ref="btn"
        type="button"
        class="act__btn"
        :aria-disabled="off || undefined"
        :aria-haspopup="touch ? 'dialog' : a.choices ? 'true' : undefined"
        :aria-expanded="touch ? details : a.choices ? picking : undefined"
        @click="onClick"
      >
        <span class="act__top">
          <span class="act__name"
            ><i class="act__dot" :class="`act__dot--${tone}`" aria-hidden="true" />{{
              a.name
            }}</span
          >
          <span v-if="pips" class="act__pips" role="img" :aria-label="`${a.actions} actions`">
            <i v-for="n in pips" :key="n" />
          </span>
          <span v-else-if="costTag" class="act__cost">{{ costTag }}</span>
        </span>
        <span v-if="a.dice || a.detail || a.mana || !touch" class="act__meta">
          <span v-if="a.dice" class="act__dice">{{ a.dice }}</span>
          <span v-if="a.mana" class="act__mana">{{ a.mana }} mana</span>
          <span v-if="a.detail" class="act__detail">{{ a.detail }}</span>
        </span>
        <span v-if="showReason && off" class="act__why">{{ a.unavailable }}</span>
      </button>
    </component>
    <button
      v-if="!touch"
      ref="upBtn"
      type="button"
      class="act__up"
      :class="{
        'act__up--on':
          gripsOn.length ||
          (!steps.length && ((a.manaDice?.at ?? 0) > 0 || (a.amount?.at ?? 1) > 1)),
      }"
      :aria-label="`Details and options for ${a.name}${cornerSay ? `: ${cornerSay}` : ''}`"
      aria-haspopup="dialog"
      :aria-expanded="details"
      :title="`Details and options${cornerSay ? ` (${cornerSay})` : ''}`"
      @click="details = !details"
    >
      {{ corner }}
    </button>

    <div v-if="steps.length" class="act__steps">
      <BattleTileStep
        v-for="st in steps"
        :key="st.key"
        :step="st"
        :name="a.name"
        :disabled="readonly"
      />
    </div>

    <BattleActionDetails
      v-model="details"
      :action="a"
      :anchor="touch ? btn : upBtn"
      :mode="sheet ? 'sheet' : 'popover'"
      :readonly="readonly"
    />
    <BattleActionPicker
      v-if="a.choices && !touch"
      v-model="picking"
      :choices="a.choices"
      :anchor="btn"
      :name="a.name"
    />
  </div>
</template>

<style scoped lang="scss">
.act {
  position: relative;
  min-width: 0;
}

.act__btn {
  width: 100%;
  height: 100%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 7px 9px;
  text-align: left;
  border: 1px solid var(--line);
  border-radius: min(var(--radius-control), 8px);
  background: var(--inset);
  color: var(--page-text);
  font: inherit;
  cursor: pointer;
  transition:
    border-color 0.12s,
    background 0.12s;

  &:hover,
  &:focus-visible {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 8%, var(--inset));
  }

  &:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  &[aria-disabled='true'] {
    cursor: not-allowed;
  }
}

.act--react .act__btn {
  border-style: dashed;
}

.act--off .act__btn {
  opacity: 0.5;

  &:hover,
  &:focus-visible {
    opacity: 0.75;
  }
}

// Room for the steppers along the bottom, left of the corner button.
.act--steps .act__btn {
  padding-bottom: 31px;
}

.act__steps {
  position: absolute;
  left: 5px;
  right: 36px;
  bottom: 5px;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  pointer-events: none;

  > * {
    pointer-events: auto;
  }
}

@media (pointer: coarse) {
  .act--steps .act__btn {
    padding-bottom: 55px;
  }

  .act__steps {
    right: 5px;
  }
}

// Room for the tier button in the bottom-right corner.
.act:has(.act__up) .act__meta {
  padding-right: 30px;
}

.act__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}

.act__name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
  font-weight: 600;
}

.act__dot {
  display: inline-block;
  width: 7px;
  height: 7px;
  margin-right: 6px;
  border-radius: 50%;
  vertical-align: 1px;
  background: var(--page-soft);

  &--fire {
    background: var(--danger);
  }

  &--ice {
    background: var(--secondary);
  }

  &--lightning {
    background: var(--warn-text);
  }

  &--wind {
    background: color-mix(in srgb, var(--secondary) 55%, var(--page-text));
  }

  &--radiant,
  &--ability {
    background: var(--accent);
  }

  &--necrotic {
    background: color-mix(in srgb, var(--danger) 45%, var(--secondary));
  }

  &--react {
    background: transparent;
    border: 1.5px solid var(--page-muted);
  }
}

.act__pips {
  flex: none;
  display: inline-flex;
  gap: 2px;

  i {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--accent) 70%, var(--page-text));
  }
}

.act__cost {
  flex: none;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--page-soft);
  white-space: nowrap;
}

.act__mana {
  flex: none;
  font-size: 11px;
  font-weight: 600;
  // The readable accent (the ink variant inside a panel), pulled toward the text colour
  // so it stays at AA on inset and tinted tiles too.
  color: color-mix(in srgb, var(--accent-text) 60%, var(--page-text));
  white-space: nowrap;
}

.act__meta {
  display: flex;
  gap: 8px;
  min-width: 0;
  font-size: 11px;
  color: var(--page-muted);
}

.act__dice {
  flex: none;
  font-weight: 600;
  color: var(--page-text);
  font-variant-numeric: tabular-nums;
}

.act__detail {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.act__why {
  font-size: 10.5px;
  color: color-mix(in srgb, var(--warn-text) 55%, var(--page-text));
}

.act__up {
  position: absolute;
  bottom: 5px;
  right: 5px;
  min-width: 26px;
  height: 20px;
  padding: 0 4px;
  border-radius: 6px;
  border: 1px solid var(--line-strong);
  background: var(--field);
  color: var(--page-soft);
  font-size: 10.5px;
  font-weight: 700;

  &:hover,
  &[aria-expanded='true'] {
    border-color: var(--accent);
    color: var(--page-text);
  }

  &--on {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 18%, var(--field));
    color: var(--page-text);
  }
}

.act__upcast {
  min-width: 200px;
}
</style>
