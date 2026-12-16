import type { RollOutcome, ShownRoll } from '~/utils/dice'

/** One click's dice in the tray: yours (`from` empty) or another player's. */
export interface StackRoll {
  id: number
  from: string
  rolls: ShownRoll[]
  outcome: RollOutcome | null
}

/** Panels on screen at once; WebGL caps a page at 8–16 contexts and each panel holds one. */
export const MAX_PANELS = 6
/** Others' rolls waiting for a free panel; past this the oldest waiting is dropped. */
export const MAX_WAITING = 6
/** How long another player's roll stays up after it lands. */
export const REMOTE_MS = 4000

export interface DiceStackOptions {
  onChange: () => void
  max?: number
  maxWaiting?: number
  remoteMs?: number
}

/**
 * The dice tray's panels: each roll in its own, oldest first, at most `max` at once and the
 * rest waiting in order. Your own roll always gets a panel: when all are taken it closes the
 * oldest of another player's early, and only waits (ahead of others' rolls) when every panel
 * is yours. Another player's roll closes `remoteMs` after it lands (`settle`); yours stays
 * until closed. A closed panel's place goes to the first roll waiting. Each other player has
 * at most one roll waiting: their newer roll replaces it.
 */
export function createDiceStack(opts: DiceStackOptions) {
  const max = opts.max ?? MAX_PANELS
  const maxWaiting = opts.maxWaiting ?? MAX_WAITING
  const remoteMs = opts.remoteMs ?? REMOTE_MS
  let shown: StackRoll[] = []
  let waiting: StackRoll[] = []
  let nextId = 1
  const timers = new Map<number, ReturnType<typeof setTimeout>>()

  function stopTimer(id: number) {
    clearTimeout(timers.get(id))
    timers.delete(id)
  }

  function promote() {
    while (shown.length < max && waiting.length) shown = [...shown, waiting.shift()!]
  }

  function add(roll: Omit<StackRoll, 'id'>): number {
    const entry = { ...roll, id: nextId++ }
    const own = !entry.from
    if (shown.length >= max && own) {
      const oldest = shown.find((r) => r.from)
      if (oldest) {
        stopTimer(oldest.id)
        shown = shown.filter((r) => r !== oldest)
      }
    }
    if (shown.length < max) shown = [...shown, entry]
    else if (own) {
      const at = waiting.findIndex((r) => r.from)
      waiting.splice(at < 0 ? waiting.length : at, 0, entry)
    } else {
      // One waiting roll per player: a newer one replaces theirs, so a string of rolls from
      // one player can't keep the tray (a modal) up over everyone's board.
      waiting = waiting.filter((r) => r.from !== entry.from)
      waiting.push(entry)
      const remote = waiting.filter((r) => r.from)
      if (remote.length > maxWaiting) waiting = waiting.filter((r) => r !== remote[0])
    }
    opts.onChange()
    return entry.id
  }

  function close(id: number) {
    stopTimer(id)
    const before = shown.length + waiting.length
    shown = shown.filter((r) => r.id !== id)
    waiting = waiting.filter((r) => r.id !== id)
    if (shown.length + waiting.length === before) return
    promote()
    opts.onChange()
  }

  return {
    get shown(): readonly StackRoll[] {
      return shown
    },
    get waiting(): readonly StackRoll[] {
      return waiting
    },
    add,
    close,
    /** The panel's dice have landed: another player's roll starts its countdown. */
    settle(id: number) {
      const entry = shown.find((r) => r.id === id)
      if (!entry?.from || timers.has(id)) return
      timers.set(
        id,
        setTimeout(() => close(id), remoteMs),
      )
    },
    /** Esc: the newest panel on screen. */
    closeNewest() {
      const last = shown.at(-1)
      if (last) close(last.id)
    },
    /** Every panel, and nothing waiting shows after. */
    closeAll() {
      for (const id of timers.keys()) stopTimer(id)
      if (!shown.length && !waiting.length) return
      shown = []
      waiting = []
      opts.onChange()
    },
    /** Your newest roll on screen, which a late result line updates. */
    latestOwn(): StackRoll | undefined {
      return shown.findLast((r) => !r.from)
    },
    setOutcome(id: number, outcome: RollOutcome) {
      shown = shown.map((r) => (r.id === id ? { ...r, outcome } : r))
      opts.onChange()
    },
  }
}

export type DiceStack = ReturnType<typeof createDiceStack>

/**
 * How the panels share the screen: one fills it, two sit side by side (stacked on a portrait
 * screen), three or four make a 2×2 grid, five or six 3×2 (2×3 portrait).
 */
export function gridFor(count: number, portrait = false): { cols: number; rows: number } {
  const n = Math.max(1, Math.min(count, MAX_PANELS))
  const wide = n === 1 ? [1, 1] : n === 2 ? [2, 1] : n <= 4 ? [2, 2] : [3, 2]
  const [cols, rows] = portrait ? [wide[1]!, wide[0]!] : [wide[0]!, wide[1]!]
  return { cols, rows }
}
