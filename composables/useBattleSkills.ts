/**
 * The battle board's skill checks modal (`BattleSkillDialog`), opened from the dice roller's
 * Skills button. The dialog is mounted once under HeroScope while the viewer plays a hero with
 * the board's editor (Nimble, 5e) and marks itself `available`, so the roller shows the button
 * only then, wherever it is (the desktop Dice bar, the tablet and phone dice popovers).
 */
export function useBattleSkills() {
  const state = useState('battle-skills', () => ({ available: false, open: false }))
  return {
    available: computed(() => state.value.available),
    open: computed({
      get: () => state.value.open,
      set: (v: boolean) => (state.value = { ...state.value, open: v }),
    }),
    setAvailable: (v: boolean) =>
      (state.value = { available: v, open: v ? state.value.open : false }),
  }
}
