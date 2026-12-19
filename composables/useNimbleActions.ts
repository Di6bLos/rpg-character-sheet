// Attacks, reactions and limited-use abilities of the Nimble sheet in the
// current sheet editor. Shared by the sheet's Actions panel and the board's action panel.
import { REACTIONS, weaponByName } from '~/data/nimble/core'
import { WEAPON_MISHAPS } from '~/data/nimble/effects'
import { summonById, summonBySource } from '~/data/nimble/summons'
import { MAX_HEAL_KEY } from '~/utils/nimbleClassRules'
import type { NimbleSheet } from '~/types/sheets'
import { parseDice, rollDie, rollNimble, showOutcome, type NimbleRoll } from '~/utils/dice'
import { abilityBaseName, malfunctionRisks, sheetResource } from '~/utils/nimbleBuild'
import {
  abilityRoll,
  isAttackRoll,
  afterEffectAttack,
  applyEffect,
  applyShiftInto,
  effectAttacks,
  effectSources,
  endEffect,
  endEffects,
  reactionBarredBy,
  setMalfunction,
  weaponlessForm,
  swiftshiftTo,
  forceReroll,
} from '~/utils/nimbleEffects'
import { itemAttack, rollRiders } from '~/utils/nimbleItems'
import { weaponEnchantment } from '~/utils/nimbleSpellRules'
import { addCondition, conditionMods, oddsReasons, spendHelp } from '~/utils/nimbleConditions'
import { armorPiece, tracksWorn } from '~/utils/nimbleWornArmor'
import {
  armorStepsDown,
  armorDice,
  armorDiceWhy,
  armorHit,
  armorRule,
  ignoresArmor,
} from '~/utils/nimbleTargetArmor'
import { spendAllyEffect } from '~/utils/nimbleAllyEffects'
import {
  spiritDie,
  summonStats,
  afterSummonedAttack,
  companionAttack,
  summonFromAbility,
  summonedWeapons,
} from '~/utils/nimbleSummons'
import {
  abilityCounters,
  actionsLeft,
  actionsUsed,
  costLabel,
  costShort,
  counterCost,
  type CounterCost,
  usableOffTurn,
  stateNeeded,
  canSunder,
  dyingAttackSave,
  endTurn,
  expendJudgment,
  freeMove,
  afterAttack,
  critTriggerNames,
  armorNow,
  attackBonus,
  isBloodied,
  heal,
  takeDamage,
  GRAND_MECHANIST,
  manaCost,
  manaPool,
  noteMiss,
  zealotMax,
  payCost,
  refundActions,
  selfGains,
  spendMana,
  stealActions,
  stealState,
  sufferWound,
  shortMessage,
  heldInventions,
  operateInvention,
  poweredBy,
  resourceOnAttack,
  rollJudgment,
  spendActions,
  spendPower,
  startTurn,
  rage,
  addFreeFury,
  rageWhy,
  feedRage,
  hitDiceToHp,
  orderUpgrade,
  orderUpgradeNote,
  endRage,
  spendFury,
  usedUpLabel,
  initiativeShift,
  initiativeShiftReady,
  spendInitiativeShift,
  addDiceWhy,
  turnUsed,
  spendVicious,
  sureHits,
  viciousOpportunist,
  weaponMastery,
  resourceMove,
  LAST_MISS,
  UNLEASH,
  IMPROVISED,
  PREPARED,
  improvised,
  moveNeeds,
  chargedAttack,
  predatorTurn,
  nullified,
  spendNullify,
  deathbringer,
  spendDeathbringer,
  riderNotes,
  startDefending,
  stopDefending,
} from '~/utils/nimblePlay'
import {
  blur,
  exploitWeakness,
  intoTheFray,
  keepRampageRoll,
  maneuver,
  rampageRoll,
  startInterposing,
  stompy,
  swiftstrikeAlso,
  vengefulSpirit,
} from '~/utils/nimbleTracked'

/** Up to this many uses show as pips; larger pools (Lay on Hands) show a bar. */
export const MAX_PIPS = 10

export interface NimbleResultOptions {
  /** Called with each result message, after it is shown on the sheet. */
  onResult?: (message: string) => void
}

export interface AbilityCounterView {
  id: string
  name: string
  max: number
  used: number
  cost?: CounterCost
  text?: string
}

function resourcePattern(r: { name: string; ability: string; kind: string; diceName: string }) {
  const short = r.name
    .split(/\s+/)
    .map((w) => (/^(of|the|and)$/i.test(w) ? w.charAt(0).toLowerCase() : w.charAt(0).toUpperCase()))
    .join('')
  const dice = ['dice', 'power', 'judgment', 'rage'].includes(r.kind)
    ? `${r.diceName} Di(?:e|ce)`
    : ''
  const words = [r.name, r.ability]
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .concat(dice, short.length > 2 ? short : '')
    .filter(Boolean)
  return new RegExp(`\\b(?:${words.join('|')})\\b`)
}

const CLASS_REACTION = /^(?:\([^)]*\)\s*)?Reaction\b/
/** An ability usable as an action or a reaction (Reposition!): listed in both places. */
const ACTION_OR_REACTION = /^Action\/Reaction\b/
/** A reaction that casts a spell (Opportunistic Snark): the spell's own card casts it that way. */
const REACTION_CAST = /^Reaction \([^)]*\): you may cast [A-Z]/
const STARTS_AS_ACTION =
  /^(?:\([^)]*\)\s*)?(?:Action(?::|\/Reaction\b)|\d+ actions?:|Spend \d+ actions?\b|You may spend \d+ actions?\b)/
const WOUND_USE = /\byou may (?:gain|suffer) (?:1|a) Wound to (?!gain\b|double\b)/
const EXTRA_ACTIONS = /\byou may spend (\d+) additional actions? to\b/
const STEAL = /\bSteal up to (?:STR|DEX|INT|WIL) actions from your next turn\b/
const ATTACK_TEXT =
  /\b(?:[Aa]ttack (?:a target|ALL|your|with a|them\b|on your turn)|make (?:an?|\d+) (?:melee |ranged |weapon )?attacks?|[Ss]hoot\b|shooting\b|This attack\b)/
/** The Medium Companion's Protect Me! (Heroes p. 81): it attacks the creature you Defend against. */
const PROTECT_ME_STRIKE =
  /\bProtect Me!: when you Defend, your companion may first attack that creature for 1d4\+LVL damage\b/
const SET_HP_LVL = /\bSet their HP to (\d+)× your LVL\b/
const HIT_DICE_HP = /\bexpend any number of Hit Dice and set your HP to the sum rolled\b/
const COMBAT_DIE_MAX = /\bequal to the max value of your Combat Die\b/
const FREE_ATTACK = /\bmake (?:an?|\d+) (?:melee |ranged |weapon )?attacks?\b[^.]*\bfor free\b/i

/** Versatile Bowmaster's other dice for each bow (Heroes p. 30). */
const BOW_ALTERNATES: Record<string, { from: string; to: string }> = {
  Longbow: { from: '1d8', to: '2d4' },
  Crossbow: { from: '4d4', to: '2d8' },
}

const OPTIONAL_DICE = /\bmay roll \+(\d+)d(\d+)\b/

/** "1d4+2" with an optional "+1d4" of the same die becomes "2d4+2"; another die size is appended. */
function withMoreDice(dmg: string, extra: RegExpExecArray): string {
  const [, count = '1', sides = '0'] = extra
  const m = /^(\d+)d(\d+)(.*)$/.exec(dmg.trim())
  if (m && m[2] === sides) return `${Number(m[1]) + Number(count)}d${sides}${m[3]}`
  return `${dmg} +${count}d${sides}`
}

/** An ability used for its action cost; `amounts` lets the player pick how many (“Creative” Accounting). */
interface AbilityAction {
  name: string
  key: string
  desc: string
  attack: boolean
  costText: string
  short: boolean
  why: string
  use: () => void
  amounts?: number[]
  useAmount?: (n: number) => void
}

/** The next attack roll's carried changes (a free attack's odds, Rampage's roll…), none set. */
export const NO_NEXT_ATTACK = {
  flat: 0,
  clean: false,
  note: '',
  ignoreArmor: '',
  advantage: 0,
  primaryPlus: 0,
  noMiss: false,
  unrushed: false,
  crit: false,
  charged: false,
  markTimes: 1,
  times: 1,
  onHit: [] as string[],
  /** Rampage: the dice total this attack takes instead of rolling. */
  reuse: 0,
  /** A 2nd creature the hit also lands on (Multishot), said with the damage. */
  alsoHits: '',
  /** Damage added after armor (Torment's Lay on Hands points). */
  pure: 0,
  /** The Combat Tactic or Thrill of the Hunt move this attack already carries (1/attack). */
  rider: '',
}

/** A resource move that changes the attack it rides on (Heavy Strike, Incendiary Shot…). */
const RIDER_MOVE =
  /\b(?:a roll of your Combat Die|Reroll a missed attack|This attack does not miss on a 1)\b/

export function useNimbleActions(options: NimbleResultOptions = {}) {
  const { draft, canEdit, say } = useSheet<NimbleSheet>()
  const sheet = computed(() => draft.value.sheet)
  const resource = computed(() => sheetResource(sheet.value, draft.value.level))
  const resourceKey = computed(() =>
    resource.value?.ability ? abilityBaseName(resource.value.ability) : '',
  )
  const allyOffer = useNimbleAllyOffer()
  const ready = useState(`nimble-power-${draft.value.id}`, () => 0)
  const readied = computed(() => Math.min(ready.value, sheet.value.resource.count))
  const zeal = useState(`nimble-zealot-${draft.value.id}`, () => 0)
  const quarry = useState<'' | 'damage' | 'advantage'>(`nimble-quarry-${draft.value.id}`, () => '')
  const hasMark = computed(() =>
    sheet.value.abilities.some((a) => /\bmarked as your quarry\b.*\+LVL damage/.test(a.desc)),
  )
  const nextAttack = useState(`nimble-next-attack-${draft.value.id}`, () => ({ ...NO_NEXT_ATTACK }))
  const zealMax = computed(() => zealotMax(sheet.value))
  const zealot = computed(() => Math.min(zeal.value, zealMax.value))
  /** Blessed Aim: Zealot mana spent on lowering the target's armor a step each (not +5 radiant). */
  const aim = useState(`nimble-blessed-aim-${draft.value.id}`, () => 0)
  const blessedAim = computed(() => Math.min(aim.value, zealot.value))
  const prepaid = useState(`nimble-prepaid-${draft.value.id}`, () => 0)
  const paidUses = useState<string[]>(`nimble-paid-uses-${draft.value.id}`, () => [])
  const opportunity = useState(`nimble-opportunity-${draft.value.id}`, () => false)
  const situation = useAttackSituation()
  const target = useAttackTarget()
  const attackOdds = useAttackOdds()
  const { rerollable } = useAllyReroll()
  /** Heroic Ballad: +WIL damage on the attack an ally's Inspiration rerolled (set before the replay). */
  let balladDamage = 0

  /**
   * An attack takes the target's Condemn advantage; outside combat the Disadvantage
   * and Advantage steppers were for that one roll, so they go back to 0.
   */
  function spendTargetAdvantage() {
    if (target.value.condemned || target.value.glowing)
      target.value = { ...target.value, condemned: 0, glowing: false }
    if (!sheet.value.inEncounter) attackOdds.value = { disadvantage: 0, advantage: 0 }
  }

  /** A crit with an enchanted weapon sets the target Smoldering (Enchant Weapon). */
  function enchantCrit(): string {
    const e = weaponEnchantment(sheet.value)
    if (!e?.smoldering || target.value.smoldering) return ''
    target.value = { ...target.value, smoldering: true }
    return ` ${e.spell}: the target is Smoldering.`
  }
  const critReady = useCritReady()
  /** Trickshot: daggers the player throws on their next attack (they return at turn end). */
  const thrownDice = useState<Record<string, boolean>>(
    `nimble-thrown-${draft.value.id}`,
    () => ({}),
  )
  const trickshot = computed(() =>
    sheet.value.abilities.some((a) =>
      /\bWhen you throw a dagger, it returns to your hand\b/.test(a.desc),
    ),
  )
  /** Assist Me, My Friend!: the spirit's damage the player adds to their first melee attack this round. */
  const assistOn = useState(`nimble-assist-${draft.value.id}`, () => false)
  const assistDice = computed(() => {
    const spirit = sheet.value.summons.find((x) => x.def === 'lifebinding-spirit')
    const can = sheet.value.abilities.some((a) =>
      /\bWhenever you make your first melee attack each round, you may add your Lifebinding Spirit’s damage\b/.test(
        a.desc,
      ),
    )
    if (!spirit || !can || turnUsed(sheet.value, 'Assist Me@round')) return ''
    const stats = summonStats(sheet.value, draft.value.level, summonById('lifebinding-spirit')!)
    const die = spiritDie(sheet.value, draft.value.level, spirit.tier)
    return `${stats.diceMult}d${die}+${Math.max(0, sheet.value.stats.WIL)}`
  })
  /** Supercharge: mana spent on the next Thunderfang, +1d8 lightning each (taken yourself on a miss). */
  const charge = useState(`nimble-supercharge-${draft.value.id}`, () => 0)
  const chargeMax = computed(() =>
    sheet.value.abilities.some((a) => /\bSupercharge: spend up to WIL mana\b/.test(a.desc))
      ? Math.max(0, Math.min(sheet.value.stats.WIL, manaPool(sheet.value)))
      : 0,
  )
  function setCharge(n: number) {
    charge.value = Math.max(0, Math.min(chargeMax.value, Math.floor(n) || 0))
  }
  /** Versatile Bowmaster: bows the player rolls with their other dice. */
  const altDice = useState<Record<string, boolean>>(`nimble-alt-dice-${draft.value.id}`, () => ({}))
  const bowmaster = computed(() =>
    sheet.value.abilities.some((a) =>
      /\bwith a Longbow, you may roll 2d4 instead of 1d8\b/.test(a.desc),
    ),
  )
  /** Weapons whose optional extra dice the player turned on for their next attack. */
  const extraDice = useState<Record<string, boolean>>(
    `nimble-extra-dice-${draft.value.id}`,
    () => ({}),
  )
  watch(
    () => sheet.value.turnActive,
    (on, was) => {
      if (on !== was) {
        prepaid.value = 0
        paidUses.value = []
        opportunity.value = false
        situation.value = []
        attackOdds.value = { disadvantage: 0, advantage: 0 }
        nextAttack.value = { ...NO_NEXT_ATTACK }
        critReady.value = {}
      }
      // Sunder Armor lasts until your next turn; so does a Hampered set by a spell's Slowed.
      if (on && !was) {
        const t = target.value
        target.value = {
          ...t,
          sundered: false,
          hampered: t.hamperedUntilTurn ? false : t.hampered,
          hamperedUntilTurn: false,
        }
      }
    },
  )

  // A fight's statuses on the target, and the odds steppers, don't carry into the next one.
  watch(
    () => sheet.value.inEncounter,
    (now, before) => {
      if (now === before) return
      target.value = {
        ...target.value,
        sundered: false,
        smoldering: false,
        hampered: false,
        hamperedUntilTurn: false,
        condemned: 0,
        covered: false,
        distracted: false,
        bloodied: false,
        exploited: false,
        restrained: false,
        glowing: false,
      }
      attackOdds.value = { disadvantage: 0, advantage: 0 }
    },
  )

  /** The target's armor as it meets this attack (Core p. 14), with what bypasses it. */
  function armorFor(opts: { text?: string; melee?: boolean; ignore?: string; lighter?: boolean }) {
    const t = target.value
    const ignore =
      opts.ignore ||
      (opts.text && ignoresArmor(opts.text) ? 'ignores armor' : '') ||
      (opts.melee && t.sundered && canSunder(sheet.value, t.armor) ? 'Sunder Armor' : '')
    return { armor: t.armor, vulnerable: t.vulnerable, ignore, lighter: opts.lighter }
  }

  function spendAttackAction() {
    opportunity.value = false
    if (prepaid.value > 0) prepaid.value -= 1
    else if (sheet.value.inEncounter) spendActions(sheet.value)
  }

  const frenzyOpportunity = computed(
    () =>
      sheet.value.resource.active &&
      sheet.value.abilities.some((a) =>
        /\bWhile Raging, you can make opportunity attacks without disadvantage\b/.test(a.desc),
      ),
  )

  /** An "Action: Attack" ability paid for the next attack roll; "ignoring their armor" carries over. */
  function paidFor(cost: CounterCost | undefined, before: number, text = '', name = '') {
    if (!cost?.attack || actionsUsed(sheet.value) <= before) return
    prepaid.value += 1
    if (ignoresArmor(text))
      nextAttack.value = {
        ...nextAttack.value,
        ignoreArmor: abilityBaseName(name) || 'ignores armor',
      }
  }
  const held = computed(() => sheet.value.resource.rolls.reduce((a, b) => a + b, 0))
  const left = computed(() => actionsLeft(sheet.value))
  const noActions = computed(() => sheet.value.inEncounter && left.value === 0)
  const NO_ACTIONS = 'No actions left: they come back when your turn ends.'
  const NOT_TURN = 'Not your turn'
  /** Waiting for your turn in combat; outside combat anything can be rolled. */
  const offTurn = computed(() => sheet.value.inEncounter && !sheet.value.turnActive)
  const cond = computed(() =>
    conditionMods(sheet.value, situation.value, {
      ...attackOdds.value,
      condemned: (target.value.condemned ?? 0) + (target.value.glowing ? 1 : 0),
      covered: !!target.value.covered,
      restrained: !!target.value.restrained,
    }),
  )

  const formAttacks = computed(
    () => new Set(effectAttacks(sheet.value, draft.value.level).map((a) => a.name)),
  )
  const beastForm = computed(() => weaponlessForm(sheet.value))
  const formNoWeapons = computed(() => `No weapons in ${beastForm.value} form`)

  function report(message: string) {
    say(message)
    options.onResult?.(message)
  }

  const attacks = computed(() =>
    [
      ...sheet.value.attacks.map((a) => {
        const item = sheet.value.inventory.find((i) => i.name === a.name && i.custom)
        return (item && itemAttack(sheet.value, item, draft.value.level)) ?? a
      }),
      ...summonedWeapons(sheet.value, draft.value.level),
      ...effectAttacks(sheet.value, draft.value.level),
    ].map((base) => {
      // "may roll +1d4" (Thunder Gauntlets Prototype): the player opts in per attack.
      const optional = OPTIONAL_DICE.exec(base.props)
      const extraOn = !!optional && !!extraDice.value[base.name]
      const throwable =
        trickshot.value && /\bThrown\b/.test(base.props) && /dagger/i.test(base.name)
      const thrown = throwable && !!thrownDice.value[base.name]
      const dealt = extraOn ? { ...base, dmg: withMoreDice(base.dmg, optional) } : base
      const bowAlt = bowmaster.value ? BOW_ALTERNATES[base.name] : undefined
      const altOn = !!bowAlt && !!altDice.value[base.name]
      const thrownOr = thrown ? { ...dealt, melee: false } : dealt
      const w = altOn
        ? { ...thrownOr, dmg: thrownOr.dmg.replace(bowAlt!.from, bowAlt!.to) }
        : thrownOr
      const recoil = (dice: number[]) => {
        if (!extraOn) return ''
        extraDice.value = { ...extraDice.value, [base.name]: false }
        const ones = dice.filter((d) => d === 1).length
        if (!ones) return ''
        addCondition(sheet.value, 'Prone')
        return ` ${ones === 1 ? 'A 1' : `${ones} 1s`} on the dice: you're pushed back ${ones} space${ones === 1 ? '' : 's'} and knocked Prone.`
      }
      const res = sheet.value.resource
      const weapon = weaponByName(w.name)
      const strAttack = weapon ? weapon.stat === 'STR' : w.melee
      const fury =
        resource.value?.kind === 'rage' && res.active && strAttack
          ? res.rolls.reduce((a, b) => a + b, 0)
          : 0
      const die = resource.value?.die ?? res.die
      // Swift Fists and the like say so in the weapon's properties.
      const next = nextAttack.value
      const oa = opportunity.value && prepaid.value > 0
      const rushed =
        oa || /no rushed/i.test(w.props) || next.clean || next.unrushed ? 0 : sheet.value.rushed
      const oaDisadvantage = oa && !frenzyOpportunity.value ? 1 : 0
      const own = (pattern: RegExp) => sheet.value.abilities.some((a) => pattern.test(a.desc))
      const ambush =
        sheet.value.inEncounter &&
        !sheet.value.uses['Ambusher@encounter']?.used &&
        own(/\bGain advantage on the first attack you make each encounter\b/)
      const pain =
        isBloodied(sheet.value) &&
        sheet.value.rushed === 0 &&
        own(/\bWhile you are Bloodied, gain advantage on the first attack you make each turn\b/)
      const edge = [hasMark.value && quarry.value === 'advantage', ambush, pain].filter(
        Boolean,
      ).length
      const uncovered = predatorTurn(sheet.value) && !!weapon && !!target.value.covered ? 1 : 0
      const odds =
        next.clean || nullified(sheet.value)
          ? -cond.value.advantage - (next.advantage ?? 0) - edge
          : rushed +
            cond.value.disadvantage +
            oaDisadvantage -
            (next.advantage ?? 0) -
            edge -
            uncovered
      const meleeOnly = oa && !w.melee
      const handless = !!beastForm.value && !formAttacks.value.has(base.name)
      const perRound = /\(1\/round\)/.test(w.props) ? `${w.name}@round` : ''
      const roundUsed = !!perRound && !!sheet.value.uses[perRound]?.used
      const r = resource.value
      const powered = poweredBy(r, w.props) && readied.value > 0
      const judged = r?.kind === 'judgment' && w.melee && held.value > 0
      const note =
        r?.kind === 'rage' && strAttack
          ? res.active
            ? `${r.name}: +${fury} Fury`
            : 'Not raging'
          : r?.kind === 'judgment' && w.melee
            ? held.value
              ? `${r.diceName} Dice held: +${held.value} radiant`
              : `No ${r.diceName} Dice held`
            : r?.kind === 'crit'
              ? res.count === 0
                ? `${r.name}: +${r.roll}d${r.die} on a crit`
                : `${r.name} used this turn`
              : ''
      const sneak = r?.kind === 'crit' && res.count === 0 ? note : ''
      const bonus = attackBonus(sheet.value, draft.value.level, w, held.value)
      const enchant = weaponEnchantment(sheet.value)
      const zealous = w.melee && zealMax.value > 0
      const zealSpent = zealous ? zealot.value : 0
      const zealDamage = zealous ? (zealot.value - blessedAim.value) * 5 : 0
      const aimed = zealous ? blessedAim.value : 0
      const quarryFlat =
        hasMark.value && quarry.value === 'damage' ? draft.value.level * (next.markTimes ?? 1) : 0
      const flat = bonus.flat + quarryFlat + next.flat
      const mastery = weaponMastery(sheet.value, weapon?.type ?? '')
      const pierce = mastery.piercing && target.value.armor === 'medium' ? 'Piercing Mastery' : ''
      const slash = mastery.slashing && target.value.armor === 'none'
      const predator = predatorTurn(sheet.value) && !!weapon ? 'Primal Predator' : ''
      const armorMet = armorFor({
        text: w.props,
        melee: w.melee,
        ignore: next.ignoreArmor || pierce || predator,
      })
      const armor = aimed ? { ...armorMet, armor: armorStepsDown(armorMet.armor, aimed) } : armorMet
      const diceDmg = `${w.flat !== undefined ? '' : w.dmg}${powered ? `+${readied.value}d${die}` : ''}`
      const rolledDice = fury + (judged ? held.value : 0)
      const has = (pattern: RegExp) => sheet.value.abilities.some((a) => pattern.test(a.desc))
      const unerring =
        w.melee &&
        held.value > 0 &&
        has(/\bIncrease your primary die rolls on melee attacks by 1\b/)
      const situational = [
        hasMark.value && quarry.value === 'advantage' ? 'advantage vs quarry' : '',
        quarryFlat ? `+${quarryFlat} vs quarry` : '',
        isBloodied(sheet.value) &&
        sheet.value.rushed === 0 &&
        has(/\bWhile you are Bloodied, gain advantage on the first attack you make each turn\b/)
          ? 'advantage (Pain Sharpens the Mind)'
          : '',
        unerring ? '+1 primary die (Unerring Judgment)' : '',
        !sheet.value.uses['Ambusher@encounter']?.used &&
        sheet.value.inEncounter &&
        has(/\bGain advantage on the first attack you make each encounter\b/)
          ? 'advantage (Ambusher)'
          : '',
        next.note,
      ].filter(Boolean)
      const burning = has(/\bDouble any fire damage you deal\b/) ? 'fire' : ''
      const charged = !!next.charged
      const finish = (miss: boolean, crit: boolean) => {
        // Torment's points go into damage dealt (Heroes p. 75): a miss keeps them for the next hit.
        nextAttack.value = { ...NO_NEXT_ATTACK, pure: miss ? (next.pure ?? 0) : 0 }
        spendNullify(sheet.value)
        if (has(/\bGain advantage on the first attack you make each encounter\b/))
          sheet.value.uses['Ambusher@encounter'] = { used: 1 }
        const help = spendHelp(sheet.value)
        spendTargetAdvantage()
        return sheet.value.ownDice
          ? help
          : help +
              afterAttack(sheet.value, draft.value.level, {
                melee: w.melee,
                miss,
                crit,
                quarry: hasMark.value && !!quarry.value,
                charged,
                targetMaxHp: target.value.maxHp,
              }) +
              (crit && !miss ? enchantCrit() : '')
      }
      return {
        name: w.name,
        props: w.props,
        dmg:
          (w.flat !== undefined ? `${w.flat} (${w.dmg} to hit)` : w.dmg) +
          (fury ? ` +${fury}` : '') +
          (powered ? ` +${readied.value}d${die}` : '') +
          (judged ? ` +${held.value}` : '') +
          (flat ? ` +${flat}` : '') +
          (zealDamage ? ` +${zealDamage}` : ''),
        armorDmg: armorDice(diceDmg, armor, rolledDice),
        critBy: [
          ...critTriggerNames(sheet.value, {
            melee: w.melee,
            quarry: hasMark.value && !!quarry.value,
          }),
          r?.kind === 'crit' && res.count === 0 ? r.name : '',
          w.onCrit?.length ? `${w.name} on-crit damage` : '',
          w.name === 'Sting' ? 'Sting' : '',
          enchant?.smoldering ? enchant.spell : '',
        ].filter(Boolean),
        critReady: !!critReady.value[`w:${w.name}`],
        optionalDice: optional ? `+${optional[1]}d${optional[2]}` : '',
        extraOn,
        throwable,
        thrown,
        supercharge: w.name === 'Thunderfang' && chargeMax.value > 0,
        assist: w.melee ? assistDice.value : '',
        assistOn: w.melee && assistOn.value,
        toggleAssist: () => {
          if (canEdit.value) assistOn.value = !assistOn.value
        },
        altDice: bowAlt ? bowAlt.to : '',
        altOn,
        toggleAlt: () => {
          if (canEdit.value) altDice.value = { ...altDice.value, [base.name]: !altOn }
        },
        toggleThrow: () => {
          if (canEdit.value) thrownDice.value = { ...thrownDice.value, [base.name]: !thrown }
        },
        toggleExtra: () => {
          if (canEdit.value) extraDice.value = { ...extraDice.value, [base.name]: !extraOn }
        },
        /** The player rolled a crit themselves: set off what the app would have, once. */
        crit: () => {
          if (!canEdit.value || !spendCrit(critReady, `w:${w.name}`)) return
          const notes = [
            afterAttack(sheet.value, draft.value.level, {
              melee: w.melee,
              miss: false,
              crit: true,
              quarry: hasMark.value && !!quarry.value,
              targetMaxHp: target.value.maxHp,
            }).trim(),
          ]
          if (r?.kind === 'crit' && res.count === 0) {
            res.count = 1
            notes.push(`${r.name}: add ${r.roll}d${r.die} (used this turn).`)
          }
          if (w.onCrit?.length) notes.push(`Add ${w.onCrit.join(' + ')}.`)
          notes.push(enchantCrit().trim())
          notes.push(
            afterEffectAttack(sheet.value, draft.value.level, w.name, {
              miss: false,
              crit: true,
            }).note.trim(),
          )
          report(`${w.name} crit! ${notes.filter(Boolean).join(' ') || 'Nothing else triggers.'}`)
        },
        armorWhy: armorDiceWhy(diceDmg || w.dmg, armor),
        boost: [
          oa && !oaDisadvantage ? 'Opportunity Attack (no disadvantage: Opportunistic Frenzy)' : '',
          note,
          ...bonus.notes,
          ...situational,
        ]
          .filter(Boolean)
          .join(' · '),
        oddsWhy: oddsReasons(rushed, cond.value, oaDisadvantage ? 'Opportunity Attack' : ''),
        zealot: zealous,
        aimed,
        melee: w.melee,
        handless,
        roundUsed,
        rushed: Math.max(0, odds),
        advantage: Math.max(0, -odds),
        poweredBy: poweredBy(r, w.props),
        mishap: poweredBy(r, w.props) ? WEAPON_MISHAPS[w.name] : undefined,
        blocked:
          !!cond.value.incapacitated ||
          handless ||
          meleeOnly ||
          roundUsed ||
          ((noActions.value || offTurn.value) && prepaid.value === 0),
        why: cond.value.incapacitated
          ? cond.value.incapacitated
          : handless
            ? formNoWeapons.value
            : roundUsed
              ? 'Used this round'
              : meleeOnly
                ? 'Opportunity attacks are melee'
                : prepaid.value > 0
                  ? ''
                  : offTurn.value
                    ? NOT_TURN
                    : noActions.value
                      ? 'No actions left'
                      : '',
        roll: () =>
          rerollable(
            'attack',
            () => {
              if (!canEdit.value) return
              const onTurn = sheet.value.turnActive && !oa
              if (cond.value.incapacitated)
                return report(`${w.name}: you are ${cond.value.incapacitated} and can’t act.`)
              if (handless) return report(`${w.name}: ${formNoWeapons.value}.`)
              if (meleeOnly)
                return report(`${w.name}: an opportunity attack has to be a melee attack.`)
              if (roundUsed) return report(`${w.name}: once per round.`)
              if (offTurn.value && prepaid.value === 0)
                return report(
                  `${w.name}: not your turn. Start your turn to attack (reactions still work).`,
                )
              if (noActions.value && prepaid.value === 0) return report(NO_ACTIONS)
              if (perRound) sheet.value.uses[perRound] = { used: 1 }
              if (sheet.value.ownDice) {
                const notes: string[] = []
                if (powered && readied.value > 0) {
                  const n = Math.min(readied.value, res.count)
                  res.count -= n
                  ready.value = 0
                  notes.push(
                    `spent ${n} ${r?.diceName} ${n === 1 ? 'Die' : 'Dice'}, add ${n}d${die}; mishap if any die rolls ${n} or less`,
                  )
                }
                if (judged) notes.push(`${expendJudgment(sheet.value)} Add it on a hit`)
                if (fury) notes.push(`add ${fury} Fury`)
                if (flat) notes.push(`add ${flat}`)
                if (situational.length) notes.push(situational.join(', '))
                if (zealSpent) {
                  const n = zealot.value
                  spendMana(sheet.value, n)
                  zeal.value = 0
                  aim.value = 0
                  notes.push(
                    `Zealot: spent ${n} mana${zealDamage ? `; on a hit add +${zealDamage} radiant` : ''}${aimed ? `; Blessed Aim: treat its armor ${aimed} step${aimed === 1 ? '' : 's'} lighter` : ''}`,
                  )
                }
                if (thrown) {
                  thrownDice.value = { ...thrownDice.value, [base.name]: false }
                  notes.push(
                    'Trickshot: on a hit it ricochets to another creature within 2 spaces for half the damage',
                  )
                }
                if (w.melee && assistOn.value && assistDice.value)
                  notes.push(`Assist Me, My Friend!: add your spirit's ${assistDice.value}`)
                if (w.melee && sheet.value.inEncounter)
                  sheet.value.uses['Assist Me@round'] = { used: 1 }
                assistOn.value = false
                if (w.onHit?.length) notes.push(`on a hit, add ${w.onHit.join(' + ')}`)
                if (next.pure) notes.push(`on a hit, add ${next.pure} Torment (after armor)`)
                const mandate = spendAllyEffect(sheet.value, 'mandate')
                if (mandate)
                  notes.push(
                    `${mandate.from}’s Shining Mandate: roll a d${mandate.value ?? 6} and add it on a hit`,
                  )
                if (w.onCrit?.length) notes.push(`on a crit, add ${w.onCrit.join(' + ')}`)
                if (enchant?.smoldering)
                  notes.push(
                    `on a crit, press It crit: the target is Smoldering (${enchant.spell})`,
                  )
                if (sneak)
                  notes.push(`on a crit, add ${r?.roll}d${r?.die} Sneak Attack and mark it used`)
                const vicious = viciousOpportunist(
                  sheet.value,
                  draft.value.level,
                  w,
                  !!target.value.distracted || !!target.value.exploited,
                )
                if (vicious) {
                  spendVicious(sheet.value, vicious)
                  notes.push(
                    'on a hit, Vicious Opportunist sets the Primary Die to its max: a crit (press It crit)',
                  )
                }
                if (deathbringer(sheet.value, w.melee, !!target.value.bloodied)) {
                  spendDeathbringer(sheet.value)
                  notes.push('Deathbringer’s Touch: this attack is an automatic critical hit')
                }
                if (sureHits(sheet.value))
                  notes.push('this round a 1 doesn’t miss and you crit on 1 below the max')
                if (slash) notes.push('a 1 doesn’t miss this unarmored target (Slashing Mastery)')
                if (mastery.bludgeoning && target.value.armor === 'heavy')
                  notes.push(
                    'on a Primary Die of 7 or more, ignore its Heavy armor (Bludgeoning Mastery)',
                  )
                const ended = endEffects(sheet.value, 'attack')
                finish(false, false)
                spendAttackAction()
                if (onTurn) sheet.value.rushed += 1
                else feedRage(sheet.value)
                critReady.value = { ...critReady.value, [`w:${w.name}`]: 1 }
                const rush =
                  odds > 0
                    ? ` with ${odds}× disadvantage`
                    : odds < 0
                      ? ` with ${-odds}× advantage`
                      : ''
                return report(
                  `${w.name}: attack made; roll ${w.flat !== undefined ? `${w.dmg} to hit, ${w.flat} damage` : w.dmg}${rush} yourself.${notes.length ? ` ${notes.join('. ')}.` : ''}${armorRule(armor)}${ended}${extraOn ? ` Each 1 you roll pushes you back 1 space and knocks you Prone.${recoil([])}` : ''}`,
                )
              }
              const expr = parseDice(w.dmg)
              if (!expr) return say(`${w.name}: “${w.dmg}” isn’t a dice expression like 1d12+3`)
              const vicious = viciousOpportunist(
                sheet.value,
                draft.value.level,
                w,
                !!target.value.distracted || !!target.value.exploited,
              )
              const sure = sureHits(sheet.value)
              const doom = deathbringer(sheet.value, w.melee, !!target.value.bloodied)
              const result: NimbleRoll = next.reuse
                ? {
                    miss: false,
                    crit: false,
                    total: next.reuse + expr.mod,
                    bonus: 0,
                    dice: [next.reuse],
                  }
                : rollNimble(expr, null, Math.random, odds, {
                    primaryMax: !!vicious || !!next.crit || doom,
                    noMiss: sure || slash || !!next.noMiss || !!next.crit || doom,
                    critRange: sure ? 1 : 0,
                    primaryPlus: (next.primaryPlus ?? 0) + (unerring ? 1 : 0),
                  })
              if (!next.reuse && !result.miss) keepRampageRoll(sheet.value, result.total - expr.mod)
              const viciousNote =
                (vicious && !result.miss ? spendVicious(sheet.value, vicious) : '') +
                (doom ? spendDeathbringer(sheet.value) : '')
              if (w.flat !== undefined && !result.miss) result.total = w.flat
              if (fury && !result.miss) {
                result.total += fury
                result.bonus = fury
              }
              const assisting = w.melee && assistOn.value ? assistDice.value : ''
              const charged = w.name === 'Thunderfang' ? Math.min(charge.value, chargeMax.value) : 0
              if (charged) {
                spendMana(sheet.value, charged)
                charge.value = 0
              }
              const overload =
                charged && result.miss
                  ? (() => {
                      const back = rollRiders([`${charged}d8 lightning`])
                      return ` Supercharge: spent ${charged} mana; the miss strikes you for ${back.total} lightning. ${takeDamage(sheet.value, back.total, draft.value.level)}`.trimEnd()
                    })()
                  : charged
                    ? ` Supercharge: spent ${charged} mana.`
                    : ''
              if (w.melee && sheet.value.inEncounter)
                sheet.value.uses['Assist Me@round'] = { used: 1 }
              assistOn.value = false
              const mandate = spendAllyEffect(sheet.value, 'mandate')
              const ballad = result.miss ? 0 : balladDamage
              balladDamage = 0
              const riders = result.miss
                ? { total: 0, note: '' }
                : rollRiders(
                    [
                      ...(assisting ? [`${assisting} spirit`] : []),
                      ...(charged ? [`${charged}d8 lightning`] : []),
                      ...(w.onHit ?? []),
                      ...(next.onHit ?? []),
                      ...(mandate ? [`1d${mandate.value ?? 6} Shining Mandate`] : []),
                      ...(result.crit ? (w.onCrit ?? []) : []),
                    ],
                    Math.random,
                    burning,
                  )
              result.total += riders.total
              let zealNote = ''
              if (zealSpent) {
                const n = zealot.value
                spendMana(sheet.value, n)
                zeal.value = 0
                aim.value = 0
                zealNote = ` Zealot: spent ${n} mana${result.miss || !zealDamage ? '' : `, +${zealDamage} radiant`}${aimed ? `, Blessed Aim: the target's armor ${aimed} step${aimed === 1 ? '' : 's'} lighter` : ''}.`
                if (!result.miss) result.total += zealDamage
              }
              if (result.miss) noteMiss(sheet.value)
              else result.total += flat + ballad
              if (!result.miss && (next.times ?? 1) > 1) result.total *= next.times
              const extra = resourceOnAttack(sheet.value, draft.value.level, w, result, ready.value)
              if (poweredBy(resource.value, w.props)) ready.value = 0
              const form = afterEffectAttack(sheet.value, draft.value.level, w.name, result)
              result.total += form.extra
              const after =
                form.note +
                afterSummonedAttack(sheet.value, draft.value.level, w.name, result) +
                endEffects(sheet.value, 'attack')
              const dying = dyingAttackSave(sheet.value)
                ? ' Dying: DC 10 STR save or take 1 Wound.'
                : ''
              const triggers = finish(result.miss, result.crit)
              const mods = (w.flat ?? expr.mod) + flat + ballad + zealDamage
              const crush =
                mastery.bludgeoning && target.value.armor === 'heavy' && (result.dice[0] ?? 0) >= 7
              const hit = armorHit(
                result.total + extra.extra,
                mods,
                crush ? { ...armor, ignore: 'Bludgeoning Mastery' } : armor,
                result.crit,
              )
              const hints = situational.length ? ` (${situational.join(', ')})` : ''
              if (thrown) thrownDice.value = { ...thrownDice.value, [base.name]: false }
              const harrow =
                w.name === 'Bonescythe' &&
                !result.miss &&
                sheet.value.abilities.some((a) => abilityBaseName(a.name) === 'Grim Harrow')
                  ? ` Grim Harrow: divide the dice (${result.dice.join(', ')}, each +${sheet.value.stats.DEX} necrotic) among adjacent targets within Reach.`
                  : ''
              const pure = !result.miss ? (next.pure ?? 0) : 0
              if (pure) hit.damage += pure
              const pureNote = pure ? ` (+${pure} Torment, ignoring armor)` : ''
              const second = next.alsoHits && !result.miss ? ` ${next.alsoHits} ${hit.damage}.` : ''
              const ricochet =
                thrown && !result.miss
                  ? ` Trickshot: it ricochets to another creature within 2 spaces for ${Math.floor(hit.damage / 2)}; the dagger returns at the end of your turn.`
                  : ''
              const message = result.miss
                ? `${w.name}: miss (first die rolled a 1)${hints}.${overload}${zealNote}${extra.note}${after}${triggers}${dying}${recoil(result.dice)}`
                : `${w.name}: ${hit.damage} damage${pureNote}${hit.note}${riders.note}${result.crit ? ' · critical' : ''}${
                    result.bonus
                      ? ` (incl. ${result.bonus} ${resource.value?.diceName.toLowerCase() || 'bonus'})`
                      : ''
                  }${hints}.${overload}${viciousNote}${zealNote}${extra.note}${ricochet}${second}${harrow}${after}${triggers}${dying}${recoil(result.dice)}`
              // The tray's total: every bonus, the crit, armor and vulnerability, not just the dice.
              showOutcome({ label: w.name, total: result.miss ? 0 : hit.damage, detail: message })
              report(message)
              spendAttackAction()
              if (onTurn) sheet.value.rushed += 1
              else feedRage(sheet.value)
            },
            report,
            (n) => (balladDamage = n),
          ),
      }
    }),
  )

  const opportunityOptions = computed(() => {
    const used = sheet.value.reactionsUsed.includes('Opportunity Attack')
    const paid = used && opportunity.value && prepaid.value > 0
    return attacks.value
      .filter((w) => w.melee)
      .map((w) => ({
        name: w.name,
        dmg: w.dmg,
        odds: (frenzyOpportunity.value ? 0 : 1) + cond.value.disadvantage,
        why: cond.value.incapacitated
          ? cond.value.incapacitated
          : w.handless
            ? formNoWeapons.value
            : (used && !paid) || w.roundUsed
              ? 'Used this round'
              : !paid && left.value === 0
                ? 'No actions left'
                : '',
        roll: () => {
          if (!canEdit.value) return
          if (w.roundUsed) return report(`${w.name}: once per round.`)
          if (w.handless) return report(`${w.name}: ${formNoWeapons.value}.`)
          if (!paid) {
            if (used || left.value === 0) return report(NO_ACTIONS)
            toggleReaction('Opportunity Attack')
          }
          attacks.value.find((a) => a.name === w.name)?.roll()
        },
      }))
  })

  const limitedNames = computed(
    () =>
      new Set(
        abilityCounters(sheet.value, draft.value.level).map((e) => abilityBaseName(e.ability.name)),
      ),
  )

  const classReactions = computed(() =>
    sheet.value.abilities
      .filter(
        (a) =>
          (CLASS_REACTION.test(a.desc) || ACTION_OR_REACTION.test(a.desc)) &&
          !REACTION_CAST.test(a.desc) &&
          !limitedNames.value.has(abilityBaseName(a.name)) &&
          !summonBySource(abilityBaseName(a.name)),
      )
      .map((a) => ({
        name: abilityBaseName(a.name),
        desc: a.desc.replace(/^(?:Action\/)?Reaction\s*/, ''),
      })),
  )

  /**
   * Shield Expert's second Defend needs a shield worn ("While wearing a shield"); a sheet from
   * before Equip, with nothing marked worn, counts any shield it carries.
   */
  const wearsShield = computed(() => {
    const s = sheet.value
    const tracked = tracksWorn(s)
    return s.inventory.some((i) => (!tracked || i.worn) && armorPiece(s, i)?.shield)
  })

  function reactionMax(name: string): number {
    const expert =
      name === 'Defend' &&
      sheet.value.abilities.some((a) => /\byou may Defend 2× each round\b/.test(a.desc)) &&
      wearsShield.value
    return expert ? 2 : 1
  }

  function reactionCount(name: string): number {
    return sheet.value.reactionsUsed.filter((n) => n === name).length
  }

  /** Peerless Hunter: the Defend being taken is against the hero's quarry. */
  const defendingQuarry = ref(false)
  const peerless = computed(() =>
    sheet.value.abilities.some((a) =>
      /\bYou can Defend against your quarry for free\b/.test(a.desc),
    ),
  )

  function freeReaction(name: string): boolean {
    const texts = sheet.value.abilities.map((a) => a.desc)
    if (name === 'Defend' && defendingQuarry.value && peerless.value) return true
    if (name === 'Interpose') return texts.some((t) => /\bYou can Interpose for free\b/.test(t))
    return (
      name === 'Defend' &&
      sheet.value.reactionsUsed.includes('Interpose') &&
      texts.some((t) => /\bDefend for free whenever you Interpose\b/.test(t))
    )
  }

  function reactionExtras(name: string): string {
    const notes: string[] = []
    for (const a of sheet.value.abilities) {
      const own = abilityBaseName(a.name)
      const temp = new RegExp(
        `\\bWhenever you ${name}, gain temp HP equal to your (STR|DEX|INT|WIL)\\b`,
      ).exec(a.desc)?.[1] as keyof NimbleSheet['stats'] | undefined
      if (temp) {
        const amount = Math.max(0, sheet.value.stats[temp])
        sheet.value.tempHp = Math.max(sheet.value.tempHp, amount)
        notes.push(`${own}: ${amount} temp HP.`)
      }
      const strike = new RegExp(
        `\\bWhen you ${name}, you may first make an unarmed strike\\b[^.]*\\bfor free\\b`,
      )
      if (strike.test(a.desc)) {
        prepaid.value += 1
        notes.push(`${own}: your next attack roll is free.`)
      }
      if (name === 'Defend' && PROTECT_ME_STRIKE.test(a.desc)) {
        const level = draft.value.level
        notes.push(
          sheet.value.ownDice
            ? `${own} (Protect Me!): your companion first attacks the attacker: roll 1d4+${level}.`
            : `${own} (Protect Me!): your companion first attacks the attacker for ${rollDie(4) + level} damage (1d4+${level}).`,
        )
        continue
      }
      if (temp || strike.test(a.desc) || /\(\d+\/(?:turn|round|encounter)\)/.test(a.desc)) continue
      const rider = new RegExp(
        `(?:^|[.!]\\s)((?:When(?:ever)? you ${name}\\b|You are [^.]* while ${name.replace(/e$/, '')}ing\\b)[^.]*\\.)`,
      ).exec(a.desc)?.[1]
      if (rider) notes.push(`${own}: ${rider}`)
    }
    return notes.length ? ` ${notes.join(' ')}` : ''
  }

  const reactions = computed(() =>
    [...REACTIONS, ...classReactions.value].map((r) => {
      const count = reactionCount(r.name)
      const max = reactionMax(r.name)
      const used = count >= max
      const free = freeReaction(r.name)
      const form = reactionBarredBy(sheet.value, r.name)
      return {
        ...r,
        desc:
          r.name === 'Defend'
            ? `${r.desc} Your Armor is ${armorNow(sheet.value, draft.value.level).value}.`
            : r.desc,
        used,
        free,
        costText: `${free ? 'Free' : 'Costs 1 action'}${max > 1 ? ` · ${max - count} of ${max} left` : ''}`,
        barred: form ? `Not as a ${form}` : '',
        blocked: !used && (!!form || (!free && left.value === 0)),
      }
    }),
  )

  const rerollKey = (source: string, name: string) => `${source}~${name}@reaction`
  const rerollsWith = (source: string, name: string) =>
    sheet.value.uses[rerollKey(source, name)]?.used ?? 0

  const reroll = computed(() => {
    const r = forceReroll(sheet.value)
    if (!r) return null
    const short = manaPool(sheet.value) < r.mana ? `Needs ${r.mana} mana` : ''
    return {
      ...r,
      options: (['Defend', 'Interpose'] as const).map((name) => {
        const view = reactions.value.find((x) => x.name === name)
        const taken = reactionCount(name) > 0
        const rerolled = taken && rerollsWith(r.name, name) >= reactionCount(name)
        const why =
          short ||
          (rerolled
            ? `Already rerolled with this ${name}`
            : taken
              ? ''
              : view?.barred || (view?.blocked ? 'No actions left' : ''))
        return {
          name,
          taken,
          label: taken ? `With the ${name} you took` : `${name} and reroll`,
          why,
        }
      }),
    }
  })

  function forceRerollWith(name: 'Defend' | 'Interpose') {
    const r = reroll.value
    if (!canEdit.value || !r) return
    const option = r.options.find((o) => o.name === name)
    if (!option) return
    if (option.why) return report(`${r.name}: ${option.why}.`)
    const paid = option.taken ? 'already taken' : toggleReaction(name, true)
    if (paid === null) return
    spendMana(sheet.value, r.mana)
    sheet.value.uses[rerollKey(r.name, name)] = { used: rerollsWith(r.name, name) + 1 }
    report(
      `${r.name}: ${draft.value.name} forces the attacker to reroll and keeps either result (${name} ${paid}, spent ${r.mana} mana).`,
    )
  }

  /**
   * Uses a reaction, or undoes it when it's already used. Returns what using it
   * cost ("free", "spent 1 action"), or null when nothing was spent. `quiet`
   * leaves the result message to the caller (Help names its ally instead).
   */
  function toggleReaction(name: string, quiet = false): string | null {
    if (!canEdit.value) return null
    const used = sheet.value.reactionsUsed
    const attack = name === 'Opportunity Attack'
    const free = freeReaction(name)
    if (reactionCount(name) >= reactionMax(name)) {
      if (attack) opportunity.value = false
      const at = used.lastIndexOf(name)
      sheet.value.reactionsUsed = used.filter((_, i) => i !== at)
      if (name === 'Defend') stopDefending(sheet.value)
      if (!free) refundActions(sheet.value, 1)
      if (attack) prepaid.value = Math.max(0, prepaid.value - 1)
      return null
    }
    const form = reactionBarredBy(sheet.value, name)
    if (form) {
      report(`${name}: not as a ${form}.`)
      return null
    }
    if (!free && left.value === 0) {
      report(NO_ACTIONS)
      return null
    }
    used.push(name)
    if (name === 'Interpose') startInterposing(sheet.value)
    const block = name === 'Defend' ? armorNow(sheet.value, draft.value.level).value : null
    if (block !== null) startDefending(sheet.value, block)
    if (!free) spendActions(sheet.value)
    const paid = free ? 'free' : 'spent 1 action'
    const text = sheet.value.abilities.find((a) => abilityBaseName(a.name) === name)?.desc ?? ''
    const judgment = /\bexpend your Judgment Dice\b/i.test(text)
      ? ` ${expendJudgment(sheet.value)}`
      : ''
    const extras =
      (block === null ? '' : ` The next hit you take is reduced by your Armor (${block}).`) +
      reactionExtras(name) +
      orderUpgradeNote(sheet.value, name)
    if (!attack) {
      if (!quiet) report(`${name}: ${paid}.${judgment}${extras}`)
      return paid
    }
    prepaid.value += 1
    opportunity.value = true
    report(`${name}: ${paid}; roll a melee attack next, it costs no more.`)
    return paid
  }

  /**
   * Lay on Hands: spend `n` points to heal yourself or an ally; with Torment you heal yourself
   * twice as much and others half, or add the points to your next hit, ignoring armor.
   */
  function layOnHands(
    counter: AbilityCounterView,
    name: string,
    n: number,
    how: 'self' | 'ally' | 'harm',
  ) {
    if (!canEdit.value || n < 1) return
    const torment = sheet.value.abilities.some((a) =>
      /\bYour Lay on Hands heals you for twice as much, and others for half as much\b/.test(a.desc),
    )
    if (how === 'harm') {
      sheet.value.uses[counter.id] = { ...sheet.value.uses[counter.id], used: counter.used + n }
      nextAttack.value = { ...nextAttack.value, pure: (nextAttack.value.pure ?? 0) + n }
      return report(
        `Torment: ${n} Lay on Hands points go into your next hit (+${n}, ignoring armor).`,
      )
    }
    spend(counter, name, n)
    const amount = how === 'self' ? (torment ? 2 * n : n) : torment ? Math.floor(n / 2) : n
    if (how === 'self') heal(sheet.value, amount)
    report(
      how === 'self'
        ? `Lay on Hands: you heal ${amount}${torment ? ' (Torment: ×2)' : ''}: ${sheet.value.hp}/${sheet.value.hpMax} HP.`
        : `Lay on Hands: your ally heals ${amount}${torment ? ' (Torment: half)' : ''}.`,
    )
  }

  /** Defend against the hero's quarry: free with Peerless Hunter. */
  function defendQuarry() {
    defendingQuarry.value = true
    try {
      const paid = toggleReaction('Defend', true)
      if (paid) report(`Defend against your quarry: ${paid} (Peerless Hunter).`)
    } finally {
      defendingQuarry.value = false
    }
  }

  /** No Escape: a ranged opportunity attack when an ally makes one (1 action, with disadvantage). */
  function noEscape() {
    if (!canEdit.value) return
    if (left.value === 0) return report(NO_ACTIONS)
    spendActions(sheet.value)
    prepaid.value += 1
    nextAttack.value = {
      ...nextAttack.value,
      advantage: (nextAttack.value.advantage ?? 0) - 1,
      note: 'No Escape: ranged opportunity attack (disadvantage)',
    }
    report(
      'No Escape: spent 1 action; roll a ranged attack against the same target next (with disadvantage).',
    )
  }

  const linkedTo = computed(() => (resource.value ? resourcePattern(resource.value) : null))

  const abilities = computed(() =>
    abilityCounters(sheet.value, draft.value.level)
      // The class resource panel already counts this one.
      .filter(
        ({ ability }) =>
          abilityBaseName(ability.name) !== resourceKey.value &&
          !resource.value?.moves.some((m) => m.name === abilityBaseName(ability.name)),
      )
      .map(({ ability, counters }) => {
        const key = abilityBaseName(ability.name)
        const tinkered = improvised(sheet.value, key)
        const views = counters.map((c) => {
          const left = tinkered.free ? Math.max(1, c.max - c.used) : c.max - c.used
          const cost = tinkered.prepared ? undefined : c.cost
          return {
            ...c,
            cost,
            left,
            pips: c.max <= MAX_PIPS,
            pct: Math.round((left / c.max) * 100),
            costText: costLabel(cost),
            short: costShort(sheet.value, cost),
            /** 'Not your turn' while waiting in combat, unless it's free or a reaction. */
            notNow: offTurn.value && !usableOffTurn(c.cost, c.text || ability.desc) ? NOT_TURN : '',
            /** What its text needs that isn't so ("While Dying"). */
            needs: stateNeeded(sheet.value, c.text || ability.desc),
            linked: !!linkedTo.value?.test(c.text || ability.desc),
          }
        })
        return {
          ...ability,
          key,
          companion: !!summonBySource(key)?.permanent,
          linked: views.every((c) => c.linked),
          counters: views,
        }
      }),
  )

  type AbilityView = (typeof abilities.value)[number]

  /** "Costs 2 TotH charges": what an option takes from the class resource. */
  function chargesNeeded(text: string): number {
    return Number(/\bCosts (\d+) [^:,.]*?charges?\b/i.exec(text)?.[1] ?? 0)
  }

  /** One card per option of an ability, its limits used together. */
  function optionCards(a: AbilityView, counters: AbilityView['counters']) {
    const groups = new Map<string, AbilityView['counters']>()
    for (const c of counters)
      groups.set(c.name || a.name, [...(groups.get(c.name || a.name) ?? []), c])
    return [...groups].map(([name, list]) => {
      const [first, ...rest] = list as [AbilityView['counters'][number], ...AbilityView['counters']]
      const left = Math.min(...list.map((c) => c.left))
      const charges = chargesNeeded(first.text || a.desc)
      const mana = manaCost(first.text || a.desc)
      const why =
        left === 0
          ? usedUpLabel(list.find((c) => c.left === 0))
          : list.some((c) => c.notNow)
            ? NOT_TURN
            : list.find((c) => c.needs)?.needs ||
              (charges > sheet.value.resource.count
                ? `Needs ${charges} ${resource.value?.diceName.toLowerCase() || 'charge'}${charges === 1 ? '' : 's'}`
                : mana > manaPool(sheet.value)
                  ? `Needs ${mana} mana`
                  : list.some((c) => c.short)
                    ? 'Not enough actions'
                    : '')
      return {
        key: `${a.key}:${name}`,
        ability: a.key,
        name,
        text: first.text || a.desc,
        uses: list.map((c) => `${c.left}/${c.max} ${c.label}`).join(' · '),
        max: first.max,
        period: list.map((c) => c.label).join(' · '),
        costText: first.costText,
        left,
        used: list.some((c) => c.used > 0),
        short: list.some((c) => c.short),
        off: !!why,
        why,
        use: () => spend(first, a.name, 1, rest),
        undo: () => spend(first, a.name, -1, rest),
      }
    })
  }

  /** Spends (or with a negative amount, regains) uses of an ability counter. */
  function spend(
    counter: AbilityCounterView,
    name: string,
    amount: number,
    also: AbilityCounterView[] = [],
    as?: 'healing' | 'damage',
  ) {
    if (!canEdit.value) return
    const base = abilityBaseName(name)
    const companion = summonBySource(base)
    if (
      amount > 0 &&
      companion?.permanent &&
      companion.attack?.label === counter.name &&
      sheet.value.summons.some((s) => s.def === companion.id)
    )
      return report(companionAttack(sheet.value, draft.value.level))
    const label = counter.name ? `${name} — ${counter.name}` : name
    const text = sheet.value.abilities.find((a) => a.name === name)?.desc ?? ''
    if (amount > 0 && offTurn.value && !usableOffTurn(counter.cost, counter.text || text))
      return report(`${label}: not your turn.`)
    const needs = amount > 0 ? stateNeeded(sheet.value, counter.text || text) : ''
    if (needs) return report(`${label}: ${needs.toLowerCase()}.`)
    const mana = amount > 0 ? manaCost(counter.text || text) : 0
    if (mana > manaPool(sheet.value)) return report(`${label} needs ${mana} mana.`)
    let paid = ''
    if (amount > 0 && counter.cost) {
      const before = actionsUsed(sheet.value)
      const result = payCost(sheet.value, counter.cost)
      if (result === null) return report(shortMessage(sheet.value, label, counter.cost))
      paidFor(counter.cost, before, counter.text || text, name)
      if (actionsUsed(sheet.value) > before && !counter.cost.reaction)
        paidUses.value = [...paidUses.value, counter.id]
      paid = result
    }
    const tinkered = amount > 0 ? improvised(sheet.value, base) : { free: false, prepared: false }
    if (tinkered.free) {
      sheet.value.uses[IMPROVISED] = { used: 0 }
      sheet.value.uses[PREPARED] = { used: 0 }
      paid += ` Improvised Tinkering: no charge${tinkered.prepared ? ', no actions (Always Be Prepared!)' : ''}.`
    }
    const used = tinkered.free
      ? counter.used
      : Math.max(0, Math.min(counter.max, counter.used + Math.floor(amount || 0)))
    const paidNow = paidUses.value.indexOf(counter.id)
    if (amount < 0 && used < counter.used && counter.cost && paidNow >= 0) {
      paidUses.value = paidUses.value.filter((_, i) => i !== paidNow)
      refundActions(sheet.value, counter.cost.actions)
      if (counter.cost.attack) prepaid.value = Math.max(0, prepaid.value - 1)
    }
    sheet.value.uses[counter.id] = { ...sheet.value.uses[counter.id], used }
    for (const c of also)
      sheet.value.uses[c.id] = {
        ...sheet.value.uses[c.id],
        used: Math.max(0, Math.min(c.max, c.used + Math.floor(amount || 0))),
      }
    if (amount <= 0) return
    if (mana) {
      spendMana(sheet.value, mana)
      paid += ` Spent ${mana} mana.`
    }
    paid += selfGains(sheet.value, draft.value.level, counter.text || text)
    paid += trackedUse(base)
    paid += riderNotes(sheet.value, name)
    paid += orderEffects(base, counter.text || text)
    if (!counter.cost?.attack && FREE_ATTACK.test(counter.text || text)) paid += freeAttack(base)
    const judgment = /\bExpend your Judgment Dice\b/i.test(text) ? expendJudgment(sheet.value) : ''
    const summoned = [summonFromAbility(sheet.value, draft.value.level, base), judgment]
      .filter(Boolean)
      .join(' ')
    const effect =
      applyEffect(sheet.value, draft.value.level, base) ||
      applyShiftInto(sheet.value, draft.value.level, counter.text || text)
    report(
      `${label}: ${counter.max - used} of ${counter.max} left.${paid}${summoned ? ` ${summoned}` : ''}${gadgetRoll(base, as)}${effect ? ` ${effect}` : ''}`,
    )
  }

  /** What a use sets going that the sheet tracks (Rampage's reused roll, Into the Fray's leap). */
  function trackedUse(base: string): string {
    if (base === 'Rampage') {
      const roll = rampageRoll(sheet.value)
      nextAttack.value = { ...nextAttack.value, reuse: roll, note: `Rampage: rolls ${roll}` }
      return ` Your next attack this turn counts as a roll of ${roll}.`
    }
    if (base === 'Into the Fray') return intoTheFray(sheet.value)
    if (base === 'Improvised Tinkering') {
      sheet.value.uses[IMPROVISED] = { used: 1 }
      return ' Your next gadget takes no charge, even one with none left.'
    }
    if (base === 'Always Be Prepared!') {
      sheet.value.uses[PREPARED] = { used: 1 }
      return ' That gadget costs no actions either.'
    }
    if (
      UNLEASH.test(sheet.value.abilities.find((a) => abilityBaseName(a.name) === base)?.desc ?? '')
    ) {
      if (sheet.value.ownDice) return ' The missed attack crits: roll its damage as a crit.'
      sheet.value.uses[LAST_MISS] = { used: 0 }
      prepaid.value += 1
      nextAttack.value = { ...nextAttack.value, crit: true, note: `${base}: the miss crits` }
      return ' Roll that attack again: it crits, no actions.'
    }
    if (base === 'Exploit Weakness') return exploitWeakness(sheet.value)
    if (base === 'Sunder Armor (Medium)') {
      if (!canSunder(sheet.value, target.value.armor))
        return ` Its ${target.value.armor === 'none' ? 'lack of' : target.value.armor} armor can't be sundered (Target row).`
      target.value = { ...target.value, sundered: true }
      return ' Until the start of your next turn, ALL melee attacks against it ignore its armor.'
    }
    if (base === 'Advance!') {
      nextAttack.value = {
        ...nextAttack.value,
        advantage: (nextAttack.value.advantage ?? 0) + 1,
        note: 'advantage (Advance!, melee)',
      }
      return ' Your first melee attack against that enemy has advantage.'
    }
    if (base === 'Multishot') {
      nextAttack.value = {
        ...nextAttack.value,
        alsoHits: 'Multishot: a 2nd target within 2 spaces of them takes the same',
      }
      return ' On a hit, a 2nd target within 2 spaces of your quarry takes the same damage.'
    }
    if (base === 'Pinning Shot' || base === 'Snare Trap') {
      target.value = { ...target.value, restrained: true }
      return ` The target is Restrained until it escapes (DC ${10 + sheet.value.stats.WIL}); attacks against it have advantage.`
    }
    if (base === 'Powerful Healer') {
      sheet.value.uses[MAX_HEAL_KEY] = { used: 1 }
      return ' Your next healing roll heals its max (or gives that many temp HP).'
    }
    if (base === 'Vengeful Spirit') return vengefulSpirit(sheet.value, draft.value.level)
    if (base === 'Stompy') return stompy(sheet.value, draft.value.level)
    if (base === 'Grand Mechanist') {
      sheet.value.uses[GRAND_MECHANIST] = { used: 1 }
      return ' Your next Mana Dice are rolled as d20s.'
    }
    if (base === 'Blur') return blur(sheet.value)
    if (base === 'Mighty Soul') return ` +${sheet.value.stats.STR} to the save you were failing.`
    if (base === 'Swiftstrike') {
      const also = swiftstrikeAlso(sheet.value)
      if (also) nextAttack.value = { ...nextAttack.value, alsoHits: also }
    }
    if (['Slipstream', 'Whirling Defense', 'Windstep', 'Swiftstrike'].includes(base))
      return maneuver(sheet.value, base)
    if (base === 'Commanding Presence')
      return ` On a failed WIL save (DC ${10 + sheet.value.stats.STR}) they spend their entire next turn obeying; then they are immune for 1 day.`
    return ''
  }

  /** An ability's dice; a damaging gadget used on your turn is an attack, so Rushed applies. */
  function gadgetRoll(source: string, as?: 'healing' | 'damage'): string {
    const harm = as === 'damage' || isAttackRoll(sheet.value, source)
    const attack = harm && sheet.value.turnActive
    const odds = attack ? sheet.value.rushed + cond.value.disadvantage : 0
    const line = abilityRoll(
      sheet.value,
      source,
      Math.random,
      odds,
      harm ? armorFor({}) : { armor: 'none' },
      as,
    )
    const healed = Number(/: (\d+) HP healed\b/.exec(line)?.[1] ?? 0)
    if (healed)
      allyOffer.value = healOffer(
        sheet.value,
        draft.value.id,
        source,
        healed,
        !line.includes('Merciful Healing'),
      )
    if (!attack || !line) return line
    sheet.value.rushed += 1
    spendTargetAdvantage()
    return line + spendHelp(sheet.value)
  }

  /** An order used from its counter: its own numbers, then what its upgrade adds. */
  function orderEffects(order: string, text: string): string {
    const times = Number(SET_HP_LVL.exec(text)?.[1] ?? 0)
    if (times) {
      const hp = times * draft.value.level
      return ` Set their HP to ${hp}.${orderUpgradeNote(sheet.value, order, { amount: hp })}`
    }
    if (HIT_DICE_HP.test(text)) {
      const rolled = hitDiceToHp(sheet.value)
      const burn = orderUpgradeNote(sheet.value, order, {
        amount: sheet.value.ownDice ? undefined : rolled.total,
      })
      if (/\bSmoldering\b/.test(burn)) target.value = { ...target.value, smoldering: true }
      return rolled.message + burn
    }
    return FREE_ATTACK.test(text) ? '' : orderUpgradeNote(sheet.value, order)
  }

  function freeAttack(source: string): string {
    prepaid.value += 1
    const withering = orderUpgrade(sheet.value, source)
    const die = withering && COMBAT_DIE_MAX.test(withering.text) ? (resource.value?.die ?? 0) : 0
    const upgrade = die ? orderUpgradeNote(sheet.value, source, { die }) : ''
    const name = source.replace(/[!?.]+$/, '')
    const mentions = (pattern: string) =>
      sheet.value.abilities.filter((a) => new RegExp(pattern.replace('NAME', name)).test(a.desc))
    const armor = mentions('\\bWhen you use NAME, you deal extra damage equal to your armor\\b')
    const clean = mentions(
      '\\bAttacks made (?:from|with) your NAMEs? (?:also )?(?:grant advantage and )?ignore (?:all )?disadvantage\\b',
    )
    const favored = mentions(
      '\\bAttacks made (?:from|with) your NAMEs? (?:also )?grant advantage\\b',
    )
    const plus = mentions('\\bWhen you use NAME\\b[^.]*\\byou can add 1 to your primary die\\b')
    const rally = sheet.value.abilities.find((a) =>
      new RegExp(`\\bThe first time each encounter you use ${name}\\b`).test(a.desc),
    )
    const rallyKey = rally ? `${abilityBaseName(rally.name)}@encounter` : ''
    const rallied = !!rally && !sheet.value.uses[rallyKey]?.used && sheet.value.inEncounter
    if (rallied) sheet.value.uses[rallyKey] = { used: 1 }
    const allies = mentions('\\bYour chosen allies gain 1 additional action\\b')
    const notes = [
      armor.length
        ? `+${armorNow(sheet.value, draft.value.level).value} (${armor.map((a) => abilityBaseName(a.name)).join(', ')})`
        : '',
      clean.length
        ? `no disadvantage (${clean.map((a) => abilityBaseName(a.name)).join(', ')})`
        : '',
      favored.length ? 'advantage' : '',
      plus.length ? '+1 primary die' : '',
    ].filter(Boolean)
    const told = [
      rallied
        ? /\bEVERY ally within 12 spaces\b/.test(rally!.desc)
          ? `${abilityBaseName(rally!.name)}: every ally within 12 spaces gains 1 action.`
          : `${abilityBaseName(rally!.name)}: an ally who can hear you gains 1 action for their next turn.`
        : '',
      allies.length ? 'As One!: your chosen allies gain 1 action for their next turn.' : '',
    ]
      .filter(Boolean)
      .map((t) => ` ${t}`)
      .join('')
    if (die) notes.push(`+${die} ${withering?.name}`)
    nextAttack.value = {
      ...NO_NEXT_ATTACK,
      flat: (armor.length ? armorNow(sheet.value, draft.value.level).value : 0) + die,
      clean: clean.length > 0,
      advantage: favored.length ? 1 : 0,
      primaryPlus: plus.length ? 1 : 0,
      note: notes.join(', '),
    }
    return ` Your next attack roll is free${notes.length ? `: ${notes.join(', ')}` : ''}.${upgrade}${told}`
  }

  /** Options that spend the class resource (Thrill of the Hunt…), shown beside its moves. */
  const linkedOptions = computed(() =>
    abilities.value.flatMap((a) =>
      optionCards(
        a,
        a.counters.filter((c) => c.linked),
      ),
    ),
  )

  /** A companion's own limited options, shown on its card in Summons. */
  const companionOptions = computed(() =>
    abilities.value.filter((a) => a.companion).flatMap((a) => optionCards(a, a.counters)),
  )

  const malfunctions = computed(() =>
    malfunctionRisks(sheet.value).map((m) => ({
      ...m,
      on: sheet.value.malfunctions.includes(m.name),
    })),
  )

  function toggleMalfunction(name: string) {
    const risk = malfunctions.value.find((m) => m.name === name)
    if (!canEdit.value || !risk) return
    report(setMalfunction(sheet.value, name, !risk.on))
  }

  const effects = computed(() =>
    effectSources(sheet.value)
      .map((e) => {
        const on = sheet.value.effects.some((x) => x.source === e.source)
        if (!on && e.form && initiativeShiftReady(sheet.value))
          return {
            ...e,
            on,
            cost: undefined,
            pays: undefined,
            swiftshift: true,
            initiative: initiativeShift(sheet.value),
            notNow: '',
          }
        if (!on && swiftshiftTo(sheet.value, e.source)) {
          const short = offTurn.value && manaPool(sheet.value) < 1
          return {
            ...e,
            on,
            cost: undefined,
            pays: undefined,
            swiftshift: true,
            initiative: '',
            notNow: short ? 'Needs 1 mana' : '',
          }
        }
        const cost =
          e.form &&
          !(e.form.freeWith && sheet.value.abilities.some((a) => a.name === e.form?.freeWith))
            ? abilities.value
                .flatMap((a) => (a.key === e.form?.cost ? a.counters : []))
                .find((c) => c.period === 'rest')
            : undefined
        // What using it pays: the form's charge counter, else the ability's own cost. A form
        // taken without a charge (Friend of Beasts) still costs what transforming does (Beastshift:
        // an action).
        const desc =
          sheet.value.abilities.find(
            (a) => abilityBaseName(a.name) === (e.form && !cost ? e.form.cost : e.source),
          )?.desc ?? ''
        const pays = cost ? cost.cost : counterCost(desc)
        return {
          ...e,
          on,
          cost,
          swiftshift: false,
          initiative: '',
          /** What using it pays: the charge's cost, else the ability's own (Beastshift's action). */
          pays,
          /** 'Not your turn' while waiting in combat, unless it's free or a reaction. */
          notNow: offTurn.value && !usableOffTurn(pays, cost?.text || desc) ? NOT_TURN : '',
        }
      })
      .map((e) => ({
        ...e,
        // A form that lasts until you drop to 0 HP can't be taken at 0 HP (Core: Beastshift).
        notNow:
          e.notNow ||
          (!e.on && e.ends.includes('zeroHp') && sheet.value.hp <= 0 ? 'Not at 0 HP' : ''),
        endWhy: e.transform && offTurn.value ? NOT_TURN : '',
      })),
  )

  function useEffect(source: string) {
    if (!canEdit.value) return
    const effect = effects.value.find((e) => e.source === source)
    if (!effect) return
    if (effect.notNow) return report(`${source}: ${effect.notNow}.`)
    if (effect.initiative) {
      spendInitiativeShift(sheet.value)
      const shifted = applyEffect(sheet.value, draft.value.level, source, true)
      return report(
        `${shifted} ${effect.initiative}: for free when you roll Initiative, no actions, no charge, no temp HP.`,
      )
    }
    if (effect.swiftshift) {
      const reaction = offTurn.value
      if (reaction) spendMana(sheet.value, 1)
      const shifted = applyEffect(sheet.value, draft.value.level, source, true)
      return report(
        `${shifted} Swiftshift: ${reaction ? 'as a reaction, spent 1 mana' : 'for free'}, no temp HP.`,
      )
    }
    const limited = !effect.cost && abilities.value.find((a) => a.key === source)
    const counter = limited ? limited.counters[0] : undefined
    if (limited && counter) {
      if (counter.left < 1) return report(`${source}: no uses left ${counter.label}.`)
      return spend(counter, limited.name, 1)
    }
    const own = effect.cost
      ? undefined
      : counterCost(
          sheet.value.abilities.find(
            (a) => abilityBaseName(a.name) === (effect.form ? effect.form.cost : source),
          )?.desc ?? '',
        )
    if (own) {
      const before = actionsUsed(sheet.value)
      const paidOwn = payCost(sheet.value, own)
      if (paidOwn === null) return report(shortMessage(sheet.value, source, own))
      paidFor(own, before)
      return report(`${applyEffect(sheet.value, draft.value.level, source)}${paidOwn}`)
    }
    if (effect.cost && effect.cost.left < 1)
      return report(`${source}: no ${effect.form?.cost} charges left.`)
    const paid = payCost(sheet.value, effect.cost?.cost)
    if (paid === null && effect.cost?.cost)
      return report(shortMessage(sheet.value, source, effect.cost.cost))
    if (effect.cost)
      sheet.value.uses[effect.cost.id] = {
        ...sheet.value.uses[effect.cost.id],
        used: effect.cost.used + 1,
      }
    report(`${applyEffect(sheet.value, draft.value.level, source)}${paid ?? ''}`)
  }

  function stopEffect(source: string) {
    if (!canEdit.value) return
    if (offTurn.value) return report(`End ${source}: ${NOT_TURN}.`)
    report(endEffect(sheet.value, source))
  }

  const inventions = computed(() =>
    heldInventions(sheet.value).map((i) => {
      const inoperable = sheet.value.malfunctions.includes(i.name)
      const noActions =
        left.value < Math.max(i.actions, i.use === 'plate' || i.use === 'jerkin' ? 1 : 0)
      const r = resource.value
      const attack = i.use === 'cannon' || i.use === 'blade'
      return {
        ...i,
        inoperable,
        noActions,
        attack,
        desc: sheet.value.abilities.find((a) => abilityBaseName(a.name) === i.name)?.desc ?? '',
        cost:
          i.use === 'plate' || i.use === 'jerkin'
            ? 'with Defend'
            : i.use === 'tether'
              ? 'Tether 1 action · Coil 2 actions'
              : `${i.actions} action${i.actions === 1 ? '' : 's'}`,
        why: inoperable
          ? 'Inoperable'
          : (attack || i.use === 'tether') && offTurn.value
            ? NOT_TURN
            : readied.value < i.min
              ? addDiceWhy(i.min, r?.diceName ?? 'Mana')
              : noActions
                ? 'Not enough actions left'
                : '',
        label: readied.value ? `Use with ${readied.value}d${r?.die ?? 0}` : 'Use',
      }
    }),
  )

  const abilityActions = computed(() => {
    const moves = new Set((resource.value?.moves ?? []).map((m) => m.name))
    const inventionNames = new Set(heldInventions(sheet.value).map((i) => i.name))
    return sheet.value.abilities.flatMap((a): AbilityAction[] => {
      const key = abilityBaseName(a.name)
      if (limitedNames.value.has(key) || moves.has(a.name) || inventionNames.has(key)) return []
      if (key === resourceKey.value || summonBySource(key)) return []
      if (STEAL.test(a.desc)) {
        const steal = stealState(sheet.value)
        const why = steal?.pending
          ? 'Repaid next turn'
          : steal?.cooldown
            ? 'Not 2 turns in a row'
            : ''
        return [
          {
            name: a.name,
            key,
            desc: a.desc,
            attack: false,
            costText: `Gain ${steal?.max ?? 0} actions (or fewer)`,
            short: !!why,
            why,
            use: () => {
              if (canEdit.value) report(stealActions(sheet.value))
            },
            amounts: Array.from({ length: steal?.max ?? 0 }, (_, i) => i + 1),
            useAmount: (n: number) => {
              if (canEdit.value) report(stealActions(sheet.value, n))
            },
          },
        ]
      }
      const woundUse = WOUND_USE.test(a.desc)
      const extra = Number(EXTRA_ACTIONS.exec(a.desc)?.[1] ?? 0)
      if (!woundUse && !extra && (!STARTS_AS_ACTION.test(a.desc) || CLASS_REACTION.test(a.desc)))
        return []
      const cost: CounterCost | undefined = woundUse
        ? undefined
        : extra
          ? { actions: extra }
          : counterCost(a.desc)
      if (!woundUse && (!cost || cost.reaction)) return []
      const attack = ATTACK_TEXT.test(a.desc)
      if (attack && cost && !cost.attack && !FREE_ATTACK.test(a.desc)) cost.attack = true
      const mana = manaCost(a.desc)
      const short = costShort(sheet.value, cost)
      const notNow = offTurn.value && !usableOffTurn(cost, a.desc)
      const needs = stateNeeded(sheet.value, a.desc)
      const why = notNow
        ? NOT_TURN
        : needs
          ? needs
          : short
            ? 'Not enough actions'
            : mana > manaPool(sheet.value)
              ? `Needs ${mana} mana`
              : ''
      return [
        {
          name: a.name,
          key,
          desc: a.desc,
          attack,
          costText: [woundUse ? 'Free · 1 Wound' : costLabel(cost), mana ? `${mana} mana` : '']
            .filter(Boolean)
            .join(' · '),
          short: !!why,
          why,
          use: () => {
            if (!canEdit.value) return
            if (offTurn.value && !usableOffTurn(cost, a.desc))
              return report(`${a.name}: not your turn.`)
            if (needs) return report(`${a.name}: ${needs.toLowerCase()}.`)
            if (mana > manaPool(sheet.value)) return report(`${a.name} needs ${mana} mana.`)
            const before = actionsUsed(sheet.value)
            const paid = payCost(sheet.value, cost)
            if (paid === null && cost) return report(shortMessage(sheet.value, a.name, cost))
            paidFor(cost, before, a.desc, a.name)
            const spent = mana && spendMana(sheet.value, mana) ? ` Spent ${mana} mana.` : ''
            const free = !cost?.attack && FREE_ATTACK.test(a.desc) ? freeAttack(key) : ''
            const upgrade = free ? '' : orderUpgradeNote(sheet.value, key)
            const wound = woundUse ? ` ${sufferWound(sheet.value, draft.value.level)}` : ''
            const effect = applyEffect(sheet.value, draft.value.level, key)
            report(
              `${a.name}:${paid ?? ''}${spent}${free}${upgrade}${trackedUse(key)}${wound}${woundUse ? '' : selfGains(sheet.value, draft.value.level, a.desc)}${gadgetRoll(key)}${effect ? ` ${effect}` : ''}`,
            )
          },
        },
      ]
    })
  })

  const attackAbilities = computed(() => {
    const r = resource.value
    const res = sheet.value.resource
    const word = r?.kind === 'dice' ? `${r.diceName} Die` : r?.diceName.toLowerCase() || 'charge'
    const maneuverUsed = turnUsed(sheet.value, `${resourceKey.value}@turn`)
    const list = [
      ...abilityActions.value
        .filter((a) => a.attack)
        .map((a) => ({
          key: `act:${a.key}`,
          name: a.name,
          desc: a.desc,
          costText: a.costText,
          why: a.why,
          use: a.use,
          move: false,
        })),
      ...(r?.moves ?? [])
        .filter((m) => ATTACK_TEXT.test(m.desc))
        .map((m) => {
          const cost = counterCost(m.desc)
          const why =
            m.src === 'Maneuver' && maneuverUsed
              ? 'Maneuver used this turn'
              : moveWhy(m.name)
                ? moveWhy(m.name)
                : res.count < 1 && !freeMove(m.desc)
                  ? `No ${word}s left`
                  : costShort(sheet.value, cost)
                    ? 'Not enough actions'
                    : ''
          return {
            key: `move:${m.name}`,
            name: m.name,
            desc: m.desc,
            costText: [costLabel(cost) || 'free', `1 ${word}`, m.src === 'Maneuver' && '1/turn']
              .filter(Boolean)
              .join(' · '),
            why,
            use: () => resourceActions.useMove(m.name),
            move: true,
          }
        }),
      ...abilities.value
        .filter((a) => !a.linked && !a.companion)
        .flatMap((a) => optionCards(a, a.counters))
        .filter((o) => ATTACK_TEXT.test(o.text))
        .map((o) => ({
          key: `use:${o.key}`,
          name: o.name,
          desc: o.text,
          costText: [o.uses, o.costText].filter(Boolean).join(' · '),
          why: o.why,
          use: o.use,
          move: false,
        })),
    ]
    return list.map((a) => ({
      ...a,
      why: offTurn.value ? NOT_TURN : a.why,
      armorWhy: armorDiceWhy('', armorFor({ text: a.desc })),
      ignoresArmor: target.value.armor !== 'none' && ignoresArmor(a.desc),
    }))
  })

  const attackAbilityKeys = computed(
    () =>
      new Set(
        abilities.value
          .filter(
            (a) => a.counters.length && a.counters.every((c) => ATTACK_TEXT.test(c.text || a.desc)),
          )
          .map((a) => a.key),
      ),
  )

  const inventionAttacks = computed(() => {
    const r = resource.value
    if (r?.kind !== 'power') return []
    const n = readied.value
    const { INT, STR } = sheet.value.stats
    return inventions.value
      .filter((i) => i.use === 'cannon' || i.use === 'blade')
      .map((i) => {
        const has = (upgrade: string) =>
          sheet.value.abilities.some((a) => a.name === `${i.name}: ${upgrade}`)
        const perDie = INT + (has('Amplified Conduit') ? 2 : 0)
        const count = Math.max(n, i.min)
        const dice = `${count}d${r.die}`
        const stabilized = i.use === 'blade' && has('Stabilized Mana Core')
        const odds = sheet.value.rushed + cond.value.disadvantage - (stabilized ? 1 : 0)
        const dmg = i.use === 'cannon' ? `1d12+${dice}+${count * perDie}` : `2×(${dice}+${STR})`
        const armor = armorFor({ lighter: i.use === 'blade' })
        return {
          name: i.name,
          dmg,
          armorDmg: armorDice(dmg, armor),
          armorWhy: armorDiceWhy(dmg, armor),
          props:
            i.use === 'cannon'
              ? `Range 8 · the Mana Dice damage also hits ALL creatures between · +${perDie} per die`
              : 'Reach 1 · Heavy armor counts as Medium, Medium as none',
          cost: `${i.actions} action${i.actions === 1 ? '' : 's'}`,
          rushed: Math.max(0, odds),
          advantage: Math.max(0, -odds),
          oddsWhy: oddsReasons(
            sheet.value.rushed,
            cond.value,
            stabilized ? 'Stabilized Mana Core (advantage)' : '',
          ),
          why: cond.value.incapacitated
            ? cond.value.incapacitated
            : offTurn.value
              ? NOT_TURN
              : i.inoperable
                ? 'Inoperable'
                : n < i.min
                  ? addDiceWhy(i.min, r.diceName)
                  : i.noActions
                    ? 'Not enough actions left'
                    : '',
          inoperable: i.inoperable,
          mishap: i.mishap,
          run: () => operate(i.name),
        }
      })
  })

  function operate(name: string, mode?: 'tether' | 'coil') {
    if (!canEdit.value) return
    const invention = inventions.value.find((i) => i.name === name)
    if ((invention?.attack || invention?.use === 'tether') && offTurn.value)
      return report(`${name}: ${NOT_TURN}.`)
    const actions = mode === 'coil' ? 2 : mode === 'tether' ? 1 : (invention?.actions ?? 0)
    // Plate and Jerkin ride a Defend: once it's taken, its action is already paid.
    const defended =
      (invention?.use === 'plate' || invention?.use === 'jerkin') &&
      sheet.value.reactionsUsed.includes('Defend')
    if (mode ? left.value < actions : invention?.noActions && !defended)
      return report(
        actions
          ? `${name} takes ${actions} action${actions === 1 ? '' : 's'}; you have ${left.value}.`
          : `${name} works when you Defend, which needs an action.`,
      )
    const message = operateInvention(
      sheet.value,
      draft.value.level,
      name,
      ready.value,
      Math.random,
      mode,
      invention?.use === 'blade' || invention?.use === 'cannon'
        ? sheet.value.rushed + cond.value.disadvantage
        : 0,
      armorFor({ lighter: invention?.use === 'blade' }),
    )
    if (!message) return
    let help = ''
    if (actions && !/inoperable|needs at least/.test(message)) {
      spendActions(sheet.value, actions)
      if (invention?.use === 'blade' || invention?.use === 'cannon') {
        sheet.value.rushed += 1
        help = spendHelp(sheet.value)
        spendTargetAdvantage()
      }
      ready.value = 0
    } else if (!/inoperable|needs at least/.test(message)) ready.value = 0
    report(message + help)
  }

  /** Blessed Aim: 0, 1 or 2 of the Zealot mana go to lowering the target's armor a step each. */
  function cycleAim() {
    if (!canEdit.value) return
    const steps = target.value.armor === 'heavy' ? 2 : 1
    const next = (aim.value + 1) % (steps + 1)
    aim.value = next
    if (zeal.value < next) zeal.value = Math.min(zealMax.value, next)
  }

  function setZealot(n: number) {
    zeal.value = Math.max(0, Math.min(zealMax.value, Math.floor(n) || 0))
    if (aim.value > zeal.value) aim.value = zeal.value
  }

  function setReady(n: number) {
    ready.value = Math.max(0, Math.min(sheet.value.resource.count, Math.floor(n) || 0))
  }

  function act(message: string) {
    if (message) report(message)
  }

  /** The move changes the next attack: a Combat Tactic's die, or a Thrill of the Hunt attack. */
  function ridesAttack(desc: string): boolean {
    return RIDER_MOVE.test(desc) || (resource.value?.kind === 'counter' && ATTACK_TEXT.test(desc))
  }

  /**
   * One Combat Tactic per attack (Heroes p. 20), one Thrill of the Hunt attack per attack
   * (Heroes p. 28): while one rides on the next attack, roll that attack before the next move.
   */
  function riderWhy(desc: string): string {
    const on = nextAttack.value.rider
    return on && ridesAttack(desc) ? `${on} rides on your next attack; roll it first` : ''
  }

  /** Why a resource move can't be used now, beyond its cost: what it needs, or a move already riding. */
  function moveWhy(name: string): string {
    const desc = resource.value?.moves.find((m) => m.name === name)?.desc ?? ''
    return moveNeeds(sheet.value, desc) || riderWhy(desc)
  }

  const resourceActions = {
    rollPower: () => {
      if (!canEdit.value) return
      act(spendPower(sheet.value, draft.value.level, ready.value))
      ready.value = 0
    },
    endTurn: () => canEdit.value && act(endTurn(sheet.value, draft.value.level)),
    startTurn: () => canEdit.value && act(startTurn(sheet.value, draft.value.level)),
    rage: (values?: number[]) => {
      if (!canEdit.value) return
      const why = rageWhy(sheet.value)
      if (why === 'Not your turn')
        return report(`${resource.value?.name ?? 'Rage'}: not your turn.`)
      if (why === 'No actions left') return report(NO_ACTIONS)
      const message = rage(sheet.value, draft.value.level, false, Math.random, values)
      const paid = message && !/already used|enter what you rolled/.test(message)
      if (paid && sheet.value.inEncounter) spendActions(sheet.value)
      act(message)
    },
    addFury: (values: number[]) =>
      canEdit.value &&
      values.length > 0 &&
      act(addFreeFury(sheet.value, draft.value.level, values)),
    endRage: () => canEdit.value && act(endRage(sheet.value)),
    spendFury: (index: number) => canEdit.value && act(spendFury(sheet.value, index)),
    rollJudgment: (values?: number[]) =>
      canEdit.value && act(rollJudgment(sheet.value, draft.value.level, Math.random, values)),
    expendJudgment: () => canEdit.value && act(expendJudgment(sheet.value)),
    toggleCrit: () => {
      if (canEdit.value) sheet.value.resource.count = sheet.value.resource.count ? 0 : 1
    },
    useMove: (name: string) => {
      if (!canEdit.value) return
      const before = actionsUsed(sheet.value)
      const move = resource.value?.moves.find((m) => m.name === name)
      if (offTurn.value && !usableOffTurn(counterCost(move?.desc ?? ''), move?.desc ?? ''))
        return report(`${name}: not your turn.`)
      const rider = riderWhy(move?.desc ?? '')
      if (rider) return report(`${name}: ${rider}.`)
      const { message, damage } = resourceMove(sheet.value, draft.value.level, name)
      const desc = move?.desc ?? ''
      const spent = /\bspent 1\b|\brolled\b/.test(message)
      const reroll = spent && /\bReroll a missed attack\b/.test(desc)
      const charge = spent ? chargedAttack(sheet.value, desc, target.value.armor === 'none') : null
      const sure = spent && (/\bThis attack does not miss on a 1\b/.test(desc) || !!charge?.sure)
      if (reroll) prepaid.value += 1
      if (charge && sheet.value.resource.kind === 'counter')
        nextAttack.value = {
          ...nextAttack.value,
          charged: true,
          crit: charge.crit,
          markTimes: charge.markTimes,
          times: charge.times,
          onHit: charge.onHit,
        }
      if (spent && ridesAttack(desc)) nextAttack.value = { ...nextAttack.value, rider: name }
      if (reroll) sheet.value.uses[LAST_MISS] = { used: 0 }
      if (damage || reroll || sure)
        nextAttack.value = {
          ...nextAttack.value,
          flat: nextAttack.value.flat + damage,
          primaryPlus: (nextAttack.value.primaryPlus ?? 0) + (reroll ? 1 : 0),
          noMiss: nextAttack.value.noMiss || sure,
          note: [
            nextAttack.value.note,
            damage ? `+${damage} ${name}` : '',
            reroll ? '+1 primary die' : '',
            sure ? 'no miss on a 1' : '',
          ]
            .filter(Boolean)
            .join(', '),
        }
      act(spent || /\bspent\b/.test(message) ? `${message}${trackedUse(name)}` : message)
      paidFor(counterCost(move?.desc ?? ''), before, move?.desc, name)
      if (move?.src === 'Maneuver' && /^Attack\b/.test(move.desc) && /spent 1/.test(message)) {
        prepaid.value += 1
        if (/\bignor(?:e|ing) disadvantage from Rushed Attacks\b/.test(move.desc))
          nextAttack.value = { ...nextAttack.value, unrushed: true }
      }
    },
  }

  return {
    attacks,
    reactions,
    toggleReaction,
    peerless,
    defendQuarry,
    layOnHands,
    noEscape,
    abilities,
    linkedOptions,
    companionOptions,
    prepaid: readonly(prepaid),
    opportunity: readonly(opportunity),
    opportunityOptions,
    spend,
    resource,
    readied,
    held,
    setReady,
    zealot,
    zealMax,
    setZealot,
    cycleAim,
    charge,
    chargeMax,
    setCharge,
    blessedAim,
    quarry,
    hasMark,
    malfunctions,
    toggleMalfunction,
    inventions,
    inventionAttacks,
    abilityActions,
    attackAbilities,
    attackAbilityKeys,
    operate,
    left,
    effects,
    useEffect,
    reroll,
    forceRerollWith,
    stopEffect,
    moveWhy,
    ...resourceActions,
  }
}
