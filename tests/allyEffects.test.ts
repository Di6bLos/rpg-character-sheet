import { describe, expect, it } from 'vitest'
import type { Dnd5eSheet, NimbleSheet, Pf2eSheet } from '../types/sheets'
import {
  allyEffectCode,
  applyAllyEffect,
  dnd5eAllyEffect,
  nimbleAllyEffect,
  parseAllyEffect,
  pf2eAllyEffect,
} from '../utils/allyEffects'
import { defaultSheet } from '../utils/sheetDefaults'

describe('ally effect codes', () => {
  it('round-trips a name and a value, and refuses other strings', () => {
    const code = allyEffectCode({ system: 'pf2e', name: 'Heroism', value: 2 })
    expect(code).toBe('ally:pf2e:Heroism#2')
    expect(parseAllyEffect(code)).toEqual({ system: 'pf2e', name: 'Heroism', value: 2 })
    expect(parseAllyEffect('ally:dnd5e:shield-of-faith')).toEqual({
      system: 'dnd5e',
      name: 'shield-of-faith',
    })
    expect(parseAllyEffect('Helped')).toBeNull()
    expect(parseAllyEffect('ally:gurps:Bless')).toBeNull()
  })

  it('knows which spells give an ally effect in each system', () => {
    expect(dnd5eAllyEffect('bless')).toMatchObject({ name: 'bless', label: 'Bless' })
    expect(dnd5eAllyEffect('hunters-mark')).toBeNull()
    expect(dnd5eAllyEffect('fire-bolt')).toBeNull()
    expect(nimbleAllyEffect('Warding Bond')).toMatchObject({ name: 'Warded' })
    expect(nimbleAllyEffect('Fly')).toMatchObject({ name: 'Flying' })
    expect(nimbleAllyEffect('Zap')).toBeNull()
    expect(pf2eAllyEffect('Heroism', 1)).toMatchObject({ label: 'Heroism +1' })
    expect(pf2eAllyEffect('Rage')).toBeNull()
  })
})

describe('applyAllyEffect', () => {
  it('5e: adds the effect as an ally one the hero ends by hand', () => {
    const s = defaultSheet('dnd5e') as Dnd5eSheet
    const line = applyAllyEffect('dnd5e', s, { system: 'dnd5e', name: 'bless' }, 'Corin')
    expect(line).toMatch(/^Corin cast Bless on you: \+1d4/)
    expect(s.effects).toEqual([{ key: 'bless', name: 'Bless (ally)', ends: 'manual' }])
    expect(applyAllyEffect('dnd5e', s, { system: 'dnd5e', name: 'hunters-mark' }, 'X')).toBe('')
  })

  it('PF2e: turns on the given effect with its value', () => {
    const s = defaultSheet('pf2e') as Pf2eSheet
    expect(
      applyAllyEffect('pf2e', s, { system: 'pf2e', name: 'Heroism', value: 2 }, 'Mira'),
    ).toMatch(/^Mira cast Heroism \+2 on you/)
    expect(s.effects?.given).toEqual([{ name: 'Heroism', value: 2 }])
    expect(applyAllyEffect('pf2e', s, { system: 'pf2e', name: 'Rage' }, 'Mira')).toBe('')
  })

  it('Nimble: adds the status; another system’s code does nothing', () => {
    const s = defaultSheet('nimble') as NimbleSheet
    expect(applyAllyEffect('nimble', s, { system: 'nimble', name: 'Warded' }, 'Iriel')).toBe(
      'Iriel gave you Warded: it is on in your conditions.',
    )
    expect(s.conditions).toContain('Warded')
    expect(applyAllyEffect('nimble', s, { system: 'dnd5e', name: 'bless' }, 'Iriel')).toBe('')
    expect(applyAllyEffect('nimble', s, { system: 'nimble', name: 'Dying' }, 'Iriel')).toBe('')
  })
})
