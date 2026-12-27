import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { PITCH_HALF_LENGTH, PITCH_HALF_WIDTH } from './constants.js'
import { createPlayerMesh } from './playerMesh.js'
import { animateHumanPlayer, createHumanPlayer, disposeHumanPlayer } from './humanPlayer.js'
import { DEFAULT_SPONSORS, buildHoardingRun } from './sponsors.js'

// A football-only ground: grass from the touchline to the stands, four roofed
// stands with closed corners, a seated crowd of real figures, and the matchday
// people round the pitch (dugouts and coaches, the fourth official, the VAR
// review monitor, ball boys, photographers and stewards).
//
// Distances follow a modern ground: hoardings 3 m off the lines, stands 6.5 m
// behind the touchlines and 8.5 m behind the goal lines. The main stand (+z,
// where the broadcast camera sits) rakes low enough that the camera's path,
// 16-23 m up and up to 23 m behind the touchline, always clears the crowd.

export const SIDE_RUNOFF = 6.5
export const END_RUNOFF = 8.5
export const HOARDING_MARGIN = 3
const HOARDING_HEIGHT = 0.95
const ROW_DEPTH = 0.8
const ROW_RISE = 0.44
const FRONT_WALL = 1.3
const SEAT_PITCH = 0.56
const MOW_STRIPE = 105 / 20

const SIDE_FRONT = PITCH_HALF_WIDTH + SIDE_RUNOFF
const END_FRONT = PITCH_HALF_LENGTH + END_RUNOFF
const END_ROWS = 22
const END_OUTER = END_FRONT + END_ROWS * ROW_DEPTH + 0.4

/** id, direction away from the pitch, rows, roof height. Side stands run past the corners. */
const STANDS = [
  { id: 'main', outward: [0, 1], front: SIDE_FRONT, rows: 30, roof: 27, length: END_OUTER * 2 },
  { id: 'opposite', outward: [0, -1], front: SIDE_FRONT, rows: 26, roof: 21, length: END_OUTER * 2 },
  { id: 'east', outward: [1, 0], front: END_FRONT, rows: END_ROWS, roof: 19, length: SIDE_FRONT * 2 },
  { id: 'west', outward: [-1, 0], front: END_FRONT, rows: END_ROWS, roof: 19, length: SIDE_FRONT * 2 },
]

const SKIN = ['#f1c7a5', '#e0ac85', '#c68a62', '#9b6544', '#6e4630', '#4a2f22', '#f5d6bd', '#d29b77']
const CASUAL = ['#1d2433', '#2b2b2b', '#4a4f57', '#e9e9e9', '#3b5378', '#6b2730', '#2f4f3a', '#c9c2b4']
const TROUSERS = ['#1b1f2a', '#23262d', '#2f3a52', '#3a3a3a', '#4b5568']

/**
 * @param {THREE.Scene} scene
 * @param {object} options
 * @param {string[]} [options.homeColors] the home club's shirt colours (fans wear them)
 * @param {string[]} [options.awayColors] the visitors' colours (the away end)
 * @param {string} [options.seatColor]
 * @param {Array<import('./sponsors.js').Sponsor | string>} [options.sponsors]
 * @param {string} [options.adBoardText] a house sponsor added to the boards
 * @param {boolean} [options.ownPeople] the app draws the staff itself, from `people`
 * @param {boolean} [options.ownCrowd] the app draws the supporters itself, from `crowd.seats`
 */
export function buildStadium(scene, options = {}) {
  const disposables = []
  const keep = (item) => {
    disposables.push(item)
    return item
  }
  const random = mulberry32(options.seed ?? 20260801)
  const homeColors = (options.homeColors?.length ? options.homeColors : ['#c8102e', '#ffffff']).filter(Boolean)
  const awayColors = (options.awayColors?.length ? options.awayColors : ['#1d4ed8', '#ffffff']).filter(Boolean)

  addGround(scene, keep)
  const standFrames = STANDS.map((stand) => addStand(scene, stand, options.seatColor ?? '#22304a', keep))
  const crowd = addCrowd(scene, standFrames, { random, homeColors, awayColors, keep, own: options.ownCrowd })
  addCorners(scene, keep)
  addFloodlights(scene, keep)
  addHoardings(scene, options, keep)
  addTunnel(scene, homeColors[0], keep)
  const people = addMatchdayPeople(scene, { random, homeColors, awayColors, keep, own: options.ownPeople })
  const screen = addBigScreen(scene, keep)

  let peopleClock = 0
  return {
    crowd,
    screen,
    people,
    /** Swap every matchday figure for the rigged body, in the same place and pose. */
    useHumanModel(model) {
      if (options.ownPeople) return
      for (const spec of people) {
        if (spec.human) continue
        const human = createHumanPlayer(model, {
          shirtColor: spec.shirt,
          shortsColor: spec.trousers,
          socksColor: spec.trousers,
          seed: spec.seed,
          ...spec.look,
        })
        human.group.position.set(spec.x, 0, spec.z)
        human.group.lookAt(spec.faceX, 0, spec.faceZ)
        // Off the pitch they cast no shadow: the shadow pass is per skinned body.
        human.group.traverse((node) => {
          node.castShadow = false
        })
        scene.remove(spec.mesh.group)
        scene.add(human.group)
        spec.human = human
      }
    },
    update(dt) {
      // They hold still poses, so ~12 updates a second is plenty, spread over frames.
      peopleClock += dt
      for (const [index, spec] of people.entries()) {
        if (!spec.human) continue
        // By how long it has been, not by the clock's own beat: at some frame rates
        // that beat never came round and a person kept their arms stretched out.
        if (spec.last === undefined) spec.last = -0.08 - index * 0.013
        if (peopleClock - spec.last < 0.08) continue
        animateHumanPlayer(spec.human, { speed: 0, pose: spec.pose }, Math.min(0.12, peopleClock - spec.last))
        spec.last = peopleClock
      }
    },
    dispose() {
      for (const spec of people) if (spec.human) disposeHumanPlayer(spec.human)
      for (const item of disposables) item.dispose?.()
    },
  }
}

/* ------------------------------------------------------------------ ground */

function addGround(scene, keep) {
  // Hard standing behind the stands, mostly out of sight.
  const outer = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(500, 500)),
    keep(new THREE.MeshStandardMaterial({ color: 0x1d2126, roughness: 1 })),
  )
  outer.rotation.x = -Math.PI / 2
  outer.position.y = -0.04
  scene.add(outer)

  // Grass run-off from the lines to the stands, mown in the pitch's stripes.
  const width = END_FRONT * 2
  const depth = SIDE_FRONT * 2
  const canvas = document.createElement('canvas')
  canvas.width = 2
  canvas.height = 1
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#2b7f37'
  ctx.fillRect(0, 0, 1, 1)
  ctx.fillStyle = '#277432'
  ctx.fillRect(1, 0, 1, 1)
  const texture = keep(new THREE.CanvasTexture(canvas))
  texture.colorSpace = THREE.SRGBColorSpace
  texture.magFilter = THREE.NearestFilter
  texture.wrapS = THREE.RepeatWrapping
  texture.repeat.set(width / (MOW_STRIPE * 2), 1)
  // Line the stripes up with the pitch's, which start at its left goal line.
  texture.offset.x = ((-END_FRONT + PITCH_HALF_LENGTH) / (MOW_STRIPE * 2)) % 1
  const runoff = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(width, depth)),
    keep(new THREE.MeshStandardMaterial({ map: texture, roughness: 0.95 })),
  )
  runoff.rotation.x = -Math.PI / 2
  runoff.position.y = -0.015
  runoff.receiveShadow = true
  scene.add(runoff)
}

/* ------------------------------------------------------------------ stands */

/** A stand's frame: local x away from the pitch, y up, z along the stand. */
function standFrame(stand) {
  const [ox, oz] = stand.outward
  const frame = new THREE.Object3D()
  frame.position.set(ox * stand.front, 0, oz * stand.front)
  frame.rotation.y = Math.atan2(-oz, ox)
  frame.updateMatrixWorld(true)
  return frame
}

function rowHeight(row) {
  return FRONT_WALL + row * ROW_RISE
}

function addStand(scene, stand, seatColor, keep) {
  const frame = standFrame(stand)
  scene.add(frame)
  const depth = stand.rows * ROW_DEPTH
  const top = rowHeight(stand.rows - 1)

  // The terrace: a stepped profile extruded along the stand.
  const shape = new THREE.Shape()
  shape.moveTo(0, 0)
  shape.lineTo(0, FRONT_WALL)
  for (let row = 0; row < stand.rows; row += 1) {
    shape.lineTo((row + 1) * ROW_DEPTH, rowHeight(row))
    if (row < stand.rows - 1) shape.lineTo((row + 1) * ROW_DEPTH, rowHeight(row + 1))
  }
  shape.lineTo(depth, stand.roof)
  shape.lineTo(depth + 0.5, stand.roof)
  shape.lineTo(depth + 0.5, 0)
  shape.closePath()
  const terraceGeo = keep(new THREE.ExtrudeGeometry(shape, { depth: stand.length, bevelEnabled: false, steps: 1 }))
  terraceGeo.translate(0, 0, -stand.length / 2)
  const terrace = new THREE.Mesh(terraceGeo, keep(new THREE.MeshStandardMaterial({ color: seatColor, roughness: 0.85 })))
  terrace.receiveShadow = true
  frame.add(terrace)

  // Front wall: concrete with a white coping.
  const wall = new THREE.Mesh(
    keep(new THREE.BoxGeometry(0.3, FRONT_WALL, stand.length)),
    keep(new THREE.MeshStandardMaterial({ color: 0x2c3038, roughness: 0.9 })),
  )
  wall.position.set(-0.15, FRONT_WALL / 2, 0)
  frame.add(wall)
  const coping = new THREE.Mesh(
    keep(new THREE.BoxGeometry(0.34, 0.08, stand.length)),
    keep(new THREE.MeshStandardMaterial({ color: 0xd8d8d8, roughness: 0.6 })),
  )
  coping.position.set(-0.15, FRONT_WALL + 0.04, 0)
  frame.add(coping)

  // Cantilever roof over the seats, with a fascia and a lit strip under its edge.
  const roofFront = 2.2
  const roofDepth = depth + 0.5 - roofFront
  const roofMat = keep(new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.55, metalness: 0.4 }))
  const roof = new THREE.Mesh(keep(new THREE.BoxGeometry(roofDepth, 0.5, stand.length)), roofMat)
  roof.position.set(roofFront + roofDepth / 2, stand.roof + 0.25, 0)
  frame.add(roof)
  const fascia = new THREE.Mesh(
    keep(new THREE.BoxGeometry(0.3, 1.6, stand.length)),
    keep(new THREE.MeshStandardMaterial({ color: 0x1a1f27, roughness: 0.6 })),
  )
  fascia.position.set(roofFront, stand.roof - 0.3, 0)
  frame.add(fascia)
  const strip = new THREE.Mesh(
    keep(new THREE.BoxGeometry(0.2, 0.12, stand.length)),
    keep(new THREE.MeshStandardMaterial({ color: 0xfff4d6, emissive: 0xfff4d6, emissiveIntensity: 1.6 })),
  )
  strip.position.set(roofFront + 0.4, stand.roof - 1.15, 0)
  frame.add(strip)

  // Supports at the back, every 18 m.
  const columnMat = keep(new THREE.MeshStandardMaterial({ color: 0x5a636e, roughness: 0.6, metalness: 0.3 }))
  const columnGeo = keep(new THREE.BoxGeometry(0.5, stand.roof - top, 0.5))
  for (let along = -stand.length / 2 + 6; along < stand.length / 2; along += 18) {
    const column = new THREE.Mesh(columnGeo, columnMat)
    column.position.set(depth - 0.2, top + (stand.roof - top) / 2, along)
    frame.add(column)
  }

  // Vomitories (stairway exits) break up the rows every 24 m.
  const vomGeo = keep(new THREE.BoxGeometry(ROW_DEPTH * 3, 2.1, 2.2))
  const vomMat = keep(new THREE.MeshStandardMaterial({ color: 0x0c0e12, roughness: 1 }))
  const exits = []
  for (let along = -stand.length / 2 + 14; along < stand.length / 2 - 8; along += 24) {
    const row = Math.floor(stand.rows * 0.45)
    const exit = new THREE.Mesh(vomGeo, vomMat)
    exit.position.set(row * ROW_DEPTH + ROW_DEPTH * 1.5, rowHeight(row) + 0.6, along)
    frame.add(exit)
    exits.push({ along, row })
  }

  return { stand, frame, exits }
}

/* ------------------------------------------------------------------- crowd */

/**
 * Every seat gets a seated spectator (some are left empty), all one instanced
 * mesh: a head with hair, a shirt with arms and hands in the lap, trousers and
 * shoes. Each has their own shirt, skin, hair and trouser colours. A vertex
 * shader sways them, and when the crowd is excited they get up and throw their
 * arms in the air.
 */
function addCrowd(scene, standFrames, { random, homeColors, awayColors, keep, own }) {
  const seats = []
  for (const { stand, frame, exits } of standFrames) {
    const perRow = Math.floor(stand.length / SEAT_PITCH)
    for (let row = 0; row < stand.rows; row += 1) {
      for (let s = 0; s < perRow; s += 1) {
        const along = -stand.length / 2 + (s + 0.5) * SEAT_PITCH
        // Gangways, exits and the odd empty seat.
        if (Math.abs(((along + stand.length / 2) % 24) - 12) < 0.7) continue
        if (exits.some((exit) => Math.abs(exit.along - along) < 1.4 && row >= exit.row - 1 && row <= exit.row + 3)) continue
        if (random() < 0.07) continue
        // The away end: one end stand's left-hand half.
        const away = stand.id === 'west' && along < 0
        seats.push({ frame, row, along, away })
      }
    }
  }

  if (own) {
    // Where everybody sits, which way they look, and what they wear.
    const spot = new THREE.Vector3()
    const ahead = new THREE.Vector3()
    const choose = (list) => list[Math.floor(random() * list.length)]
    const places = seats.map((seat) => {
      spot.set(seat.row * ROW_DEPTH + ROW_DEPTH * 0.62, rowHeight(seat.row), seat.along + (random() - 0.5) * 0.06).applyMatrix4(seat.frame.matrixWorld)
      ahead.set(-1, 0, 0).transformDirection(seat.frame.matrixWorld)
      const colours = seat.away ? awayColors : homeColors
      const roll = random()
      return { x: spot.x, y: spot.y, z: spot.z, facing: Math.atan2(ahead.x, ahead.z), row: seat.row, away: seat.away, shirt: roll < 0.62 ? colours[roll < 0.45 ? 0 : 1 % colours.length] : choose(CASUAL) }
    })
    return { count: places.length, seats: places, update() {}, cheer() {} }
  }

  // Level of detail: the front rows get the full figure, the rest (small on
  // screen from every camera) a lighter one with the same shape and colours.
  const uniforms = { uTime: { value: 0 }, uExcite: { value: 0 } }
  const material = keep(crowdMaterial(uniforms))
  const pick = (list) => list[Math.floor(random() * list.length)]
  const build = (list, detail) => {
    if (!list.length) return
    const geometry = keep(seatedPerson(detail))
    const n = list.length
    const shirt = new Float32Array(n * 3)
    const skin = new Float32Array(n * 3)
    const legs = new Float32Array(n * 3)
    const hair = new Float32Array(n * 3)
    const phase = new Float32Array(n)
    const mesh = new THREE.InstancedMesh(geometry, material, n)
    const matrix = new THREE.Matrix4()
    const local = new THREE.Matrix4()
    const quaternion = new THREE.Quaternion()
    const scale = new THREE.Vector3()
    const position = new THREE.Vector3()
    const colour = new THREE.Color()
    const put = (array, i, value) => {
      colour.set(value)
      array[i * 3] = colour.r
      array[i * 3 + 1] = colour.g
      array[i * 3 + 2] = colour.b
    }
    list.forEach((seat, i) => {
      const size = 0.93 + random() * 0.14
      position.set(seat.row * ROW_DEPTH + ROW_DEPTH * 0.62, rowHeight(seat.row), seat.along + (random() - 0.5) * 0.06)
      quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (random() - 0.5) * 0.35)
      scale.set(size, size, size)
      local.compose(position, quaternion, scale)
      matrix.multiplyMatrices(seat.frame.matrixWorld, local)
      mesh.setMatrixAt(i, matrix)
      const colours = seat.away ? awayColors : homeColors
      const roll = random()
      put(shirt, i, roll < 0.62 ? colours[roll < 0.45 ? 0 : 1 % colours.length] : pick(CASUAL))
      put(skin, i, pick(SKIN))
      put(legs, i, pick(TROUSERS))
      put(hair, i, pick(HAIR))
      phase[i] = random()
    })
    geometry.setAttribute('aShirt', new THREE.InstancedBufferAttribute(shirt, 3))
    geometry.setAttribute('aSkin', new THREE.InstancedBufferAttribute(skin, 3))
    geometry.setAttribute('aLegs', new THREE.InstancedBufferAttribute(legs, 3))
    geometry.setAttribute('aHair', new THREE.InstancedBufferAttribute(hair, 3))
    geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1))
    mesh.instanceMatrix.needsUpdate = true
    mesh.frustumCulled = false
    scene.add(mesh)
  }
  build(seats.filter((seat) => seat.row < NEAR_ROWS), 'near')
  build(seats.filter((seat) => seat.row >= NEAR_ROWS), 'far')
  const count = seats.length

  let excitement = 0
  return {
    count,
    /** Advance the crowd's movement; call once a frame. */
    update(dtSeconds) {
      uniforms.uTime.value += dtSeconds
      excitement = Math.max(0, excitement - dtSeconds / 7)
      uniforms.uExcite.value = Math.min(1, excitement * 1.4)
    },
    /** A goal, a big save: the crowd jumps up, then settles over a few seconds. */
    cheer(strength = 1) {
      excitement = Math.min(1, Math.max(excitement, strength))
    },
  }
}

/** Rows nearest the pitch that get the detailed spectator. */
const NEAR_ROWS = 8

const HAIR = ['#1a1410', '#2b1d14', '#3b2a1e', '#5a3d25', '#8a6a3c', '#b9a27a', '#6b6b6b', '#d8d2c8', '#111111']

/**
 * One seated spectator, facing -x (the pitch), feet on the row's tread at the
 * origin. Each part carries aRegion (0 shirt, 1 trousers, 2 skin, 3 hair,
 * 4 shoes); the arms carry aArm and their shoulder in aPivot so the shader can
 * raise them.
 */
function seatedPerson(detail = 'near') {
  const far = detail === 'far'
  const parts = []
  const add = (geometry, region, { arm = 0, pivot = [0, 0, 0] } = {}) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry
    if (g !== geometry) geometry.dispose()
    const n = g.getAttribute('position').count
    g.setAttribute('aRegion', new THREE.Float32BufferAttribute(new Array(n).fill(region), 1))
    g.setAttribute('aArm', new THREE.Float32BufferAttribute(new Array(n).fill(arm), 1))
    const pivots = []
    for (let i = 0; i < n; i += 1) pivots.push(...pivot)
    g.setAttribute('aPivot', new THREE.Float32BufferAttribute(pivots, 3))
    g.deleteAttribute('uv')
    parts.push(g)
  }
  /** A capsule between two points. */
  const limb = (from, to, radius) => {
    if (!(radius > 0)) throw new Error('limb needs a radius')
    const a = new THREE.Vector3(...from)
    const b = new THREE.Vector3(...to)
    const length = Math.max(0.01, a.distanceTo(b))
    const g = far
      ? new THREE.BoxGeometry(radius * 1.8, length + radius, radius * 1.8)
      : new THREE.CapsuleGeometry(radius, length, 1, 5)
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())
    g.applyQuaternion(q)
    const mid = a.add(b).multiplyScalar(0.5)
    g.translate(mid.x, mid.y, mid.z)
    return g
  }

  for (const side of [-1, 1]) {
    const z = side * 0.1
    add(new THREE.BoxGeometry(0.25, 0.09, 0.1).translate(-0.47, 0.045, z), 4) // shoe
    add(limb([-0.4, 0.08, z], [-0.38, 0.44, z], 0.058), 1) // shin
    add(limb([-0.38, 0.47, z], [0.02, 0.5, z], 0.075), 1) // thigh
    const shoulder = [0.05, 1.05, side * 0.2]
    const elbow = [-0.02, 0.78, side * 0.235]
    const hand = [-0.25, 0.62, side * 0.13]
    add(limb(shoulder, elbow, 0.052), 0, { arm: 1, pivot: shoulder }) // upper arm
    add(limb(elbow, hand, 0.045), 0, { arm: 1, pivot: shoulder }) // forearm
    if (!far) add(new THREE.BoxGeometry(0.08, 0.08, 0.08).translate(...hand), 2, { arm: 1, pivot: shoulder }) // hand
  }
  add(new THREE.BoxGeometry(0.26, 0.18, 0.36).translate(0.03, 0.52, 0), 1) // seat of the trousers
  // Torso: wider at the shoulders, flattened front to back.
  const torso = new THREE.CylinderGeometry(0.2, 0.165, 0.5, far ? 4 : 8, 1, true)
  if (far) torso.rotateY(Math.PI / 4)
  torso.scale(0.62, 1, 1)
  torso.translate(0.05, 0.84, 0)
  add(torso, 0)
  if (!far) {
    add(new THREE.SphereGeometry(0.2, 8, 2, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.62, 0.35, 1).translate(0.05, 1.08, 0), 0) // shoulders
    add(new THREE.CylinderGeometry(0.048, 0.055, 0.1, 5, 1, true).translate(0.04, 1.15, 0), 2) // neck
  } else {
    add(new THREE.BoxGeometry(0.22, 0.08, 0.38).translate(0.05, 1.1, 0), 0) // shoulders
  }

  // Head: skin, with hair over the crown and the back.
  const head = far ? new THREE.IcosahedronGeometry(0.11, 0) : new THREE.SphereGeometry(0.105, 8, 6)
  head.scale(1, 1.12, 0.92)
  head.translate(0.03, 1.29, 0)
  const nonIndexed = head.toNonIndexed()
  head.dispose()
  const pos = nonIndexed.getAttribute('position')
  const skinTris = []
  const hairTris = []
  for (let t = 0; t < pos.count; t += 3) {
    let y = 0
    let x = 0
    for (let k = 0; k < 3; k += 1) {
      y += pos.getY(t + k) / 3
      x += pos.getX(t + k) / 3
    }
    // Crown and back of the head (the face looks along -x).
    const isHair = y > 1.335 || (x > 0.05 && y > 1.22)
    for (let k = 0; k < 3; k += 1) (isHair ? hairTris : skinTris).push(pos.getX(t + k), pos.getY(t + k), pos.getZ(t + k))
  }
  for (const [list, region] of [[skinTris, 2], [hairTris, 3]]) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(list, 3))
    g.computeVertexNormals()
    add(g, region)
  }
  nonIndexed.dispose()

  const merged = mergeGeometries(parts)
  for (const part of parts) part.dispose()
  return merged
}

function crowdMaterial(uniforms) {
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime
    shader.uniforms.uExcite = uniforms.uExcite
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float aRegion;
attribute float aArm;
attribute vec3 aPivot;
attribute vec3 aShirt;
attribute vec3 aSkin;
attribute vec3 aLegs;
attribute vec3 aHair;
attribute float aPhase;
uniform float uTime;
uniform float uExcite;
varying vec3 vKit;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
float jumper = step(0.25, fract(aPhase * 7.0));
float up = uExcite * jumper;
float armAngle = -2.75 * up * step(0.2, fract(aPhase * 13.0)) - 0.25 * up * sin(uTime * 9.0 + aPhase * 6.2831);
float ca = cos(armAngle);
float sa = sin(armAngle);
if (aArm > 0.5) objectNormal = vec3(objectNormal.x * ca - objectNormal.y * sa, objectNormal.x * sa + objectNormal.y * ca, objectNormal.z);`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
if (aArm > 0.5) {
  vec3 d = transformed - aPivot;
  transformed = aPivot + vec3(d.x * ca - d.y * sa, d.x * sa + d.y * ca, d.z);
}
// On their feet: the body rises off the seat, the legs straighten under it.
float standUp = up * 0.42;
if (aRegion < 0.5 || aRegion > 1.5 || transformed.y > 0.4) transformed.y += standUp;
else if (aRegion > 0.5 && aRegion < 1.5) transformed.y += standUp * transformed.y / 0.4;
if (transformed.y > 0.4) transformed.x -= up * 0.12;
float bounce = up * max(0.0, sin(uTime * 8.0 + aPhase * 6.2831)) * 0.16;
float sway = sin(uTime * 1.3 + aPhase * 6.2831) * 0.012;
transformed.y += bounce + sway * step(0.4, transformed.y);
transformed.z += sway * transformed.y;
int region = int(aRegion + 0.5);
vKit = region == 0 ? aShirt : region == 1 ? aLegs : region == 2 ? aSkin : region == 3 ? aHair : vec3(0.08);`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vKit;`)
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( vKit, opacity );')
  }
  material.customProgramCacheKey = () => 'match3d-crowd-v2'
  return material
}

/* ----------------------------------------------------- corners and lights */

function addCorners(scene, keep) {
  // Dark blocks behind the corner flags close the gap between the end stands'
  // front and the side stands, so the bowl reads as one enclosed ground.
  const material = keep(new THREE.MeshStandardMaterial({ color: 0x232830, roughness: 0.9 }))
  const geometry = keep(new THREE.BoxGeometry(0.4, FRONT_WALL, SIDE_RUNOFF))
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const block = new THREE.Mesh(geometry, material)
      block.position.set(sx * (END_FRONT - 0.2), FRONT_WALL / 2, sz * (SIDE_FRONT - SIDE_RUNOFF / 2))
      scene.add(block)
    }
  }
}

function addFloodlights(scene, keep) {
  const mastHeight = 48
  const mastMat = keep(new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.6, metalness: 0.4 }))
  const mastGeo = keep(new THREE.CylinderGeometry(0.5, 0.8, mastHeight, 10))
  const bankGeo = keep(new THREE.BoxGeometry(6, 3.2, 0.6))
  const bankMat = keep(new THREE.MeshStandardMaterial({ color: 0xfff6d8, emissive: 0xfff6d8, emissiveIntensity: 2 }))
  const mastX = END_OUTER + 4
  const mastZ = SIDE_FRONT + 30 * ROW_DEPTH + 4
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const mast = new THREE.Mesh(mastGeo, mastMat)
      mast.position.set(sx * mastX, mastHeight / 2, sz * mastZ)
      scene.add(mast)
      const bank = new THREE.Mesh(bankGeo, bankMat)
      bank.position.set(sx * mastX, mastHeight, sz * mastZ)
      bank.lookAt(0, 0, 0)
      scene.add(bank)
      const target = new THREE.Object3D()
      target.position.set(sx * 20, 0, sz * 12)
      scene.add(target)
      const light = new THREE.SpotLight(0xfff6d8, 320, 260, Math.PI / 6, 0.55, 1.1)
      light.position.copy(bank.position)
      light.target = target
      scene.add(light)
    }
  }
}

/* --------------------------------------------------------------- hoardings */

function addHoardings(scene, options, keep) {
  const brands = (options.sponsors?.length ? options.sponsors : DEFAULT_SPONSORS).map((entry, index) =>
    typeof entry === 'string' ? { ...DEFAULT_SPONSORS[index % DEFAULT_SPONSORS.length], name: entry } : entry,
  )
  if (options.adBoardText) {
    brands.splice(Math.min(2, brands.length), 0, { name: options.adBoardText, bg: '#0f1f17', fg: '#ffffff', accent: '#3ddc84', layout: 'stripe' })
  }
  const materials = []
  const zSide = PITCH_HALF_WIDTH + HOARDING_MARGIN
  const xEnd = PITCH_HALF_LENGTH + HOARDING_MARGIN
  const runs = []
  // Main stand side: one run, with a gap for the tunnel.
  runs.push({ from: -xEnd, to: -3, z: zSide })
  runs.push({ from: 3, to: xEnd, z: zSide })
  // Dugout side: nothing in front of the dugouts, the fourth official or the
  // review monitor; boards only beyond the technical areas.
  for (const [from, to] of [[-xEnd, -21], [21, xEnd]]) runs.push({ from, to, z: -zSide })
  let offset = 0
  for (const run of runs) {
    const length = run.to - run.from
    const group = buildHoardingRun({
      length,
      height: HOARDING_HEIGHT,
      centre: { x: (run.from + run.to) / 2, z: run.z },
      alongX: true,
      sponsors: brands,
      materials,
      offset,
    })
    offset += 3
    scene.add(group)
  }
  for (const sx of [-1, 1]) {
    scene.add(
      buildHoardingRun({
        length: zSide * 2,
        height: HOARDING_HEIGHT,
        centre: { x: sx * xEnd, z: 0 },
        alongX: false,
        sponsors: brands,
        materials,
        offset: (offset += 5),
      }),
    )
  }
  for (const material of materials) keep(material)
}

/* ---------------------------------------------------- tunnel, big screen */

function addTunnel(scene, colour, keep) {
  // The players' tunnel opens from the main stand at halfway, under a canopy.
  const group = new THREE.Group()
  const dark = keep(new THREE.MeshStandardMaterial({ color: 0x07080a, roughness: 1, side: THREE.DoubleSide }))
  const canopyMat = keep(new THREE.MeshStandardMaterial({ color: colour, roughness: 0.6 }))
  const width = 4
  const height = 2.7
  const length = 4
  const wallGeo = keep(new THREE.PlaneGeometry(length, height))
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(wallGeo, dark)
    wall.position.set(side * width / 2, height / 2, length / 2)
    wall.rotation.y = Math.PI / 2
    group.add(wall)
  }
  const ceiling = new THREE.Mesh(keep(new THREE.PlaneGeometry(width, length)), dark)
  ceiling.rotation.x = Math.PI / 2
  ceiling.position.set(0, height, length / 2)
  group.add(ceiling)
  const back = new THREE.Mesh(keep(new THREE.PlaneGeometry(width, height)), dark)
  back.position.set(0, height / 2, length)
  group.add(back)
  // Telescopic canopy out onto the grass.
  const canopy = new THREE.Mesh(keep(new THREE.CylinderGeometry(1.7, 1.7, 3.2, 16, 1, true, 0, Math.PI)), canopyMat)
  canopy.rotation.z = Math.PI / 2
  canopy.rotation.y = Math.PI / 2
  canopy.position.set(0, 1.2, -1.6)
  group.add(canopy)
  group.position.set(0, 0, SIDE_FRONT - 0.2)
  scene.add(group)
}

function addBigScreen(scene, keep) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 192
  const texture = keep(new THREE.CanvasTexture(canvas))
  texture.colorSpace = THREE.SRGBColorSpace
  const draw = (lines) => {
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#05070b'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '800 64px "Helvetica Neue", Arial, sans-serif'
    ctx.fillText(lines[0] ?? '', canvas.width / 2, 70)
    ctx.font = '600 38px "Helvetica Neue", Arial, sans-serif'
    ctx.fillStyle = '#9fe870'
    ctx.fillText(lines[1] ?? '', canvas.width / 2, 145)
    texture.needsUpdate = true
  }
  draw(['WELCOME', 'MATCH DAY'])
  const east = STANDS.find((stand) => stand.id === 'east')
  const frame = new THREE.Mesh(keep(new THREE.BoxGeometry(0.5, 6.2, 15.6)), keep(new THREE.MeshStandardMaterial({ color: 0x111317 })))
  const screen = new THREE.Mesh(keep(new THREE.PlaneGeometry(15, 5.6)), keep(new THREE.MeshBasicMaterial({ map: texture })))
  const x = END_FRONT + 6
  const y = east.roof + 4.2
  frame.position.set(x + 0.3, y, 0)
  screen.position.set(x, y, 0)
  screen.lookAt(0, y, 0)
  scene.add(frame, screen)
  return { show: draw }
}

/* --------------------------------------------------------- matchday people */

function addMatchdayPeople(scene, { random, homeColors, awayColors, keep, own }) {
  // Each person starts as a simple figure; useHumanModel dresses the real body.
  const people = []
  const person = (shirt, trousers, x, z, faceX, faceZ, pose = 'stand', look = {}) => {
    const seed = Math.floor(random() * 1e9)
    if (own) {
      const spec = { shirt, trousers, x, z, faceX, faceZ, pose, seed, look }
      people.push(spec)
      return spec
    }
    const mesh = createPlayerMesh({ shirtColor: shirt, shortsColor: trousers, seed })
    const squash = { sit: 0.42, kneel: 0.45, crouch: 0.35 }[pose] ?? 0
    mesh.group.position.set(x, -squash, z)
    mesh.group.lookAt(faceX, 0, faceZ)
    if (squash) mesh.group.scale.set(1, 1 - squash * 0.6, 1)
    scene.add(mesh.group)
    const spec = { shirt, trousers, x, z, faceX, faceZ, pose, seed, look, mesh, human: null }
    people.push(spec)
    return spec
  }

  // Dugouts on the far side, either side of halfway, set into the stand front.
  const dugoutZ = -(SIDE_FRONT - 1.2)
  const shelterMat = keep(new THREE.MeshStandardMaterial({ color: 0x1d232c, roughness: 0.7 }))
  const perspex = keep(new THREE.MeshStandardMaterial({ color: 0xbcd6ff, transparent: true, opacity: 0.25, roughness: 0.1 }))
  const seatMat = keep(new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.6 }))
  const lineMat = keep(new THREE.MeshBasicMaterial({ color: 0xffffff }))
  const seatGeo = {
    cushion: keep(new THREE.BoxGeometry(SEAT_WIDTH, 0.1, 0.5)),
    back: keep(new THREE.BoxGeometry(SEAT_WIDTH, 0.62, 0.08)),
    post: keep(new THREE.BoxGeometry(0.1, 0.38, 0.1)),
  }
  for (const side of [-1, 1]) {
    const centreX = side * 12.5
    const colours = side < 0 ? homeColors : awayColors
    const back = new THREE.Mesh(keep(new THREE.BoxGeometry(14, 2.2, 0.3)), shelterMat)
    back.position.set(centreX, 1.1, dugoutZ - 1.1)
    const roof = new THREE.Mesh(keep(new THREE.BoxGeometry(14, 0.08, 2.6)), perspex)
    roof.position.set(centreX, 2.2, dugoutZ)
    scene.add(back, roof)
    // One padded seat per substitute, in the club's colour: cushion, backrest
    // and a pedestal (they sit at dugoutZ - 0.62, thighs forward).
    const shellMat = keep(new THREE.MeshStandardMaterial({ color: colours[0], roughness: 0.55 }))
    for (let i = 0; i < DUGOUT_SEATS; i += 1) {
      const x = seatX(centreX, i)
      const cushion = new THREE.Mesh(seatGeo.cushion, shellMat)
      cushion.position.set(x, 0.42, dugoutZ - 0.56)
      const backrest = new THREE.Mesh(seatGeo.back, shellMat)
      backrest.position.set(x, 0.78, dugoutZ - 0.86)
      backrest.rotation.x = -0.12
      const post = new THREE.Mesh(seatGeo.post, seatMat)
      post.position.set(x, 0.19, dugoutZ - 0.6)
      scene.add(cushion, backrest, post)
    }
    // The nine take neighbouring seats, from the halfway end.
    for (let i = 0; i < 9; i += 1) {
      const x = seatX(centreX, side < 0 ? DUGOUT_SEATS - 3 - i : 2 + i)
      // Substitutes in tracksuits, the staff at the end in dark coats.
      person(i < 7 ? colours[0] : '#1b1f27', '#1b1f27', x, dugoutZ - 0.62, x, 0, 'sit', { trousers: true, longSleeves: true })
    }
    // The technical area, marked out on the grass, with the head coach and an assistant.
    const area = { x0: centreX - 8, x1: centreX + 8, z0: -(PITCH_HALF_WIDTH + 1), z1: dugoutZ + 1.3 }
    for (const [x0, z0, x1, z1] of [
      [area.x0, area.z0, area.x1, area.z0],
      [area.x0, area.z0, area.x0, area.z1],
      [area.x1, area.z0, area.x1, area.z1],
    ]) {
      const length = Math.hypot(x1 - x0, z1 - z0)
      const line = new THREE.Mesh(keep(new THREE.PlaneGeometry(x0 === x1 ? 0.1 : length, x0 === x1 ? length : 0.1)), lineMat)
      line.rotation.x = -Math.PI / 2
      line.position.set((x0 + x1) / 2, 0.012, (z0 + z1) / 2)
      scene.add(line)
    }
    person('#15181f', '#15181f', centreX - side * 2.5, -(PITCH_HALF_WIDTH + 2.1), 0, 0, 'arms', { trousers: true, longSleeves: true })
    person(colours[0], '#15181f', centreX + side * 3.5, -(PITCH_HALF_WIDTH + 3.2), 0, 0, 'stand', { trousers: true, longSleeves: true })
  }

  // Fourth official between the technical areas, and the referee review area
  // (the VAR monitor) beside him.
  person('#111111', '#111111', 0, -(PITCH_HALF_WIDTH + 2.2), 0, 0, 'stand', { trousers: true, longSleeves: true })
  const monitorStand = new THREE.Mesh(keep(new THREE.BoxGeometry(0.5, 1.3, 0.5)), shelterMat)
  monitorStand.position.set(3.6, 0.65, -(PITCH_HALF_WIDTH + 3.6))
  const monitor = new THREE.Mesh(
    keep(new THREE.BoxGeometry(1.1, 0.7, 0.08)),
    keep(new THREE.MeshStandardMaterial({ color: 0x10141a, emissive: 0x3a6cff, emissiveIntensity: 0.8 })),
  )
  monitor.position.set(3.6, 1.6, -(PITCH_HALF_WIDTH + 3.6))
  monitor.lookAt(3.6, 1.6, 0)
  scene.add(monitorStand, monitor)
  // The review-area official who looks after the monitor for the referee.
  person('#111111', '#111111', 5, -(PITCH_HALF_WIDTH + 4.1), 3.6, -(PITCH_HALF_WIDTH + 3.6), 'arms', { trousers: true, longSleeves: true })

  // Ball boys and girls: behind the boards on every side, in bright bibs.
  const zBoards = PITCH_HALF_WIDTH + HOARDING_MARGIN
  const xBoards = PITCH_HALF_LENGTH + HOARDING_MARGIN
  const ballKids = [
    ...[-40, -20, 20, 40].map((x) => [x, zBoards + 1.3]),
    ...[-40, -28, 28, 40].map((x) => [x, -(zBoards + 1.3)]),
    ...[-1, 1].flatMap((sx) => [-24, 24].map((z) => [sx * (xBoards + 1.4), z])),
  ]
  for (const [x, z] of ballKids) person('#c6ff1a', '#1b1f27', x, z, 0, 0, 'crouch', { longSleeves: true })

  // Photographers crouched behind each goal line, either side of the goal.
  const cameraMat = keep(new THREE.MeshStandardMaterial({ color: 0x0d0d0d, roughness: 0.4 }))
  const lensGeo = keep(new THREE.CylinderGeometry(0.07, 0.07, 0.5, 10))
  const bodyGeo = keep(new THREE.BoxGeometry(0.16, 0.14, 0.2))
  for (const sx of [-1, 1]) {
    for (const z of [-17, -13, -9, 9, 13, 17, 21]) {
      const x = sx * (xBoards + 1.6)
      person('#ff7a00', '#1b1f27', x, z, 0, z * 0.4, 'kneel', { trousers: true, longSleeves: true })
      const kit = new THREE.Group()
      const body = new THREE.Mesh(bodyGeo, cameraMat)
      const lens = new THREE.Mesh(lensGeo, cameraMat)
      lens.rotation.z = Math.PI / 2
      lens.position.x = -sx * 0.3
      kit.add(body, lens)
      kit.position.set(x - sx * 0.35, 0.95, z)
      scene.add(kit)
    }
  }

  // Stewards in hi-vis along the stand fronts, facing the crowd.
  for (const along of [-48, -24, 24, 48]) {
    person('#f5e000', '#1b1f27', along, SIDE_FRONT - 0.8, along, SIDE_FRONT + 10, 'arms', { trousers: true })
    person('#f5e000', '#1b1f27', along * 0.9, -(SIDE_FRONT - 0.8), along, -(SIDE_FRONT + 10), 'arms', { trousers: true })
  }
  for (const sx of [-1, 1]) {
    for (const z of [-28, 28]) person('#f5e000', '#1b1f27', sx * (END_FRONT - 0.8), z, sx * (END_FRONT + 10), z, 'arms', { trousers: true })
  }

  return people
}

/** Dugout seats sit shoulder to shoulder along the 13 m shelter. */
const DUGOUT_SEATS = 20
const SEAT_WIDTH = 0.6
function seatX(centreX, index) {
  return centreX + (index - (DUGOUT_SEATS - 1) / 2) * (SEAT_WIDTH + 0.02)
}

/* ------------------------------------------------------------------- utils */

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a += 0x6d2b79f5
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

