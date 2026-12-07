import { describe, expect, it } from 'vitest'
import { classifyLayout, keyboardOpen, phoneRole, phoneTabs, pickTab } from '~/utils/boardLayout'

describe('classifyLayout', () => {
  it.each([
    [360, 'phone'],
    [767, 'phone'],
    [768, 'tablet'],
    [1023, 'tablet'],
    [1024, 'tablet'],
    [1279, 'tablet'],
    [1280, 'desktop'],
    [1920, 'desktop'],
  ])('%i → %s', (w, expected) => expect(classifyLayout(w)).toBe(expected))

  it('a short touch screen (a phone turned sideways) is a phone at any width', () => {
    expect(classifyLayout(844, true)).toBe('phone')
    expect(classifyLayout(932, true)).toBe('phone')
    expect(classifyLayout(1366, true)).toBe('phone')
    expect(classifyLayout(844, false)).toBe('tablet')
  })
})

describe('keyboardOpen', () => {
  it('150px is not open', () => expect(keyboardOpen(800, 650)).toBe(false))
  it('151px is open', () => expect(keyboardOpen(800, 649)).toBe(true))
  it('pinch-zoomed to 2x is not open', () => expect(keyboardOpen(800, 400, 2)).toBe(false))
  it('the keyboard while zoomed is still open', () => expect(keyboardOpen(800, 250, 2)).toBe(true))
})

describe('phone tabs', () => {
  it('player', () =>
    expect(phoneTabs('player', true)).toEqual(['actions', 'hero', 'party', 'chat', 'dice']))
  it('gm', () =>
    expect(phoneTabs('gm', true)).toEqual(['encounter', 'creature', 'party', 'chat', 'dice']))
  it('watcher', () => expect(phoneTabs('watcher', true)).toEqual(['party', 'chat', 'dice']))
  it('watcher with a stale Actions tab falls back to Party', () =>
    expect(pickTab('watcher', true, 'actions')).toBe('party'))
  it('keeps a valid saved tab', () => expect(pickTab('player', true, 'dice')).toBe('dice'))
  it('the retired Scribe tab opens Chat (Scribe is a toggle there)', () =>
    expect(pickTab('player', true, 'scribe')).toBe('chat'))
  it('role', () => expect(phoneRole({ gmControls: false, hero: false })).toBe('watcher'))
})

describe('a player without actions', () => {
  it('gets Hero first and no Actions tab', () => {
    expect(phoneTabs('player', false)).toEqual(['hero', 'party', 'chat', 'dice'])
    expect(pickTab('player', false, 'actions')).toBe('hero')
    expect(pickTab('player', true, null)).toBe('actions')
  })
})
