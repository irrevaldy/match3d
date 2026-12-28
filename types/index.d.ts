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
  /** Full-length trousers in the shorts colour (staff and officials off the pitch). */
  trousers?: boolean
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
  /** The rig's bones by name, dots dropped (e.g. 'DEF-handR'): attach props here. */
  bones: Record<string, THREE.Bone>
}

/** A held pose over the idle clip: seated, kneeling, crouching, or arms folded. */
export type HumanPose = 'stand' | 'sit' | 'kneel' | 'crouch' | 'arms'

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
 * @param state.backwards runs the steps in reverse, for a body backing off
 * @param state.pose a held pose (sitting on a bench, kneeling…); default standing
 * @param state.flag 0-1: right arm raised, as an assistant referee flags
 */
export function animateHumanPlayer(
  player: HumanPlayer,
  state: { speed: number; action?: HumanAction; celebrate?: number; pose?: HumanPose; flag?: number; backwards?: boolean },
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
/** A pitchside sponsor board. Brands in DEFAULT_SPONSORS are invented. */
export interface Sponsor {
  name: string
  /** Background and text colours, as CSS colours. */
  bg: string
  fg: string
  accent?: string
  layout?: 'center' | 'stripe' | 'badge' | 'split' | 'italic'
}

export const DEFAULT_SPONSORS: Sponsor[]

export interface PitchSceneOptions {
  /** A house sponsor added to the hoardings among the others. */
  adBoardText?: string
  /** The hoarding brands (a plain string keeps a default board's colours). */
  sponsors?: Array<Sponsor | string>
  /** Colours the home fans wear (shirt first). */
  homeColors?: string[]
  /** Colours of the away end. */
  awayColors?: string[]
  /** Seat colour of the stands. */
  seatColor?: string
  /** Seed for the crowd and the matchday people. */
  seed?: number
  /** The app draws the staff round the pitch itself, from `people`. */
  ownPeople?: boolean
  /** The app draws the supporters itself, from `seats`. */
  ownCrowd?: boolean
}

/** Somebody at the side of the pitch: on a bench, a coach, an official, a steward. */
export interface PitchsidePerson {
  x: number
  z: number
  /** The point they look at. */
  faceX: number
  faceZ: number
  pose: 'stand' | 'sit' | 'kneel' | 'crouch' | 'arms'
  shirt: string
  trousers: string
  seed: number
  look: { trousers?: boolean; longSleeves?: boolean }
}

/** A taken seat in the stands: where the feet are, and which way it looks (0 is +z). */
export interface Seat {
  x: number
  y: number
  z: number
  facing: number
  row: number
  away: boolean
  shirt: string
}

export interface PitchSceneHandle {
  scene: THREE.Scene
  /** The staff round the pitch, in the order the benches fill: home first. */
  people: PitchsidePerson[]
  /** The taken seats; empty unless `ownCrowd` was asked for. */
  seats: Seat[]
  /** Advance the crowd (sway, cheers); call once a frame with seconds elapsed. */
  update: (dtSeconds: number) => void
  /** Keep the floodlights' shadows sharp round this spot (the ball); call as it moves. */
  follow: (x: number, z: number) => void
  /** For a slow computer: one set of shadows, from a smaller map. */
  plainLight: () => void
  /** The ball strikes a net: `end` is +1 or -1, then height, place across and speed (m/s). */
  netHit: (end: 1 | -1, y: number, z: number, speed: number) => void
  /** The crowd jumps up: 1 for a goal, less for a near miss. Settles over a few seconds. */
  cheer: (strength?: number) => void
  /** Dress the pitchside people (dugouts, staff, photographers) in the rigged body. */
  useHumanModel: (model: HumanModel) => void
  /** Two lines on the big screen behind the east goal. */
  showScreen: (lines: [string, string?] | string[]) => void
  dispose: () => void
}

export function createPitchScene(options?: PitchSceneOptions): PitchSceneHandle
