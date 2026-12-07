import { describe, expect, it } from 'vitest'
import { gmShortcut, type ShortcutContext } from '../utils/gmShortcuts'

const free: ShortcutContext = { typing: false, arrows: false, space: false, dialogOpen: false }

describe('gmShortcut', () => {
  it('maps → and Space to Next turn, ← to Previous turn, Esc to re-centre', () => {
    expect(gmShortcut({ key: 'ArrowRight' }, free)).toBe('next')
    expect(gmShortcut({ key: ' ' }, free)).toBe('next')
    expect(gmShortcut({ key: 'ArrowLeft' }, free)).toBe('prev')
    expect(gmShortcut({ key: 'Escape' }, free)).toBe('centre')
    expect(gmShortcut({ key: 'n' }, free)).toBeNull()
  })

  it('leaves keys alone while typing or with a dialog open', () => {
    for (const key of ['ArrowRight', ' ', 'ArrowLeft', 'Escape']) {
      expect(gmShortcut({ key }, { ...free, typing: true })).toBeNull()
      expect(gmShortcut({ key }, { ...free, dialogOpen: true })).toBeNull()
    }
  })

  it('lets a button keep Space but still takes the arrows from it', () => {
    const onButton = { ...free, space: true }
    expect(gmShortcut({ key: ' ' }, onButton)).toBeNull()
    expect(gmShortcut({ key: 'ArrowRight' }, onButton)).toBe('next')
  })

  it('lets a splitter or tab list keep the arrows', () => {
    const onSplitter = { ...free, arrows: true }
    expect(gmShortcut({ key: 'ArrowRight' }, onSplitter)).toBeNull()
    expect(gmShortcut({ key: 'ArrowLeft' }, onSplitter)).toBeNull()
  })

  it('ignores modifiers, auto-repeat and keys already handled', () => {
    expect(gmShortcut({ key: 'ArrowRight', metaKey: true }, free)).toBeNull()
    expect(gmShortcut({ key: 'ArrowLeft', shiftKey: true }, free)).toBeNull()
    expect(gmShortcut({ key: 'ArrowRight', repeat: true }, free)).toBeNull()
    expect(gmShortcut({ key: 'Escape', defaultPrevented: true }, free)).toBeNull()
  })
})
