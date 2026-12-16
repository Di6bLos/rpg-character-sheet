import { readonly, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_PANELS } from '~/utils/diceStack'

let pending: (() => void)[] = []
let built = 0

vi.mock('~/composables/useDiceAnimation', () => ({ DICE_BASE_SPEED: 1 }))
vi.mock('@3d-dice/dice-box-threejs', () => ({
  default: class {
    container: unknown = null
    renderer = { domElement: {} }
    world = { step() {} }
    DiceFactory = { create() {}, applyColorSet() {} }
    DiceColors = { makeColorSet: async () => ({}) }
    constructor() {
      built += 1
    }
    initialize() {
      return new Promise<void>((r) => pending.push(r))
    }
    setDimensions() {}
    clearDice() {}
  },
}))

const el = (n: number) => ({ id: `t${n}`, clientWidth: 1, clientHeight: 1, appendChild() {} })

async function boxes() {
  vi.resetModules()
  const { useDiceBoxes } = await import('~/composables/useDiceBoxes')
  return useDiceBoxes()
}

const flush = () => new Promise((r) => setTimeout(r))

beforeEach(() => {
  pending = []
  built = 0
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('readonly', readonly)
  vi.stubGlobal('useDiceAnimation', () => ({ speed: ref(1) }))
})
afterEach(() => vi.unstubAllGlobals())

describe('dice tables', () => {
  it('counts tables still being made toward the cap and hands a released one to the next', async () => {
    const pool = await boxes()
    const first = Array.from({ length: MAX_PANELS }, (_, i) =>
      pool.acquire(el(i) as never, '#000', '#fff'),
    )
    await flush()
    const extra = pool.acquire(el(99) as never, '#000', '#fff')
    await flush()
    expect(built).toBe(MAX_PANELS)
    for (const done of pending) done()
    const slots = await Promise.all(first)
    pool.release(slots[0]!)
    const reused = await extra
    expect(reused).toBe(slots[0])
    expect(reused.box.container).toMatchObject({ id: 't99' })
    expect(built).toBe(MAX_PANELS)
    expect(pool.made.value).toBe(MAX_PANELS)
  })

  it('frees a place when a table fails to start', async () => {
    const pool = await boxes()
    const Box = (await import('@3d-dice/dice-box-threejs')).default
    const init = vi.spyOn(Box.prototype, 'initialize').mockRejectedValueOnce(new Error('no WebGL'))
    await expect(pool.acquire(el(0) as never, '#000', '#fff')).rejects.toThrow('no WebGL')
    init.mockRestore()
    const tables = Array.from({ length: MAX_PANELS }, (_, i) =>
      pool.acquire(el(i) as never, '#000', '#fff'),
    )
    await flush()
    expect(built).toBe(MAX_PANELS + 1)
    for (const done of pending) done()
    await expect(Promise.all(tables)).resolves.toHaveLength(MAX_PANELS)
  })
})
