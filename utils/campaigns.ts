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
