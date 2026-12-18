<script setup lang="ts">
// One roll in the dice tray: its own 3D table (`useDiceBoxes`) throwing the dice onto the
// rolled values, one more die per step of advantage or disadvantage (the dropped ones fade),
// Nimble's Primary Die in its own colour, a crit's explosions thrown after one at a time, then
// the strip, CRIT or MISS, the total and the app's result line. Headed by who rolled and what
// for. A click on it or its × closes it.
import type { DiceSlot } from '~/composables/useDiceBoxes'
import type { StackRoll } from '~/utils/diceStack'
import { diceOf, notation, oddsText, strip, type DieRole, type TrayDie } from '~/utils/diceTray'

const props = defineProps<{
  roll: StackRoll
  /** The only panel: it fills the screen, as the tray always did. */
  solo: boolean
  /** The newest panel, the one Esc closes. */
  newest: boolean
  /** An ally's rerolls this roll can take ("Reroll with Lark's Inspiration"). */
  rerolls?: readonly { label: string; use: () => void }[]
}>()
const emit = defineEmits<{ settled: []; close: []; reroll: [use: () => void] }>()

const TAGS: Partial<Record<DieRole, string>> = { dropped: 'Dropped', crit: 'Crit' }

const boxes = useDiceBoxes()
const stage = ref<HTMLElement | null>(null)
const view = ref<HTMLElement | null>(null)
const settled = ref(false)
/** Width over height of the table when thrown; the canvas keeps it if the panel reflows. */
const aspect = ref(1)
/** Tags in percent of the table, so they stay on their dice as the canvas scales. */
const tags = ref<{ x: number; y: number; text: string; role: DieRole }[]>([])
const stageId = `dice-stage-${props.roll.id}`
let slot: DiceSlot | null = null
let gone = false

const heading = computed(() => (props.roll.from ? `${props.roll.from} rolled` : 'You'))
const label = computed(() => props.roll.outcome?.label ?? '')
const outcome = computed(() => props.roll.outcome)

/** Tags the dropped and crit dice where they landed, and fades the dropped ones. */
function mark(s: DiceSlot, dice: TrayDie[]) {
  const b = s.box
  tags.value = dice.flatMap((d, i) => {
    const mesh = b.diceList[i]
    const text = TAGS[d.role]
    if (!mesh || !text) return []
    if (d.role === 'dropped')
      for (const m of [mesh.material].flat()) {
        m.transparent = true
        m.opacity = 0.3
      }
    const at = mesh.position.clone().project(b.camera)
    return [{ x: ((at.x + 1) / 2) * 100, y: ((1 - at.y) / 2) * 100, text, role: d.role }]
  })
  b.renderer.render(b.scene, b.camera)
}

async function throwDice() {
  const rect = stage.value?.getBoundingClientRect()
  if (rect?.width && rect.height) aspect.value = rect.width / rect.height
  await nextTick()
  const list = props.roll.rolls
  const dice = diceOf(list)
  try {
    if (!view.value) return
    const style = getComputedStyle(view.value)
    const s = await boxes.acquire(
      view.value,
      style.getPropertyValue('--die').trim(),
      style.getPropertyValue('--primary-die').trim(),
    )
    if (gone) return boxes.release(s)
    slot = s
    s.primaryAt = new Set(dice.flatMap((d, i) => (d.role === 'primary' ? [i] : [])))
    await s.box.roll(notation(dice))
    const blasts = list.flatMap((r) =>
      r.explosions.map((value) => ({ sides: r.sides, value, role: 'crit' as DieRole })),
    )
    for (const blast of blasts) {
      if (gone) return
      await s.box.add(notation([blast]))
      dice.push(blast)
    }
    if (gone) return
    mark(s, dice)
  } catch {
    // No WebGL: the strip below still shows the roll.
  }
  if (gone) return
  settled.value = true
  emit('settled')
}

onMounted(() => void throwDice())
onBeforeUnmount(() => {
  gone = true
  if (slot) boxes.release(slot)
  slot = null
})
</script>

<template>
  <section
    class="panel-roll"
    :class="{ 'panel-roll--solo': solo }"
    :aria-label="`${heading}${label ? `: ${label}` : ''}`"
    @click="emit('close')"
  >
    <div ref="stage" class="panel-roll__stage">
      <div :id="stageId" ref="view" class="panel-roll__view" :style="{ '--ar': aspect }">
        <span
          v-for="(t, i) in tags"
          :key="i"
          class="panel-roll__tag"
          :class="`panel-roll__tag--${t.role}`"
          :style="{ left: `${t.x}%`, top: `${t.y}%` }"
          aria-hidden="true"
          >{{ t.text }}</span
        >
      </div>
    </div>
    <header class="panel-roll__head">
      <p class="panel-roll__from">
        {{ heading }}<span v-if="label" class="panel-roll__label">{{ label }}</span>
      </p>
      <button
        type="button"
        class="panel-roll__close"
        aria-label="Close this roll"
        @click.stop="emit('close')"
      >
        ×
      </button>
    </header>
    <div class="panel-roll__results" role="status" aria-live="polite" @click.stop>
      <template v-if="settled">
        <div v-for="(r, k) in roll.rolls" :key="k" class="panel-roll__roll">
          <strong v-if="r.miss" class="panel-roll__call panel-roll__call--miss">Miss</strong>
          <strong v-else-if="r.crit" class="panel-roll__call panel-roll__call--crit">Crit!</strong>
          <div class="panel-roll__dice">
            <span
              v-for="(d, i) in strip(r)"
              :key="i"
              class="panel-roll__die"
              :class="`panel-roll__die--${d.role}`"
              :title="`d${d.sides}${d.role === 'primary' ? ', Primary Die' : d.role === 'dropped' ? ', dropped' : d.role === 'crit' ? ', crit' : ''}`"
              >{{ d.value }}</span
            >
            <span v-if="r.mod" class="panel-roll__mod">{{ r.mod > 0 ? `+${r.mod}` : r.mod }}</span>
          </div>
          <span
            v-if="!r.bare"
            class="panel-roll__total"
            :class="{ 'panel-roll__total--dice': outcome?.total != null }"
            :title="outcome?.total != null ? 'The dice and their modifier' : undefined"
            >{{ outcome?.total != null ? `= ${r.total}` : r.total }}</span
          >
          <small v-if="r.odds" class="panel-roll__odds">{{ oddsText(r.odds) }}</small>
        </div>
        <div v-if="outcome" class="panel-roll__outcome">
          <div v-if="outcome.total != null" class="panel-roll__final">
            <span>{{ outcome.label || 'Total' }}</span>
            <strong>{{ outcome.total }}</strong>
          </div>
          <strong
            v-if="outcome.degree"
            class="panel-roll__call"
            :class="{
              'panel-roll__call--crit': /^critical (?:success|hit)/i.test(outcome.degree),
              'panel-roll__call--miss': /fail|miss/i.test(outcome.degree),
            }"
            >{{ outcome.degree }}</strong
          >
          <p class="panel-roll__detail">{{ outcome.detail }}</p>
        </div>
        <div v-if="rerolls?.length" class="panel-roll__rerolls">
          <button
            v-for="o in rerolls"
            :key="o.label"
            type="button"
            class="btn btn--sm panel-roll__reroll"
            @click.stop="emit('reroll', o.use)"
          >
            <span aria-hidden="true">⟳</span> {{ o.label }}
          </button>
        </div>
        <small v-if="solo" class="panel-roll__hint">{{
          roll.from
            ? 'Closes by itself, or click it'
            : newest
              ? 'Click it or press Esc to close'
              : 'Click it to close'
        }}</small>
      </template>
      <slot />
    </div>
  </section>
</template>

<style scoped lang="scss">
.panel-roll {
  position: relative;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border-radius: 14px;
  background: color-mix(in srgb, #06120e 40%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, #f3ead6 14%, transparent);
  cursor: pointer;

  &--solo {
    border-radius: 0;
    background: transparent;
    box-shadow: none;
  }
}

.panel-roll__stage {
  position: absolute;
  inset: 0;
  container-type: size;
}

.panel-roll__view {
  position: absolute;
  inset: 0;
  margin: auto;
  width: min(100cqw, 100cqh * var(--ar));
  height: min(100cqh, 100cqw / var(--ar));

  :deep(canvas) {
    display: block;
    width: 100% !important;
    height: 100% !important;
  }
}

.panel-roll__tag {
  position: absolute;
  transform: translate(-50%, -260%);
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
  pointer-events: none;
  background: #f3ead6;
  color: #1b1408;

  &--dropped {
    background: color-mix(in srgb, #f3ead6 40%, transparent);
    text-decoration: line-through;
  }

  &--crit {
    background: #e8703a;
    color: #fff;
  }
}

.panel-roll__head {
  position: absolute;
  top: 8px;
  left: 12px;
  right: 8px;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  pointer-events: none;

  .panel-roll--solo & {
    top: max(16px, env(safe-area-inset-top));
    left: 20px;
    right: 16px;
  }
}

.panel-roll__from {
  margin: 0;
  padding: 4px 10px;
  border-radius: 999px;
  background: color-mix(in srgb, #06120e 75%, transparent);
  font-family: var(--font-heading);
  font-size: 15px;
  letter-spacing: 0.04em;
  color: #f3ead6;
}

.panel-roll__label {
  margin-left: 8px;
  font-family: var(--font-body, inherit);
  font-size: 13px;
  letter-spacing: 0;
  color: color-mix(in srgb, #f3ead6 70%, transparent);

  &::before {
    content: '· ';
  }
}

.panel-roll__close {
  pointer-events: auto;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 999px;
  background: color-mix(in srgb, #06120e 75%, transparent);
  color: #f3ead6;
  font-size: 24px;
  line-height: 1;
  cursor: pointer;

  &:hover,
  &:focus-visible {
    background: color-mix(in srgb, #f3ead6 20%, #06120e);
  }
}

.panel-roll__results {
  position: absolute;
  left: 50%;
  bottom: 10px;
  transform: translateX(-50%);
  width: min(560px, calc(100% - 20px));
  max-height: 60%;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 14px;
  background: color-mix(in srgb, #06120e 85%, transparent);
  cursor: default;

  &:empty {
    display: none;
  }

  .panel-roll--solo & {
    bottom: max(24px, env(safe-area-inset-bottom));
    width: min(560px, calc(100% - 32px));
    padding: 14px 16px;
  }
}

.panel-roll__roll {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.panel-roll__call {
  font-family: var(--font-heading);
  font-size: 22px;
  letter-spacing: 0.04em;
  text-transform: uppercase;

  &--crit {
    color: #f5b13d;
  }

  &--miss {
    color: #ef8a7a;
  }
}

.panel-roll__dice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.panel-roll__die {
  min-width: 34px;
  height: 34px;
  padding: 0 6px;
  display: inline-grid;
  place-items: center;
  border-radius: 8px;
  font-weight: 700;
  background: #f3ead6;
  color: #1b1408;

  &--primary {
    background: var(--primary-die);
    color: var(--on-primary-die);
    box-shadow: 0 0 0 2px #f3ead6;
  }

  &--dropped {
    opacity: 0.4;
    text-decoration: line-through;
  }

  &--crit {
    background: #e8703a;
    color: #fff;
  }
}

.panel-roll__mod {
  font-weight: 700;
}

.panel-roll__total {
  margin-left: auto;
  font-family: var(--font-heading);
  font-size: 28px;
  font-weight: 700;
}

.panel-roll__total--dice {
  font-size: 15px;
  color: color-mix(in srgb, #f3ead6 65%, transparent);
}

.panel-roll__outcome {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 10px;
  border-top: 1px solid color-mix(in srgb, #f3ead6 18%, transparent);
}

.panel-roll__final {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;

  span {
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: color-mix(in srgb, #f3ead6 75%, transparent);
  }

  strong {
    font-family: var(--font-heading);
    font-size: 40px;
    line-height: 1;
    color: var(--die);
  }
}

.panel-roll__detail {
  margin: 0;
  font-size: 13px;
  line-height: 1.45;
  color: color-mix(in srgb, #f3ead6 80%, transparent);
}

.panel-roll__rerolls {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.panel-roll__reroll {
  min-height: 44px;
  background: var(--die);
  color: var(--on-die);
  border-color: transparent;
  font-weight: 700;
}

.panel-roll__odds {
  flex-basis: 100%;
  color: color-mix(in srgb, #f3ead6 70%, transparent);
}

.panel-roll:not(.panel-roll--solo) {
  .panel-roll__results {
    gap: 6px;
    padding: 8px 12px;
  }

  .panel-roll__die {
    min-width: 28px;
    height: 28px;
  }

  .panel-roll__call {
    font-size: 17px;
  }

  .panel-roll__total {
    font-size: 22px;
  }

  .panel-roll__outcome {
    padding-top: 6px;
  }

  .panel-roll__final strong {
    font-size: 30px;
  }
}

.panel-roll__hint {
  color: color-mix(in srgb, #f3ead6 60%, transparent);
}
</style>
