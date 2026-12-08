<script setup lang="ts">
// Wraps a loaded character with the editing state, the action bar, the
// system-specific layout, the editor form and the level-up dialog.
import type { Character } from '~/types'
import type { AnySheet, Dnd5eSheet, NimbleSheet } from '~/types/sheets'
import { isBuiltDnd5e } from '~/utils/dnd5eLevelUp'
import { canRestore } from '~/utils/levelHistory'
import { creationInput } from '~/utils/nimbleBuild'

const props = defineProps<{
  character: Character<AnySheet>
  canEdit: boolean
  campaignName: string
  /** The campaign this character is seated in, for the link back to its board. */
  campaignId?: string | null
}>()

const emit = defineEmits<{ deleted: [] }>()

const store = useCharacterStore()
const snackbar = useSnackbarStore()

const editor = provideSheetEditor(props.character, {
  canEdit: props.canEdit,
  campaignName: props.campaignName,
  campaignId: props.campaignId,
})
const { draft, dirty, saving, save } = editor
// The editor's live flag (it drops while a dialog takes over), not the `canEdit` prop.
const editable = editor.canEdit

// Seated in the GM's encounter, the full sheet follows the tracker as the board does:
// End turn, Start turn and New round (Nimble, 5e) as initiative moves.
const tracker = {
  characterId: props.character.id,
  turnCharacterId: computed(() => (editor.gmEncounter.value ? editor.trackerTurnId.value : null)),
  round: computed(() => (editor.gmEncounter.value ? editor.trackerRound.value : null)),
}
if (props.character.system === 'nimble') useTrackerTurnSteps(editor, tracker)
else if (props.character.system === 'pf2e') usePf2eTrackerTurnSteps(editor, tracker)
else if (props.character.system === 'dnd5e') useDnd5eTrackerTurnSteps(editor, tracker)

const editing = ref(false)
const levelUpOpen = ref(false)
const deleteOpen = ref(false)
const deleting = ref(false)
const subclassOpen = ref(false)
const reconfigureOpen = ref(false)
const canReconfigure = computed(
  () =>
    canRestore(draft.value.sheet, draft.value.level - 1) ||
    (draft.value.system === 'nimble' &&
      !!creationInput(draft.value.sheet as NimbleSheet, draft.value.level)) ||
    (draft.value.system === 'dnd5e' && isBuiltDnd5e(draft.value.sheet as Dnd5eSheet)),
)

// Nimble heroes built from class data can swap subclass once they have one (level 3+).
const canChangeSubclass = computed(
  () =>
    draft.value.system === 'nimble' &&
    !!(draft.value.sheet as { classSlug?: string }).classSlug &&
    draft.value.level >= 3,
)

const saveLabel = computed(() =>
  saving.value ? 'Saving…' : dirty.value ? 'Save changes' : 'Saved',
)

async function confirmDelete() {
  deleting.value = true
  try {
    editable.value = false
    await store.remove(draft.value.id)
    snackbar.show(`${draft.value.name} was deleted`)
    emit('deleted')
  } catch (err) {
    editable.value = props.canEdit
    snackbar.error(err, 'Could not delete the character')
  } finally {
    deleting.value = false
    deleteOpen.value = false
  }
}

useHead({ title: () => `${draft.value.name} · Lantern` })
</script>

<template>
  <div class="sheet" :class="`sheet--${draft.system}`">
    <div class="sheet__bar" data-track-area="Sheet action bar">
      <nav class="sheet__back" aria-label="Go back">
        <NuxtLink to="/characters" class="back">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M15 6l-6 6 6 6" />
          </svg>
          All characters
        </NuxtLink>
        <NuxtLink v-if="campaignId" :to="`/campaigns/${campaignId}/board`" class="back">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M15 6l-6 6 6 6" />
          </svg>
          <span class="back__label">{{ campaignName }} board</span>
        </NuxtLink>
      </nav>
      <div v-if="editable" class="row" style="gap: 10px">
        <DiceButton />
        <!-- Play happens on the battle board: the campaign's, or the solo one for a hero at no table. -->
        <NuxtLink
          :to="
            campaignId
              ? `/campaigns/${campaignId}/board/battle`
              : `/character/${character.id}/battle`
          "
          class="btn btn--ghost"
        >
          {{ campaignId ? 'Battle board' : 'Play solo' }}
        </NuxtLink>
        <button
          type="button"
          class="btn btn--ghost"
          :aria-pressed="editing"
          @click="editing = !editing"
        >
          {{ editing ? 'Done editing' : 'Edit sheet' }}
        </button>
        <button
          type="button"
          class="btn btn--ghost"
          :disabled="!canReconfigure"
          :title="canReconfigure ? undefined : 'Nothing recorded to go back to on this sheet'"
          @click="reconfigureOpen = true"
        >
          Reconfigure
        </button>
        <button type="button" class="btn btn--ghost" :disabled="saving || !dirty" @click="save">
          {{ saveLabel }}
        </button>
        <button type="button" class="btn" @click="levelUpOpen = true">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M12 19V5M5 12l7-7 7 7" />
          </svg>
          Level up
        </button>
      </div>
      <span v-else class="badge badge--outline">Read-only · GM view</span>
    </div>

    <template v-if="editing">
      <SheetEditor />
      <div v-if="canChangeSubclass" class="panel danger-zone">
        <div>
          <h2>Change subclass</h2>
          <p class="small muted">
            For story subclasses like the Oathbreaker: swap your subclass when the story calls for
            it (with your GM’s approval).
          </p>
        </div>
        <button type="button" class="btn btn--ghost" @click="subclassOpen = true">
          Change subclass
        </button>
      </div>
      <div class="panel danger-zone">
        <div>
          <h2>Delete this character</h2>
          <p class="small muted">
            Removes the sheet and its portrait for good. This can’t be undone.
          </p>
        </div>
        <button type="button" class="btn btn--danger" @click="deleteOpen = true">
          Delete character
        </button>
      </div>
    </template>
    <template v-else>
      <SheetDnd5eSheet v-if="draft.system === 'dnd5e'" />
      <SheetPf2eSheet v-else-if="draft.system === 'pf2e'" />
      <SheetNimbleSheet v-else />
    </template>

    <SheetLevelUpDialog v-model="levelUpOpen" />
    <SheetReconfigureDialog v-model="reconfigureOpen" />
    <NimbleSubclassDialog v-if="canChangeSubclass" v-model="subclassOpen" />

    <UiDialog v-model="deleteOpen" :title="`Delete ${draft.name}?`" alert width="460px">
      <p>The sheet and its portrait will be removed permanently.</p>
      <template #actions>
        <button type="button" class="btn btn--ghost" @click="deleteOpen = false">
          Keep character
        </button>
        <button type="button" class="btn btn--danger" :disabled="deleting" @click="confirmDelete">
          {{ deleting ? 'Deleting…' : 'Delete for good' }}
        </button>
      </template>
    </UiDialog>
  </div>
</template>

<style scoped lang="scss">
.sheet {
  width: 100%;
  max-width: 1240px;
  margin: 0 auto;
  padding: 32px clamp(16px, 4vw, 48px) 64px;
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.sheet__bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.sheet__back {
  display: flex;
  flex-wrap: wrap;
  column-gap: 20px;
}

.back__label {
  max-width: 28ch;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.back {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  color: var(--page-soft);
  text-decoration: none;
  font-size: 14px;
  font-weight: 500;

  &:hover {
    color: var(--page-text);
  }
}

.danger-zone {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
</style>
