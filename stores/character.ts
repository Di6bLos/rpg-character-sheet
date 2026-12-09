import { ref } from 'vue'
import { defineStore } from 'pinia'
import { supabase } from '~/lib/supabase'
import type { Character, GameSystem } from '~/types'
import type { AnySheet } from '~/types/sheets'
import { defaultSheet, normalizeSheet } from '~/utils/sheetDefaults'

export const MAX_CHARACTERS = 20

function hydrate(row: Character): Character<AnySheet> {
  return { ...row, sheet: normalizeSheet(row.system, row.sheet) }
}

export const useCharacterStore = defineStore('character', () => {
  const characters = ref<Character<AnySheet>[]>([])
  const loaded = ref(false)
  const loading = ref(false)

  async function fetchMine(force = false) {
    const auth = useAuthStore()
    if (!auth.userId || (loaded.value && !force)) return
    loading.value = true
    try {
      const { data, error } = await supabase
        .from('characters')
        .select('*')
        .eq('user_id', auth.userId)
        .order('created_at')
      if (error) throw error
      characters.value = (data as Character[]).map(hydrate)
      loaded.value = true
    } finally {
      loading.value = false
    }
  }

  /** Loads one character; works for the owner and for the GM of its campaign. */
  async function fetchOne(id: string): Promise<Character<AnySheet> | null> {
    const { data, error } = await supabase.from('characters').select('*').eq('id', id).maybeSingle()
    if (error) throw error
    return data ? hydrate(data as Character) : null
  }

  /** Creates a character with an empty sheet, or a prebuilt one (Nimble hero builder). */
  async function create(system: GameSystem, name: string, sheet?: AnySheet) {
    const { data, error } = await supabase
      .from('characters')
      .insert({ system, name, sheet: sheet ?? defaultSheet(system) })
      .select()
      .single()
    if (error) throw error
    const created = hydrate(data as Character)
    characters.value.push(created)
    return created
  }

  async function save(
    id: string,
    patch: Partial<Pick<Character<AnySheet>, 'name' | 'level' | 'sheet' | 'portrait_path'>>,
  ) {
    const { data, error } = await supabase
      .from('characters')
      .update(patch)
      .eq('id', id)
      .select()
      .single()
    if (error) throw error
    const saved = hydrate(data as Character)
    const idx = characters.value.findIndex((c) => c.id === id)
    if (idx >= 0) characters.value.splice(idx, 1, saved)
    return saved
  }

  async function remove(id: string) {
    // Read the portrait from the row itself: the list cache is empty when the
    // sheet page was opened directly.
    const { data: row } = await supabase
      .from('characters')
      .select('portrait_path, sheet')
      .eq('id', id)
      .maybeSingle()
    const { error } = await supabase.from('characters').delete().eq('id', id)
    if (error) throw error
    const found = row as { portrait_path: string | null; sheet: unknown } | null
    const paths = [found?.portrait_path, ...sheetImages(found?.sheet)].filter(
      (p): p is string => !!p,
    )
    if (paths.length) await removePortraits([...new Set(paths)])
    characters.value = characters.value.filter((c) => c.id !== id)
  }

  /** Best-effort removal of a portrait file that is no longer referenced. */
  async function removePortrait(path: string) {
    await removePortraits([path])
  }

  async function removePortraits(paths: string[]) {
    const { error } = await supabase.storage.from('portraits').remove(paths)
    if (error) console.warn('Could not remove old portraits', paths, error.message)
  }

  /** Uploads a portrait and returns its storage path. */
  async function uploadPortrait(characterId: string, file: File) {
    const auth = useAuthStore()
    const ext = (file.name.split('.').pop() ?? 'png').toLowerCase().replace(/[^a-z0-9]/g, '')
    const path = `${auth.userId}/${characterId}-${Date.now()}.${ext || 'png'}`
    const { error } = await supabase.storage
      .from('portraits')
      .upload(path, file, { contentType: file.type })
    if (error) throw error
    return path
  }

  function reset() {
    characters.value = []
    loaded.value = false
  }

  return {
    characters,
    loaded,
    loading,
    fetchMine,
    fetchOne,
    create,
    save,
    remove,
    uploadPortrait,
    removePortrait,
    reset,
  }
})

/** Images a Nimble sheet keeps besides the portrait: transformation and summon images. */
export function sheetImages(sheet: unknown): string[] {
  const s = (sheet ?? {}) as {
    formPortraits?: Record<string, string>
    summonLooks?: Record<string, { portrait?: string }>
  }
  return [
    ...Object.values(s.formPortraits ?? {}),
    ...Object.values(s.summonLooks ?? {}).map((l) => l.portrait ?? ''),
  ].filter((p) => typeof p === 'string' && p !== '')
}

export function portraitUrl(path: string | null | undefined): string | null {
  if (!path) return null
  return supabase.storage.from('portraits').getPublicUrl(path).data.publicUrl
}
