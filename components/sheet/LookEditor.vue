<script setup lang="ts">
// A summon or companion's name and picture, for any system (Nimble's SummonLook, 5e's
// Dnd5eSummonLook): the avatar, a name field (saved on Enter or blur), an image upload (5 MB, to
// the hero's portraits; the old image is removed once the new one is saved) and, when `beasts`
// are given, an animal icon to stand in for an image. What the picks change is the parent's: it
// gets `rename`, `portrait` and `beast` and writes them to its sheet. The slot sits between the
// image buttons and the animals (Nimble's companion sizes).
import type { BeastDef } from '~/data/nimble/beasts'

const MAX_BYTES = 5 * 1024 * 1024

const props = defineProps<{
  name: string
  fallback: string
  portrait?: string
  beast?: string
  beasts?: BeastDef[]
}>()
const emit = defineEmits<{
  rename: [name: string]
  portrait: [path: string]
  beast: [slug: string]
}>()

const { draft, canEdit, saveNow } = useSheet()
const store = useCharacterStore()
const snackbar = useSnackbarStore()
const id = useId()
const name = ref(props.name)
const uploading = ref(false)

watch(
  () => props.name,
  (value) => (name.value = value),
)

function rename() {
  if (!canEdit.value || name.value.trim() === props.name) return
  emit('rename', name.value)
  void nextTick(() => (name.value = props.name))
}

async function upload(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0] ?? null
  input.value = ''
  if (!file || !canEdit.value) return
  if (!file.type.startsWith('image/')) return snackbar.show('Images only, please', 'error')
  if (file.size > MAX_BYTES) return snackbar.show('Images can be up to 5 MB', 'error')
  uploading.value = true
  const previous = props.portrait ?? ''
  let uploaded = ''
  try {
    uploaded = await store.uploadPortrait(draft.value.id, file)
    emit('portrait', uploaded)
    await saveNow()
    if (previous && previous !== uploaded) await store.removePortrait(previous)
  } catch (err) {
    if (uploaded && props.portrait === uploaded) {
      emit('portrait', previous)
      await store.removePortrait(uploaded)
    }
    snackbar.error(err, 'Could not upload the image')
  } finally {
    uploading.value = false
  }
}

async function removeImage() {
  const previous = props.portrait
  if (!canEdit.value || !previous) return
  emit('portrait', '')
  await saveNow()
  await store.removePortrait(previous)
}
</script>

<template>
  <div class="look">
    <UiAvatar
      :name="props.name"
      :portrait-path="portrait ?? null"
      :beast="beast ?? null"
      :size="56"
    />
    <form class="look__name" @submit.prevent="rename">
      <label :for="id" class="caps">Name</label>
      <input
        :id="id"
        v-model="name"
        class="input"
        :placeholder="fallback"
        maxlength="60"
        :disabled="!canEdit"
        @blur="rename"
      />
    </form>
    <div v-if="canEdit" class="row" style="gap: 6px; flex-wrap: wrap">
      <label class="btn btn--quiet btn--sm look__upload">
        <input type="file" accept="image/*" :disabled="uploading" @change="upload" />
        {{ uploading ? 'Uploading…' : portrait ? 'Change image' : 'Add image' }}
      </label>
      <button v-if="portrait" type="button" class="btn btn--quiet btn--sm" @click="removeImage">
        Remove image
      </button>
    </div>
    <slot />
    <div v-if="beasts?.length" class="beasts" role="group" :aria-label="`${fallback} animal`">
      <button
        v-for="b in beasts"
        :key="b.slug"
        type="button"
        class="beast-pick"
        :aria-pressed="beast === b.slug"
        :disabled="!canEdit"
        @click="emit('beast', beast === b.slug ? '' : b.slug)"
      >
        <NimbleBeast :slug="b.slug" :size="40" />
        <span>{{ b.name }}</span>
      </button>
      <small class="credit">
        Icons by Lorc, Delapouite, Caro Asercion and Carl Olsen from
        <a href="https://game-icons.net" target="_blank" rel="noopener">game-icons.net</a>
        (<a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noopener"
          >CC BY 3.0</a
        >)
      </small>
    </div>
  </div>
</template>

<style scoped lang="scss">
.look {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px 12px;
  padding: 10px 0;
  border-top: 1px solid var(--track);
}

.look__name {
  flex: 1 1 180px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;

  .input {
    width: 100%;
  }
}

.beasts {
  flex: 1 1 100%;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(76px, 1fr));
  gap: 6px;
}

.credit {
  grid-column: 1 / -1;
  font-size: 11px;
  color: var(--page-muted);

  a {
    color: inherit;
  }
}

.beast-pick {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 8px 4px 6px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--field);
  color: var(--page-soft);
  font-size: 11px;
  font-weight: 600;
  text-align: center;

  &[aria-pressed='true'] {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 14%, var(--field));
    color: var(--page-text);
  }
}

.look__upload {
  position: relative;
  cursor: pointer;

  input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
  }
}
</style>
