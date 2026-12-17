import { describe, expect, it } from 'vitest'
import { campaignPowers, inviteToken, seatsToFill } from '~/utils/campaigns'

describe('inviteToken', () => {
  it('reads a full link, a path or a bare token', () => {
    expect(inviteToken('https://lantern.app/join/abc123XYZ')).toBe('abc123XYZ')
    expect(inviteToken('  http://localhost:3100/join/abc-123_xy/?ref=1 ')).toBe('abc-123_xy')
    expect(inviteToken('/join/abcdef12')).toBe('abcdef12')
    expect(inviteToken('abcdef12')).toBe('abcdef12')
  })

  it('refuses what can’t be a token', () => {
    expect(inviteToken('')).toBeNull()
    expect(inviteToken('hi')).toBeNull()
    expect(inviteToken('not a link at all')).toBeNull()
    expect(inviteToken('https://example.com/other/thing')).toBeNull()
  })
})

describe('seatsToFill', () => {
  it('lists empty tables, unseated players and waiting invites', () => {
    const rows = seatsToFill([
      { id: 'a', name: 'Empty', players: [], pendingInvites: 0 },
      { id: 'b', name: 'Full', players: [{ seated: true }], pendingInvites: 0 },
      {
        id: 'c',
        name: 'Half',
        players: [{ seated: true }, { seated: false }, { seated: false }],
        pendingInvites: 1,
      },
    ])
    expect(rows).toEqual([
      { id: 'a', name: 'Empty', line: 'No players yet' },
      { id: 'c', name: 'Half', line: '2 players haven’t seated a hero · 1 invite waiting' },
    ])
  })
})

describe('campaignPowers', () => {
  it('lets the GM do everything', () => {
    expect(campaignPowers({ role: 'gm' })).toEqual({ gm: true, assist: true, staff: false })
  })
  it('gives a chosen player the assist tools only', () => {
    expect(campaignPowers({ role: 'player', assistant: true })).toEqual({
      gm: false,
      assist: true,
      staff: false,
    })
    expect(campaignPowers({ role: 'player', assistant: false }).assist).toBe(false)
  })
  it('lets site staff assist at any table they sit at', () => {
    expect(campaignPowers({ role: 'player', siteRole: 'moderator' })).toEqual({
      gm: false,
      assist: true,
      staff: true,
    })
    expect(campaignPowers({ role: 'player', siteRole: 'admin' }).assist).toBe(true)
    expect(campaignPowers({ role: 'player', siteRole: 'member' }).assist).toBe(false)
  })
})
