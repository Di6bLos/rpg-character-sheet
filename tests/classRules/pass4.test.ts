import { describe, expect, it } from 'vitest'
import { nextTick, ref } from 'vue'
import { character, withSheet } from '../helpers/board'
import type { NimbleSheet } from '../../types/sheets'
import { holdAllyEffect } from '../../utils/nimbleAllyEffects'
import { applyEffect } from '../../utils/nimbleEffects'
import {
  abilityCounters,
  actionsLeft,
  endTurn,
  rage,
  reprieveOrCourage,
  resumeTurn,
  takeDamage,
  turnActions,
} from '../../utils/nimblePlay'
import { hero, onTurn, play } from './kit'

const g = globalThis as unknown as Record<string, (...a: unknown[]) => never>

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

/** A raging level 2 Berserker on their turn, with the tracker's turn steps running. */
async function tracked(
  fn: (t: {
    sheet: NimbleSheet
    said: string[]
    to: (id: string, round?: number) => Promise<void>
  }) => void | Promise<void>,
) {
  const start = onTurn(hero('berserker', 2), 2)
  await withSheet(character(start, 'nimble', 2), async () => {
    const editor = g.useSheet!() as unknown as {
      draft: { value: { sheet: NimbleSheet } }
      say: (m: string) => void
    }
    const said: string[] = []
    editor.say = (m) => said.push(m)
    const turn = ref<string | null>('hero')
    const round = ref<number | null>(1)
    g.useTrackerTurnSteps!(editor, { characterId: 'hero', turnCharacterId: turn, round })
    await nextTick()
    const sheet = editor.draft.value.sheet
    await fn({
      sheet,
      said,
      to: async (id, r = round.value!) => {
        turn.value = id
        round.value = r
        await nextTick()
      },
    })
  })
}

describe('Shared: the GM going back to a turn already ended', () => {
  it('resumes the turn (Previous turn): no second refill, no second Intensifying Fury', async () => {
    await tracked(async ({ sheet, said, to }) => {
      rage(sheet, 2, false, () => 0.5)
      const fury = [...sheet.resource.rolls]
      sheet.uses['Rage@turn'] = { used: 1 }
      const spent = sheet.actionsSpent
      await to('goblin')
      expect(sheet.turnActive).toBe(false)
      expect(sheet.lastTurn?.round).toBe(1)
      await to('hero')
      expect(said.at(-1)).toMatch(/^Back to your turn/)
      expect(sheet.turnActive).toBe(true)
      expect(sheet.resource.rolls).toEqual(fury)
      expect(sheet.actionsSpent).toBe(spent)
      expect(sheet.uses['Rage@turn']!.used).toBe(1)
    })
  })

  it('resumes across a round boundary (Make active turn on last round’s token)', async () => {
    await tracked(async ({ sheet, said, to }) => {
      rage(sheet, 2, false, () => 0.5)
      const fury = [...sheet.resource.rolls]
      await to('goblin')
      await to('ogre', 2)
      await to('hero', 1)
      expect(said.at(-1)).toMatch(/^Back to your turn/)
      expect(sheet.resource.rolls).toEqual(fury)
    })
  })

  it('counts an off-turn reaction paid between End turn and going back', async () => {
    await tracked(async ({ sheet, to }) => {
      sheet.actionsSpent = 1
      await to('goblin')
      sheet.actionsSpent += 1
      sheet.reactionsUsed.push('Defend')
      await to('hero')
      expect(sheet.actionsSpent).toBe(2)
      expect(sheet.reactionsUsed).toContain('Defend')
    })
  })

  it('then ends and starts turns as usual (Undo moves on again; the next round starts fresh)', async () => {
    await tracked(async ({ sheet, said, to }) => {
      rage(sheet, 2, false, () => 0.5)
      await to('goblin')
      await to('hero')
      await to('goblin')
      expect(sheet.turnActive).toBe(false)
      expect(said.at(-1)).toMatch(/^End of turn/)
      const dice = sheet.resource.rolls.length
      await to('hero', 2)
      expect(said.some((m) => m.startsWith('Your turn') && m.includes('Intensifying Fury'))).toBe(
        true,
      )
      expect(sheet.resource.rolls.length).toBe(dice + 1)
      expect(actionsLeft(sheet)).toBe(turnActions(sheet))
    })
  })

  it('leaves alone what changed after End turn', () => {
    const sheet = onTurn(hero('berserker', 2), 2)
    sheet.actionsSpent = 2
    endTurn(sheet, 2)
    sheet.hp -= 5
    sheet.conditions = ['Prone']
    const hp = sheet.hp
    resumeTurn(sheet)
    expect(sheet.hp).toBe(hp)
    expect(sheet.conditions).toEqual(['Prone'])
    expect(sheet.actionsSpent).toBe(2)
  })
})

describe('Oathsworn: Glorious Reprieve or Courage! first', () => {
  const withoutCourage = () => {
    const sheet = hero('oathsworn', 11, 'refuge')
    sheet.abilities = sheet.abilities.filter((a) => a.name !== 'Courage!')
    return sheet
  }
  const fall = (courageFirst?: boolean) => {
    const sheet = onTurn(hero('oathsworn', 11, 'refuge', ['Courage!']), 11)
    sheet.courageFirst = courageFirst
    const said = takeDamage(sheet, sheet.hp + 10, 11)
    const used = abilityCounters(sheet, 11).find((e) => e.ability.name === 'Courage!')!.counters[0]!
      .used
    return { sheet, said, used }
  }

  it('offers the choice to a hero with both', () => {
    expect(reprieveOrCourage(hero('oathsworn', 11, 'refuge', ['Courage!']))).toBe(true)
    expect(reprieveOrCourage(withoutCourage())).toBe(false)
  })

  it('Glorious Reprieve first (the default): a Wound, Courage! kept', () => {
    const { sheet, said, used } = fall()
    expect([sheet.hp, sheet.wounds, used]).toEqual([1, 1, 0])
    expect(said).toMatch(/^Glorious Reprieve/)
  })

  it('Courage! first: spent, no Wound', () => {
    const { sheet, said, used } = fall(true)
    expect([sheet.hp, sheet.wounds, used]).toEqual([1, 0, 1])
    expect(said).toMatch(/^Courage!/)
  })

  it('Courage! first with none left falls back to Glorious Reprieve', () => {
    const sheet = onTurn(hero('oathsworn', 11, 'refuge', ['Courage!']), 11)
    sheet.courageFirst = true
    takeDamage(sheet, sheet.hp + 10, 11)
    sheet.hp = 5
    takeDamage(sheet, 50, 11)
    expect([sheet.hp, sheet.wounds]).toEqual([1, 1])
  })

  it('an ally’s Courage! follows the same choice', () => {
    const sheet = onTurn(withoutCourage(), 11)
    holdAllyEffect(sheet, { key: 'courage', from: 'Lark' } as never)
    expect(reprieveOrCourage(sheet)).toBe(true)
    sheet.courageFirst = true
    expect(takeDamage(sheet, sheet.hp + 10, 11)).toMatch(/^Courage! \(Lark\)/)
    expect(sheet.wounds).toBe(0)
  })
})

describe('Stormshifter: no weapons in a beast form', () => {
  it.each(['Fearsome Beast', 'Harmless beast'])(
    '%s: the Staff is out, the form’s attack is in',
    (form) => {
      const sheet = onTurn(hero('stormshifter', 10, 'sky-storm'), 10)
      applyEffect(sheet, 10, form)
      play(sheet, 10, ({ tile, actions, said }) => {
        const staff = actions.attacks.value[0]!
        expect(staff.why).toBe(`No weapons in ${form} form`)
        expect(tile(staff.name)!.unavailable).toBe(`No weapons in ${form} form`)
        const spent = sheet.actionsSpent
        staff.roll()
        expect(sheet.actionsSpent).toBe(spent)
        expect(said.at(-1)).toContain('No weapons')
        if (form === 'Fearsome Beast') expect(tile('Gore')!.unavailable).toBe('')
      })
    },
  )
})
