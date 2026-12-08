import { describe, expect, it } from 'vitest'
import { APP_LINKS, BAR_HEIGHT, navCurrent } from '~/utils/appNav'

describe('app nav', () => {
  it('matches a section and its sub-routes on whole segments', () => {
    const characters = APP_LINKS.find((l) => l.label === 'Characters')!
    expect(navCurrent('/characters', characters.match)).toBe(true)
    expect(navCurrent('/characters/new/pf2e', characters.match)).toBe(true)
    expect(navCurrent('/character/abc', characters.match)).toBe(true)
    expect(navCurrent('/charactersheet', characters.match)).toBe(false)
  })

  it('counts invite links as Campaigns', () => {
    const campaigns = APP_LINKS.find((l) => l.label === 'Campaigns')!
    expect(navCurrent('/join/tok', campaigns.match)).toBe(true)
    expect(navCurrent('/campaigns/1/board/journal', campaigns.match)).toBe(true)
  })

  it('lists the four sections in the bar order', () => {
    expect(APP_LINKS.map((l) => l.label)).toEqual([
      'Dashboard',
      'Characters',
      'Campaigns',
      'Library',
    ])
    expect(BAR_HEIGHT).toEqual({ phone: 52, tablet: 56, desktop: 48 })
  })
})
