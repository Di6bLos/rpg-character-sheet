// Berserker (Heroes pp. 6–11): each mechanical claim of the class, checked against the app's rules.
import { describe, expect, it } from 'vitest'
import { sheetResource } from '../../utils/nimbleBuild'
import { addCondition, conditionMods } from '../../utils/nimbleConditions'
import {
  afterAttack,
  endEncounter,
  endTurn,
  fieldRest,
  furyMax,
  gainWounds,
  newRound,
  rage,
  rollInitiative,
  spendFury,
  startTurn,
  takeDamage,
  turnActions,
} from '../../utils/nimblePlay'
import { moveSpaces, spacesMoved } from '../../utils/nimbleTracked'
import { faces, hero, onTurn, play } from './kit'

describe('Berserker: Fury Dice', () => {
  it.each([
    [1, 4, 1],
    [5, 4, 2],
    [6, 6, 2],
    [9, 8, 2],
    [13, 10, 2],
    [17, 12, 2],
  ])('level %i: Rage rolls d%i ×%i', (level, die, count) => {
    const sheet = onTurn(hero('berserker', level), level)
    expect(sheetResource(sheet, level)!.die).toBe(die)
    rage(sheet, level)
    expect(sheet.resource.rolls).toHaveLength(count)
    expect(sheet.resource.rolls.every((v) => v >= 1 && v <= die)).toBe(true)
  })

  it('holds at most KEY Fury Dice (the higher of STR and DEX), keeping the best', () => {
    const sheet = onTurn(hero('berserker', 5), 5)
    sheet.stats.STR = 2
    sheet.stats.DEX = 1
    expect(furyMax(sheet)).toBe(2)
    rage(sheet, 5, false, faces(4, 1, 2))
    endTurn(sheet, 5)
    startTurn(sheet, 5)
    sheet.resource.rolls = [1, 2]
    rage(sheet, 5, false, faces(4, 4, 3))
    expect(sheet.resource.rolls.sort()).toEqual([3, 4])
  })

  it('Rage is 1 action, once per turn, on your turn', () => {
    const sheet = onTurn(hero('berserker', 3), 3)
    play(sheet, 3, ({ actions }) => actions.rage())
    expect(sheet.actionsSpent).toBe(1)
    expect(rage(sheet, 3)).toMatch(/already used this turn/)
  })

  it('Fury adds to STR attacks only', () => {
    const sheet = onTurn(hero('berserker', 3), 3)
    sheet.attacks.push({ name: 'Sling', dmg: '1d4', props: 'Range 12', melee: false })
    sheet.resource.active = true
    sheet.resource.rolls = [3]
    play(sheet, 3, ({ actions }) => {
      expect(actions.attacks.value.find((a) => a.name === 'Battleaxe')!.dmg).toMatch(/\+3\b/)
      expect(actions.attacks.value.find((a) => a.name === 'Sling')!.dmg).not.toMatch(/\+3\b/)
    })
  })

  it('Rage ends when you leave combat, drop to 0 HP, or go a round without attacking or Raging', () => {
    const left = onTurn(hero('berserker', 3), 3)
    rage(left, 3)
    endEncounter(left, 3)
    expect(left.resource.active).toBe(false)

    const down = onTurn(hero('berserker', 3), 3)
    rage(down, 3)
    takeDamage(down, down.hp + 5, 3)
    expect(down.resource.active).toBe(false)

    const idle = onTurn(hero('berserker', 3), 3)
    rage(idle, 3)
    endTurn(idle, 3)
    newRound(idle, 3)
    startTurn(idle, 3)
    endTurn(idle, 3)
    expect(idle.resource.active).toBe(false)
  })

  it('Intensifying Fury (L2): Raging at the start of your turn rolls 1 free Fury Die', () => {
    const sheet = onTurn(hero('berserker', 2), 2)
    rage(sheet, 2)
    endTurn(sheet, 2)
    startTurn(sheet, 2)
    expect(sheet.resource.rolls).toHaveLength(2)
    expect(sheet.actionsSpent).toBe(0)
  })

  it('Enduring Rage (L4): while Dying you Rage for free at turn start and have 2 actions', () => {
    const sheet = onTurn(hero('berserker', 4), 4)
    endTurn(sheet, 4)
    sheet.hp = 0
    sheet.dying = true
    startTurn(sheet, 4)
    expect(sheet.resource.active).toBe(true)
    expect(turnActions(sheet)).toBe(2)
  })

  it('Deep Rage (L18): dropping to 0 HP keeps the Rage', () => {
    const sheet = onTurn(hero('berserker', 18), 18)
    rage(sheet, 18)
    takeDamage(sheet, sheet.hp + 5, 18)
    expect(sheet.resource.active).toBe(true)
  })

  it('Boundless Rage (L20): a Fury Die under 6 becomes 6', () => {
    const sheet = onTurn(hero('berserker', 20), 20)
    rage(sheet, 20, false, faces(12, 2, 9))
    expect(sheet.resource.rolls.sort((a, b) => a - b)).toEqual([6, 9])
  })

  it('That all you got?!: each die spent reduces damage by STR+DEX; Stone’s Resilience adds the die', () => {
    const plain = hero('berserker', 3, 'red-mist')
    plain.resource.rolls = [3]
    const sum = plain.stats.STR + plain.stats.DEX
    expect(spendFury(plain, 0)).toContain(`reduce the damage by ${sum}`)
    const stone = hero('berserker', 3, 'mountainheart')
    stone.resource.rolls = [3]
    expect(spendFury(stone, 0)).toContain(`reduce the damage by ${sum + 3}`)
  })

  it('Bloodlust (L3): a Fury Die moves DEX spaces; Death Blow deals double the die', () => {
    const sheet = hero('berserker', 3, 0, ['Death Blow'])
    sheet.resource.rolls = [4]
    const said = spendFury(sheet, 0)
    expect(said).toContain(`move ${sheet.stats.DEX} spaces`)
    expect(said).toContain('deal 8 more damage')
  })
})

describe('Berserker: Savage Arsenal', () => {
  it('Mighty Endurance (picked at 12 by the auto build): +4 max Wounds', () => {
    const before = hero('berserker', 11)
    const after = hero('berserker', 12)
    expect(after.abilities.some((a) => a.name === 'Mighty Endurance')).toBe(true)
    expect(after.woundsMax).toBe(before.woundsMax + 4)
  })

  it('MORE BLOOD!: an enemy crit while Raging gains 1 Fury Die', () => {
    const sheet = onTurn(hero('berserker', 4, 0, ['MORE BLOOD!']), 4)
    rage(sheet, 4)
    takeDamage(sheet, 1, 4, true)
    expect(sheet.resource.rolls).toHaveLength(2)
  })

  it('Unstoppable Force: while Dying and Raging, damage is 1 Wound and a crit 2', () => {
    const sheet = onTurn(hero('berserker', 4, 0, ['Unstoppable Force']), 18)
    sheet.hp = 0
    sheet.dying = true
    sheet.resource.active = true
    const before = sheet.wounds
    takeDamage(sheet, 3, 4)
    expect(sheet.wounds - before).toBe(1)
    takeDamage(sheet, 3, 4, true)
    expect(sheet.wounds - before).toBe(3)
  })

  it('Whirlwind costs 2 actions', () => {
    const sheet = onTurn(hero('berserker', 4, 0, ['Whirlwind']), 4)
    play(sheet, 4, ({ tile }) => {
      expect(tile('Whirlwind')!.actions).toBe(2)
      tile('Whirlwind')!.use()
    })
    expect(sheet.actionsSpent).toBe(2)
  })

  it('Deathless Rage: only while Dying, 1 Wound for 1 action', () => {
    const sheet = onTurn(hero('berserker', 4, 0, ['Deathless Rage']), 4)
    play(sheet, 4, ({ tile }) =>
      expect(tile('Deathless Rage')!.unavailable).toBe('Only while Dying'),
    )
    sheet.hp = 0
    sheet.dying = true
    sheet.actionsSpent = 2
    const wounds = sheet.wounds
    play(sheet, 4, ({ tile }) => tile('Deathless Rage')!.use())
    expect(sheet.wounds).toBe(wounds + 1)
    expect(sheet.actionsSpent).toBe(1)
  })

  it('Eager for Battle: Initiative with advantage', () => {
    const sheet = hero('berserker', 4, 0, ['Eager for Battle'])
    sheet.inEncounter = true
    const said = rollInitiative(sheet, 4, faces(20, 3, 15))
    expect(said).toContain('with advantage')
    expect(sheet.initiative).toBe(15 + sheet.initMod)
  })

  it('You’re Next!: only while Raging', () => {
    const sheet = onTurn(hero('berserker', 4, 0, ['You’re Next!']), 4)
    play(sheet, 4, ({ tile }) =>
      expect(tile('You’re Next!')!.unavailable).toBe('Only while Raging'),
    )
  })
})

describe('Berserker: Mountainheart', () => {
  it('Unbreakable (L7): while Raging, the last Wound is not suffered, once per encounter', () => {
    const sheet = onTurn(hero('berserker', 7, 'mountainheart'), 7)
    rage(sheet, 7)
    sheet.wounds = sheet.woundsMax - 1
    const said = gainWounds(sheet, 1, 7)
    expect(sheet.wounds).toBe(sheet.woundsMax - 1)
    expect(said).toContain('Unbreakable')
    gainWounds(sheet, 1, 7)
    expect(sheet.wounds).toBe(sheet.woundsMax)
  })

  it('Unbreakable waits for Rage', () => {
    const sheet = onTurn(hero('berserker', 7, 'mountainheart'), 7)
    sheet.wounds = sheet.woundsMax - 1
    gainWounds(sheet, 1, 7)
    expect(sheet.wounds).toBe(sheet.woundsMax)
  })

  it('Titan’s Fury (L11): a miss Rages for free, no action spent', () => {
    const sheet = onTurn(hero('berserker', 11, 'mountainheart'), 11)
    afterAttack(sheet, 11, { melee: true, miss: true, crit: false, quarry: false })
    expect(sheet.resource.active).toBe(true)
    expect(sheet.actionsSpent).toBe(0)
    takeDamage(sheet, 1, 11, true)
    expect(sheet.resource.rolls.length).toBe(4)
  })
})

describe('Berserker: Red Mist', () => {
  it('Blood Frenzy (L3): a crit while Raging sets the lowest Fury Die to its max, once a turn', () => {
    const sheet = onTurn(hero('berserker', 3, 'red-mist'), 3)
    sheet.resource.active = true
    sheet.resource.rolls = [1, 2]
    afterAttack(sheet, 3, { melee: true, miss: false, crit: true, quarry: false })
    expect(sheet.resource.rolls).toEqual([4, 2])
    afterAttack(sheet, 3, { melee: true, miss: false, crit: true, quarry: false })
    expect(sheet.resource.rolls).toEqual([4, 2])
  })

  it('Savage Awareness (L3): Blindsight while Raging ignores Blinded', () => {
    const sheet = hero('berserker', 3, 'red-mist')
    addCondition(sheet, 'Blinded')
    expect(conditionMods(sheet).disadvantage).toBe(1)
    sheet.resource.active = true
    expect(conditionMods(sheet).disadvantage).toBe(0)
  })

  it('Unstoppable Brutality (L7): while Raging, 1 Wound for a reroll', () => {
    const sheet = onTurn(hero('berserker', 7, 'red-mist'), 7)
    play(sheet, 7, ({ tile }) =>
      expect(tile('Unstoppable Brutality')!.unavailable).toBe('Only while Raging'),
    )
    sheet.resource.active = true
    const wounds = sheet.wounds
    play(sheet, 7, ({ tile }) => tile('Unstoppable Brutality')!.use())
    expect(sheet.wounds).toBe(wounds + 1)
    expect(sheet.actionsSpent).toBe(0)
  })

  it('Opportunistic Frenzy (L11): opportunity attacks without disadvantage while Raging', () => {
    const sheet = onTurn(hero('berserker', 11, 'red-mist'), 11)
    play(sheet, 11, ({ actions }) => expect(actions.opportunityOptions.value[0]!.odds).toBe(1))
    sheet.resource.active = true
    play(sheet, 11, ({ actions }) => expect(actions.opportunityOptions.value[0]!.odds).toBe(0))
  })

  it('Onslaught (L15): +2 speed while Raging', () => {
    const sheet = hero('berserker', 15, 'red-mist')
    const speed = Number(sheet.speed)
    expect(conditionMods(sheet).speed).toBeNull()
    sheet.resource.active = true
    expect(conditionMods(sheet).speed).toBe(speed + 2)
  })
})

describe('Berserker: reminders the app gives for what it can’t track', () => {
  it('Swift Fury: gaining Fury Dice says to move DEX spaces for free', () => {
    const sheet = onTurn(hero('berserker', 4, 0, ['Swift Fury']), 4)
    expect(rage(sheet, 4)).toContain(`Swift Fury: move up to ${sheet.stats.DEX} spaces`)
  })

  it('Mountainous Tenacity: Hit Dice healing offers a Wound per 10 HP', () => {
    const sheet = hero('berserker', 3, 'mountainheart')
    sheet.hp = 1
    sheet.wounds = 2
    sheet.stats.STR = 2
    const said = fieldRest(sheet, { dice: 1, camp: true })
    expect(said).toContain('Mountainous Tenacity: you may heal up to 1 Wound')
  })
})

describe('Berserker: pass 2, tracked and usable', () => {
  it('Rampage: a hit keeps its roll; using Rampage makes the next attack that same roll', () => {
    const sheet = onTurn(hero('berserker', 4, 0, ['Rampage']), 4)
    const real = Math.random
    play(sheet, 4, ({ tile, actions }) => {
      expect(tile('Rampage')!.unavailable).toBe('Land a hit first')
      Math.random = faces(10, 7, 4)
      try {
        actions.attacks.value.find((a) => a.name === 'Battleaxe')!.roll()
      } finally {
        Math.random = real
      }
    })
    const kept = sheet.uses['Rampage~roll@turn']!.used
    expect(kept).toBeGreaterThan(0)
    play(sheet, 4, ({ tile, actions, said }) => {
      expect(tile('Rampage')!.unavailable).toBe('')
      tile('Rampage')!.use()
      Math.random = faces(10, 1)
      try {
        actions.attacks.value.find((a) => a.name === 'Battleaxe')!.roll()
      } finally {
        Math.random = real
      }
      expect(said.at(-1)).not.toMatch(/miss/)
      expect(said.at(-1)).toMatch(new RegExp(`Battleaxe: ${kept + sheet.stats.STR} damage`))
    })
  })

  it('Move: the Move tile spends 1 action and counts your speed as spaces moved', () => {
    const sheet = onTurn(hero('berserker', 3), 3)
    play(sheet, 3, ({ tile }) => tile('Move')!.use())
    expect(sheet.actionsSpent).toBe(1)
    expect(spacesMoved(sheet)).toBe(Number(sheet.speed))
    endTurn(sheet, 3)
    expect(spacesMoved(sheet)).toBe(0)
  })

  it('Thunderous Steps: after 4+ spaces while Raging, deals STR to adjacent creatures', () => {
    const sheet = onTurn(hero('berserker', 4, 0, ['Thunderous Steps']), 4)
    moveSpaces(sheet, 4)
    play(sheet, 4, ({ tile }) =>
      expect(tile('Thunderous Steps')!.unavailable).toBe('Only while Raging'),
    )
    sheet.resource.active = true
    moveSpaces(sheet, -2)
    play(sheet, 4, ({ tile }) =>
      expect(tile('Thunderous Steps')!.unavailable).toBe('Move 2 more spaces'),
    )
    moveSpaces(sheet, 2)
    play(sheet, 4, ({ tile, said }) => {
      tile('Thunderous Steps')!.use()
      expect(said.at(-1)).toContain(`deal ${sheet.stats.STR} bludgeoning damage`)
    })
    play(sheet, 4, ({ tile }) =>
      expect(tile('Thunderous Steps')!.unavailable).toBe('Move 4 more spaces'),
    )
  })

  it('Into the Fray: the leap counts 2×DEX spaces; landing beside 2 enemies gives a free attack', () => {
    const sheet = onTurn(hero('berserker', 4, 0, ['Into the Fray']), 4)
    play(sheet, 4, ({ tile }) => tile('Into the Fray')!.use())
    expect(spacesMoved(sheet)).toBe(2 * sheet.stats.DEX)
    expect(sheet.actionsSpent).toBe(1)
    play(sheet, 4, ({ tile, actions }) => {
      tile('Into the Fray: free attack')!.use()
      actions.attacks.value[0]!.roll()
    })
    expect(sheet.actionsSpent).toBe(1)
  })

  it('Eager for Battle: a free 2×DEX move on your first turn, once per encounter', () => {
    const sheet = hero('berserker', 4, 0, ['Eager for Battle'])
    play(sheet, 4, ({ tile }) =>
      expect(tile('Eager for Battle')!.unavailable).toBe('Only in an encounter'),
    )
    onTurn(sheet, 4)
    play(sheet, 4, ({ tile }) => tile('Eager for Battle')!.use())
    expect(spacesMoved(sheet)).toBe(2 * sheet.stats.DEX)
    expect(sheet.actionsSpent).toBe(0)
    play(sheet, 4, ({ tile }) =>
      expect(tile('Eager for Battle')!.unavailable).toBe('Used this encounter'),
    )
  })

  it('Mountain’s Endurance: while Dying a crit is rerolled (no damage yet), and Titan’s Fury still triggers', () => {
    const sheet = onTurn(hero('berserker', 15, 'mountainheart'), 15)
    sheet.hp = 0
    sheet.dying = true
    const wounds = sheet.wounds
    const said = takeDamage(sheet, 20, 15, true)
    expect(said).toContain('rerolled')
    expect(sheet.wounds).toBe(wounds)
    expect(sheet.resource.active).toBe(true)
  })
})
