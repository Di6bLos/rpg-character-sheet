import type DiceBox from '@3d-dice/dice-box-threejs'
import { DICE_BASE_SPEED } from '~/composables/useDiceAnimation'
import { onAccent } from '~/utils/contrast'
import { MAX_PANELS } from '~/utils/diceStack'

/**
 * One 3D dice table: a dice-box instance (its own WebGL context) and the Primary Die's colour
 * set it made. A panel borrows one while it is open.
 */
export interface DiceSlot {
  box: DiceBox
  color: string
  primarySet: unknown
  primarySetFor: string
  /** Throw-order indexes of the dice made in the Primary colour. */
  primaryAt: Set<number>
}

const free: DiceSlot[] = []
const waiters: ((slot: DiceSlot) => void)[] = []
const made = ref(0)
let tables = 0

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

/**
 * Speed: the library first simulates the throw to find where the dice land, then replays the
 * same physics steps on screen, as many per frame as the clock says. Taking more (or fewer) of
 * those steps per frame while it replays changes only how fast the throw plays; the
 * simulation, and so where the dice land, stays the same. The setting multiplies
 * `DICE_BASE_SPEED`, so 1× is already quicker than the library.
 */
function scaleSpeed(b: DiceBox, speed: () => number) {
  const world = b.world
  const step = world.step.bind(world)
  let owed = 0
  world.step = (dt: number) => {
    if (b.animstate !== 'throw') return step(dt)
    owed += speed() * DICE_BASE_SPEED
    while (owed >= 1) {
      step(dt)
      owed -= 1
    }
  }
}

/**
 * The library colours every die from its factory's colour set as the die is made, in throw
 * order (`diceList` grows by one each time): the dice at `primaryAt` are made with the Primary
 * colour set, then the factory goes back to the player's.
 */
function colourPrimaries(slot: DiceSlot) {
  const b = slot.box
  const factory = b.DiceFactory
  const create = factory.create.bind(factory)
  factory.create = (type: string) => {
    if (!slot.primarySet || !slot.primaryAt.has(b.diceList.length)) return create(type)
    factory.applyColorSet(slot.primarySet)
    try {
      return create(type)
    } finally {
      factory.applyColorSet(b.colorData)
    }
  }
}

/**
 * The dice tray's 3D tables, one per open panel, kept for reuse: a closed panel hands its
 * table back and the next panel moves that canvas into its own stage, so a page never holds
 * more WebGL contexts than the most panels it has shown at once (`MAX_PANELS`). The library
 * is loaded on the first roll.
 */
export function useDiceBoxes() {
  const prefs = useDiceAnimation()

  /**
   * A table drawn into `el` (which needs an id), in the dice and Primary colours given. Tables
   * still being made count toward `MAX_PANELS`; past it the call waits for the next released.
   */
  async function acquire(el: HTMLElement, dice: string, primary: string): Promise<DiceSlot> {
    let slot = free.pop()
    if (!slot && tables >= MAX_PANELS) slot = await new Promise<DiceSlot>((r) => waiters.push(r))
    if (slot) {
      if (slot.box.container !== el) {
        el.appendChild(slot.box.renderer.domElement)
        slot.box.container = el
      }
      slot.box.setDimensions({ x: el.clientWidth, y: el.clientHeight })
      if (slot.color !== dice) await slot.box.updateConfig({ theme_customColorset: colorset(dice) })
      slot.color = dice
    } else {
      tables += 1
      try {
        const { default: Box } = await import('@3d-dice/dice-box-threejs')
        const box = new Box(`#${el.id}`, {
          theme_customColorset: colorset(dice),
          sounds: false,
          shadows: true,
          light_intensity: 0.9,
          strength: 1.3,
        })
        await box.initialize()
        made.value += 1
        slot = { box, color: dice, primarySet: null, primarySetFor: '', primaryAt: new Set() }
      } catch (e) {
        tables -= 1
        throw e
      }
      scaleSpeed(slot.box, () => prefs.speed.value)
      colourPrimaries(slot)
    }
    if (!slot.primarySet || slot.primarySetFor !== primary) {
      slot.primarySet = await slot.box.DiceColors.makeColorSet(colorset(primary))
      slot.primarySetFor = primary
    }
    return slot
  }

  function release(slot: DiceSlot) {
    slot.box.clearDice()
    slot.primaryAt = new Set()
    const next = waiters.shift()
    if (next) next(slot)
    else free.push(slot)
  }

  return { acquire, release, made: readonly(made) }
}
