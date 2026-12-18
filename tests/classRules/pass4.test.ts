import { describe, expect, it } from 'vitest'
import { hero, onTurn, play } from './kit'

describe('Cheat: one tile per limit', () => {
  it('names each of an ability’s unnamed limits', () => {
    const sheet = onTurn(hero('cheat', 10, 0, ['Quick Read']), 10)
    play(sheet, 10, ({ board }) => {
      const names = board.map((t) => t.name).filter((n) => /^(Cheat|Quick Read)\b/.test(n))
      expect(names.sort()).toEqual([
        'Cheat (per day)',
        'Cheat (per round)',
        'Quick Read (per day)',
        'Quick Read (per encounter)',
      ])
    })
  })
})
