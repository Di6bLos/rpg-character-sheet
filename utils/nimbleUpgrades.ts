import type { NimbleSheet } from '~/types/sheets'
import { abilityModifiers, weaponAliases } from '~/utils/nimbleBuild'
import { weaponEnchantment } from '~/utils/nimbleSpellRules'
import { statusStats } from '~/utils/nimbleConditions'
import { spellByName } from '~/data/nimble/spells'
import { summonModifiers } from '~/utils/nimbleSummons'
import { ALLY_EFFECT_RULES, allyEffects } from '~/utils/nimbleAllyEffects'

/** What "Upgraded by" lists under an ability, spell, weapon or summon. */
export interface UpgradeTarget {
  target?: string
  summon?: string
  /** The weapon's props, for its damage-type aliases and a spell enchanting it. */
  weapon?: string
  aliases?: string[]
  skip?: string[]
  /** What the target is, for the active spell effects that change it. */
  kind?: 'attack' | 'defend' | 'speed' | 'save'
}

type BuffKind = NonNullable<UpgradeTarget['kind']>

/**
 * Active spell effects on the hero and what they change: True Strike (the next attack),
 * Electrocharge and Dragonform (armor, speed, saves), Fly and Boisterous Winds (flying),
 * Warding Bond (hits taken), Frost Shield and Flame Barrier (Defend). Enchant Weapon is the
 * weapon's own line above. Each is listed while it lasts and drops off when it ends.
 */
export function spellBuffs(
  sheet: NimbleSheet,
  level = 0,
): { name: string; text: string; ability: string; kinds: BuffKind[] }[] {
  const out: { name: string; text: string; ability: string; kinds: BuffKind[] }[] = []
  const stats = statusStats(sheet, level)
  const add = (spell: string, name: string, text: string, kinds: BuffKind[]) => {
    if (!out.some((o) => o.name === name)) out.push({ name, text, ability: spell, kinds })
  }
  if (sheet.conditions.includes('True Strike'))
    add('True Strike', 'True Strike (advantage)', 'Advantage on your next attack.', ['attack'])
  if (sheet.conditions.includes('Warded'))
    add('Warding Bond', 'Warding Bond (half damage)', 'Attacks deal you half damage.', ['defend'])
  for (const note of stats.armorNotes) {
    const spell = note.replace(/ \+\d+$/, '')
    add(spell, `${spell} (${note.slice(spell.length + 1)} armor)`, `${note} armor.`, ['defend'])
  }
  for (const note of stats.speedNotes) {
    const spell = /\(([^)]+)\)/.exec(note)?.[1] ?? note
    add(spell, `${spell} (${note.replace(/ \([^)]+\)/, '')} speed)`, `Speed ${note}.`, ['speed'])
  }
  if (stats.fly !== null) {
    const spell =
      sheet.effects.find((e) => /Fly|Winds|Dragonform|Storm/.test(e.source))?.source ??
      (sheet.conditions.includes('Flying') ? 'Fly' : 'Flying')
    add(
      spell,
      `${spell} (fly ${stats.fly === 'speed' ? 'at your speed' : stats.fly})`,
      'A flying speed.',
      ['speed'],
    )
  }
  for (const stat of stats.saveAdvantage)
    add(
      'Electrocharge',
      `Electrocharge (advantage on ${stat} saves)`,
      `Advantage on ${stat} saves.`,
      ['save'],
    )
  for (const e of allyEffects(sheet)) {
    const rule = ALLY_EFFECT_RULES[e.key]
    const kinds: BuffKind[] | null =
      e.key === 'inspiration'
        ? ['attack', 'save']
        : e.key === 'reroll'
          ? ['attack', 'save']
          : e.key === 'mandate'
            ? ['attack']
            : e.key === 'courage'
              ? ['defend']
              : null
    if (!kinds) continue
    const what =
      e.key === 'mandate'
        ? `+d${e.value ?? 6}`
        : e.key === 'courage'
          ? 'stay at 1 HP'
          : `reroll a die${e.value ? `, +${e.value} damage` : ''}`
    add(rule.name, `${rule.name} from ${e.from} (${what})`, rule.does(e), kinds)
  }
  for (const e of sheet.effects) {
    const spell = spellByName(e.source)
    if (!spell || e.source === 'Enchant Weapon') continue
    if (/\bDefend for free\b/.test(spell.desc))
      add(
        e.source,
        `${e.source} (until your next turn)`,
        spell.desc.split(/\bUpcast:/)[0]!.trim(),
        ['defend'],
      )
  }
  return out
}

/**
 * The lines that upgrade a target: a summon's class options, else a spell enchanting the
 * weapon (Enchant Weapon) and other abilities' lines naming it or its aliases.
 */
export function upgradesFor(
  sheet: NimbleSheet,
  t: UpgradeTarget,
  level = 0,
): { name: string; text: string; ability: string }[] {
  if (t.summon) return summonModifiers(sheet, t.summon)
  if (!t.target) return []
  const e = t.weapon !== undefined ? weaponEnchantment(sheet) : null
  const kind: BuffKind | undefined =
    t.kind ??
    (t.weapon !== undefined
      ? 'attack'
      : t.target === 'Defend'
        ? 'defend'
        : t.target === 'Move'
          ? 'speed'
          : undefined)
  const buffs = kind ? spellBuffs(sheet, level).filter((b) => b.kinds.includes(kind)) : []
  return [
    ...(e ? [{ name: `${e.spell} (+${e.damage})`, text: e.text, ability: e.spell }] : []),
    ...buffs.map(({ name, text, ability }) => ({ name, text, ability })),
    ...abilityModifiers(sheet, t.target, [
      ...(t.weapon !== undefined ? weaponAliases(t.weapon) : []),
      ...(t.aliases ?? []),
    ]).filter((m) => !t.skip?.includes(m.ability)),
  ]
}
