<script setup lang="ts">
// Party chat with private threads to each member and unread badges. Game lines
// (kind 'action': rolls and casts from the battle board) show as a compact
// log row, not a speech bubble.
import type { Message, RosterEntry } from '~/types'
import { authorLabel } from '~/utils/roster'
import { plural, timeAgo } from '~/utils/format'

const props = defineProps<{ roster: RosterEntry[] }>()

const auth = useAuthStore()
const chat = useBoardChat()
const board = useCampaignBoardOptional()
/** The table's GMs, whose messages an assistant may not delete. */
const gmIds = computed(
  () => new Set(props.roster.filter((r) => r.role === 'gm').map((r) => r.user_id)),
)
/**
 * Your own messages; anyone's for the GM; for an assistant, the ones they can read except the
 * GM's (junk clean-up). Mirrors the `messages_delete` policy. The chat only lists messages
 * you can read, so that part needs no check here.
 */
function canRemove(m: Message) {
  if (m.sender_id === auth.userId || board?.isGm.value) return true
  return !!board?.canAssist.value && !gmIds.value.has(m.sender_id)
}
const draft = ref('')
const canMessage = computed(() => auth.can('can_send_messages'))
const showActions = computed({
  get: () => chat.showActions.value,
  set: (on: boolean) => chat.setShowActions(on),
})

const others = computed(() => props.roster.filter((r) => r.user_id !== auth.userId))

const tabs = computed(() => [
  { id: 'party', label: 'Party', entry: null as RosterEntry | null },
  ...others.value.map((r) => ({
    id: r.user_id,
    label:
      r.role === 'gm'
        ? `${r.display_name} (GM)`
        : (r.character_name?.split(' ')[0] ?? r.display_name),
    entry: r,
  })),
])

const current = computed(() => tabs.value.find((t) => t.id === chat.thread.value) ?? tabs.value[0]!)

// The member whose thread was open left the campaign: go back to the party,
// so Send doesn't keep targeting them.
watch(
  () => [chat.thread.value, tabs.value.length],
  () => {
    if (props.roster.length && !tabs.value.some((t) => t.id === chat.thread.value))
      chat.open('party')
  },
  { immediate: true },
)

const note = computed(() =>
  current.value.id === 'party'
    ? 'Everyone in the campaign sees these messages'
    : `Private · only you and ${current.value.entry?.character_name ?? current.value.entry?.display_name} see this`,
)

function entryOf(userId: string) {
  return props.roster.find((r) => r.user_id === userId)
}

function who(userId: string) {
  return authorLabel(props.roster, userId).primary
}

/** Older private messages could go to several people at once; name them all. */
function groupNote(m: Message): string | null {
  if (!m.recipient_ids || m.recipient_ids.length < 2) return null
  const names = m.recipient_ids
    .filter((id) => id !== m.sender_id)
    .map((id) => (id === auth.userId ? 'you' : who(id)))
  return `to ${names.join(', ')}`
}

/** A line only the sender sees (the GM's monster rolls): sent to themselves alone. */
function selfNote(m: Message): boolean {
  return m.recipient_ids?.length === 1 && m.recipient_ids[0] === m.sender_id
}

/** "Iriel · Cast Zap (cantrip)." → ['Iriel', 'Cast Zap (cantrip).'] */
function actionParts(body: string): [string, string] {
  const i = body.indexOf(' · ')
  return i > 0 ? [body.slice(0, i), body.slice(i + 3)] : ['', body]
}

async function send() {
  const text = draft.value
  // Keep anything typed while it was sending.
  if ((await chat.send(text)) && draft.value === text) draft.value = ''
}

onMounted(() => chat.setVisible(true))
onBeforeUnmount(() => chat.setVisible(false))
</script>

<template>
  <section class="panel chat" aria-labelledby="chat-h">
    <div class="chat__head">
      <div class="chat__title">
        <h2 id="chat-h">Messages</h2>
        <UiSwitch
          v-model="showActions"
          class="chat__toggle"
          label="Battle log"
          title="Show rolls and casts from the battle board"
        />
      </div>
      <div role="tablist" aria-label="Conversations" class="chat__tabs">
        <button
          v-for="t in tabs"
          :key="t.id"
          type="button"
          role="tab"
          :aria-selected="t.id === current.id"
          :aria-label="
            chat.unread(t.id)
              ? `${t.label}, ${plural(chat.unread(t.id), 'unread message')}`
              : t.label
          "
          @click="chat.open(t.id)"
        >
          <UiAvatar
            v-if="t.entry"
            :name="t.entry.character_name ?? t.entry.display_name"
            :portrait-path="t.entry.portrait_path"
            :class-slug="t.entry.summary?.classSlug ?? null"
            :size="26"
          />
          <span v-else class="chat__party" aria-hidden="true">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
            >
              <circle cx="9" cy="8" r="3" />
              <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
              <circle cx="17" cy="9" r="2.5" />
              <path d="M16 14.2c2.9.3 5 2.7 5 5.8" />
            </svg>
          </span>
          {{ t.label }}
          <span v-if="chat.unread(t.id)" class="chat__unread" aria-hidden="true">{{
            chat.unread(t.id)
          }}</span>
        </button>
      </div>
    </div>
    <div class="chat__note">
      <svg
        v-if="current.id !== 'party'"
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <rect x="5" y="11" width="14" height="9" rx="2" />
        <path d="M8 11V8a4 4 0 0 1 8 0v3" />
      </svg>
      {{ note }}
    </div>
    <ol role="log" :aria-label="`${current.label} messages`" class="chat__log">
      <template v-for="m in chat.inThread.value" :key="m.id">
        <li v-if="m.kind === 'action'" class="is-action">
          <svg
            class="chat__die"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <rect x="4" y="4" width="16" height="16" rx="3" />
            <circle cx="9" cy="9" r="1.2" fill="currentColor" stroke="none" />
            <circle cx="15" cy="15" r="1.2" fill="currentColor" stroke="none" />
            <circle cx="15" cy="9" r="1.2" fill="currentColor" stroke="none" />
            <circle cx="9" cy="15" r="1.2" fill="currentColor" stroke="none" />
          </svg>
          <p class="chat__action">
            <span class="sr-only">Game: </span>
            <b v-if="actionParts(m.body)[0]">{{ actionParts(m.body)[0] }}</b>
            {{ actionParts(m.body)[1] }}
            <span v-if="selfNote(m)" class="chat__only">Only you</span>
          </p>
          <time class="chat__action-time" :datetime="m.created_at">{{
            timeAgo(m.created_at)
          }}</time>
        </li>
        <li v-else :class="{ 'is-me': m.sender_id === auth.userId }">
          <UiAvatar
            v-if="m.sender_id !== auth.userId"
            :name="who(m.sender_id)"
            :portrait-path="entryOf(m.sender_id)?.portrait_path ?? null"
            :class-slug="entryOf(m.sender_id)?.summary?.classSlug ?? null"
            :size="30"
          />
          <div class="chat__msg">
            <span class="chat__meta"
              ><b>{{ m.sender_id === auth.userId ? 'You' : who(m.sender_id) }}</b>
              <template v-if="groupNote(m)"> {{ groupNote(m) }}</template> ·
              {{ timeAgo(m.created_at) }}</span
            >
            <span class="chat__bubble">{{ m.body }}</span>
          </div>
          <UiMenu
            v-if="canRemove(m)"
            v-slot="{ close }"
            :label="`More for the message from ${m.sender_id === auth.userId ? 'you' : who(m.sender_id)}`"
            class="chat__more"
          >
            <button
              type="button"
              role="menuitem"
              class="umenu__item"
              @click="(close(), chat.remove(m.id))"
            >
              Delete message
            </button>
          </UiMenu>
        </li>
      </template>
      <li v-if="!chat.inThread.value.length" class="chat__empty">No messages here yet.</li>
    </ol>
    <RestrictedNotice v-if="!canMessage" title="Messaging is turned off for your account" />
    <form v-else class="chat__form" aria-label="Send a message" @submit.prevent="send">
      <label for="chat-in" class="sr-only">Message {{ current.label }}</label>
      <input
        id="chat-in"
        v-model="draft"
        class="input"
        maxlength="4000"
        autocomplete="off"
        :placeholder="
          current.id === 'party' ? 'Message the party…' : `Message ${current.label} privately…`
        "
      />
      <button type="submit" class="btn" :disabled="chat.sending.value || !draft.trim()">
        Send
      </button>
    </form>
  </section>
</template>

<style scoped lang="scss">
.chat {
  padding: 0;
  height: 700px;
  max-height: 85vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.chat__head {
  padding: 14px 16px 0;
  display: flex;
  flex-direction: column;
  gap: 10px;

  h2 {
    margin: 0;
    font-family: var(--font-heading);
    font-size: 22px;
  }
}

.chat__title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

// A compact switch beside the heading.
.chat__toggle {
  min-height: 32px;
  gap: 8px;
  font-size: 12px;
  color: var(--page-muted);

  :deep(.switch__track) {
    width: 36px;
    height: 20px;
  }

  :deep(.switch__knob) {
    top: 3px;
    left: 3px;
    width: 14px;
    height: 14px;
  }

  :deep(.switch__track[aria-checked='true'] .switch__knob) {
    left: 19px;
  }

  // The label is part of the target, so the row is easy to hit on touch screens.
  @media (any-pointer: coarse) {
    min-height: 44px;
  }
}

.chat__tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--line);

  button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 38px;
    padding: 0 10px 0 6px;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: transparent;
    color: var(--page-soft);
    font-size: 14px;
    font-weight: 600;

    &[aria-selected='true'] {
      background: var(--accent);
      border-color: var(--accent);
      color: var(--on-accent);
    }
  }
}

.chat__party {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--inset);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--page-text);
}

.chat__unread {
  min-width: 20px;
  height: 20px;
  padding: 0 5px;
  box-sizing: border-box;
  border-radius: 999px;
  background: var(--accent);
  color: var(--on-accent);
  font-size: 11px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;

  [aria-selected='true'] & {
    background: var(--on-accent);
    color: var(--accent);
  }
}

.chat__note {
  padding: 10px 16px;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--page-muted);
}

.chat__log {
  list-style: none;
  margin: 0;
  padding: 4px 16px 16px;
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column-reverse;
  gap: 10px;

  li {
    display: flex;
    gap: 8px;
    align-items: flex-end;

    &.is-me {
      justify-content: flex-end;
    }
  }
}

.chat__more {
  align-self: center;
  opacity: 0.55;

  li:hover &,
  &:focus-within {
    opacity: 1;
  }
}

.chat__msg {
  max-width: 78%;
  display: flex;
  flex-direction: column;
  gap: 3px;

  .is-me & {
    align-items: flex-end;
  }
}

.chat__meta {
  font-size: 12px;
  color: var(--page-muted);
}

.chat__bubble {
  padding: 9px 12px;
  border-radius: 14px 14px 14px 4px;
  background: var(--inset);
  font-size: 15px;
  line-height: 1.45;
  white-space: pre-wrap;
  overflow-wrap: anywhere;

  .is-me & {
    border-radius: 14px 14px 4px 14px;
    background: var(--accent);
    color: var(--on-accent);
  }
}

// Game lines: a slim, full-width log row with an accent rule, so they read as
// the table's record rather than someone talking.
.chat__log li.is-action {
  align-items: baseline;
  gap: 8px;
  padding: 5px 10px;
  border-left: 2px solid var(--accent);
  border-radius: 0 6px 6px 0;
  background: color-mix(in srgb, var(--inset) 60%, transparent);
  color: var(--page-soft);
  font-size: 13px;
  line-height: 1.4;
}

// Runs of game lines sit closer together, as one block of log (the log is
// column-reverse, so the next item in the DOM is the one shown above).
.chat__log li.is-action + li.is-action {
  margin-bottom: -6px;
}

.chat__die {
  flex: none;
  align-self: center;
  color: var(--accent-text);
}

.chat__action {
  flex: 1;
  min-width: 0;
  margin: 0;
  overflow-wrap: anywhere;

  b {
    color: var(--page-text);
    font-weight: 700;
  }
}

.chat__only {
  margin-left: 6px;
  padding: 0 6px;
  border: 1px solid var(--line);
  border-radius: 999px;
  font-size: 11px;
  color: var(--page-muted);
  white-space: nowrap;
}

.chat__action-time {
  flex: none;
  font-size: 11px;
  color: var(--page-muted);
  white-space: nowrap;
}

.chat__empty {
  justify-content: center;
  color: var(--page-muted);
  font-size: 14px;
  padding: 24px 0;
}

.chat__form {
  display: flex;
  gap: 8px;
  padding: 12px 16px 16px;
  border-top: 1px solid var(--line);

  .input {
    flex: 1;
    min-width: 0;
  }
}
</style>
