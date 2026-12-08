// Help text for the Wounds and death-save trackers, shared by the sheets and the battle board.

/** Nimble Wounds (Core pp. 8–9, 11, 16). */
export function nimbleWoundsHelp(max: number) {
  return (
    'Wounds are serious injuries; HP come back fast, Wounds slowly. Dropping to 0 HP gives 1 Wound ' +
    'and the Dying condition until you regain any HP. While Dying you have 1 action, attacking or ' +
    'casting gives 1 Wound unless you make a DC 10 STR save, and taking damage gives 2 Wounds (3 ' +
    `from a crit). At ${max} Wounds you die. A Safe Rest heals 1 Wound (Core pp. 8–9, 11, 16).`
  )
}

/** 5e (2024) death saving throws (SRD 5.2.1 pp. 17–18). */
export const DND5E_DEATH_SAVES_HELP =
  'At 0 HP you make a death save at the start of each of your turns: a d20, 10 or higher succeeds. ' +
  'Three successes make you Stable, and a Stable hero rolls no more death saves; three failures and you die. A 20 brings you back with 1 HP; a 1 ' +
  'counts as two failures. Taking damage at 0 HP is a failure (two from a Critical Hit). Any healing ' +
  'resets them (SRD 5.2.1 pp. 17–18).'
