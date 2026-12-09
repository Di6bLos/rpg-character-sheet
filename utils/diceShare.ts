/**
 * Shared table dice (`useBattleDiceShare`): with the GM's switch on, players' rolls go to
 * every board in the campaign; the GM's never leave their screen. Off, nobody sends and
 * nobody throws dice that still arrive (a board that missed the switch). Anyone can also
 * hide others' dice on their own screen ("Show others' dice"), which leaves what they send
 * alone.
 */
export function sendsDice(isGm: boolean, shareOn: boolean): boolean {
  return shareOn && !isGm
}

/** Whether this board throws the dice another player shared; the table switch wins. */
export function showsSharedDice(shareOn: boolean, showOthers: boolean): boolean {
  return shareOn && showOthers
}

/** The `dice-setting` broadcast's payload, `{ on }`; anything else is ignored (null). */
export function readDiceSetting(payload: unknown): boolean | null {
  const on = (payload as { on?: unknown } | null)?.on
  return typeof on === 'boolean' ? on : null
}
