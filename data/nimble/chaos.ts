// The Chaos Table and the Control Table the Mage's Invoker subclasses roll and pick from,
// transcribed from the Nimble GM's Guide (p. 114) and Heroes (Invoker of Control), referenced
// under the Nimble 3rd Party Creator License (Nimble © 2025 Nimble Co.). Wording is shortened.

/** What the app applies to the hero's own sheet for an entry; the rest is for the table. */
export type ChaosApply =
  | { kind: 'selfDamage'; dice: string }
  | { kind: 'wound' }
  | { kind: 'condition'; condition: string }
  | { kind: 'tempHp'; dice: string }
  | { kind: 'targetSmoldering'; dice: string }
  | { kind: 'enemiesDamage'; dice: string }

export interface ChaosEntry {
  roll: number
  name: string
  text: string
  apply?: ChaosApply
}

/** Ongoing effects last up to 1 minute or until Chaos is invoked again. */
export const CHAOS_TABLE: ChaosEntry[] = [
  {
    roll: 1,
    name: 'Elemental Eruption',
    text: 'Creatures within 6 spaces take INT d10 fire damage on a failed DEX save (half on a save). You fail the save.',
    apply: { kind: 'selfDamage', dice: 'INTd10' },
  },
  {
    roll: 2,
    name: 'Backfire',
    text: 'Suffer 1 Wound. The spell you just cast also targets you (or an enemy if it was beneficial).',
    apply: { kind: 'wound' },
  },
  {
    roll: 3,
    name: 'Aww, Nuts!',
    text: 'You turn into a cute squirrel until you take damage; squirrels can’t cast spells.',
  },
  {
    roll: 4,
    name: 'Summon Aetherlings',
    text: 'At the end of each of your turns, INT hostile aetherling minions appear adjacent to you and act right after you.',
  },
  {
    roll: 5,
    name: 'Graviturgical Grace',
    text: 'A random enemy is pulled adjacent to you at the end of each of your turns.',
  },
  {
    roll: 6,
    name: 'Liquefy Legs',
    text: 'You fall Prone, cannot stand, and your speed is 0 while out of water.',
    apply: { kind: 'condition', condition: 'Prone' },
  },
  {
    roll: 7,
    name: 'Elemental Entanglement',
    text: 'An enemy controls 1 of your actions at the start of each of your turns.',
  },
  {
    roll: 8,
    name: 'Ethereal Cocoon',
    text: 'Until the end of your next turn you are Prone, can’t move or speak, are immune to damage, and spend every action casting cantrips at the nearest creature.',
    apply: { kind: 'condition', condition: 'Prone' },
  },
  {
    roll: 9,
    name: 'Manastorm',
    text: 'The last spell you cast is cast again for free, at a random target.',
  },
  {
    roll: 10,
    name: 'Reality Warp',
    text: 'Everywhere within 6 spaces of you is difficult terrain.',
  },
  {
    roll: 11,
    name: 'Displacement',
    text: 'Teleport, 1d4: 1 the worst place (GM’s choice); 2 up 6 spaces (3d6 falling damage); 3 your choice, 6 spaces; 4 your choice, 12 spaces.',
  },
  { roll: 12, name: 'Chaos Step', text: 'Swap places with any creature you can see.' },
  {
    roll: 13,
    name: 'Mindfire',
    text: 'The dumbest enemy within 16 spaces takes INT d6 psychic damage (ignoring armor) and becomes Smoldering.',
    apply: { kind: 'targetSmoldering', dice: 'INTd6' },
  },
  {
    roll: 14,
    name: 'Emerge Beautiful',
    text: 'You sprout butterfly wings: gain a flying speed.',
    apply: { kind: 'condition', condition: 'Flying' },
  },
  {
    roll: 15,
    name: 'Unbiggen',
    text: 'Your size is halved: advantage on Stealth checks, and attacks against you have disadvantage.',
  },
  {
    roll: 16,
    name: 'Embiggen',
    text: 'Your size is doubled: gain INT d10 temp HP and advantage on STR saves instead of disadvantage.',
    apply: { kind: 'tempHp', dice: 'INTd10' },
  },
  {
    roll: 17,
    name: 'Awakening',
    text: 'A third eye opens: advantage on the Assess action and on all attacks.',
  },
  {
    roll: 18,
    name: 'Diamond Skin',
    text: 'Multiply your Armor by INT; you can Defend for free each round.',
  },
  {
    roll: 19,
    name: 'Mighty Mana',
    text: 'Your spells (this one too) are cast as if you spent 2 more mana on them, ignoring your max.',
  },
  {
    roll: 20,
    name: 'Elemental Overload',
    text: 'Enemies within 12 spaces take INT d8 lightning damage. You regain INT mana at the end of your turns (it expires when combat ends).',
    apply: { kind: 'enemiesDamage', dice: 'INTd8' },
  },
]

export interface ControlOption {
  key: string
  name: string
  text: string
}

/** Invoker of Control's Demand Control picks (Heroes, Force of Will). */
export const CONTROL_TABLE: ControlOption[] = [
  {
    key: 'insist',
    name: 'I INSIST',
    text: 'Cast a cantrip for free, ignoring all disadvantage; it cannot miss.',
  },
  {
    key: 'affliction',
    name: 'ELEMENTAL AFFLICTION',
    text: 'A creature of your choice within 12 spaces gains the Charged, Smoldering or Slowed condition.',
  },
  {
    key: 'no',
    name: 'NO',
    text: 'Choose a creature: it cannot harm a creature of your choice during its next turn.',
  },
  {
    key: 'lose',
    name: 'LOSE CONTROL',
    text: 'Do ALL of the above, but the GM chooses each time.',
  },
]
