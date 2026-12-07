import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { safeOutDir } from '../scripts/lib/safeOutDir'

const ROOT = join(import.meta.dirname, '..')

describe('safeOutDir (a folder a script wipes before writing)', () => {
  it('allows a folder inside .local/', () => {
    expect(safeOutDir(join(ROOT, '.local', 'rules', 'pf2e'), ROOT)).toBe('')
  })

  it('refuses the checkout itself, a folder outside .local/ and .local/ itself', () => {
    expect(safeOutDir(ROOT, ROOT)).toMatch(/inside \.local/)
    expect(safeOutDir('.', ROOT)).toMatch(/inside \.local/)
    expect(safeOutDir(join(ROOT, 'data'), ROOT)).toMatch(/inside \.local/)
    expect(safeOutDir(join(ROOT, '.local'), ROOT)).toMatch(/inside \.local/)
    expect(safeOutDir(join(ROOT, '.local', '..', 'data'), ROOT)).toMatch(/inside \.local/)
  })
})
