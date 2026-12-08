import type { InjectionKey, ShallowRef } from 'vue'
import { PF2E_ACTIONS, type Pf2eActions } from '~/composables/usePf2eActions'
import { PF2E_STRIKES, type Pf2eStrikes } from '~/composables/usePf2eStrikes'
import { boardForward } from '~/composables/useBoardDnd5e'

/** What the PF2e sheet's panels share, made once per hero editor on the battle board. */
export interface BoardPf2e {
  strikes: Pf2eStrikes
  actions: Pf2eActions
}

/** The current hero's PF2e sheet state, set by BattlePf2eApis and read through HeroScope. */
export const BOARD_PF2E: InjectionKey<ShallowRef<BoardPf2e | null>> = Symbol('board-pf2e')

/**
 * HeroScope's stable PF2e provider, beside provideBoardDnd5e: the Strikes and abilities live in
 * BattlePf2eApis (under HeroEditor, which holds the editor they read), and the board's PF2e
 * parts reach them through usePf2eStrikes() and usePf2eActions() as the sheet's panels do. The
 * spell attack registry is plain state, so it is made here: the board's Spells panels fill it
 * and the action tiles read it.
 */
export function provideBoardPf2e(): ShallowRef<BoardPf2e | null> {
  const current = shallowRef<BoardPf2e | null>(null)
  provide(BOARD_PF2E, current)
  provide(
    PF2E_STRIKES,
    boardForward(() => current.value?.strikes, 'usePf2eStrikes', 'PF2e'),
  )
  provide(
    PF2E_ACTIONS,
    boardForward(() => current.value?.actions, 'usePf2eActions', 'PF2e'),
  )
  providePf2eSpellAttacks()
  return current
}

/**
 * Makes the PF2e sheet state for the hero editor above (Strikes, then the abilities that use
 * them, as the PF2e sheet does) and hands it to HeroScope. Call once, in BattlePf2eApis.
 */
export function hostBoardPf2e(): void {
  const strikes = providePf2eStrikes()
  const actions = providePf2eActions(strikes)
  const host = inject(BOARD_PF2E, null)
  if (!host) return
  host.value = { strikes, actions }
  onBeforeUnmount(() => {
    if (host.value?.strikes === strikes) host.value = null
  })
}
