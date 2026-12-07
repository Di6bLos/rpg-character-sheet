// When a 5e hero's companions and summons go, and the Resistances they share with the hero. The
// play engine (utils/dnd5ePlay.ts) calls these from its rests, End encounter and ending
// Concentration, and utils/dnd5eModifiers.ts adds the shared Resistances, so they hold wherever
// the hero is played. Kept apart from utils/dnd5eSummons.ts (which uses the engine) so the engine
// can import them without a cycle: only the stat blocks and the sheet here.
import { summonDef } from '~/data/dnd5e/summons'
import type { Dnd5eSheet, Dnd5eSummon } from '~/types/sheets'

/**
 * Features whose creature the Companions panel makes and commands (components/dnd5e/
 * SheetCompanions.vue): their entries, and their stat blocks' options, stay out of the Actions,
 * Attacks and Reactions panels (utils/dnd5eFeatures.ts spreads these into its rules).
 */
export const SUMMON_FEATURE_RULES: Record<string, { skip: true }> = {
  'Steel Defender': { skip: true },
  'Eldritch Cannon': { skip: true },
  'Explosive Cannon': { skip: true },
  'Reanimated Companion': { skip: true },
}

/** What ends some summons: a rest (a Long Rest ends what a Short Rest does too), or combat's end. */
export type Dnd5eSummonEnd = 'short' | 'long' | 'encounter'

function lasts(s: Dnd5eSummon, when: Dnd5eSummonEnd): boolean {
  const ends = summonDef(s.def)?.ends
  if (!ends) return true
  if (when === 'encounter') return !ends.encounter && !s.noConcentration
  if (s.noConcentration) return false
  if (ends.rest === 'short') return false
  return !(when === 'long' && ends.rest === 'long')
}

/** Drops the summons that go at a rest or when combat ends; returns their names. */
export function endDnd5eSummons(s: Dnd5eSheet, when: Dnd5eSummonEnd): string[] {
  const all = s.summons ?? []
  const gone = all.filter((m) => !lasts(m, when))
  if (when !== 'encounter') refreshSummonUses(s, when)
  if (!gone.length) return []
  s.summons = all.filter((m) => lasts(m, when))
  return names(gone)
}

/** The summons a spell's Concentration held vanish when it ends; returns their names. */
export function endConcentrationSummons(s: Dnd5eSheet, slug: string): string[] {
  const all = s.summons ?? []
  const gone = all.filter((m) => m.concentration === slug)
  if (!gone.length) return []
  s.summons = all.filter((m) => m.concentration !== slug)
  return names(gone)
}

/**
 * A rest gives the creatures' own limited actions back (Repair, Healing Touch, Divine Power): a
 * Long Rest all, a Short Rest those that recharge on one (Vestige Power's Divine Power too).
 */
function refreshSummonUses(s: Dnd5eSheet, when: 'short' | 'long') {
  const short = (s.features ?? []).some((f) => f.name === 'Vestige Power')
  s.summons = (s.summons ?? []).map((m) => {
    if (!m.used) return m
    const def = summonDef(m.def)
    const keep = Object.fromEntries(
      Object.entries(m.used).filter(([name]) => {
        const a = def?.actions?.find((x) => x.name === name)
        const recharge = a?.uses?.recharge ?? 'long'
        if (when === 'long') return false
        return !(recharge === 'short' || (short && def?.id === 'vestige'))
      }),
    )
    const next = { ...m }
    if (Object.keys(keep).length) next.used = keep
    else delete next.used
    return next
  })
}

function names(list: Dnd5eSummon[]): string[] {
  return [...new Set(list.map((m) => m.name))]
}

/**
 * Resistances a summon gives the hero while it's out: the Draconic Spirit's Shared Resistances
 * (the type picked when it came, SRD 5.2.1 p. 166) and, with Vestige Power, the vestige's own
 * within 30 ft of it.
 */
export function summonResistances(
  s: Dnd5eSheet,
  has: (name: string) => boolean,
): { feature: string; resist: string[]; note: string }[] {
  const out: { feature: string; resist: string[]; note: string }[] = []
  for (const m of s.summons ?? []) {
    if (m.hp <= 0 && m.hpMax > 0) continue
    const share = m.picks?.share ?? []
    if (m.def === 'summon-dragon' && share.length)
      out.push({
        feature: 'Summon Dragon',
        resist: share,
        note: `Shared Resistances: ${share.join(', ')} while the Draconic Spirit is out.`,
      })
    if (m.def === 'vestige' && has('Vestige Power')) {
      const kind = summonDef('vestige')?.kinds?.find((k) => k.name === m.kind)
      if (kind?.resist?.length)
        out.push({
          feature: 'Vestige Power',
          resist: kind.resist,
          note: `Within 30 ft of your vestige: Resistance to ${kind.resist.join(', ')}.`,
        })
    }
  }
  return out
}
