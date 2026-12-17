import type { NimbleSheet } from '~/types/sheets'
import { abilityModifiers, weaponAliases } from '~/utils/nimbleBuild'
import { weaponEnchantment } from '~/utils/nimbleSpellRules'
import { summonModifiers } from '~/utils/nimbleSummons'
import { itemDamage } from '~/utils/nimbleWornArmor'
import { sign } from '~/utils/dice'

/** What "Upgraded by" lists under an ability, spell, weapon or summon. */
export interface UpgradeTarget {
  target?: string
  summon?: string
  /** The weapon's props, for its damage-type aliases and a spell enchanting it. */
  weapon?: string
  aliases?: string[]
  skip?: string[]
}

/**
 * The lines that upgrade a target: a summon's class options, else a spell enchanting the
 * weapon (Enchant Weapon), equipped custom items' damage and other abilities' lines naming
 * it or its aliases.
 */
export function upgradesFor(
  sheet: NimbleSheet,
  t: UpgradeTarget,
): { name: string; text: string; ability: string }[] {
  if (t.summon) return summonModifiers(sheet, t.summon)
  if (!t.target) return []
  const e = t.weapon !== undefined ? weaponEnchantment(sheet) : null
  const items = t.weapon !== undefined ? itemDamage(sheet, t.target) : []
  return [
    ...(e ? [{ name: `${e.spell} (+${e.damage})`, text: e.text, ability: e.spell }] : []),
    ...items.map((i) => ({
      name: `${i.name} (${sign(i.damage)})`,
      text: `${sign(i.damage)} damage while equipped.`,
      ability: i.name,
    })),
    ...abilityModifiers(sheet, t.target, [
      ...(t.weapon !== undefined ? weaponAliases(t.weapon) : []),
      ...(t.aliases ?? []),
    ]).filter((m) => !t.skip?.includes(m.ability)),
  ]
}
