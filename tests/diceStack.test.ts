import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDiceStack, gridFor, MAX_PANELS, REMOTE_MS } from '~/utils/diceStack'

const roll = (from = '') => ({ from, rolls: [], outcome: null })

describe('dice tray panels', () => {
  let changes = 0
  let stack: ReturnType<typeof createDiceStack>
  beforeEach(() => {
    vi.useFakeTimers()
    changes = 0
    stack = createDiceStack({ onChange: () => (changes += 1) })
  })
  afterEach(() => vi.useRealTimers())

  const froms = () => stack.shown.map((r) => r.from)

  it('gives each roll its own panel, oldest first', () => {
    stack.add(roll())
    stack.add(roll('Iriel'))
    stack.add(roll('Bram'))
    expect(froms()).toEqual(['', 'Iriel', 'Bram'])
    expect(changes).toBe(3)
  })

  it('shows at most six and queues the rest in order, the next filling a closed panel', () => {
    const ids = Array.from({ length: 8 }, (_, i) => stack.add(roll(`P${i}`)))
    expect(stack.shown).toHaveLength(MAX_PANELS)
    expect(stack.waiting.map((r) => r.from)).toEqual(['P6', 'P7'])
    stack.close(ids[2]!)
    expect(froms()).toEqual(['P0', 'P1', 'P3', 'P4', 'P5', 'P6'])
    expect(stack.waiting.map((r) => r.from)).toEqual(['P7'])
  })

  it('drops the oldest of others’ waiting rolls past the cap', () => {
    const small = createDiceStack({ onChange() {}, max: 1, maxWaiting: 2 })
    for (const f of ['A', 'B', 'C', 'D']) small.add(roll(f))
    expect(small.waiting.map((r) => r.from)).toEqual(['C', 'D'])
  })

  it('makes room for your own roll by closing the oldest other player’s', () => {
    for (let i = 0; i < MAX_PANELS; i++) stack.add(roll(i === 0 ? '' : `P${i}`))
    stack.add(roll())
    expect(froms()).toEqual(['', 'P2', 'P3', 'P4', 'P5', ''])
    expect(stack.waiting).toHaveLength(0)
  })

  it('queues your own roll ahead of others’ when every panel is yours', () => {
    const small = createDiceStack({ onChange() {}, max: 1 })
    small.add(roll())
    small.add(roll('Iriel'))
    small.add(roll())
    expect(small.waiting.map((r) => r.from)).toEqual(['', 'Iriel'])
  })

  it('closes another player’s roll a few seconds after it lands; yours stays', () => {
    const mine = stack.add(roll())
    const theirs = stack.add(roll('Iriel'))
    stack.settle(mine)
    stack.settle(theirs)
    vi.advanceTimersByTime(REMOTE_MS - 1)
    expect(stack.shown).toHaveLength(2)
    vi.advanceTimersByTime(1)
    expect(froms()).toEqual([''])
    vi.advanceTimersByTime(REMOTE_MS * 10)
    expect(froms()).toEqual([''])
  })

  it('starts the countdown only once the dice land, not while waiting', () => {
    const small = createDiceStack({ onChange() {}, max: 1 })
    const first = small.add(roll('A'))
    const second = small.add(roll('B'))
    small.settle(second)
    small.settle(first)
    vi.advanceTimersByTime(REMOTE_MS)
    expect(small.shown.map((r) => r.from)).toEqual(['B'])
    vi.advanceTimersByTime(REMOTE_MS)
    expect(small.shown.map((r) => r.from)).toEqual(['B'])
    small.settle(second)
    vi.advanceTimersByTime(REMOTE_MS)
    expect(small.shown).toHaveLength(0)
  })

  it('a closed panel’s countdown never closes another', () => {
    const a = stack.add(roll('A'))
    stack.settle(a)
    stack.close(a)
    stack.add(roll('B'))
    vi.advanceTimersByTime(REMOTE_MS)
    expect(froms()).toEqual(['B'])
  })

  it('Esc closes the newest; close all clears the queue too', () => {
    stack.add(roll())
    stack.add(roll('Iriel'))
    stack.closeNewest()
    expect(froms()).toEqual([''])
    for (let i = 0; i < 8; i++) stack.add(roll(`P${i}`))
    stack.closeAll()
    expect(stack.shown).toHaveLength(0)
    expect(stack.waiting).toHaveLength(0)
  })

  it('gives a late result line to your newest roll on screen', () => {
    const first = stack.add(roll())
    stack.add(roll('Iriel'))
    const last = stack.add(roll())
    expect(stack.latestOwn()?.id).toBe(last)
    stack.setOutcome(last, { label: 'Staff', total: 9, detail: 'Hit' })
    expect(stack.shown.find((r) => r.id === last)?.outcome?.total).toBe(9)
    expect(stack.shown.find((r) => r.id === first)?.outcome).toBeNull()
  })

  it('keeps a late result with your queued roll when every panel is yours', () => {
    const ids = Array.from({ length: MAX_PANELS }, () => stack.add(roll()))
    const queued = stack.add(roll())
    expect(stack.waiting.map((r) => r.id)).toEqual([queued])
    expect(stack.latestOwn()?.id).toBe(queued)
    stack.setOutcome(queued, { label: 'Staff', total: 7, detail: 'Hit' })
    expect(stack.shown.find((r) => r.id === ids.at(-1))?.outcome).toBeNull()
    stack.close(ids[0]!)
    expect(stack.shown.at(-1)).toMatchObject({ id: queued, outcome: { total: 7 } })
  })
})

describe('gridFor', () => {
  it('reflows by count: full, side by side, 2×2, 3×2', () => {
    expect(gridFor(0)).toEqual({ cols: 1, rows: 1 })
    expect(gridFor(1)).toEqual({ cols: 1, rows: 1 })
    expect(gridFor(2)).toEqual({ cols: 2, rows: 1 })
    expect(gridFor(3)).toEqual({ cols: 2, rows: 2 })
    expect(gridFor(4)).toEqual({ cols: 2, rows: 2 })
    expect(gridFor(5)).toEqual({ cols: 3, rows: 2 })
    expect(gridFor(6)).toEqual({ cols: 3, rows: 2 })
    expect(gridFor(9)).toEqual({ cols: 3, rows: 2 })
  })

  it('stacks instead on a portrait screen', () => {
    expect(gridFor(2, true)).toEqual({ cols: 1, rows: 2 })
    expect(gridFor(6, true)).toEqual({ cols: 2, rows: 3 })
  })
})
