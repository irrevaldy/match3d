import type * as THREE from 'three'

// ---------------------------------------------------------------- pitch constants
export const PITCH_LENGTH: number
export const PITCH_WIDTH: number
export const PITCH_HALF_LENGTH: number
export const PITCH_HALF_WIDTH: number

export const GOAL_WIDTH: number
export const GOAL_HEIGHT: number
export const GOAL_DEPTH: number
export const GOAL_POST_RADIUS: number

export const CENTER_CIRCLE_RADIUS: number

// ---------------------------------------------------------------- players
export interface PlayerMesh {
  group: THREE.Group
  hipPivots: THREE.Group[]
  kneePivots: THREE.Group[]
  armPivots: THREE.Group[]
  torso: THREE.Mesh
  /** Height the mesh sits at when it isn't bobbing, set by the driver each frame. */
  groundY: number
  animPhase: number
  /** Phase for the goal celebration (arm pumps and jumps). */
  celebratePhase: number
}

export interface PlayerMeshOptions {
  /** Legacy team id used when no explicit shirt colour is supplied. */
  team?: 'A' | 'B'
  shirtColor?: number | string
  shortsColor?: number | string
  /** 'GK' selects the keeper shirt; anything else is treated as an outfield player. */
  role?: string
  /** Stable appearance seed; omit for random appearance. */
  seed?: number
}

export function createPlayerMesh(options?: PlayerMeshOptions): PlayerMesh

export function animatePlayerMesh(
  mesh: PlayerMesh,
  speed: number,
  dtSeconds: number,
  celebrate?: number,
): void

export function createControlledRing(): THREE.Mesh

// ---------------------------------------------------------------- rigged humans
/** The shared human body (assets/player.glb), loaded once per URL. */
export interface HumanModel {
  scene: THREE.Group
  clips: Map<string, THREE.AnimationClip>
  faceZ: number
}

export interface HumanPlayerOptions {
  shirtColor?: number | string
  shortsColor?: number | string
  /** Defaults to the shirt colour. */
  socksColor?: number | string
  sleeveColor?: number | string
  bootColor?: number | string
  skinTone?: number | string
  hairColor?: number | string
  hairStyle?: 'shaved' | 'buzz' | 'short' | 'long'
  longSleeves?: boolean
  /** 'GK' gives long sleeves and gloves (and a keeper shirt when no colour is given). */
  role?: string
  /** Shirt number (0-99) printed on the back; omit for a plain back. */
  number?: number
  /** Stable appearance seed: skin, hair, beard, boots and build. */
  seed?: number
}

export interface HumanPlayer {
  /** Add this to the scene; position and rotate it (forward is +z). */
  group: THREE.Group
  body: THREE.Object3D
  mixer: THREE.AnimationMixer
  keeper: boolean
}

/** One-off moves layered over running: strikes, headers, dives, catches and falls. */
export type HumanAction =
  | 'none'
  | 'kick'
  | 'header'
  | 'diveLeft'
  | 'diveRight'
  | 'catch'
  | 'fall'
  | 'slide'

export function loadHumanModel(url: string): Promise<HumanModel>

export function createHumanPlayer(model: HumanModel, options?: HumanPlayerOptions): HumanPlayer

/**
 * @param state.speed metres per second over the ground (blends idle, walk, jog and sprint)
 * @param state.action a one-off move; it starts on the frame the value changes
 * @param state.celebrate 0-1: arms up, fists pumping
 */
export function animateHumanPlayer(
  player: HumanPlayer,
  state: { speed: number; action?: HumanAction; celebrate?: number },
  dtSeconds: number,
): void

export function disposeHumanPlayer(player: HumanPlayer): void

// ---------------------------------------------------------------- ball
export const VISUAL_BALL_RADIUS: number

export function createBallMesh(): THREE.Mesh

// ---------------------------------------------------------------- camera
export class CameraRig {
  constructor(camera: THREE.PerspectiveCamera)
  /** Kick the transient push-in, used on goals. */
  boost(): void
  /** Backwards-compatible alias for boost(). */
  pulse(): void
  /**
   * @param ballX ball position along the length axis
   * @param ballZ ball position along the width axis
   * @param spread metres from the ball to the outer edge of the play
   * @param dtMs elapsed milliseconds
   */
  update(ballX: number, ballZ: number, spread: number, dtMs: number): void
}

// ---------------------------------------------------------------- stadium
export interface PitchSceneOptions {
  /** Sponsor text painted on the hoardings. */
  adBoardText?: string
}

export interface PitchSceneHandle {
  scene: THREE.Scene
  dispose: () => void
}

export function createPitchScene(options?: PitchSceneOptions): PitchSceneHandle
