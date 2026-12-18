import { describe, expect, it } from 'vitest'
import { nextTick, ref } from 'vue'
import { character, withSheet } from '../helpers/board'
import { NIMBLE_CLASSES } from '../../data/nimble/classes'
import { summonById } from '../../data/nimble/summons'
import type { NimbleSheet } from '../../types/sheets'
import {
  addSummon,
  availableSummons,
  sacrificeSummon,
  slaySummon,
  summonStats,
} from '../../utils/nimbleSummons'
import { holdAllyEffect } from '../../utils/nimbleAllyEffects'
import { addCondition } from '../../utils/nimbleConditions'
import { applyEffect } from '../../utils/nimbleEffects'
import {
  abilityCounters,
  actionsLeft,
  beginEncounter,
  endEncounter,
  endTurn,
  rage,
  reprieveOrCourage,
  resumeTurn,
  rollInitiative,
  safeRest,
  startTurn,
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

const withAllOptions = (slug: string, level: number, sub: string) => {
  const cls = NIMBLE_CLASSES.find((c) => c.slug === slug)!
  const sheet = hero(slug, level, sub)
  const have = new Set(sheet.abilities.map((a) => a.name))
  for (const pool of cls.pools)
    for (const o of pool.options)
      if (!have.has(o.name)) sheet.abilities.push({ name: o.name, src: pool.name, desc: o.desc })
  return sheet
}

const SUMMONERS = NIMBLE_CLASSES.flatMap((cls) =>
  cls.subclasses
    .map((sub) => [cls.slug, sub.slug] as const)
    .filter(([slug, sub]) => availableSummons(withAllOptions(slug, 10, sub)).length > 0),
)

describe('Summons in combat: summon, cap, slain by the GM, sacrifice, re-summon, rest', () => {
  it.each(SUMMONERS)('%s (%s) level 10, all options', (slug, sub) => {
    const level = 10
    const sheet = withAllOptions(slug, level, sub)
    sheet.mana.current = sheet.mana.max
    beginEncounter(sheet, level)
    rollInitiative(sheet, level, () => 0.5)
    startTurn(sheet, level)
    const said: string[] = []
    for (const def of availableSummons(sheet)) {
      said.push(addSummon(sheet, level, def.id), addSummon(sheet, level, def.id))
      const cap = summonStats(sheet, level, def).cap
      const count = () => sheet.summons.filter((s) => s.def === def.id).length
      if (Number.isFinite(cap)) expect(count(), `${def.id} cap`).toBeLessThanOrEqual(cap)
      const first = sheet.summons.find((s) => s.def === def.id)
      if (!first) continue
      const n = count()
      said.push(slaySummon(sheet, level, first.id))
      expect(sheet.summons.some((s) => s.id === first.id)).toBe(false)
      said.push(addSummon(sheet, level, def.id))
      expect(count(), `${def.id} re-summoned after one was slain`).toBeGreaterThanOrEqual(n)
      const next = sheet.summons.find((s) => s.def === def.id)
      if (next) said.push(sacrificeSummon(sheet, level, next.id))
      said.push(addSummon(sheet, level, def.id))
    }
    for (const line of said) expect(line).not.toMatch(/undefined|NaN|\[object/)
    const kinds = () => new Set(sheet.summons.map((s) => s.def))
    const fought = kinds()
    endEncounter(sheet, level)
    for (const id of fought)
      expect(kinds().has(id), `${id} after combat`).toBe(
        !summonById(id)?.endsOn?.includes('encounter'),
      )
    const kept = kinds()
    safeRest(sheet, level)
    for (const id of kept)
      expect(kinds().has(id), `${id} after a Safe Rest`).toBe(
        !summonById(id)?.endsOn?.includes('rest'),
      )
  })
})

describe('Out of turn: reactions while Incapacitated, Dazed or Dying (Core p. 9, 11)', () => {
  const offTurn = (slug: string, sub: string) => {
    const sheet = withAllOptions(slug, 10, sub)
    sheet.mana.current = sheet.mana.max
    beginEncounter(sheet, 10)
    rollInitiative(sheet, 10, () => 0.5)
    startTurn(sheet, 10)
    endTurn(sheet, 10)
    return sheet
  }
  const ALL = NIMBLE_CLASSES.flatMap((cls) =>
    cls.subclasses.map((s) => [cls.slug, s.slug] as const),
  )
  const reactions = (sheet: NimbleSheet) =>
    play(sheet, 10, ({ board }) => board.filter((t) => t.group === 'react'))

  it.each(ALL)('%s (%s): Incapacitated, no reaction is Ready', (slug, sub) => {
    const sheet = offTurn(slug, sub)
    addCondition(sheet, 'Incapacitated')
    expect(
      reactions(sheet)
        .filter((t) => t.unavailable === '')
        .map((t) => t.name),
    ).toEqual([])
  })

  it.each(ALL)(
    '%s (%s): Dying or Dazed, reactions stop when the next turn’s actions run out',
    (slug, sub) => {
      for (const state of ['Dying', 'Dazed']) {
        const sheet = offTurn(slug, sub)
        if (state === 'Dying') takeDamage(sheet, sheet.hp + sheet.tempHp + 500, 10)
        else addCondition(sheet, 'Dazed')
        const max = turnActions(sheet)
        for (const t of reactions(sheet)) {
          if (t.choices) continue
          play(sheet, 10, ({ tile }) => {
            const now = tile(t.name)
            if (now && now.unavailable === '') now.use()
          })
          expect(sheet.actionsSpent, `${state}: ${t.name}`).toBeLessThanOrEqual(max)
        }
        for (const t of reactions(sheet))
          if (
            t.actions > 0 &&
            actionsLeft(sheet) < t.actions &&
            !/^When(?:ever)? you (?:use )?(?:Defend|Interpose)\b/.test(
              t.desc.replace(/^\([^)]*\)\s*/, ''),
            )
          )
            expect(t.unavailable, `${state}: ${t.name} with no actions left`).not.toBe('')
      }
    },
  )
})
