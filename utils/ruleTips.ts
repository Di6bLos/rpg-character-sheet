/**
 * Short rules text for hover tooltips (weapon properties and traits, runes, spells), shared by
 * the Nimble and PF2e sheets: markdown stripped to plain text and cut to a readable length.
 */
export function tipText(markdown: string, max = 420): string {
  const plain = markdown
    .replace(/\\n/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__|[*_`#]/g, '')
    .replace(/^-{3,}$/gm, '')
    .replace(/\n{2,}/g, '\n')
    .trim()
  return plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain
}

/**
 * A property or trait name without its number, die or damage-type letters ("Reach 2",
 * "deadly d8", "Versatile S", "Modular B, P, or S" → "reach", "deadly", "versatile", "modular").
 */
export const ruleKey = (label: string) =>
  label
    .trim()
    .toLowerCase()
    .replace(/\s+[bps](?:,?\s*(?:or\s+)?[bps])*$/, '')
    .replace(/[:\s]+(?:d?\d+.*)$/, '')
    .replace(/\s+\d+$/, '')

/** Striking runes by the weapon damage dice they give (GM Core p. 236). */
const STRIKING_BY_DICE: Record<number, string> = {
  2: 'striking',
  3: 'striking (greater)',
  4: 'striking (major)',
  5: 'mythic striking',
}

/**
 * A rune's record name from the label the sheet shows: "3 dice striking" → "striking (greater)",
 * "+2 potency" → "weapon potency (+2)"; any other label as it is, lowercased.
 */
export function runeKey(label: string): string {
  const name = label.trim().toLowerCase()
  if (/striking/.test(name) && /\d\s*dice/.test(name))
    return STRIKING_BY_DICE[Number(/(\d)\s*dice/.exec(name)![1])] ?? 'striking'
  if (/potency/.test(name)) return `weapon potency (+${/\+(\d)/.exec(name)?.[1] ?? 1})`
  return name
}

/**
 * A graded rune ("Striking (Greater)") repeats the base rune's text and ends with what its
 * grade changes; that last paragraph goes first, so the tooltip's cut doesn't drop it.
 */
export function gradeFirst(name: string, text: string): string {
  const at = text.lastIndexOf('\n\n')
  if (!/\(.+\)/.test(name) || at < 0) return text
  return `${text.slice(at + 2).trim()}\n${text.slice(0, at)}`
}
