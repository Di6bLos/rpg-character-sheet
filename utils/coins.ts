// Coins of every system in one place: what each coin is worth in copper, totals, paying with
// change, prices read from text, and splitting a pot of coins or a stack of items evenly
// among the party (Journal → Loot). Pure, covered by tests/coins.test.ts.
import type { GameSystem } from '~/types'

export type CoinKey = 'pp' | 'gp' | 'ep' | 'sp' | 'cp'
export type Coins = Partial<Record<CoinKey, number>>

/** Each system's coins, largest first, with their worth in copper. */
export const COIN_DENOMS: Record<GameSystem, { key: CoinKey; cp: number }[]> = {
  nimble: [
    { key: 'gp', cp: 100 },
    { key: 'sp', cp: 10 },
    { key: 'cp', cp: 1 },
  ],
  // SRD 5.2.1 p. 89: 1 ep = 5 sp = 50 cp, 1 pp = 10 gp.
  dnd5e: [
    { key: 'pp', cp: 1000 },
    { key: 'gp', cp: 100 },
    { key: 'ep', cp: 50 },
    { key: 'sp', cp: 10 },
    { key: 'cp', cp: 1 },
  ],
  // Player Core p. 271: 1 pp = 10 gp.
  pf2e: [
    { key: 'pp', cp: 1000 },
    { key: 'gp', cp: 100 },
    { key: 'sp', cp: 10 },
    { key: 'cp', cp: 1 },
  ],
}

const num = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0))

/** Every coin in copper. */
export function toCp(coins: Coins | undefined, system: GameSystem): number {
  if (!coins) return 0
  return COIN_DENOMS[system].reduce((t, d) => t + num(coins[d.key]) * d.cp, 0)
}

/** True when there are no coins at all. */
export function noCoins(coins: Coins | undefined): boolean {
  return !coins || Object.values(coins).every((v) => !num(v))
}

/** Adds one pot of coins to another, coin by coin (no change is made). */
export function addCoins<T extends Coins>(have: T, more: Coins): T {
  const out: Coins = { ...have }
  for (const [k, v] of Object.entries(more) as [CoinKey, number][]) {
    const n = num(v)
    if (n) out[k] = num(out[k]) + n
  }
  return out as T
}

/** Takes one pot of coins from another, coin by coin; null when a coin runs short. */
export function subtractCoins<T extends Coins>(have: T, less: Coins): T | null {
  const out: Coins = { ...have }
  for (const [k, v] of Object.entries(less) as [CoinKey, number][]) {
    const n = num(v)
    if (!n) continue
    if (num(out[k]) < n) return null
    out[k] = num(out[k]) - n
  }
  return out as T
}

/**
 * Takes `cp` from the coins, making change; null when they don't cover it. Platinum and
 * electrum are kept up to what was there (no one gets change in them); the rest comes back
 * in gold, silver and copper. Coins the sheet doesn't hold (pp, ep) stay absent.
 */
export function payCoins<T extends Coins>(have: T, cp: number, system: GameSystem): T | null {
  const total = toCp(have, system)
  if (cp > total) return null
  let left = total - cp
  const out: Coins = { ...have }
  for (const d of COIN_DENOMS[system]) {
    const capped = d.key === 'pp' || d.key === 'ep'
    if (capped && have[d.key] === undefined) continue
    const n = capped ? Math.min(num(have[d.key]), Math.floor(left / d.cp)) : Math.floor(left / d.cp)
    out[d.key] = n
    left -= n * d.cp
  }
  return out as T
}

/** A price in copper from text as the books write it ("1,500 gp", "5 sp", "2 GP"). */
export function parsePrice(text: string | undefined): number {
  const m = /([\d,.]+)\s*(pp|gp|ep|sp|cp)\b/i.exec(text ?? '')
  if (!m) return 0
  const n = Number(m[1]!.replace(/,/g, ''))
  if (!Number.isFinite(n) || n <= 0) return 0
  const worth = { pp: 1000, gp: 100, ep: 50, sp: 10, cp: 1 }[m[2]!.toLowerCase() as CoinKey]
  return Math.round(n * worth)
}

/** Coins as one line, largest first ("33 gp 3 sp 3 cp"); "—" for none. */
export function coinsLabel(coins: Coins | undefined, system: GameSystem): string {
  const parts = COIN_DENOMS[system]
    .filter((d) => num(coins?.[d.key]))
    .map((d) => `${num(coins![d.key]).toLocaleString('en-US')} ${d.key}`)
  return parts.length ? parts.join(' ') : '—'
}

/** A copper amount in the fewest of the system's usual coins (no pp or ep). */
export function cpToCoins(cp: number, system: GameSystem): Coins {
  let left = num(cp)
  const out: Coins = {}
  for (const d of COIN_DENOMS[system]) {
    if (d.key === 'pp' || d.key === 'ep') continue
    const n = Math.floor(left / d.cp)
    if (n) out[d.key] = n
    left -= n * d.cp
  }
  return out
}

/** A price in copper as the books write it: one coin when it comes out even ("15 sp"). */
export function priceText(cp: number, system: GameSystem): string {
  const n = num(cp)
  if (n && n % 100 === 0) return `${(n / 100).toLocaleString('en-US')} gp`
  if (n && n % 10 === 0 && n < 1000) return `${n / 10} sp`
  return coinsLabel(cpToCoins(n, system), system)
}

/** Carries 10 cp into 1 sp and 10 sp into 1 gp, so a share reads "8 gp 3 sp", not "5 gp 33 sp". */
function tidy(coins: Coins): Coins {
  const out: Coins = { ...coins }
  const carry = (from: CoinKey, to: CoinKey) => {
    const n = num(out[from])
    if (n < 10) return
    out[to] = num(out[to]) + Math.floor(n / 10)
    out[from] = n % 10
    if (!out[from]) delete out[from]
  }
  carry('cp', 'sp')
  carry('sp', 'gp')
  return out
}

/**
 * Splits a pot among `n` heroes as evenly as it goes. Each coin is split from the largest
 * down; what doesn't divide is broken into the next smaller coin (pp → gp, gp → sp, ep → sp,
 * sp → cp), so big coins stay big. What's left of the copper (fewer than `n`) is `leftover`.
 * 100 gp among 3 is 33 gp 3 sp 3 cp each and 1 cp left over.
 */
export function splitCoins(
  pot: Coins,
  n: number,
  system: GameSystem,
): { each: Coins; leftover: Coins } {
  if (n < 1) return { each: {}, leftover: { ...pot } }
  const each: Coins = {}
  // Copper still to share, carried down to the next coin. Electrum takes no carry: gold's
  // remainder passes it by to silver, and its own remainder goes there too.
  let carryCp = 0
  for (const d of COIN_DENOMS[system]) {
    const own = num(pot[d.key])
    const carried = d.key === 'ep' ? 0 : Math.floor(carryCp / d.cp)
    const have = own + carried
    const share = Math.floor(have / n)
    if (share) each[d.key] = share
    if (d.key !== 'ep') carryCp -= carried * d.cp
    carryCp += (have - share * n) * d.cp
  }
  const leftover: Coins = carryCp ? { cp: carryCp } : {}
  return { each: tidy(each), leftover }
}

/** Splits a stack of `qty` among `n`: what each gets and how many are left over. */
export function splitItems(qty: number, n: number): { each: number; extra: number } {
  const q = num(qty)
  if (n < 1) return { each: 0, extra: q }
  return { each: Math.floor(q / n), extra: q % n }
}
