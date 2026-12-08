import { describe, expect, it } from 'vitest'
import { heroStatus, needsYou, sortTables, tableCard, type TableInput } from '~/utils/dashboard'

const base: TableInput = {
  id: 'c1',
  name: 'Test Table',
  system: 'nimble',
  myRole: 'player',
  myCharacterId: 'h1',
  gmName: 'Dana',
  playerCount: 4,
  encounter: null,
}
const fight = {
  combatants: [
    { id: 'x1', name: 'Goblin', character_id: null },
    { id: 'x2', name: 'Iriel', character_id: 'h1' },
  ],
  round: 3,
  activeId: 'x2',
}

describe('dashboard tables', () => {
  it('reads a quiet table', () => {
    const c = tableCard(base, { h1: 'Iriel' })
    expect(c).toMatchObject({ fighting: false, round: null, acting: null, myTurn: false })
    expect(c.heroName).toBe('Iriel')
    expect(c.people).toBe('GM Dana · 4 players')
  })

  it('knows when the viewer is acting', () => {
    const c = tableCard({ ...base, encounter: fight }, { h1: 'Iriel' })
    expect(c).toMatchObject({ fighting: true, round: 3, acting: 'Iriel', myTurn: true })
  })

  it('treats an empty order as no encounter', () => {
    const c = tableCard({ ...base, encounter: { combatants: [], round: 2, activeId: null } }, {})
    expect(c.fighting).toBe(false)
  })

  it('says the GM runs it and has no hero', () => {
    const c = tableCard({ ...base, myRole: 'gm', playerCount: 1, encounter: fight }, {})
    expect(c.people).toBe('You run it · 1 player')
    expect(c.heroId).toBeNull()
    expect(c.myTurn).toBe(false)
  })

  it('puts the viewer’s turn first, then fights, then the rest', () => {
    const a = tableCard({ ...base, id: 'a', name: 'Alpha' }, {})
    const b = tableCard(
      { ...base, id: 'b', name: 'Beta', myCharacterId: 'h9', encounter: fight },
      {},
    )
    const c = tableCard({ ...base, id: 'c', name: 'Gamma', encounter: fight }, {})
    expect(sortTables([a, b, c]).map((t) => t.id)).toEqual(['c', 'b', 'a'])
  })
})

describe('hero status', () => {
  const tables = [tableCard({ ...base, encounter: fight }, {})]
  it('says acting now, the table, or none', () => {
    expect(heroStatus('h1', tables)).toMatchObject({
      text: 'Acting now · Test Table',
      tone: 'acting',
    })
    expect(heroStatus('h2', tables)).toMatchObject({ text: 'No table', tone: 'none' })
    const quiet = [tableCard(base, {})]
    expect(heroStatus('h1', quiet)).toMatchObject({ text: 'Test Table', tone: 'table' })
  })
})

describe('needs you', () => {
  it('orders turn, invites, unread, then missing stories', () => {
    const needs = needsYou({
      tables: [tableCard({ ...base, encounter: fight }, { h1: 'Iriel' })],
      invites: [{ id: 'i1', inviterName: 'Dana', campaignName: 'Saltmarsh', system: 'Nimble' }],
      unread: [
        { campaignId: 'c1', campaignName: 'Test Table', count: 3, to: '/b' },
        { campaignId: 'c2', campaignName: 'Quiet', count: 0, to: '/q' },
      ],
      heroes: [
        { id: 'h1', name: 'Iriel', classLine: 'Mage', backstory: 'Left the academy.' },
        { id: 'h2', name: 'Bella', classLine: 'Songweaver', backstory: '  ' },
      ],
      boardLink: (id) => `/campaigns/${id}/board/battle`,
    })
    expect(needs.map((n) => n.kind)).toEqual(['turn', 'invite', 'unread', 'backstory'])
    expect(needs[0]).toMatchObject({ title: 'Your turn at Test Table', note: 'Iriel · round 3' })
    expect(needs[3]).toMatchObject({ title: 'Bella has no backstory', to: '/character/h2' })
  })
})
