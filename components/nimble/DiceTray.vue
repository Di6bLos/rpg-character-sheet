<script setup lang="ts">
// Throws the app's own rolls as 3D dice that land on the rolled values: one more
// die per step of advantage or disadvantage (the dropped ones fade), Nimble's Primary
// Die in its own colour (Settings, or the colour across from the dice, `complementOf`), a
// crit's explosions thrown after, CRIT or MISS called out. Nothing
// shows for players who roll their own dice (the app rolls nothing), with reduced
// motion, or once turned off here or in Settings (`useDiceAnimation`, which also sets
// how fast the dice tumble). It stays until clicked or Esc. A modal dialog
// opened last, so it sits above the board's drawer and any other open dialog and
// still takes clicks (a popover outside a modal dialog would be inert).
// Rolls from other players at the same campaign board (`useBattleDiceShare`, `onRemoteDice`)
// throw here too, headed with who rolled; they close on their own a few seconds after
// landing. A newer one replaces another player's roll at once; behind your own roll only
// the latest waits, and closing the tray yourself drops it, so a GM rolling a string of
// attacks can't keep the tray in a player's way.
import type DiceBox from '@3d-dice/dice-box-threejs'
import { DICE_BASE_SPEED } from '~/composables/useDiceAnimation'
import { complementOf, isHex, onAccent } from '~/utils/contrast'
import {
  onDiceShown,
  onRemoteDice,
  onRollOutcome,
  type RollOutcome,
  type SharedRoll,
  type ShownRoll,
} from '~/utils/dice'

type Role = 'primary' | 'kept' | 'dropped' | 'crit' | 'extra'
interface Die {
  sides: number
  value: number
  role: Role
}

const SIDES = new Set([4, 6, 8, 10, 12, 20])
/** How long another player's roll stays up after it lands. */
const REMOTE_MS = 4000
const TAGS: Partial<Record<Role, string>> = { dropped: 'Dropped', crit: 'Crit' }

const auth = useAuthStore()
const tray = ref<HTMLDialogElement | null>(null)
const stage = ref<HTMLElement | null>(null)
const rolls = ref<ShownRoll[]>([])
/** What the dice came to with every bonus (the headline total) and the app's result line. */
const outcome = ref<RollOutcome | null>(null)
const settled = ref(false)
const tags = ref<{ x: number; y: number; text: string; role: Role }[]>([])
const prefs = useDiceAnimation()
/** Who threw the dice showing, for another player's roll; empty for your own. */
const from = ref('')
/** Another player's roll waiting behind your own. */
let remoteNext: SharedRoll | null = null
let remoteTimer: ReturnType<typeof setTimeout> | undefined

let box: DiceBox | null = null
let pending: ShownRoll[] = []
let pendingOutcome: RollOutcome | null = null
let stopOutcome: (() => void) | undefined

/**
 * A plain result line keeps the total an attack or spell already sent, but takes
 * its fuller text. This relies on order: a roll's dice wait a microtask before being
 * thrown (`queueMicrotask` above), and the attack's `showOutcome` and its `say` both
 * happen synchronously in the same click, so both land in `pendingOutcome` before
 * the throw. An outcome with no dice waiting and the tray closed is ignored, which
 * is what keeps ordinary messages (5e and PF2e included) from opening it.
 */
function merge(old: RollOutcome | null, next: RollOutcome): RollOutcome {
  if (!old || next.total !== null) return next
  return { ...old, detail: next.detail || old.detail }
}
let queued = false
let throwId = 0
let stop: (() => void) | undefined
let stopRemote: (() => void) | undefined

function canAnimate() {
  return prefs.animate.value && !matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Throws another player's roll: at once when the tray is free or showing someone else's
 * roll, else (your own dice are up) it waits, replacing any roll already waiting.
 */
function playRemote(roll: SharedRoll) {
  const list = roll.rolls.filter((r) => SIDES.has(r.sides))
  if (!list.length) return
  const mine = pending.length > 0 || queued || (rolls.value.length > 0 && !from.value)
  if (mine) {
    remoteNext = roll
    return
  }
  remoteNext = null
  pending = list
  pendingOutcome = roll.outcome
  void throwPending(roll.from)
}

onMounted(() => {
  stop = onDiceShown((roll) => {
    if (!SIDES.has(roll.sides) || !canAnimate()) return
    pending.push(roll)
    // One action can roll several times (a stack of summons): throw them together.
    if (!queued) {
      queued = true
      queueMicrotask(() => void throwPending())
    }
  })
  // Outcomes only count with dice to show: one being thrown now, or the tray still open.
  stopOutcome = onRollOutcome((next) => {
    if (pending.length) pendingOutcome = merge(pendingOutcome, next)
    else if (rolls.value.length && !from.value) outcome.value = merge(outcome.value, next)
  })
  stopRemote = onRemoteDice((roll) => {
    if (!canAnimate()) return
    playRemote(roll)
  })
})

onBeforeUnmount(() => {
  stop?.()
  stopOutcome?.()
  stopRemote?.()
  clearTimeout(remoteTimer)
})

function setSkip(on: boolean) {
  prefs.setAnimate(!on)
  if (on) close()
}
watch(prefs.animate, (on) => {
  if (!on) close()
})

/**
 * Speed: the library first simulates the throw to find where the dice land, then
 * replays the same physics steps on screen, as many per frame as the clock says.
 * Taking more (or fewer) of those steps per frame while it replays changes only how
 * fast the throw plays; the simulation, and so where the dice land, stays the same.
 * The setting multiplies `DICE_BASE_SPEED`, so 1× is already quicker than the library.
 */
function scaleSpeed(b: DiceBox) {
  const world = b.world
  const step = world.step.bind(world)
  let owed = 0
  world.step = (dt: number) => {
    if (b.animstate !== 'throw') return step(dt)
    owed += prefs.speed.value * DICE_BASE_SPEED
    while (owed >= 1) {
      step(dt)
      owed -= 1
    }
  }
}

/** Lone dice of one size in a row (minions, mana dice, NPC Initiative) share a line. */
function compact(list: ShownRoll[]): ShownRoll[] {
  const out: ShownRoll[] = []
  for (const r of list) {
    const prev = out.at(-1)
    if (r.bare && prev?.bare && prev.sides === r.sides)
      out[out.length - 1] = {
        ...prev,
        dice: [...prev.dice, ...r.dice],
        total: prev.total + r.total,
      }
    else out.push(r)
  }
  return out
}

/** Every die in throw order: each roll's dice, then the dice it added on a hit. */
function diceOf(list: ShownRoll[]): Die[] {
  return list.flatMap((r) => [
    ...r.dice.map((value, i) => ({
      sides: r.sides,
      value,
      role: (i === r.primary ? 'primary' : r.dropped.includes(i) ? 'dropped' : 'kept') as Role,
    })),
    ...(r.extra && SIDES.has(r.extra.sides)
      ? r.extra.dice.map((value) => ({ sides: r.extra!.sides, value, role: 'extra' as Role }))
      : []),
  ])
}

/** "1d20+2d6@17,3,5": runs of one die size, then the values they land on, in order. */
function notation(dice: Die[]): string {
  const groups: string[] = []
  let run = 0
  dice.forEach((d, i) => {
    run += 1
    if (dice[i + 1]?.sides !== d.sides) {
      groups.push(`${run}d${d.sides}`)
      run = 0
    }
  })
  return `${groups.join('+')}@${dice.map((d) => d.value).join(',')}`
}

/** The strip under the table: kept dice left to right (the Primary first), then dropped. */
function strip(r: ShownRoll): Die[] {
  const own = diceOf([r])
  return [
    ...own.filter((d) => d.role === 'primary' || d.role === 'kept'),
    ...r.explosions.map((value) => ({ sides: r.sides, value, role: 'crit' as Role })),
    ...own.filter((d) => d.role === 'extra'),
    ...own.filter((d) => d.role === 'dropped'),
  ]
}

function oddsText(odds: number): string {
  if (!odds) return ''
  const n = Math.abs(odds)
  return `${n > 1 ? `${n}× ` : ''}${odds > 0 ? 'disadvantage' : 'advantage'}`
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

function colorset(hex: string) {
  const ink = onAccent(hex)
  return {
    name: `lantern-${hex}`,
    background: hex,
    foreground: ink,
    outline: ink,
    texture: 'none',
    material: 'plastic',
  }
}

let boxColor = ''
/** The Primary Die's colour set, made by the library, and the throw-order indexes it goes on. */
let primarySet: unknown = null
let primarySetFor = ''
let primaryAt = new Set<number>()

/**
 * The library colours every die from its factory's colour set as the die is made, in throw
 * order (`diceList` grows by one each time): the dice at `primaryAt` are made with the Primary
 * colour set, then the factory goes back to the player's.
 */
function colourPrimaries(b: DiceBox) {
  const factory = b.DiceFactory
  const create = factory.create.bind(factory)
  factory.create = (type: string) => {
    if (!primarySet || !primaryAt.has(b.diceList.length)) return create(type)
    factory.applyColorSet(primarySet)
    try {
      return create(type)
    } finally {
      factory.applyColorSet(b.colorData)
    }
  }
}

async function ensurePrimarySet(b: DiceBox) {
  const hex = primaryColor.value
  if (primarySet && primarySetFor === hex) return
  primarySet = await b.DiceColors.makeColorSet(colorset(hex))
  primarySetFor = hex
}

async function ensureBox(): Promise<DiceBox> {
  const hex = dieColor.value
  if (box) {
    box.setDimensions()
    if (hex !== boxColor) await box.updateConfig({ theme_customColorset: colorset(hex) })
    boxColor = hex
    return box
  }
  const { default: Box } = await import('@3d-dice/dice-box-threejs')
  boxColor = hex
  box = new Box('#dice-tray-stage', {
    theme_customColorset: colorset(hex),
    sounds: false,
    shadows: true,
    light_intensity: 0.9,
    strength: 1.3,
  })
  await box.initialize()
  scaleSpeed(box)
  colourPrimaries(box)
  return box
}

/** Tags the dropped and crit dice where they landed, and fades the dropped ones. */
function mark(b: DiceBox, dice: Die[]) {
  const rect = stage.value?.getBoundingClientRect()
  if (!rect) return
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
    return [
      { x: ((at.x + 1) / 2) * rect.width, y: ((1 - at.y) / 2) * rect.height, text, role: d.role },
    ]
  })
  b.renderer.render(b.scene, b.camera)
}

async function throwPending(who = '') {
  queued = false
  const list = compact(pending)
  pending = []
  if (!list.length) return
  clearTimeout(remoteTimer)
  from.value = who
  const id = ++throwId
  rolls.value = list
  outcome.value = pendingOutcome
  pendingOutcome = null
  settled.value = false
  tags.value = []
  if (tray.value && !tray.value.open) {
    tray.value.showModal()
    // Focus the tray itself, not the "Don't animate dice" box, so Space can't tick it.
    tray.value.focus()
  }
  await nextTick()
  const dice = diceOf(list)
  try {
    const b = await ensureBox()
    await ensurePrimarySet(b)
    if (id !== throwId) return
    primaryAt = new Set(dice.flatMap((d, i) => (d.role === 'primary' ? [i] : [])))
    await b.roll(notation(dice))
    // A crit rolls its die again, and again on each max: throw them one at a time.
    const blasts = list.flatMap((r) =>
      r.explosions.map((value) => ({ sides: r.sides, value, role: 'crit' as Role })),
    )
    for (const blast of blasts) {
      if (id !== throwId) return
      await b.add(notation([blast]))
      dice.push(blast)
    }
    if (id !== throwId) return
    mark(b, dice)
  } catch {
    // No WebGL: the strip below still shows the roll.
  }
  if (id !== throwId) return
  settled.value = true
  if (who) remoteTimer = setTimeout(() => id === throwId && close(), REMOTE_MS)
}

function close() {
  throwId += 1
  clearTimeout(remoteTimer)
  from.value = ''
  rolls.value = []
  outcome.value = null
  tags.value = []
  box?.clearDice()
  if (tray.value?.open) tray.value.close()
  // Another player's roll that came in behind your own gets its turn.
  const next = remoteNext
  remoteNext = null
  if (next) queueMicrotask(() => playRemote(next))
}

/** Closed by a click or Esc: nothing waiting shows after it. */
function dismiss() {
  remoteNext = null
  close()
}
</script>

<template>
  <dialog
    ref="tray"
    class="tray"
    aria-label="Dice roll"
    tabindex="-1"
    :style="{
      '--die': dieColor,
      '--on-die': onAccent(dieColor),
      '--primary-die': primaryColor,
      '--on-primary-die': onAccent(primaryColor),
    }"
    @click="dismiss"
    @cancel.prevent="dismiss"
  >
    <div id="dice-tray-stage" ref="stage" class="tray__stage" />
    <span
      v-for="(t, i) in tags"
      :key="i"
      class="tray__tag"
      :class="`tray__tag--${t.role}`"
      :style="{ left: `${t.x}px`, top: `${t.y}px` }"
      aria-hidden="true"
      >{{ t.text }}</span
    >
    <div class="tray__results" role="status" aria-live="polite" @click.stop>
      <p v-if="from" class="tray__from">{{ from }} rolled</p>
      <template v-if="settled">
        <div v-for="(r, k) in rolls" :key="k" class="tray__roll">
          <strong v-if="r.miss" class="tray__call tray__call--miss">Miss</strong>
          <strong v-else-if="r.crit" class="tray__call tray__call--crit">Crit!</strong>
          <div class="tray__dice">
            <span
              v-for="(d, i) in strip(r)"
              :key="i"
              class="tray__die"
              :class="`tray__die--${d.role}`"
              :title="`d${d.sides}${d.role === 'primary' ? ', Primary Die' : d.role === 'dropped' ? ', dropped' : d.role === 'crit' ? ', crit' : ''}`"
              >{{ d.value }}</span
            >
            <span v-if="r.mod" class="tray__mod">{{ r.mod > 0 ? `+${r.mod}` : r.mod }}</span>
          </div>
          <span
            v-if="!r.bare"
            class="tray__total"
            :class="{ 'tray__total--dice': outcome?.total != null }"
            :title="outcome?.total != null ? 'The dice and their modifier' : undefined"
            >{{ outcome?.total != null ? `= ${r.total}` : r.total }}</span
          >
          <small v-if="r.odds" class="tray__odds">{{ oddsText(r.odds) }}</small>
        </div>
        <div v-if="outcome" class="tray__outcome">
          <div v-if="outcome.total != null" class="tray__final">
            <span>{{ outcome.label || 'Total' }}</span>
            <strong>{{ outcome.total }}</strong>
          </div>
          <strong
            v-if="outcome.degree"
            class="tray__call"
            :class="{
              'tray__call--crit': /^critical (?:success|hit)/i.test(outcome.degree),
              'tray__call--miss': /fail|miss/i.test(outcome.degree),
            }"
            >{{ outcome.degree }}</strong
          >
          <p class="tray__detail">{{ outcome.detail }}</p>
        </div>
      </template>
      <small v-if="settled" class="tray__hint">{{
        from ? 'Closes by itself, or click anywhere' : 'Click anywhere or press Esc to close'
      }}</small>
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

  &::backdrop {
    background: transparent;
  }
}

.tray__stage {
  position: absolute;
  inset: 0;
}

.tray__tag {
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

.tray__results {
  position: absolute;
  left: 50%;
  bottom: max(24px, env(safe-area-inset-bottom));
  transform: translateX(-50%);
  width: min(560px, calc(100% - 32px));
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px;
  border-radius: 14px;
  background: color-mix(in srgb, #06120e 85%, transparent);
  cursor: default;
}

.tray__roll {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.tray__call {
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

.tray__dice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.tray__die {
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

.tray__mod {
  font-weight: 700;
}

.tray__total {
  margin-left: auto;
  font-family: var(--font-heading);
  font-size: 28px;
  font-weight: 700;
}

.tray__total--dice {
  font-size: 15px;
  color: color-mix(in srgb, #f3ead6 65%, transparent);
}

.tray__from {
  margin: 0;
  font-family: var(--font-heading);
  font-size: 15px;
  letter-spacing: 0.04em;
  color: #f3ead6;
}

.tray__outcome {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 10px;
  border-top: 1px solid color-mix(in srgb, #f3ead6 18%, transparent);
}

.tray__final {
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

.tray__detail {
  margin: 0;
  font-size: 13px;
  line-height: 1.45;
  color: color-mix(in srgb, #f3ead6 80%, transparent);
}

.tray__odds {
  flex-basis: 100%;
  color: color-mix(in srgb, #f3ead6 70%, transparent);
}

.tray__hint {
  color: color-mix(in srgb, #f3ead6 60%, transparent);
}

.tray__skip {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: color-mix(in srgb, #f3ead6 75%, transparent);
  cursor: pointer;
}
</style>
