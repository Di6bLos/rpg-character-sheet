import { describe, expect, it } from 'vitest'
import { onDiceShown, type ShownRoll } from '../utils/dice'
import { freeRoll, freeText, oddsPlan, oddsWords, parseFreeRoll, withD20 } from '../utils/freeRoll'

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

  it('writes the expression tidily and adds a d20 to nothing', () => {
    expect(freeText(parseFreeRoll('1d8+2D6-1')!)).toBe('1d8 + 2d6 - 1')
    expect(freeText(withD20(parseFreeRoll('1d4+2')))).toBe('1d4 + 1d20 + 2')
    expect(freeText(withD20(null))).toBe('1d20')
  })
})

describe('freeRoll', () => {
  it('adds the groups and the modifier, one tray row per group', () => {
    const shown: ShownRoll[] = []
    const stop = onDiceShown((r) => shown.push(r))
    const out = freeRoll(parseFreeRoll('2d6+1d4+3')!, 0, faces(6, 4, 5, 2))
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
    expect(freeRoll(parseFreeRoll('d20+2')!, -1, faces(20, 7, 15)).line).toBe(
      '1d20 + 2 with advantage: 17 (7, 15, kept 15 +2)',
    )
    expect(freeRoll(parseFreeRoll('d20')!, 1, faces(20, 7, 15)).total).toBe(7)
    stop()
    expect(shown[0]).toMatchObject({ dice: [7, 15], dropped: [0], odds: -1 })
    expect(shown[1]).toMatchObject({ dice: [7, 15], dropped: [1], odds: 1 })
  })

  it('plans every kind of die: only a lone die rolls one more, the rest roll as written', () => {
    expect(oddsPlan({ sign: 1, count: 1, sides: 6 })).toEqual({ thrown: 2, keep: 1 })
    expect(oddsPlan({ sign: 1, count: 1, sides: 20 })).toEqual({ thrown: 2, keep: 1 })
    expect(oddsPlan({ sign: 1, count: 3, sides: 20 })).toEqual({ thrown: 3, keep: 1 })
    expect(oddsPlan({ sign: 1, count: 3, sides: 6 })).toEqual({ thrown: 3, keep: 2 })
    expect(oddsPlan({ sign: 1, count: 2, sides: 8 })).toEqual({ thrown: 2, keep: 1 })
  })

  it('keeps the highest or lowest of any number of d20s', () => {
    const shown: ShownRoll[] = []
    const stop = onDiceShown((r) => shown.push(r))
    expect(freeRoll(parseFreeRoll('3d20')!, -1, faces(20, 4, 18, 9)).line).toBe(
      '3d20 with advantage: 18 (4, 18, 9, kept 18)',
    )
    expect(freeRoll(parseFreeRoll('3d20')!, 1, faces(20, 12, 3, 9)).total).toBe(3)
    stop()
    expect(shown[0]).toMatchObject({ dice: [4, 18, 9], dropped: [0, 2], odds: -1 })
    expect(shown[1]).toMatchObject({ dice: [12, 3, 9], dropped: [0, 2], odds: 1 })
  })

  it('works on every other die: a lone one rolls two, several drop the worst', () => {
    const shown: ShownRoll[] = []
    const stop = onDiceShown((r) => shown.push(r))
    expect(freeRoll(parseFreeRoll('1d8+1')!, -1, faces(8, 3, 7)).line).toBe(
      '1d8 + 1 with advantage: 8 (3, 7, kept 7 +1)',
    )
    expect(freeRoll(parseFreeRoll('3d6')!, -1, faces(6, 2, 5, 4)).line).toBe(
      '3d6 with advantage: 9 (2, 5, 4, kept 5, 4)',
    )
    expect(freeRoll(parseFreeRoll('3d6')!, 1, faces(6, 2, 5, 4)).total).toBe(6)
    stop()
    expect(shown[0]).toMatchObject({ sides: 8, dice: [3, 7], dropped: [0], odds: -1 })
    expect(shown[1]).toMatchObject({ sides: 6, dice: [2, 5, 4], dropped: [0], odds: -1 })
    expect(shown[2]).toMatchObject({ dice: [2, 5, 4], dropped: [1], odds: 1 })
  })

  it('stacks: each level more throws one die more and keeps as many', () => {
    expect(oddsPlan({ sign: 1, count: 1, sides: 6 }, 2)).toEqual({ thrown: 3, keep: 1 })
    expect(oddsPlan({ sign: 1, count: 3, sides: 6 }, 2)).toEqual({ thrown: 4, keep: 2 })
    expect(oddsPlan({ sign: 1, count: 3, sides: 20 }, 3)).toEqual({ thrown: 5, keep: 1 })
    expect(oddsWords(-2)).toBe('with 2× advantage')
    expect(oddsWords(1)).toBe('with disadvantage')
    const shown: ShownRoll[] = []
    const stop = onDiceShown((r) => shown.push(r))
    expect(freeRoll(parseFreeRoll('1d20')!, -2, faces(20, 4, 17, 9)).line).toBe(
      '1d20 with 2× advantage: 17 (4, 17, 9, kept 17)',
    )
    expect(freeRoll(parseFreeRoll('3d6')!, 2, faces(6, 6, 2, 5, 1)).total).toBe(3)
    stop()
    expect(shown[0]).toMatchObject({ dice: [4, 17, 9], dropped: [0, 2], odds: -2 })
    expect(shown[1]).toMatchObject({ dice: [6, 2, 5, 1], dropped: [0, 2], odds: 2 })
  })

  it('subtracts negative groups, where advantage keeps the lower dice', () => {
    expect(freeRoll(parseFreeRoll('1d8-1d4')!, 0, faces(8, 6, 2)).total).toBe(5)
    const shown: ShownRoll[] = []
    const stop = onDiceShown((r) => shown.push(r))
    const out = freeRoll(parseFreeRoll('1d6-1d6')!, -1, faces(6, 2, 5, 1, 6))
    stop()
    expect(out.total).toBe(4)
    expect(shown[1]).toMatchObject({ dice: [1, 6], dropped: [1] })
  })
})
