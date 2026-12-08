<script setup lang="ts">
// "New campaign": the create form (name, system, pitch, cover, invites, invite link) in a
// dialog, opened from the Campaigns page's body button (desktop) or its bar (tablet, phone).
import type { GameSystem } from '~/types'
import { MAX_CAMPAIGNS } from '~/stores/campaign'
import { plural } from '~/utils/format'
import { SYSTEMS } from '~/utils/systems'

const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ created: [id: string] }>()

const auth = useAuthStore()
const store = useCampaignStore()
const snackbar = useSnackbarStore()

const name = ref('')
const system = ref<GameSystem>('nimble')
const pitch = ref('')
const cover = ref<File | null>(null)
const draft = ref('')
const invitees = ref<string[]>([])
const copyLink = ref(false)
const creating = ref(false)
const createdLink = ref('')

const permitted = computed(() => auth.can('can_create_campaigns'))
const atLimit = computed(() => store.ownedCount >= MAX_CAMPAIGNS)
const blocked = computed(() => !permitted.value || atLimit.value)

watch(open, (v) => {
  if (v) createdLink.value = ''
})

/** Arrow keys move the system choice, as in a native radio group (roving tabindex). */
function onSystemKey(event: KeyboardEvent) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
  if (!step) return
  event.preventDefault()
  const at = SYSTEMS.findIndex((s) => s.id === system.value)
  const next = SYSTEMS[(at + step + SYSTEMS.length) % SYSTEMS.length]!
  system.value = next.id
  const group = (event.currentTarget as HTMLElement).parentElement
  void nextTick(() => group?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus())
}

function addInvite() {
  const value = draft.value.trim()
  if (value && !invitees.value.includes(value)) invitees.value.push(value)
  draft.value = ''
}

function onCover(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0] ?? null
  if (file && !file.type.startsWith('image/')) {
    snackbar.show('Cover must be an image file', 'error')
    return
  }
  cover.value = file
}

async function create() {
  if (blocked.value) return
  addInvite()
  creating.value = true
  createdLink.value = ''
  try {
    const { campaign, failed, coverFailed } = await store.create({
      name: name.value.trim() || 'Untitled campaign',
      system: system.value,
      pitch: pitch.value.trim(),
      cover: cover.value,
      invitees: invitees.value,
    })
    emit('created', campaign.id)
    const sent = invitees.value.length - failed.length
    if (copyLink.value) {
      createdLink.value = await store.inviteLink(campaign.id)
      try {
        await navigator.clipboard.writeText(createdLink.value)
      } catch {
        // Clipboard can be blocked; the link is shown in the dialog instead.
      }
    }
    const problems = [
      coverFailed ? 'the cover image couldn’t be uploaded' : '',
      failed.length ? `no player matched ${failed.map((f) => f.who).join(', ')}` : '',
    ].filter(Boolean)
    if (problems.length) {
      snackbar.show(`${campaign.name} created, but ${problems.join(' and ')}.`, 'info', 7000)
    } else {
      snackbar.show(`${campaign.name} created${sent ? ` · ${plural(sent, 'invite')} sent` : ''}`)
    }
    name.value = ''
    pitch.value = ''
    cover.value = null
    invitees.value = []
    copyLink.value = false
    // Keep the dialog open only to show the copied link.
    if (!createdLink.value) open.value = false
  } catch (err) {
    snackbar.error(err, 'Could not create the campaign')
  } finally {
    creating.value = false
  }
}
</script>

<template>
  <UiDialog v-model="open" title="New campaign" width="520px" sheet>
    <p class="muted small" style="margin: 0 0 14px">
      Whoever creates a campaign is its Game Master.
    </p>
    <div class="stack" style="gap: 14px">
      <RestrictedNotice v-if="!permitted" title="Campaign creation is turned off for your account">
        You can still join campaigns you’re invited to.
      </RestrictedNotice>
      <div v-else-if="atLimit" class="notice" role="status">
        <strong>Campaign limit reached</strong>
        <span>
          You’ve created {{ MAX_CAMPAIGNS }} of {{ MAX_CAMPAIGNS }} campaigns. Delete one from its
          GM console to start another.
        </span>
      </div>

      <div v-if="createdLink" class="notice notice--ok">
        <strong>Invite link copied</strong>
        <span style="overflow-wrap: anywhere">{{ createdLink }}</span>
      </div>

      <form @submit.prevent="create">
        <fieldset
          :disabled="blocked || creating"
          class="create__form"
          :class="{ 'is-blocked': blocked }"
        >
          <div class="field">
            <label for="cp-name">Campaign name</label>
            <input
              id="cp-name"
              v-model="name"
              class="input"
              maxlength="80"
              placeholder="e.g. The Drowned Crown"
            />
          </div>
          <div class="field">
            <div id="cp-sys" class="label">Game system</div>
            <div role="radiogroup" aria-labelledby="cp-sys" class="systems">
              <button
                v-for="s in SYSTEMS"
                :key="s.id"
                type="button"
                role="radio"
                :aria-checked="system === s.id"
                :tabindex="system === s.id ? 0 : -1"
                @click="system = s.id"
                @keydown="onSystemKey"
              >
                {{ s.label }}
              </button>
            </div>
          </div>
          <div class="field">
            <label for="cp-desc">Pitch (optional)</label>
            <textarea
              id="cp-desc"
              v-model="pitch"
              class="input"
              rows="3"
              style="min-height: 0"
              placeholder="What’s the hook? Tone, schedule, house rules…"
            />
          </div>
          <label v-if="auth.can('can_upload_documents')" class="btn-dashed upload">
            <input type="file" accept="image/*" @change="onCover" />
            {{ cover ? `Cover: ${cover.name}` : 'Upload cover image' }}
          </label>
          <div class="invites">
            <label for="cp-invite" class="label">Invite players</label>
            <div class="row" style="gap: 8px; flex-wrap: nowrap">
              <input
                id="cp-invite"
                v-model="draft"
                class="input"
                placeholder="Email or username"
                autocapitalize="none"
                @keydown.enter.prevent="addInvite"
              />
              <button type="button" class="btn btn--ghost" @click="addInvite">Add</button>
            </div>
            <div v-if="invitees.length" class="chips">
              <span v-for="(who, i) in invitees" :key="who" class="invitee">
                {{ who }}
                <button type="button" :aria-label="`Remove ${who}`" @click="invitees.splice(i, 1)">
                  ×
                </button>
              </span>
            </div>
            <button
              type="button"
              class="btn btn--quiet btn--sm"
              style="align-self: flex-start"
              :aria-pressed="copyLink"
              @click="copyLink = !copyLink"
            >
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
                <path
                  d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"
                />
              </svg>
              {{ copyLink ? 'Invite link will be copied on create' : 'Copy invite link' }}
            </button>
          </div>
          <button type="submit" class="btn btn--block" style="min-height: 48px">
            {{ creating ? 'Creating…' : 'Create campaign & send invites' }}
          </button>
        </fieldset>
      </form>
    </div>
  </UiDialog>
</template>

<style scoped lang="scss">
.create__form {
  margin: 0;
  padding: 0;
  border: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 16px;

  &.is-blocked {
    opacity: 0.45;
  }

  .label,
  label:not(.upload) {
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--panel-muted);
  }
}

.systems {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;

  button {
    min-height: 44px;
    border-radius: min(var(--radius-control), 8px);
    font-weight: 600;
    font-size: 13px;
    background: var(--panel-field);
    color: var(--panel-soft);
    border: 1px solid var(--panel-line);

    &[aria-checked='true'] {
      background: var(--accent-tint);
      color: var(--panel-text);
      border: 1.5px solid var(--accent);
    }
  }
}

.upload {
  position: relative;
  justify-content: center;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;

  input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
  }

  &:focus-within {
    outline: 2px solid var(--accent-text);
    outline-offset: 3px;
  }
}

.invites {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 16px;
  border-top: 1px solid var(--panel-line);
}

.invitee {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 4px 0 12px;
  border-radius: 999px;
  background: var(--panel-track);
  border: 1px solid var(--panel-line);
  font-size: 13px;

  button {
    width: 32px;
    height: 32px;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--panel-muted);
    font-size: 16px;
  }
}
</style>
