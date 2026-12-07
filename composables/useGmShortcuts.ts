import { ARROW_CONTROLS, SPACE_CONTROLS, TYPING_CONTROLS, gmShortcut } from '~/utils/gmShortcuts'

/** Bumped by Esc: the initiative strip watches it and goes back to the acting token. */
export function useStripRecentre() {
  return useState('battle-strip-recentre', () => 0)
}

/**
 * The GM's keyboard shortcuts on the battle board: `→` / Space Next turn (with the toast's
 * Undo, as the button), `←` Previous turn, `Esc` re-centres the initiative strip. Mounted
 * once, in View, for the GM; see `gmShortcut` for when a key is left alone.
 */
export function useGmShortcuts(
  init: ReturnType<typeof useInitiative>,
  enabled: Ref<boolean> | ComputedRef<boolean>,
) {
  const nextTurn = useNextTurn(init)
  const recentre = useStripRecentre()

  function onKey(event: KeyboardEvent) {
    if (!enabled.value) return
    const target = event.target instanceof Element ? event.target : null
    const which = gmShortcut(event, {
      typing: !!target?.closest(TYPING_CONTROLS),
      arrows: !!target?.closest(ARROW_CONTROLS),
      space: !!target?.closest(SPACE_CONTROLS),
      dialogOpen: !!document.querySelector('dialog[open]'),
    })
    if (!which) return
    if (which === 'next') {
      if (!init.order.value.length) return
      event.preventDefault()
      void nextTurn()
    } else if (which === 'prev') {
      if (!init.turnId.value) return
      event.preventDefault()
      init.prevTurn()
    } else {
      recentre.value++
    }
  }

  onMounted(() => window.addEventListener('keydown', onKey))
  onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
}
