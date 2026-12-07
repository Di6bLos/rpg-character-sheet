import { describe, expect, it } from 'vitest'
import { onDiceShown, type ShownRoll } from '../utils/dice'
import { canTakeOdds, freeRoll, freeText, parseFreeRoll } from '../utils/freeRoll'

/** An rng that rolls these faces in turn on any die size. */
function faces(sides: number, ...values: number[]) {
  let i = 0
  return () => (values[i++ % values.length]! - 0.5) / sides
}

describe('parseFreeRoll', () => {
  it('reads dice, several groups, a bare d and flat modifiers', () => {
    expect(parseFreeRoll('2d6+3')).toEqual({ groups: [{ sign: 1, count: 2, sides: 6 }], mod: 3 })
    expect(parseFreeRoll(' d20 ')).toEqual({ groups: [{ sign: 1, count: 1, sides: 20 }], mod: 0 })
    expect(parseFreeRoll('1d8 + 2d6 - 1')).toEqual({
      groups: [
        { sign: 1, count: 1, sides: 8 },
        { sign: 1, count: 2, sides: 6 },
      ],
      mod: -1,
    })
    expect(parseFreeRoll('3 + 1d4 - 1d4')?.groups[1]).toEqual({ sign: -1, count: 1, sides: 4 })
  })

  it('refuses what is not dice or asks for too many', () => {
    for (const bad of ['', 'abc', '2d', '5', '2d6 3', '101d6', '1d1', '2d6+x', '1d2000'])
      expect(parseFreeRoll(bad), bad).toBeNull()
  })

  it('writes the expression tidily and knows when advantage applies', () => {
    expect(freeText(parseFreeRoll('1d8+2D6-1')!)).toBe('1d8 + 2d6 - 1')
    expect(canTakeOdds(parseFreeRoll('d20+5'))).toBe(true)
    expect(canTakeOdds(parseFreeRoll('2d20'))).toBe(false)
    expect(canTakeOdds(parseFreeRoll('1d20+1d4'))).toBe(false)
  })
})

describe('freeRoll', () => {
  it('adds the groups and the modifier, one tray row per group', () => {
    const shown: ShownRoll[] = []
    const stop = onDiceShown((r) => shown.push(r))
    const out = freeRoll(parseFreeRoll('2d6+1d4+3')!, '', faces(6, 4, 5, 2))
    stop()
    expect(out).toEqual({ total: 14, line: '2d6 + 1d4 + 3: 14 (4, 5; 2 +3)' })
    expect(shown.map((r) => [r.sides, r.dice, r.total])).toEqual([
      [6, [4, 5], 9],
      [4, [2], 5],
    ])
  })

  it('keeps the higher d20 with advantage and the lower with disadvantage', () => {
    const shown: ShownRoll[] = []
    const stop = onDiceShown((r) => shown.push(r))
    expect(freeRoll(parseFreeRoll('d20+2')!, 'adv', faces(20, 7, 15)).line).toBe(
      '1d20 + 2 with advantage: 17 (7, 15, kept 15 +2)',
    )
    expect(freeRoll(parseFreeRoll('d20')!, 'dis', faces(20, 7, 15)).total).toBe(7)
    stop()
    expect(shown[0]).toMatchObject({ dice: [7, 15], dropped: [0], odds: -1 })
    expect(shown[1]).toMatchObject({ dice: [7, 15], dropped: [1], odds: 1 })
  })

  it('ignores advantage on anything but a lone d20, and subtracts negative groups', () => {
    expect(freeRoll(parseFreeRoll('2d6')!, 'adv', faces(6, 3)).line).toBe('2d6: 6 (3, 3)')
    expect(freeRoll(parseFreeRoll('1d8-1d4')!, '', faces(8, 6, 2)).total).toBe(5)
  })
})
