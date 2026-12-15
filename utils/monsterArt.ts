import credits from '~/public/monsters/credits.json'

/** Who made a bundled monster portrait, for the open-licensed ones (`npm run monsters:art`, `npm run monsters:web-art`). */
export interface ArtCredit {
  illustration: string
  author: string
  work: string
  url: string
  license: string
  licenseUrl: string
  publicDomain?: boolean
}

/** A Wikimedia Commons or Pixabay image's own credit (`npm run monsters:web-art`). */
export interface ImageCredit {
  title: string
  artist: string
  license: string
  licenseUrl: string
  url: string
  source: string
}

const PORTRAITS: Record<string, string> = credits.portraits
const IMAGES: Record<string, ImageCredit> = credits.images

export const isPublicDomain = (license: string) =>
  /public domain|^pd\b|^pd-|cc0|no known copyright/i.test(license)

export function portraitCredit(src: string | null | undefined): ArtCredit | null {
  if (!src) return null
  const image = IMAGES[src]
  if (image) {
    return {
      illustration: image.title,
      author: image.artist,
      work: image.source,
      url: image.url,
      license: image.license,
      licenseUrl: image.licenseUrl,
      publicDomain: isPublicDomain(image.license),
    }
  }
  const illustration = PORTRAITS[src]
  return illustration ? { illustration, ...credits.credit } : null
}

/** The bigger copy an open-licensed portrait has for viewing enlarged (`public/monsters/large/`). */
export function largePortrait(src: string | null | undefined): string | null {
  if (!src) return null
  return PORTRAITS[src] || IMAGES[src] ? src.replace('/monsters/', '/monsters/large/') : src
}
