// The 3D dice preferences, kept per browser: whether the dice tray animates the app's
// rolls and how fast the dice tumble. Shared by the tray's "Don't animate dice" box
// and Settings, so both always show the same choice. Also whether this screen shows the
// dice other players share at a campaign board ("Show others' dice" in the account menu).

const SKIP_KEY = 'lantern-dice-skip'
const SPEED_KEY = 'lantern-dice-speed'
const OTHERS_KEY = 'lantern-dice-others'

export const DICE_SPEED = { min: 0.5, max: 3, step: 0.25, initial: 1 } as const
/**
 * How fast "1×" really plays, against the dice library's own pace: the speed setting
 * multiplies this, so the default throw is quicker than the library's.
 */
export const DICE_BASE_SPEED = 1.5

const animate = ref(true)
const speed = ref<number>(DICE_SPEED.initial)
const showOthers = ref(true)
let loaded = false

function clampSpeed(n: number): number {
  if (!Number.isFinite(n)) return DICE_SPEED.initial
  return Math.min(DICE_SPEED.max, Math.max(DICE_SPEED.min, n))
}

function load() {
  if (loaded || !import.meta.client) return
  loaded = true
  try {
    animate.value = localStorage.getItem(SKIP_KEY) !== '1'
    showOthers.value = localStorage.getItem(OTHERS_KEY) !== '0'
    const saved = localStorage.getItem(SPEED_KEY)
    if (saved !== null) speed.value = clampSpeed(Number(saved))
  } catch {
    // Private windows can refuse storage; the defaults hold.
  }
}

function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // The choice still holds for this visit.
  }
}

export function useDiceAnimation() {
  load()
  return {
    animate: readonly(animate),
    speed: readonly(speed),
    showOthers: readonly(showOthers),
    setAnimate(on: boolean) {
      animate.value = on
      store(SKIP_KEY, on ? '0' : '1')
    },
    setShowOthers(on: boolean) {
      showOthers.value = on
      store(OTHERS_KEY, on ? '1' : '0')
    },
    setSpeed(n: number) {
      speed.value = clampSpeed(n)
      store(SPEED_KEY, String(speed.value))
    },
  }
}

/** "1×", "1.5×", "0.75×". */
export function speedLabel(n: number): string {
  return `${Number(n.toFixed(2))}×`
}
