import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import type { BattleTile } from '~/composables/useBattleActions'
import type { NimbleSheet } from '~/types/sheets'
import { nimbleAllyCode, parseAllyEffect, receiveNimbleAlly } from '~/utils/allyEffects'
import { character, withSheet } from './helpers/board'
import { hero, onTurn } from './classRules/kit'

const inserted: { character_id: string; effect: string }[] = []
vi.mock('~/lib/supabase', () => ({
  supabase: {
    from: () => ({
      insert: async (rows: { character_id: string; effect: string }[]) => {
        inserted.push(...rows)
        return { error: null }
      },
    }),
  },
}))

const g = globalThis as unknown as Record<string, (...a: unknown[]) => unknown>
const ROSTER = [
  { character_id: 'test-Hero', character_name: 'Hero', display_name: 'me' },
  { character_id: 'bram', character_name: 'Bram', display_name: 'bram' },
  { character_id: 'wren', character_name: 'Wren', display_name: 'wren' },
]

/** The board's tiles for `sheet` seated at a campaign with Bram and Wren, and what they said. */
async function board(sheet: NimbleSheet, level: number) {
  g.useCampaignStore = () => ({ roster: async () => ROSTER })
  const said: string[] = []
  let tiles: { value: BattleTile[] } = { value: [] }
  await withSheet(character(sheet, 'nimble', level), async () => {
    ;(g.useSheet!() as { campaignId: { value: string } }).campaignId.value = 'camp'
    tiles = (
      g.useBattleActions!({ onResult: (m: string) => said.push(m) }) as {
        actions: { value: BattleTile[] }
      }
    ).actions
    await new Promise((r) => setTimeout(r, 0))
    await nextTick()
  })
  return { tile: (name: string) => tiles.value.find((t) => t.name === name), said }
}

const settle = () => new Promise((r) => setTimeout(r, 0))

afterEach(() => {
  inserted.length = 0
  vi.restoreAllMocks()
})

describe('giving an effect to a seated ally (hero_effects)', () => {
  it('Songweaver’s Inspiration (Herald of Courage 11, Heroic Ballad): reroll with advantage and +WIL, an action, temp HP for all', async () => {
    const sheet = onTurn(hero('songweaver', 11, 'courage', ['Heroic Ballad']), 11)
    const wil = sheet.stats.WIL
    const { tile } = await board(sheet, 11)
    const t = tile('Songweaver’s Inspiration')!
    expect(t.choices?.map((c) => c.label)).toEqual(['Bram', 'Wren'])
    t.choices![0]!.use()
    await settle()
    expect(inserted).toEqual(
      expect.arrayContaining([
        {
          campaign_id: 'camp',
          character_id: 'bram',
          effect: `ally:nimble:Inspiration (advantage)#${wil}`,
        },
        { campaign_id: 'camp', character_id: 'bram', effect: 'ally:nimble:Action#1' },
        { campaign_id: 'camp', character_id: 'wren', effect: `ally:nimble:Temp HP#${wil}` },
      ]),
    )
  })

  it('Shield Wall (Commander Bulwark 15): the worn shield’s armor to the ally picked, or to everyone', async () => {
    const sheet = hero('commander', 15, 'bulwark')
    sheet.inventory.push({ name: 'Iron Shield', qty: '1', worn: true })
    const { tile } = await board(sheet, 15)
    const t = tile('Shield Wall')!
    expect(t.choices?.map((c) => c.label)).toEqual(['Bram', 'Wren', 'Every ally within 2 spaces'])
    t.choices![2]!.use()
    await settle()
    expect(inserted.map((r) => [r.character_id, r.effect])).toEqual([
      ['bram', 'ally:nimble:Shield Wall#4'],
      ['wren', 'ally:nimble:Shield Wall#4'],
    ])
  })

  it('Courage! on an ally spends the 1/encounter use and arms it on their sheet', async () => {
    const sheet = onTurn(hero('oathsworn', 4, 0, ['Courage!']), 4)
    const { tile } = await board(sheet, 4)
    tile('Courage!')!.choices![1]!.use()
    await settle()
    expect(inserted.map((r) => [r.character_id, r.effect])).toEqual([
      ['wren', 'ally:nimble:Courage'],
    ])
    expect(Object.entries(sheet.uses).find(([k]) => k.startsWith('Courage!'))?.[1].used).toBe(1)
  })

  it('Shining Mandate sends the Judgment Die for the ally to roll on their next attack', async () => {
    const sheet = onTurn(hero('oathsworn', 4, 0, ['Shining Mandate']), 4)
    sheet.resource.rolls = [3]
    const { tile, said } = await board(sheet, 4)
    tile('Shining Mandate')!.choices![0]!.use()
    await settle()
    expect(inserted[0]?.effect).toMatch(/^ally:nimble:Shining Mandate#\d+$/)
    expect(said.at(-1)).toContain('Bram adds a d')
    expect(tile('Shining Mandate')!.unavailable).toBe('Used this round')
  })
})

describe('an ally’s reroll on the receiving sheet', () => {
  it('a miss rerolled with Inspiration plays the attack again: one action, effect spent', async () => {
    const sheet = onTurn(hero('berserker', 3), 3)
    receiveNimbleAlly(sheet, parseAllyEffect(nimbleAllyCode('Inspiration'))!, 'Lark')
    const rolls = [0]
    vi.spyOn(Math, 'random').mockImplementation(() => rolls.shift() ?? 0.5)
    const said: string[] = []
    await withSheet(character(sheet, 'nimble', 3), async () => {
      const actions = g.useNimbleActions!({ onResult: (m: string) => said.push(m) }) as {
        attacks: { value: { name: string; roll: () => void }[] }
      }
      const { offers } = g.useAllyReroll!() as {
        offers: { value: { label: string; use: () => void }[] }
      }
      actions.attacks.value[0]!.roll()
      expect(said.at(-1)).toContain('miss')
      expect(sheet.actionsSpent).toBe(1)
      expect(offers.value.map((o) => o.label)).toEqual(['Reroll with Lark’s Inspiration'])
      offers.value[0]!.use()
      expect(said.at(-2)).toMatch(/^Reroll with Lark’s Inspiration: the 1 rerolled to \d+\.$/)
      expect(said.at(-1)).toMatch(/\d+ damage/)
      expect([sheet.actionsSpent, sheet.rushed, sheet.allyEffects]).toEqual([1, 1, []])
      expect(offers.value).toEqual([])
    })
  })

  it('Manual dice: no automatic offer (the Ally effects strip asks for the new roll)', async () => {
    const sheet = onTurn(hero('berserker', 3), 3)
    sheet.ownDice = true
    receiveNimbleAlly(sheet, parseAllyEffect(nimbleAllyCode('Inspiration'))!, 'Lark')
    await withSheet(character(sheet, 'nimble', 3), async () => {
      const actions = g.useNimbleActions!({}) as { attacks: { value: { roll: () => void }[] } }
      const { offers } = g.useAllyReroll!() as { offers: { value: unknown[] } }
      actions.attacks.value[0]!.roll()
      expect(offers.value).toEqual([])
      expect(sheet.allyEffects?.length).toBe(1)
    })
  })
})

describe('a status given to allies ends with the caster’s Concentration (pass 3)', () => {
  it('Warding Bond: the caster’s Concentration ends, every seated ally is told; only the warded one drops it', async () => {
    const sheet = onTurn(hero('oathsworn', 6), 6)
    sheet.concentration = 'Warding Bond'
    await board(sheet, 6)
    const live = g.useSheet!() as { draft: { value: { sheet: { concentration: string } } } }
    live.draft.value.sheet.concentration = ''
    await nextTick()
    await settle()
    expect(inserted.map((r) => [r.character_id, r.effect])).toEqual([
      ['bram', 'ally:nimble:Ends Warded'],
      ['wren', 'ally:nimble:Ends Warded'],
    ])

    const bram = hero('berserker', 6)
    receiveNimbleAlly(bram, parseAllyEffect(nimbleAllyCode('Warded'))!, 'Thorne')
    receiveNimbleAlly(bram, parseAllyEffect(nimbleAllyCode('Ends Warded'))!, 'Someone else')
    expect(bram.conditions).toContain('Warded')
    const line = receiveNimbleAlly(bram, parseAllyEffect(inserted[0]!.effect)!, 'Thorne').line
    expect(line).toContain('no longer Warded')
    expect(bram.conditions).not.toContain('Warded')
    expect(bram.allyEffects).toEqual([])
  })
})
