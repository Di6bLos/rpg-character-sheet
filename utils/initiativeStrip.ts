// The battle board's initiative strip as one row of slots, round after round: each round
// is a "Round N" cap, the turn order, then a "Round end" cap. Rounds already played stay
// on the left; nothing past the current round's end is shown, only empty ghost slots
// (and ghosts before round 1, so turn 1 can still sit in the middle).

export type StripSlot =
  | { kind: 'ghost' }
  | { kind: 'cap'; round: number }
  | { kind: 'end'; round: number }
  | { kind: 'token'; round: number; index: number; done: boolean }

/** Slots one round takes: its cap, every turn, its end cap. */
export function roundLength(n: number): number {
  return n + 2
}

/** The slot of turn `index` in round `round` (round 1 starts at key `roundLength(n)`). */
export function activeKey(round: number, index: number, n: number): number {
  return round * roundLength(n) + 1 + Math.max(0, index)
}

/**
 * What sits at `key` while `round` is being played and `activeIndex` acts (-1: no one
 * yet). A token is `done` when it acted already: any earlier round, or this round before
 * the acting one.
 */
export function slotAt(key: number, n: number, round: number, activeIndex: number): StripSlot {
  const L = roundLength(n)
  const r = Math.floor(key / L)
  if (n < 1 || r < 1 || r > round) return { kind: 'ghost' }
  const pos = key - r * L
  if (pos === 0) return { kind: 'cap', round: r }
  if (pos === L - 1) return { kind: 'end', round: r }
  const index = pos - 1
  return { kind: 'token', round: r, index, done: r < round || index < activeIndex }
}

/** How far browsing may move off `cursor`: back to round 1's cap, on to this round's end. */
export function browseBounds(
  n: number,
  round: number,
  cursor: number,
): { min: number; max: number } {
  const L = roundLength(n)
  return { min: L - cursor, max: round * L + L - 1 - cursor }
}

/**
 * The strip's row of tokens: the turn order with each hero's summons right after them. Slain
 * summons are left out (`alive`), so one summoned again comes back; summons of one kind
 * (`kindOf`: Shadowmancer minions) share one token, and `counts` says how many it stands for
 * (by the token's id). Summons don't take turns, so `turnAfter` keeps using the order itself;
 * only the strip draws them.
 */
export function stripOrder<
  T extends { id: string; kind: string; character_id: string | null; summon_key?: string | null },
>(
  order: T[],
  rows: T[],
  opts: { alive?: (r: T) => boolean; kindOf?: (r: T) => string } = {},
): { row: T[]; counts: Map<string, number> } {
  const alive = opts.alive ?? (() => true)
  const kindOf = opts.kindOf ?? ((r: T) => r.id)
  const counts = new Map<string, number>()
  const byOwner = new Map<string, T[]>()
  const first = new Map<string, T>()
  for (const r of rows) {
    if (r.kind !== 'summon' || !r.summon_key || !alive(r)) continue
    const owner = r.summon_key.slice(0, r.summon_key.indexOf(':'))
    const group = `${owner}\u0000${kindOf(r)}`
    const lead = first.get(group)
    if (lead) {
      counts.set(lead.id, (counts.get(lead.id) ?? 1) + 1)
      continue
    }
    first.set(group, r)
    counts.set(r.id, 1)
    byOwner.set(owner, [...(byOwner.get(owner) ?? []), r])
  }
  const row = order.flatMap((c) =>
    c.kind === 'pc' && c.character_id ? [c, ...(byOwner.get(c.character_id) ?? [])] : [c],
  )
  return { row, counts }
}
