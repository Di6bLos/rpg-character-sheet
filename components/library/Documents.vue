<script setup lang="ts">
// Library → Documents: references and homebrew anyone can read. Rows in the list, the picked
// one (`?doc=<id>`) in the detail pane with Read (PDFs in PdfViewer, other files in a new
// tab), Remove and Report; the category chips are its filters, Upload is over the list.
import type { ReportTarget } from '~/components/ReportDialog.vue'
import { LIBRARY_ACCEPT, LIBRARY_CATEGORIES } from '~/stores/library'
import type { GameSystem, LibraryCategory, LibraryDocument } from '~/types'
import { formatSize, shortDate } from '~/utils/format'
import { SYSTEMS, systemLabel } from '~/utils/systems'

const auth = useAuthStore()
const store = useLibraryStore()
const snackbar = useSnackbarStore()
const route = useRoute()
const router = useRouter()

const canUpload = computed(() => auth.can('can_upload_documents'))

onMounted(async () => {
  try {
    await store.fetchAll(true)
  } catch (err) {
    snackbar.error(err, 'Could not load the library')
  }
})

// --- List ---------------------------------------------------------------------------
const cat = ref<'All' | LibraryCategory>('All')
const q = ref('')

const categories = computed(() =>
  (['All', ...LIBRARY_CATEGORIES] as const).map((label) => ({
    label,
    count:
      label === 'All'
        ? store.documents.length
        : store.documents.filter((d) => d.category === label).length,
  })),
)

const shown = computed(() => {
  const term = q.value.trim().toLowerCase()
  return store.documents.filter(
    (d) =>
      (cat.value === 'All' || d.category === cat.value) &&
      (!term ||
        d.name.toLowerCase().includes(term) ||
        systemLabel(d.system).toLowerCase().includes(term) ||
        (d.uploader?.display_name ?? '').toLowerCase().includes(term)),
  )
})

// --- The picked document --------------------------------------------------------------
const picked = computed(() => {
  const id = route.query.doc
  return typeof id === 'string' ? (store.documents.find((d) => d.id === id) ?? null) : null
})
const pickedOpen = computed({
  get: () => picked.value !== null,
  set: (v) => {
    if (!v) pick(null)
  },
})
function pick(doc: LibraryDocument | null) {
  void router.replace({ query: { ...route.query, doc: doc?.id } })
}

const viewing = ref<{ url: string; name: string } | null>(null)
async function read(doc: LibraryDocument) {
  const url = await signedUrl('library', doc.file_path)
  if (!url) return snackbar.show('Could not open the document', 'error')
  if (doc.ext === 'pdf') viewing.value = { url, name: doc.name }
  else window.open(url, '_blank', 'noopener')
}

// --- Upload ---------------------------------------------------------------------------
const fileInput = ref<HTMLInputElement | null>(null)
const dragging = ref(false)
const pending = ref<File | null>(null)
const queue = ref<File[]>([])
const upName = ref('')
const upSystem = ref<GameSystem | ''>('')
const upCategory = ref<LibraryCategory>('Reference')
const uploading = ref(false)

const uploadOpen = computed({
  get: () => pending.value !== null,
  set: (v) => {
    if (!v) {
      pending.value = null
      queue.value = []
    }
  },
})

function nextInQueue() {
  const file = queue.value.shift() ?? null
  pending.value = file
  if (file)
    upName.value = file.name
      .replace(/\.[^.]+$/, '')
      .replace(/[-_]+/g, ' ')
      .trim()
}

function take(files: File[]) {
  if (!canUpload.value) return
  const ok: File[] = []
  for (const file of files) {
    const reason = store.rejectReason(file)
    if (reason) snackbar.show(reason, 'error', 5000)
    else ok.push(file)
  }
  if (!ok.length) return
  queue.value = ok
  nextInQueue()
}

function onPick(event: Event) {
  const input = event.target as HTMLInputElement
  take(Array.from(input.files ?? []))
  input.value = ''
}

function onDrop(event: DragEvent) {
  dragging.value = false
  take(Array.from(event.dataTransfer?.files ?? []))
}

async function confirmUpload() {
  const file = pending.value
  if (!file || !upName.value.trim()) return
  uploading.value = true
  try {
    await store.upload(file, {
      name: upName.value.trim(),
      system: upSystem.value || null,
      category: upCategory.value,
    })
    snackbar.show(`${upName.value.trim()} added to the library`)
    nextInQueue()
  } catch (err) {
    snackbar.error(err, 'Could not upload the document')
  } finally {
    uploading.value = false
  }
}

// --- Remove / report --------------------------------------------------------------------
const removeTarget = ref<LibraryDocument | null>(null)
const removeOpen = computed({
  get: () => removeTarget.value !== null,
  set: (v) => {
    if (!v) removeTarget.value = null
  },
})

async function confirmRemove() {
  const doc = removeTarget.value
  if (!doc) return
  try {
    await store.remove(doc)
    // The list no longer has it, so ask the URL rather than `picked`.
    if (route.query.doc === doc.id) pick(null)
    snackbar.show(`${doc.name} removed`)
  } catch (err) {
    snackbar.error(err, 'Could not remove the document')
  } finally {
    removeTarget.value = null
  }
}

const reportTarget = ref<ReportTarget | null>(null)
function report(doc: LibraryDocument) {
  reportTarget.value = {
    target_type: 'library',
    target_id: doc.id,
    bucket: 'library',
    file_path: doc.file_path,
    file_name: `${doc.name}.${doc.ext}`,
    where_label: 'Document library',
    uploader_id: doc.uploaded_by,
  }
}
</script>

<template>
  <div class="docs">
    <LibraryTools>
      <template #search>
        <label for="lib-q" class="sr-only">Search documents</label>
        <input id="lib-q" v-model="q" class="input" type="search" placeholder="Search documents" />
      </template>
      <template #filters>
        <section class="lfilter" aria-labelledby="docs-cat-h">
          <h2 id="docs-cat-h" class="lfilter__cap">Category</h2>
          <div class="chips" role="group" aria-labelledby="docs-cat-h">
            <button
              v-for="c in categories"
              :key="c.label"
              type="button"
              class="chip"
              :aria-pressed="cat === c.label"
              @click="cat = c.label"
            >
              {{ c.label }} <span class="docs__count">{{ c.count }}</span>
            </button>
          </div>
        </section>
      </template>
    </LibraryTools>

    <div class="docs__head">
      <p class="small muted" role="status">
        {{ shown.length }} of {{ store.documents.length }} documents
      </p>
      <button v-if="canUpload" type="button" class="btn btn--sm" @click="fileInput?.click()">
        Upload
      </button>
      <input
        ref="fileInput"
        type="file"
        class="sr-only"
        tabindex="-1"
        aria-label="Upload documents"
        :accept="LIBRARY_ACCEPT"
        multiple
        @change="onPick"
      />
    </div>

    <RestrictedNotice v-if="!canUpload" title="Uploads are turned off for your account">
      You can still open everything in the library.
    </RestrictedNotice>

    <div
      v-if="store.loading && !store.loaded"
      class="spinner"
      role="status"
      aria-label="Loading documents"
    />
    <ul v-else class="docs__list" aria-label="Documents">
      <li v-for="d in shown" :key="d.id">
        <button
          type="button"
          class="lrow"
          :aria-current="picked?.id === d.id ? 'true' : undefined"
          @click="pick(d)"
        >
          <span class="docs__ext">{{ d.ext.toUpperCase() }}</span>
          <span class="lrow__text">
            <b>{{ d.name }}</b>
            <span>
              {{ d.category }} · {{ d.uploader?.display_name ?? 'Former member' }} ·
              {{ shortDate(d.created_at) }}
            </span>
          </span>
          <span class="badge" :class="`badge--${d.system ?? 'any'}`">{{
            systemLabel(d.system)
          }}</span>
        </button>
      </li>
      <li v-if="!shown.length" class="muted docs__empty">
        {{
          store.documents.length
            ? 'No documents match that search.'
            : 'The library is empty. Upload the first document.'
        }}
      </li>
    </ul>

    <div
      v-if="canUpload"
      class="drop"
      :class="{ 'is-over': dragging }"
      role="button"
      tabindex="0"
      @click="fileInput?.click()"
      @keydown.enter.prevent="fileInput?.click()"
      @keydown.space.prevent="fileInput?.click()"
      @dragover.prevent="dragging = true"
      @dragleave="dragging = false"
      @drop.prevent="onDrop"
    >
      <strong>Drop files here to share with everyone</strong>
      <span>PDF, Word, text or Markdown · up to 50 MB</span>
    </div>

    <LibraryDetail v-model="pickedOpen" :title="picked?.name ?? ''">
      <template #eyebrow>
        <p v-if="picked" class="eyebrow docs__eyebrow">
          <span class="docs__ext">{{ picked.ext.toUpperCase() }}</span>
          {{ picked.category }}
        </p>
      </template>
      <dl v-if="picked" class="docs__facts">
        <div>
          <dt>System</dt>
          <dd>{{ systemLabel(picked.system) }}</dd>
        </div>
        <div>
          <dt>Added by</dt>
          <dd>{{ picked.uploader?.display_name ?? 'Former member' }}</dd>
        </div>
        <div>
          <dt>Date</dt>
          <dd>{{ shortDate(picked.created_at) }}</dd>
        </div>
        <div>
          <dt>Size</dt>
          <dd>{{ formatSize(picked.size) }}</dd>
        </div>
      </dl>
      <template #actions>
        <template v-if="picked">
          <button
            v-if="picked.uploaded_by !== auth.userId"
            type="button"
            class="btn btn--quiet"
            @click="report(picked)"
          >
            Report
          </button>
          <button
            v-if="picked.uploaded_by === auth.userId || auth.isStaff"
            type="button"
            class="btn btn--quiet"
            @click="removeTarget = picked"
          >
            Remove
          </button>
          <button type="button" class="btn" @click="read(picked)">
            {{ picked.ext === 'pdf' ? 'Read' : 'Open in a new tab' }}
          </button>
        </template>
      </template>
    </LibraryDetail>

    <UiDialog v-model="uploadOpen" title="Add to the library" width="520px">
      <form class="stack" @submit.prevent="confirmUpload">
        <p class="small muted">
          {{ pending?.name }} · {{ formatSize(pending?.size ?? 0) }}
          <template v-if="queue.length"> · {{ queue.length }} more after this</template>
        </p>
        <div class="field">
          <label for="up-name">Name</label>
          <input id="up-name" v-model="upName" class="input" maxlength="160" required />
        </div>
        <div class="row" style="align-items: flex-start">
          <div class="field grow">
            <label for="up-system">System</label>
            <select id="up-system" v-model="upSystem" class="input">
              <option value="">Any system</option>
              <option v-for="s in SYSTEMS" :key="s.id" :value="s.id">{{ s.label }}</option>
            </select>
          </div>
          <div class="field grow">
            <label for="up-cat">Category</label>
            <select id="up-cat" v-model="upCategory" class="input">
              <option v-for="c in LIBRARY_CATEGORIES" :key="c">{{ c }}</option>
            </select>
          </div>
        </div>
        <div class="row" style="justify-content: flex-end">
          <button type="button" class="btn btn--ghost" @click="uploadOpen = false">Cancel</button>
          <button type="submit" class="btn" :disabled="uploading || !upName.trim()">
            {{ uploading ? 'Uploading…' : 'Share with everyone' }}
          </button>
        </div>
      </form>
    </UiDialog>

    <UiDialog
      v-model="removeOpen"
      :title="`Remove “${removeTarget?.name ?? ''}”?`"
      alert
      width="460px"
    >
      <p>The document is deleted from the library for everyone.</p>
      <template #actions>
        <button type="button" class="btn btn--ghost" @click="removeTarget = null">Keep it</button>
        <button type="button" class="btn btn--danger" @click="confirmRemove">
          Remove document
        </button>
      </template>
    </UiDialog>

    <ReportDialog :target="reportTarget" @close="reportTarget = null" />
    <PdfViewer v-if="viewing" :url="viewing.url" :filename="viewing.name" @close="viewing = null" />
  </div>
</template>

<style scoped lang="scss">
.docs {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.docs__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;

  p {
    margin: 0;
  }
}

.docs__count {
  opacity: 0.7;
  font-variant-numeric: tabular-nums;
}

.docs__list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.docs__empty {
  padding: 16px 4px;
}

.docs__ext {
  flex: none;
  font-size: 10px;
  font-weight: 800;
  padding: 4px 6px;
  border-radius: 4px;
  background: var(--warn-bg);
  color: var(--warn-text);
  font-family: Inter, system-ui, sans-serif;
}

.docs__eyebrow {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 6px;
}

.docs__facts {
  margin: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;

  dt {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--panel-muted);
  }

  dd {
    margin: 2px 0 0;
  }
}

.drop {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 24px 16px;
  border: 1.5px dashed var(--line-strong);
  border-radius: var(--radius-panel);
  text-align: center;
  cursor: pointer;

  span {
    font-size: 13px;
    color: var(--page-muted);
  }

  &.is-over,
  &:hover {
    border-color: var(--accent);
    background: var(--accent-tint);
  }
}
</style>
