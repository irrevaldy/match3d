import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'

// Rigged human footballers.
//
// The body is Quaternius's CC0 humanoid from the Universal Animation Library
// (assets/player.glb, 1.83 m, 53-bone rig, idle/walk/jog/sprint/jump/celebrate
// clips). There are no textures: the kit is painted in the shader from each
// vertex's bind-pose position and the bone that drives it. That is what lets
// every player wear his club's shirt, shorts and socks, with his own skin tone,
// hair, beard and shirt number, from one shared mesh.

/** Body region of each bone, from its name. */
const REGION = { torso: 0, arm: 1, leg: 2, foot: 3, head: 4, hand: 5 }

function regionOfBone(name) {
  if (/head|neck/.test(name)) return REGION.head
  if (/hand|f_|thumb/.test(name)) return REGION.hand
  if (/forearm|upper_arm/.test(name)) return REGION.arm
  if (/foot|toe/.test(name)) return REGION.foot
  if (/thigh|shin/.test(name)) return REGION.leg
  return REGION.torso
}

const SKIN_TONES = [0xf1c8a5, 0xe0ac85, 0xc68863, 0xa06a45, 0x7a4b2e, 0x553220]
const HAIR_COLOURS = [0x16100c, 0x16100c, 0x2c1d12, 0x4a2f1b, 0x7a5230, 0xb98b4f, 0x8c3b1f, 0x8e8a86]
const BOOT_COLOURS = [0x111111, 0x111111, 0xf2f2f2, 0xe8452c, 0x26c6da, 0xf5d020, 0x7c4dff]
const KEEPER_SHIRTS = [0xf5d020, 0x37d67a, 0xff7a1a, 0x1b1b1b, 0xd62f8c, 0x2e6ff2]

/** How each hair style is cut: hairline height (bind-pose metres) and how far it comes down the back. */
const HAIR_STYLES = {
  shaved: { line: 9, back: 0, beardChance: 0.3 },
  buzz: { line: 1.735, back: 0.03, beardChance: 0.35 },
  short: { line: 1.715, back: 0.07, beardChance: 0.3 },
  long: { line: 1.705, back: 0.16, beardChance: 0.2 },
}
const HAIR_STYLE_NAMES = ['shaved', 'buzz', 'buzz', 'short', 'short', 'short', 'long']

const modelCache = new Map()

/**
 * Loads (once per URL) the shared human model.
 * @param {string} url where the app serves assets/player.glb
 * @returns {Promise<HumanModel>}
 */
export function loadHumanModel(url) {
  let pending = modelCache.get(url)
  if (!pending) {
    pending = new GLTFLoader().loadAsync(url).then((gltf) => prepareModel(gltf))
    modelCache.set(url, pending)
    pending.catch(() => modelCache.delete(url))
  }
  return pending
}

function prepareModel(gltf) {
  const scene = gltf.scene
  scene.traverse((object) => {
    if (!object.isSkinnedMesh) return
    const geometry = object.geometry
    const bones = object.skeleton.bones
    const index = geometry.getAttribute('skinIndex')
    const weight = geometry.getAttribute('skinWeight')
    const regions = new Float32Array(index.count)
    for (let v = 0; v < index.count; v += 1) {
      let best = 0
      let bestWeight = -1
      for (let k = 0; k < 4; k += 1) {
        const w = weight.getComponent(v, k)
        if (w > bestWeight) {
          bestWeight = w
          best = index.getComponent(v, k)
        }
      }
      regions[v] = regionOfBone(bones[best]?.name ?? '')
    }
    geometry.setAttribute('kitRegion', new THREE.BufferAttribute(regions, 1))
    object.userData.materialName = object.material?.name ?? ''
    object.castShadow = true
    object.receiveShadow = false
    object.frustumCulled = false
  })
  // How far forward the face is, so features sit on its surface.
  let faceZ = 0.06
  scene.traverse((object) => {
    if (!object.isSkinnedMesh) return
    const position = object.geometry.getAttribute('position')
    const region = object.geometry.getAttribute('kitRegion')
    for (let v = 0; v < position.count; v += 1) {
      if (region.getX(v) !== REGION.head) continue
      const y = position.getY(v)
      if (y > 1.69 && y < 1.73 && Math.abs(position.getX(v)) < 0.06) faceZ = Math.max(faceZ, position.getZ(v))
    }
  })
  const clips = new Map(gltf.animations.map((clip) => [clip.name, clip]))
  return { scene, clips, faceZ: faceZ - 0.03 }
}

let numberAtlas = null

/** One shared canvas atlas of shirt numbers 0-99 (10 × 10 cells). */
function getNumberAtlas() {
  if (numberAtlas) return numberAtlas
  const size = 1024
  const cell = size / 10
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, size, size)
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `bold ${Math.round(cell * 0.78)}px "Arial Narrow", Arial, sans-serif`
  for (let n = 0; n < 100; n += 1) {
    const x = (n % 10) * cell + cell / 2
    const y = Math.floor(n / 10) * cell + cell / 2 + cell * 0.04
    ctx.fillText(String(n), x, y, cell * 0.9)
  }
  numberAtlas = new THREE.CanvasTexture(canvas)
  numberAtlas.colorSpace = THREE.NoColorSpace
  numberAtlas.anisotropy = 4
  return numberAtlas
}

function kitMaterial(uniforms, shade = 1) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0 })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float kitRegion;
uniform float uSleeveLength;
uniform float uTrousers;
varying float vKitRegion;
varying vec3 vBind;
// Regular-fit kit: how far the cloth stands off the body, and how much of the
// body's shape shows through the shading (0 = none).
float kitLoose(vec3 p, int region) {
  if (region == 0) return p.y < 0.96 ? 0.025 : 0.024;
  if (region == 1) return abs(p.x) < uSleeveLength ? 0.016 : 0.0;
  if (region == 2) return (p.y > 0.66 || uTrousers > 0.5) ? 0.02 : 0.0;
  return 0.0;
}`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
{
  int kitR = int(kitRegion + 0.5);
  // Cloth hangs round the body: shade it as a smooth round form (round the
  // torso, round each sleeve and each leg of the shorts), not the muscles under it.
  vec3 p0 = position;
  if (kitR == 0) {
    vec3 radial = normalize(vec3(p0.x, 0.0, (p0.z + 0.02) * 1.35));
    objectNormal = normalize(mix(objectNormal, radial, 0.88));
  } else if (kitR == 1 && abs(p0.x) < uSleeveLength) {
    vec3 radial = normalize(vec3(0.0, p0.y - 1.44, p0.z + 0.07));
    objectNormal = normalize(mix(objectNormal, radial, 0.85));
  } else if (kitR == 2 && (p0.y > 0.66 || uTrousers > 0.5)) {
    vec3 radial = normalize(vec3(p0.x - sign(p0.x) * 0.09, 0.0, p0.z));
    objectNormal = normalize(mix(objectNormal, radial, 0.85));
  }
}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vKitRegion = kitRegion;
vBind = position;
transformed += objectNormal * kitLoose(position, int(kitRegion + 0.5));`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vKitRegion;
varying vec3 vBind;
uniform vec3 uShirt;
uniform vec3 uSleeve;
uniform vec3 uShorts;
uniform vec3 uSocks;
uniform vec3 uBoots;
uniform vec3 uSkin;
uniform vec3 uHair;
uniform vec3 uGloves;
uniform vec3 uNumberColour;
uniform float uHairline;
uniform float uFaceZ;
uniform float uHairBack;
uniform float uBeard;
uniform float uSleeveLength;
uniform float uGlovesOn;
uniform float uTrousers;
uniform vec2 uNumberCell;
uniform float uNumberOn;
uniform sampler2D uNumbers;

vec3 kitColour() {
  int region = int(vKitRegion + 0.5);
  vec3 p = vBind;
  if (region == 4) {
    // Head: hair on top and down the back, a beard on some, otherwise skin.
    bool hair = p.y > uHairline || (p.z < -0.035 && p.y > uHairline - uHairBack);
    if (hair) return uHair;
    // A face: brows, eyes and a mouth.
    if (p.z > uFaceZ) {
      float ax = abs(p.x);
      if (abs(p.y - 1.722) < 0.006 && ax > 0.016 && ax < 0.055) return mix(uSkin, uHair, 0.85);
      if (abs(p.y - 1.704) < 0.007 && abs(ax - 0.034) < 0.012) return vec3(0.08, 0.06, 0.05);
      if (abs(p.y - 1.646) < 0.004 && ax < 0.022) return uSkin * 0.62;
    }
    if (uBeard > 0.5 && p.z > 0.02 && p.y < 1.635 && p.y > 1.555) return mix(uSkin, uHair, 0.82);
    return uSkin;
  }
  if (region == 5) return uGlovesOn > 0.5 ? uGloves : uSkin;
  if (region == 1) return abs(p.x) < uSleeveLength ? uSleeve : uSkin;
  if (region == 3) return uBoots;
  if (region == 2) {
    if (uTrousers > 0.5) return p.y > 0.12 ? uShorts : uSocks;
    if (p.y > 0.66) return uShorts;
    if (p.y > 0.47) return p.y > 0.6 ? uSkin : uSocks;
    return uSocks;
  }
  // Torso: shorts below the waist, then the shirt with a number on the back.
  if (p.y < 0.96) return uShorts;
  vec3 shirt = uShirt;
  if (uNumberOn > 0.5 && p.z < -0.05 && p.y > 1.13 && p.y < 1.41 && abs(p.x) < 0.13) {
    vec2 local = vec2((-p.x + 0.13) / 0.26, (p.y - 1.13) / 0.28);
    vec2 uv = vec2(uNumberCell.x + local.x, 9.0 - uNumberCell.y + local.y) / 10.0;
    float ink = texture2D(uNumbers, uv).a;
    shirt = mix(shirt, uNumberColour, ink);
  }
  if (p.y > 1.47 && abs(p.x) < 0.07 && p.z > 0.0) return mix(shirt, uSleeve, 0.5);
  return shirt;
}`,
      )
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        `vec4 diffuseColor = vec4( kitColour() * ${shade.toFixed(2)}, opacity );`,
      )
  }
  material.customProgramCacheKey = () => `match3d-kit-v3-${shade}`
  return material
}

function colour(value) {
  return new THREE.Color(value)
}

/** Black or white, whichever reads on the shirt. */
function numberColourFor(shirt) {
  const c = colour(shirt)
  const luminance = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
  return luminance > 0.55 ? new THREE.Color(0x111111) : new THREE.Color(0xffffff)
}

/**
 * A footballer: the shared body in a kit, with an animation mixer.
 * @param {HumanModel} model from loadHumanModel
 * @param {HumanPlayerOptions} [options]
 * @returns {HumanPlayer}
 */
export function createHumanPlayer(model, options = {}) {
  const random = mulberry32(options.seed ?? Math.floor(Math.random() * 1e9))
  const pick = (list) => list[Math.floor(random() * list.length)]
  const keeper = options.role === 'GK'
  const shirt = options.shirtColor ?? (keeper ? pick(KEEPER_SHIRTS) : 0xffffff)
  const shorts = options.shortsColor ?? 0x1c1c1c
  const socks = options.socksColor ?? shirt
  const styleName = options.hairStyle ?? pick(HAIR_STYLE_NAMES)
  const style = HAIR_STYLES[styleName] ?? HAIR_STYLES.short
  const number = Math.max(0, Math.min(99, Math.round(options.number ?? -1)))

  const uniforms = {
    uShirt: { value: colour(shirt) },
    uSleeve: { value: colour(options.sleeveColor ?? shirt) },
    uShorts: { value: colour(shorts) },
    uSocks: { value: colour(socks) },
    uBoots: { value: colour(options.bootColor ?? pick(BOOT_COLOURS)) },
    uSkin: { value: colour(options.skinTone ?? pick(SKIN_TONES)) },
    uHair: { value: colour(options.hairColor ?? pick(HAIR_COLOURS)) },
    uGloves: { value: colour(0x2f8f3a) },
    uNumberColour: { value: numberColourFor(shirt) },
    uHairline: { value: style.line + (random() - 0.5) * 0.01 },
    uHairBack: { value: style.back },
    uFaceZ: { value: model.faceZ },
    uBeard: { value: random() < style.beardChance ? 1 : 0 },
    uSleeveLength: { value: keeper || options.longSleeves ? 9 : 0.36 },
    uGlovesOn: { value: keeper ? 1 : 0 },
    // Staff and officials off the pitch: full-length trousers.
    uTrousers: { value: options.trousers ? 1 : 0 },
    uNumberCell: { value: new THREE.Vector2(number % 10, Math.floor(number / 10)) },
    uNumberOn: { value: options.number === undefined ? 0 : 1 },
    uNumbers: { value: getNumberAtlas() },
  }
  const material = kitMaterial(uniforms)
  // The mannequin's joint rings (collar, wrists, knees) read as seams in a darker shade.
  const seamMaterial = kitMaterial(uniforms, 0.72)

  const body = cloneSkinned(model.scene)
  const bones = {}
  body.traverse((object) => {
    if (object.isSkinnedMesh) {
      object.material = /joint/i.test(object.userData.materialName ?? '') ? seamMaterial : material
      object.castShadow = true
      object.frustumCulled = false
    }
    // The loader drops dots from node names (DEF-thigh.L → DEF-thighL); key by that form.
    if (object.isBone) bones[object.name.replace(/\./g, '')] = object
  })
  // Builds vary: a few centimetres of height and frame either side of average.
  const height = 0.95 + random() * 0.09
  const frame = 0.96 + random() * 0.08
  body.scale.set(frame * height, height, frame * height)

  const group = new THREE.Group()
  group.add(body)

  const mixer = new THREE.AnimationMixer(body)
  const actions = {}
  for (const [name, clip] of model.clips) {
    const action = mixer.clipAction(clip)
    actions[name] = action
  }
  const loops = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Dance_Loop']
  for (const name of loops) {
    const action = actions[name]
    if (!action) continue
    action.setLoop(THREE.LoopRepeat, Infinity)
    action.enabled = true
    action.setEffectiveWeight(name === 'Idle_Loop' ? 1 : 0)
    action.time = random() * action.getClip().duration
    action.play()
  }

  return {
    group,
    body,
    mixer,
    actions,
    bones,
    uniforms,
    material,
    seamMaterial,
    weights: { idle: 1, walk: 0, jog: 0, sprint: 0, celebrate: 0 },
    oneShot: null,
    oneShotTime: 0,
    kick: 0,
    kickSide: random() < 0.75 ? 'R' : 'L',
    dive: 0,
    diveSide: 0,
    ground: 0,
    lastAction: 'none',
    keeper,
  }
}

// Running speeds (m/s) the clips are authored at, so strides match the ground covered.
const CLIP_SPEED = { walk: 1.45, jog: 3.6, sprint: 6.4 }

/**
 * Animates one footballer.
 * @param {HumanPlayer} player
 * @param {{ speed: number, action?: HumanAction, celebrate?: number, backwards?: boolean }} state
 * @param {number} dt seconds
 */
export function animateHumanPlayer(player, state, dt) {
  const speed = Math.max(0, state.speed || 0)
  const action = state.action ?? 'none'
  const celebrate = Math.max(0, Math.min(1, state.celebrate ?? 0))

  // Start one-off moves on the frame they begin.
  if (action !== player.lastAction) {
    if (action === 'kick') player.kick = 1
    if (action === 'header') playOnce(player, 'Jump_Start', 0.15, 1.6)
    if (action === 'fall') playOnce(player, 'Death01', 0.12, 1.25)
    if (action === 'catch') playOnce(player, 'Interact', 0.12, 1.8)
    if (action === 'diveLeft' || action === 'diveRight') {
      player.dive = 1
      player.diveSide = action === 'diveLeft' ? -1 : 1
    }
    player.lastAction = action
  }

  // Locomotion blend by speed, with celebration on top.
  const target = { idle: 0, walk: 0, jog: 0, sprint: 0, celebrate }
  const moving = 1
  if (speed < 0.35) target.idle = moving
  else if (speed < 2.2) {
    const t = (speed - 0.35) / 1.85
    target.idle = (1 - t) * moving
    target.walk = t * moving
  } else if (speed < 4.6) {
    const t = (speed - 2.2) / 2.4
    target.walk = (1 - t) * moving
    target.jog = t * moving
  } else {
    const t = Math.min(1, (speed - 4.6) / 1.8)
    target.jog = (1 - t) * moving
    target.sprint = t * moving
  }
  const blend = 1 - Math.exp(-dt * 10)
  const shot = player.oneShot ? 1 - fadeOf(player) : 1
  for (const key of Object.keys(target)) {
    player.weights[key] += (target[key] - player.weights[key]) * blend
  }
  setWeight(player, 'Idle_Loop', player.weights.idle * shot)
  setWeight(player, 'Walk_Loop', player.weights.walk * shot)
  setWeight(player, 'Jog_Fwd_Loop', player.weights.jog * shot)
  setWeight(player, 'Sprint_Loop', player.weights.sprint * shot)
  setWeight(player, 'Dance_Loop', 0)
  // Backing off with the eyes on the ball: the same steps, played the other way.
  const way = state.backwards ? -1 : 1
  scale(player, 'Walk_Loop', way * clampRange(speed / CLIP_SPEED.walk, 0.6, 1.6))
  scale(player, 'Jog_Fwd_Loop', way * clampRange(speed / CLIP_SPEED.jog, 0.7, 1.45))
  scale(player, 'Sprint_Loop', way * clampRange(speed / CLIP_SPEED.sprint, 0.75, 1.35))

  if (player.oneShot) {
    player.oneShotTime += dt
    if (player.oneShotTime >= player.oneShot.getClip().duration / player.oneShot.timeScale) {
      player.oneShot.stop()
      player.oneShot = null
    }
  }

  player.mixer.update(dt)

  // Procedural layers on top of the clips: a strike of the ball and a keeper's dive.
  if (player.kick > 0) {
    player.kick = Math.max(0, player.kick - dt / 0.42)
    const t = 1 - player.kick
    // Back-lift, the strike through the ball, the follow-through, then back down.
    const swing =
      t < 0.3 ? -t / 0.3 : t < 0.55 ? -1 + ((t - 0.3) / 0.25) * 2.2 : 1.2 * (1 - (t - 0.55) / 0.45)
    const fade = 1
    const thigh = player.bones[`DEF-thigh${player.kickSide}`]
    const shin = player.bones[`DEF-shin${player.kickSide}`]
    if (thigh) thigh.rotateX(-swing * 1.1 * fade)
    if (shin) shin.rotateX(Math.max(0, -swing) * 1.4 * fade)
  }
  if (player.dive > 0) {
    player.dive = Math.max(0, player.dive - dt / 1.1)
    const t = 1 - player.dive
    const reach = Math.sin(Math.PI * Math.min(1, t * 1.6)) * (t < 0.62 ? 1 : 1 - (t - 0.62) / 0.38)
    player.body.rotation.z = -player.diveSide * 1.3 * Math.min(1, t * 3) * (1 - Math.max(0, t - 0.75) * 4)
    player.body.position.y = 0.45 * reach
    player.body.position.x = player.diveSide * 0.9 * Math.min(1, t * 2.2)
    for (const side of ['L', 'R']) {
      const arm = player.bones[`DEF-upper_arm${side}`]
      if (arm) arm.rotateX(-2.4 * Math.min(1, t * 4) * (1 - Math.max(0, t - 0.8) * 5))
    }
  } else if (player.body.rotation.z !== 0 || player.body.position.y !== 0) {
    player.body.rotation.z *= 1 - blend
    player.body.position.y *= 1 - blend
    player.body.position.x *= 1 - blend
    if (Math.abs(player.body.rotation.z) < 0.001) player.body.rotation.z = 0
    if (Math.abs(player.body.position.y) < 0.001) player.body.position.y = 0
  }
  // Celebrating: arms thrown up, fists pumping.
  if (player.weights.celebrate > 0.02) {
    player.celebratePhase = (player.celebratePhase ?? 0) + dt * 7
    const c = player.weights.celebrate
    const pump = Math.sin(player.celebratePhase) * 0.25
    for (const side of ['L', 'R']) {
      const arm = player.bones[`DEF-upper_arm${side}`]
      const forearm = player.bones[`DEF-forearm${side}`]
      if (arm) {
        arm.rotateX(-(2.5 + pump) * c)
        arm.rotateZ((side === 'L' ? 0.55 : -0.55) * c)
      }
      if (forearm) forearm.rotateX(-0.5 * c)
    }
  }
  // Sliding tackles go to ground feet-first.
  const sliding = action === 'slide' ? 1 : 0
  player.ground += (sliding - player.ground) * blend
  player.body.rotation.x = -1.2 * player.ground
  if (player.ground > 0.01) player.body.position.y = Math.max(player.body.position.y, 0.25 * player.ground)

  applyPose(player, state.pose ?? 'stand', state.flag ?? 0)
}

/**
 * Holds a body in a pose on top of the idle clip (the clip resets the bones
 * every frame, so this is re-applied each time): sitting on a bench, kneeling
 * with a camera, crouching by the boards, or an assistant's arm raised with
 * the flag (`flag` 0-1).
 */
function applyPose(player, pose, flag) {
  const b = player.bones
  const turn = (name, x, z = 0) => {
    const bone = b[name]
    if (!bone) return
    if (x) bone.rotateX(x)
    if (z) bone.rotateZ(z)
  }
  const scaleY = player.body.scale.y
  if (pose === 'sit') {
    for (const side of ['L', 'R']) {
      turn(`DEF-thigh${side}`, -1.5)
      turn(`DEF-shin${side}`, 1.5)
      turn(`DEF-upper_arm${side}`, -0.35)
      turn(`DEF-forearm${side}`, -1.0)
    }
    player.body.position.y = -0.47 * scaleY
  } else if (pose === 'kneel') {
    turn('DEF-thighL', -1.5)
    turn('DEF-shinL', 1.5)
    turn('DEF-thighR', 0.05)
    turn('DEF-shinR', 1.55)
    for (const side of ['L', 'R']) {
      turn(`DEF-upper_arm${side}`, -1.1)
      turn(`DEF-forearm${side}`, -1.3)
    }
    player.body.position.y = -0.46 * scaleY
  } else if (pose === 'crouch') {
    for (const side of ['L', 'R']) {
      turn(`DEF-thigh${side}`, -1.25)
      turn(`DEF-shin${side}`, 1.9)
      turn(`DEF-upper_arm${side}`, -0.5)
      turn(`DEF-forearm${side}`, -0.6)
    }
    turn('DEF-spine001', 0.35)
    player.body.position.y = -0.38 * scaleY
  } else if (pose === 'arms') {
    // Arms folded in front: coaches and stewards.
    for (const side of ['L', 'R']) {
      turn(`DEF-upper_arm${side}`, -0.45)
      turn(`DEF-forearm${side}`, -1.6)
    }
  }
  if (flag > 0) {
    // Right arm straight up with the flag.
    turn('DEF-upper_armR', -2.9 * flag)
  }
}

/** The world position of a bone, e.g. 'DEF-handR' to put something in a hand. */
export function humanBone(player, name) {
  return player.bones[name] ?? null
}

function playOnce(player, name, fadeIn, timeScale) {
  const action = player.actions[name]
  if (!action) return
  if (player.oneShot && player.oneShot !== action) player.oneShot.stop()
  action.reset()
  action.setLoop(THREE.LoopOnce, 1)
  action.clampWhenFinished = true
  action.timeScale = timeScale
  action.setEffectiveWeight(1)
  action.fadeIn(fadeIn)
  action.play()
  player.oneShot = action
  player.oneShotTime = 0
}

function fadeOf(player) {
  const duration = player.oneShot.getClip().duration / player.oneShot.timeScale
  const t = player.oneShotTime
  if (t < 0.15) return t / 0.15
  if (t > duration - 0.25) return Math.max(0, (duration - t) / 0.25)
  return 1
}

function setWeight(player, name, weight) {
  const action = player.actions[name]
  if (action) action.setEffectiveWeight(weight)
}

function scale(player, name, timeScale) {
  const action = player.actions[name]
  if (action) action.timeScale = timeScale
}

function clampRange(v, min, max) {
  return Math.max(min, Math.min(max, v))
}

/** Frees a footballer's material (the shared geometry and atlas stay). */
export function disposeHumanPlayer(player) {
  player.mixer.stopAllAction()
  player.material.dispose()
  player.seamMaterial.dispose()
}

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
