import { armFreeCast, noteHealing, takeMaxHeal } from '~/utils/nimbleClassRules'
import { ABILITY_ROLLS, SELF_EFFECTS } from '~/data/nimble/effects'
import { AUTO_CONDITIONS, CONDITIONS } from '~/data/nimble/core'
import { INCAPACITATED, removeCondition } from '~/utils/nimbleConditions'
import type { EffectEnd, Mishap, SelfEffectDef } from '~/data/nimble/types'
import type { NimbleAttack, NimbleSheet } from '~/types/sheets'
import { rollDie, type Rng } from '~/utils/dice'
import {
  armorHit,
  armorLabel,
  armorRule,
  ignoresArmor,
  type ArmorContext,
} from '~/utils/nimbleTargetArmor'
import {
  abilityBaseName,
  keyStatValue,
  knownSpells,
  knownUtilitySpells,
  malfunctionRisks,
} from '~/utils/nimbleBuild'

const DIE_STEPS = [4, 6, 8, 10, 12, 20]
const NEGATIVE = new Set([
  ...CONDITIONS.map((c) => c.name).filter(
    (n) => !['Invisible', 'Riding'].includes(n) && !AUTO_CONDITIONS.includes(n),
  ),
  ...INCAPACITATED,
  'Smoldering',
  'Silenced',
])

function has(sheet: NimbleSheet, name: string): boolean {
  return sheet.abilities.some((a) => abilityBaseName(a.name) === name || a.name === name)
}

function rank(sheet: NimbleSheet, name: string): number {
  const ability = sheet.abilities.find((a) => abilityBaseName(a.name) === name)
  if (!ability) return 0
  return Number(/\((\d+)\)$/.exec(ability.name)?.[1] ?? 1)
}

function value(sheet: NimbleSheet, level: number, formula: string): number {
  return formula.split('+').reduce((sum, term) => {
    const [a, b] = term.split('×')
    const token = (b ?? a ?? '').trim()
    const factor = b ? Number(a) : 1
    const base =
      token === 'LVL'
        ? level
        : token === 'KEY'
          ? (keyStatValue(sheet)?.value ?? 0)
          : token in sheet.stats
            ? sheet.stats[token as keyof NimbleSheet['stats']]
            : Number(token) || 0
    return sum + factor * base
  }, 0)
}

function available(sheet: NimbleSheet, e: SelfEffectDef): boolean {
  if (e.form)
    return e.form.rank === 0
      ? has(sheet, e.form.requires)
      : rank(sheet, e.form.requires) >= e.form.rank
  return !e.trigger || e.trigger === 'use' ? has(sheet, e.source) : false
}

export function effectSources(sheet: NimbleSheet): SelfEffectDef[] {
  return SELF_EFFECTS.filter((e) => available(sheet, e))
}

export function hasTransforms(sheet: NimbleSheet): boolean {
  const spells = new Set([...knownSpells(sheet), ...knownUtilitySpells(sheet)].map((s) => s.name))
  return SELF_EFFECTS.some(
    (e) => e.transform && (e.trigger === 'cast' ? spells.has(e.source) : available(sheet, e)),
  )
}

export function effectDef(source: string): SelfEffectDef | undefined {
  return SELF_EFFECTS.find((e) => e.source === source)
}

/**
 * Swiftshift (Circle of Fang & Claw): while in a Direbeast form, shifting into another one is
 * free (a reaction for 1 mana off your turn) and grants no temp HP.
 */
/** The form that rules out this reaction ("Beast of Nightmares"), or ''. */
export function reactionBarredBy(sheet: NimbleSheet, reaction: string): string {
  return (
    sheet.effects.find((e) => effectDef(e.source)?.noReactions?.includes(reaction))?.source ?? ''
  )
}

/**
 * The Beastshift form the hero is in ("Fearsome Beast"), or ''. A beast has no hands, so its
 * own attack (Gore, Thunderfang, Sting) takes the place of weapons; the book doesn't say so
 * outright (a judgement call, Heroes p. 44).
 */
export function weaponlessForm(sheet: NimbleSheet): string {
  return sheet.effects.find((e) => effectDef(e.source)?.form)?.source ?? ''
}

const FORCE_REROLL =
  /\b(\w+) \(whenever you Interpose or Defend, you may spend (\d+) mana to force them to reroll the attack; you choose either result\)/
const SHIFT_INTO = /\bBeastshift into an? ([A-Z][\w ]+?) \(/

export function forceReroll(sheet: NimbleSheet): { name: string; mana: number } | null {
  for (const a of sheet.abilities) {
    const m = FORCE_REROLL.exec(a.desc)
    const form = SHIFT_INTO.exec(a.desc)?.[1]
    if (m && form && sheet.effects.some((e) => e.source === form))
      return { name: m[1] ?? '', mana: Number(m[2]) }
  }
  return null
}

export function swiftshiftTo(sheet: NimbleSheet, source: string): boolean {
  const target = effectDef(source)?.form
  if (!target || target.rank < 1 || !has(sheet, 'Swiftshift')) return false
  return sheet.effects.some(
    (e) => e.source !== source && (effectDef(e.source)?.form?.rank ?? 0) >= 1,
  )
}

const ARCHDRUID =
  /\bCast a spell up to tier (\d+) for free when you enter or leave a Beastshift form\b/
const STORMBORN_CANTRIP = /\bWhenever you end Beastshift, you may cast a cantrip for free\b/

/** A Beastshift form starts or ends in combat: Archdruid's free spell, and Stormborn (2)'s cantrip as it ends. */
function shiftCasts(sheet: NimbleSheet, leaving: boolean): void {
  if (!sheet.inEncounter) return
  for (const a of sheet.abilities) {
    const tier = ARCHDRUID.exec(a.desc)?.[1]
    if (tier) armFreeCast(sheet, abilityBaseName(a.name), Number(tier))
    if (leaving && STORMBORN_CANTRIP.test(a.desc)) armFreeCast(sheet, abilityBaseName(a.name), 0)
  }
}

function apply(
  sheet: NimbleSheet,
  level: number,
  effect: SelfEffectDef,
  upcast = 0,
  noTempHp = false,
): string {
  if (effect.form) {
    endForms(sheet)
    shiftCasts(sheet, false)
  }
  const per = effect.tempHpPerUpcast ? value(sheet, level, effect.tempHpPerUpcast) : 0
  const temp =
    effect.tempHp && !noTempHp ? Math.max(0, value(sheet, level, effect.tempHp) + per * upcast) : 0
  if (temp) sheet.tempHp = Math.max(sheet.tempHp, temp)
  if (effect.clearNegative)
    for (const c of sheet.conditions.filter((n) => NEGATIVE.has(n))) removeCondition(sheet, c)
  if (!sheet.conditions.includes(effect.condition))
    sheet.conditions = [...sheet.conditions, effect.condition]
  if (effect.transform) sheet.portraitOverride = sheet.formPortraits[effect.source] ?? ''
  sheet.effects = [
    ...sheet.effects.filter((e) => e.source !== effect.source),
    {
      condition: effect.condition,
      source: effect.source,
      ends: [...effect.ends],
      ...(effect.ends.includes('nextTurnEnd') && sheet.turnActive ? { skip: 1 } : {}),
      ...(temp ? { tempHp: temp } : {}),
      ...(upcast ? { upcast } : {}),
    },
  ]
  const label =
    effect.condition === effect.source ? effect.source : `${effect.condition} (${effect.source})`
  return temp ? `${label}: ${temp} temp HP. ${effect.until}.` : `${label} ${effect.until}.`
}

export function applyEffect(
  sheet: NimbleSheet,
  level: number,
  source: string,
  noTempHp = false,
): string {
  const effect = SELF_EFFECTS.find((e) => e.source === source)
  return effect && available(sheet, effect) ? apply(sheet, level, effect, 0, noTempHp) : ''
}

/**
 * A form an ability shifts you into as part of its use ("spend 2 mana to shift into a Fearsome
 * Beast": Windborne Protector, Storm Wake, Venomous Gaze), applied as Beastshift would.
 */
export function applyShiftInto(sheet: NimbleSheet, level: number, text: string): string {
  const effect = SELF_EFFECTS.find(
    (e) => e.form && new RegExp(`\\bshift into an? ${e.source}\\b`).test(text),
  )
  if (!effect || sheet.effects.some((e) => e.source === effect.source)) return ''
  // The form lasts until you drop to 0 HP, so at 0 HP it ends as it starts (no temp HP).
  if (sheet.hp <= 0 && effect.ends.includes('zeroHp'))
    return `At 0 HP you don't stay in ${effect.source} form.`
  return applyEffect(sheet, level, effect.source)
}

export function applyCastEffect(
  sheet: NimbleSheet,
  level: number,
  spell: string,
  upcast = 0,
): string {
  const effect = SELF_EFFECTS.find((e) => e.source === spell && e.trigger === 'cast')
  return effect ? ` ${apply(sheet, level, effect, upcast)}` : ''
}

export function applyMishapEffect(sheet: NimbleSheet, weapon: string): string {
  const effect = SELF_EFFECTS.find((e) => e.source === weapon && e.trigger === 'mishap')
  return effect ? ` You are ${apply(sheet, 1, effect)}` : ''
}

function endForms(sheet: NimbleSheet): void {
  const forms = sheet.effects.filter((e) => effectDef(e.source)?.form)
  if (forms.length) finish(sheet, forms)
}

function finish(sheet: NimbleSheet, ending: NimbleSheet['effects']): string[] {
  sheet.effects = sheet.effects.filter((e) => !ending.includes(e))
  if (ending.some((e) => effectDef(e.source)?.form)) shiftCasts(sheet, true)
  const notes: string[] = []
  for (const e of ending) {
    if (e.tempHp && !sheet.effects.some((x) => x.tempHp)) sheet.tempHp = 0
    const transformed = sheet.effects.some((x) => effectDef(x.source)?.transform)
    if (effectDef(e.source)?.transform && !transformed) sheet.portraitOverride = ''
    if (effectDef(e.source)?.dropToZero && sheet.hp > 0) {
      sheet.hp = 0
      sheet.dying = true
      sheet.wounds = Math.min(sheet.woundsMax || sheet.wounds + 1, sheet.wounds + 1)
      notes.push(`${e.source} ends: you drop to 0 HP (+1 Wound, Dying).`)
    }
  }
  const lost = [...new Set(ending.map((e) => e.condition))].filter(
    (c) => !sheet.effects.some((e) => e.condition === c),
  )
  sheet.conditions = sheet.conditions.filter((c) => !lost.includes(c))
  return [...(lost.length ? [`No longer ${lost.join(' or ')}.`] : []), ...notes]
}

export function splitMishap(desc: string): { text: string; mishap: Mishap | null } {
  if ((desc.match(/Mishap:/g) ?? []).length !== 1) return { text: desc, mishap: null }
  const m = /\s*Mishap:\s*([^.!]+)[.!]\s*(.*?)(?=\s+Only\b|$)/.exec(desc)
  if (!m) return { text: desc, mishap: null }
  const rest = desc.slice(0, m.index) + desc.slice(m.index + m[0].length)
  return { text: rest.trim(), mishap: { name: m[1]!.trim(), text: m[2]!.trim() } }
}

export function endEffects(sheet: NimbleSheet, trigger: EffectEnd): string {
  const ending = sheet.effects.filter((e) => {
    if (trigger === 'rest') return true
    if (trigger === 'turnEnd' && e.ends.includes('nextTurnEnd')) {
      if (e.skip) {
        e.skip -= 1
        return false
      }
      return true
    }
    if (!e.ends.includes(trigger)) return false
    const keep = effectDef(e.source)?.form?.keepOnSpell
    return !(trigger === 'spell' && keep && has(sheet, keep))
  })
  if (!ending.length) return ''
  return ` ${finish(sheet, ending).join(' ')}`
}

export function endEffect(sheet: NimbleSheet, source: string): string {
  const ending = sheet.effects.filter((e) => e.source === source)
  return ending.length ? finish(sheet, ending).join(' ') : ''
}

/** Beast of the Pack: +1d4 lightning on Thunderfang per crit or kill until combat ends. */
const THUNDERFANG = 'Thunderfang~stacks@encounter'

export function effectAttacks(sheet: NimbleSheet, level: number): NimbleAttack[] {
  return sheet.effects.flatMap((e) => {
    const attack = effectDef(e.source)?.attack
    if (!attack) return []
    const [dice = '', ...rest] = attack.dice.split('+')
    const flat = rest.length ? value(sheet, level, rest.join('+')) : 0
    const stacks = attack.name === 'Thunderfang' ? (sheet.uses[THUNDERFANG]?.used ?? 0) : 0
    return [
      {
        name: attack.name,
        props: [e.source, attack.note].filter(Boolean).join(', '),
        dmg: flat ? `${dice}+${flat}` : dice,
        melee: true,
        ...(stacks ? { onHit: [`${stacks}d4 lightning`] } : {}),
      },
    ]
  })
}

export function afterEffectAttack(
  sheet: NimbleSheet,
  level: number,
  name: string,
  roll: { miss: boolean; crit: boolean },
): { extra: number; note: string } {
  if (roll.miss) return { extra: 0, note: '' }
  if (name === 'Gore' && sheet.effects.some((e) => e.source === 'Fearsome Beast')) {
    sheet.tempHp = Math.max(sheet.tempHp, level)
    return { extra: 0, note: ` Gore: ${level} temp HP.` }
  }
  if (name === 'Sting' && roll.crit) return { extra: level, note: ' Sting crit: 4×LVL acid.' }
  if (name === 'Thunderfang' && roll.crit) {
    const stacks = (sheet.uses[THUNDERFANG]?.used ?? 0) + 1
    sheet.uses[THUNDERFANG] = { used: stacks }
    return { extra: 0, note: ` Thunderfang: +${stacks}d4 lightning until combat ends.` }
  }
  return { extra: 0, note: '' }
}

export function setMalfunction(sheet: NimbleSheet, name: string, on: boolean): string {
  const risk = malfunctionRisks(sheet).find((m) => m.name === name)
  if (!risk) return ''
  const others = sheet.malfunctions.filter((n) => n !== name)
  sheet.malfunctions = on ? [...others, name] : others
  const condition = risk.condition
  if (condition)
    sheet.conditions = on
      ? [...sheet.conditions.filter((c) => c !== condition), condition]
      : sheet.conditions.filter((c) => c !== condition)
  return on ? `${name}: ${risk.label} (${risk.fix}).` : `${name}: working again.`
}

export function clearEffect(sheet: NimbleSheet, condition: string): void {
  sheet.effects = sheet.effects.filter((e) => e.condition !== condition)
}

/** True when using the ability is an attack the hero makes (Homing Missile, Scrapbot Swarm). */
export function isAttackRoll(sheet: NimbleSheet, ability: string): boolean {
  const def = ABILITY_ROLLS.find((r) => r.ability === ability)
  return !!def?.attack && (!def.requires || has(sheet, def.requires))
}

/** An ability's dice with its upgrades: how many, which die, and a multiplier; null if none. */
function rollShape(sheet: NimbleSheet, ability: string, as?: 'healing' | 'damage') {
  const def = ABILITY_ROLLS.find((r) => r.ability === ability)
  if (!def || (def.requires && !has(sheet, def.requires))) return null
  const ups = (def.upgrades ?? []).filter((u) => has(sheet, u.name) && (!u.as || u.as === as))
  const base = def.count.reduce<number>(
    (n, c) => n + (typeof c === 'number' ? c : Math.max(0, sheet.stats[c])),
    0,
  )
  const count = base + ups.reduce((n, u) => n + (u.count ?? 0), 0)
  const steps = ups.reduce((n, u) => n + (u.dieSteps ?? 0), 0)
  const at = DIE_STEPS.indexOf(def.die)
  const die = at < 0 ? def.die : (DIE_STEPS[Math.min(at + steps, DIE_STEPS.length - 1)] ?? def.die)
  const mult = ups.reduce((n, u) => n * (u.mult ?? 1), 1)
  return { def, ups, count, die, mult }
}

/**
 * An ability's dice as its card shows them ("11d8", "6d8 ×2", "1d20 healing"), what abilityRoll
 * rolls; '' for an ability without dice.
 */
export function abilityRollDice(sheet: NimbleSheet, ability: string): string {
  const shape = rollShape(sheet, ability)
  if (!shape || shape.count < 1) return ''
  const heal =
    shape.def.kind === 'healing' ? ' healing' : shape.def.kind === 'either' ? ' heal or harm' : ''
  return `${shape.count}d${shape.die}${shape.mult > 1 ? ` ×${shape.mult}` : ''}${heal}`
}

/**
 * Rolls an ability's dice. `disadvantage` (negative: advantage) adds that many
 * dice and keeps the lowest (highest), as for Rushed attacks.
 */
export function rollsEither(sheet: NimbleSheet, ability: string): boolean {
  return rollShape(sheet, ability)?.def.kind === 'either'
}

const REVITALIZING =
  /\bWhenever you roll a 6 or higher on one or more healing dice, the target may recover one Wound\b/

export function abilityRoll(
  sheet: NimbleSheet,
  ability: string,
  rng: Rng = Math.random,
  disadvantage = 0,
  armor: ArmorContext = { armor: 'none' },
  as?: 'healing' | 'damage',
): string {
  const shape = rollShape(sheet, ability, as)
  if (!shape) return ''
  const { ups, count, die, mult } = shape
  const def = { ...shape.def, kind: shape.def.kind === 'either' && as ? as : shape.def.kind }
  const odds = disadvantage - (ups.some((u) => u.advantage) ? 1 : 0)
  const stepsOf = (n: number) => (n > 1 ? `${n}× ` : '')
  const oddsText =
    odds > 0
      ? ` with ${stepsOf(odds)}disadvantage`
      : odds < 0
        ? ` with ${stepsOf(-odds)}advantage`
        : ''
  if (count < 1) return ` ${ability}: no dice to roll (${def.count.join('+')} is 0).`
  if (sheet.ownDice) {
    const dc = (def.dc ?? 0) + ups.reduce((n, u) => n + (u.dc ?? 0), 0)
    const notes = [def.note, ...ups.map((u) => u.note)]
      .filter((n): n is string => !!n)
      .map((n) => n.replace('{dc}', String(dc)))
    const extra = `${oddsText}${mult > 1 ? `, ×${mult}` : ''}`
    const what =
      as && shape.def.kind === 'either' ? (as === 'healing' ? ' healing' : ' radiant damage') : ''
    return ` ${ability}: roll ${count}d${die}${what}${extra} yourself.${notes.length ? ` ${notes.join(' ')}` : ''}${what === ' radiant damage' ? armorRule(armor) : ''}`
  }
  const maxed = def.kind === 'healing' && takeMaxHeal(sheet)
  const rolled = Array.from({ length: count + Math.abs(odds) }, () =>
    maxed ? die : rollDie(die, rng),
  )
  const rolls = odds
    ? [...rolled].sort((a, b) => (odds > 0 ? a - b : b - a)).slice(0, count)
    : rolled
  const crit = !!def.noMiss && rolls[0] === die
  for (let last = crit ? die : 0; last === die; ) {
    last = rollDie(die, rng)
    rolls.push(last)
  }
  const rolledTotal = rolls.reduce((a, b) => a + b, 0) * mult
  const against = {
    ...armor,
    ignore: armor.ignore || (ignoresArmor(def.note ?? '') ? 'ignores armor' : ''),
  }
  // Each construct of a swarm (`each`) can hit a different target, so armor meets each hit.
  const hit =
    def.kind !== 'damage'
      ? { damage: rolledTotal, note: '' }
      : def.each
        ? {
            damage: rolls.reduce((sum, r) => sum + armorHit(r * mult, 0, against).damage, 0),
            note: armorLabel(against),
          }
        : armorHit(rolledTotal, 0, against, crit)
  const total = hit.damage
  if (def.kind === 'healing') noteHealing(sheet, total)
  const dc = (def.dc ?? 0) + ups.reduce((n, u) => n + (u.dc ?? 0), 0)
  const notes = [def.note, ...ups.map((u) => u.note)]
    .filter((n): n is string => !!n)
    .map((n) => n.replace('{dc}', String(dc)))
  if (maxed) notes.push('Powerful Healer: the max, no roll.')
  const word = `${def.kind === 'healing' ? 'HP healed' : def.kind === 'either' ? 'HP of healing or radiant damage' : shape.def.kind === 'either' ? 'radiant damage' : 'damage'}${crit ? ' · critical' : ''}`
  const shown = def.each ? `${rolls.join(', ')}` : rolls.join(' + ')
  const times = mult > 1 ? ` ×${mult}` : ''
  if (
    def.kind === 'healing' &&
    rolls.some((r) => r >= 6) &&
    sheet.abilities.some((a) => REVITALIZING.test(a.desc))
  )
    notes.push('Revitalizing Blessing (1/round): the target may recover one Wound.')
  return ` ${ability}: ${total} ${word}${hit.note} (${count}d${die}${oddsText}: ${shown}${times}).${notes.length ? ` ${notes.join(' ')}` : ''}`
}
