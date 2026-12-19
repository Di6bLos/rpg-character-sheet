// Regression tests for the sixth class pass's whole-party sessions: bugs that only show when one
// hero's ability lands on another hero at the same table.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import type { NimbleSheet } from '../../types/sheets'
import { character, withSheet } from '../helpers/board'
import { hero, onTurn } from './kit'

const inserted: { character_id: string; amount?: number }[] = []
vi.mock('~/lib/supabase', () => ({
  supabase: {
    from: () => ({
      insert: async (rows: { character_id: string; amount?: number }[]) => {
        inserted.push(...(Array.isArray(rows) ? rows : [rows]))
        return { error: null }
      },
    }),
  },
}))

const g = globalThis as unknown as Record<string, (...a: unknown[]) => unknown>
const settle = () => new Promise((r) => setTimeout(r, 0))

/** Bram, seated beside the hero, at `hp` of 30 with `wounds` of 6. */
function roster(hp: number, wounds = 0) {
  return [
    { character_id: 'test-Hero', character_name: 'Hero', display_name: 'me' },
    {
      character_id: 'bram',
      character_name: 'Bram',
      display_name: 'bram',
      character_system: 'nimble',
      summary: { hp, hpMax: 30, wounds, woundsMax: 6 },
    },
  ]
}

type Offer = { heal?: number; dying?: { times: number; source: string } } | null

/** Runs `fn` with the hero's sheet open in a campaign seated with Bram. */
async function seated<T>(
  sheet: NimbleSheet,
  level: number,
  bram: ReturnType<typeof roster>,
  fn: () => Promise<T>,
) {
  g.useCampaignStore = () => ({ roster: async () => bram })
  let out: T | undefined
  await withSheet(character(sheet, 'nimble', level), async () => {
    ;(g.useSheet!() as { campaignId: { value: string } }).campaignId.value = 'camp'
    await settle()
    await nextTick()
    out = await fn()
  })
  return out as T
}

afterEach(() => {
  inserted.length = 0
  vi.restoreAllMocks()
})

describe('Shepherd (Mercy): Merciful Healing on a Dying ally (Heroes p. 53)', () => {
  // "When an effect caused by you heals a Dying creature, they are healed for twice as much."
  it('Heal sent to a Dying ally heals twice as much', async () => {
    const sheet = onTurn(hero('shepherd', 5, 'mercy'), 5)
    const sent = await seated(sheet, 5, roster(0, 1), async () => {
      const offer = g.useNimbleAllyOffer!() as { value: Offer }
      offer.value = g.healOffer!(sheet, 'test-Hero', 'Heal', 5) as Offer
      expect(offer.value?.dying).toEqual({ times: 2, source: 'Merciful Healing' })
      const send = g.useAllySend!() as {
        heal: (id: string, n: number, spell: string, dying?: unknown) => Promise<{ line: string }>
      }
      return send.heal('bram', 5, 'Heal', offer.value?.dying)
    })
    expect(inserted).toEqual([expect.objectContaining({ character_id: 'bram', amount: 10 })])
    expect(sent.line).toContain('regains 10 HP (Merciful Healing')
  })

  it('a conscious ally gets the healing rolled, and a dead one none of the doubling', async () => {
    const sheet = onTurn(hero('shepherd', 5, 'mercy'), 5)
    const dying = { times: 2, source: 'Merciful Healing' }
    for (const [bram, amount] of [
      [roster(12), 5],
      [roster(0, 6), 5],
    ] as const) {
      inserted.length = 0
      await seated(sheet, 5, [...bram], async () =>
        (g.useAllySend!() as { heal: (...a: unknown[]) => Promise<unknown> }).heal(
          'bram',
          5,
          'Heal',
          dying,
        ),
      )
      expect(inserted[0]?.amount).toBe(amount)
    }
  })

  it('only a Mercy Shepherd doubles it: Malice offers the plain amount', () => {
    expect(
      (g.healOffer!(hero('shepherd', 5, 'malice'), 'h', 'Heal', 5) as Offer)?.dying,
    ).toBeUndefined()
  })
})

describe('Healing an ability rolls is offered to a seated ally', () => {
  it('Searing Light’s healing (only ever for a Dying creature) can be sent, already doubled', async () => {
    const sheet = onTurn(hero('shepherd', 5, 'mercy'), 5)
    const offer = await seated(sheet, 5, roster(0, 1), async () => {
      const actions = g.useNimbleActions!({}) as {
        abilities: { value: { name: string; counters: unknown[] }[] }
        spend: (c: unknown, name: string, n: number, also: unknown[], as?: string) => void
      }
      const entry = actions.abilities.value.find((e) => e.name === 'Searing Light')!
      actions.spend(entry.counters[0], 'Searing Light', 1, [], 'healing')
      return (g.useNimbleAllyOffer!() as { value: Offer }).value
    })
    expect(offer?.heal).toBeGreaterThan(0)
    expect(offer?.dying).toBeUndefined()
  })
})
