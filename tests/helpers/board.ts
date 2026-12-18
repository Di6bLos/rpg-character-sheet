// Runs the app's composables outside Nuxt: every name `composables/` and `utils/` export (but
// one two files export, as nuxt.config.ts's guard drops) plus Vue's API become globals, as
// Nuxt's auto-imports make them, and `useState` / the sheet editor / Pinia stores get small
// stand-ins. `withSheet` then calls a composable inside a component-less effect scope with the
// given character provided as the sheet editor.
import * as vue from 'vue'
import { effectScope, ref, type Ref } from 'vue'
import type { Character } from '../../types'
import type { AnySheet } from '../../types/sheets'

const loaders = {
  ...import.meta.glob('../../utils/*.ts'),
  ...import.meta.glob('../../composables/*.ts'),
} as Record<string, () => Promise<Record<string, unknown>>>

const states = new Map<string, Ref<unknown>>()
const provided = new Map<unknown, unknown>()
let editor: unknown = null

async function install() {
  const g = globalThis as Record<string, unknown>
  for (const [name, value] of Object.entries(vue)) if (!(name in g)) g[name] = value
  stubs(g)
  const modules: Record<string, unknown>[] = []
  for (const load of Object.values(loaders)) modules.push(await load())
  const seen = new Map<string, unknown>()
  const twice = new Set<string>()
  for (const mod of modules)
    for (const [name, value] of Object.entries(mod)) {
      if (name === 'default') continue
      if (seen.has(name) && seen.get(name) !== value) twice.add(name)
      seen.set(name, value)
    }
  for (const [name, value] of seen) if (!twice.has(name)) g[name] = value
  stubs(g)
}

function stubs(g: Record<string, unknown>) {
  g.useState = (key: string, init?: () => unknown) => {
    if (!states.has(key)) states.set(key, ref(init?.()))
    return states.get(key)
  }
  g.useSheet = () => editor
  g.provide = (key: unknown, value: unknown) => provided.set(key, value)
  g.inject = (key: unknown, fallback?: unknown) =>
    provided.has(key) ? provided.get(key) : (fallback ?? null)
  g.useNuxtApp = () => ({ $pinia: null, runWithContext: <T>(fn: () => T) => fn() })
  g.useRoute = () => ({ params: {}, query: {}, path: '/' })
  g.useRouter = () => ({ push: () => {}, replace: () => {} })
  g.useRuntimeConfig = () => ({ public: {} })
  g.onMounted = () => {}
  g.onBeforeUnmount = () => {}
  g.onUnmounted = () => {}
  g.getCurrentInstance = () => null
  const store = () => ({ user: { id: 'me' }, profile: null, show: () => {}, can: () => true })
  for (const name of [
    'useAuthStore',
    'useSnackbarStore',
    'useCampaignStore',
    'useCharacterStore',
    'useLibraryStore',
    'useAdminStore',
  ])
    g[name] = store
}
await install()

/** Calls `fn` with `character` as the open sheet (editable), in a fresh state. */
export function withSheet<T>(character: Character<AnySheet>, fn: () => T): T {
  states.clear()
  provided.clear()
  const draft = ref(character)
  const said: string[] = []
  editor = {
    draft,
    canEdit: ref(true),
    portrait: ref(null),
    say: (m: string) => said.push(m),
    lastRoll: ref(''),
    saveNow: async () => {},
    saveOver: async () => {},
    onTracker: ref(false),
    trackerAway: ref(false),
    campaignId: ref(null),
  }
  const scope = effectScope()
  return scope.run(fn) as T
}

/** A character row around a sheet, as the board's editor holds it. */
export function character<S extends AnySheet>(
  sheet: S,
  system: Character['system'],
  level: number,
  name = 'Hero',
): Character<S> {
  return {
    id: `test-${name}`,
    user_id: 'me',
    name,
    system,
    level,
    theme: 'classic',
    portrait_url: null,
    sheet,
    created_at: '',
    updated_at: '',
  } as unknown as Character<S>
}
