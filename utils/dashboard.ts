/**
 * The dashboard's pieces (design/screens/redesign Dash, DashTablet, DashPhone), worked out from
 * what the app already loads: each campaign's turn order, the heroes and where they sit, the
 * invites and unread chat. Nothing here asks the database.
 */
import type { GameSystem } from '~/types'

/** A campaign's encounter as the dashboard reads it (`campaign_initiative` + `encounters`). */
export interface TableEncounter {
  /** Combatants still in the order (away heroes included); none means no encounter. */
  combatants: { id: string; name: string; character_id: string | null }[]
  round: number
  activeId: string | null
}

export interface TableInput {
  id: string
  name: string
  system: GameSystem
  myRole: 'gm' | 'player'
  myCharacterId: string | null
  gmName: string
  playerCount: number
  encounter: TableEncounter | null
}

export interface TableCard {
  id: string
  name: string
  system: GameSystem
  gm: boolean
  /** "In an encounter" chip. */
  fighting: boolean
  round: number | null
  /** Who acts now, when the encounter has a turn. */
  acting: string | null
  /** The viewer's hero is the one acting. */
  myTurn: boolean
  /** The viewer's seated hero, by name. */
  heroName: string | null
  heroId: string | null
  /** "GM Dana · 4 players" or "You run it · 2 players". */
  people: string
}

const playersLine = (n: number) => `${n} ${n === 1 ? 'player' : 'players'}`

export function tableCard(t: TableInput, heroNames: Record<string, string>): TableCard {
  const enc = t.encounter
  const fighting = !!enc && enc.combatants.length > 0
  const active = fighting ? enc.combatants.find((c) => c.id === enc.activeId) : undefined
  const heroId = t.myRole === 'player' ? t.myCharacterId : null
  return {
    id: t.id,
    name: t.name,
    system: t.system,
    gm: t.myRole === 'gm',
    fighting,
    round: fighting ? enc.round : null,
    acting: active?.name ?? null,
    myTurn: !!heroId && active?.character_id === heroId,
    heroName: heroId ? (heroNames[heroId] ?? null) : null,
    heroId,
    people:
      t.myRole === 'gm'
        ? `You run it · ${playersLine(t.playerCount)}`
        : `GM ${t.gmName} · ${playersLine(t.playerCount)}`,
  }
}

/** Tables in an encounter first (the viewer's turn first of all), then by name. */
export function sortTables(cards: TableCard[]): TableCard[] {
  const rank = (c: TableCard) => (c.myTurn ? 0 : c.fighting ? 1 : 2)
  return [...cards].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
}

export type HeroTone = 'acting' | 'table' | 'none'

/** A hero card's status line: acting now, the table it sits at, or none. */
export function heroStatus(
  heroId: string,
  tables: TableCard[],
): { text: string; tone: HeroTone; tableId: string | null } {
  const table = tables.find((t) => t.heroId === heroId)
  if (!table) return { text: 'No table', tone: 'none', tableId: null }
  if (table.myTurn) return { text: `Acting now · ${table.name}`, tone: 'acting', tableId: table.id }
  return { text: table.name, tone: 'table', tableId: table.id }
}

export type NeedKind = 'turn' | 'invite' | 'unread' | 'backstory'

export interface Need {
  key: string
  kind: NeedKind
  title: string
  note: string
  cta: string
  to: string
}

export interface NeedsInput {
  tables: TableCard[]
  invites: { id: string; inviterName: string; campaignName: string; system: string }[]
  unread: { campaignId: string; campaignName: string; count: number; to: string }[]
  heroes: { id: string; name: string; classLine: string; backstory: string }[]
  boardLink: (campaignId: string) => string
}

/** What waits on the viewer, most urgent first: their turn, invites, unread chat, then stories. */
export function needsYou(i: NeedsInput): Need[] {
  const out: Need[] = []
  for (const t of i.tables) {
    if (t.myTurn)
      out.push({
        key: `turn:${t.id}`,
        kind: 'turn',
        title: `Your turn at ${t.name}`,
        note: `${t.heroName ?? 'Your hero'} · round ${t.round}`,
        cta: 'Open board',
        to: i.boardLink(t.id),
      })
  }
  for (const inv of i.invites)
    out.push({
      key: `invite:${inv.id}`,
      kind: 'invite',
      title: `Invite from ${inv.inviterName}`,
      note: `${inv.campaignName} · ${inv.system}`,
      cta: 'Review',
      to: '/campaigns',
    })
  for (const u of i.unread) {
    if (u.count <= 0) continue
    out.push({
      key: `unread:${u.campaignId}`,
      kind: 'unread',
      title: `${u.count} unread at ${u.campaignName}`,
      note: 'Party chat',
      cta: 'Open',
      to: u.to,
    })
  }
  for (const h of i.heroes) {
    if (h.backstory.trim()) continue
    out.push({
      key: `story:${h.id}`,
      kind: 'backstory',
      title: `${h.name} has no backstory`,
      note: h.classLine,
      cta: 'Write it',
      to: `/character/${h.id}`,
    })
  }
  return out
}
