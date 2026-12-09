import type { InjectionKey } from 'vue'

const KEY: InjectionKey<true> = Symbol('sheet-reference')

/**
 * The character sheet is for reference: play happens on the battle board. The sheet sets this,
 * and the panels it shares with the board drop what only play needs (Cast buttons, cast results).
 */
export function provideSheetReference(): void {
  provide(KEY, true)
}

/** True inside the character sheet (not the battle board). */
export function useSheetReference(): boolean {
  return inject(KEY, null) === true
}
