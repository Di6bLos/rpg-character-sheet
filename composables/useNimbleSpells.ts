// Spells the Nimble hero in the current sheet editor can cast, and casting them:
// spends the spell's actions and its mana (or a use of Pilfered Power, or a
// Reaver's minions or Wound), and starts Concentration when the spell needs it.
// Shared by the sheet's Spells panel and the board's action panel.
import { castReason, spellNotNow } from '~/utils/battleActions'
import { SPELL_RULES } from '~/data/nimble/spells'
import { summonBySource } from '~/data/nimble/summons'
import type { SpellDef } from '~/data/nimble/types'
import type { NimbleSheet } from '~/types/sheets'
import {
  abilityBaseName,
  knownSpells,
  knownUtilitySpells,
  sheetResource,
} from '~/utils/nimbleBuild'
import {
  abilityCounters,
  usedUpLabel,
  actionsLeft,
  spendActions,
  armorNow,
  castingBlocks,
  castSpell,
  critTriggerSources,
  critTriggers,
  gainWounds,
  heal,
  initiativeCastReady,
  initiativeCasts,
  isHollowOne,
  manaPool,
  payBloodCast,
  payShadowExploit,
  shadowExploitCost,
  spellActions,
  spendMana,
  takeDamage,
  turnUsed,
  nullified,
  INSIST,
  STRETCHED,
  ECHO,
  METHODICAL,
  echoMana,
  methodicalMana,
  spendNullify,
  spellRollNotes,
  startDefending,
} from '~/utils/nimblePlay'
import { endEffects } from '~/utils/nimbleEffects'
import { spendAllyEffect } from '~/utils/nimbleAllyEffects'
import { rollSpellDamage, spellDamage } from '~/utils/nimbleSpellDamage'
import {
  chargedActions,
  critBonus,
  spellOnCrit,
  spellRollRules,
  spellNeeds,
  spellOnHit,
  spellSelfEffects,
  missHitsCaster,
  freeDefend,
  freeDefendBlock,
  dyingDiscount,
  healDice,
  lifeDrain,
  wardNote,
  upcastAdvantage,
  cowardlyTarget,
  abilitySlows,
} from '~/utils/nimbleSpellRules'
import { conditionMods, oddsReasons, spendHelp, statusFromSpell } from '~/utils/nimbleConditions'
import { type AllyEffect, nimbleAllyEffect } from '~/utils/allyEffects'
import { parseDice, rollDice, rollDie, showOutcome, sign } from '~/utils/dice'
import {
  armorDice,
  armorDiceWhy,
  armorHit,
  armorRule,
  ignoresArmor,
} from '~/utils/nimbleTargetArmor'
import { HUNGERING_FREE, sacrificeMinions, VENGEFUL_READY } from '~/utils/nimbleSummons'
import { freeCasts, noteHealing, takeMaxHeal } from '~/utils/nimbleClassRules'
import { MOCKERY_ROLL, OWN_MOCKERY, STORM_MAX } from '~/utils/nimbleTracked'
import type { NimbleResultOptions } from './useNimbleActions'
import type { DyingHeal } from './useAllySend'

/** A spell that is itself 1/turn ("… 1/turn. …"), not one with a 1/turn part (Summon Shadows' command). */
const ONCE_PER_TURN = /(?:^|\.\s+)1\/turn\./
const REACTION = /\bReaction:/

export interface NimbleAllyOffer {
  hero: string
  spell: string
  heal?: number
  dying?: DyingHeal

  effect?: AllyEffect & { label: string }
}

/**
 * What the last Nimble cast can do for a seated ally (SheetAllyOffer on the spell's card and
 * the board's Actions panel): Heal's rolled healing, a status like Warded or Flying. One per
 * app, tagged with the hero, so the sheet's panels and the board share it.
 */
export function useNimbleAllyOffer() {
  return useState<NimbleAllyOffer | null>('nimble-ally-offer', () => null)
}

/** Merciful Healing (Heroes p. 53): healing caused by you is doubled on a Dying creature. */
const MERCIFUL =
  /\bWhen an effect caused by you heals a Dying creature, they are healed for twice as much\b/

/** Healing the hero just did, offered to a seated ally; Merciful Healing doubles it if they're Dying. */
export function healOffer(
  sheet: NimbleSheet,
  hero: string,
  spell: string,
  heal: number,
  merciful = true,
): NimbleAllyOffer | null {
  if (heal < 1) return null
  const boost = merciful && sheet.abilities.some((a) => MERCIFUL.test(a.desc))
  return {
    hero,
    spell,
    heal,
    ...(boost ? { dying: { times: 2, source: 'Merciful Healing' } } : {}),
  }
}

/** Takes what was sent off the offer, and the offer away once nothing is left. */
export function allyOfferSent(offer: Ref<NimbleAllyOffer | null>, what: 'heal' | 'effect') {
  const o = offer.value
  if (!o) return
  const left = what === 'heal' ? { ...o, heal: undefined } : { ...o, effect: undefined }
  offer.value = left.heal || left.effect ? left : null
}

const REACTION_CAST =
  /^Reaction \(when [^)]*\): you may cast ([A-Z][\w ]+?) at them(?:; it deals (double) damage)?/

export function useNimbleSpells(options: NimbleResultOptions = {}) {
  const { draft, canEdit, say } = useSheet<NimbleSheet>()
  const sheet = computed(() => draft.value.sheet)
  const situation = useAttackSituation()
  const target = useAttackTarget()
  const attackOdds = useAttackOdds()
  const critReady = useCritReady()
  const allyOffer = useNimbleAllyOffer()
  const { rerollable } = useAllyReroll()
  /** Heroic Ballad: +WIL damage on the attack spell an ally's Inspiration rerolled. */
  let balladDamage = 0
  let primordialDamage = 0
  let healedNow = 0
  const armorOf = (s: { desc: string }) => ({
    armor: target.value.armor,
    vulnerable: target.value.vulnerable,
    ignore: ignoresArmor(s.desc)
      ? 'ignores armor'
      : /\bCannot be reduced\b/.test(s.desc)
        ? 'cannot be reduced'
        : '',
  })

  const known = computed(() => knownSpells(sheet.value))
  const utility = computed(() => knownUtilitySpells(sheet.value))
  const maxTier = computed(() => sheet.value.spells.tier)

  /**
   * Reavers can't use Pilfered Power: they sacrifice minions (Shadow Exploit) or,
   * from level 11, take a Wound (My Blood, My Power), both at the highest tier.
   */
  const reaver = computed(() => isHollowOne(sheet.value))
  const bloodCast = computed(() =>
    sheet.value.abilities.some((a) => a.name === 'My Blood, My Power'),
  )
  const minionCost = computed(() => shadowExploitCost(sheet.value))

  /** Shadowmancers have no mana: tiered spells use Pilfered Power at the highest tier. */
  const pact = computed(() => {
    if (reaver.value) return null
    const r = sheetResource(sheet.value, draft.value.level)
    return r?.kind === 'uses' && sheet.value.mana.max === 0 ? r : null
  })
  const hungering = computed(() => !!sheet.value.uses[HUNGERING_FREE]?.used)
  const pactLimit = computed(() => {
    const stat = pact.value?.stat
    return stat ? Math.max(0, sheet.value.stats[stat]) : 0
  })

  /**
   * Archmage's discount, still to come this encounter. The book makes it the first tiered spell
   * cast each encounter (Heroes p. 33), reaction spells included, with no choice to save it,
   * so there is no toggle to skip it.
   */
  const archmage = computed(() => {
    const counter = abilityCounters(sheet.value, draft.value.level).find(
      (e) =>
        abilityBaseName(e.ability.name) === 'Archmage' &&
        /costs 1 action less and 5 fewer mana/.test(e.ability.desc),
    )?.counters[0]
    return counter && counter.used < counter.max ? counter : null
  })

  const abilityMatch = (pattern: RegExp) => {
    for (const a of sheet.value.abilities) {
      const m = pattern.exec(a.desc)
      if (m) return { name: abilityBaseName(a.name), m }
    }
    return null
  }
  const has = (pattern: RegExp) => sheet.value.abilities.some((a) => pattern.test(a.desc))
  const chaos = computed(() =>
    has(/\bWhenever you cast a spell, you can choose to spend 1 less mana\b/),
  )

  type AltKey =
    | 'chaos'
    | 'self'
    | 'temp'
    | 'hp'
    | 'free'
    | 'wounds'
    | 'initiative'
    | 'reaction'
    | 'gift'
  interface SpellAlt {
    key: AltKey
    label: string
    why: string
    /** Cast without actions, so neither the turn nor a spell in progress holds it back. */
    free?: boolean
  }

  /** "Reaction (when an enemy … misses an attack): you may cast Vicious Mockery at them" (Snark). */
  function reactionCast(s: SpellDef) {
    const m = abilityMatch(REACTION_CAST)
    return m?.m[1] === s.name ? { name: m.name, double: !!m.m[2] } : null
  }

  function spellAlts(s: SpellDef, mana: number, plain: boolean): SpellAlt[] {
    const reaction = reactionCast(s)
    const asReaction: SpellAlt[] = reaction
      ? [
          {
            key: 'reaction',
            label: `Cast · reaction${reaction.double ? ', double damage' : ''} (${reaction.name})`,
            why: sheet.value.reactionsUsed.includes(reaction.name)
              ? 'Used this round'
              : actionsLeft(sheet.value) < 1
                ? 'No actions left'
                : '',
            free: true,
          },
        ]
      : []
    const gift = freeCasts(sheet.value).find((g) => castTier(s) <= g.max)
    if (gift) {
      const counter = giftCounter(gift.ability)
      asReaction.push({
        key: 'gift',
        label: `Cast · free (${gift.ability})`,
        why: counter && counter.used >= counter.max ? usedUpLabel(counter) : '',
        free: true,
      })
    }
    if (s.tier === 0) return asReaction
    const alts: SpellAlt[] = [...asReaction]
    const pool = manaPool(sheet.value)
    if (chaos.value && plain && mana >= 1)
      alts.push({
        key: 'chaos',
        label: `Cast · ${mana - 1} mana · Invoke Chaos`,
        why: mana - 1 > pool ? 'Not enough mana' : '',
      })
    const self = abilityMatch(
      /\bYou may cast ([A-Z][\w ]+?) without Pilfering Power by including yourself in the damage\b/,
    )
    if (self?.m[1] === s.name && pact.value)
      alts.push({ key: 'self', label: `Cast · you're in the blast (${self.name})`, why: '' })
    const temp = abilityMatch(
      /\bYou can cast ([A-Z][\w ]+?) or ([A-Z][\w ]+?) without Pilfering Power by expending (\d+) temp HP\b/,
    )
    if (temp && (temp.m[1] === s.name || temp.m[2] === s.name)) {
      const n = Number(temp.m[3])
      alts.push({
        key: 'temp',
        label: `Cast · ${n} temp HP (${temp.name})`,
        why: sheet.value.tempHp < n ? `Needs ${n} temp HP` : '',
      })
    }
    const hp = abilityMatch(/\bPay half your max HP to cast ANY (\w+) spell\b/)
    if (hp && s.school === hp.m[1]!.toLowerCase()) {
      const half = Math.floor(sheet.value.hpMax / 2)
      alts.push({
        key: 'hp',
        label: `Cast · ${half} HP (${hp.name})`,
        why: sheet.value.hp <= half ? 'Not enough HP' : '',
      })
    }
    const free = abilityMatch(/\(1\/Safe Rest\) You can cast ([A-Z][\w ]+?) for 0 mana\b/)
    if (free?.m[1] === s.name) {
      const counter = freeCounter(free.name)
      alts.push({
        key: 'free',
        label: `Cast · 0 mana (${free.name})`,
        why: !counter || counter.used >= counter.max ? 'Used this Safe Rest' : '',
      })
    }
    const initiative = initiativeCasts(sheet.value).find((c) => c.spell === s.name)
    if (initiative && initiativeCastReady(sheet.value, s.name)) {
      const extra = castTier(s) - s.tier
      alts.push({
        key: 'initiative',
        label: `Cast · ${extra ? `${extra} mana` : 'free'} (${initiative.ability})`,
        why: extra > pool ? 'Not enough mana' : '',
        free: true,
      })
    }
    const wounds = abilityMatch(/\bGain 1d4 Wounds to cast ([A-Z][\w ]+)\b/)
    if (wounds?.m[1]?.trim() === s.name)
      alts.push({ key: 'wounds', label: `Cast · 1d4 Wounds (${wounds.name})`, why: '' })
    return alts
  }

  /** The limit on a free cast's ability (Archdruid, 1/encounter), when it has one. */
  function giftCounter(name: string) {
    return abilityCounters(sheet.value, draft.value.level).find(
      (e) => abilityBaseName(e.ability.name) === name,
    )?.counters[0]
  }

  function freeCounter(name: string) {
    return abilityCounters(sheet.value, draft.value.level)
      .find((e) => abilityBaseName(e.ability.name) === name)
      ?.counters.find((c) => c.period === 'rest')
  }

  function primordial(s: SpellDef, spent: number): string {
    if (spent < 2 || !has(/\bSpending 2\+ mana on a spell grants an additional effect\b/)) return ''
    const wil = sheet.value.stats.WIL
    if (s.school === 'ice') {
      sheet.value.tempHp = Math.max(sheet.value.tempHp, wil)
      return `Primordial Force: ${wil} temp HP.`
    }
    if (s.school === 'lightning') primordialDamage = wil
    const effect: Record<string, string> = {
      lightning: `deal ${wil} more damage`,
      radiant: `you may heal a creature within 6 spaces ${wil} HP`,
      wind: 'gain a flying speed this turn and move up to 6 spaces for free',
    }
    return effect[s.school] ? `Primordial Force: ${effect[s.school]}.` : ''
  }

  /** Greedy Pact's 20+: the spell being cast counts 1 tier higher. */
  let pactBoost = 0

  function greedyPact(hurt: number): string {
    if (!has(/\bWhen you would take damage from Pilfer Power, make a STR save\b/))
      return takeDamage(sheet.value, hurt, draft.value.level)
    if (sheet.value.ownDice)
      return `Greedy Pact: make a STR save (1–9: take ${hurt}; 10–19: take 10; 20+: no damage and the spell is 1 tier higher), then apply it.`
    const save = rollDie(20) + sheet.value.stats.STR
    if (save >= 20) {
      pactBoost = 1
      return `Greedy Pact: STR save ${save}, no damage and the spell is cast 1 tier higher.`
    }
    const taken = save >= 10 ? Math.min(10, hurt) : hurt
    return `Greedy Pact: STR save ${save}, you take ${taken}. ${takeDamage(sheet.value, taken, draft.value.level)}`
  }

  /**
   * Tier each spell is set to be cast at, when upcast. Shared per sheet, so the
   * spell cards, the attack cards and the board's Cast menu all set the same one.
   */
  const upcast = useState<Record<string, number>>(`nimble-upcast-${draft.value.id}`, () => ({}))

  function castTier(s: SpellDef): number {
    if (s.tier === 0) return 0
    if (pact.value || reaver.value) return Math.max(s.tier, maxTier.value)
    return Math.max(s.tier, Math.min(maxTier.value, upcast.value[s.name] ?? s.tier))
  }

  const tiers = computed(() => {
    const groups = new Map<number, SpellDef[]>()
    for (const s of known.value) groups.set(s.tier, [...(groups.get(s.tier) ?? []), s])
    return [...groups.entries()].map(([tier, list]) => ({
      tier,
      label:
        tier === 0
          ? 'Cantrips · free'
          : reaver.value
            ? `Tier ${tier} · Shadow Exploit`
            : pact.value
              ? `Tier ${tier} · ${pact.value.name}`
              : `Tier ${tier} · ${tier} mana`,
      spells: list.map((s) => {
        const at = castTier(s)
        const usesPact = !!pact.value && s.tier > 0
        const usesMinions = reaver.value && s.tier > 0
        const discount = !!archmage.value && s.tier > 0 && !usesPact && !usesMinions
        const actions =
          chargedActions(sheet.value, s) ?? Math.max(0, spellActions(s.cast) - (discount ? 1 : 0))
        const full = Math.max(0, (discount ? at - 5 : at) - dyingDiscount(sheet.value, s))
        const mana = usesPact || usesMinions ? full : methodicalMana(sheet.value, full)
        const methodical = mana < full
        const left = actionsLeft(sheet.value)
        const spread = actions > left && left > 0
        const acts = spread ? ` · ${left} of ${actions} act` : actions ? ` · ${actions} act` : ''
        const verb = spread ? 'Start casting' : 'Cast'
        const n = minionCost.value
        // Waiting for your turn in combat: only reaction spells and free (0-action) casts;
        // a damaging spell is an attack and waits whatever it costs (castReason).
        const waiting = sheet.value.inEncounter && !sheet.value.turnActive
        const notNow = spellNotNow(
          {
            reaction: REACTION.test(s.desc),
            actions,
            damaging: waiting && !!spellDamage(sheet.value, draft.value.level, s, at),
          },
          sheet.value,
        )
        return {
          ...s,
          at,
          /** 'Not your turn' while waiting in combat (reaction spells and free casts excepted). */
          notNow,
          mana,
          discount,
          used: ONCE_PER_TURN.test(s.desc) && turnUsed(sheet.value, `${s.name}@turn`),
          /** What the spell needs that isn't there (you Charged, a Smoldering target). */
          needs: spellNeeds(sheet.value, s, target.value),
          alts: spellAlts(s, mana, !usesPact && !usesMinions),
          actions,
          usesPact,
          usesMinions,
          bloodLabel: usesMinions && bloodCast.value ? `Cast · 1 Wound${acts}` : '',
          canUpcast: !pact.value && !reaver.value && s.tier > 0 && maxTier.value > s.tier,
          short: usesMinions
            ? n > sheet.value.summons.filter((m) => m.def === 'shadow-minion').length
            : !usesPact && mana > manaPool(sheet.value),
          spread,
          busy: castingBlocks(sheet.value, actions),
          noActions: actions > 0 && actionsLeft(sheet.value) === 0,
          /** Short cost, for compact lists. */
          cost:
            s.tier === 0
              ? 'free'
              : usesMinions
                ? `${n} minion${n === 1 ? '' : 's'}`
                : usesPact
                  ? hungering.value
                    ? 'free'
                    : '1 use'
                  : `${mana} mana`,
          label:
            s.tier === 0
              ? `${verb} · free${acts}`
              : usesMinions
                ? `${verb} at tier ${at} · ${n} minion${n === 1 ? '' : 's'}${acts}`
                : usesPact
                  ? `${verb} at tier ${at} · ${hungering.value ? 'free (Hungering Shadows)' : '1 use'}${acts}`
                  : `${verb} · ${mana} mana${discount ? ' (Archmage)' : ''}${methodical ? ' (Methodical)' : ''}${acts}`,
        }
      }),
    }))
  })

  type CastableSpell = (typeof tiers.value)[number]['spells'][number]

  const help = computed(() =>
    reaver.value
      ? `Cut off from your patron: tiered spells are cast at your highest tier by sacrificing shadow minions (Shadow Exploit: 1, then 1 more for each spell cast that way this encounter)${bloodCast.value ? ' or by taking 1 Wound (My Blood, My Power)' : ''}. Cantrips cost nothing.`
      : pact.value
        ? `Tiered spells use ${pact.value.name} in place of mana; cantrips cost nothing. Save DC is 10+KEY. Multi-target and AoE spells do not miss or crit.`
        : SPELL_RULES,
  )

  function setUpcast(s: SpellDef, tier: number) {
    upcast.value = { ...upcast.value, [s.name]: Math.max(s.tier, Math.min(maxTier.value, tier)) }
  }

  /** Casts; an attack spell's roll can take an ally's reroll (useAllyReroll). */
  function cast(s: CastableSpell, withWound = false, alt?: AltKey, roll = false) {
    if (!roll || !spellDamage(sheet.value, draft.value.level, s, s.at))
      return castNow(s, withWound, alt, roll)
    rerollable(
      'attack',
      () => castNow(s, withWound, alt, roll),
      (line) => {
        say(line)
        options.onResult?.(line)
      },
      (n) => (balladDamage = n),
    )
  }

  function castNow(s: CastableSpell, withWound = false, alt?: AltKey, roll = false) {
    const free = !!s.alts.find((a) => a.key === alt)?.free
    if (!canEdit.value || (s.busy && !free)) return
    const incapacitated = conditionMods(sheet.value, situation.value).incapacitated
    if (incapacitated) return say(`${s.name}: you are ${incapacitated} and can’t cast.`)
    if (s.notNow && !free) return say(`${s.name}: not your turn.`)
    if (s.used)
      return say(
        `${s.name}: already cast this turn. A 1/turn spell can be cast again only on another creature’s turn (Core p. 8).`,
      )
    if (s.needs) return say(`${s.name}: ${s.needs.toLowerCase()}.`)
    const insist = s.tier === 0 && !!sheet.value.uses[INSIST]?.used
    const stretched = !free && !insist && !!sheet.value.uses[STRETCHED]?.used
    if (s.noActions && !free && !insist) {
      const message = 'No actions left: they come back when your turn ends.'
      say(message)
      return
    }
    const notes: string[] = []
    let patronHurt = 0
    const option = alt ? s.alts.find((a) => a.key === alt) : undefined
    if (alt && (!option || option.why)) return option?.why && say(`${s.name}: ${option.why}.`)
    if (alt === 'reaction' || (alt === 'gift' && s.tier === 0))
      notes.push(`Cast ${s.name} · ${payAlt(s, alt)}`)
    else if (s.tier === 0) notes.push(`Cast ${s.name} (cantrip).`)
    else if (alt) {
      const paid = payAlt(s, alt)
      if (!paid) return
      notes.push(`Cast ${s.name} at tier ${s.at} · ${paid}`)
    } else if (s.usesMinions && withWound) {
      const charges = payBloodCast(sheet.value, draft.value.level)
      notes.push(`Cast ${s.name} at tier ${s.at} · took 1 Wound (My Blood, My Power).${charges}`)
    } else if (s.usesMinions) {
      const n = payShadowExploit(sheet.value)
      notes.push(
        `Cast ${s.name} at tier ${s.at} · sacrifice ${n} shadow minion${n === 1 ? '' : 's'}.${sacrificeMinions(sheet.value, n, draft.value.level)}`,
      )
    } else if (s.usesPact && sheet.value.uses[HUNGERING_FREE]?.used) {
      sheet.value.uses[HUNGERING_FREE] = { used: 0 }
      notes.push(`Cast ${s.name} at tier ${s.at} · no Pilfered Power (Hungering Shadows).`)
    } else if (s.usesPact) {
      const res = sheet.value.resource
      res.count += 1
      notes.push(`Cast ${s.name} at tier ${s.at}.`)
      if (res.count > pactLimit.value) {
        patronHurt = Math.floor(sheet.value.hpMax / 2)
        notes.push(`Over your limit: your patron deals ${patronHurt} damage to you.`)
      }
    } else {
      if (!spendMana(sheet.value, s.mana)) return
      notes.push(
        `Cast ${s.name}${s.at > s.tier ? ` upcast to tier ${s.at}` : ''} · ${s.mana} mana${s.discount ? ' (Archmage: 1 action and 5 mana less)' : ''}.`,
      )
      notes.push(primordial(s, s.mana))
    }
    if (s.tier > 0 && !s.usesPact && !s.usesMinions && (!alt || alt === 'chaos')) {
      const counter = s.discount ? archmage.value : null
      if (counter)
        sheet.value.uses[counter.id] = { ...sheet.value.uses[counter.id], used: counter.used + 1 }
      if (sheet.value.uses[METHODICAL]?.used) sheet.value.uses[METHODICAL] = { used: 0 }
    }
    notes.push(spellSelfEffects(sheet.value, s).trim())
    const armor = armorNow(sheet.value, draft.value.level).value
    notes.push(freeDefend(s, s.at, armor).trim())
    const block = freeDefendBlock(s, s.at, armor)
    if (block !== null) startDefending(sheet.value, block)
    healedNow = 0
    notes.push(healing(s).trim(), wardNote(s).trim())
    const allyFx = nimbleAllyEffect(s.name)
    allyOffer.value =
      healedNow || allyFx
        ? {
            hero: draft.value.id,
            spell: s.name,
            ...healOffer(sheet.value, draft.value.id, s.name, healedNow),
            ...(allyFx ? { effect: allyFx } : {}),
          }
        : null
    const status = statusFromSpell(s.name)
    if (status && !sheet.value.conditions.includes(status))
      notes.push(`On yourself? Turn on ${status} in Conditions.`)
    // Actions the turn can't cover carry over; Concentration starts once it is cast.
    if (insist) {
      sheet.value.uses[INSIST] = { used: 0 }
      notes.push('I INSIST: free, ignoring all disadvantage; it can’t miss.')
    }
    if (stretched) {
      sheet.value.uses[STRETCHED] = { used: 0 }
      notes.push(
        `Stretch Time: ${Math.max(1, s.actions - 1)} action${s.actions - 1 > 1 ? 's' : ''}.`,
      )
    }
    const progress = castSpell(
      sheet.value,
      s.name,
      free || insist ? 0 : stretched ? Math.max(1, s.actions - 1) : s.actions,
      draft.value.level,
      s.at,
    ).trim()
    if (progress) notes.push(progress)
    if (patronHurt) notes.push(greedyPact(patronHurt))
    insisting = insist
    if (ONCE_PER_TURN.test(s.desc)) sheet.value.uses[`${s.name}@turn`] = { used: 1 }
    const boosted = pactBoost ? { ...s, at: s.at + pactBoost } : s
    pactBoost = 0
    const waits = sheet.value.casting.spell === s.name && sheet.value.casting.actions > 0
    if (waits && spellDamage(sheet.value, draft.value.level, s, s.at)) {
      deferred.value = { spell: s.name, at: boosted.at, roll }
      notes.push('Its damage comes when it takes effect.')
    } else {
      const double =
        (alt === 'reaction' && !!reactionCast(s)?.double) ||
        cowardlyTarget(s, !!target.value.covered)
      notes.push(strike(boosted, roll, double ? 2 : 1))
    }
    insisting = false
    if (sheet.value.dying) notes.push('Dying: DC 10 STR save or take 1 Wound.')
    // A Defend-for-free reaction that burns melee attackers isn't you attacking (Invisible stays).
    if (/\bdamage\b/i.test(s.desc) && !REACTION.test(s.desc))
      notes.push(endEffects(sheet.value, 'attack').trim())
    notes.push(endEffects(sheet.value, 'spell').trim())
    const message = notes.filter(Boolean).join(' ')
    say(message)
    options.onResult?.(message)
  }

  function strike(s: CastableSpell, roll: boolean, mult = 1): string {
    const notes: string[] = []
    if (roll) notes.push(damageNote(s, mult))
    const echo = !!sheet.value.uses[ECHO]?.used && s.tier > 0
    const single = !!spellDamage(sheet.value, draft.value.level, s, s.at)?.single
    if (roll && echo && single) {
      sheet.value.uses[ECHO] = { used: 0 }
      const price = echoMana(sheet.value, s.mana)
      notes.push(
        spendMana(sheet.value, price)
          ? `Echo Casting, 2nd target (${price} mana): ${damageNote(s)}`
          : `Echo Casting needs ${price} mana for the copy; you have ${manaPool(sheet.value)}.`,
      )
    }
    if (sheet.value.ownDice && spellDamage(sheet.value, draft.value.level, s, s.at))
      critReady.value = { ...critReady.value, [`spell:${s.name}`]: 1 }
    if (spellDamage(sheet.value, draft.value.level, s, s.at)) {
      if (sheet.value.turnActive) sheet.value.rushed += 1
      notes.push(spendHelp(sheet.value).trim())
    }
    return notes.filter(Boolean).join(' ')
  }

  const deferred = useState<{ spell: string; at: number; roll: boolean } | null>(
    `nimble-deferred-cast-${draft.value.id}`,
    () => null,
  )
  const reporters = useState(`nimble-spell-reporters-${draft.value.id}`, () => 0)
  if (options.onResult) {
    reporters.value += 1
    onScopeDispose(() => (reporters.value -= 1))
  }
  watch(
    () => sheet.value.casting.spell,
    (now) => {
      const wait = deferred.value
      if (now || !wait || !canEdit.value || (!options.onResult && reporters.value > 0)) return
      deferred.value = null
      const found = tiers.value.flatMap((g) => g.spells).find((x) => x.name === wait.spell)
      if (!found) return
      const line = `${wait.spell} takes effect: ${strike({ ...found, at: wait.at }, wait.roll)}`
      say(line)
      options.onResult?.(line)
    },
    { flush: 'sync' },
  )

  /** The healing or the status went to an ally (SheetAllyOffer): say it, and it's off offer. */
  function allySent(line: string, what: 'heal' | 'effect') {
    allyOfferSent(allyOffer, what)
    say(line)
    options.onResult?.(line)
  }

  function payAlt(s: CastableSpell, alt: AltKey): string {
    const v = sheet.value
    if (alt === 'reaction') {
      const reaction = reactionCast(s)!
      spendActions(v, 1)
      v.reactionsUsed = [...v.reactionsUsed, reaction.name]
      return `as a reaction (${reaction.name}), spent 1 action${reaction.double ? ', double damage' : ''}.`
    }
    if (alt === 'chaos') {
      if (!spendMana(v, s.mana - 1)) return ''
      const twice = has(/\bWhenever you Invoke Chaos, you may roll twice\b/) ? ', twice' : ''
      const adv = has(/\bWhenever you Invoke Chaos, roll with advantage\b/)
        ? ', with advantage'
        : ''
      return `${s.mana - 1} mana. Invoke Chaos: roll on the Chaos Table${adv}${twice}. ${primordial(s, s.mana - 1)}`.trim()
    }
    if (alt === 'self')
      return 'no Pilfered Power: you are in the damage too (advantage on the save).'
    if (alt === 'temp') {
      const n = Number(
        /by expending (\d+) temp HP/.exec(v.abilities.map((a) => a.desc).join(' '))?.[1] ?? 0,
      )
      v.tempHp -= n
      return `spent ${n} temp HP.`
    }
    if (alt === 'hp') {
      const half = Math.floor(v.hpMax / 2)
      v.hp -= half
      return `paid ${half} HP. The next creature to hit you in melee this encounter takes ${Math.floor(half / 2)} cold damage.`
    }
    if (alt === 'free') {
      const owner = s.alts.find((a) => a.key === 'free')?.label.match(/\(([^)]+)\)/)?.[1] ?? ''
      const counter = freeCounter(owner)
      if (counter) v.uses[counter.id] = { ...v.uses[counter.id], used: counter.used + 1 }
      return `0 mana (${owner}).`
    }
    if (alt === 'gift') {
      const gift = freeCasts(v).find((g) => s.at <= g.max)
      if (!gift) return ''
      delete v.uses[gift.key]
      const counter = giftCounter(gift.ability)
      if (counter) v.uses[counter.id] = { ...v.uses[counter.id], used: counter.used + 1 }
      return `free, no actions or mana (${gift.ability}).`
    }
    if (alt === 'initiative') {
      const extra = s.at - s.tier
      if (extra && !spendMana(v, extra)) return ''
      v.uses[`${s.name}~ready`] = { used: 0 }
      const owner = initiativeCasts(v).find((c) => c.spell === s.name)?.ability ?? ''
      return `${extra ? `${extra} mana for the upcast` : 'free'}, no actions (${owner}).`
    }
    if (v.ownDice) return 'roll 1d4 and mark that many Wounds.'
    const n = rollDie(4)
    return `${n} Wound${n === 1 ? '' : 's'} (1d4).${gainWounds(v, n, draft.value.level)}`
  }

  /** Heal's roll, and Vampiric Greed's Wound, damage and healing. */
  function healing(s: CastableSpell): string {
    const h = healDice(sheet.value, s, s.at, s.mana)
    if (h) {
      const cleanse = h.cleanse ? ' You may also heal 1 negative condition or 1 Wound.' : ''
      if (sheet.value.ownDice)
        return `Roll ${h.count}d${h.sides}+${h.mod} healing yourself.${cleanse}`
      const maxed = takeMaxHeal(sheet.value)
      const r = maxed
        ? {
            total: h.count * h.sides + h.mod,
            rolls: Array.from({ length: h.count }, () => h.sides),
          }
        : rollDice({ count: h.count, sides: h.sides, mod: h.mod })
      healedNow = r.total
      noteHealing(sheet.value, r.total)
      const line = `Heals ${r.total} HP (${h.count}d${h.sides}: ${r.rolls.join(', ')} ${sign(h.mod)})${maxed ? ' (Powerful Healer: the max)' : ''}.${cleanse}`
      showOutcome({ label: s.name, total: r.total, detail: line })
      return line
    }
    const d = lifeDrain(s)
    if (!d) return ''
    const wound = gainWounds(sheet.value, d.wounds, draft.value.level)
    const cost = `You gain ${d.wounds} Wound${d.wounds === 1 ? '' : 's'}.${wound}`
    const saves = ' Gain 1 more Wound for each creature that makes its STR save.'
    if (sheet.value.ownDice)
      return `${cost} Roll ${d.count}d${d.sides} against each adjacent creature and heal the damage done.${saves}`
    const r = rollDice({ count: d.count, sides: d.sides, mod: 0 })
    heal(sheet.value, r.total)
    const line = `${cost} ${r.total} damage to each adjacent creature (${d.count}d${d.sides}: ${r.rolls.join(', ')}); healed ${r.total} HP, ${r.total} more for each other creature hit.${saves}`
    showOutcome({ label: s.name, total: r.total, detail: line })
    return line
  }

  /** The cast in progress is I INSIST's cantrip: it ignores disadvantage and can't miss. */
  let insisting = false

  function damageNote(s: CastableSpell, mult = 1): string {
    const damage = spellDamage(sheet.value, draft.value.level, s, s.at)
    const primal = primordialDamage
    primordialDamage = 0
    if (!damage) return ''
    const type = damage.type ? ` ${damage.type}` : ''
    const odds = conditionMods(sheet.value, situation.value, {
      ...attackOdds.value,
      condemned: (target.value.condemned ?? 0) + (target.value.glowing ? 1 : 0),
      covered: !!target.value.covered,
      restrained: !!target.value.restrained,
    })
    const rushed =
      (nullified(sheet.value) || insisting
        ? -odds.advantage
        : sheet.value.rushed + odds.disadvantage) - upcastAdvantage(s, s.at)
    spendNullify(sheet.value)
    const rush =
      rushed > 0 ? ` with ${rushed}× disadvantage` : rushed < 0 ? ` with ${-rushed}× advantage` : ''
    const rules = {
      ...spellRollRules(s, s.at, target.value),
      ...(insisting ? { noMiss: true } : {}),
    }
    // This attack takes the target's Condemn advantage, and outside combat the
    // Disadvantage and Advantage steppers set for it.
    if (target.value.condemned || target.value.glowing)
      target.value = { ...target.value, condemned: 0, glowing: false }
    if (!sheet.value.inEncounter) attackOdds.value = { disadvantage: 0, advantage: 0 }
    const backfire = missHitsCaster(s)
    const fixed = /^\d+$/.test(damage.text) ? Number(damage.text) : 0
    if (fixed) {
      const effects = spellOnHit(
        s,
        { miss: false, crit: false },
        target.value,
        s.at,
        abilitySlows(sheet.value, s),
      )
      target.value = { ...target.value, ...effects.target }
      const hit = armorHit((fixed + primal) * mult, (fixed + primal) * mult, armorOf(s))
      const line = `${hit.damage}${type} damage, no roll${hit.note}.${effects.note}`
      showOutcome({ label: s.name, total: hit.damage, detail: line })
      return line
    }
    if (s.name === 'Vicious Mockery') sheet.value.uses[MOCKERY_ROLL] = { used: OWN_MOCKERY }
    if (sheet.value.ownDice || !damage.rollable) {
      const onHit = spellOnHit(
        s,
        { miss: false, crit: false },
        target.value,
        s.at,
        abilitySlows(sheet.value, s),
      )
      const chips = onHit.chips.length
        ? ` If it hits, ${onHit.chips.join(' and ')} on the Target row.`
        : ''
      const strikesYou = backfire ? ' On a miss it strikes you instead: take that damage.' : ''
      const given = spendAllyEffect(sheet.value, 'mandate')
      const mandate = given
        ? ` ${given.from}’s Shining Mandate: roll a d${given.value ?? 6} and add it on a hit.`
        : ''
      const bump = rules.bump ? ` Upcast: raise any die by ${rules.bump}.` : ''
      const anyMax = rules.critOnAnyMax
        ? ' Any die at its max counts as a crit (the target is Hampered).'
        : ''
      return `Roll ${damage.text}${type}${rush} yourself${damage.single ? ' (a 1 on the first die misses)' : ''}${mult > 1 ? `, then double the damage` : ''}.${armorRule(armorOf(s))}${anyMax}${bump}${onHit.note}${chips}${strikesYou}${mandate}`
    }
    const stormed = s.school === 'wind' && !!sheet.value.uses[STORM_MAX]?.used
    if (stormed) sheet.value.uses[STORM_MAX] = { used: 0 }
    const maxExpr = stormed ? parseDice(damage.dice) : null
    const result = maxExpr
      ? {
          total: maxExpr.count * maxExpr.sides + maxExpr.mod,
          miss: false,
          crit: false,
          detail: 'Stormborn: the max, no roll',
          dice: Array.from({ length: maxExpr.count }, () => maxExpr.sides),
        }
      : rollSpellDamage(damage, Math.random, rushed, rules)
    if (!result) return ''
    const given = spendAllyEffect(sheet.value, 'mandate')
    const ballad = result.miss ? 0 : balladDamage
    balladDamage = 0
    if (result.miss) {
      if (s.name === 'Vicious Mockery') sheet.value.uses[MOCKERY_ROLL] = { used: 0 }
      let back = ''
      if (backfire) {
        const struck = result.dice.reduce((a, b) => a + b, 0) + (parseDice(damage.dice)?.mod ?? 0)
        const hurt = takeDamage(sheet.value, struck, draft.value.level).trim()
        back = ` It strikes you instead: ${struck}${type} damage.${hurt ? ` ${hurt}` : ''}`
      }
      const fate = spellRollNotes(sheet.value, { miss: true, crit: false })
      showOutcome({ label: s.name, total: 0, detail: `Miss (first die rolled a 1).${back}${fate}` })
      return `Miss (first die rolled a 1)${rush} [${result.detail}].${back}${fate}`
    }
    if (s.name === 'Vicious Mockery') sheet.value.uses[MOCKERY_ROLL] = { used: result.dice[0] ?? 0 }
    const expr = parseDice(damage.dice)
    const isCrit = result.crit
    const maxCrit = isCrit && !!rules.critOnAnyMax && result.dice[0] !== expr?.sides
    const bonus = isCrit ? critBonus(s, s.at) : 0
    const crit = isCrit
      ? ` ${critTriggers(sheet.value, draft.value.level, s.name, target.value.maxHp)}`
      : ''
    const judged = given ? rollDie(given.value ?? 6) : 0
    const hit = armorHit(
      (result.total + bonus + judged + ballad + primal) * mult,
      ((expr?.mod ?? 0) + ballad + primal) * mult,
      armorOf(s),
      isCrit,
    )
    const effects = spellOnHit(
      s,
      { miss: false, crit: isCrit },
      target.value,
      s.at,
      abilitySlows(sheet.value, s),
    )
    target.value = { ...target.value, ...effects.target }
    const why = maxCrit ? ' (a max die against a Hampered target)' : ''
    const extra = `${rules.bump ? `, upcast +${rules.bump} to the dice` : ''}${bonus ? `, +${bonus} on the crit` : ''}${judged ? `, +${judged} Shining Mandate (${given!.from})` : ''}${ballad ? `, +${ballad} Heroic Ballad` : ''}${primal ? `, +${primal} Primordial Force` : ''}${mult > 1 ? `, ×${mult}` : ''}`
    const chaos = spellRollNotes(sheet.value, { miss: false, crit: isCrit })
    const line = `${hit.damage}${type} damage${hit.note}${isCrit ? ` · critical${why}` : ''}${rush} [${damage.dice}: ${result.detail}${extra}].${effects.note}${crit.trimEnd()}${chaos}`
    // The tray's total: modifiers, crit damage and armor, not just the dice.
    showOutcome({ label: s.name, total: hit.damage, detail: line })
    return line
  }

  const spellAttacks = computed(() =>
    tiers.value
      .flatMap((g) => g.spells)
      .flatMap((s) => {
        const damage = spellDamage(sheet.value, draft.value.level, s, s.at)
        if (!damage || REACTION.test(s.desc)) return []
        const range = /^(Range|Reach|Line|Cone)[^.]*/.exec(s.desc)?.[0] ?? ''
        const cond = conditionMods(sheet.value, situation.value, {
          ...attackOdds.value,
          condemned: (target.value.condemned ?? 0) + (target.value.glowing ? 1 : 0),
          covered: !!target.value.covered,
          restrained: !!target.value.restrained,
        })
        const odds =
          (nullified(sheet.value) ? -cond.advantage : sheet.value.rushed + cond.disadvantage) -
          upcastAdvantage(s, s.at)
        const why = castReason(s, {
          turnActive: !sheet.value.inEncounter || sheet.value.turnActive,
          incapacitated: cond.incapacitated,
        })
        return [
          {
            key: `spell:${s.name}`,
            name: s.name,
            dmg: damage.text,
            armorDmg: armorDice(damage.text, armorOf(s)),
            critBy: [
              ...critTriggerSources(sheet.value, s.name),
              spellOnCrit(s, target.value).note ? `${s.name}’s crit` : '',
            ].filter(Boolean),
            critReady: !!critReady.value[`spell:${s.name}`],
            /**
             * The player rolled a crit themselves: the spell's own crit effect on the
             * target (Flame Dart: Smoldering) and "whenever they would crit", once.
             */
            crit: () => {
              if (!canEdit.value || !spendCrit(critReady, `spell:${s.name}`)) return
              const own = spellOnCrit(s, target.value)
              target.value = { ...target.value, ...own.target }
              const message = `${s.name} crit!${own.note} ${critTriggers(sheet.value, draft.value.level, s.name, target.value.maxHp)}`
              say(message.trim())
              options.onResult?.(message.trim())
            },
            armorWhy: armorDiceWhy(damage.text, armorOf(s)),
            props: [
              range,
              damage.type,
              ONCE_PER_TURN.test(s.desc) ? '1/turn' : '',
              damage.single ? '' : 'does not miss',
            ]
              .filter(Boolean)
              .join(' · '),
            tier: s.tier,
            price: s.cost,
            rushed: Math.max(0, odds),
            advantage: Math.max(0, -odds),
            oddsWhy: oddsReasons(sheet.value.rushed, cond),
            cost: [
              `${s.actions} action${s.actions === 1 ? '' : 's'}`,
              s.at > s.tier || s.discount
                ? `${s.cost}${s.at > s.tier ? ` (tier ${s.at})` : ''}`
                : '',
            ]
              .filter(Boolean)
              .join(' · '),
            why,
            spell: s,
            run: () => cast(s, false, undefined, true),
          },
        ]
      }),
  )

  const spellAttackTiers = computed(() =>
    [...new Set(spellAttacks.value.map((a) => a.tier))]
      .sort((a, b) => a - b)
      .map((tier) => ({
        tier,
        label: tiers.value.find((g) => g.tier === tier)?.label ?? `Tier ${tier}`,
        spells: spellAttacks.value.filter((a) => a.tier === tier),
      })),
  )

  /** Spells cast as a reaction ("Reaction: When attacked…"), offered beside the reactions. */
  const reactionSpells = computed(() =>
    tiers.value
      .flatMap((g) => g.spells)
      .filter((s) => REACTION.test(s.desc))
      .map((s) => ({
        ...s,
        trigger: /\bReaction:\s*([^.]+)/.exec(s.desc)?.[1]?.trim() ?? '',
        blocked: s.needs
          ? s.needs
          : s.used
            ? 'Used this turn'
            : s.busy
              ? 'Finish casting first'
              : s.noActions
                ? 'No actions left'
                : s.short
                  ? s.usesMinions
                    ? `Needs ${s.cost}`
                    : `Needs ${s.mana} mana`
                  : '',
      })),
  )

  /** Spells that summon (Summon Shadows, Lifebinding Spirit…), cast from the Summons panel. */
  const summonSpells = computed(() =>
    tiers.value
      .flatMap((g) => g.spells)
      .filter((s) => !!summonBySource(s.name))
      .map((s) => ({
        ...s,
        summon: summonBySource(s.name)!.id,
        blocked:
          sheet.value.inEncounter && !sheet.value.turnActive
            ? 'Not your turn'
            : s.needs
              ? s.needs
              : s.used
                ? 'Used this turn'
                : s.busy
                  ? 'Finish casting first'
                  : s.noActions
                    ? 'No actions left'
                    : s.short
                      ? s.usesMinions
                        ? `Needs ${s.cost}`
                        : `Needs ${s.mana} mana`
                      : '',
      })),
  )

  const pool = computed(() => {
    if (reaver.value) {
      const minions = sheet.value.summons.filter((m) => m.def === 'shadow-minion').length
      return { label: 'Shadow minions', value: `${minions}`, low: minions < minionCost.value }
    }
    if (pact.value) {
      const left = pactLimit.value - sheet.value.resource.count
      return { label: pact.value.name, value: `${left}/${pactLimit.value}`, low: left <= 0 }
    }
    const { current, max, temp } = sheet.value.mana
    if (max <= 0 && temp <= 0) return null
    return {
      label: 'Mana',
      value: `${current}/${max}${temp ? ` +${temp}` : ''}`,
      low: current + temp <= 0,
    }
  })

  const utilityCasts = computed(() => {
    const v = sheet.value
    const waiting = v.inEncounter && !v.turnActive
    const left = actionsLeft(v)
    return utility.value.map((spell) => {
      const long = /\bCasting Time: ([^,]+)/i.exec(spell.cast)?.[1] ?? ''
      const reaction = REACTION.test(spell.desc)
      const actions = long ? 0 : reaction ? 1 : Number(/(\d+) action/i.exec(spell.cast)?.[1] ?? 1)
      const why =
        long && v.inEncounter
          ? `Takes ${long}: not in combat`
          : reaction
            ? v.reactionsUsed.includes(spell.name)
              ? 'Used this round'
              : v.inEncounter && left === 0
                ? 'No actions left'
                : ''
            : waiting
              ? 'Not your turn'
              : actions > left
                ? 'No actions left'
                : ''
      return { spell, long, reaction, actions, why }
    })
  })

  function castUtility(name: string) {
    if (!canEdit.value) return
    const u = utilityCasts.value.find((x) => x.spell.name === name)
    if (!u) return
    const v = sheet.value
    if (u.why) {
      const line = `${name}: ${u.why}.`
      say(line)
      options.onResult?.(line)
      return
    }
    if (v.inEncounter && u.actions) spendActions(v, u.actions)
    if (u.reaction) v.reactionsUsed = [...v.reactionsUsed, name]
    const message = [
      `${name}: cast (utility spell${u.reaction ? ', as a reaction' : ''}). ${u.spell.desc}`,
      endEffects(v, 'spell').trim(),
    ]
      .filter(Boolean)
      .join(' ')
    say(message)
    options.onResult?.(message)
  }

  /** Vengeful Blast: a minion died, so Shadow Blast is cast as a reaction, even if cast this turn. */
  const vengeful = computed(() => {
    if (!has(/\bWhenever a minion dies, you may cast Shadow Blast as a reaction\b/)) return null
    const blast = tiers.value.flatMap((t) => t.spells).find((x) => x.name === 'Shadow Blast')
    if (!blast) return null
    // A reaction, so 1/round like every reaction (Core p. 14), however many minions die.
    const why = !sheet.value.uses[VENGEFUL_READY]?.used
      ? 'When a minion dies'
      : sheet.value.reactionsUsed.includes('Vengeful Blast')
        ? 'Used this round'
        : sheet.value.inEncounter && actionsLeft(sheet.value) < 1
          ? 'No actions left'
          : ''
    return { spell: blast, why }
  })

  function vengefulBlast() {
    const v = vengeful.value
    if (!canEdit.value || !v) return
    if (v.why) return say(`Vengeful Blast: ${v.why.toLowerCase()}.`)
    sheet.value.uses[VENGEFUL_READY] = { used: 0 }
    spendActions(sheet.value, 1)
    sheet.value.reactionsUsed = [...sheet.value.reactionsUsed, 'Vengeful Blast']
    const message =
      `Vengeful Blast: Shadow Blast as a reaction (1 action). ${damageNote(v.spell)}`.trim()
    say(message)
    options.onResult?.(message)
  }

  return {
    vengeful,
    vengefulBlast,
    allyOffer,
    allySent,
    known,
    utility,
    utilityCasts,
    castUtility,
    maxTier,
    tiers,
    reactionSpells,
    summonSpells,
    spellAttacks,
    spellAttackTiers,
    pool,
    help,
    setUpcast,
    cast,
  }
}
