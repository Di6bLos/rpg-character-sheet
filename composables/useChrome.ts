/**
 * Who owns the app's chrome. The default layout shows its bar (every size) and, on phones,
 * the bottom nav, unless a screen claims them: the campaign board brings its own bar, and
 * the phone battle frame and the hero builders bring their own bottom. A claim lasts from the
 * claiming component's setup until it unmounts; several may claim at once.
 */
interface ChromeClaim {
  /** The screen draws its own top bar. */
  bar?: boolean
  /** The screen draws its own bottom (tabs or a flow footer) on phones. */
  bottom?: boolean
}

function owners() {
  return {
    bar: useState<number>('chrome-bar-owners', () => 0),
    bottom: useState<number>('chrome-bottom-owners', () => 0),
  }
}

/** Claims the bar and/or bottom while the calling component is mounted. */
export function useOwnChrome(claim: ChromeClaim | (() => ChromeClaim)) {
  const counts = owners()
  const held = { bar: false, bottom: false }
  function apply(next: ChromeClaim) {
    for (const key of ['bar', 'bottom'] as const) {
      const want = !!next[key]
      if (want === held[key]) continue
      counts[key].value += want ? 1 : -1
      held[key] = want
    }
  }
  const read = typeof claim === 'function' ? claim : () => claim
  // Claimed during setup (the app is client-only), so the layout drops its bar in the same
  // flush that mounts the screen, before the screen measures where its own top is.
  apply(read())
  if (typeof claim === 'function') watch(read, apply)
  onBeforeUnmount(() => apply({}))
}

/** Whether the layout's own bar and bottom nav step aside. */
export function useChromeOwned() {
  const counts = owners()
  return {
    bar: computed(() => counts.bar.value > 0),
    bottom: computed(() => counts.bottom.value > 0),
  }
}
