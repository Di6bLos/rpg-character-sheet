/** What a key does on the GM's battle board (`useGmShortcuts`). */
export type GmShortcut = 'next' | 'prev' | 'centre'

export interface ShortcutKey {
  key: string
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  shiftKey?: boolean
  /** Held down: auto-repeat would skip several turns. */
  repeat?: boolean
  /** Something else already handled it (a menu's Esc, a splitter's arrows). */
  defaultPrevented?: boolean
}

/** Where the key was pressed: which keys that element uses itself. */
export interface ShortcutContext {
  /** A text field or select: every key is the field's. */
  typing: boolean
  /** A slider, splitter, menu, listbox or tab list: the arrows are its own. */
  arrows: boolean
  /** A button, link or summary: Space presses it. */
  space: boolean
  dialogOpen: boolean
}

/**
 * `→` or Space: Next turn; `←`: Previous turn; `Esc`: re-centre the initiative strip on the
 * acting token. Left alone while typing, on an element that uses the key itself, while a
 * dialog is open, with a modifier held, on auto-repeat or once something else handled it.
 */
export function gmShortcut(e: ShortcutKey, ctx: ShortcutContext): GmShortcut | null {
  if (e.repeat || e.defaultPrevented || ctx.dialogOpen || ctx.typing) return null
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return null
  switch (e.key) {
    case 'ArrowRight':
      return ctx.arrows ? null : 'next'
    case ' ':
      return ctx.space ? null : 'next'
    case 'ArrowLeft':
      return ctx.arrows ? null : 'prev'
    case 'Escape':
      return 'centre'
    default:
      return null
  }
}

export const TYPING_CONTROLS =
  'input:not([type="button"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]'
export const ARROW_CONTROLS =
  'input[type="radio"], input[type="range"], [role="separator"], [role="slider"], [role="menu"], [role="menuitem"], [role="listbox"], [role="option"], [role="tab"], [role="radiogroup"]'
export const SPACE_CONTROLS =
  'button, a[href], summary, input, [role="button"], [role="checkbox"], [role="switch"], [role="menuitem"], [role="option"], [role="tab"]'
