// Lantern's SRD spells (read from the SRD 5.2.1 PDF by scripts/dnd5e-data.ts) checked against the
// 5e-bits SRD database's 2024 spells, a second, hand-structured reading of the same SRD, to catch
// PDF parsing slips: a stat line the parser missed, a table row glued onto a Duration. The
// cross-check runs when `npm run dnd5e:srd:fetch` has saved `5e-SRD-Spells.json` in .local/; the
// stat-line helpers' own tests always run.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Dnd5eSpellDef } from '../data/dnd5e/types'
import { mendSpill, splitDuration } from '../scripts/lib/dnd5eRules'

const root = join(import.meta.dirname, '..')
const ours = JSON.parse(
  readFileSync(join(root, 'data', 'dnd5e', 'generated', 'spells.json'), 'utf8'),
) as Dnd5eSpellDef[]
const srd = ours.filter((s) => s.srd)

describe('SRD spell stat lines', () => {
  it('reads every SRD spell header: casting time, range, components, duration', () => {
    for (const s of srd) {
      expect(s.castingTime, s.slug).not.toBe('')
      expect(s.range, s.slug).not.toBe('')
      expect(s.duration, s.slug).not.toBe('')
      expect(s.components.v || s.components.s || !!s.components.m, s.slug).toBe(true)
      expect(s.text, s.slug).not.toMatch(/^(\*\*)?(Casting Time|Components?):/)
    }
  })

  it('splits text the PDF glued onto a Duration', () => {
    expect(splitDuration('Instantaneous conditions for 10 minutes.')).toEqual({
      duration: 'Instantaneous',
      spill: 'conditions for 10 minutes.',
    })
    expect(splitDuration('Concentration up to 10 minutes')).toEqual({
      duration: 'Concentration, up to 10 minutes',
    })
    for (const d of ['Up to 8 hours', 'Until dispelled or triggered', 'Special', '1 round'])
      expect(splitDuration(d)).toEqual({ duration: d })
  })

  it('puts a spill back in the row and cell DURATION_SPILLS names, or fails', () => {
    const rows = [
      ['Seen casually', '01–33'],
      ['Viewed once or', '01–43'],
    ]
    expect(mendSpill('teleport', rows, 'described')[1]).toEqual([
      'Viewed once or described',
      '01–43',
    ])
    expect(() => mendSpill('fireball', rows, 'stray words')).toThrow(/DURATION_SPILLS/)
    expect(() => mendSpill('divine-word', rows, 'conditions for 10 minutes.')).toThrow(
      /matches 0 rows/,
    )
  })
})

/** The fields of a 5e-bits 2024 spell record the cross-check reads. */
interface ApiSpell {
  index: string
  name: string
  level: number
  school: { name: string }
  casting_time: string
  range: string
  components: string[]
  duration: string
  concentration: boolean
  ritual: boolean
}

const file = join(root, '.local', 'dnd5e', '5e-bits', '5e-SRD-Spells.json')
describe.skipIf(!existsSync(file))('SRD spells against the 5e-bits database', () => {
  const api = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as ApiSpell[]) : []
  const bySlug = new Map(srd.map((s) => [s.slug, s]))
  const low = (s: string) => s.toLowerCase().replace(/’/g, "'").trim()
  // 5e-bits keeps "or Ritual" in `ritual` and Concentration in `concentration`.
  const castingTime = (s: string) => low(s.replace(/\s*or Ritual$/i, ''))
  const duration = (s: string) => low(s.replace(/^Concentration,\s*/i, ''))

  it('has the same SRD spells', () => {
    expect(api.length).toBeGreaterThan(300)
    expect([...bySlug.keys()].sort()).toEqual(api.map((a) => a.index).sort())
  })

  it('agrees on every spell’s level, school, Concentration, Ritual and stat lines', () => {
    const slips: string[] = []
    for (const a of api) {
      const o = bySlug.get(a.index)
      if (!o) continue
      const diff = (field: string, mine: unknown, theirs: unknown) => {
        if (mine !== theirs)
          slips.push(`${a.index}: ${field} ${JSON.stringify(mine)} ≠ ${JSON.stringify(theirs)}`)
      }
      diff('level', o.level, a.level)
      diff('school', o.school, a.school.name)
      diff('concentration', o.concentration, a.concentration)
      diff('ritual', o.ritual, a.ritual)
      diff('casting time', castingTime(o.castingTime), castingTime(a.casting_time))
      diff('range', low(o.range), low(a.range))
      diff('duration', duration(o.duration), duration(a.duration))
      diff('V', !!o.components.v, a.components.includes('V'))
      diff('S', !!o.components.s, a.components.includes('S'))
      diff('M', !!o.components.m, a.components.includes('M'))
    }
    expect(slips).toEqual([])
  })
})
