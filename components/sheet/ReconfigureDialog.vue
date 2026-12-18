<script setup lang="ts">
// Reconfigure: go back to an earlier level, undoing what the levels above it
// granted, then level back up one level at a time, starting from the old picks.
// Nimble heroes built from class data can also redo their level 1 choices; PF2e and 5e heroes
// replay their recorded level-up picks the same way. A 5e hero redoes level 1 in the builder
// (`useDnd5eRebuild`), which hands the rebuilt sheet back here to replay the later levels.
import { STAT_ARRAYS } from '~/data/nimble/core'
import type {
  AnySheet,
  Dnd5eLevelInput,
  Dnd5eSheet,
  NimbleLevelInput,
  NimbleSheet,
  NimbleStat,
  Pf2eLevelInput,
} from '~/types/sheets'
import { isBuiltDnd5e } from '~/utils/dnd5eLevelUp'
import {
  canRestore,
  holdAndRebuild,
  keepPlayState,
  restoreBuild,
  restoreLevel,
} from '~/utils/levelHistory'
import {
  buildNimbleSheet,
  creationChoices,
  creationInput,
  creationProblems,
  keepResource,
  resourceState,
  syncCompanions,
  type Picks,
} from '~/utils/nimbleBuild'

const open = defineModel<boolean>({ required: true })
const { draft, held, saveNow } = useSheet()
const snackbar = useSnackbarStore()

const creation = computed(() =>
  draft.value.system === 'nimble'
    ? creationInput(draft.value.sheet as NimbleSheet, draft.value.level)
    : null,
)
const dnd5eLevelOne = computed(
  () => draft.value.system === 'dnd5e' && isBuiltDnd5e(draft.value.sheet as Dnd5eSheet),
)
const targets = computed(() => [
  ...(creation.value || dnd5eLevelOne.value ? [0] : []),
  ...Array.from({ length: Math.max(0, draft.value.level - 1) }, (_, i) => i + 1).filter((l) =>
    canRestore(draft.value.sheet, l),
  ),
])
const target = ref(1)
const phase = ref<'pick' | 'level1'>('pick')
watch(open, (isOpen) => {
  if (!isOpen) return
  target.value = targets.value.at(-1) ?? 0
  phase.value = 'pick'
})

const arrayId = ref('standard')
const stats = ref<Record<NimbleStat, number>>({ STR: 0, DEX: 0, INT: 0, WIL: 0 })
const skillPoints = ref<Record<string, number>>({})
const picks = ref<Picks>({})
const showErrors = ref(false)

const cls = computed(() => creation.value?.cls)
const background = computed(() => creation.value?.background)
const keyValue = computed(() => {
  const c = cls.value
  if (!c) return null
  const [a, b] = c.keyStats
  return { value: Math.max(stats.value[a], stats.value[b]), stats: [a, b] }
})
const choices = computed(() =>
  cls.value ? creationChoices(cls.value, background.value, picks.value) : [],
)
const problems = computed(() =>
  creation.value
    ? creationProblems({
        ...creation.value,
        stats: stats.value,
        skillPoints: skillPoints.value,
        picks: picks.value,
      })
    : [],
)

function startLevelOne() {
  const was = creation.value!
  const sorted = Object.values(was.stats).sort((a, b) => b - a)
  arrayId.value =
    STAT_ARRAYS.find((a) => [...a.values].sort((x, y) => y - x).join() === sorted.join())?.id ??
    'standard'
  stats.value = { ...was.stats }
  skillPoints.value = { ...was.skillPoints }
  picks.value = JSON.parse(JSON.stringify(was.picks)) as Picks
  showErrors.value = false
  phase.value = 'level1'
}

const goal = ref(0)
const original = ref<{ level: number; sheet: AnySheet } | null>(null)
const previous = ref<Record<number, NimbleLevelInput | Pf2eLevelInput | Dnd5eLevelInput>>({})
const levelUpOpen = ref(false)
const openedAt = ref(0)

const next = computed(() => draft.value.level + 1)
const progress = computed(() => `Reconfiguring · ${next.value} of ${goal.value}`)

/**
 * Saves first, so leaving before the run ends keeps the hero exactly as it was when
 * Reconfigure started, then holds saves while `rebuild` takes the hero back to `from`.
 */
async function reconfigure(from: number, rebuild: (sheet: AnySheet) => void) {
  try {
    await saveNow()
  } catch {
    return
  }
  if (held.value) return
  let saved: { level: number; sheet: AnySheet }
  try {
    saved = holdAndRebuild(draft.value, held, (sheet) => {
      rebuild(sheet)
      if (draft.value.system === 'nimble') syncCompanions(sheet as NimbleSheet)
    })
  } catch (err) {
    snackbar.error(err, `Could not reconfigure ${draft.value.name}`)
    return
  }
  original.value = saved
  previous.value = Object.fromEntries(
    (saved.sheet.levelHistory ?? [])
      .filter((e) => e.level > from && (e.nimble || e.pf2e || e.dnd5e))
      .map((e) => [e.level, (e.nimble ?? e.pf2e ?? e.dnd5e)!]),
  )
  goal.value = saved.level
  draft.value.level = from
  open.value = false
  if (from >= goal.value) return finish()
  openedAt.value = from
  levelUpOpen.value = true
}

async function start() {
  if (target.value === 0 && dnd5eLevelOne.value) {
    await saveNow()
    return navigateTo(`/characters/new/dnd5e?reconfigure=${draft.value.id}`)
  }
  if (target.value === 0) return startLevelOne()
  const from = target.value
  await reconfigure(from, (sheet) => restoreLevel(sheet, from))
}

async function rebuildLevelOne() {
  showErrors.value = true
  const was = creation.value
  if (problems.value.length || !was) return
  const input = { ...was, stats: stats.value, skillPoints: skillPoints.value, picks: picks.value }
  await reconfigure(1, (sheet) => restoreBuild(sheet, buildNimbleSheet(input)))
}

/** A 5e level 1 rebuilt in the builder: put it in place, then replay the later levels. */
const rebuilt = useDnd5eRebuild()
onMounted(async () => {
  if (draft.value.system !== 'dnd5e') return
  const built = rebuilt.take(draft.value.id)
  if (!built) return
  await reconfigure(1, (sheet) => restoreBuild(sheet, built))
})

async function finish() {
  const level = goal.value
  if (original.value) keepPlayState(draft.value.sheet, original.value.sheet)
  if (original.value && draft.value.system === 'nimble')
    keepResource(
      draft.value.sheet as NimbleSheet,
      level,
      resourceState(original.value.sheet as NimbleSheet, level),
    )
  goal.value = 0
  original.value = null
  held.value = false
  await saveNow()
  snackbar.show(`${draft.value.name} is reconfigured at level ${level}`)
}

async function stepClosed() {
  const saved = original.value
  if (!goal.value || !saved) return
  if (draft.value.level >= goal.value) return finish()
  if (draft.value.level > openedAt.value) {
    openedAt.value = draft.value.level
    await nextTick()
    levelUpOpen.value = true
    return
  }
  draft.value.sheet = saved.sheet
  draft.value.level = saved.level
  goal.value = 0
  original.value = null
  held.value = false
  await saveNow()
  snackbar.show(`Reconfigure cancelled: ${draft.value.name} is back as before`)
}

watch(levelUpOpen, (isOpen) => {
  if (!isOpen) void stepClosed()
})

const router = useRouter()
let releaseGuards: (() => void) | null = null

function warnUnload(event: BeforeUnloadEvent) {
  event.preventDefault()
}

function guardLeaving(on: boolean) {
  if (on && !releaseGuards) {
    window.addEventListener('beforeunload', warnUnload)
    const removeRouteGuard = router.beforeEach(() =>
      window.confirm(
        `Leave without finishing? ${draft.value.name} stays as before Reconfigure started.`,
      ),
    )
    releaseGuards = () => {
      window.removeEventListener('beforeunload', warnUnload)
      removeRouteGuard()
    }
  } else if (!on && releaseGuards) {
    releaseGuards()
    releaseGuards = null
  }
}

watch(held, guardLeaving)
onBeforeUnmount(() => guardLeaving(false))
</script>

<template>
  <UiDialog
    v-model="open"
    :title="`Reconfigure ${draft.name}`"
    :width="phase === 'level1' ? '760px' : '500px'"
  >
    <template v-if="phase === 'pick'">
      <p>
        Go back to an earlier level and pick again: everything gained above it is undone, then you
        level back up to {{ draft.level }} one level at a time, starting from your previous choices.
      </p>
      <div class="field">
        <label for="rc-level">Redo from</label>
        <select id="rc-level" v-model.number="target" class="input">
          <option v-for="l in targets" :key="l" :value="l">
            {{
              l === 0
                ? dnd5eLevelOne
                  ? 'Level 1: class, species, background and starting picks'
                  : 'Level 1: stats, skills and starting picks'
                : `Level ${l + 1}`
            }}
          </option>
        </select>
      </div>
      <p class="small muted">
        Inventory, notes, wounds and current HP stay. Cancelling a level-up on the way puts the hero
        back exactly as they are now.
      </p>
    </template>

    <div v-else class="stack">
      <p class="small muted">
        {{ cls?.name }} · {{ creation?.ancestry.name }} · {{ background?.name }}. Your class,
        ancestry and background stay; your previous choices are filled in.
      </p>
      <NimbleStatsSkills
        v-model:array-id="arrayId"
        v-model:stats="stats"
        v-model:skill-points="skillPoints"
        :cls="cls"
        :ancestry="creation?.ancestry"
      />
      <div v-if="choices.length" class="panel stack">
        <NimbleChoicePicker
          v-for="c in choices"
          :key="c.key"
          v-model="picks[c.key]"
          :choice="c"
          :show-errors="showErrors"
          :key-value="keyValue"
        />
      </div>
      <p v-if="showErrors && problems.length" class="small error" role="alert">
        {{ problems.join(' · ') }}
      </p>
    </div>

    <template #actions>
      <button type="button" class="btn btn--ghost" @click="open = false">Cancel</button>
      <button
        v-if="phase === 'pick'"
        type="button"
        class="btn"
        :disabled="!targets.length"
        @click="start"
      >
        {{ target === 0 ? 'Redo level 1 choices' : `Reconfigure from level ${target + 1}` }}
      </button>
      <button v-else type="button" class="btn" @click="rebuildLevelOne">
        {{ draft.level > 1 ? 'Rebuild level 1 and continue' : 'Rebuild level 1' }}
      </button>
    </template>
  </UiDialog>

  <SheetLevelUpDialog v-model="levelUpOpen" :previous="previous[next]" :progress="progress" />
</template>

<style scoped lang="scss">
.error {
  margin: 0;
  color: var(--danger-text);
}
</style>
