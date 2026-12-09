import type { PhoneTab } from '~/utils/boardLayout'

/**
 * The app's primary sections: the bar's pills (tablet and desktop), the phone's bottom nav,
 * and the account menu's "Go to" links on screens that put their own bar in place of the
 * app's (the campaign board). Icons are 24×24 outline paths.
 */
export interface AppNavLink {
  to: string
  label: string
  /** Paths that count as this section (a prefix match on whole segments). */
  match: string[]
  icon: string
}

export const APP_LINKS: AppNavLink[] = [
  {
    to: '/dashboard',
    label: 'Dashboard',
    match: ['/dashboard'],
    icon: 'M4 11 12 4l8 7v9H4zM10 20v-6h4v6',
  },
  {
    to: '/characters',
    label: 'Characters',
    match: ['/characters', '/character'],
    icon: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21c0-3.9 3.6-6 8-6s8 2.1 8 6',
  },
  {
    to: '/campaigns',
    label: 'Campaigns',
    match: ['/campaigns', '/join'],
    icon: 'M12 3 5 6v5c0 4.4 3 8.2 7 10 4-1.8 7-5.6 7-10V6l-7-3Z',
  },
  {
    to: '/library',
    label: 'Library',
    match: ['/library'],
    icon: 'M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z',
  },
]

/** The phone's fifth bottom tab, opening the account menu. */
export const ME_ICON = 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM6 20a6 6 0 0 1 12 0'

/** Whether `path` is inside a section matching `match`. */
export function navCurrent(path: string, match: string[]): boolean {
  return match.some((m) => path === m || path.startsWith(m + '/'))
}

/** The bar's height per layout class (px), not counting a phone's top safe area. */
export const BAR_HEIGHT = { phone: 52, tablet: 56, desktop: 48 } as const
/** The phone's bottom nav or tab bar height (px), not counting the bottom safe area. */
export const BOTTOM_BAR_HEIGHT = 62

/** One tab of a phone bottom tab bar (AppBottomTabs). */
export interface BottomTab<Id extends string = string> {
  id: Id
  label: string
  /** A 24×24 outline icon's path. */
  icon: string
  badge?: number
  /** What the badge counts, for screen readers ("unread message"). */
  badgeLabel?: string
  /** data-track label (defaults to "Tab <label>"). */
  track?: string
}

/** The battle board's phone tabs' 24×24 outline icons (PhoneTabs, the solo battle screen). */
export const BATTLE_TAB_ICONS: Record<PhoneTab, string> = {
  actions:
    'M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2M9.5 17.5 21 6V3h-3L6.5 14.5M11 19l-6-6M8 16l-4 4M5 21l-2-2',
  hero: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z',
  party: 'M12 3 5 6v5c0 4.4 3 8.2 7 10 4-1.8 7-5.6 7-10V6l-7-3Z',
  chat: 'M4 5h16v11H9l-5 4V5Z',
  dice: 'M7 3.5h10A3.5 3.5 0 0 1 20.5 7v10a3.5 3.5 0 0 1-3.5 3.5H7A3.5 3.5 0 0 1 3.5 17V7A3.5 3.5 0 0 1 7 3.5ZM8.5 8.5h.01M15.5 15.5h.01M12 12h.01',
  encounter: 'M4 6h16M4 12h16M4 18h16',
  creature: 'M12 3l8 9-8 9-8-9 8-9Z',
}
