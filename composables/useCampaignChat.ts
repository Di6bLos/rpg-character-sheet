import type { InjectionKey } from 'vue'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from '~/lib/supabase'
import type { Message, MessageKind } from '~/types'
import { threadsOf, type ThreadId } from '~/utils/chat'

export type { ThreadId }

/** Per user, so two people sharing a browser keep their own read positions. */
function readKey(userId: string, campaignId: string, thread: ThreadId) {
  return `lantern:chat-read:${userId}:${campaignId}:${thread}`
}

function actionsKey(userId: string) {
  return `lantern:chat-show-actions:${userId}`
}

/** When this user last read a thread on the board (ISO time, '' if never). The dashboard reads it too. */
export function chatReadAt(userId: string, campaignId: string, thread: ThreadId): string {
  try {
    return localStorage.getItem(readKey(userId, campaignId, thread)) ?? ''
  } catch {
    return ''
  }
}

/** Party chat and private threads for one campaign, live, with unread counts per thread. */
export function useCampaignChat(campaignId: Ref<string>) {
  const auth = useAuthStore()
  const snackbar = useSnackbarStore()
  const messages = ref<Message[]>([])
  const thread = ref<ThreadId>('party')
  const lastRead = ref<Record<ThreadId, string>>({})
  const sending = ref(false)
  /** True while the chat panel is on screen; messages only count as read then. */
  const visible = ref(false)
  let channel: RealtimeChannel | null = null

  const me = computed(() => auth.userId ?? '')

  /** Game lines (rolls and casts from the battle board): hidden unless the viewer turns them on. */
  const showActions = ref(false)
  watch(
    me,
    (id) => {
      try {
        showActions.value = !!id && localStorage.getItem(actionsKey(id)) === '1'
      } catch {
        showActions.value = false
      }
    },
    { immediate: true },
  )

  function setShowActions(on: boolean) {
    showActions.value = on
    try {
      localStorage.setItem(actionsKey(me.value), on ? '1' : '0')
    } catch {
      // Not remembered; fine.
    }
  }

  /** Messages this viewer sees in the chat: game lines only when turned on. */
  const shown = computed(() =>
    showActions.value ? messages.value : messages.value.filter((m) => m.kind !== 'action'),
  )

  async function load() {
    const { data, error } = await supabase
      .from('messages')
      .select('*')
      .eq('campaign_id', campaignId.value)
      .order('created_at', { ascending: false })
      .limit(300)
    if (error) return snackbar.error(error, 'Could not load messages')
    messages.value = (data ?? []) as Message[]
  }

  function subscribe() {
    if (channel) void supabase.removeChannel(channel)
    channel = supabase
      .channel(`chat-${campaignId.value}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `campaign_id=eq.${campaignId.value}`,
        },
        (payload) => {
          const row = payload.new as Message
          if (!messages.value.some((m) => m.id === row.id)) messages.value.unshift(row)
          if (visible.value && threadsOf(row, me.value).includes(thread.value))
            markRead(thread.value)
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'messages',
          filter: `campaign_id=eq.${campaignId.value}`,
        },
        (payload) => {
          const id = (payload.old as { id?: string }).id
          messages.value = messages.value.filter((m) => m.id !== id)
        },
      )
      .subscribe()
  }

  /** Newest first, like the design's column-reverse log. */
  const inThread = computed(() =>
    shown.value.filter((m) => threadsOf(m, me.value).includes(thread.value)),
  )

  function unread(t: ThreadId): number {
    const since = lastRead.value[t] ?? chatReadAt(me.value, campaignId.value, t)
    return shown.value.filter(
      (m) => m.sender_id !== me.value && threadsOf(m, me.value).includes(t) && m.created_at > since,
    ).length
  }

  const totalUnread = computed(() => {
    const ids = new Set<ThreadId>()
    for (const m of shown.value) for (const t of threadsOf(m, me.value)) ids.add(t)
    return [...ids].reduce((n, t) => n + unread(t), 0)
  })

  function markRead(t: ThreadId) {
    const newest = messages.value.find((m) => threadsOf(m, me.value).includes(t))?.created_at
    const stamp = newest && newest > new Date().toISOString() ? newest : new Date().toISOString()
    lastRead.value = { ...lastRead.value, [t]: stamp }
    try {
      localStorage.setItem(readKey(me.value, campaignId.value, t), stamp)
    } catch {
      // Private window: unread counts just reset next visit.
    }
  }

  function open(t: ThreadId) {
    thread.value = t
    markRead(t)
  }

  /**
   * Sends to the open thread, or to `to` (e.g. 'party') without switching threads.
   * `kind: 'action'` marks a game-generated line, which the chat shows as a log entry.
   */
  async function send(
    body: string,
    to: ThreadId = thread.value,
    kind: MessageKind = 'chat',
  ): Promise<boolean> {
    const text = body.trim()
    if (!text) return false
    sending.value = true
    try {
      const { data, error } = await supabase
        .from('messages')
        .insert({
          campaign_id: campaignId.value,
          body: text,
          recipient_ids: to === 'party' ? null : [to],
          kind,
        })
        .select()
        .single()
      if (error) throw error
      const row = data as Message
      if (!messages.value.some((m) => m.id === row.id)) messages.value.unshift(row)
      markRead(to)
      return true
    } catch (err) {
      snackbar.error(err, 'Could not send the message')
      return false
    } finally {
      sending.value = false
    }
  }

  /** Deletes a message: your own, or anyone's for the GM and assistants (`messages_delete`). */
  async function remove(id: string): Promise<boolean> {
    const { error } = await supabase.from('messages').delete().eq('id', id)
    if (error) {
      snackbar.error(error, 'Could not delete the message')
      return false
    }
    messages.value = messages.value.filter((m) => m.id !== id)
    return true
  }

  async function init() {
    lastRead.value = {}
    await load()
    subscribe()
    if (visible.value) markRead(thread.value)
  }

  const notifications = useNotificationsStore()
  /** The chat panel calls this as it mounts and unmounts (and as it scrolls in or out of view). */
  function setVisible(on: boolean) {
    visible.value = on
    notifications.setChatOnScreen(campaignId.value, on)
    if (on) markRead(thread.value)
  }

  onMounted(init)
  watch([campaignId, me], init)
  watch(campaignId, (now, before) => {
    if (!visible.value) return
    notifications.setChatOnScreen(before, false)
    notifications.setChatOnScreen(now, true)
  })
  onBeforeUnmount(() => {
    notifications.setChatOnScreen(campaignId.value, false)
    if (channel) void supabase.removeChannel(channel)
  })

  return {
    messages,
    thread,
    inThread,
    sending,
    showActions,
    setShowActions,
    unread,
    totalUnread,
    open,
    send,
    remove,
    markRead,
    setVisible,
  }
}

export type CampaignChat = ReturnType<typeof useCampaignChat>
const CHAT_KEY: InjectionKey<CampaignChat> = Symbol('campaign-chat')

/** The board parent page owns the chat, so it and its unread counts live across tab changes. */
export function provideCampaignChat(campaignId: Ref<string>): CampaignChat {
  const chat = useCampaignChat(campaignId)
  provide(CHAT_KEY, chat)
  return chat
}

/**
 * The solo battle screen's chat: there is no party, so what the board would post (rolls, casts,
 * undos) goes nowhere; the result bar still shows it.
 */
export function provideNoChat(): void {
  const none = { send: async () => true } as unknown as CampaignChat
  provide(CHAT_KEY, none)
}

export function useBoardChat(): CampaignChat {
  const chat = inject(CHAT_KEY)
  if (!chat) throw new Error('useBoardChat() must be used inside a campaign board page')
  return chat
}
