import { describe, expect, it, vi } from 'vitest'
import {
  castReason,
  castStopped,
  castWays,
  keyedText,
  dnd5eReadyNote,
  dnd5eTurnLeft,
  oddsLine,
  guarded,
  reactionReason,
  readyNote,
  sectionsFor,
  spellNotNow,
  tileButton,
  tileSteps,
  tileSub,
  weaponReason,
  type BattleAction,
} from '../utils/battleActions'
import { counterCost, usableOffTurn } from '../utils/nimblePlay'
import { beginEncounter, costWhy, payCost, setInitiative, startTurn } from '../utils/dnd5ePlay'
import { build } from './helpers/dnd5e'

function act(patch: Partial<BattleAction> = {}): BattleAction {
  return {
    key: 'k',
    name: 'Thing',
    kind: 'weapon',
    group: 'attack',
    tier: null,
    actions: 1,
    mana: 0,
    dice: '',
    detail: '',
    desc: '',
    school: null,
    offTurn: false,
    unavailable: '',
    ...patch,
  }
}

/** A tile as the board builds it: an action plus its click. */
function tile(patch: Partial<BattleAction> = {}) {
  return { ...act(patch), use: () => {} }
}

const ok = { turnActive: true, incapacitated: '' }

describe('castReason', () => {
  it('follows the sheet chain in priority order', () => {
    const all = { used: true, busy: true, noActions: true, short: true }
    expect(castReason(all, { turnActive: false, incapacitated: 'Stunned' })).toBe('Stunned')
    expect(castReason(all, { turnActive: false, incapacitated: '' })).toBe('Not your turn')
    expect(castReason(all, ok)).toBe('Used this turn (1/turn)')
    expect(castReason({ ...all, used: false }, ok)).toBe('Finish casting first')
    expect(castReason({ ...all, used: false, busy: false }, ok)).toBe('No actions left')
    expect(castReason({ short: true }, ok)).toBe('Not enough mana')
    expect(castReason({ short: true, usesMinions: true, cost: '2 minions' }, ok)).toBe(
      'Needs 2 minions',
    )
    expect(castReason({}, ok)).toBe('')
  })
})

describe("castWays (SpellCard cast buttons as a tile's picks)", () => {
  const spell = {
    label: 'Cast · 3 mana',
    bloodLabel: '',
    alts: [
      { key: 'chaos', label: 'Cast · 2 mana · Invoke Chaos', why: '' },
      { key: 'temp', label: 'Cast · 5 temp HP (Frostbite)', why: 'Needs 5 temp HP' },
    ],
    notNow: '',
    needs: '',
    busy: false,
    noActions: false,
  }

  it('lists the plain cast first, then each alternate cost with its own reason', () => {
    expect(castWays(spell, 'Not enough mana')).toEqual([
      { key: '', label: 'Cast · 3 mana', unavailable: 'Not enough mana' },
      { key: 'chaos', label: 'Cast · 2 mana · Invoke Chaos', unavailable: '' },
      { key: 'temp', label: 'Cast · 5 temp HP (Frostbite)', unavailable: 'Needs 5 temp HP' },
    ])
  })

  it('adds My Blood, My Power and holds non-free casts while waiting or out of actions', () => {
    const ways = castWays(
      { ...spell, bloodLabel: 'Cast · 1 Wound', notNow: 'Not your turn' },
      'Not your turn',
    )
    expect(ways.map((w) => [w.key, w.unavailable])).toEqual([
      ['', 'Not your turn'],
      ['blood', 'Not your turn'],
      ['chaos', 'Not your turn'],
      ['temp', 'Needs 5 temp HP'],
    ])
    expect(castWays({ ...spell, noActions: true }, '')[1]?.unavailable).toBe('No actions left')
  })

  it('lets a free alternate through off-turn, but not past what the spell needs', () => {
    const free = {
      ...spell,
      alts: [{ key: 'initiative', label: 'Cast · free', why: '', free: true }],
    }
    expect(castWays({ ...free, notNow: 'Not your turn', busy: true }, 'x')[1]?.unavailable).toBe('')
    expect(castWays({ ...free, needs: 'Needs a Smoldering target' }, 'x')[1]?.unavailable).toBe(
      'Needs a Smoldering target',
    )
  })

  it('stops every way, free ones too, while incapacitated or after a 1/turn cast', () => {
    const free = {
      ...spell,
      bloodLabel: 'Cast · 1 Wound',
      alts: [{ key: 'initiative', label: 'Cast · free', why: '', free: true }],
    }
    const out = castWays({ ...free, incapacitated: 'Unconscious' }, 'Unconscious')
    expect(out.map((w) => w.unavailable)).toEqual(['Unconscious', 'Unconscious', 'Unconscious'])
    const used = castWays({ ...free, used: true }, 'Used this turn (1/turn)')
    expect(used.map((w) => w.unavailable)).toEqual([
      'Used this turn (1/turn)',
      'Used this turn (1/turn)',
      'Used this turn (1/turn)',
    ])
    expect(castStopped({ needs: '', incapacitated: '' })).toBe('')
  })

  it('holds every way but the plain cast with `hold` (a summon at its max)', () => {
    const ways = castWays({ ...spell, bloodLabel: 'Cast · 1 Wound' }, 'At the max', 'At the max')
    expect(ways.map((w) => w.unavailable)).toEqual([
      'At the max',
      'At the max',
      'At the max',
      'At the max',
    ])
    // Short of minions blocks the plain cast only: the Wound payment needs none.
    const short = castWays({ ...spell, bloodLabel: 'Cast · 1 Wound' }, 'Needs 1 minion')
    expect(short[1]).toMatchObject({ key: 'blood', unavailable: '' })
  })

  it('is just the plain cast when the spell has no other way', () => {
    expect(castWays({ ...spell, alts: [] }, '')).toHaveLength(1)
  })
})

describe("keyedText (KEY as the hero's number, for tooltips)", () => {
  it('reads KEY and +KEY as the number, a negative one without the plus', () => {
    expect(keyedText('1d12+KEY damage, Upcast: +KEY.', { value: 3 })).toBe(
      '1d12+3 damage, Upcast: +3.',
    )
    expect(keyedText('Heal KEY HP, +KEY more', { value: -1 })).toBe('Heal −1 HP, −1 more')
  })

  it('leaves the text alone without a key value or a KEY', () => {
    expect(keyedText('1d12+KEY', null)).toBe('1d12+KEY')
    expect(keyedText('KEYSTONE stays', { value: 2 })).toBe('KEYSTONE stays')
  })
})

describe('weaponReason and reactionReason', () => {
  it('gives a reason', () => {
    expect(weaponReason({ why: '', blocked: true })).toBe('Unavailable')
    expect(weaponReason({ why: 'Not your turn', blocked: true })).toBe('Not your turn')
    expect(weaponReason({ why: '', blocked: false })).toBe('')
    expect(reactionReason({ used: true, blocked: false })).toBe('Used this round')
    expect(reactionReason({ used: false, blocked: true })).toBe('No actions left')
    expect(reactionReason({ used: false, blocked: false })).toBe('')
  })
})

describe('sectionsFor', () => {
  const list = [
    act({ name: 'Sword', kind: 'weapon', group: 'attack' }),
    act({ name: 'Bolt', kind: 'spell', group: 'attack', tier: 1, desc: 'A ZAP of light' }),
    act({ name: 'Rest', kind: 'ability', group: 'support', offTurn: true }),
    act({ name: 'Rally', kind: 'ability', group: 'support' }),
    act({ name: 'Defend', kind: 'reaction', group: 'react' }),
    act({ name: 'Spark', kind: 'spell', group: 'attack', tier: 0, unavailable: 'No actions left' }),
    act({ name: 'Wall', kind: 'spell', group: 'support', tier: 2 }),
    act({ name: 'Summon', kind: 'summon', group: 'support' }),
  ]

  it('ready on turn lists only available actions in order', () => {
    const s = sectionsFor(list, 'ready', '', true)
    expect(s.map((x) => x.title)).toEqual(['Attack', 'Boost & support', 'Reactions'])
    expect(s.flatMap((x) => x.actions).every((a) => a.unavailable === '')).toBe(true)
  })

  it('keeps the tile with open details in Ready now after it becomes unusable', () => {
    const upcast = [
      act({
        key: 'bolt',
        name: 'Bolt',
        kind: 'spell',
        group: 'attack',
        unavailable: 'Not enough mana',
      }),
      act({
        key: 'aid',
        name: 'Aid',
        kind: 'spell',
        group: 'support',
        unavailable: 'Not enough mana',
      }),
    ]
    expect(sectionsFor(upcast, 'ready', '', true)).toEqual([])
    const on = sectionsFor(upcast, 'ready', '', true, 'bolt').flatMap((x) => x.actions)
    expect(on.map((a) => a.name)).toEqual(['Bolt'])
    const off = sectionsFor(upcast, 'ready', '', false, 'aid').flatMap((x) => x.actions)
    expect(off.map((a) => a.name)).toEqual(['Aid'])
  })

  it('keeps a tile waiting only on its own stepper (0 Mana Dice) in Ready now', () => {
    const cannon = act({
      name: 'Cannon',
      kind: 'weapon',
      group: 'attack',
      unavailable: 'Add a Mana Die',
      stepFix: true,
    })
    const coil = act({
      name: 'Coil',
      group: 'support',
      unavailable: 'Add a Mana Die',
      stepFix: true,
    })
    const on = sectionsFor([cannon, coil], 'ready', '', true).flatMap((x) => x.actions)
    expect(on.map((a) => a.name)).toEqual(['Cannon', 'Coil'])
    const off = sectionsFor([coil], 'ready', '', false).flatMap((x) => x.actions)
    expect(off.map((a) => a.name)).toEqual(['Coil'])
  })

  it('ready off turn shows only off-turn support', () => {
    const s = sectionsFor(list, 'ready', '', false)
    const support = s.find((x) => x.title === 'Off-turn')
    expect(support?.actions.map((a) => a.name)).toEqual(['Rest'])
  })

  it('off turn, a support tile the sheet refuses (Not your turn) stays out of Off-turn', () => {
    const offTurn = [
      act({ name: 'Haste', kind: 'spell', group: 'support', unavailable: 'Not your turn' }),
      act({ name: 'Free trick', kind: 'ability', group: 'support', offTurn: true }),
    ]
    const s = sectionsFor(offTurn, 'ready', '', false)
    expect(s.flatMap((x) => x.actions).map((a) => a.name)).toEqual(['Free trick'])
  })

  it('all keeps unavailable and groups by kind and tier', () => {
    const s = sectionsFor(list, 'all', '', true)
    expect(s.map((x) => x.title)).toEqual([
      'Weapons',
      'Class abilities',
      'Reactions',
      'Cantrips',
      'Tier 1',
      'Tier 2',
    ])
    expect(s.flatMap((x) => x.actions).some((a) => a.unavailable)).toBe(true)
  })

  it('category filters narrow the list', () => {
    expect(sectionsFor(list, 'spell', '', true).map((x) => x.title)).toEqual([
      'Cantrips',
      'Tier 1',
      'Tier 2',
    ])
    expect(sectionsFor(list, 'react', '', true).map((x) => x.title)).toEqual(['Reactions'])
  })

  it('the attack filter keeps the attack group', () => {
    const s = sectionsFor(list, 'attack', '', true)
    expect(s.flatMap((x) => x.actions).map((a) => a.name)).toEqual(['Sword', 'Spark', 'Bolt'])
  })

  it('the ability filter matches the Class abilities section, summons included', () => {
    const s = sectionsFor(list, 'ability', '', true)
    expect(s.map((x) => x.title)).toEqual(['Class abilities'])
    expect(s[0]?.actions.map((a) => a.name)).toEqual(['Rest', 'Rally', 'Summon'])
  })

  it('query matches name or desc, case-insensitively', () => {
    const s = sectionsFor(list, 'all', 'zap', true)
    expect(s.flatMap((x) => x.actions).map((a) => a.name)).toEqual(['Bolt'])
    expect(sectionsFor(list, 'all', 'SWOR', true).flatMap((x) => x.actions)).toHaveLength(1)
  })
})

describe('guarded', () => {
  it('calls use only when nothing makes the action unavailable', () => {
    const blocked = { ...act({ unavailable: 'Not your turn' }), use: vi.fn() }
    guarded(blocked)
    expect(blocked.use).not.toHaveBeenCalled()
    const open = { ...act(), use: vi.fn() }
    guarded(open)
    expect(open.use).toHaveBeenCalledTimes(1)
  })
})

describe('readyNote', () => {
  it('summarises on turn', () => {
    expect(
      readyNote(
        [
          act({ unavailable: 'x' }),
          act({ unavailable: 'x' }),
          act({ unavailable: 'x' }),
          act({ unavailable: 'x' }),
        ],
        { onTurn: true, actionsLeft: 1, mana: 13 },
      ),
    ).toBe("1 action left · 13 mana · hiding 4 you can't use now")
  })
  it('leaves out mana when null and pluralises', () => {
    expect(readyNote([act()], { onTurn: true, actionsLeft: 2, mana: null })).toBe('2 actions left')
  })
  it('is fixed off turn', () => {
    expect(readyNote([], { onTurn: false, actionsLeft: 0, mana: 3 })).toBe(
      'Not your turn · only reactions and off-turn options',
    )
  })
})

describe('usableOffTurn (sheet rule: off-turn in combat only free uses and reactions)', () => {
  const allowed = (text: string) => usableOffTurn(counterCost(text), text)

  it('refuses uses that cost actions', () => {
    expect(allowed('(1/encounter) Action: Grant all friendly Dying creatures 1 HP.')).toBe(false)
    expect(allowed('(1/encounter) 2 actions: Expend your Judgment Dice.')).toBe(false)
    expect(usableOffTurn({ actions: 1 }, 'Spend 1 action to gain 2 temp HP.')).toBe(false)
  })

  it('allows reactions, uses riding on Defend or Interpose, and free uses', () => {
    expect(allowed('(1/round) Reaction: when an ally is hit, reduce the damage by 5.')).toBe(true)
    expect(allowed('Whenever you Defend, gain 2 armor until your next turn.')).toBe(true)
    expect(allowed('Action/Reaction: Shove a creature 2 spaces.')).toBe(true)
    expect(allowed('You can Interpose for free.')).toBe(true)
    expect(usableOffTurn(undefined, 'Gain advantage on your next save.')).toBe(true)
    expect(usableOffTurn({ actions: 0 }, '')).toBe(true)
  })
})

describe('spellNotNow', () => {
  const waiting = { inEncounter: true, turnActive: false }
  const spell = { reaction: false, actions: 1, damaging: false }

  it('refuses a spell that costs actions while waiting for your turn', () => {
    expect(spellNotNow(spell, waiting)).toBe('Not your turn')
  })

  it('refuses a damaging spell even when it is free: it is an attack', () => {
    expect(spellNotNow({ ...spell, actions: 0, damaging: true }, waiting)).toBe('Not your turn')
  })

  it('allows reaction spells and free casts off-turn', () => {
    expect(spellNotNow({ ...spell, reaction: true, damaging: true }, waiting)).toBe('')
    expect(spellNotNow({ ...spell, actions: 0 }, waiting)).toBe('')
  })

  it('allows anything on your turn or outside combat', () => {
    const big = { reaction: false, actions: 2, damaging: true }
    expect(spellNotNow(big, { inEncounter: true, turnActive: true })).toBe('')
    expect(spellNotNow(big, { inEncounter: false, turnActive: false })).toBe('')
  })
})

describe('tileButton', () => {
  it('names a spell cast with its dice', () =>
    expect(tileButton(tile({ kind: 'spell', name: 'Arc Lightning', dice: '3d8' })).label).toBe(
      'Cast Arc Lightning · 3d8',
    ))
  it('weapon', () =>
    expect(tileButton(tile({ kind: 'weapon', name: 'Staff', dice: '1d6' })).label).toBe(
      'Attack with Staff · 1d6',
    ))
  it('reaction and summon verbs', () => {
    expect(tileButton(tile({ kind: 'reaction', name: 'Defend' })).label).toBe('React: Defend')
    expect(tileButton(tile({ kind: 'summon', name: 'Minions' })).label).toBe('Command Minions')
  })
  it('no dice, no dot', () =>
    expect(tileButton(tile({ kind: 'ability', name: 'Dash', dice: '' })).label).toBe('Use Dash'))
  it('unavailable disables with the reason', () =>
    expect(
      tileButton(tile({ kind: 'spell', name: 'Fire', unavailable: 'Not your turn' })),
    ).toMatchObject({ disabled: true, reason: 'Not your turn' }))
  it('available is enabled with no reason', () =>
    expect(tileButton(tile())).toMatchObject({ disabled: false, reason: '' }))
})

describe('tileSub', () => {
  it('a spell shows its tier, school and detail', () =>
    expect(tileSub(act({ kind: 'spell', tier: 1, school: 'lightning', detail: 'Range 12' }))).toBe(
      'Tier 1 · lightning · Range 12',
    ))
  it('a cantrip and other kinds', () => {
    expect(tileSub(act({ kind: 'spell', tier: 0 }))).toBe('Cantrip')
    expect(tileSub(act({ kind: 'reaction', detail: '1 reaction' }))).toBe('Reaction · 1 reaction')
  })
})

describe('oddsLine', () => {
  it('disadvantage with its reasons', () =>
    expect(oddsLine({ rushed: 1, advantage: 0, why: 'Rushed' })).toBe('+1 disadvantage (Rushed)'))
  it('advantage', () =>
    expect(oddsLine({ rushed: 0, advantage: 2, why: 'Invisible, Helped' })).toBe(
      '+2 advantage (Invisible, Helped)',
    ))
  it('no reasons, no brackets', () =>
    expect(oddsLine({ rushed: 2, advantage: 0, why: '' })).toBe('+2 disadvantage'))
  it('even odds or none say nothing', () => {
    expect(oddsLine({ rushed: 0, advantage: 0, why: 'Rushed, Invisible' })).toBe('')
    expect(oddsLine(undefined)).toBe('')
  })
})

describe('5e tiles', () => {
  // A 5e hero's tiles carry the cost the sheet shows and the reason its button gives.
  const fives = [
    act({ name: 'Longsword', kind: 'weapon', group: 'attack', cost: 'Attack action' }),
    act({
      name: 'Fire Bolt',
      kind: 'spell',
      group: 'attack',
      tier: 0,
      tierLabel: 'Cantrip',
      cost: 'Magic action',
    }),
    act({
      name: 'Magic Missile',
      kind: 'spell',
      group: 'support',
      tier: 1,
      tierLabel: '1st level',
      cost: 'Magic action',
    }),
    act({ name: 'Second Wind', kind: 'ability', group: 'support', cost: 'Bonus Action' }),
    act({ name: 'Dash', kind: 'core', group: 'support', cost: 'Action' }),
    act({ name: 'Opportunity Attack', kind: 'reaction', group: 'react', cost: 'Reaction' }),
  ]

  it('gives the core actions a section of their own, after Boost & support', () => {
    expect(sectionsFor(fives, 'ready', '', true).map((x) => x.title)).toEqual([
      'Attack',
      'Boost & support',
      'Core actions',
      'Reactions',
    ])
    expect(sectionsFor(fives, 'all', '', true).map((x) => x.title)).toEqual([
      'Weapons',
      'Class abilities',
      'Core actions',
      'Reactions',
      'Cantrips',
      '1st level',
    ])
    expect(
      sectionsFor(fives, 'ability', '', true)
        .flatMap((x) => x.actions)
        .map((a) => a.name),
    ).toEqual(['Second Wind', 'Dash'])
  })

  it('names a spell by its level and a core action by its verb', () => {
    expect(
      tileSub(act({ kind: 'spell', tier: 2, tierLabel: '2nd level', school: 'Evocation' })),
    ).toBe('2nd level · Evocation')
    expect(tileSub(act({ kind: 'core', detail: '' }))).toBe('Core action')
    expect(tileButton(tile({ kind: 'core', name: 'Dash' })).label).toBe('Take Dash')
  })

  it("off the hero's turn, Ready now keeps reactions and drops attacks, with the sheet's reasons", () => {
    const { sheet } = build('fighter')
    beginEncounter(sheet)
    setInitiative(sheet, 12)
    const tiles = [
      act({ name: 'Longsword', kind: 'weapon', unavailable: costWhy(sheet, 'attack') }),
      act({ name: 'Dash', kind: 'core', group: 'support', unavailable: costWhy(sheet, 'action') }),
      act({
        name: 'Opportunity Attack',
        kind: 'reaction',
        group: 'react',
        offTurn: true,
        unavailable: costWhy(sheet, 'reaction'),
      }),
    ]
    expect(tiles[0]!.unavailable).toBe('Not your turn')
    const off = sectionsFor(tiles, 'ready', '', false).flatMap((x) => x.actions)
    expect(off.map((a) => a.name)).toEqual(['Opportunity Attack'])
    startTurn(sheet)
    expect(costWhy(sheet, 'attack')).toBe('')
  })

  it('sums up the action, Bonus Action, Reaction and movement under Ready now', () => {
    const turn = { actions: 1, bonus: true, reaction: true, movement: { used: 10, max: 30 } }
    expect(dnd5eReadyNote(fives, { onTurn: true, ...turn })).toBe(
      '1 action left · Bonus Action ready · Reaction ready · 20 ft to move',
    )
    expect(
      dnd5eReadyNote([act({ unavailable: 'No action left' })], {
        onTurn: true,
        ...turn,
        actions: 0,
        bonus: false,
        movement: null,
      }),
    ).toBe("Action used · Bonus Action used · Reaction ready · hiding 1 you can't use now")
    expect(dnd5eReadyNote(fives, { onTurn: false, ...turn, reaction: false })).toBe(
      'Not your turn · Reaction used · only reactions and free options',
    )
  })

  it("follows what the hero's turn spends: the action, Bonus Action, Reaction and movement", () => {
    const { sheet } = build('fighter')
    const level = 1
    beginEncounter(sheet)
    setInitiative(sheet, 12)
    startTurn(sheet, level)
    const left = () => {
      const t = sheet.turn!
      return dnd5eTurnLeft({ ...t, movement: { used: t.moved, max: 30 } })
    }
    expect(left()).toBe('1 action left · Bonus Action ready · Reaction ready · 30 ft to move')
    payCost(sheet, level, 'action')
    payCost(sheet, level, 'bonus')
    sheet.turn!.moved = 25
    expect(left()).toBe('Action used · Bonus Action used · Reaction ready · 5 ft to move')
    payCost(sheet, level, 'reaction')
    sheet.turn!.moved = 40
    expect(left()).toBe('Action used · Bonus Action used · Reaction used · 0 ft to move')
    expect(dnd5eReadyNote([], { onTurn: true, ...sheet.turn!, movement: null })).toBe(
      'Action used · Bonus Action used · Reaction used',
    )
  })
})

describe('tileSteps (the "− N +" on a tile\'s face)', () => {
  it('readies Mana Dice from 0 up to the dice held, through the shared setter', () => {
    let at = 0
    const set = vi.fn((n: number) => {
      at = n
    })
    const steps = () => tileSteps({ manaDice: { at, max: 3, die: 4, label: 'Mana Dice', set } })
    const [m] = steps()
    expect(m).toMatchObject({ key: 'manaDice', text: '0d4', min: 0, top: 3 })
    expect(m!.hint).toBe('Mana Dice: 0 / 3 available')
    m!.set(m!.at + 1)
    expect(set).toHaveBeenCalledWith(1)
    expect(steps()[0]!.text).toBe('1d4')
  })

  it('stops an upcast at the tier the mana pays for, saying why', () => {
    const set = vi.fn()
    const [u] = tileSteps({
      upcast: { at: 2, min: 1, max: 5, cap: 3, capWhy: 'Needs 4 mana', set },
    })
    expect(u).toMatchObject({ text: 'T2', min: 1, top: 3 })
    const [full] = tileSteps({
      upcast: { at: 3, min: 1, max: 5, cap: 3, capWhy: 'Needs 4 mana', set },
    })
    expect(full!.upWhy).toBe('Needs 4 mana')
    const [top] = tileSteps({ upcast: { at: 5, min: 1, max: 5, cap: 9, set } })
    expect(top!.top).toBe(5)
    expect(top!.upWhy).toBe('Tier 5 is your highest')
  })

  it('steps a 5e cast-with list by option and an amount from its own minimum', () => {
    const pick = vi.fn()
    const steps = tileSteps({
      castWith: {
        options: [
          { key: 'l1', label: '1st' },
          { key: 'l2', label: '2nd' },
        ],
        at: 'l1',
        short: 'L1',
        set: pick,
      },
      amount: { at: 3, min: 2, max: 6, set: vi.fn(), label: 'Mana to spend', show: '3 mana' },
    })
    expect(steps.map((x) => x.key)).toEqual(['castWith', 'amount'])
    steps[0]!.set(1)
    expect(pick).toHaveBeenCalledWith('l2')
    expect(steps[1]).toMatchObject({ text: '3 mana', min: 2, top: 6 })
    expect(steps[1]!.hint).toBe('Mana to spend: 3 / 6 available')
  })

  it('gives a tile with nothing to choose no stepper', () => {
    expect(tileSteps({})).toEqual([])
    const one = { options: [{ key: 'a', label: 'A' }], at: 'a', short: 'A', set: vi.fn() }
    expect(tileSteps({ castWith: one })).toEqual([])
  })
})
