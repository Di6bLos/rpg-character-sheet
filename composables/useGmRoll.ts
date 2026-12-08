/**
 * The GM's last monster roll from a stat block's Roll button (`StatBlockEntries`), shown in the
 * Encounter panel's result banner the way the player's result shows under their actions, and
 * sent to the GM's own battle log as a note only they see (never to the party). It is kept
 * across layout changes; `scope` (the Battle view, per campaign) drops another campaign's roll.
 */
export function useGmRoll() {
  const state = useState('battle-gm-roll', () => ({ text: '', seq: 0, campaign: '' }))
  return {
    text: computed(() => state.value.text),
    seq: computed(() => state.value.seq),
    set: (text: string) => (state.value = { ...state.value, text, seq: state.value.seq + 1 }),
    clear: () => (state.value = { ...state.value, text: '', seq: state.value.seq + 1 }),
    scope: (campaign: string) => {
      if (state.value.campaign === campaign) return
      state.value = { text: '', seq: state.value.seq + 1, campaign }
    },
  }
}
