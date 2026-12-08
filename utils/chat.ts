import type { Message } from '~/types'

/** 'party', or the other member's user id for a private thread. */
export type ThreadId = string

/**
 * Which threads a message belongs to, from the viewer's side: party messages
 * go to 'party'; a private message I received goes to its sender; one I sent
 * goes to each recipient's thread. A note I sent only to myself (the GM's monster rolls in the
 * battle log) goes to 'party', where only I see it.
 */
export function threadsOf(m: Message, me: string): ThreadId[] {
  if (!m.recipient_ids) return ['party']
  if (m.sender_id === me) {
    const others = m.recipient_ids.filter((id) => id !== me)
    return others.length || !m.recipient_ids.length ? others : ['party']
  }
  return [m.sender_id]
}
