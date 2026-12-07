/**
 * The battle board's skill checks modal (`BattleSkillDialog`), opened from the dice roller's
 * Skills button. The dialog is mounted once under HeroScope while the viewer plays a hero with
 * the board's editor (Nimble, 5e) and marks itself `available`, so the roller shows the button
 * only then, wherever it is (the desktop Dice bar, the tablet and phone dice popovers).
 * `odds` is the modal's Advantage / Disadvantage (signed, −2 = 2× advantage), which the roller
 * hands over as it opens it.
 */
export function useBattleSkills() {
  const state = useState('battle-skills', () => ({ available: false, open: false, odds: 0 }))
  return {
    available: computed(() => state.value.available),
    open: computed({
      get: () => state.value.open,
      set: (v: boolean) => (state.value = { ...state.value, open: v }),
    }),
    odds: computed({
      get: () => state.value.odds,
      set: (v: number) => (state.value = { ...state.value, odds: v }),
    }),
    setAvailable: (v: boolean) =>
      (state.value = { ...state.value, available: v, open: v ? state.value.open : false }),
  }
}
