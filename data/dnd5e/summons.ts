// Companions and summoned creatures for 5e (2024), the stat blocks the features and spells in
// `./generated` name but don't carry. SRD 5.2.1 ones (CC-BY-4.0) cite their page; the others
// (Player's Handbook 2024, Forge of the Artificer, Ravenloft, Arcana Unleashed) carry only their
// numbers and notes in Lantern's words, as `./NOTICE.md` allows. Numbers that grow with the hero
// or the spell are `Dnd5eSummonAmount`s, worked out by utils/dnd5eSummons.ts; the features that
// change a stat block later (Exceptional Training, Explosive Cannon…) live there too.
// tests/dnd5eSummons.test.ts checks every feature, spell and option named here is in the data.
import type { Dnd5eAbility } from './types'

/**
 * A number worked out from the summoner and the spell: `base` plus each part. `mod` is one of
 * the hero's ability modifiers (`spell`: the ability the spell was cast with), `perLevel` counts
 * levels in the feature's class, `perSpellLevel` the spell's level, `perUpcast` the levels above
 * the spell's own, `pb` the Proficiency Bonus; `heroHpMax` is the hero's Hit Point maximum.
 */
export interface Dnd5eSummonAmount {
  base: number
  mod?: Dnd5eAbility | 'spell'
  perLevel?: number
  perSpellLevel?: number
  perUpcast?: number
  pb?: number
  heroHpMax?: boolean
}

export interface Dnd5eSummonAttack {
  name: string
  /** `save`: no attack roll; each target makes `save` against your spell save DC. */
  kind: 'melee' | 'ranged' | 'melee or ranged' | 'save'
  /** `spell`: your spell attack modifier; a number: the creature's own bonus. */
  bonus?: 'spell' | number
  reach?: number
  range?: string
  /** Its damage dice, then `plus` added once. */
  dice: string
  plus?: Dnd5eSummonAmount
  /** The damage type, or the option's (`kindType`) when the option names one. */
  type: string
  /** Dice of another type on the same hit (Giant Insect's poison). */
  extra?: { dice: string; type: string }
  save?: Dnd5eAbility
  /** Dice added per spell level above the spell's own (Arcane Hand's Clenched Fist). */
  upcastDice?: string
  /** Only these stat block options have it. */
  kinds?: string[]
  /** What a hit (or a failed save) does besides damage. */
  onHit?: string
  /** Multiattack makes one of these for each two levels of the spell (half, rounded down). */
  multi?: boolean
}

/** Something else the creature does: heal, give temporary HP, or a noted effect. */
export interface Dnd5eSummonAction {
  name: string
  text: string
  /** What doing it takes the creature (the command comes on top). */
  cost: 'action' | 'bonus' | 'reaction' | 'trait'
  kinds?: string[]
  /** Limited uses kept on the creature, or a resource of the hero's by name. */
  uses?: { count: number; recharge: 'long' | 'short' | 'dawn'; resource?: string }
  heal?: { dice: string; plus?: Dnd5eSummonAmount }
  temp?: { dice: string; plus?: Dnd5eSummonAmount }
  save?: Dnd5eAbility
  dice?: string
  type?: string
}

/** A stat block option chosen when it arrives (Beast of the Sky, Skeletal, Fiend). */
export interface Dnd5eSummonKind {
  name: string
  size?: string
  type?: string
  /** Replaces the matching parts of the stat block's AC and HP. */
  ac?: Partial<Dnd5eSummonAmount>
  hp?: Partial<Dnd5eSummonAmount>
  speed?: string
  abilities?: Dnd5eAbilityScores
  resist?: string[]
  immune?: string[]
  vulnerable?: string[]
  /** The damage type its attacks deal with this option. */
  damageType?: string
  /** A familiar form only some summoners can take (Pact of the Chain, Necromancy Spellbook). */
  needs?: string
  /** Where its stat block is printed. */
  page?: number
}

export type Dnd5eAbilityScores = [number, number, number, number, number, number]

/**
 * How it acts in combat: `your-turn` during your turn (only Dodging until commanded),
 * `after-you` on your Initiative right after you, `own-turn` on its own Initiative, `object` only
 * when you activate it, `mount` with you as your controlled mount.
 */
export type Dnd5eSummonActs = 'your-turn' | 'after-you' | 'own-turn' | 'object' | 'mount'

export interface Dnd5eSummonDef {
  id: string
  name: string
  /** What makes it: a feature by its sheet name (with its class), or a spell by slug. */
  from: { feature: string; cls: string } | { spell: string; level: number }
  /** The book, and the SRD page for an SRD stat block. */
  source: string
  srd: boolean
  page?: number
  size: string
  type: string
  /** What the stat block option is called ("Environment", "Form"). */
  kindLabel?: string
  kinds?: Dnd5eSummonKind[]
  ac: Dnd5eSummonAmount
  hp: Dnd5eSummonAmount
  speed: string
  abilities?: Dnd5eAbilityScores
  /** Added to its checks and saves: your PB (Steel Bond), the spell's level, or half of it. */
  checks?: 'PB' | 'spellLevel' | 'halfSpellLevel'
  resist?: string[]
  immune?: string[]
  conditionImmune?: string[]
  traits?: { name: string; text: string; kinds?: string[] }[]
  attacks: Dnd5eSummonAttack[]
  actions?: Dnd5eSummonAction[]
  acts: Dnd5eSummonActs
  /** What commanding it to act costs you: a Bonus Action, nothing, or it can't be told to attack. */
  command: 'bonus' | 'free' | 'none'
  /** You can forgo one attack of your Attack action to have it make this attack. */
  attackSwap?: boolean
  /** When it goes: with Concentration, at a rest, when combat ends; `text` says it all. */
  ends: { concentration?: boolean; rest?: 'short' | 'long'; encounter?: boolean; text: string }
  /** In the GM's initiative through Sync summons. */
  combatant: boolean
  /** How many can be out at once (Animate Dead and Animate Objects count theirs). */
  cap?: number
  /** How it comes back after it drops. */
  revive?: string
  /** What creating it costs when it isn't a spell: the action, and the use it spends. */
  make?: { cost: 'magic' | 'free'; resource?: string; slot?: boolean }
  /** Who it is in a sentence. */
  summary: string
}

const SPIRIT = (text: string) => ({
  concentration: true,
  rest: 'short' as const,
  text: `${text}, or when your Concentration ends (up to 1 hour).`,
})

/** The SRD's CR 0 Beasts and special forms a familiar can take (SRD 5.2.1 "Monsters"). */
export const FAMILIAR_FORMS: (Dnd5eSummonKind & {
  attack?: { name: string; bonus: number; dice: string; type: string; range?: string }
})[] = [
  {
    name: 'Bat',
    size: 'Tiny',
    ac: { base: 12 },
    hp: { base: 1 },
    speed: '5 ft., Fly 30 ft.',
    abilities: [2, 15, 8, 2, 12, 4],
    page: 345,
    attack: { name: 'Bite', bonus: 4, dice: '1', type: 'Piercing' },
  },
  {
    name: 'Cat',
    size: 'Tiny',
    ac: { base: 12 },
    hp: { base: 2 },
    speed: '40 ft., Climb 40 ft.',
    abilities: [3, 15, 10, 3, 12, 7],
    page: 346,
    attack: { name: 'Scratch', bonus: 4, dice: '1', type: 'Slashing' },
  },
  {
    name: 'Frog',
    size: 'Tiny',
    ac: { base: 11 },
    hp: { base: 1 },
    speed: '20 ft., Swim 20 ft.',
    abilities: [1, 13, 8, 1, 8, 3],
    page: 348,
  },
  {
    name: 'Hawk',
    size: 'Tiny',
    ac: { base: 13 },
    hp: { base: 1 },
    speed: '10 ft., Fly 60 ft.',
    abilities: [5, 16, 8, 2, 14, 6],
    page: 355,
    attack: { name: 'Talons', bonus: 5, dice: '1', type: 'Slashing' },
  },
  {
    name: 'Lizard',
    size: 'Tiny',
    ac: { base: 10 },
    hp: { base: 2 },
    speed: '20 ft., Climb 20 ft.',
    abilities: [2, 11, 10, 1, 8, 3],
    page: 357,
    attack: { name: 'Bite', bonus: 2, dice: '1', type: 'Piercing' },
  },
  {
    name: 'Octopus',
    size: 'Small',
    ac: { base: 12 },
    hp: { base: 3 },
    speed: '5 ft., Swim 30 ft.',
    page: 357,
  },
  {
    name: 'Owl',
    size: 'Tiny',
    ac: { base: 11 },
    hp: { base: 1 },
    speed: '5 ft., Fly 60 ft.',
    abilities: [3, 13, 8, 2, 12, 7],
    page: 358,
    attack: { name: 'Talons', bonus: 3, dice: '1', type: 'Slashing' },
  },
  {
    name: 'Rat',
    size: 'Tiny',
    ac: { base: 10 },
    hp: { base: 1 },
    speed: '20 ft., Climb 20 ft.',
    abilities: [2, 11, 9, 2, 10, 4],
    page: 359,
    attack: { name: 'Bite', bonus: 2, dice: '1', type: 'Piercing' },
  },
  {
    name: 'Raven',
    size: 'Tiny',
    ac: { base: 12 },
    hp: { base: 2 },
    speed: '10 ft., Fly 50 ft.',
    abilities: [2, 14, 10, 5, 13, 6],
    page: 359,
    attack: { name: 'Beak', bonus: 4, dice: '1', type: 'Piercing' },
  },
  {
    name: 'Spider',
    size: 'Tiny',
    ac: { base: 12 },
    hp: { base: 1 },
    speed: '20 ft., Climb 20 ft.',
    abilities: [2, 14, 8, 1, 10, 2],
    page: 361,
  },
  {
    name: 'Weasel',
    size: 'Tiny',
    ac: { base: 13 },
    hp: { base: 1 },
    speed: '30 ft., Climb 30 ft.',
    abilities: [3, 16, 8, 2, 12, 3],
    page: 364,
    attack: { name: 'Bite', bonus: 5, dice: '1', type: 'Piercing' },
  },
  {
    name: 'Imp',
    size: 'Tiny',
    type: 'Fiend',
    ac: { base: 13 },
    hp: { base: 21 },
    speed: '20 ft., Fly 40 ft.',
    abilities: [6, 17, 13, 11, 12, 14],
    immune: ['Fire', 'Poison'],
    needs: 'pact-of-the-chain',
    page: 300,
    attack: { name: 'Sting', bonus: 5, dice: '1d6+3', type: 'Piercing' },
  },
  {
    name: 'Pseudodragon',
    size: 'Tiny',
    type: 'Dragon',
    ac: { base: 14 },
    hp: { base: 10 },
    speed: '15 ft., Fly 60 ft.',
    needs: 'pact-of-the-chain',
    page: 316,
    attack: { name: 'Bite', bonus: 4, dice: '1d4+2', type: 'Piercing' },
  },
  {
    name: 'Quasit',
    size: 'Tiny',
    type: 'Fiend',
    ac: { base: 13 },
    hp: { base: 25 },
    speed: '40 ft.',
    resist: ['Cold', 'Fire', 'Lightning'],
    needs: 'pact-of-the-chain',
    page: 317,
    attack: { name: 'Rend', bonus: 5, dice: '1d4+3', type: 'Slashing' },
  },
  {
    name: 'Skeleton',
    size: 'Medium',
    type: 'Undead',
    ac: { base: 14 },
    hp: { base: 13 },
    speed: '30 ft.',
    abilities: [10, 16, 15, 6, 8, 5],
    needs: 'pact-of-the-chain|Necromancy Spellbook',
    page: 325,
    attack: { name: 'Shortsword', bonus: 5, dice: '1d6+3', type: 'Piercing' },
  },
  {
    name: 'Zombie',
    size: 'Medium',
    type: 'Undead',
    ac: { base: 8 },
    hp: { base: 15 },
    speed: '20 ft.',
    abilities: [13, 6, 16, 3, 6, 5],
    needs: 'Necromancy Spellbook',
    page: 343,
    attack: { name: 'Slam', bonus: 3, dice: '1d8+1', type: 'Bludgeoning' },
  },
  {
    name: 'Sphinx of Wonder',
    size: 'Tiny',
    type: 'Celestial',
    ac: { base: 13 },
    hp: { base: 24 },
    speed: '20 ft., Fly 40 ft.',
    needs: 'pact-of-the-chain',
    page: 327,
  },
  {
    name: 'Sprite',
    size: 'Tiny',
    type: 'Fey',
    ac: { base: 15 },
    hp: { base: 10 },
    speed: '10 ft., Fly 40 ft.',
    needs: 'pact-of-the-chain',
    page: 329,
    attack: { name: 'Needle Sword', bonus: 6, dice: '1d4+4', type: 'Piercing' },
  },
  {
    name: 'Venomous Snake',
    size: 'Tiny',
    ac: { base: 12 },
    hp: { base: 5 },
    speed: '30 ft., Swim 30 ft.',
    abilities: [2, 15, 11, 1, 10, 3],
    needs: 'pact-of-the-chain',
    page: 363,
    attack: { name: 'Bite', bonus: 4, dice: '1d4+2', type: 'Piercing' },
  },
]

export const DND5E_SUMMONS: Dnd5eSummonDef[] = [
  // --- Class features -------------------------------------------------------------------
  {
    id: 'steel-defender',
    name: 'Steel Defender',
    from: { feature: 'Steel Defender', cls: 'artificer' },
    source: 'Eberron: Forge of the Artificer',
    srd: false,
    size: 'Medium',
    type: 'Construct',
    ac: { base: 12, mod: 'INT' },
    hp: { base: 5, perLevel: 5 },
    speed: '40 ft.',
    abilities: [14, 12, 14, 4, 10, 6],
    checks: 'PB',
    immune: ['Poison'],
    conditionImmune: ['Charmed', 'Exhaustion', 'Poisoned'],
    traits: [{ name: 'Steel Bond', text: 'Adds your Proficiency Bonus to its checks and saves.' }],
    attacks: [
      {
        name: 'Force-Empowered Rend',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '1d8',
        plus: { base: 2, mod: 'INT' },
        type: 'Force',
      },
    ],
    actions: [
      {
        name: 'Repair',
        text: 'It or a Construct or object within 5 ft heals 2d8 + your INT modifier.',
        cost: 'action',
        uses: { count: 3, recharge: 'dawn', resource: 'Steel Defender: Repair' },
        heal: { dice: '2d8', plus: { base: 0, mod: 'INT' } },
      },
      {
        name: 'Deflect Attack',
        text: 'When a creature within 5 ft attacks someone else, that roll has Disadvantage.',
        cost: 'reaction',
      },
    ],
    acts: 'your-turn',
    command: 'bonus',
    ends: { text: 'Stays until it dies or you build a new one after a Long Rest.' },
    combatant: true,
    revive: 'Within an hour of its death: a Magic action and a spell slot bring it back.',
    make: { cost: 'free' },
    summary: 'Your loyal construct: it Dodges unless you spend a Bonus Action to command it.',
  },
  {
    id: 'eldritch-cannon',
    name: 'Eldritch Cannon',
    from: { feature: 'Eldritch Cannon', cls: 'artificer' },
    source: 'Eberron: Forge of the Artificer',
    srd: false,
    size: 'Small or Tiny',
    type: 'Object',
    ac: { base: 18 },
    hp: { base: 0, perLevel: 5 },
    speed: 'moves 15 ft. when activated',
    immune: ['Poison', 'Psychic'],
    traits: [{ name: 'Mending', text: 'Casting Mending on it restores 2d6 HP.' }],
    attacks: [
      {
        name: 'Force Ballista',
        kind: 'ranged',
        bonus: 'spell',
        range: '120 ft.',
        dice: '2d8',
        type: 'Force',
        onHit: 'A creature hit is pushed 5 ft away from the cannon.',
      },
      {
        name: 'Flamethrower',
        kind: 'save',
        save: 'DEX',
        range: '15-ft Cone',
        dice: '2d8',
        type: 'Fire',
        onHit: 'Half damage on a success; loose flammable objects catch fire.',
      },
    ],
    actions: [
      {
        name: 'Protector',
        text: 'The cannon and creatures you choose within 10 ft gain 1d8 + INT (min 1) temporary HP.',
        cost: 'bonus',
        temp: { dice: '1d8', plus: { base: 0, mod: 'INT' } },
      },
    ],
    acts: 'object',
    command: 'bonus',
    ends: {
      rest: 'short',
      text: 'Lasts 1 hour, until it drops to 0 HP, or until you dismiss it (Magic action).',
    },
    combatant: true,
    cap: 1,
    make: { cost: 'magic', resource: 'Eldritch Cannon', slot: true },
    summary: 'A cannon you build: a Bonus Action within 60 ft moves it 15 ft and fires one mode.',
  },
  {
    id: 'reanimated-companion',
    name: 'Reanimated Companion',
    from: { feature: 'Reanimated Companion', cls: 'artificer' },
    source: 'Ravenloft: The Horrors Within',
    srd: false,
    size: 'Medium',
    type: 'Undead',
    ac: { base: 10, mod: 'INT' },
    hp: { base: 5, perLevel: 5 },
    speed: '30 ft.',
    abilities: [11, 10, 16, 4, 10, 6],
    resist: ['Necrotic', 'Poison'],
    immune: ['Lightning'],
    conditionImmune: ['Charmed', 'Exhaustion', 'Poisoned'],
    traits: [
      {
        name: 'Death Burst',
        text: 'When it dies, creatures within 10 ft make a DEX save: 2d4 Necrotic, half on a success.',
      },
      {
        name: 'Lightning Absorption',
        text: 'Lightning damage heals it by that much instead.',
      },
    ],
    attacks: [
      {
        name: 'Dreadful Swipe',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '1d4',
        plus: { base: 0, mod: 'INT' },
        type: 'Necrotic',
        onHit: 'The target can’t make Opportunity Attacks until its next turn starts.',
      },
    ],
    acts: 'your-turn',
    command: 'bonus',
    ends: {
      rest: 'long',
      text: 'Lasts until your next Long Rest, until it dies, or until you dismiss it (Magic action).',
    },
    combatant: true,
    cap: 1,
    make: { cost: 'magic', resource: 'Reanimated Companion', slot: true },
    summary: 'An undead creation that Dodges unless you spend a Bonus Action to command it.',
  },
  {
    id: 'primal-companion',
    name: 'Primal Companion',
    from: { feature: 'Primal Companion', cls: 'ranger' },
    source: 'PHB 2024',
    srd: false,
    size: 'Medium',
    type: 'Beast',
    kindLabel: 'Primal beast',
    kinds: [
      {
        name: 'Beast of the Land',
        speed: '40 ft., Climb 40 ft.',
        abilities: [14, 14, 15, 8, 14, 11],
      },
      {
        name: 'Beast of the Sea',
        speed: '5 ft., Swim 60 ft.',
        abilities: [14, 14, 15, 8, 14, 11],
      },
      {
        name: 'Beast of the Sky',
        size: 'Small',
        hp: { base: 4, perLevel: 4 },
        speed: '10 ft., Fly 60 ft.',
        abilities: [6, 16, 13, 8, 14, 11],
      },
    ],
    ac: { base: 13, mod: 'WIS' },
    hp: { base: 5, perLevel: 5 },
    speed: '40 ft.',
    checks: 'PB',
    traits: [
      { name: 'Primal Bond', text: 'Adds your Proficiency Bonus to its checks and saves.' },
      { name: 'Flyby', text: 'Flying out of reach never provokes.', kinds: ['Beast of the Sky'] },
      { name: 'Amphibious', text: 'Breathes air and water.', kinds: ['Beast of the Sea'] },
    ],
    attacks: [
      {
        name: 'Beast’s Strike',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '1d8',
        plus: { base: 2, mod: 'WIS' },
        type: 'Bludgeoning, Piercing or Slashing',
        kinds: ['Beast of the Land'],
        onHit:
          'After a 20-ft straight run at the target: +1d6 damage, and a Large or smaller target falls Prone.',
      },
      {
        name: 'Beast’s Strike',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '1d6',
        plus: { base: 2, mod: 'WIS' },
        type: 'Bludgeoning or Piercing',
        kinds: ['Beast of the Sea'],
        onHit: 'The target is Grappled (escape DC: your spell save DC).',
      },
      {
        name: 'Beast’s Strike',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '1d4',
        plus: { base: 3, mod: 'WIS' },
        type: 'Slashing',
        kinds: ['Beast of the Sky'],
      },
    ],
    acts: 'your-turn',
    command: 'bonus',
    attackSwap: true,
    ends: { text: 'Stays until it dies; after a Long Rest you can call a different one.' },
    combatant: true,
    cap: 1,
    revive: 'Within an hour of its death: a Magic action and a spell slot bring it back.',
    make: { cost: 'free' },
    summary:
      'Your primal beast: it Dodges unless you spend a Bonus Action, or one of your attacks, to command it.',
  },
  {
    id: 'vestige',
    name: 'Vestige Companion',
    from: { feature: 'Vestige Companion', cls: 'warlock' },
    source: 'Arcana Unleashed',
    srd: false,
    size: 'Small',
    type: 'Celestial, Fiend or Undead',
    kindLabel: 'Vestige type',
    kinds: [
      { name: 'Celestial', type: 'Celestial', resist: ['Radiant'], damageType: 'Radiant' },
      { name: 'Fiend', type: 'Fiend', resist: ['Fire'], damageType: 'Fire' },
      { name: 'Undead', type: 'Undead', resist: ['Necrotic'], damageType: 'Necrotic' },
    ],
    ac: { base: 13, mod: 'CHA' },
    hp: { base: 4, perLevel: 4 },
    speed: '5 ft., Fly 30 ft. (hover)',
    abilities: [1, 14, 10, 15, 15, 16],
    checks: 'PB',
    conditionImmune: ['Charmed', 'Frightened', 'Prone'],
    traits: [{ name: 'Pact Bond', text: 'Adds your Proficiency Bonus to its checks and saves.' }],
    attacks: [
      {
        name: 'Vestige’s Strike',
        kind: 'melee or ranged',
        bonus: 'spell',
        reach: 5,
        range: '60 ft.',
        dice: '1d6',
        plus: { base: 3, mod: 'CHA' },
        type: 'kind',
      },
    ],
    actions: [
      {
        name: 'Healing Touch',
        text: 'A creature it touches heals 2d8 + your CHA modifier and ends Blinded, Deafened or Poisoned.',
        cost: 'bonus',
        kinds: ['Celestial'],
        uses: { count: 1, recharge: 'long' },
        heal: { dice: '2d8', plus: { base: 0, mod: 'CHA' } },
      },
      {
        name: 'Fiendish Swap',
        text: 'Within 60 ft of each other, you and the vestige swap places by teleport.',
        cost: 'bonus',
        kinds: ['Fiend'],
        uses: { count: 1, recharge: 'long' },
      },
      {
        name: 'Cursed Invocation',
        text: 'For 1 minute a creature within 30 ft of it has Disadvantage attacking you or the vestige.',
        cost: 'bonus',
        kinds: ['Undead'],
        uses: { count: 1, recharge: 'long' },
      },
    ],
    acts: 'your-turn',
    command: 'bonus',
    attackSwap: true,
    ends: {
      text: 'Stays until it drops to 0 HP; a 1-minute ceremony brings it back, and a Long Rest can change its type.',
    },
    combatant: true,
    cap: 1,
    make: { cost: 'free' },
    summary:
      'A remnant of your patron: it Dodges unless you spend a Bonus Action, or one of your attacks, to command it.',
  },
  // --- Spells ---------------------------------------------------------------------------
  {
    id: 'find-familiar',
    name: 'Familiar',
    from: { spell: 'find-familiar', level: 1 },
    source: 'SRD 5.2.1',
    srd: true,
    page: 130,
    size: 'Tiny',
    type: 'Celestial, Fey or Fiend',
    kindLabel: 'Form',
    kinds: FAMILIAR_FORMS.map(({ attack: _attack, ...k }) => k),
    ac: { base: 10 },
    hp: { base: 1 },
    speed: '30 ft.',
    traits: [
      {
        name: 'Telepathic Connection',
        text: 'Within 100 ft you speak mind to mind; a Bonus Action lets you use its senses until your next turn.',
      },
      { name: 'Touch Spells', text: 'It can deliver your touch spells with its Reaction.' },
    ],
    attacks: [],
    acts: 'own-turn',
    command: 'none',
    ends: {
      text: 'Stays until it drops to 0 HP (cast the spell again to bring it back) or you dismiss it.',
    },
    combatant: true,
    cap: 1,
    summary: 'A spirit in animal form that obeys you; it can’t attack unless a feature says so.',
  },
  {
    id: 'find-steed',
    name: 'Otherworldly Steed',
    from: { spell: 'find-steed', level: 2 },
    source: 'SRD 5.2.1',
    srd: true,
    page: 130,
    size: 'Large',
    type: 'Celestial, Fey or Fiend',
    kindLabel: 'Creature type',
    kinds: [
      { name: 'Celestial', type: 'Celestial', damageType: 'Radiant' },
      { name: 'Fey', type: 'Fey', damageType: 'Psychic' },
      { name: 'Fiend', type: 'Fiend', damageType: 'Necrotic' },
    ],
    ac: { base: 10, perSpellLevel: 1 },
    hp: { base: 5, perSpellLevel: 10 },
    speed: '60 ft.',
    abilities: [18, 12, 14, 6, 12, 8],
    traits: [
      {
        name: 'Life Bond',
        text: 'When a level 1+ spell heals you within 5 ft of it, it heals as much.',
      },
    ],
    attacks: [
      {
        name: 'Otherworldly Slam',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '1d8',
        plus: { base: 0, perSpellLevel: 1 },
        type: 'kind',
      },
    ],
    actions: [
      {
        name: 'Fell Glare',
        text: 'One creature within 60 ft makes a WIS save or is Frightened until the end of your next turn.',
        cost: 'bonus',
        kinds: ['Fiend'],
        uses: { count: 1, recharge: 'long' },
        save: 'WIS',
      },
      {
        name: 'Fey Step',
        text: 'It teleports with its rider up to 60 ft.',
        cost: 'bonus',
        kinds: ['Fey'],
        uses: { count: 1, recharge: 'long' },
      },
      {
        name: 'Healing Touch',
        text: 'A creature within 5 ft heals 2d8 + the spell’s level.',
        cost: 'bonus',
        kinds: ['Celestial'],
        uses: { count: 1, recharge: 'long' },
        heal: { dice: '2d8', plus: { base: 0, perSpellLevel: 1 } },
      },
    ],
    acts: 'mount',
    command: 'free',
    ends: { text: 'Stays until it drops to 0 HP or you cast the spell again.' },
    combatant: true,
    cap: 1,
    summary:
      'A loyal mount on your Initiative; ridden, it’s a controlled mount, and it acts after you if you’re Incapacitated.',
  },
  {
    id: 'homunculus-servant',
    name: 'Homunculus Servant',
    from: { spell: 'homunculus-servant', level: 2 },
    source: 'Eberron: Forge of the Artificer',
    srd: false,
    size: 'Tiny',
    type: 'Construct',
    ac: { base: 13 },
    hp: { base: 5, perSpellLevel: 5 },
    speed: '20 ft., Fly 30 ft.',
    abilities: [4, 15, 12, 10, 10, 7],
    checks: 'spellLevel',
    immune: ['Poison'],
    conditionImmune: ['Exhaustion', 'Poisoned'],
    traits: [
      {
        name: 'Evasion',
        text: 'A DEX save for half damage: none on a success, half on a failure.',
      },
      { name: 'Magic Bond', text: 'Adds the spell’s level to its checks and saves.' },
    ],
    attacks: [
      {
        name: 'Force Strike',
        kind: 'melee or ranged',
        bonus: 'spell',
        reach: 5,
        range: '30 ft.',
        dice: '1d6',
        plus: { base: 0, perSpellLevel: 1 },
        type: 'Force',
      },
    ],
    actions: [
      {
        name: 'Channel Magic',
        text: 'When you cast a touch spell within 120 ft of it, it delivers the touch.',
        cost: 'reaction',
      },
    ],
    acts: 'after-you',
    command: 'free',
    ends: { text: 'Stays until it drops to 0 HP or you cast the spell again.' },
    combatant: true,
    cap: 1,
    summary: 'A tiny flying construct that acts right after you and follows your orders.',
  },
  {
    id: 'battle-familiar',
    name: 'Battle Familiar',
    from: { spell: 'battle-familiar', level: 2 },
    source: 'Arcana Unleashed',
    srd: false,
    size: 'Medium',
    type: 'Celestial, Fey or Fiend',
    kindLabel: 'Form',
    kinds: [
      { name: 'Brute', ac: { base: 13 }, hp: { base: 30 } },
      { name: 'Flyer', speed: '40 ft., Fly 30 ft. (hover), Swim 30 ft.' },
      { name: 'Stalker' },
    ],
    ac: { base: 11, perSpellLevel: 1 },
    hp: { base: 20, perUpcast: 5 },
    speed: '40 ft., Swim 30 ft.',
    abilities: [16, 16, 12, 8, 13, 10],
    checks: 'halfSpellLevel',
    conditionImmune: ['Charmed', 'Frightened'],
    traits: [
      { name: 'Flyby', text: 'Flying out of reach never provokes.', kinds: ['Flyer'] },
      { name: 'Talented', text: 'Adds half the spell’s level to its checks and saves.' },
    ],
    attacks: [
      {
        name: 'Rend',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '1d8',
        plus: { base: 3, perSpellLevel: 1 },
        type: 'Force',
        multi: true,
      },
    ],
    actions: [
      {
        name: 'Prowl',
        text: 'In place of one Rend: it moves half its Speed without provoking, then can Hide.',
        cost: 'action',
        kinds: ['Stalker'],
      },
    ],
    acts: 'own-turn',
    command: 'free',
    ends: { rest: 'short', text: 'Lasts 1 hour, until it drops to 0 HP, or until you die.' },
    combatant: true,
    cap: 1,
    summary: 'A familiar made for battle that rolls its own Initiative.',
  },
  {
    id: 'summon-beast',
    name: 'Bestial Spirit',
    from: { spell: 'summon-beast', level: 2 },
    source: 'PHB 2024',
    srd: false,
    size: 'Small',
    type: 'Beast',
    kindLabel: 'Environment',
    kinds: [
      { name: 'Air', hp: { base: 20 }, speed: '30 ft., Fly 60 ft.' },
      { name: 'Land', speed: '30 ft., Climb 30 ft.' },
      { name: 'Water', speed: '30 ft., Swim 30 ft.' },
    ],
    ac: { base: 11, perSpellLevel: 1 },
    hp: { base: 30, perUpcast: 5 },
    speed: '30 ft.',
    abilities: [18, 11, 16, 4, 14, 5],
    traits: [
      { name: 'Flyby', text: 'Flying out of reach never provokes.', kinds: ['Air'] },
      {
        name: 'Pack Tactics',
        text: 'Advantage on attacks against a creature with an able ally of the spirit within 5 ft of it.',
        kinds: ['Land', 'Water'],
      },
      { name: 'Water Breathing', text: 'Breathes only underwater.', kinds: ['Water'] },
    ],
    attacks: [
      {
        name: 'Rend',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '1d8',
        plus: { base: 4, perSpellLevel: 1 },
        type: 'Piercing',
        multi: true,
      },
    ],
    acts: 'after-you',
    command: 'free',
    ends: SPIRIT('Vanishes at 0 HP'),
    combatant: true,
    cap: 1,
    summary: 'A beast spirit on your Initiative right after you; it follows your orders.',
  },
  {
    id: 'summon-fey',
    name: 'Fey Spirit',
    from: { spell: 'summon-fey', level: 3 },
    source: 'PHB 2024',
    srd: false,
    size: 'Small',
    type: 'Fey',
    kindLabel: 'Mood',
    kinds: [{ name: 'Fuming' }, { name: 'Mirthful' }, { name: 'Tricksy' }],
    ac: { base: 12, perSpellLevel: 1 },
    hp: { base: 30, perUpcast: 10 },
    speed: '30 ft., Fly 30 ft.',
    abilities: [13, 16, 14, 14, 11, 16],
    conditionImmune: ['Charmed'],
    attacks: [
      {
        name: 'Fey Blade',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '2d6',
        plus: { base: 3, perSpellLevel: 1 },
        type: 'Force',
        multi: true,
      },
    ],
    actions: [
      {
        name: 'Fey Step',
        text: 'It teleports up to 30 ft, then: Advantage on its next attack this turn.',
        cost: 'bonus',
        kinds: ['Fuming'],
      },
      {
        name: 'Fey Step',
        text: 'It teleports up to 30 ft, then a creature within 10 ft makes a WIS save or is Charmed for 1 minute (until it takes damage).',
        cost: 'bonus',
        kinds: ['Mirthful'],
        save: 'WIS',
      },
      {
        name: 'Fey Step',
        text: 'It teleports up to 30 ft, then fills a 10-ft Cube within 5 ft with magical Darkness until its next turn ends.',
        cost: 'bonus',
        kinds: ['Tricksy'],
      },
    ],
    acts: 'after-you',
    command: 'free',
    ends: SPIRIT('Vanishes at 0 HP'),
    combatant: true,
    cap: 1,
    summary: 'A fey spirit on your Initiative right after you; it follows your orders.',
  },
  {
    id: 'summon-undead',
    name: 'Undead Spirit',
    from: { spell: 'summon-undead', level: 3 },
    source: 'PHB 2024',
    srd: false,
    size: 'Medium',
    type: 'Undead',
    kindLabel: 'Form',
    kinds: [
      { name: 'Ghostly', speed: '30 ft., Fly 40 ft. (hover)' },
      { name: 'Putrid' },
      { name: 'Skeletal', hp: { base: 20 } },
    ],
    ac: { base: 11, perSpellLevel: 1 },
    hp: { base: 30, perUpcast: 10 },
    speed: '30 ft.',
    abilities: [12, 16, 15, 4, 10, 9],
    immune: ['Necrotic', 'Poison'],
    conditionImmune: ['Exhaustion', 'Frightened', 'Paralyzed', 'Poisoned'],
    traits: [
      {
        name: 'Festering Aura',
        text: 'Anyone but you starting its turn within 5 ft makes a CON save or is Poisoned until its next turn starts.',
        kinds: ['Putrid'],
      },
      {
        name: 'Incorporeal Passage',
        text: 'Moves through creatures and objects as Difficult Terrain; ending inside one shunts it out for 1d10 Force per 5 ft.',
        kinds: ['Ghostly'],
      },
    ],
    attacks: [
      {
        name: 'Deathly Touch',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '1d8',
        plus: { base: 3, perSpellLevel: 1 },
        type: 'Necrotic',
        kinds: ['Ghostly'],
        multi: true,
        onHit: 'The target is Frightened until the end of its next turn.',
      },
      {
        name: 'Grave Bolt',
        kind: 'ranged',
        bonus: 'spell',
        range: '150 ft.',
        dice: '2d4',
        plus: { base: 3, perSpellLevel: 1 },
        type: 'Necrotic',
        kinds: ['Skeletal'],
        multi: true,
      },
      {
        name: 'Rotting Claw',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '1d6',
        plus: { base: 3, perSpellLevel: 1 },
        type: 'Slashing',
        kinds: ['Putrid'],
        multi: true,
        onHit: 'A Poisoned target is also Paralyzed until the end of its next turn.',
      },
    ],
    acts: 'after-you',
    command: 'free',
    ends: SPIRIT('Vanishes at 0 HP'),
    combatant: true,
    cap: 1,
    summary: 'An undead spirit on your Initiative right after you; it follows your orders.',
  },
  {
    id: 'summon-aberration',
    name: 'Aberrant Spirit',
    from: { spell: 'summon-aberration', level: 4 },
    source: 'PHB 2024',
    srd: false,
    size: 'Medium',
    type: 'Aberration',
    kindLabel: 'Kind',
    kinds: [
      { name: 'Beholderkin', speed: '30 ft., Fly 30 ft. (hover)' },
      { name: 'Mind Flayer' },
      { name: 'Slaad' },
    ],
    ac: { base: 11, perSpellLevel: 1 },
    hp: { base: 40, perUpcast: 10 },
    speed: '30 ft.',
    abilities: [16, 10, 15, 16, 10, 6],
    immune: ['Psychic'],
    traits: [
      {
        name: 'Regeneration',
        text: 'Regains 5 HP at the start of its turn while it has at least 1.',
        kinds: ['Slaad'],
      },
      {
        name: 'Whispering Aura',
        text: 'As its turn starts, creatures other than you within 5 ft make a WIS save or take 2d6 Psychic.',
        kinds: ['Mind Flayer'],
      },
    ],
    attacks: [
      {
        name: 'Claw',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '1d10',
        plus: { base: 3, perSpellLevel: 1 },
        type: 'Slashing',
        kinds: ['Slaad'],
        multi: true,
        onHit: 'The target can’t regain HP until the spirit’s next turn starts.',
      },
      {
        name: 'Eye Ray',
        kind: 'ranged',
        bonus: 'spell',
        range: '150 ft.',
        dice: '1d8',
        plus: { base: 3, perSpellLevel: 1 },
        type: 'Psychic',
        kinds: ['Beholderkin'],
        multi: true,
      },
      {
        name: 'Psychic Slam',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '1d8',
        plus: { base: 3, perSpellLevel: 1 },
        type: 'Psychic',
        kinds: ['Mind Flayer'],
        multi: true,
      },
    ],
    acts: 'after-you',
    command: 'free',
    ends: SPIRIT('Vanishes at 0 HP'),
    combatant: true,
    cap: 1,
    summary: 'An aberrant spirit on your Initiative right after you; it follows your orders.',
  },
  {
    id: 'summon-construct',
    name: 'Construct Spirit',
    from: { spell: 'summon-construct', level: 4 },
    source: 'PHB 2024',
    srd: false,
    size: 'Medium',
    type: 'Construct',
    kindLabel: 'Material',
    kinds: [{ name: 'Clay' }, { name: 'Metal' }, { name: 'Stone' }],
    ac: { base: 13, perSpellLevel: 1 },
    hp: { base: 40, perUpcast: 15 },
    speed: '30 ft.',
    abilities: [18, 10, 18, 14, 11, 5],
    resist: ['Poison'],
    conditionImmune: ['Charmed', 'Exhaustion', 'Frightened', 'Paralyzed', 'Poisoned'],
    traits: [
      {
        name: 'Heated Body',
        text: 'A creature that hits it in melee, or starts its turn grappling it, takes 1d10 Fire.',
        kinds: ['Metal'],
      },
      {
        name: 'Stony Lethargy',
        text: 'A creature starting its turn within 10 ft makes a WIS save or loses Opportunity Attacks and half its Speed until its next turn.',
        kinds: ['Stone'],
      },
    ],
    attacks: [
      {
        name: 'Slam',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '1d8',
        plus: { base: 4, perSpellLevel: 1 },
        type: 'Bludgeoning',
        multi: true,
      },
    ],
    actions: [
      {
        name: 'Berserk Lashing',
        text: 'When a creature damages it: it Slams that creature, or moves half its Speed toward it without provoking.',
        cost: 'reaction',
        kinds: ['Clay'],
      },
    ],
    acts: 'after-you',
    command: 'free',
    ends: SPIRIT('Vanishes at 0 HP'),
    combatant: true,
    cap: 1,
    summary: 'A construct spirit on your Initiative right after you; it follows your orders.',
  },
  {
    id: 'summon-elemental',
    name: 'Elemental Spirit',
    from: { spell: 'summon-elemental', level: 4 },
    source: 'PHB 2024',
    srd: false,
    size: 'Medium',
    type: 'Elemental',
    kindLabel: 'Element',
    kinds: [
      {
        name: 'Air',
        speed: '40 ft., Fly 40 ft. (hover)',
        resist: ['Lightning', 'Thunder'],
        damageType: 'Lightning',
      },
      {
        name: 'Earth',
        speed: '40 ft., Burrow 40 ft.',
        resist: ['Piercing', 'Slashing'],
        damageType: 'Bludgeoning',
      },
      { name: 'Fire', immune: ['Fire'], damageType: 'Fire' },
      { name: 'Water', speed: '40 ft., Swim 40 ft.', resist: ['Acid'], damageType: 'Cold' },
    ],
    ac: { base: 11, perSpellLevel: 1 },
    hp: { base: 50, perUpcast: 10 },
    speed: '40 ft.',
    abilities: [18, 15, 17, 4, 10, 16],
    immune: ['Poison'],
    conditionImmune: ['Exhaustion', 'Paralyzed', 'Petrified', 'Poisoned'],
    traits: [
      {
        name: 'Amorphous Form',
        text: 'Slips through a 1-inch gap without it counting as Difficult Terrain.',
        kinds: ['Air', 'Fire', 'Water'],
      },
    ],
    attacks: [
      {
        name: 'Slam',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '1d10',
        plus: { base: 4, perSpellLevel: 1 },
        type: 'kind',
        multi: true,
      },
    ],
    acts: 'after-you',
    command: 'free',
    ends: SPIRIT('Vanishes at 0 HP'),
    combatant: true,
    cap: 1,
    summary: 'An elemental spirit on your Initiative right after you; it follows your orders.',
  },
  {
    id: 'summon-celestial',
    name: 'Celestial Spirit',
    from: { spell: 'summon-celestial', level: 5 },
    source: 'PHB 2024',
    srd: false,
    size: 'Large',
    type: 'Celestial',
    kindLabel: 'Kind',
    kinds: [{ name: 'Avenger' }, { name: 'Defender', ac: { base: 13 } }],
    ac: { base: 11, perSpellLevel: 1 },
    hp: { base: 40, perUpcast: 10 },
    speed: '30 ft., Fly 40 ft.',
    abilities: [16, 14, 16, 10, 14, 16],
    resist: ['Radiant'],
    conditionImmune: ['Charmed', 'Frightened'],
    attacks: [
      {
        name: 'Radiant Bow',
        kind: 'ranged',
        bonus: 'spell',
        range: '600 ft.',
        dice: '2d6',
        plus: { base: 2, perSpellLevel: 1 },
        type: 'Radiant',
        kinds: ['Avenger'],
        multi: true,
      },
      {
        name: 'Radiant Mace',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '1d10',
        plus: { base: 3, perSpellLevel: 1 },
        type: 'Radiant',
        kinds: ['Defender'],
        multi: true,
        onHit: 'It or a creature it sees within 10 ft of the target gains 1d10 temporary HP.',
      },
    ],
    actions: [
      {
        name: 'Healing Touch',
        text: 'Another creature it touches heals 2d8 + the spell’s level.',
        cost: 'action',
        uses: { count: 1, recharge: 'long' },
        heal: { dice: '2d8', plus: { base: 0, perSpellLevel: 1 } },
      },
    ],
    acts: 'after-you',
    command: 'free',
    ends: SPIRIT('Vanishes at 0 HP'),
    combatant: true,
    cap: 1,
    summary: 'A celestial spirit on your Initiative right after you; it follows your orders.',
  },
  {
    id: 'summon-fiend',
    name: 'Fiendish Spirit',
    from: { spell: 'summon-fiend', level: 6 },
    source: 'PHB 2024',
    srd: false,
    size: 'Large',
    type: 'Fiend',
    kindLabel: 'Kind',
    kinds: [
      { name: 'Demon', speed: '40 ft., Climb 40 ft.' },
      { name: 'Devil', hp: { base: 40 }, speed: '40 ft., Fly 60 ft.' },
      { name: 'Yugoloth', hp: { base: 60 } },
    ],
    ac: { base: 12, perSpellLevel: 1 },
    hp: { base: 50, perUpcast: 15 },
    speed: '40 ft.',
    abilities: [13, 16, 15, 10, 10, 16],
    resist: ['Fire'],
    immune: ['Poison'],
    conditionImmune: ['Poisoned'],
    traits: [
      {
        name: 'Death Throes',
        text: 'At 0 HP or when the spell ends it explodes: DEX save in a 10-ft Emanation, 2d10 + the spell’s level Fire, half on a success.',
        kinds: ['Demon'],
      },
      {
        name: 'Devil’s Sight',
        text: 'Magical Darkness doesn’t block its Darkvision.',
        kinds: ['Devil'],
      },
      { name: 'Magic Resistance', text: 'Advantage on saves against spells and magical effects.' },
    ],
    attacks: [
      {
        name: 'Bite',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '1d12',
        plus: { base: 3, perSpellLevel: 1 },
        type: 'Necrotic',
        kinds: ['Demon'],
        multi: true,
      },
      {
        name: 'Claws',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '1d8',
        plus: { base: 3, perSpellLevel: 1 },
        type: 'Slashing',
        kinds: ['Yugoloth'],
        multi: true,
        onHit: 'Hit or miss, it can then teleport up to 30 ft.',
      },
      {
        name: 'Fiery Strike',
        kind: 'melee or ranged',
        bonus: 'spell',
        reach: 5,
        range: '150 ft.',
        dice: '2d6',
        plus: { base: 3, perSpellLevel: 1 },
        type: 'Fire',
        kinds: ['Devil'],
        multi: true,
      },
    ],
    acts: 'after-you',
    command: 'free',
    ends: SPIRIT('Vanishes at 0 HP'),
    combatant: true,
    cap: 1,
    summary: 'A fiendish spirit on your Initiative right after you; it follows your orders.',
  },
  {
    id: 'summon-dragon',
    name: 'Draconic Spirit',
    from: { spell: 'summon-dragon', level: 5 },
    source: 'SRD 5.2.1',
    srd: true,
    page: 166,
    size: 'Large',
    type: 'Dragon',
    kindLabel: 'Breath Weapon',
    kinds: ['Acid', 'Cold', 'Fire', 'Lightning', 'Poison'].map((t) => ({
      name: t,
      damageType: t,
    })),
    ac: { base: 14, perSpellLevel: 1 },
    hp: { base: 50, perUpcast: 10 },
    speed: '30 ft., Fly 60 ft., Swim 30 ft.',
    abilities: [19, 14, 17, 10, 14, 14],
    resist: ['Acid', 'Cold', 'Fire', 'Lightning', 'Poison'],
    conditionImmune: ['Charmed', 'Frightened', 'Poisoned'],
    traits: [
      {
        name: 'Shared Resistances',
        text: 'You have Resistance to one of its Resistances, chosen when you summon it, until the spell ends.',
      },
    ],
    attacks: [
      {
        name: 'Rend',
        kind: 'melee',
        bonus: 'spell',
        reach: 10,
        dice: '1d6',
        plus: { base: 4, perSpellLevel: 1 },
        type: 'Piercing',
        multi: true,
      },
      {
        name: 'Breath Weapon',
        kind: 'save',
        save: 'DEX',
        range: '30-ft Cone',
        dice: '2d6',
        type: 'kind',
        onHit: 'Half damage on a success.',
      },
    ],
    acts: 'after-you',
    command: 'free',
    ends: SPIRIT('Vanishes at 0 HP'),
    combatant: true,
    cap: 1,
    summary: 'A dragon spirit on your Initiative right after you; it follows your orders.',
  },
  {
    id: 'summon-dinosaur',
    name: 'Dinosaur Spirit',
    from: { spell: 'summon-dinosaur', level: 6 },
    source: 'Arcana Unleashed',
    srd: false,
    size: 'Huge',
    type: 'Beast',
    kindLabel: 'Kind',
    kinds: [
      { name: 'Ankylosaur', ac: { base: 13 } },
      { name: 'Triceratops' },
      { name: 'Tyrannosaur' },
    ],
    ac: { base: 11, perSpellLevel: 1 },
    hp: { base: 60, perUpcast: 10 },
    speed: '40 ft.',
    abilities: [21, 10, 15, 4, 12, 9],
    traits: [
      { name: 'Tough', text: 'Adds half the spell’s level to STR and CON saves.' },
      {
        name: 'Siege Monster',
        text: 'Double damage to objects and structures.',
        kinds: ['Ankylosaur'],
      },
    ],
    attacks: [
      {
        name: 'Bite',
        kind: 'melee',
        bonus: 'spell',
        reach: 10,
        dice: '2d10',
        plus: { base: 5, perSpellLevel: 1 },
        type: 'Piercing',
        kinds: ['Tyrannosaur'],
        multi: true,
        onHit:
          'A Large or smaller target is Grappled (escape DC: your spell save DC) and Restrained while grappled.',
      },
      {
        name: 'Gore',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '1d10',
        plus: { base: 5, perSpellLevel: 1 },
        type: 'Piercing',
        kinds: ['Triceratops'],
        multi: true,
        onHit:
          'After a 20-ft straight charge: +1d10 Piercing, and a Huge or smaller target falls Prone.',
      },
      {
        name: 'Slam',
        kind: 'melee',
        bonus: 'spell',
        reach: 10,
        dice: '1d10',
        plus: { base: 5, perSpellLevel: 1 },
        type: 'Bludgeoning',
        multi: true,
      },
    ],
    acts: 'after-you',
    command: 'free',
    ends: SPIRIT('Vanishes at 0 HP'),
    combatant: true,
    cap: 1,
    summary: 'A dinosaur spirit on your Initiative right after you; it follows your orders.',
  },
  {
    id: 'summon-plant',
    name: 'Plant Spirit',
    from: { spell: 'summon-plant', level: 5 },
    source: 'Arcana Unleashed',
    srd: false,
    size: 'Large',
    type: 'Plant',
    kindLabel: 'Kind',
    kinds: [
      { name: 'Fungus', vulnerable: ['Slashing'] },
      { name: 'Tree', ac: { base: 13 }, vulnerable: ['Fire'] },
      { name: 'Vine', speed: '40 ft., Climb 40 ft.', vulnerable: ['Slashing'] },
    ],
    ac: { base: 11, perSpellLevel: 1 },
    hp: { base: 50, perUpcast: 10 },
    speed: '40 ft.',
    abilities: [17, 13, 14, 10, 13, 10],
    traits: [
      { name: 'Siege Monster', text: 'Double damage to objects and structures.', kinds: ['Tree'] },
    ],
    attacks: [
      {
        name: 'Slam',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '1d10',
        plus: { base: 3, perSpellLevel: 1 },
        type: 'Bludgeoning',
        kinds: ['Tree', 'Vine'],
        multi: true,
      },
      {
        name: 'Spore Spray',
        kind: 'melee or ranged',
        bonus: 'spell',
        reach: 5,
        range: '30 ft.',
        dice: '1d4',
        plus: { base: 0, perSpellLevel: 1 },
        type: 'Poison',
        kinds: ['Fungus'],
        multi: true,
        onHit:
          'The target is Poisoned until its next turn ends; one already Poisoned takes 3d4 more Poison instead.',
      },
    ],
    actions: [
      { name: 'Twist Away', text: 'It Dashes or Disengages.', cost: 'bonus', kinds: ['Vine'] },
    ],
    acts: 'after-you',
    command: 'free',
    ends: SPIRIT('Vanishes at 0 HP'),
    combatant: true,
    cap: 1,
    summary: 'A plant spirit on your Initiative right after you; it follows your orders.',
  },
  {
    id: 'giant-insect',
    name: 'Giant Insect',
    from: { spell: 'giant-insect', level: 4 },
    source: 'SRD 5.2.1',
    srd: true,
    page: 135,
    size: 'Large',
    type: 'Beast',
    kindLabel: 'Insect',
    kinds: [
      { name: 'Centipede' },
      { name: 'Spider' },
      { name: 'Wasp', speed: '40 ft., Climb 40 ft., Fly 40 ft.' },
    ],
    ac: { base: 11, perSpellLevel: 1 },
    hp: { base: 30, perUpcast: 10 },
    speed: '40 ft., Climb 40 ft.',
    abilities: [17, 13, 15, 4, 14, 3],
    traits: [
      { name: 'Spider Climb', text: 'Climbs difficult surfaces, ceilings too, without a check.' },
    ],
    attacks: [
      {
        name: 'Poison Jab',
        kind: 'melee',
        bonus: 'spell',
        reach: 10,
        dice: '1d6',
        plus: { base: 3, perSpellLevel: 1 },
        type: 'Piercing',
        extra: { dice: '1d4', type: 'Poison' },
        multi: true,
      },
      {
        name: 'Web Bolt',
        kind: 'ranged',
        bonus: 'spell',
        range: '60 ft.',
        dice: '1d10',
        plus: { base: 3, perSpellLevel: 1 },
        type: 'Bludgeoning',
        kinds: ['Spider'],
        multi: true,
        onHit: 'The target’s Speed is 0 until the insect’s next turn starts.',
      },
    ],
    actions: [
      {
        name: 'Venomous Spew',
        text: 'One creature it sees within 10 ft makes a CON save or is Poisoned until the insect’s next turn starts.',
        cost: 'bonus',
        kinds: ['Centipede'],
        save: 'CON',
      },
    ],
    acts: 'after-you',
    command: 'free',
    ends: {
      concentration: true,
      rest: 'short',
      text: 'Vanishes at 0 HP, or when your Concentration ends (up to 10 minutes).',
    },
    combatant: true,
    cap: 1,
    summary: 'A giant insect on your Initiative right after you; it follows your orders.',
  },
  {
    id: 'animate-objects',
    name: 'Animated Object',
    from: { spell: 'animate-objects', level: 5 },
    source: 'SRD 5.2.1',
    srd: true,
    page: 108,
    size: 'Huge or smaller',
    type: 'Construct',
    kindLabel: 'Size',
    kinds: [
      { name: 'Medium or smaller', size: 'Medium' },
      { name: 'Large', size: 'Large', hp: { base: 20 } },
      { name: 'Huge', size: 'Huge', hp: { base: 40 } },
    ],
    ac: { base: 15 },
    hp: { base: 10 },
    speed: '30 ft.',
    abilities: [16, 10, 10, 3, 3, 1],
    immune: ['Poison', 'Psychic'],
    conditionImmune: ['Charmed', 'Exhaustion', 'Frightened', 'Paralyzed', 'Poisoned'],
    attacks: [
      {
        name: 'Slam',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '1d4',
        plus: { base: 3 },
        upcastDice: '1d4',
        type: 'Force',
        kinds: ['Medium or smaller'],
      },
      {
        name: 'Slam',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '2d6',
        plus: { base: 3, mod: 'spell' },
        upcastDice: '1d6',
        type: 'Force',
        kinds: ['Large'],
      },
      {
        name: 'Slam',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '2d12',
        plus: { base: 3, mod: 'spell' },
        upcastDice: '1d12',
        type: 'Force',
        kinds: ['Huge'],
      },
    ],
    acts: 'after-you',
    command: 'bonus',
    ends: {
      concentration: true,
      encounter: true,
      text: 'Ends at 0 HP, or when your Concentration ends (up to 1 minute).',
    },
    combatant: true,
    cap: 10,
    summary:
      'Objects that fight for you; one Bonus Action commands them all. Your spellcasting modifier caps how many (Large counts 2, Huge 3).',
  },
  {
    id: 'animate-dead',
    name: 'Animated Undead',
    from: { spell: 'animate-dead', level: 3 },
    source: 'SRD 5.2.1',
    srd: true,
    page: 108,
    size: 'Medium',
    type: 'Undead',
    kindLabel: 'Undead',
    kinds: [
      {
        name: 'Skeleton',
        ac: { base: 14 },
        hp: { base: 13 },
        speed: '30 ft.',
        abilities: [10, 16, 15, 6, 8, 5],
        page: 325,
      },
      {
        name: 'Zombie',
        ac: { base: 8 },
        hp: { base: 15 },
        speed: '20 ft.',
        abilities: [13, 6, 16, 3, 6, 5],
        page: 343,
      },
    ],
    ac: { base: 14 },
    hp: { base: 13 },
    speed: '30 ft.',
    traits: [
      {
        name: 'Undead Fortitude',
        text: 'Damage that would drop it to 0 HP (not Radiant, not a Critical Hit): a CON save (DC 5 + the damage) keeps it at 1 HP.',
        kinds: ['Zombie'],
      },
    ],
    attacks: [
      {
        name: 'Shortsword',
        kind: 'melee',
        bonus: 5,
        reach: 5,
        dice: '1d6',
        plus: { base: 3 },
        type: 'Piercing',
        kinds: ['Skeleton'],
      },
      {
        name: 'Shortbow',
        kind: 'ranged',
        bonus: 5,
        range: '80/320 ft.',
        dice: '1d6',
        plus: { base: 3 },
        type: 'Piercing',
        kinds: ['Skeleton'],
      },
      {
        name: 'Slam',
        kind: 'melee',
        bonus: 3,
        reach: 5,
        dice: '1d8',
        plus: { base: 1 },
        type: 'Bludgeoning',
        kinds: ['Zombie'],
      },
    ],
    acts: 'after-you',
    command: 'bonus',
    ends: {
      text: 'Obeys you for 24 hours; cast the spell on it again before then to keep control.',
    },
    combatant: true,
    cap: 20,
    summary:
      'Skeletons and zombies you raise; one Bonus Action commands every one within 60 ft. With no orders they Dodge.',
  },
  {
    id: 'arcane-hand',
    name: 'Arcane Hand',
    from: { spell: 'arcane-hand', level: 5 },
    source: 'SRD 5.2.1',
    srd: true,
    page: 110,
    size: 'Large',
    type: 'Object',
    ac: { base: 20 },
    hp: { base: 0, heroHpMax: true },
    speed: 'moves 60 ft. when commanded',
    attacks: [
      {
        name: 'Clenched Fist',
        kind: 'melee',
        bonus: 'spell',
        reach: 5,
        dice: '5d8',
        upcastDice: '2d8',
        type: 'Force',
      },
      {
        name: 'Crush',
        kind: 'save',
        dice: '4d6',
        plus: { base: 0, mod: 'spell' },
        upcastDice: '2d6',
        type: 'Bludgeoning',
        onHit: 'Only against the creature it grapples; no save.',
      },
    ],
    actions: [
      {
        name: 'Forceful Hand',
        text: 'A Huge or smaller creature within 5 ft makes a STR save or is pushed 5 ft + 5 × your spellcasting modifier.',
        cost: 'bonus',
        save: 'STR',
      },
      {
        name: 'Grasping Hand',
        text: 'A Huge or smaller creature within 5 ft makes a DEX save or is Grappled (escape DC: your spell save DC).',
        cost: 'bonus',
        save: 'DEX',
      },
      {
        name: 'Interposing Hand',
        text: 'You have Half Cover against what comes through its space, and its space is Difficult Terrain for enemies.',
        cost: 'bonus',
      },
    ],
    acts: 'object',
    command: 'bonus',
    ends: {
      concentration: true,
      encounter: true,
      text: 'Ends at 0 HP, or when your Concentration ends (up to 1 minute).',
    },
    combatant: true,
    cap: 1,
    summary: 'A hand of force: a Bonus Action moves it 60 ft and does one of its tricks.',
  },
  {
    id: 'unseen-servant',
    name: 'Unseen Servant',
    from: { spell: 'unseen-servant', level: 1 },
    source: 'SRD 5.2.1',
    srd: true,
    page: 171,
    size: 'Medium',
    type: 'Force',
    ac: { base: 10 },
    hp: { base: 1 },
    speed: '15 ft. per command',
    abilities: [2, 10, 10, 10, 10, 10],
    attacks: [],
    acts: 'object',
    command: 'bonus',
    ends: {
      rest: 'short',
      text: 'Lasts 1 hour, until it drops to 0 HP, or until it goes over 60 ft away.',
    },
    combatant: false,
    cap: 1,
    summary:
      'An invisible force that does simple tasks; once a turn a Bonus Action sends it 15 ft.',
  },
  {
    id: 'faithful-hound',
    name: 'Faithful Hound',
    from: { spell: 'faithful-hound', level: 4 },
    source: 'SRD 5.2.1',
    srd: true,
    page: 129,
    size: 'Medium',
    type: 'Phantom',
    ac: { base: 0 },
    hp: { base: 0 },
    speed: '30 ft. (Magic action)',
    traits: [
      {
        name: 'Watchdog',
        text: 'Only you see it; it is intangible and invulnerable, has Truesight 30 ft, and barks at intruders.',
      },
    ],
    attacks: [
      {
        name: 'Bite',
        kind: 'save',
        save: 'DEX',
        range: '5 ft.',
        dice: '4d8',
        type: 'Force',
        onHit: 'At the start of each of your turns, on one enemy within 5 ft.',
      },
    ],
    acts: 'object',
    command: 'none',
    ends: { rest: 'long', text: 'Lasts 8 hours, or until you are more than 300 ft apart.' },
    combatant: false,
    cap: 1,
    summary:
      'A phantom watchdog only you can see; it bites an enemy beside it as your turn starts.',
  },
  {
    id: 'phantom-steed',
    name: 'Phantom Steed',
    from: { spell: 'phantom-steed', level: 3 },
    source: 'SRD 5.2.1',
    srd: true,
    page: 152,
    size: 'Large',
    type: 'Beast',
    ac: { base: 11 },
    hp: { base: 13 },
    speed: '100 ft.',
    abilities: [16, 13, 12, 2, 11, 7],
    traits: [
      {
        name: 'Quasi-Real',
        text: 'A Riding Horse with Speed 100 ft (13 miles an hour); any damage ends it.',
      },
    ],
    attacks: [],
    acts: 'mount',
    command: 'free',
    ends: { rest: 'short', text: 'Lasts 1 hour, or until it takes any damage.' },
    combatant: false,
    cap: 1,
    summary: 'A horse of shadow you or a creature you choose can ride.',
  },
]

export const summonDef = (id: string) => DND5E_SUMMONS.find((d) => d.id === id)

/** The summon a spell calls, by the spell's slug. */
export const summonForSpell = (slug: string) =>
  DND5E_SUMMONS.find((d) => 'spell' in d.from && d.from.spell === slug)

/** The summon a feature makes, by the feature's sheet name. */
export const summonForFeature = (name: string) =>
  DND5E_SUMMONS.find((d) => 'feature' in d.from && d.from.feature === name)

export const DND5E_SUMMON_ABILITIES: Dnd5eAbility[] = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA']
