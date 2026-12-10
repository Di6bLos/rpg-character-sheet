import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { CampaignNpc } from '~/types'

const { from } = vi.hoisted(() => ({ from: vi.fn() }))
vi.mock('~/lib/supabase', () => ({ supabase: { from } }))

const { useNpcStore } = await import('~/stores/npc')

const npc = (image: string | null): CampaignNpc => ({
  id: 'n1',
  campaign_id: 'c1',
  pool_npc_id: null,
  system: 'nimble',
  kind: 'monster',
  name: 'Goblin',
  level: '1',
  stat_block: { hp: 10 },
  image_path: image,
  source: 'homebrew',
  ai_generated: false,
  gm_notes: '',
  created_at: '',
  updated_at: '',
})

beforeEach(() => {
  setActivePinia(createPinia())
  from.mockReset()
  vi.stubGlobal('ensureNpcEntry', vi.fn().mockResolvedValue(true))
})

afterEach(() => vi.unstubAllGlobals())

describe('adding a campaign creature to initiative', () => {
  it('uses the saved portrait when the selected creature is stale', async () => {
    const insert = vi.fn().mockResolvedValue({ error: null })
    from.mockImplementation((table: string) => {
      if (table === 'campaign_npcs')
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: () => Promise.resolve({ data: npc('/monsters/goblin.webp'), error: null }),
              }),
            }),
          }),
        }
      if (table === 'combatants')
        return {
          select: () => ({ eq: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }) }),
          insert,
        }
      throw new Error(`Unexpected table ${table}`)
    })

    await useNpcStore().addToInitiative(npc(null), 1)

    expect(insert.mock.calls[0]![0][0].portrait_path).toBe('/monsters/goblin.webp')
    expect(ensureNpcEntry).toHaveBeenCalledWith(
      expect.objectContaining({ image_path: '/monsters/goblin.webp' }),
    )
  })

  it('does not add tokens if the current creature cannot be read', async () => {
    const insert = vi.fn().mockResolvedValue({ error: null })
    from.mockImplementation((table: string) => {
      if (table === 'campaign_npcs')
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: () => Promise.resolve({ data: null, error: new Error('read failed') }),
              }),
            }),
          }),
        }
      return {
        select: () => ({ eq: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }) }),
        insert,
      }
    })

    await expect(useNpcStore().addToInitiative(npc(null), 1)).rejects.toThrow('read failed')
    expect(insert).not.toHaveBeenCalled()
  })
})
