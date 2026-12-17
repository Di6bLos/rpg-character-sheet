/**
 * The Campaigns page's pure parts (design/screens/redesign Camps*): reading an invite link
 * someone pasted, and which of the GM's campaigns still have players to seat.
 */

/**
 * The token in a pasted invite: a full link (`…/join/<token>`, with or without the origin,
 * query or trailing slash) or the bare token. Null when it can't be one.
 */
export function inviteToken(text: string): string | null {
  const t = text.trim()
  if (!t) return null
  const fromPath = /\/join\/([^/?#\s]+)/.exec(t)
  const token = fromPath ? fromPath[1]! : t
  return /^[A-Za-z0-9_-]{6,}$/.test(token) ? token : null
}

export interface SeatInput {
  id: string
  name: string
  /** Players in the campaign (the GM left out), with whether each has a hero seated. */
  players: { seated: boolean }[]
  pendingInvites: number
}

export interface SeatRow {
  id: string
  name: string
  /** "No players yet", "1 player hasn’t seated a hero", "2 invites waiting". */
  line: string
}

/** The GM's campaigns with no players, players without a hero, or invites not answered. */
export function seatsToFill(list: SeatInput[]): SeatRow[] {
  const out: SeatRow[] = []
  for (const c of list) {
    const unseated = c.players.filter((p) => !p.seated).length
    const parts: string[] = []
    if (!c.players.length) parts.push('No players yet')
    else if (unseated)
      parts.push(
        unseated === 1
          ? '1 player hasn’t seated a hero'
          : `${unseated} players haven’t seated a hero`,
      )
    if (c.pendingInvites)
      parts.push(
        c.pendingInvites === 1 ? '1 invite waiting' : `${c.pendingInvites} invites waiting`,
      )
    if (parts.length) out.push({ id: c.id, name: c.name, line: parts.join(' · ') })
  }
  return out
}

export interface MemberPowersInput {
  /** The member's campaign role. */
  role: 'gm' | 'player'
  /** The GM made them an assistant (`campaign_members.assistant`). */
  assistant?: boolean | null
  /** Their site role; staff (admin, moderator) assist in every campaign they belong to. */
  siteRole?: 'admin' | 'moderator' | 'member' | null
}

export interface MemberPowers {
  /** Runs the campaign: settings, invites, roles, story secrets. */
  gm: boolean
  /** Helps run the table: initiative, turns, HP, conditions, campaign NPCs, the recorder. */
  assist: boolean
  /** Assists because of their site role, not the GM's choice (the switch is locked on). */
  staff: boolean
}

/** What a member may do at the table; the client copy of `private.can_assist_campaign`. */
export function campaignPowers(m: MemberPowersInput): MemberPowers {
  const gm = m.role === 'gm'
  const staff = !gm && (m.siteRole === 'admin' || m.siteRole === 'moderator')
  return { gm, assist: gm || staff || (m.role === 'player' && !!m.assistant), staff }
}
