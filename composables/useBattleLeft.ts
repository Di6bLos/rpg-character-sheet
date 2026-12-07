/**
 * The battle board's left column (the hero, or the GM's stat block), sized by dragging
 * its right edge like the right column: its width, which snaps to closed (a thin rail)
 * when dragged narrow enough. Until dragged it keeps the default width for the viewer
 * (the GM's stat block is a little wider). Like the right column's Party and Chat, it is
 * shared between the hero card (or stat block, top) and Dice (bottom): `split` is the top's
 * share, 0 closes it to its header line, 1 closes Dice to its header line (the default, so
 * the hero gets the column). Remembered per browser.
 */

interface LeftState {
  /** False: the column is closed to the rail. */
  column: boolean
  /** The open column's width in px; null: the default. */
  width: number | null
  split: number
}

export const LEFT_WIDTH = { min: 240, max: 520, close: 140, player: 320, gm: 340 }
/** Half and half after a click on the handle; Dice closed at first. */
export const LEFT_SPLIT = { initial: 0.5, start: 1 }
/** A panel dragged smaller than this closes. */
export const LEFT_CLOSE_PX = 72

const KEY = 'lantern:battle-left'
const OPEN: LeftState = { column: true, width: null, split: LEFT_SPLIT.start }

const clamp = (v: number) => Math.round(Math.min(LEFT_WIDTH.max, Math.max(LEFT_WIDTH.min, v)))

function load(): LeftState {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<LeftState> | null
    return {
      column: saved?.column ?? OPEN.column,
      width: typeof saved?.width === 'number' ? clamp(saved.width) : OPEN.width,
      split: typeof saved?.split === 'number' ? Math.min(1, Math.max(0, saved.split)) : OPEN.split,
    }
  } catch {
    return { ...OPEN }
  }
}

export function useBattleLeft() {
  const state = useState<LeftState>('battle-left', load)

  function set(patch: Partial<LeftState>, save = true) {
    state.value = { ...state.value, ...patch }
    if (!save) return
    try {
      localStorage.setItem(KEY, JSON.stringify(state.value))
    } catch {
      // Not remembered this time (private window, blocked storage).
    }
  }

  return {
    state: readonly(state),
    /** The drag bounds. */
    bounds: computed(() => LEFT_WIDTH),
    /** The open width: the dragged one, else the default for the GM or a player. */
    widthFor: (gm: boolean) => state.value.width ?? (gm ? LEFT_WIDTH.gm : LEFT_WIDTH.player),
    /** `save: false` while dragging; the drop saves. */
    setColumn: (open: boolean, save = true) => set({ column: open }, save),
    /** Closes the column, remembering `width` for when it opens again. */
    closeAt: (width: number) => set({ column: false, width: clamp(width) }),
    setWidth: (px: number, save = true) => set({ column: true, width: clamp(px) }, save),
    topClosed: computed(() => state.value.split <= 0),
    diceClosed: computed(() => state.value.split >= 1),
    setSplit: (share: number, save = true) => set({ split: Math.min(1, Math.max(0, share)) }, save),
    /**
     * A click on a panel's header: a closed panel opens to the column's full height (the
     * other closes); an open one closes (the other takes the column).
     */
    toggle: (panel: 'top' | 'dice') => {
      const closed = panel === 'top' ? state.value.split <= 0 : state.value.split >= 1
      const topFull = panel === 'top' ? closed : !closed
      set({ split: topFull ? 1 : 0 })
    },
    /** Shows the top panel (a GM picking a creature or hero): opens it if it was closed. */
    showTop: () => {
      if (state.value.split <= 0) set({ split: LEFT_SPLIT.initial })
    },
    save: () => set({}),
  }
}
