import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const template = readFileSync(new URL('../components/nimble/Quarry.vue', import.meta.url), 'utf8')

describe('Quarry picks', () => {
  it('are toggle buttons, not a radiogroup without arrow-key handling', () => {
    expect(template).not.toMatch(/role="radio(group)?"/)
    expect(template).toMatch(/:aria-pressed="quarry === q\.value"/)
  })
})
