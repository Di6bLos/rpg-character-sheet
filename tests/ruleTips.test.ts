import { describe, expect, it } from 'vitest'
import { gradeFirst, ruleKey, runeKey, tipText } from '../utils/ruleTips'

describe('ruleTips', () => {
  it('names a property or trait without its number or die', () => {
    expect(ruleKey('Reach 2')).toBe('reach')
    expect(ruleKey('deadly d8')).toBe('deadly')
    expect(ruleKey('Load: 1 action')).toBe('load')
    expect(ruleKey('2-handed')).toBe('2-handed')
    expect(ruleKey('Agile')).toBe('agile')
  })

  it('turns markdown into short plain text', () => {
    expect(tipText('**Trigger** A foe _moves_.\n\n---\nMore')).toBe('Trigger A foe moves.\nMore')
    expect(tipText('x'.repeat(50), 10)).toBe(`${'x'.repeat(9)}…`)
  })

  it('names a letter-suffixed trait by its rule (PR #93 bot review)', () => {
    expect(ruleKey('Versatile S')).toBe('versatile')
    expect(ruleKey('versatile p')).toBe('versatile')
    expect(ruleKey('Modular B, P, or S')).toBe('modular')
  })

  it('finds a striking rune by its dice count, and a potency rune by its bonus', () => {
    expect(runeKey('2 dice striking')).toBe('striking')
    expect(runeKey('3 dice striking')).toBe('striking (greater)')
    expect(runeKey('4 dice (striking)')).toBe('striking (major)')
    expect(runeKey('5 dice striking')).toBe('mythic striking')
    expect(runeKey('+2 potency')).toBe('weapon potency (+2)')
    expect(runeKey('Flaming (Greater)')).toBe('flaming (greater)')
  })

  it("puts a grade's own last paragraph first, so the tooltip cut keeps it", () => {
    const text = 'Shared text about the rune.\n\nThe weapon deals three weapon damage dice.'
    expect(gradeFirst('Striking (Greater)', text)).toBe(
      'The weapon deals three weapon damage dice.\nShared text about the rune.',
    )
    expect(gradeFirst('Striking', 'Only text.\n\nMore')).toBe('Only text.\n\nMore')
  })
})
