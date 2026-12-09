<script setup lang="ts">
// Desktop battle board frame (1280px+): the one-line bar, then three columns that fill the
// viewport under the app nav. The side columns reach up to the bar; the initiative strip runs
// across the top of the centre and slides on behind them (they are drawn over it, on the
// page's own background, gaps included). Only the
// columns scroll; the page itself never does. For players the whole board sits inside
// the seated hero's sheet editor (HeroScope, in View, above the frame switch).
import type { useInitiative } from '~/composables/useInitiative'

defineProps<{
  init: ReturnType<typeof useInitiative>
  /** The board is inside the player's sheet editor (HeroScope). */
  hero: boolean
}>()
/** `hero`: the left and centre slots may use the player's sheet editor (HeroScope). */
defineSlots<{
  strip?: () => unknown
  left?: (props: { hero: boolean }) => unknown
  centre?: (props: { hero: boolean }) => unknown
  right?: () => unknown
}>()

const { gmControls } = useCampaignBoard()
// On touch the columns have no splitters or rail: both stay open, at their saved widths.
const { touch } = useBoardLayout()
const left = useBattleLeft()
const right = useBattleRight()

// Both side columns are dragged on their inner edge, all the way to closed (a rail) and
// back (`useColumnHandle`). Neither squeezes the centre column below CENTRE_MIN; the
// CSS caps them the same way when the window shrinks. Each handle stays one element
// while its column opens and closes, so a drag carries on through the snap.
const CENTRE_MIN = 460
const cols = ref<HTMLElement | null>(null)
const leftEl = ref<HTMLElement | null>(null)
const rightEl = ref<HTMLElement | null>(null)
const leftOpen = computed(() => touch.value || left.state.value.column)
const open = computed(() => touch.value || right.state.value.column)
const leftWidth = computed(() => left.widthFor(gmControls.value))

/** How wide `el` may grow now: its width plus what the centre has beyond its minimum. */
function growLimit(el: HTMLElement | null, max: number) {
  const centre = cols.value?.querySelector<HTMLElement>('.battle__col--centre')
  const centreNow = centre?.getBoundingClientRect().width ?? CENTRE_MIN
  const now = el?.getBoundingClientRect().width ?? 0
  return Math.min(max, now + centreNow - CENTRE_MIN)
}

const leftHandle = useColumnHandle({
  side: 'left',
  bounds: left.bounds,
  open: () => leftOpen.value,
  width: () => leftWidth.value,
  measure: () => leftEl.value?.getBoundingClientRect().width ?? leftWidth.value,
  limit: () => growLimit(leftEl.value, left.bounds.value.max),
  setOpen: left.setColumn,
  setWidth: left.setWidth,
  closeAt: left.closeAt,
  save: left.save,
})

const rightHandle = useColumnHandle({
  side: 'right',
  bounds: right.bounds,
  open: () => open.value,
  width: () => right.width.value,
  measure: () => rightEl.value?.getBoundingClientRect().width ?? right.width.value,
  limit: () => growLimit(rightEl.value, right.bounds.value.max),
  setOpen: right.setColumn,
  setWidth: right.setWidth,
  closeAt: right.closeAt,
  save: right.save,
})

// The board starts under the app nav (and any banner above it): measure where
// so its height is exactly what is left of the viewport.
const el = ref<HTMLElement | null>(null)
const top = ref(0)
function measure() {
  if (el.value) top.value = Math.max(0, el.value.getBoundingClientRect().top + window.scrollY)
}
onMounted(() => {
  measure()
  window.addEventListener('resize', measure)
})
onBeforeUnmount(() => window.removeEventListener('resize', measure))
</script>

<template>
  <div
    ref="el"
    class="battle"
    :style="{
      ...(top ? { '--battle-top': `${top}px` } : {}),
      '--battle-left': leftOpen ? `${leftWidth}px` : 'var(--battle-rail)',
      '--battle-right': open ? `${right.width.value}px` : 'var(--battle-rail)',
    }"
  >
    <BattleBar :init="init" />
    <div ref="cols" class="battle__cols">
      <div v-if="$slots.strip" class="battle__strip">
        <slot name="strip" />
      </div>
      <!-- Kept mounted while closed, like the right column. -->
      <div ref="leftEl" class="battle__side battle__side--left" :class="{ 'is-closed': !leftOpen }">
        <BattleSplitter
          v-if="!touch"
          class="battle__split"
          orientation="vertical"
          :label="
            leftOpen
              ? `Resize the ${gmControls ? 'stat block' : 'hero'} column: drag, or click to close`
              : `The ${gmControls ? 'stat block' : 'hero'} column is closed: click or drag right to open`
          "
          :value="leftOpen ? leftWidth : 0"
          :min="0"
          :max="left.bounds.value.max"
          @move="leftHandle.onMove"
          @key="leftHandle.onKey"
          @drop="leftHandle.onDrop"
          @tap="leftHandle.onTap"
        />
        <div v-show="leftOpen" class="battle__col battle__col--left">
          <slot name="left" :hero="hero" />
        </div>
      </div>
      <div class="battle__col battle__col--centre">
        <slot name="centre" :hero="hero" />
      </div>
      <!-- One element open or closed: the chat keeps its draft and live updates, and the
           handle keeps the pointer through a drag that opens or closes the column. -->
      <div ref="rightEl" class="battle__side battle__side--right" :class="{ 'is-closed': !open }">
        <BattleSplitter
          v-if="!touch"
          class="battle__split"
          orientation="vertical"
          :label="
            open
              ? 'Resize party and chat: drag, or click to close'
              : 'Party and chat are closed: click or drag left to open'
          "
          :value="open ? right.width.value : 0"
          :min="0"
          :max="right.bounds.value.max"
          @move="rightHandle.onMove"
          @key="rightHandle.onKey"
          @drop="rightHandle.onDrop"
          @tap="rightHandle.onTap"
        />
        <BattleRightRail v-if="!open && !touch" />
        <div v-show="open" class="battle__col battle__col--right">
          <slot name="right" />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.battle {
  // A closed side column's rail.
  --battle-rail: 22px;
  height: calc(100dvh - var(--battle-top, 0px));
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

// Row 1 across every column, under the side columns: tokens slide on behind them, and the
// acting one sits in the middle of the board, over the centre column.
.battle__strip {
  grid-row: 1;
  grid-column: 1 / -1;
  z-index: 0;
  min-width: 0;

  // With no encounter its note sits over the centre column, not under the left one.
  :deep(.strip__empty) {
    text-align: center;
  }
}

.battle__cols {
  flex: 1 1 0;
  display: grid;
  // Each side column is as wide as dragged (or the rail), but never leaves the centre
  // under 460px: 28px is the two gaps.
  grid-template-columns:
    min(var(--battle-left), max(240px, calc(100% - var(--battle-right) - 28px - 460px)))
    minmax(0, 1fr)
    min(var(--battle-right), max(260px, calc(100% - var(--battle-left) - 28px - 460px)));
  grid-template-rows: auto minmax(0, 1fr);
  gap: 6px 14px;
  // The side columns' backdrop reaches up exactly this far, never over the bar above.
  --cols-pad-top: 12px;
  padding: var(--cols-pad-top) 20px 20px;
  min-height: 0;

  @media (max-height: 820px) {
    --cols-pad-top: 6px;
  }
}

.battle__col--centre {
  grid-row: 2;
  grid-column: 2;
}

.battle__side {
  position: relative;
  // Over the strip: rows 1 and 2, on the page's own background so the tokens pass behind.
  z-index: 1;
  grid-row: 1 / 3;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;

  // The background reaches across the gap beside the centre column (and the board's edge
  // padding), so nothing of the strip shows between a side column and the centre.
  &::before {
    content: '';
    position: absolute;
    z-index: -1;
    top: calc(-1 * var(--cols-pad-top));
    bottom: 0;
    background: var(--page-bg);
    background-color: var(--page-base);
    background-attachment: fixed;
  }

  &--left {
    grid-column: 1;

    &::before {
      left: -20px;
      right: -14px;
    }
  }

  &--right {
    grid-column: 3;

    &::before {
      left: -14px;
      right: -20px;
    }
  }

  > .battle__col {
    flex: 1 1 0;
  }
}

// Open: the handle fills the gap beside the column (right of the left one, left of the
// right one). Closed: the whole rail is the handle, drawn as a slim panel edge.
.battle__split {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 14px;
  z-index: 1;

  .battle__side--left > & {
    right: -14px;
  }

  .battle__side--right > & {
    left: -14px;
  }

  .is-closed > & {
    left: 0;
    right: auto;
    width: 100%;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: var(--panel-bg);

    &:hover {
      border-color: var(--accent);
    }

    :deep(.split__grip) {
      opacity: 1;
    }
  }
}

.battle__col {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}
</style>
