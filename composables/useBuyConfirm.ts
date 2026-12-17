/**
 * The purchase step of an inventory's Add: with a price, `ask` opens `SheetBuyDialog` and runs
 * `done(paid)` once the player buys it or takes it for free (Cancel runs nothing); without
 * one, `done(false)` runs at once.
 */
export function useBuyConfirm() {
  const open = ref(false)
  const what = ref('')
  const priceCp = ref(0)
  let pending: ((paid: boolean) => void) | null = null

  function ask(label: string, cp: number, done: (paid: boolean) => void) {
    if (!(cp > 0)) return done(false)
    what.value = label
    priceCp.value = cp
    pending = done
    open.value = true
  }

  function confirm(paid: boolean) {
    const done = pending
    pending = null
    done?.(paid)
  }

  return { open, what, priceCp, ask, confirm }
}
