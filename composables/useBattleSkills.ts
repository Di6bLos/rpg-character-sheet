const OPEN_KEY = 'lantern-battle-skills-open'

function readOpen(): boolean {
  try {
    return localStorage.getItem(OPEN_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * The skill checks the dice roller lists in its Skills dropdown (`BattleSkillList`). HeroScope
 * (and the solo screen) mark them `available` while the viewer plays a hero with the board's
 * editor (every system), so the roller shows the dropdown only then, wherever it is (the
 * desktop Dice bar, the tablet and phone dice popovers, the phone's Dice tab). `open` stays as
 * the player left it across rolls, shared by every roller and remembered per browser.
 */
export function useBattleSkills() {
  const state = useState('battle-skills', () => ({ available: false, open: readOpen() }))
  return {
    available: computed(() => state.value.available),
    open: computed({
      get: () => state.value.open,
      set: (v: boolean) => {
        state.value = { ...state.value, open: v }
        try {
          if (v) localStorage.setItem(OPEN_KEY, '1')
          else localStorage.removeItem(OPEN_KEY)
        } catch {
          return
        }
      },
    }),
    setAvailable: (v: boolean) => (state.value = { ...state.value, available: v }),
  }
}
