// Beastshift forms on the battle board (composables/useBattleActions statusTiles, useNimbleActions
// useEffect): Friend of Beasts waives a Harmless beast's charge, but Beastshift still costs its
// action, on the tile and when used.
import { describe, expect, it } from 'vitest'
import { NIMBLE_CLASSES } from '../data/nimble/classes'
import type { BattleTile } from '../composables/useBattleActions'
import {
  abilityCounters,
  actionsLeft,
  beginEncounter,
  endTurn,
  newRound,
  rollInitiative,
  startTurn,
} from '../utils/nimblePlay'
import { character, withSheet } from './helpers/board'
import { build, levelTo } from './helpers/nimble'

const g = globalThis as unknown as {
  useBattleActions: (o: { onResult: (m: string) => void }) => {
    actions: { value: BattleTile[] }
  }
}

function fangClaw(sub = 'fang-claw', level = 7) {
  const cls = NIMBLE_CLASSES.find((c) => c.slug === 'stormshifter')!
  const sheet = build(cls)
  levelTo(sheet, level, sub)
  beginEncounter(sheet)
  rollInitiative(sheet, 7)
  startTurn(sheet, 7)
  endTurn(sheet, 7)
  startTurn(sheet, 7)
  sheet.actionsSpent = 0
  return sheet
}

const tile = (sheet: ReturnType<typeof fangClaw>, name: string) =>
  withSheet(character(sheet, 'nimble', 7), () =>
    g.useBattleActions({ onResult: () => {} }).actions.value.find((t) => t.name === name),
  )

describe('Beastshift on the board', () => {
  it('Friend of Beasts waives the charge, not the action', () => {
    const sheet = fangClaw()
    expect(sheet.abilities.some((a) => a.name === 'Friend of Beasts')).toBe(true)
    const before = actionsLeft(sheet)
    const harmless = tile(sheet, 'Harmless beast')!
    expect(harmless.actions).toBe(1)
    expect(harmless.unavailable).toBe('')
    const usesBefore = JSON.stringify(sheet.uses)
    withSheet(character(sheet, 'nimble', 7), () =>
      g
        .useBattleActions({ onResult: () => {} })
        .actions.value.find((t) => t.name === 'Harmless beast')!
        .use(),
    )
    expect(sheet.effects.some((e) => e.source === 'Harmless beast')).toBe(true)
    expect(actionsLeft(sheet)).toBe(before - 1)
    expect(JSON.stringify(sheet.uses)).toBe(usesBefore)
  })

  it("the Sting attack's (1/round) is the form's, not a Direbeast Form counter that takes Interpose and mana", () => {
    const sheet = fangClaw('sky-storm')
    expect(sheet.abilities.some((a) => a.desc.includes('Gain the Sting attack ((1/round)'))).toBe(
      true,
    )
    expect(abilityCounters(sheet, 7).some((e) => e.ability.name.startsWith('Direbeast Form'))).toBe(
      false,
    )
    expect(tile(sheet, 'Direbeast Form (3)')).toBeUndefined()
    expect(tile(sheet, 'Beast of Nightmares')).toBeDefined()
  })

  const use = (sheet: ReturnType<typeof fangClaw>, name: string) =>
    withSheet(character(sheet, 'nimble', 7), () =>
      g
        .useBattleActions({ onResult: () => {} })
        .actions.value.find((t) => t.name === name)!
        .use(),
    )
  const forms = (sheet: ReturnType<typeof fangClaw>) => sheet.effects.map((e) => e.source)

  it('Swiftshift: from one Direbeast form to another is free on your turn, with no temp HP', () => {
    const sheet = fangClaw()
    use(sheet, 'Beast of the Pack')
    const actions = actionsLeft(sheet)
    const uses = JSON.stringify(sheet.uses)
    const fearsome = tile(sheet, 'Fearsome Beast')!
    expect(fearsome.actions).toBe(0)
    expect(fearsome.unavailable).toBe('')
    use(sheet, 'Fearsome Beast')
    expect(forms(sheet)).toEqual(['Fearsome Beast'])
    expect(actionsLeft(sheet)).toBe(actions)
    expect(JSON.stringify(sheet.uses)).toBe(uses)
    expect(sheet.tempHp).toBe(0)
  })

  it('Swiftshift: off your turn it is a reaction for 1 mana, and needs the mana', () => {
    const sheet = fangClaw()
    use(sheet, 'Beast of the Pack')
    endTurn(sheet, 7)
    const mana = sheet.mana.current
    expect(tile(sheet, 'Beast of Nightmares')!.unavailable).toBe('')
    use(sheet, 'Beast of Nightmares')
    expect(forms(sheet)).toEqual(['Beast of Nightmares'])
    expect(sheet.mana.current).toBe(mana - 1)
    sheet.mana.current = 0
    expect(tile(sheet, 'Beast of the Pack')!.unavailable).toBe('Needs 1 mana')
  })

  it('without Swiftshift, a new Direbeast form still costs its action and a charge', () => {
    const sheet = fangClaw('sky-storm')
    use(sheet, 'Beast of the Pack')
    const actions = actionsLeft(sheet)
    const uses = JSON.stringify(sheet.uses)
    expect(tile(sheet, 'Fearsome Beast')!.actions).toBe(1)
    use(sheet, 'Fearsome Beast')
    expect(actionsLeft(sheet)).toBe(actions - 1)
    expect(JSON.stringify(sheet.uses)).not.toBe(uses)
  })

  it('a Beast of Nightmares cannot Defend or Interpose', () => {
    const sheet = fangClaw()
    use(sheet, 'Beast of Nightmares')
    const actions = actionsLeft(sheet)
    expect(tile(sheet, 'Defend')!.unavailable).toBe('Not as a Beast of Nightmares')
    expect(tile(sheet, 'Interpose')!.unavailable).toBe('Not as a Beast of Nightmares')
    use(sheet, 'Defend')
    expect(sheet.reactionsUsed).toEqual([])
    expect(actionsLeft(sheet)).toBe(actions)
  })

  it('Windborne Protector, Storm Wake and Venomous Gaze shift you into their form', () => {
    for (const [name, form, offTurn] of [
      ['Windborne Protector', 'Fearsome Beast', true],
      ['Storm Wake', 'Beast of the Pack', false],
      ['Venomous Gaze', 'Beast of Nightmares', false],
    ] as const) {
      const sheet = fangClaw('fang-claw', 11)
      if (offTurn) endTurn(sheet, 11)
      const mana = sheet.mana.current
      withSheet(character(sheet, 'nimble', 11), () =>
        g
          .useBattleActions({ onResult: () => {} })
          .actions.value.find((t) => t.name === name)!
          .use(),
      )
      expect(forms(sheet), name).toEqual([form])
      expect(sheet.mana.current, name).toBeLessThan(mana)
    }
  })

  it('Beast of Nightmares: the Sting attack is 1/round', () => {
    const sheet = fangClaw()
    use(sheet, 'Beast of Nightmares')
    expect(tile(sheet, 'Sting')!.unavailable).toBe('')
    use(sheet, 'Sting')
    expect(tile(sheet, 'Sting')!.unavailable).toBe('Used this round')
    const left = actionsLeft(sheet)
    use(sheet, 'Sting')
    expect(actionsLeft(sheet)).toBe(left)
    endTurn(sheet, 7)
    startTurn(sheet, 7)
    expect(tile(sheet, 'Sting')!.unavailable).toBe('Used this round')
    endTurn(sheet, 7)
    newRound(sheet, 7)
    startTurn(sheet, 7)
    expect(tile(sheet, 'Sting')!.unavailable).toBe('')
  })

  it('ending a form waits for your turn', () => {
    const sheet = fangClaw()
    use(sheet, 'Beast of the Pack')
    endTurn(sheet, 7)
    expect(tile(sheet, 'End Beast of the Pack')!.unavailable).toBe('Not your turn')
    use(sheet, 'End Beast of the Pack')
    expect(forms(sheet)).toEqual(['Beast of the Pack'])
    startTurn(sheet, 7)
    expect(tile(sheet, 'End Beast of the Pack')!.unavailable).toBe('')
    use(sheet, 'End Beast of the Pack')
    expect(forms(sheet)).toEqual([])
  })

  it('utility spells: Feather Fall is a reaction, and a cast ends Beastshift', () => {
    const sheet = fangClaw()
    sheet.spells.utility = ['Feather Fall', 'Wind Whisper']
    use(sheet, 'Beast of the Pack')
    endTurn(sheet, 7)
    expect(tile(sheet, 'Wind Whisper')!.unavailable).toBe('Not your turn')
    const fall = tile(sheet, 'Feather Fall')!
    expect(fall.kind).toBe('reaction')
    expect(fall.unavailable).toBe('')
    const spent = sheet.actionsSpent
    use(sheet, 'Feather Fall')
    expect(sheet.reactionsUsed).toContain('Feather Fall')
    expect(sheet.actionsSpent).toBe(spent + 1)
    expect(forms(sheet)).toEqual([])
    expect(tile(sheet, 'Feather Fall')!.unavailable).toBe('Used this round')
    startTurn(sheet, 7)
    use(sheet, 'Beast of the Pack')
    use(sheet, 'Wind Whisper')
    expect(forms(sheet)).toEqual([])
  })

  it('Beast of Nightmares: an Opportunity Attack with a spent Sting keeps the reaction', () => {
    const sheet = fangClaw()
    use(sheet, 'Beast of Nightmares')
    use(sheet, 'Sting')
    endTurn(sheet, 7)
    const oa = tile(sheet, 'Opportunity Attack')!
    const sting = oa.choices!.find((c) => c.key === 'Sting')!
    expect(sting.unavailable).toBe('Used this round')
    withSheet(character(sheet, 'nimble', 7), () =>
      g
        .useBattleActions({ onResult: () => {} })
        .actions.value.find((t) => t.name === 'Opportunity Attack')!
        .choices!.find((c) => c.key === 'Sting')!
        .use(),
    )
    expect(sheet.reactionsUsed).toEqual([])
  })

  it('Swiftshift: when you roll Initiative, Beastshift is free until your first turn ends', () => {
    const cls = NIMBLE_CLASSES.find((c) => c.slug === 'stormshifter')!
    const sheet = build(cls)
    levelTo(sheet, 7, 'fang-claw')
    beginEncounter(sheet)
    const before = tile(sheet, 'Fearsome Beast')!
    expect(before.actions).toBe(1)
    rollInitiative(sheet, 7)
    const free = tile(sheet, 'Fearsome Beast')!
    expect(free.actions).toBe(0)
    expect(free.unavailable).toBe('')
    expect(free.detail).toContain('free (Swiftshift)')
    const uses = JSON.stringify({ ...sheet.uses, 'Beastshift~ready': { used: 0 } })
    const spent = sheet.actionsSpent
    use(sheet, 'Fearsome Beast')
    expect(forms(sheet)).toEqual(['Fearsome Beast'])
    expect(sheet.actionsSpent).toBe(spent)
    expect(sheet.tempHp).toBe(0)
    expect(JSON.stringify(sheet.uses)).toBe(uses)
    expect(tile(sheet, 'Harmless beast')!.actions).toBe(1)
  })

  it('Swiftshift: the free Beastshift lapses when your first turn ends', () => {
    const cls = NIMBLE_CLASSES.find((c) => c.slug === 'stormshifter')!
    const sheet = build(cls)
    levelTo(sheet, 7, 'fang-claw')
    beginEncounter(sheet)
    rollInitiative(sheet, 7)
    startTurn(sheet, 7)
    expect(tile(sheet, 'Fearsome Beast')!.actions).toBe(0)
    endTurn(sheet, 7)
    expect(tile(sheet, 'Fearsome Beast')!.actions).toBe(1)
  })

  it('without Swiftshift, rolling Initiative leaves Beastshift at its action', () => {
    const cls = NIMBLE_CLASSES.find((c) => c.slug === 'stormshifter')!
    const sheet = build(cls)
    levelTo(sheet, 7, 'sky-storm')
    beginEncounter(sheet)
    rollInitiative(sheet, 7)
    expect(tile(sheet, 'Fearsome Beast')!.actions).toBe(1)
  })

  const reroll = (sheet: ReturnType<typeof fangClaw>) => tile(sheet, 'Fearsome: force a reroll')
  const pick = (sheet: ReturnType<typeof fangClaw>, name: string) => {
    const said: string[] = []
    withSheet(character(sheet, 'nimble', 7), () =>
      g
        .useBattleActions({ onResult: (m) => said.push(m) })
        .actions.value.find((t) => t.name === 'Fearsome: force a reroll')!
        .choices!.find((c) => c.key === name)!
        .use(),
    )
    return said.join(' ')
  }

  it('Fearsome: Defend or Interpose and spend 1 mana to force a reroll, said for the GM', () => {
    const sheet = fangClaw('sky-storm')
    expect(reroll(sheet)).toBeUndefined()
    use(sheet, 'Fearsome Beast')
    endTurn(sheet, 7)
    const mana = sheet.mana.current
    const t = reroll(sheet)!
    expect(t.unavailable).toBe('')
    expect(t.mana).toBe(1)
    expect(t.choices!.map((c) => c.label)).toEqual([
      'Defend and reroll · 1 mana',
      'Interpose and reroll · 1 mana',
    ])
    const said = pick(sheet, 'Defend')
    expect(said).toMatch(/^Fearsome: .+ forces the attacker to reroll and keeps either result/)
    expect(sheet.reactionsUsed).toEqual(['Defend'])
    expect(sheet.mana.current).toBe(mana - 1)
    const again = reroll(sheet)!.choices![0]!
    expect(again.label).toBe('With the Defend you took · 1 mana')
    expect(again.unavailable).toBe('Already rerolled with this Defend')
    pick(sheet, 'Defend')
    expect(sheet.reactionsUsed).toEqual(['Defend'])
    expect(sheet.mana.current).toBe(mana - 1)
    startTurn(sheet, 7)
    expect(reroll(sheet)!.choices![0]!.unavailable).toBe('Already rerolled with this Defend')
    endTurn(sheet, 7)
    expect(reroll(sheet)!.choices![0]!.unavailable).toBe('')
  })

  it('Fearsome: needs the mana, and says so', () => {
    const sheet = fangClaw('sky-storm')
    use(sheet, 'Fearsome Beast')
    sheet.mana.current = 0
    const t = reroll(sheet)!
    expect(t.unavailable).toBe('Needs 1 mana')
    expect(t.choices!.every((c) => c.unavailable === 'Needs 1 mana')).toBe(true)
    expect(pick(sheet, 'Interpose')).toBe('Fearsome: Needs 1 mana.')
    expect(sheet.reactionsUsed).toEqual([])
  })

  it('Fearsome: only in the Fearsome Beast form', () => {
    const sheet = fangClaw('sky-storm')
    use(sheet, 'Beast of the Pack')
    expect(reroll(sheet)).toBeUndefined()
  })
})
