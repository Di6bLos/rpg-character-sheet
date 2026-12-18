// The battle board's tiles for abilities that trigger off what the hero did or what happened to
// them, rather than being spent from a counter: moving (Thunderous Steps, Eager for Battle),
// landing (Into the Fray), a hit on its way in (Autoshields). Each reads the state
// utils/nimbleTracked.ts keeps and says why it can't be used yet.
import type { NimbleSheet } from '~/types/sheets'
import type { BattleTile } from '~/composables/useBattleActions'
import { CHAOS_TABLE, CONTROL_TABLE } from '~/data/nimble/chaos'
import { abilityCounters, actionsLeft, DEMAND_OWED, SNEAK_LANDED } from '~/utils/nimblePlay'
import { HEALED_KEY } from '~/utils/nimbleClassRules'
import { upgradesFor } from '~/utils/nimbleUpgrades'
import { parseDice, rollDice } from '~/utils/dice'
import {
  CHAOS_NOW,
  controlChosen,
  demandControl,
  invokeChaos,
  invokesChaos,
  EXPLOIT_CONTEST,
  FRAY_LANDED,
  armAutoshields,
  autoshieldsWhy,
  eagerMove,
  eagerMoveWhy,
  drinkPotion,
  moveAction,
  moveWhy,
  potionDice,
  potions,
  nimbleSpeed,
  shieldWall,
  blazingBurn,
  blurDodge,
  WINDSTEP_PASSED,
  direbeastForm,
  knownBoons,
  STORM_MAX,
  takeBoon,
  thunderfangKill,
  fightPickerWhy,
  MOCKERY_ROLL,
  OWN_MOCKERY,
  rhapsodyWhy,
  vortexPulse,
  vortexWhy,
  shiningMandate,
  giveShiningMandate,
  spacesMoved,
  stompThunderously,
  thunderousSteps,
} from '~/utils/nimbleTracked'
import {
  ALLY_EFFECT_NAMES,
  OPTIMISTIC_USED,
  moveItGift,
  optimistic,
  standFastGift,
  type AllyGift,
} from '~/utils/nimbleAllyEffects'
import { orderUpgrade } from '~/utils/nimblePlay'

const BASE = { tier: null, actions: 0, mana: 0, dice: '', school: null } as const

/** Limited-use abilities whose tile here replaces their plain counter tile. */
export const TRACKED_COUNTERS = new Set([
  'Cunning Strike',
  'Force of Will',
  'Fight Picker',
  'Autoshields',
])

const INSPIRATION = 'Songweaver’s Inspiration'

export function useTrackedTiles(
  onResult: (message: string) => void,
  nimble: ReturnType<typeof useNimbleActions>,
  allies: { readonly value: { id: string; name: string }[] } = { value: [] },
  spells?: ReturnType<typeof useNimbleSpells>,
  giveAllies: (allyId: string, gifts: AllyGift[], label: string) => void = () => {},
) {
  const { draft, canEdit } = useSheet<NimbleSheet>()
  const sheet = computed(() => draft.value.sheet)
  const prepaid = useState(`nimble-prepaid-${draft.value.id}`, () => 0)
  const waiting = computed(() => sheet.value.inEncounter && !sheet.value.turnActive)
  const target = useAttackTarget()
  const counter = (name: string) =>
    abilityCounters(sheet.value, draft.value.level).find(
      (e) => e.ability.name === name || e.ability.name.startsWith(`${name} (`),
    )?.counters[0]
  const desc = (name: string) =>
    sheet.value.abilities.find((a) => a.name === name || a.name.startsWith(`${name} (`))?.desc ?? ''
  const run = (name: string, fn: () => string) => () => {
    if (canEdit.value) onResult(fn().replace(/^(?![A-Z][^:]*:)/, `${name}: `))
  }

  /** Spell effects that change speed (Electrocharge, Fly…), on the Move tile's Upgraded by. */
  const speedUps = (): Partial<BattleTile> => {
    const names = upgradesFor(sheet.value, { target: 'Move' }, draft.value.level).map((m) => m.name)
    return names.length ? { upgrades: { target: 'Move', names } } : {}
  }

  return computed<BattleTile[]>(() => {
    const s = sheet.value
    const out: BattleTile[] = []
    const tile = (t: Partial<BattleTile> & Pick<BattleTile, 'key' | 'name' | 'use'>) =>
      out.push({
        ...BASE,
        kind: 'ability',
        group: 'support',
        detail: '',
        desc: desc(t.name),
        offTurn: false,
        unavailable: '',
        ...t,
      })

    tile({
      key: 'tracked:move',
      name: 'Move',
      actions: 1,
      detail: `Up to ${nimbleSpeed(s)} spaces · moved ${spacesMoved(s)}`,
      desc: 'Move up to your speed (Core p. 12). Spaces moved this turn feed abilities that need movement.',
      unavailable: waiting.value ? 'Not your turn' : moveWhy(s),
      use: run('Move', () => moveAction(s)),
      ...speedUps(),
    })

    const steps = thunderousSteps(s)
    if (steps)
      tile({
        key: 'tracked:thunderous-steps',
        name: 'Thunderous Steps',
        detail: `After ${steps.need}+ spaces while Raging · ${s.stats.STR} bludgeoning`,
        unavailable: steps.why,
        use: run('Thunderous Steps', () => stompThunderously(s)),
      })

    const eager = eagerMoveWhy(s)
    if (eager !== null)
      tile({
        key: 'tracked:eager',
        name: 'Eager for Battle',
        detail: `Free move ${2 * s.stats.DEX} · first turn`,
        unavailable: eager,
        use: run('Eager for Battle', () => eagerMove(s)),
      })

    if (s.uses[FRAY_LANDED]?.used)
      tile({
        key: 'tracked:fray-attack',
        name: 'Into the Fray: free attack',
        group: 'attack',
        detail: 'Landed beside 2+ enemies',
        desc: desc('Into the Fray'),
        use: run('Into the Fray', () => {
          s.uses[FRAY_LANDED] = { used: 0 }
          prepaid.value += 1
          return 'Into the Fray: your next attack roll is free.'
        }),
      })

    const cunning = counter('Cunning Strike')
    if (cunning) {
      const landed = s.uses[SNEAK_LANDED]
      const rolled = landed?.used ?? 0
      const max = landed?.max ?? 0
      const dc = 10 + s.stats.INT
      tile({
        key: 'tracked:cunning-strike',
        name: 'Cunning Strike',
        detail: `${cunning.max - cunning.used}/${cunning.max} per encounter · STR save DC ${dc}`,
        pool: { label: 'Cunning Strike', left: cunning.max - cunning.used, max: cunning.max },
        unavailable:
          cunning.used >= cunning.max
            ? 'Used this encounter'
            : rolled
              ? ''
              : 'Land a Sneak Attack first',
        choices: [
          {
            key: 'failed',
            label: `Failed the save: max Sneak Attack (+${Math.max(0, max - rolled)})`,
            unavailable: '',
            use: run('Cunning Strike', () => {
              s.uses[cunning.id] = { ...s.uses[cunning.id], used: cunning.used + 1 }
              s.uses[SNEAK_LANDED] = { used: 0 }
              return `Cunning Strike: the target failed its DC ${dc} STR save; your Sneak Attack deals its max ${max}: +${max - rolled} damage.`
            }),
          },
          {
            key: 'saved',
            label: 'Saved: the use comes back',
            unavailable: '',
            use: run('Cunning Strike', () => {
              s.uses[SNEAK_LANDED] = { used: 0 }
              return `Cunning Strike: the target saved; no use spent.`
            }),
          },
        ],
        use: () => {},
      })
    }

    if (s.uses[EXPLOIT_CONTEST]?.used)
      tile({
        key: 'tracked:exploit',
        name: 'Exploit Weakness: contest',
        desc: desc('Exploit Weakness'),
        detail: 'Contested INT check',
        offTurn: true,
        choices: [
          {
            key: 'won',
            label: 'Won: Vicious Opportunist works on it',
            unavailable: '',
            use: run('Exploit Weakness', () => {
              s.uses[EXPLOIT_CONTEST] = { used: 0 }
              target.value = { ...target.value, exploited: true }
              return 'Exploit Weakness: you won; Vicious Opportunist works on this target as if it were Distracted (Target row: Exploited).'
            }),
          },
          {
            key: 'lost',
            label: 'Lost',
            unavailable: '',
            use: run('Exploit Weakness', () => {
              s.uses[EXPLOIT_CONTEST] = { used: 0 }
              return 'Exploit Weakness: the target won the contest.'
            }),
          },
        ],
        use: () => {},
      })

    for (const p of potions(s))
      tile({
        key: `tracked:potion:${p.name}`,
        name: p.name,
        actions: 1,
        dice: potionDice(s, p.dice),
        detail: `${p.qty} carried · drink or give`,
        desc: `1 action to drink or give to an adjacent willing creature: heal ${potionDice(s, p.dice)} HP.`,
        pool: { label: p.name, left: p.qty, max: p.qty },
        unavailable: waiting.value
          ? 'Not your turn'
          : s.inEncounter && actionsLeft(s) < 1
            ? 'No actions left'
            : '',
        choices: [
          {
            key: 'self',
            label: 'Drink it',
            unavailable: '',
            use: run(p.name, () => drinkPotion(s, p.name, true)),
          },
          {
            key: 'ally',
            label: 'Give it to an ally',
            unavailable: '',
            use: run(p.name, () => drinkPotion(s, p.name, false)),
          },
        ],
        use: () => {},
      })

    const wall = shieldWall(s)
    if (wall) {
      const armor = Number.parseInt(wall.armor, 10) || 0
      const share = (ids: string[], who: string) =>
        run('Shield Wall', () => {
          for (const id of ids)
            giveAllies(
              id,
              [{ name: ALLY_EFFECT_NAMES.shieldWall, value: armor, to: 'ally' }],
              'Shield Wall',
            )
          return `Shield Wall: ${who} gain${ids.length === 1 ? 's' : ''} ALL the benefits of your ${wall.shield} (${wall.armor} armor) while within 2 spaces.`
        })
      tile({
        key: 'tracked:shield-wall',
        name: 'Shield Wall',
        offTurn: true,
        detail: wall.shield
          ? `Allies within 2: ${wall.shield} (${wall.armor} armor)`
          : 'Equip a shield',
        unavailable: wall.shield ? '' : 'Equip a shield',
        ...(allies.value.length && wall.shield
          ? {
              choices: [
                ...allies.value.map((a) => ({
                  key: a.id,
                  label: a.name,
                  unavailable: '',
                  use: share([a.id], a.name),
                })),
                ...(allies.value.length > 1
                  ? [
                      {
                        key: 'all',
                        label: 'Every ally within 2 spaces',
                        unavailable: '',
                        use: share(
                          allies.value.map((a) => a.id),
                          'every ally within 2 spaces',
                        ),
                      },
                    ]
                  : []),
              ],
            }
          : {}),
        use: run(
          'Shield Wall',
          () =>
            `Shield Wall: allies within 2 spaces gain ALL the benefits of your ${wall.shield} (${wall.armor} armor).`,
        ),
      })
    }

    const once = (key: string) => s.inEncounter && !!s.uses[key]?.used
    const moveIt = moveItGift(s, /\bfly\b/.test(orderUpgrade(s, 'Move it! Move it!')?.text ?? ''))
    if (moveIt && allies.value.length)
      tile({
        key: 'tracked:move-it',
        name: 'Move it! Move it!',
        offTurn: true,
        detail: 'When you roll Initiative · an ally: advantage, +3 speed',
        desc: desc('Move it! Move it!'),
        unavailable: !s.inEncounter
          ? 'When you roll Initiative'
          : once('Move it@encounter')
            ? 'Used this encounter'
            : '',
        choices: allies.value.map((a) => ({
          key: a.id,
          label: a.name,
          unavailable: '',
          use: run('Move it! Move it!', () => {
            s.uses['Move it@encounter'] = { used: 1 }
            giveAllies(a.id, [moveIt], 'Move it! Move it!')
            return `Move it! Move it!: you and ${a.name} have advantage on Initiative and +3 speed for 1 round${moveIt.name === ALLY_EFFECT_NAMES.moveItFly ? ' (and fly)' : ''}.`
          }),
        })),
        use: () => {},
      })

    const standFast = standFastGift(s)
    if (standFast && allies.value.length)
      tile({
        key: 'tracked:stand-fast',
        name: 'Stand Fast, Friends!',
        offTurn: true,
        detail: `When you roll Initiative · allies gain ${standFast.value} temp HP`,
        desc: desc('Stand Fast, Friends!'),
        unavailable: !s.inEncounter
          ? 'When you roll Initiative'
          : once('Stand Fast@encounter')
            ? 'Used this encounter'
            : '',
        use: run('Stand Fast, Friends!', () => {
          s.uses['Stand Fast@encounter'] = { used: 1 }
          giveAllies('', [standFast], 'Stand Fast, Friends!')
          return `Stand Fast, Friends!: every ally gains ${standFast.value} temp HP.`
        }),
      })

    const lucky = optimistic(s)
    if (lucky && allies.value.length)
      tile({
        key: 'tracked:optimistic',
        name: 'Optimistic',
        kind: 'reaction',
        group: 'react',
        offTurn: true,
        detail: 'An ally rerolls any single die · until healed to max HP',
        desc: desc('Optimistic'),
        unavailable: lucky.why,
        choices: allies.value.map((a) => ({
          key: a.id,
          label: a.name,
          unavailable: '',
          use: run('Optimistic', () => {
            s.uses[OPTIMISTIC_USED] = { used: 1 }
            giveAllies(a.id, [{ name: ALLY_EFFECT_NAMES.reroll, to: 'ally' }], 'Optimistic')
            return `Optimistic: ${a.name} may reroll any single die (keeping either); it shows on their sheet and in their dice tray.`
          }),
        })),
        use: () => {},
      })

    if (
      s.abilities.some((a) =>
        /\bmake a ranged opportunity attack against the same target\b/.test(a.desc),
      )
    )
      tile({
        key: 'tracked:no-escape',
        name: 'No Escape',
        kind: 'reaction',
        group: 'react',
        actions: 1,
        offTurn: true,
        detail: 'An ally made an opportunity attack · ranged',
        unavailable: actionsLeft(s) < 1 && s.inEncounter ? 'No actions left' : '',
        use: () => {
          if (canEdit.value) nimble.noEscape()
        },
      })

    if (invokesChaos(s)) {
      const now = CHAOS_TABLE.find((e) => e.roll === s.uses[CHAOS_NOW]?.used)
      const chaos = (picked?: number) =>
        run('Invoke Chaos', () => {
          const out = invokeChaos(s, draft.value.level, Math.random, picked)
          if (out.smoldering) target.value = { ...target.value, smoldering: true }
          return out.message
        })
      tile({
        key: 'tracked:chaos',
        name: 'Invoke Chaos',
        offTurn: true,
        detail: now ? `Now: ${now.roll} ${now.name}` : 'Roll on the Chaos Table',
        desc: `Roll a d20 on the Chaos Table (GM's Guide p. 114) when an ability says to Invoke Chaos. Ongoing effects last up to 1 minute or until Chaos is invoked again.${now ? ` Now: ${now.name}: ${now.text}` : ''}`,
        ...(s.ownDice
          ? {
              choices: CHAOS_TABLE.map((e) => ({
                key: String(e.roll),
                label: `${e.roll} ${e.name}`,
                unavailable: '',
                use: chaos(e.roll),
              })),
            }
          : {}),
        use: chaos(),
      })
    }

    const will = counter('Force of Will')
    if (will) {
      const chosen = controlChosen(s)
      const reacts = s.abilities.some((a) =>
        /\bYou may Demand Control as a Reaction\b/.test(a.desc),
      )
      const owed = s.uses[DEMAND_OWED]?.used ?? 0
      const why = owed
        ? ''
        : s.inEncounter && will.used >= will.max
          ? 'Used this round'
          : waiting.value && !reacts
            ? 'Only on your turn'
            : ''
      const demand = (key: string, affliction?: 'Charged' | 'Smoldering' | 'Slowed') =>
        run('Demand Control', () => {
          if (owed) s.uses[DEMAND_OWED] = { used: owed - 1 }
          else if (s.inEncounter) s.uses[will.id] = { ...s.uses[will.id], used: will.used + 1 }
          const out = demandControl(s, key, affliction)
          if (out.smoldering) target.value = { ...target.value, smoldering: true }
          if (out.hampered) target.value = { ...target.value, hampered: true }
          return out.message
        })
      const open = CONTROL_TABLE.filter((o) => !chosen.includes(o.key))
      tile({
        key: 'tracked:control',
        name: 'Force of Will',
        kind: (reacts || owed) && waiting.value ? 'reaction' : 'ability',
        group: (reacts || owed) && waiting.value ? 'react' : 'support',
        offTurn: reacts || owed > 0,
        detail: owed
          ? `You must Demand Control · ${open.length} of ${CONTROL_TABLE.length} left`
          : `Demand Control · 1/round · ${open.length} of ${CONTROL_TABLE.length} left`,
        desc: desc('Force of Will'),
        unavailable: why,
        choices: open.flatMap((o) =>
          o.key === 'affliction'
            ? (['Charged', 'Smoldering', 'Slowed'] as const).map((c) => ({
                key: `affliction:${c}`,
                label: `${o.name}: ${c}${c === 'Charged' ? ' (you)' : ''}`,
                unavailable: '',
                use: demand('affliction', c),
              }))
            : [{ key: o.key, label: o.name, unavailable: '', use: demand(o.key) }],
        ),
        use: () => {},
      })
    }

    const mandate = shiningMandate(s, draft.value.level)
    if (mandate) {
      const give = (who: string, id = '') =>
        run('Shining Mandate', () => {
          if (id) {
            giveAllies(
              id,
              [{ name: ALLY_EFFECT_NAMES.mandate, value: mandate.die, to: 'ally' }],
              'Shining Mandate',
            )
            return giveShiningMandate(s, draft.value.level, Math.random, who)
          }
          const out = giveShiningMandate(s, draft.value.level)
          return `${out} ${who} adds it to their next attack.`
        })
      tile({
        key: 'tracked:shining-mandate',
        name: 'Shining Mandate',
        kind: 'reaction',
        group: 'react',
        offTurn: true,
        detail: `Attacked while holding Judgment Dice · 1/round · d${mandate.die}`,
        unavailable: mandate.why,
        ...(allies.value.length
          ? {
              choices: allies.value.map((a) => ({
                key: a.id,
                label: a.name,
                unavailable: '',
                use: give(a.name, a.id),
              })),
            }
          : {}),
        use: give('An ally in your aura'),
      })
    }

    const vengeful = spells?.vengeful.value
    if (vengeful)
      tile({
        key: 'tracked:vengeful-blast',
        name: 'Vengeful Blast',
        kind: 'reaction',
        group: 'react',
        actions: 1,
        tier: 0,
        offTurn: true,
        dice: spells?.spellAttacks.value.find((a) => a.name === 'Shadow Blast')?.dmg ?? '',
        detail: 'A minion died · Shadow Blast as a reaction',
        unavailable: vengeful.why,
        use: () => spells!.vengefulBlast(),
      })

    const conduit = s.abilities.some((a) =>
      /\byou may expend 1 use of Searing Light to heal \(or damage, ignoring armor\) another target\b/.test(
        a.desc,
      ),
    )
    const searing = conduit ? counter('Searing Light') : undefined
    if (searing) {
      const healed = s.uses[HEALED_KEY]?.used ?? 0
      const left = searing.max - searing.used
      // Empowered Conduit (Heroes p. 53): the same use reaches 1 more creature.
      const to = s.abilities.some((a) =>
        /\bYour Conduit of Light may target 1 additional creature\b/.test(a.desc),
      )
        ? { who: 'up to 2 other targets', s: '' }
        : { who: 'another target', s: 's' }
      const echo = (how: 'heal' | 'harm') =>
        run('Conduit of Light', () => {
          s.uses[searing.id] = { ...s.uses[searing.id], used: searing.used + 1 }
          s.uses[HEALED_KEY] = { used: 0 }
          return how === 'heal'
            ? `Conduit of Light: ${to.who} within 6 spaces heal${to.s} ${healed} (1 Searing Light spent, ${left - 1} left).`
            : `Conduit of Light: ${to.who} within 6 spaces take${to.s} ${healed} radiant, ignoring armor (1 Searing Light spent, ${left - 1} left).`
        })
      tile({
        key: 'tracked:conduit',
        name: 'Conduit of Light',
        offTurn: true,
        detail: healed ? `Echo ${healed} · 1 Searing Light` : 'After you heal',
        pool: { label: 'Searing Light', left, max: searing.max },
        unavailable: !healed ? 'Heal first' : left < 1 ? 'No Searing Light left' : '',
        choices: [
          { key: 'heal', label: `Heal another ${healed}`, unavailable: '', use: echo('heal') },
          {
            key: 'harm',
            label: `Damage another ${healed}, ignoring armor`,
            unavailable: '',
            use: echo('harm'),
          },
        ],
        use: () => {},
      })
    }

    const vortex = vortexWhy(s)
    if (vortex !== null)
      tile({
        key: 'tracked:vortex',
        name: 'Vengeful Spirit: vortex',
        desc: desc('Vengeful Spirit'),
        detail: `End of your turn · ${s.uses['Vengeful Spirit~rounds@encounter']?.used ?? 0} rounds left`,
        offTurn: true,
        unavailable: vortex,
        use: run('Vengeful Spirit', () => vortexPulse(s, draft.value.level)),
      })

    const inspiration = counter(INSPIRATION)
    const inspirationLeft = inspiration ? inspiration.max - inspiration.used : 0
    const rhapsody = rhapsodyWhy(s, inspirationLeft)
    if (rhapsody !== null)
      tile({
        key: 'tracked:rhapsody',
        name: 'Rhapsody of the Normal',
        offTurn: true,
        detail: '1 Inspiration · Vicious Mockery 4+',
        pool: inspiration
          ? { label: 'Inspiration', left: inspirationLeft, max: inspiration.max }
          : undefined,
        unavailable: rhapsody,
        use: run('Rhapsody of the Normal', () => {
          if (inspiration)
            s.uses[inspiration.id] = { ...s.uses[inspiration.id], used: inspiration.used + 1 }
          const own =
            s.uses[MOCKERY_ROLL]?.used === OWN_MOCKERY
              ? ' (if your Mockery die rolled 4 or more)'
              : ''
          s.uses[MOCKERY_ROLL] = { used: 0 }
          return `Rhapsody of the Normal${own}: until the end of its next turn the target can only attack once for 1d4 and move 6 spaces (no armor, spells, flying, regeneration or other features). ${inspirationLeft - 1} Inspiration left.`
        }),
      })

    const picker = fightPickerWhy(s)
    if (picker !== null) {
      const taunt = (who: string) =>
        run('Fight Picker', () => {
          s.uses['Fight Picker~used@turn'] = { used: 1 }
          return `Fight Picker: ${who} Taunts the target until the end of its turn (instead of you).`
        })
      tile({
        key: 'tracked:fight-picker',
        name: 'Fight Picker',
        offTurn: true,
        detail: '1/turn · after Vicious Mockery damage',
        unavailable: picker,
        ...(allies.value.length
          ? {
              choices: allies.value.map((a) => ({
                key: a.id,
                label: a.name,
                unavailable: '',
                use: taunt(a.name),
              })),
            }
          : {}),
        use: taunt('An ally'),
      })
    }

    const form = direbeastForm(s)
    const boons = knownBoons(s)
    if (boons.length)
      tile({
        key: 'tracked:boon',
        name: 'Chimeric Boon',
        offTurn: true,
        detail: form
          ? form.boon
            ? `${form.source}: ${form.boon}`
            : `For your ${form.source}`
          : 'In a Direbeast form',
        desc: 'Whenever you shapeshift into a Direbeast form, you may modify it with 1 Chimeric Boon you know.',
        unavailable: !form
          ? 'Shift into a Direbeast form first'
          : form.boon
            ? `${form.boon} taken`
            : '',
        choices: boons.map((b) => ({
          key: b,
          label: b,
          unavailable: '',
          use: run('Chimeric Boon', () => takeBoon(s, b)),
        })),
        use: () => {},
      })

    if (s.effects.some((e) => e.source === 'Beast of the Pack'))
      tile({
        key: 'tracked:thunderfang-kill',
        name: 'Thunderfang: a kill',
        offTurn: true,
        detail: `+1d4 lightning per kill · now +${s.uses['Thunderfang~stacks@encounter']?.used ?? 0}d4`,
        desc: 'Whenever you crit or kill one or more enemies, Thunderfang gains a cumulative +1d4 lightning damage until combat ends. Crits count themselves; tap this after a kill.',
        use: run('Thunderfang', () => thunderfangKill(s)),
      })

    const shift = s.abilities.some((a) =>
      /\bdeal the max damage of a Wind spell by spending a charge of your Beastshift\b/.test(
        a.desc,
      ),
    )
      ? counter('Beastshift')
      : undefined
    if (shift)
      tile({
        key: 'tracked:stormborn',
        name: 'Stormborn: max Wind damage',
        offTurn: true,
        detail: `1 Beastshift charge · ${shift.max - shift.used} left`,
        desc: desc('Stormborn (2)'),
        pool: { label: 'Beastshift', left: shift.max - shift.used, max: shift.max },
        unavailable: s.uses[STORM_MAX]?.used
          ? 'Your next Wind spell deals its max'
          : shift.used >= shift.max
            ? 'No Beastshift charges left'
            : '',
        use: run('Stormborn', () => {
          s.uses[shift.id] = { ...s.uses[shift.id], used: shift.used + 1 }
          s.uses[STORM_MAX] = { used: 1 }
          return 'Stormborn: your next Wind spell deals its max damage instead of rolling.'
        }),
      })

    if (s.uses[WINDSTEP_PASSED]?.used)
      tile({
        key: 'tracked:blazing',
        name: 'Blazing Speed: burn',
        desc: desc('Blazing Speed'),
        detail: `${s.stats.STR + s.stats.DEX} fire to enemies passed`,
        choices: [
          {
            key: 'plain',
            label: 'Burn them',
            unavailable: '',
            use: run('Blazing Speed', () => blazingBurn(s, false)),
          },
          {
            key: 'smoldering',
            label: 'Double on Smoldering enemies',
            unavailable: '',
            use: run('Blazing Speed', () => {
              target.value = { ...target.value, smoldering: false }
              return blazingBurn(s, true)
            }),
          },
        ],
        use: () => {},
      })

    if (
      s.abilities.some((a) =>
        /\bWhen you Defend, you may first move up to half your speed away\b/.test(a.desc),
      )
    )
      tile({
        key: 'tracked:blur-dodge',
        name: 'Blur: out of range',
        kind: 'reaction',
        group: 'react',
        offTurn: true,
        desc: desc('Blur'),
        detail: 'After Blur: the next hit deals no damage',
        unavailable: s.reactionsUsed.includes('Defend') ? '' : 'Defend with Blur first',
        use: run('Blur', () => blurDodge(s)),
      })

    if (
      s.abilities.some((a) =>
        /\bWhenever you avoid all the damage of a melee attack\b/.test(a.desc),
      )
    )
      tile({
        key: 'tracked:momentum',
        name: 'Use Momentum',
        kind: 'reaction',
        group: 'react',
        offTurn: true,
        detail: 'A melee attack missed you or was fully Defended',
        use: run(
          'Use Momentum',
          () =>
            'Use Momentum: you swap places with the attacker; another creature now within the attack’s reach is hit instead.',
        ),
      })

    if (
      s.abilities.some((a) =>
        /\bInstead, it triggers whenever you could Interpose but don’t\b/.test(a.desc),
      )
    )
      tile({
        key: 'tracked:suffering',
        name: 'Aura of Suffering',
        kind: 'reaction',
        group: 'react',
        offTurn: true,
        detail: 'You could Interpose but didn’t: Radiant Judgment',
        unavailable: s.resource.rolls.length ? 'Judgment Dice held' : '',
        use: () => {
          if (canEdit.value) nimble.rollJudgment()
        },
      })

    if (s.concentration === 'Shadow Trap') {
      const sprung = !!s.uses['Shadow Trap~sprung@encounter']?.used
      const spring = (small: boolean) =>
        run('Shadow Trap', () => {
          s.uses['Shadow Trap~sprung@encounter'] = { used: 1 }
          if (small) target.value = { ...target.value, restrained: true }
          const hit = s.ownDice
            ? 'roll 3d12 yourself'
            : `${rollDice(parseDice('3d12')!).total} damage (3d12)`
          return `Shadow Trap: the creature that moved adjacent takes ${hit}.${small ? ' It is Restrained by shadowy tendrils while you concentrate or until it escapes.' : ''}`
        })
      tile({
        key: 'tracked:shadow-trap',
        name: 'Shadow Trap: sprung',
        kind: 'reaction',
        group: 'react',
        offTurn: true,
        dice: '3d12',
        detail: 'A creature moved adjacent to you',
        desc: 'The next creature to move adjacent to you suffers 3d12 damage; if Small or Tiny, it is also Restrained while you concentrate or until it escapes.',
        unavailable: sprung ? 'Already sprung' : '',
        choices: [
          { key: 'big', label: 'It springs (3d12)', unavailable: '', use: spring(false) },
          {
            key: 'small',
            label: 'Small or Tiny: also Restrained',
            unavailable: '',
            use: spring(true),
          },
        ],
        use: () => {},
      })
    }

    const shields = autoshieldsWhy(s)
    if (shields !== null)
      tile({
        key: 'tracked:autoshields',
        name: 'Autoshields',
        kind: 'reaction',
        group: 'react',
        offTurn: true,
        detail: `1/round · −${Math.max(0, s.stats.INT)} on the next hit`,
        desc: 'Manaforged Plate: (1/round) reduce the damage of an attack by INT for free.',
        unavailable: shields,
        use: run('Autoshields', () => armAutoshields(s)),
      })

    return out.map((t) => ({ ...t, offTurn: t.offTurn || (waiting.value && t.unavailable === '') }))
  })
}
