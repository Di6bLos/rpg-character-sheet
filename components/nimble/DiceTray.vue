<script setup lang="ts">
// Throws the app's rolls as 3D dice that land on the rolled values, each roll in its own
// panel (`DicePanel`): yours, and other players' at the same campaign board
// (`useBattleDiceShare`, `onRemoteDice`), headed with who rolled. The panels share the screen
// (`gridFor`: one fills it, two side by side, 2×2, 3×2; on a phone one at a time, swiped or
// stepped through), at most `MAX_PANELS`, the rest waiting (`createDiceStack`). Yours stay
// until closed; others' close a few seconds after landing. A click or × closes a panel, Esc the
// newest, a click between them all. Nothing shows for players who roll their own dice (the app
// rolls nothing), with reduced motion, or once turned off here or in Settings
// (`useDiceAnimation`, which also sets how fast the dice tumble). One modal dialog holds every
// panel and is opened last, so it sits above the board's drawer and any other open dialog and
// still takes clicks (a popover outside a modal dialog would be inert).
import { SHORT_TOUCH_QUERY, classifyLayout } from '~/utils/boardLayout'
import { complementOf, isHex, onAccent } from '~/utils/contrast'
import {
  onDiceShown,
  onRemoteDice,
  onRollOutcome,
  type RollOutcome,
  type ShownRoll,
} from '~/utils/dice'
import { createDiceStack, gridFor, type StackRoll } from '~/utils/diceStack'
import { TRAY_SIDES, compactRolls, mergeOutcome } from '~/utils/diceTray'

const auth = useAuthStore()
const prefs = useDiceAnimation()
const rerolls = useRerollOffers()
/** The panel each set of reroll offers belongs to: the roll that made them. */
const rerollPanel = ref<{ id: number; stamp: number } | null>(null)
const tray = ref<HTMLDialogElement | null>(null)
const grid = ref<HTMLElement | null>(null)
const shown = shallowRef<readonly StackRoll[]>([])
const waiting = ref(0)
const stack = createDiceStack({
  onChange() {
    shown.value = stack.shown
    waiting.value = stack.waiting.length
  },
})

const width = ref(1440)
const height = ref(900)
const short = ref(false)
const phone = computed(() => classifyLayout(width.value, short.value) === 'phone')
const many = computed(() => shown.value.length > 1)
const layout = computed(() => gridFor(shown.value.length, height.value > width.value))
/** An ally's rerolls the roll in panel `id` can take, while they are still on offer. */
function offersFor(id: number) {
  const at = rerollPanel.value
  return at && at.id === id && at.stamp === rerolls.value.stamp ? rerolls.value.list : []
}

function useReroll(id: number, use: () => void) {
  stack.close(id)
  use()
}

/** The panel in view on a phone, where they sit in a row one screen wide. */
const current = ref(0)

let pending: ShownRoll[] = []
let pendingOutcome: RollOutcome | null = null
let queued = false
const stops: (() => void)[] = []

function canAnimate() {
  return prefs.animate.value && !matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * One click's dice go up together (a stack of summons rolls several times). This relies on
 * order: the dice wait a microtask, and an attack's `showOutcome` and its `say` both happen
 * synchronously in the same click, so both land in `pendingOutcome` first. An outcome with no
 * dice waiting and none of yours on screen is ignored, which keeps ordinary messages (5e and
 * PF2e included) from opening the tray.
 */
function throwPending() {
  queued = false
  const rolls = compactRolls(pending)
  const outcome = pendingOutcome
  pending = []
  pendingOutcome = null
  if (!rolls.length) return
  const id = stack.add({ from: '', rolls, outcome })
  if (rerolls.value.list.length && rerolls.value.stamp !== rerollPanel.value?.stamp)
    rerollPanel.value = { id, stamp: rerolls.value.stamp }
  if (phone.value) void nextTick(() => showPanel(stack.shown.findIndex((r) => r.id === id)))
}

function measure() {
  width.value = window.innerWidth
  height.value = window.innerHeight
}

onMounted(() => {
  measure()
  window.addEventListener('resize', measure)
  const shortQuery = matchMedia(SHORT_TOUCH_QUERY)
  const onShort = () => (short.value = shortQuery.matches)
  onShort()
  shortQuery.addEventListener('change', onShort)
  stops.push(
    () => window.removeEventListener('resize', measure),
    () => shortQuery.removeEventListener('change', onShort),
    onDiceShown((roll) => {
      if (!TRAY_SIDES.has(roll.sides) || !canAnimate()) return
      pending.push(roll)
      if (!queued) {
        queued = true
        queueMicrotask(throwPending)
      }
    }),
    onRollOutcome((next) => {
      if (pending.length) return void (pendingOutcome = mergeOutcome(pendingOutcome, next))
      const mine = stack.latestOwn()
      if (mine) stack.setOutcome(mine.id, mergeOutcome(mine.outcome, next))
    }),
    onRemoteDice((roll) => {
      if (!canAnimate()) return
      const rolls = compactRolls(roll.rolls.filter((r) => TRAY_SIDES.has(r.sides)))
      if (rolls.length) stack.add({ from: roll.from, rolls, outcome: roll.outcome })
    }),
  )
})

onBeforeUnmount(() => {
  stops.forEach((stop) => stop())
  stack.closeAll()
})

watch(
  () => shown.value.length,
  async (n, before) => {
    const d = tray.value
    if (!d) return
    if (n && !d.open) {
      d.showModal()
      // Focus the tray itself, not the "Don't animate dice" box, so Space can't tick it.
      d.focus()
    } else if (!n && d.open) d.close()
    if (n && n < (before ?? 0)) {
      await nextTick()
      showPanel(Math.min(current.value, n - 1))
    }
  },
)

function setSkip(on: boolean) {
  prefs.setAnimate(!on)
  if (on) stack.closeAll()
}
watch(prefs.animate, (on) => {
  if (!on) stack.closeAll()
})

function onScroll() {
  const el = grid.value
  if (el?.clientWidth) current.value = Math.round(el.scrollLeft / el.clientWidth)
}

function showPanel(i: number) {
  const el = grid.value
  if (!el || i < 0) return
  current.value = i
  el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' })
}

/** The player's dice colour (Settings), or their accent; numbers stay readable on it. */
const dieColor = computed(() => {
  const own = auth.profile?.dice_color
  if (own) return own
  const accent = import.meta.client
    ? getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
    : ''
  return isHex(accent) ? accent : '#D6A64A'
})

/** Nimble's Primary Die (the only rule that has one): the player's pick, or across from the dice. */
const primaryColor = computed(
  () => auth.profile?.primary_dice_color || complementOf(dieColor.value),
)
</script>

<template>
  <dialog
    ref="tray"
    class="tray"
    :class="{ 'tray--phone': phone, 'tray--many': many }"
    aria-label="Dice rolls"
    tabindex="-1"
    :style="{
      '--die': dieColor,
      '--on-die': onAccent(dieColor),
      '--primary-die': primaryColor,
      '--on-primary-die': onAccent(primaryColor),
      '--cols': layout.cols,
      '--rows': layout.rows,
    }"
    @click="stack.closeAll()"
    @cancel.prevent="stack.closeNewest()"
  >
    <div ref="grid" class="tray__grid" @scroll.passive="onScroll">
      <NimbleDicePanel
        v-for="(r, i) in shown"
        :key="r.id"
        :roll="r"
        :solo="!many"
        :newest="i === shown.length - 1"
        :rerolls="offersFor(r.id)"
        @reroll="(use: () => void) => useReroll(r.id, use)"
        @click.stop
        @settled="stack.settle(r.id)"
        @close="stack.close(r.id)"
      >
        <label v-if="!many" class="tray__skip">
          <input
            type="checkbox"
            :checked="!prefs.animate.value"
            @change="setSkip(($event.target as HTMLInputElement).checked)"
          />
          Don’t animate dice
        </label>
      </NimbleDicePanel>
    </div>
    <div v-if="many" class="tray__bar" @click.stop>
      <template v-if="phone">
        <button
          type="button"
          class="tray__step"
          aria-label="Previous roll"
          :disabled="current <= 0"
          @click="showPanel(current - 1)"
        >
          ‹
        </button>
        <span class="tray__count" aria-live="polite"
          >{{ Math.min(current + 1, shown.length) }} / {{ shown.length }}</span
        >
        <button
          type="button"
          class="tray__step"
          aria-label="Next roll"
          :disabled="current >= shown.length - 1"
          @click="showPanel(current + 1)"
        >
          ›
        </button>
      </template>
      <span v-if="waiting" class="tray__waiting">+{{ waiting }} more</span>
      <button type="button" class="tray__all" @click="stack.closeAll()">Close all</button>
      <label class="tray__skip">
        <input
          type="checkbox"
          :checked="!prefs.animate.value"
          @change="setSkip(($event.target as HTMLInputElement).checked)"
        />
        Don’t animate dice
      </label>
    </div>
  </dialog>
</template>

<style scoped lang="scss">
.tray {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  border: 0;
  background: color-mix(in srgb, #06120e 72%, transparent);
  backdrop-filter: blur(2px);
  color: #f3ead6;
  cursor: pointer;
  overflow: hidden;
  outline: none;

  &[open] {
    display: flex;
    flex-direction: column;
  }

  &::backdrop {
    background: transparent;
  }
}

.tray__grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
  grid-template-rows: repeat(var(--rows), minmax(0, 1fr));

  .tray--many & {
    gap: 12px;
    padding: 12px 16px 16px;
  }

  .tray--phone.tray--many & {
    display: flex;
    gap: 0;
    padding: 12px 0 max(16px, env(safe-area-inset-bottom));
    overflow-x: auto;
    scroll-snap-type: x mandatory;
    overscroll-behavior-x: contain;
    scrollbar-width: none;

    > * {
      flex: 0 0 calc(100% - 24px);
      margin: 0 12px;
      scroll-snap-align: center;
    }
  }
}

.tray__bar {
  order: -1;
  align-self: center;
  margin-top: max(10px, env(safe-area-inset-top));
  width: max-content;
  max-width: calc(100% - 24px);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 6px 12px;
  padding: 0 12px;
  border-radius: 22px;
  background: color-mix(in srgb, #06120e 85%, transparent);
  cursor: default;
  font-size: 13px;
}

.tray__step {
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: #f3ead6;
  font-size: 26px;
  cursor: pointer;

  &:disabled {
    opacity: 0.35;
    cursor: default;
  }
}

.tray__count {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.tray__waiting {
  color: color-mix(in srgb, #f3ead6 70%, transparent);
}

.tray__all {
  min-height: 32px;
  margin: 6px 0;
  padding: 0 12px;
  border: 1px solid color-mix(in srgb, #f3ead6 35%, transparent);
  border-radius: 999px;
  background: transparent;
  color: #f3ead6;
  cursor: pointer;
}

.tray__skip {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  font-size: 13px;
  color: color-mix(in srgb, #f3ead6 75%, transparent);
  cursor: pointer;
}
</style>
