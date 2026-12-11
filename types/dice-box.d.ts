// @3d-dice/dice-box-threejs ships no types; this covers the parts the dice tray uses.
declare module '@3d-dice/dice-box-threejs' {
  interface DiceMesh {
    position: { clone(): { project(camera: unknown): { x: number; y: number } } }
    material: DiceMaterial | DiceMaterial[]
  }
  interface DiceMaterial {
    transparent: boolean
    opacity: number
  }
  export default class DiceBox {
    constructor(selector: string, config?: Record<string, unknown>)
    diceList: DiceMesh[]
    /** The element the canvas sits in; its size sets the table's on `setDimensions`. */
    container: HTMLElement
    /** Makes each die; its colour set is the one applied when the die is made. */
    DiceFactory: {
      create(type: string): DiceMesh | null
      applyColorSet(colorset: unknown): void
    }
    DiceColors: { makeColorSet(colorset: Record<string, unknown>): Promise<unknown> }
    /** The player's colour set, as the library made it. */
    colorData: unknown
    /** The cannon-es world; `step` advances the physics by one fixed step. */
    world: { step(dt: number): void }
    /** 'simulate' while finding where the dice land, 'throw' while it plays on screen. */
    animstate: string
    camera: unknown
    scene: unknown
    renderer: { domElement: HTMLCanvasElement; render(scene: unknown, camera: unknown): void }
    initialize(): Promise<void>
    /** "2d20+1d6@17,5,3" throws dice that land on the listed values, in order. */
    roll(notation: string): Promise<unknown>
    /** Throws more dice onto the table, keeping the ones already there. */
    add(notation: string): Promise<unknown>
    clearDice(): void
    updateConfig(config: Record<string, unknown>): Promise<void>
    setDimensions(dimensions?: { x: number; y: number }): void
  }
}
