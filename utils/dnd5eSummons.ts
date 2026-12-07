// A 5e (2024) hero's companions and summons (`sheet.summons`), from the stat blocks in
// data/dnd5e/summons.ts: their numbers at the hero's level, Proficiency Bonus and modifiers (or
// the spell's level), what the features that grow them add (Exceptional Training, Bestial Fury,
// Explosive Cannon, Undead Thralls, Investment of the Chain Master…), making them (casting the
// spell, or the feature's action with its use or a spell slot), their attacks and actions with
// what commanding them costs on the turn, their HP, and changing their option (Land, Skeletal).
// Spirit effects (the Conjure spells, Spiritual Weapon) scale their dice by the slot and roll
// free when they trigger; Create Undead raises its Ghouls, Ghasts, Wights or Mummies by the slot.
// When they go is utils/dnd5eSummonRules.ts, which the play engine calls. Pure; covered by
// tests/dnd5eSummons.test.ts.
import {
  DND5E_SUMMONS,
  DND5E_SUMMON_ABILITIES,
  FAMILIAR_FORMS,
  type Dnd5eSummonAction,
  type Dnd5eSummonAmount,
  type Dnd5eSummonAttack,
  type Dnd5eSummonDef,
  type Dnd5eSummonKind,
  summonDef,
  summonForSpell,
} from '~/data/dnd5e/summons'
import type { Dnd5eSpellDef } from '~/data/dnd5e/types'
import type { Dnd5eAbility, Dnd5eSheet, Dnd5eSummon, Dnd5eSummonLook } from '~/types/sheets'
import type { Dnd5eTarget } from '~/utils/dnd5eAttacks'
import {
  type D20Mode,
  type Dnd5eHero,
  costWhy,
  dnd5eHero,
  payCost,
  spendUses,
  useOnce,
  usedOnce,
  usesLeft,
} from '~/utils/dnd5ePlay'
import { slotsLeft, spellNumbers } from '~/utils/dnd5eSpells'
import {
  type Rng,
  abilityMod,
  parseDice,
  rollCheck,
  rollCheckTwice,
  rollDice,
  sign,
} from '~/utils/dice'

/** The class whose level a feature's companion counts, and the ability its spells use. */
const CLASS_ABILITY: Record<string, Dnd5eAbility> = {
  artificer: 'INT',
  ranger: 'WIS',
  warlock: 'CHA',
  wizard: 'INT',
  druid: 'WIS',
  cleric: 'WIS',
  paladin: 'CHA',
  sorcerer: 'CHA',
  bard: 'CHA',
}

/** Levels in one class (the engine's `classLevel`): a multiclass hero's, else the sheet's. */
export function classLevelOf(s: Dnd5eSheet, level: number, cls: string): number {
  return dnd5eHero(s, level).classLevel(cls)
}

interface Ctx {
  hero: Dnd5eHero
  ability: Dnd5eAbility
  classLevel: number
  spellLevel: number
  baseLevel: number
  hpMax: number
}

function contextFor(s: Dnd5eSheet, level: number, def: Dnd5eSummonDef, castLevel?: number): Ctx {
  const hero = dnd5eHero(s, level)
  if ('spell' in def.from) {
    const slug = def.from.spell
    const ref = s.spells?.find((r) => r.slug === slug)
    return {
      hero,
      ability: ref?.ability ?? s.castingStats?.ability ?? 'INT',
      classLevel: level,
      spellLevel: castLevel ?? def.from.level,
      baseLevel: def.from.level,
      hpMax: s.hpMax,
    }
  }
  const cls = def.from.cls
  return {
    hero,
    ability:
      s.castingClasses?.find((c) => c.classSlug === cls)?.ability ?? CLASS_ABILITY[cls] ?? 'INT',
    classLevel: classLevelOf(s, level, cls),
    spellLevel: 0,
    baseLevel: 0,
    hpMax: s.hpMax,
  }
}

function amount(a: Dnd5eSummonAmount | undefined, c: Ctx): number {
  if (!a) return 0
  const mod = a.mod ? c.hero.mod(a.mod === 'spell' ? c.ability : a.mod) : 0
  return (
    a.base +
    mod +
    (a.perLevel ?? 0) * c.classLevel +
    (a.perSpellLevel ?? 0) * c.spellLevel +
    (a.perUpcast ?? 0) * Math.max(0, c.spellLevel - c.baseLevel) +
    (a.pb ?? 0) * c.hero.pb +
    (a.heroHpMax ? c.hpMax : 0)
  )
}

/** An amount as the stat block says it, with the hero's numbers in ("1d8 + 2 + INT (+3)"). */
function amountText(a: Dnd5eSummonAmount | undefined, c: Ctx): string {
  const n = amount(a, c)
  return n ? sign(n) : ''
}

/** The stat block option chosen, or the first. */
export function kindOf(def: Dnd5eSummonDef, kind: string | undefined): Dnd5eSummonKind | undefined {
  return def.kinds?.find((k) => k.name === kind) ?? def.kinds?.[0]
}

/** The familiar forms this hero may pick (Pact of the Chain, Necromancy Spellbook add theirs). */
export function familiarForms(s: Dnd5eSheet, level: number): Dnd5eSummonKind[] {
  const hero = dnd5eHero(s, level)
  return (summonDef('find-familiar')?.kinds ?? []).filter(
    (k) => !k.needs || k.needs.split('|').some((n) => hero.option(n) || hero.has(n)),
  )
}

/** The options the hero may choose for this summon (all of them, but familiars by their needs). */
export function kindsFor(s: Dnd5eSheet, level: number, def: Dnd5eSummonDef): Dnd5eSummonKind[] {
  return def.id === 'find-familiar' ? familiarForms(s, level) : (def.kinds ?? [])
}

// --- What features add ------------------------------------------------------------------

/** Reanimated Companion modifications: how many it takes, and which the hero can pick. */
export function modificationsFor(
  s: Dnd5eSheet,
  level: number,
): { count: number; options: string[] } {
  const hero = dnd5eHero(s, level)
  const count = hero.has('Refined Reanimation')
    ? 3
    : hero.has('Macabre Modifications')
      ? 2
      : hero.has('Strange Modifications')
        ? 1
        : 0
  const options = [
    'Arcane Conduit',
    'Ferocity',
    ...(hero.has('Macabre Modifications') ? ['Bloated', 'Gaunt', 'Moist'] : []),
  ]
  return { count, options: count ? options : [] }
}

const MOD_TEXT: Record<string, string> = {
  'Arcane Conduit':
    'You can cast spells from its space (your senses); once a turn add INT to one damage roll of an Artificer Evocation or Necromancy spell while it’s within 120 ft.',
  Ferocity: 'Dreadful Swipe uses a d6.',
  Bloated:
    'It is Large; Dreadful Swipe pushes a Large or smaller target 10 ft, and Death Burst adds your INT.',
  Gaunt:
    'Speed and Climb Speed 45 ft (ceilings too); creatures you choose starting their turn within 10 ft make a WIS save or are Frightened until their next turn starts.',
  Moist:
    'A Swim Speed equal to its Speed, it slips through 1-inch gaps, and attackers that hit it from within 10 ft take Acid equal to your INT.',
}

/** Features that let a summon spell skip Concentration (it lasts 1 minute instead). */
const NO_CONCENTRATION: Record<string, string> = {
  'summon-fey': 'Fey Reinforcements',
  'summon-aberration': 'Create Thrall',
  'summon-dragon': 'Dragon Companion',
}

/** The feature that lets this summon skip Concentration, or ''. */
export function noConcentrationFeature(s: Dnd5eSheet, level: number, defId: string): string {
  const f = NO_CONCENTRATION[defId]
  return f && dnd5eHero(s, level).has(f) ? f : ''
}

interface Upgrades {
  notes: string[]
  /** How many times one command makes the attack (Bestial Fury: twice). */
  times?: number
  /** Damage every hit adds. */
  damage: { dice?: string; flat?: number; type?: string; label: string }[]
  actions: Dnd5eSummonAction[]
  cap?: number
  attackSwap?: boolean
  command?: 'bonus'
  speed?: string
  size?: string
  /** The attack die a modification changes (Ferocity's d6). */
  die?: string
}

function upgradesFor(s: Dnd5eSheet, level: number, def: Dnd5eSummonDef, m?: Dnd5eSummon): Upgrades {
  const hero = dnd5eHero(s, level)
  const u: Upgrades = { notes: [], damage: [], actions: [] }
  const wizard = classLevelOf(s, level, 'wizard')
  switch (def.id) {
    case 'steel-defender': {
      if (hero.has('Extra Attack')) u.attackSwap = true
      if (hero.has('Arcane Jolt'))
        u.actions.push({
          name: 'Arcane Jolt',
          text: 'Once a turn when it hits: extra Force damage to the target, or as much healing to a creature within 30 ft of it.',
          cost: 'trait',
          uses: { count: 0, recharge: 'long', resource: 'Arcane Jolt' },
          dice: hero.has('Improved Defender') ? '4d6' : '2d6',
          type: 'Force',
        })
      if (hero.has('Improved Defender'))
        u.notes.push(
          'Improved Defender: its Deflect Attack deals 1d4 + your INT Force to the attacker.',
        )
      break
    }
    case 'eldritch-cannon': {
      if (hero.has('Explosive Cannon')) {
        u.damage.push({ dice: '1d8', label: 'Firepower' })
        u.actions.push({
          name: 'Detonate',
          text: 'When it takes damage and you are within 60 ft: it explodes, and creatures within 20 ft make a DEX save (3d10 Force, half on a success).',
          cost: 'reaction',
          save: 'DEX',
          dice: '3d10',
          type: 'Force',
        })
      }
      if (hero.has('Fortified Position')) {
        u.cap = 2
        u.notes.push(
          'Fortified Position: two cannons at once, both fired with one Bonus Action; you and allies within 10 ft of one have Half Cover.',
        )
      }
      break
    }
    case 'reanimated-companion': {
      const mods = m?.picks?.mods ?? []
      if (mods.includes('Ferocity')) u.die = '1d6'
      if (mods.includes('Bloated')) u.size = 'Large'
      const walk = mods.includes('Gaunt') ? 45 : 30
      const moves = [
        `${walk} ft.`,
        ...(mods.includes('Gaunt') ? ['Climb 45 ft.'] : []),
        ...(mods.includes('Moist') ? [`Swim ${walk} ft.`] : []),
      ]
      if (moves.length > 1) u.speed = moves.join(', ')
      for (const x of mods) if (MOD_TEXT[x]) u.notes.push(`${x}: ${MOD_TEXT[x]}`)
      if (hero.has('Improved Reanimation'))
        u.notes.push(
          'Improved Reanimation: Death Burst deals 4d4, and its Necrotic damage ignores Resistance.',
        )
      if (hero.has('Refined Reanimation'))
        u.notes.push(
          'Life Transfer (Reaction, when you or it take damage): you gain HP equal to its HP, then it dies and bursts.',
        )
      break
    }
    case 'primal-companion': {
      if (hero.has('Exceptional Training'))
        u.notes.push(
          'Exceptional Training: commanded with your Bonus Action, it can also Dash, Disengage, Dodge or Help; its hits may deal Force instead.',
        )
      if (hero.has('Bestial Fury')) {
        u.times = 2
        u.notes.push(
          'Bestial Fury: Beast’s Strike twice per command; its first hit each turn on your Hunter’s Mark target adds that spell’s damage as Force.',
        )
      }
      if (hero.has('Share Spells'))
        u.notes.push('Share Spells: a spell you cast on yourself can also affect it within 30 ft.')
      break
    }
    case 'vestige': {
      if (hero.has('Vestige Power'))
        u.notes.push(
          'Vestige Power: Divine Power comes back on a Short Rest or Magical Cunning; you share its Resistance within 30 ft.',
        )
      if (hero.has('Vestige Recovery'))
        u.notes.push(
          'Vestige Recovery (Reaction + a Pact Magic slot, once a Long Rest): when it would drop to 0 HP it goes back to full and teleports 30 ft.',
        )
      if (hero.has('Semblance of Life'))
        u.notes.push(
          `Semblance of Life (Magic action, once a Long Rest): for 1 hour it takes the matching spirit's stat block from Summon Celestial, Fiend or Undead at level ${Math.min(9, Math.floor(classLevelOf(s, level, 'warlock') / 2))}, gaining that spirit's HP as temporary HP.`,
        )
      break
    }
    case 'animate-dead':
    case 'summon-undead': {
      if (hero.has('Undead Thralls')) {
        u.damage.push({
          flat: Math.max(1, hero.mod('INT')),
          type: 'Necrotic',
          label: 'Withering Strike',
        })
        u.notes.push(
          `Undead Thralls: it arrives with ${undeadFortitude(s, level)} more HP (Undead Fortitude), and its hits deal +${Math.max(1, hero.mod('INT'))} Necrotic within 60 ft of you.`,
        )
      }
      if (hero.has('Death’s Master'))
        u.notes.push(
          `Death’s Master: Bolster Undead (Bonus Action, once a Long Rest) gives it ${wizard} temporary HP; Extinguish Undead can burst it at 0 HP.`,
        )
      break
    }
    case 'find-familiar': {
      if (hero.option('pact-of-the-chain') || hero.has('Necromancy Spellbook')) u.attackSwap = true
      if (hero.option('investment-of-the-chain-master')) {
        u.command = 'bonus'
        u.speed = 'Fly or Swim 40 ft.'
        u.notes.push(
          'Investment of the Chain Master: a Bonus Action commands it to Attack; its Bludgeoning, Piercing or Slashing may be Necrotic or Radiant; its saves use your DC; your Reaction can give it Resistance to a hit.',
        )
      }
      if (hero.feat('familiar-friend'))
        u.notes.push(`Fortified Familiar: ${2 * level} more HP when summoned.`)
      if (hero.has('Wild Companion'))
        u.notes.push(
          'Wild Companion: called with Wild Shape or a slot, it is Fey and leaves at your Long Rest.',
        )
      break
    }
  }
  if ('spell' in def.from && hero.has('Durable Summons'))
    u.notes.push(
      `Durable Summons: from a Conjuration spell cast with a slot it arrives with ${2 * wizard} temporary HP, resisting all but Force, Necrotic, Psychic and Radiant while they last.`,
    )
  return u
}

/** Undead Fortitude's extra HP (INT + half the Wizard level). */
function undeadFortitude(s: Dnd5eSheet, level: number): number {
  return dnd5eHero(s, level).mod('INT') + Math.floor(classLevelOf(s, level, 'wizard') / 2)
}

// --- The stat card ----------------------------------------------------------------------

export interface Dnd5eSummonAttackView {
  key: string
  name: string
  /** "Melee, reach 5 ft." / "DEX save, 15-ft Cone". */
  how: string
  /** The attack bonus; null for a save. */
  bonus: number | null
  dc?: number
  save?: Dnd5eAbility
  /** "1d8 + 5 Force", with the upgrades' damage. */
  damage: string
  /** How many one command makes. */
  times: number
  onHit?: string
  attack: Dnd5eSummonAttack
}

export interface Dnd5eSummonActionView {
  key: string
  name: string
  text: string
  cost: Dnd5eSummonAction['cost']
  max?: number
  left?: number
  /** Its roll: healing, temporary HP or damage, worked out ("2d8 + 3"). */
  roll?: string
  dc?: number
  action: Dnd5eSummonAction
}

export interface Dnd5eSummonView {
  summon: Dnd5eSummon
  def: Dnd5eSummonDef
  kind?: Dnd5eSummonKind
  /** "Medium Construct". */
  line: string
  speed: string
  saves: { ability: Dnd5eAbility; bonus: number }[]
  defenses: string[]
  traits: { name: string; text: string }[]
  attacks: Dnd5eSummonAttackView[]
  actions: Dnd5eSummonActionView[]
  notes: string[]
  /** How it acts and what commanding it costs, in a line. */
  acts: string
  ends: string
  revive?: string
  command: Dnd5eSummonDef['command']
  attackSwap: boolean
  down: boolean
  /** Its Multiattack routines: "2 × Bite", with the attack keys one command rolls. */
  multiattacks: { label: string; keys: string[] }[]
  /** The spell lets it affect a creature only once per turn; `usedThisTurn` once it has. */
  oncePerTurn: boolean
  usedThisTurn: boolean
}

const ACTS: Record<Dnd5eSummonDef['acts'], string> = {
  'your-turn': 'Acts on your turn; it only Dodges unless you command it with a Bonus Action.',
  'after-you': 'Takes its turn right after yours and follows your orders (no action needed).',
  'own-turn': 'Rolls its own Initiative and acts on its own turn.',
  object: 'Acts only when you activate it.',
  mount: 'Shares your Initiative; ridden, it moves as your controlled mount.',
}

const SPIRIT_COMMAND: Record<Dnd5eSummonDef['command'], string> = {
  bonus: 'Its attack on your later turns takes your Bonus Action.',
  action: 'On your later turns it acts when you take the Magic action.',
  free: 'Roll it whenever it triggers; it costs you nothing.',
  none: '',
}

function attackHow(a: Dnd5eSummonAttack): string {
  if (a.kind === 'save')
    return `${a.save ? `${a.save} save` : 'No roll'}${a.range ? `, ${a.range}` : ''}`
  const reach = a.reach ? `reach ${a.reach} ft.` : ''
  const range = a.range ? `range ${a.range}` : ''
  const label =
    a.kind === 'melee or ranged' ? 'Melee or ranged' : a.kind === 'melee' ? 'Melee' : 'Ranged'
  return `${label}, ${[reach, a.kind === 'melee' ? '' : range].filter(Boolean).join(' or ')}`
}

function attackType(
  a: Dnd5eSummonAttack,
  kind: Dnd5eSummonKind | undefined,
  m?: Pick<Dnd5eSummon, 'picks'>,
): string {
  const picked = m?.picks?.damage?.[0]
  if (picked && a.type.includes(picked)) return picked
  return a.type === 'kind' ? (kind?.damageType ?? 'Force') : a.type
}

/** Dice with `upcastDice` added for each spell level above the spell's own. */
function scaled(base: string, upcastDice: string | undefined, c: Ctx): string {
  const d = parseDice(base)
  const up = upcastDice ? parseDice(upcastDice) : null
  const extra = up ? up.count * Math.max(0, c.spellLevel - c.baseLevel) : 0
  if (!d) return base
  return `${d.count + (up && up.sides === d.sides ? extra : 0)}d${d.sides}${up && up.sides !== d.sides && extra ? ` + ${extra}d${up.sides}` : ''}`
}

/** The attack's dice at this cast: its die (or a modification's), plus upcast dice. */
function attackDice(a: Dnd5eSummonAttack, c: Ctx, u: Upgrades): string {
  return scaled(u.die && a.name === 'Dreadful Swipe' ? u.die : a.dice, a.upcastDice, c)
}

/** The stat card for a summon out now. */
export function summonView(s: Dnd5eSheet, level: number, m: Dnd5eSummon): Dnd5eSummonView | null {
  const def = summonDef(m.def)
  if (!def) return null
  const kind = kindOf(def, m.kind)
  const c = contextFor(s, level, def, m.level)
  const u = upgradesFor(s, level, def, m)
  const nums = spellNumbers(s, level, { ability: c.ability })
  const scores = kind?.abilities ?? def.abilities
  const checks =
    def.checks === 'PB'
      ? c.hero.pb
      : def.checks === 'spellLevel'
        ? c.spellLevel
        : def.checks === 'halfSpellLevel'
          ? Math.floor(c.spellLevel / 2)
          : 0
  const saves = scores
    ? DND5E_SUMMON_ABILITIES.map((ability, i) => ({
        ability,
        bonus: abilityMod(scores[i] ?? 10) + checks,
      }))
    : []
  const familiar =
    def.id === 'find-familiar' ? FAMILIAR_FORMS.find((f) => f.name === kind?.name) : undefined
  const attacks: Dnd5eSummonAttack[] = familiar?.attack
    ? [
        {
          name: familiar.attack.name,
          kind: 'melee',
          bonus: familiar.attack.bonus,
          reach: 5,
          dice: familiar.attack.dice,
          type: familiar.attack.type,
        },
      ]
    : def.attacks.filter((a) => !a.kinds || (kind && a.kinds.includes(kind.name)))
  const times = (a: Dnd5eSummonAttack) =>
    a.multi ? Math.max(1, Math.floor(c.spellLevel / 2)) : (u.times ?? 1)
  const attackViews = attacks.map((a, i): Dnd5eSummonAttackView => {
    const dice = attackDice(a, c, u)
    const flat = amount(a.plus, c)
    const type = attackType(a, kind, m)
    const adds = [
      ...(a.extra ? [`${a.extra.dice} ${a.extra.type}`] : []),
      ...u.damage.map((d) => `${d.dice ?? d.flat} ${d.type ?? type}`.trim()),
    ]
    return {
      key: `${i}:${a.name}`,
      name: a.name,
      how: attackHow(a),
      bonus: a.kind === 'save' ? null : a.bonus === 'spell' ? nums.attack : (a.bonus ?? 0),
      ...(a.kind === 'save' ? { dc: a.dc ?? nums.dc } : {}),
      ...(a.save ? { save: a.save } : {}),
      damage: `${dice}${flat ? ` ${sign(flat).replace(/^([+-])/, '$1 ')}` : ''} ${type}${adds.length ? ` + ${adds.join(' + ')}` : ''}`,
      times: a.kind === 'save' ? 1 : times(a),
      ...(a.onHit ? { onHit: a.onHit } : {}),
      attack: a,
    }
  })
  const actions = [...(def.actions ?? []), ...u.actions]
    .filter((a) => !a.kinds || (kind && a.kinds.includes(kind.name)))
    .map((a, i): Dnd5eSummonActionView => {
      const res = a.uses?.resource
      const max = res ? (s.resources?.find((r) => r.name === res)?.max ?? 0) : a.uses?.count
      const left = res
        ? usesLeft(s, res)
        : a.uses
          ? Math.max(0, a.uses.count - (m.used?.[a.name] ?? 0))
          : undefined
      const amt = a.heal ?? a.temp
      const roll = amt
        ? `${scaled(amt.dice, a.upcastDice, c)}${amountText(amt.plus, c) ? ` ${amountText(amt.plus, c).replace(/^([+-])/, '$1 ')}` : ''}`
        : a.dice
          ? `${scaled(a.dice, a.upcastDice, c)}${a.type ? ` ${a.type}` : ''}`
          : undefined
      return {
        key: `${i}:${a.name}`,
        name: a.name,
        text: a.text,
        cost: a.cost,
        ...(max !== undefined && a.uses ? { max, left: left ?? 0 } : {}),
        ...(roll ? { roll } : {}),
        ...(a.save ? { dc: nums.dc } : {}),
        action: a,
      }
    })
  const resist = [...(def.resist ?? []), ...(kind?.resist ?? [])]
  const immune = [...(def.immune ?? []), ...(kind?.immune ?? [])]
  const defenses = [
    ...(resist.length ? [`Resists ${resist.join(', ')}`] : []),
    ...(immune.length ? [`Immune to ${immune.join(', ')}`] : []),
    ...(kind?.vulnerable?.length ? [`Vulnerable to ${kind.vulnerable.join(', ')}`] : []),
    ...(def.conditionImmune?.length ? [`Can’t be ${def.conditionImmune.join(', ')}`] : []),
  ]
  const size = u.size ?? kind?.size ?? def.size
  const type = kind?.type ?? def.type
  const command = u.command ?? def.command
  return {
    summon: m,
    def,
    ...(kind ? { kind } : {}),
    line: def.area ?? `${size} ${type}`,
    speed:
      def.id === 'reanimated-companion' && u.speed
        ? u.speed
        : [kind?.speed ?? def.speed, def.id === 'find-familiar' ? u.speed : '']
            .filter(Boolean)
            .join(', '),
    saves,
    defenses,
    traits: (def.traits ?? []).filter((t) => !t.kinds || (kind && t.kinds.includes(kind.name))),
    attacks: attackViews,
    actions,
    notes: u.notes,
    acts: def.spirit
      ? `A spell effect, not a creature: no HP or AC, and it takes no turns. ${SPIRIT_COMMAND[command]}`
      : command === 'bonus' && def.acts !== 'your-turn'
        ? `${ACTS[def.acts]} Commanding it takes your Bonus Action.`
        : ACTS[def.acts],
    ends: m.noConcentration
      ? 'Lasts 1 minute (cast without Concentration), or until it drops to 0 HP.'
      : def.ends.text,
    ...(def.revive ? { revive: def.revive } : {}),
    command,
    attackSwap: !!(def.attackSwap || u.attackSwap),
    down: m.hpMax > 0 && m.hp <= 0,
    multiattacks: (def.multiattack ?? [])
      .filter((r) => !r.kinds || (kind && r.kinds.includes(kind.name)))
      .map((r) => ({
        label: [...new Set(r.attacks)]
          .map((n) => `${r.attacks.filter((x) => x === n).length} × ${n}`)
          .join(' + '),
        keys: r.attacks.map((n) => attackViews.find((a) => a.name === n)?.key ?? ''),
      }))
      .filter((r) => r.keys.every(Boolean)),
    oncePerTurn: attacks.some((a) => /only once per turn/i.test(a.onHit ?? '')),
    usedThisTurn: usedOnce(s, `summon:${m.id}`),
  }
}

// --- What the hero can make ---------------------------------------------------------------

/** The companions the hero's features make (Steel Defender, Primal Companion…). */
export function featureSummons(s: Dnd5eSheet, level: number): Dnd5eSummonDef[] {
  const hero = dnd5eHero(s, level)
  return DND5E_SUMMONS.filter((d) => 'feature' in d.from && hero.has(d.from.feature))
}

/** The summons the hero's spells call, by the spell's slug. */
export function spellSummons(s: Dnd5eSheet): Dnd5eSummonDef[] {
  const slugs = new Set((s.spells ?? []).map((r) => r.slug))
  return DND5E_SUMMONS.filter((d) => 'spell' in d.from && slugs.has(d.from.spell))
}

/** How many of this kind the hero may have out. */
export function summonCap(s: Dnd5eSheet, level: number, def: Dnd5eSummonDef): number {
  return upgradesFor(s, level, def).cap ?? def.cap ?? 1
}

/** The look the player gave a kind of summon. */
const lookOf = (s: Dnd5eSheet, defId: string): Dnd5eSummonLook => s.summonLooks?.[defId] ?? {}

/** A summon's name: the player's, else the stat block's (with its option where it tells them apart). */
export function summonBaseName(s: Dnd5eSheet, def: Dnd5eSummonDef, kind?: string): string {
  const look = lookOf(s, def.id)
  if (look.name) return look.name
  if (def.id === 'primal-companion' && kind) return kind
  if (def.id === 'find-familiar' && kind) return `${kind} familiar`
  if ((def.id === 'animate-dead' || def.id === 'create-undead') && kind) return kind
  return kind && def.kinds && def.id !== 'eldritch-cannon' ? `${def.name} (${kind})` : def.name
}

let counter = 0
const newId = () => `${Date.now().toString(36)}${(counter++).toString(36)}`

/** A summon of `def` at the hero's numbers now (it isn't added). */
export function makeSummon(
  s: Dnd5eSheet,
  level: number,
  def: Dnd5eSummonDef,
  o: {
    kind?: string
    castLevel?: number
    concentration?: string
    temp?: number
    hpBonus?: number
  } = {},
): Dnd5eSummon {
  const kinds = kindsFor(s, level, def)
  const kind = kinds.find((k) => k.name === o.kind) ?? kinds[0]
  const c = contextFor(s, level, def, o.castLevel)
  const ac = amount({ ...def.ac, ...kind?.ac }, c)
  const hpMax = Math.max(0, amount({ ...def.hp, ...kind?.hp }, c) + (o.hpBonus ?? 0))
  const look = lookOf(s, def.id)
  return {
    id: newId(),
    def: def.id,
    name: summonBaseName(s, def, kind?.name),
    ...(kind ? { kind: kind.name } : {}),
    hp: hpMax,
    hpMax,
    ...(o.temp ? { tempHp: o.temp } : {}),
    ac,
    ...('spell' in def.from ? { level: c.spellLevel } : {}),
    ...(o.concentration ? { concentration: o.concentration } : {}),
    combatant: def.combatant,
    ...(look.portrait ? { portrait: look.portrait } : {}),
    ...(look.beast ? { beast: look.beast } : {}),
  }
}

/** Numbers each one of a group takes (Zombie 2): the first keeps the plain name. */
function numbered(list: Dnd5eSummon[]): Dnd5eSummon[] {
  const seen = new Map<string, number>()
  return list.map((m) => {
    const n = (seen.get(m.name.replace(/ \d+$/, '')) ?? 0) + 1
    const base = m.name.replace(/ \d+$/, '')
    seen.set(base, n)
    return n > 1 ? { ...m, name: `${base} ${n}` } : m
  })
}

/** Adds summons, dropping the oldest of the kind past its cap. Returns the line to say. */
function addAll(s: Dnd5eSheet, level: number, def: Dnd5eSummonDef, list: Dnd5eSummon[]): string {
  const cap = summonCap(s, level, def)
  const mine = (s.summons ?? []).filter((m) => m.def === def.id)
  const keep = Math.max(0, cap - list.length)
  const dropped = mine.slice(0, Math.max(0, mine.length - keep))
  const others = (s.summons ?? []).filter((m) => !dropped.includes(m))
  const next = [
    ...others.filter((m) => m.def !== def.id),
    ...numbered([...others.filter((m) => m.def === def.id), ...list]),
  ]
  s.summons = next
  const what =
    list.length > 1 ? `${list.length} × ${list[0]!.name.replace(/ \d+$/, '')}` : list[0]!.name
  if (def.spirit) return `${what} appears.`
  const temp = list[0]?.tempHp ? ` with ${list[0].tempHp} temporary HP` : ''
  return `${what} ${list.length > 1 ? 'arrive' : 'arrives'} (AC ${list[0]!.ac}${list[0]!.hpMax ? `, ${list[0]!.hpMax} HP` : ''})${temp}${dropped.length ? `; ${dropped.map((d) => d.name).join(', ')} gone` : ''}.`
}

/** How many Animate Dead raises at this cast (two more per level above 3; Undead Thralls adds one level). */
export function animateDeadCount(s: Dnd5eSheet, level: number, castLevel: number): number {
  const thralls = dnd5eHero(s, level).has('Undead Thralls') ? 1 : 0
  return 1 + 2 * Math.max(0, castLevel + thralls - 3)
}

const CREATE_UNDEAD: Record<string, Record<number, number>> = {
  Ghoul: { 6: 3, 7: 4, 8: 5, 9: 6 },
  Ghast: { 8: 2, 9: 3 },
  Wight: { 8: 2, 9: 3 },
  Mummy: { 9: 2 },
}

/** How many of this undead Create Undead raises (or reasserts) with this slot; 0 when the slot is too low. */
export function createUndeadCount(kind: string, castLevel: number): number {
  return CREATE_UNDEAD[kind]?.[Math.min(9, castLevel)] ?? 0
}

/** Animate Objects: how many of a size the spellcasting modifier allows (Large counts 2, Huge 3). */
export function animatedObjectCount(
  s: Dnd5eSheet,
  level: number,
  size: string | undefined,
): number {
  const def = summonDef('animate-objects')!
  const mod = contextFor(s, level, def).hero.mod(contextFor(s, level, def).ability)
  const per = size === 'Huge' ? 3 : size === 'Large' ? 2 : 1
  return Math.max(1, Math.floor(Math.max(1, mod) / per))
}

/**
 * After a spell is cast (useDnd5eCasting): a summoning spell calls its creature at the cast's
 * level with the option picked last (`summonPicks`), held by the spell's Concentration.
 * Re-casting replaces the last one (Animate Dead adds to them). Durable Summons and Undead
 * Thralls' extra HP come with it. Returns the line to say, or '' for other spells.
 */
export function summonFromSpell(
  s: Dnd5eSheet,
  level: number,
  spell: Pick<Dnd5eSpellDef, 'slug' | 'school' | 'concentration'>,
  castLevel: number,
  o: { slot?: boolean } = {},
): string {
  const def = summonForSpell(spell.slug)
  if (!def) return ''
  const hero = dnd5eHero(s, level)
  const picked = s.summonPicks?.[def.id]
  const tooLow =
    def.id === 'create-undead' && picked && !createUndeadCount(picked, castLevel) ? picked : ''
  const kind = tooLow ? 'Ghoul' : picked
  const temp =
    o.slot && spell.school === 'Conjuration' && hero.has('Durable Summons')
      ? 2 * classLevelOf(s, level, 'wizard')
      : 0
  const hpBonus =
    (spell.school === 'Necromancy' && def.type === 'Undead' && hero.has('Undead Thralls')
      ? undeadFortitude(s, level)
      : 0) + (def.id === 'find-familiar' && hero.feat('familiar-friend') ? 2 * level : 0)
  const one = () =>
    makeSummon(s, level, def, {
      ...(kind ? { kind } : {}),
      castLevel,
      ...(spell.concentration ? { concentration: spell.slug } : {}),
      ...(temp ? { temp } : {}),
      ...(hpBonus ? { hpBonus } : {}),
    })
  const first = one()
  const count =
    def.id === 'animate-dead'
      ? animateDeadCount(s, level, castLevel)
      : def.id === 'create-undead'
        ? createUndeadCount(first.kind ?? 'Ghoul', castLevel)
        : def.id === 'animate-objects'
          ? animatedObjectCount(s, level, kindOf(def, first.kind)?.size)
          : 1
  if (def.id !== 'animate-dead' && def.id !== 'create-undead')
    s.summons = (s.summons ?? []).filter((m) => m.def !== def.id)
  const list = [first, ...Array.from({ length: count - 1 }, one)]
  const low = tooLow ? `${tooLow}s need a higher slot. ` : ''
  return low + addAll(s, level, def, list)
}

/** Why the hero can't make this feature's companion now, or ''. */
export function makeWhy(
  s: Dnd5eSheet,
  level: number,
  def: Dnd5eSummonDef,
  how: 'use' | 'slot',
): string {
  const make = def.make ?? { cost: 'free' as const }
  const full = (s.summons ?? []).filter((m) => m.def === def.id).length >= summonCap(s, level, def)
  if (full && make.cost === 'magic') return 'At the max'
  const turn = make.cost === 'magic' ? costWhy(s, 'magic') : ''
  if (turn) return turn
  if (how === 'slot') return slotsLeft(s).some((n) => n > 0) ? '' : 'No spell slot left'
  if (make.resource && usesLeft(s, make.resource) < 1) return 'None left'
  return ''
}

function spendSlot(s: Dnd5eSheet, slotLevel: number) {
  const used = [...(s.slotsUsed ?? [])]
  while (used.length < 9) used.push(0)
  used[slotLevel - 1] = (used[slotLevel - 1] ?? 0) + 1
  s.slotsUsed = used
}

/** Spends the lowest spell slot left; returns its level (0 when none). */
export function spendLowestSlot(s: Dnd5eSheet): number {
  const i = slotsLeft(s).findIndex((n) => n > 0)
  if (i < 0) return 0
  spendSlot(s, i + 1)
  return i + 1
}

/**
 * The slot Create Undead takes to reassert control over the undead of this kind out: the lowest
 * (6th or higher) whose count covers them all, else the highest left that covers some; 0 when none.
 */
export function reassertSlot(s: Dnd5eSheet, kind: string): number {
  const out = (s.summons ?? []).filter((m) => m.def === 'create-undead' && m.kind === kind).length
  const left = slotsLeft(s)
  const usable = [6, 7, 8, 9].filter((l) => (left[l - 1] ?? 0) > 0 && createUndeadCount(kind, l))
  return usable.find((l) => createUndeadCount(kind, l) >= out) ?? usable.at(-1) ?? 0
}

/** Casts Create Undead on the undead of this kind out (reassertSlot): they obey for another 24 hours. */
export function reassertUndead(s: Dnd5eSheet, kind: string): string {
  const slot = reassertSlot(s, kind)
  if (!slot) return `Reassert control: no spell slot left that controls ${kind}s.`
  spendSlot(s, slot)
  const out = (s.summons ?? []).filter((m) => m.def === 'create-undead' && m.kind === kind).length
  const n = Math.min(out, createUndeadCount(kind, slot))
  return `Create Undead (level ${slot} slot): ${n === out ? `your ${kind}s obey` : `${n} of your ${out} ${kind}s obey`} you for another 24 hours.`
}

/**
 * Makes a feature's companion: the Magic action and its use (or a spell slot) when the feature
 * asks for them, with the option picked (`summonPicks`, else the builder's pick: Land, Fiend).
 * One that is already out is replaced (a new Steel Defender after a Long Rest).
 */
export function summonFromFeature(
  s: Dnd5eSheet,
  level: number,
  def: Dnd5eSummonDef,
  how: 'use' | 'slot' = 'use',
): string {
  const why = makeWhy(s, level, def, how)
  if (why) return `${def.name}: ${why}.`
  const make = def.make ?? { cost: 'free' as const }
  if (make.cost === 'magic') payCost(s, level, 'magic')
  let spent = ''
  if (how === 'slot') spent = `a level ${spendLowestSlot(s)} spell slot`
  else if (make.resource) {
    spendUses(s, make.resource)
    spent = make.resource
  }
  const kind = s.summonPicks?.[def.id] ?? builtKind(s, def)
  const m = makeSummon(s, level, def, kind ? { kind } : {})
  const damage = builtDamage(s, def)
  if (damage) m.picks = { damage: [damage] }
  if (def.id === 'reanimated-companion') {
    const mods = modificationsFor(s, level)
    const was = s.summonPicks?.['reanimated-companion:mods']?.split('|').filter(Boolean) ?? []
    if (mods.count)
      m.picks = { mods: was.filter((x) => mods.options.includes(x)).slice(0, mods.count) }
  }
  const line = addAll(s, level, def, [m])
  return spent ? line.replace(/\.$/, ` (${spent}).`) : line
}

/** The option the builder recorded for a feature companion (Beast of the Land, Fiend). */
function builtKind(s: Dnd5eSheet, def: Dnd5eSummonDef): string | undefined {
  if (!('feature' in def.from)) return undefined
  const slug = def.from.feature.toLowerCase().replace(/[’']/g, '').replace(/\s+/g, '-')
  const hit = Object.entries(s.choices ?? {}).find(([k]) => k.endsWith(`:${slug}:0`))
  return hit?.[1][0]
}

/** The damage type the builder recorded for a Beast of the Land or Sea. */
function builtDamage(s: Dnd5eSheet, def: Dnd5eSummonDef): string | undefined {
  if (def.id !== 'primal-companion') return undefined
  return Object.entries(s.choices ?? {}).find(([k]) =>
    /primal-companion:0>beast-of-the-/.test(k),
  )?.[1][0]
}

// --- Commanding it ---------------------------------------------------------------------------

/** Why it can't make this attack now, or '' (`swap`: in place of one of your own attacks). */
export function attackWhy(s: Dnd5eSheet, level: number, v: Dnd5eSummonView, swap = false): string {
  if (v.down) return 'Down'
  if (swap) return v.attackSwap ? costWhy(s, 'attack') : 'Can’t'
  if (v.command === 'none') return v.attackSwap ? 'Use one of your attacks' : 'Can’t attack'
  if (!s.inEncounter) return ''
  if (v.command === 'free' && v.def.spirit) return ''
  if (v.command === 'action') {
    if (usedOnce(s, `summon:${v.summon.id}`)) return 'Acted this turn'
    return costWhy(s, 'magic')
  }
  if (v.command === 'free') {
    if (v.summon.acted === (s.turn?.round ?? 0)) return 'Acted this round'
    return ''
  }
  if (usedOnce(s, `summon:${v.summon.id}`)) return 'Acted this turn'
  if (usedOnce(s, `command:${v.def.id}`)) return ''
  return costWhy(s, 'bonus')
}

/** Pays what this command takes: a Bonus Action (one covers every summon of the kind), your Magic action, one of your attacks, or nothing. */
function payCommand(s: Dnd5eSheet, level: number, v: Dnd5eSummonView, swap: boolean) {
  if (swap) return void payCost(s, level, 'attack')
  if (!s.inEncounter) return
  if (v.command === 'free' && v.def.spirit) return
  if (v.command === 'action') {
    payCost(s, level, 'magic')
    return void useOnce(s, `summon:${v.summon.id}`)
  }
  if (v.command === 'free') {
    v.summon.acted = s.turn?.round ?? 0
    return
  }
  if (!usedOnce(s, `command:${v.def.id}`)) payCost(s, level, 'bonus')
  useOnce(s, `command:${v.def.id}`)
  useOnce(s, `summon:${v.summon.id}`)
}

function rollAmount(dice: string, crit: boolean, rng?: Rng): { total: number; text: string } {
  const parts = dice
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean)
  let total = 0
  const text: string[] = []
  for (const p of parts) {
    const d = parseDice(p)
    if (d && /d/.test(p)) {
      const r = rollDice({ ...d, count: d.count * (crit ? 2 : 1) }, rng)
      total += r.total
      text.push(`${d.count * (crit ? 2 : 1)}d${d.sides} ${r.rolls.join('+')}`)
    } else {
      const n = Number(p)
      if (Number.isFinite(n)) {
        total += n
        text.push(String(n))
      }
    }
  }
  return { total, text: text.join(' + ') }
}

const againstTarget = (n: number, t: Dnd5eTarget | undefined) =>
  !t ? n : t.immune ? 0 : (t.resist ? Math.floor(n / 2) : n) * (t.vulnerable ? 2 : 1)

export interface Dnd5eSummonRoll {
  line: string
  damage: number | null
  hits: number
}

/**
 * Commands a summon to attack: pays the command (or one of your attacks with `swap`), then
 * rolls each attack the command makes (Multiattack's half the spell's level, Bestial Fury's
 * two) against the Target row's AC, a natural 20 doubling the dice; a save attack rolls its
 * damage once with your spell save DC.
 */
export function summonAttack(
  s: Dnd5eSheet,
  level: number,
  id: string,
  key: string,
  o: { swap?: boolean; target?: Dnd5eTarget; mode?: D20Mode; rng?: Rng; paid?: boolean } = {},
): Dnd5eSummonRoll {
  const m = s.summons?.find((x) => x.id === id)
  const v = m ? summonView(s, level, m) : null
  const a = v?.attacks.find((x) => x.key === key)
  if (!m || !v || !a) return { line: 'It’s gone.', damage: null, hits: 0 }
  if (!o.paid) {
    const why = attackWhy(s, level, v, !!o.swap)
    if (why) return { line: `${m.name}: ${why}.`, damage: null, hits: 0 }
    payCommand(s, level, v, !!o.swap)
  }
  if (v.oncePerTurn) useOnce(s, `summon:${m.id}`)
  const u = upgradesFor(s, level, v.def, m)
  const c = contextFor(s, level, v.def, m.level)
  const dice = attackDice(a.attack, c, u)
  const flat = amount(a.attack.plus, c)
  const type = attackType(a.attack, v.kind, m)
  const head = `${m.name}: ${a.name}${o.swap ? ' (one of your attacks)' : ''}`
  if (a.bonus === null) {
    const r = rollAmount(dice, false, o.rng)
    const extra = u.damage.filter((d) => d.dice).map((d) => rollAmount(d.dice!, false, o.rng))
    const total = Math.max(0, r.total + flat + extra.reduce((n, x) => n + x.total, 0))
    return {
      line: `${head}: DC ${a.dc} ${a.save ?? ''} save, ${total} ${type} on a failure${a.attack.onHit?.startsWith('Half') ? `, ${Math.floor(total / 2)} on a success` : ''} (${[r.text, ...extra.map((x) => x.text)].join(' + ')}${flat ? ` ${sign(flat)}` : ''}).`,
      damage: total,
      hits: 0,
    }
  }
  const lines: string[] = []
  let damage = 0
  let hits = 0
  const times = o.swap && v.def.id !== 'primal-companion' ? 1 : a.times
  for (let i = 0; i < times; i++) {
    const mode = o.mode ?? 'normal'
    const roll =
      mode === 'normal'
        ? rollCheck(a.bonus, o.rng)
        : rollCheckTwice(a.bonus, mode === 'adv' ? 'higher' : 'lower', o.rng)
    const ac = o.target?.ac ?? null
    const crit = roll.natural === 20
    const hit = roll.natural === 1 ? false : crit ? true : ac === null ? null : roll.total >= ac
    const label = times > 1 ? `${i + 1}: ` : ''
    const to = `${roll.total} to hit${ac !== null ? ` vs AC ${ac}` : ''} (${roll.d20} ${sign(a.bonus)})`
    if (hit === false) {
      lines.push(`${label}${to} · miss`)
      continue
    }
    hits++
    const main = rollAmount(dice, crit, o.rng)
    let n = againstTarget(Math.max(0, main.total + flat), o.target)
    const parts = [`${main.text}${flat ? ` ${sign(flat)}` : ''} ${type}`]
    for (const e of [
      ...(a.attack.extra
        ? [{ dice: a.attack.extra.dice, type: a.attack.extra.type, label: '' }]
        : []),
      ...u.damage,
    ]) {
      const x =
        'dice' in e && e.dice
          ? rollAmount(e.dice, crit, o.rng)
          : { total: 'flat' in e ? (e.flat ?? 0) : 0, text: String('flat' in e ? e.flat : '') }
      n += againstTarget(x.total, o.target)
      parts.push(`${x.text} ${e.type ?? type}${e.label ? ` (${e.label})` : ''}`)
    }
    damage += n
    lines.push(
      `${label}${to} · ${crit ? 'Critical Hit! ' : hit ? '' : 'if it hits, '}${n} damage (${parts.join(' + ')})${a.onHit ? `. ${a.onHit}` : ''}`,
    )
  }
  return { line: `${head}: ${lines.join('; ')}.`, damage, hits }
}

/**
 * Commands a Multiattack: pays the command once, then rolls each attack of the routine on its
 * own (summonAttack), each with its own result.
 */
export function summonMultiattack(
  s: Dnd5eSheet,
  level: number,
  id: string,
  keys: string[],
  o: { target?: Dnd5eTarget; mode?: D20Mode; rng?: Rng } = {},
): Dnd5eSummonRoll {
  const m = s.summons?.find((x) => x.id === id)
  const v = m ? summonView(s, level, m) : null
  if (!m || !v) return { line: 'It’s gone.', damage: null, hits: 0 }
  const why = attackWhy(s, level, v)
  if (why) return { line: `${m.name}: ${why}.`, damage: null, hits: 0 }
  payCommand(s, level, v, false)
  const rolls = keys.map((key) => summonAttack(s, level, id, key, { ...o, paid: true }))
  return {
    line: `${m.name} uses Multiattack. ${rolls.map((r) => r.line).join(' ')}`,
    damage: rolls.reduce((n, r) => n + (r.damage ?? 0), 0),
    hits: rolls.reduce((n, r) => n + r.hits, 0),
  }
}

/**
 * Uses one of its other actions: spends its use (its own, or the hero's resource), pays the
 * command for an action of a companion that waits for one, and rolls its healing, temporary HP or
 * damage. Repair heals the creature itself; Protector gives the cannon its temporary HP.
 */
export function summonAct(
  s: Dnd5eSheet,
  level: number,
  id: string,
  key: string,
  rng?: Rng,
): string {
  const m = s.summons?.find((x) => x.id === id)
  const v = m ? summonView(s, level, m) : null
  const a = v?.actions.find((x) => x.key === key)
  if (!m || !v || !a) return 'It’s gone.'
  if (v.down) return `${m.name}: Down.`
  if (a.left !== undefined && a.left < 1) return `${m.name}: ${a.name}: none left.`
  const commanded = a.cost === 'action' && (v.command === 'bonus' || v.def.acts === 'your-turn')
  if (commanded) {
    const why = attackWhy(s, level, v)
    if (why) return `${m.name}: ${why}.`
    payCommand(s, level, v, false)
  } else if (a.cost === 'bonus' && v.def.acts === 'object') {
    const why = attackWhy(s, level, v)
    if (why) return `${m.name}: ${why}.`
    payCommand(s, level, v, false)
  }
  const res = a.action.uses?.resource
  if (res) spendUses(s, res)
  else if (a.action.uses) m.used = { ...m.used, [a.name]: (m.used?.[a.name] ?? 0) + 1 }
  const c = contextFor(s, level, v.def, m.level)
  const u = upgradesFor(s, level, v.def, m)
  const amt = a.action.heal ?? a.action.temp
  if (amt) {
    const r = rollAmount(scaled(amt.dice, a.action.upcastDice, c), false, rng)
    const plus = amount(amt.plus, c)
    const fire = a.action.temp && u.damage.find((d) => d.label === 'Firepower')
    const more = fire ? rollAmount(fire.dice!, false, rng) : null
    const total = Math.max(
      1,
      r.total + (a.action.temp ? Math.max(1, plus) : plus) + (more?.total ?? 0),
    )
    const text = `${r.text}${plus ? ` ${sign(a.action.temp ? Math.max(1, plus) : plus)}` : ''}${more ? ` + ${more.text}` : ''}`
    if (a.action.heal && a.name === 'Repair') {
      const before = m.hp
      m.hp = Math.min(m.hpMax, m.hp + total)
      return `${m.name}: Repair heals ${m.hp - before} (${text}); ${m.hp}/${m.hpMax} HP.`
    }
    if (a.action.temp && v.def.spirit)
      return `${m.name}: ${a.name}: ${total} temporary HP (${text}).`
    if (a.action.temp) {
      m.tempHp = Math.max(m.tempHp ?? 0, total)
      return `${m.name}: ${a.name}: ${total} temporary HP to it and the creatures you choose within 10 ft (${text}).`
    }
    return `${m.name}: ${a.name} heals ${total} (${text}).`
  }
  if (a.action.dice) {
    const r = rollAmount(scaled(a.action.dice, a.action.upcastDice, c), false, rng)
    if (a.name === 'Detonate') s.summons = (s.summons ?? []).filter((x) => x.id !== id)
    return `${m.name}: ${a.name}: ${a.dc ? `DC ${a.dc} ${a.action.save} save, ` : ''}${r.total} ${a.action.type ?? ''} (${r.text}).`.replace(
      / +\(/,
      ' (',
    )
  }
  return `${m.name}: ${a.name}${a.dc ? ` (DC ${a.dc} ${a.action.save} save)` : ''}. ${a.text}`
}

// --- HP and leaving ---------------------------------------------------------------------------

/** Damage (negative) or healing (positive) to it; temporary HP take damage first. At 0 HP it drops. */
export function changeSummonHp(s: Dnd5eSheet, level: number, id: string, delta: number): string {
  const m = s.summons?.find((x) => x.id === id)
  if (!m || !delta) return ''
  if (delta > 0) {
    if (m.hp <= 0 && m.hpMax > 0) return `${m.name} is down: revive it first.`
    m.hp = Math.min(m.hpMax, m.hp + delta)
    return `${m.name}: ${m.hp}/${m.hpMax} HP.`
  }
  let hurt = -delta
  if (m.tempHp) {
    const soak = Math.min(m.tempHp, hurt)
    m.tempHp -= soak
    hurt -= soak
    if (!m.tempHp) delete m.tempHp
  }
  m.hp = Math.max(0, m.hp - hurt)
  return m.hp > 0 ? `${m.name}: ${m.hp}/${m.hpMax} HP.` : dropSummon(s, level, id)
}

/**
 * It drops to 0 HP: one that can be brought back (Steel Defender, Primal Companion) stays down
 * on the sheet; the rest vanish. Returns the line to say.
 */
export function dropSummon(s: Dnd5eSheet, level: number, id: string): string {
  const m = s.summons?.find((x) => x.id === id)
  if (!m) return ''
  const def = summonDef(m.def)
  m.hp = 0
  delete m.tempHp
  if (def?.revive) return `${m.name} is down. ${def.revive}`
  s.summons = (s.summons ?? []).filter((x) => x.id !== id)
  const burst =
    def?.id === 'reanimated-companion'
      ? ' Death Burst: creatures within 10 ft make a DEX save.'
      : def?.id === 'summon-fiend' && m.kind === 'Demon'
        ? ' Death Throes: creatures within 10 ft make a DEX save.'
        : ''
  return `${m.name} is slain and vanishes.${burst}`
}

export function dismissSummon(s: Dnd5eSheet, id: string): string {
  const m = s.summons?.find((x) => x.id === id)
  if (!m) return ''
  s.summons = (s.summons ?? []).filter((x) => x.id !== id)
  return `${m.name} is dismissed.`
}

/** Brings a downed companion back (a Magic action and a spell slot) with all its HP. */
export function reviveSummon(s: Dnd5eSheet, level: number, id: string): string {
  const m = s.summons?.find((x) => x.id === id)
  if (!m) return ''
  const why = costWhy(s, 'magic') || (slotsLeft(s).some((n) => n > 0) ? '' : 'No spell slot left')
  if (why) return `${m.name}: ${why}.`
  payCost(s, level, 'magic')
  const slot = spendLowestSlot(s)
  m.hp = m.hpMax
  return `${m.name} returns with all ${m.hpMax} HP after 1 minute (a level ${slot} spell slot).`
}

/** Changes its stat block option (a new Long Rest form, a familiar's new shape); damage taken stays. */
export function setSummonKind(s: Dnd5eSheet, level: number, id: string, kind: string): string {
  const m = s.summons?.find((x) => x.id === id)
  const def = m ? summonDef(m.def) : undefined
  if (!m || !def || m.kind === kind) return ''
  const fresh = makeSummon(s, level, def, { kind, ...(m.level ? { castLevel: m.level } : {}) })
  const lost = m.hpMax - m.hp
  s.summonPicks = { ...s.summonPicks, [def.id]: kind }
  const oldBase = summonBaseName(s, def, m.kind)
  m.kind = kind
  m.ac = fresh.ac
  m.hpMax = fresh.hpMax
  m.hp = Math.max(m.hpMax > 0 ? 1 : 0, fresh.hpMax - lost)
  m.name = m.name.startsWith(oldBase) ? `${fresh.name}${m.name.slice(oldBase.length)}` : fresh.name
  return `${m.name}: ${kind}.`
}

/** A pick made as it arrives: a shared Resistance, a damage type, its modifications. */
export function setSummonPick(s: Dnd5eSheet, id: string, pick: string, values: string[]): void {
  const m = s.summons?.find((x) => x.id === id)
  if (!m) return
  m.picks = { ...m.picks, [pick]: values }
  if (pick === 'mods')
    s.summonPicks = { ...s.summonPicks, 'reanimated-companion:mods': values.join('|') }
}

/**
 * Cast without Concentration (Fey Reinforcements, Create Thrall, Dragon Companion): it lasts 1
 * minute and no longer holds the hero's Concentration; Create Thrall's spirit gains Warlock level
 * + CHA temporary HP.
 */
export function dropConcentration(s: Dnd5eSheet, level: number, id: string): string {
  const m = s.summons?.find((x) => x.id === id)
  if (!m || m.noConcentration) return ''
  const feature = noConcentrationFeature(s, level, m.def)
  if (!feature) return ''
  const slug = m.concentration
  m.noConcentration = true
  delete m.concentration
  if (slug && s.concentration?.slug === slug) delete s.concentration
  const hero = dnd5eHero(s, level)
  if (feature === 'Create Thrall') {
    const temp = Math.max(0, classLevelOf(s, level, 'warlock') + hero.mod('CHA'))
    m.tempHp = Math.max(m.tempHp ?? 0, temp)
    return `${feature}: ${m.name} lasts 1 minute without Concentration, with ${temp} temporary HP.`
  }
  return `${feature}: ${m.name} lasts 1 minute without Concentration.`
}

/** Phantasmal Creatures: the Illusion version of Summon Beast or Fey has half the HP. */
export function makeIllusion(s: Dnd5eSheet, level: number, id: string): string {
  const m = s.summons?.find((x) => x.id === id)
  if (!m || m.picks?.illusion || !dnd5eHero(s, level).has('Phantasmal Creatures')) return ''
  m.hpMax = Math.floor(m.hpMax / 2)
  m.hp = Math.min(m.hp, m.hpMax)
  m.picks = { ...m.picks, illusion: ['yes'] }
  return `${m.name} is an Illusion: ${m.hpMax} HP.`
}

/** Splintered Summons: the spirit splits in two, each with half its HP. */
export function splitSummon(s: Dnd5eSheet, level: number, id: string): string {
  const m = s.summons?.find((x) => x.id === id)
  if (!m || m.picks?.split || !dnd5eHero(s, level).has('Splintered Summons')) return ''
  m.hpMax = Math.floor(m.hpMax / 2)
  m.hp = Math.min(m.hp, m.hpMax)
  m.picks = { ...m.picks, split: ['yes'] }
  const twin = { ...m, id: newId(), name: `${m.name} 2` }
  s.summons = [...(s.summons ?? []), twin]
  return `Splintered Summons: two of them, ${m.hpMax} HP each.`
}

/** Whether the hero can split or make an Illusion of this summon now. */
export function summonTricks(s: Dnd5eSheet, level: number, m: Dnd5eSummon) {
  const hero = dnd5eHero(s, level)
  const def = summonDef(m.def)
  return {
    noConcentration:
      !m.noConcentration && !!m.concentration && !!noConcentrationFeature(s, level, m.def),
    illusion:
      !m.picks?.illusion &&
      hero.has('Phantasmal Creatures') &&
      ['summon-beast', 'summon-fey'].includes(m.def),
    split:
      !m.picks?.split &&
      hero.has('Splintered Summons') &&
      !!def &&
      'spell' in def.from &&
      def.id.startsWith('summon-'),
  }
}

/** A summon's look: the player's name and image for its kind, copied onto each one out. */
export function setSummonLook(s: Dnd5eSheet, defId: string, look: Dnd5eSummonLook): string {
  const def = summonDef(defId)
  if (!def) return ''
  const name = look.name?.trim().slice(0, 60) ?? ''
  const looks = { ...s.summonLooks }
  const next: Dnd5eSummonLook = {
    ...(name ? { name } : {}),
    ...(look.portrait ? { portrait: look.portrait } : {}),
    ...(look.beast ? { beast: look.beast } : {}),
  }
  if (Object.keys(next).length) looks[defId] = next
  else delete looks[defId]
  s.summonLooks = looks
  s.summons = numbered(
    (s.summons ?? []).map((m) => {
      if (m.def !== defId) return m
      const updated: Dnd5eSummon = { ...m, name: summonBaseName(s, def, m.kind) }
      if (next.portrait) updated.portrait = next.portrait
      else delete updated.portrait
      if (next.beast) updated.beast = next.beast
      else delete updated.beast
      return updated
    }),
  )
  return summonBaseName(s, def)
}

/** Picks the option the next one will arrive with (and changes the one out, if any). */
export function pickNextKind(s: Dnd5eSheet, defId: string, kind: string) {
  s.summonPicks = { ...s.summonPicks, [defId]: kind }
}
