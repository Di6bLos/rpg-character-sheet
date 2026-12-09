import { describe, expect, it } from 'vitest'
import { readDiceSetting, sendsDice, showsSharedDice } from '~/utils/diceShare'

describe('shared table dice', () => {
  it('sends only a player’s rolls, and only while sharing is on', () => {
    expect(sendsDice(false, true)).toBe(true)
    expect(sendsDice(false, false)).toBe(false)
    expect(sendsDice(true, true)).toBe(false)
    expect(sendsDice(true, false)).toBe(false)
  })

  it('throws others’ dice only while the table shares them and this screen shows them', () => {
    expect(showsSharedDice(true, true)).toBe(true)
    expect(showsSharedDice(true, false)).toBe(false)
    expect(showsSharedDice(false, true)).toBe(false)
    expect(showsSharedDice(false, false)).toBe(false)
  })

  it('reads the GM’s switch from the broadcast', () => {
    expect(readDiceSetting({ on: false })).toBe(false)
    expect(readDiceSetting({ on: true })).toBe(true)
    expect(readDiceSetting({ on: 'no' })).toBeNull()
    expect(readDiceSetting(null)).toBeNull()
    expect(readDiceSetting(undefined)).toBeNull()
  })
})
