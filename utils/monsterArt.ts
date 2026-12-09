import credits from '~/public/monsters/credits.json'

/** Who painted a bundled monster portrait, for the open-licensed ones (`npm run monsters:art`). */
export interface ArtCredit {
  illustration: string
  author: string
  work: string
  url: string
  license: string
  licenseUrl: string
}

const PORTRAITS: Record<string, string> = credits.portraits

export function portraitCredit(src: string | null | undefined): ArtCredit | null {
  const illustration = src ? PORTRAITS[src] : undefined
  return illustration ? { illustration, ...credits.credit } : null
}
