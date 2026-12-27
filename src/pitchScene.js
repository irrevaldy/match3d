import * as THREE from 'three'
import { PITCH_HALF_LENGTH, PITCH_LENGTH, PITCH_WIDTH } from './constants.js'
import { buildGoal } from './goal.js'
import { buildStadium } from './stadium.js'

// Night-stadium scene: the pitch, the goals, and a football ground round them
// (src/stadium.js), lit by four floodlight masts and a moonlit key light.

/**
 * Build the stadium scene.
 *
 * @param {object} [options]
 * @param {string} [options.adBoardText] a house sponsor added to the hoardings
 * @param {Array<object | string>} [options.sponsors] hoarding brands (see sponsors.js)
 * @param {string[]} [options.homeColors] home fans' colours
 * @param {string[]} [options.awayColors] the away end's colours
 * @param {string} [options.seatColor]
 * @param {number} [options.seed] crowd layout seed
 * @param {boolean} [options.ownPeople] the app draws the staff itself, from `people`
 * @param {boolean} [options.ownCrowd] the app draws the supporters itself, from `seats`
 */
export function createPitchScene(options = {}) {
  const disposables = []
  const track = (item) => {
    disposables.push(item)
    return item
  }

  const scene = new THREE.Scene()
  scene.background = buildSkyTexture()
  scene.fog = new THREE.Fog(0x0a1626, 140, 420)

  scene.add(new THREE.AmbientLight(0x3a4a66, 0.5))

  // Single shadow-casting key light keeps the shadow map cost to one pass; the
  // floodlights are the visible key but cast nothing.
  const moonlight = new THREE.DirectionalLight(0xcfe0ff, 0.62)
  moonlight.position.set(30, 50, 20)
  moonlight.castShadow = true
  moonlight.shadow.mapSize.set(2048, 2048)
  moonlight.shadow.camera.left = -70
  moonlight.shadow.camera.right = 70
  moonlight.shadow.camera.top = 50
  moonlight.shadow.camera.bottom = -50
  moonlight.shadow.camera.far = 150
  scene.add(moonlight)

  const ground = new THREE.Mesh(
    track(new THREE.PlaneGeometry(PITCH_LENGTH, PITCH_WIDTH)),
    track(new THREE.MeshStandardMaterial({ map: buildPitchTexture(), roughness: 0.95 })),
  )
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  scene.add(ground)

  scene.add(buildGoal(PITCH_HALF_LENGTH, 1))
  scene.add(buildGoal(-PITCH_HALF_LENGTH, -1))

  const stadium = buildStadium(scene, options)

  return {
    scene,
    /** The staff round the pitch: place, pose and colours. */
    people: stadium.people,
    /** The taken seats, when the app draws the crowd itself. */
    seats: stadium.crowd.seats ?? [],
    /** Advance the crowd (sway, cheers); call once a frame. */
    update: (dtSeconds) => {
      stadium.crowd.update(dtSeconds)
      stadium.update(dtSeconds)
    },
    /** Dress the dugouts, officials' area and pitchside staff in the rigged body (from loadHumanModel). */
    useHumanModel: (model) => stadium.useHumanModel(model),
    /** Make the crowd jump: 1 for a goal, less for a near miss. */
    cheer: (strength = 1) => stadium.crowd.cheer(strength),
    /** Two lines on the big screen, e.g. ['ARS 1 - 0 MCI', "27'"]. */
    showScreen: (lines) => stadium.screen.show(lines),
    dispose: () => {
      for (const item of disposables) item.dispose()
      stadium.dispose()
      disposeScene(scene)
    },
  }
}

/**
 * Pitch markings to the Laws of the Game, in metres: 16.5 m penalty areas
 * (40.32 m wide), 5.5 m goal areas (18.32 m wide), spots at 11 m, the 9.15 m
 * centre circle and penalty arcs, 1 m corner arcs, and 20 mowing stripes.
 * Lines are drawn 15 cm (the Laws allow up to 12) so they hold up from a
 * broadcast camera.
 */
function buildPitchTexture() {
  const pxPerMetre = 24
  const width = Math.round(PITCH_LENGTH * pxPerMetre)
  const height = Math.round(PITCH_WIDTH * pxPerMetre)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  const m = (metres) => metres * pxPerMetre

  const stripes = 20
  for (let i = 0; i < stripes; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? '#2f8a3c' : '#2a7d36'
    ctx.fillRect((i * width) / stripes, 0, width / stripes + 1, height)
  }

  const line = m(0.15)
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'
  ctx.fillStyle = 'rgba(255,255,255,0.9)'
  ctx.lineWidth = line
  const inset = line / 2
  const cx = width / 2
  const cy = height / 2

  const arc = (x, y, r, from = 0, to = Math.PI * 2) => {
    ctx.beginPath()
    ctx.arc(x, y, r, from, to)
    ctx.stroke()
  }
  const spot = (x, y) => {
    ctx.beginPath()
    ctx.arc(x, y, m(0.11), 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.strokeRect(inset, inset, width - line, height - line)
  ctx.beginPath()
  ctx.moveTo(cx, 0)
  ctx.lineTo(cx, height)
  ctx.stroke()
  arc(cx, cy, m(9.15))
  spot(cx, cy)

  for (const dir of [1, -1]) {
    const goalLine = dir > 0 ? inset : width - inset
    const box = (depth, across) => {
      const x = dir > 0 ? goalLine : goalLine - m(depth)
      ctx.strokeRect(x, cy - m(across) / 2, m(depth), m(across))
    }
    box(16.5, 40.32)
    box(5.5, 18.32)
    const spotX = goalLine + dir * m(11)
    spot(spotX, cy)
    // The arc is the part of the 9.15 m circle round the spot outside the area.
    const reach = Math.acos(5.5 / 9.15)
    if (dir > 0) arc(spotX, cy, m(9.15), -reach, reach)
    else arc(spotX, cy, m(9.15), Math.PI - reach, Math.PI + reach)
  }

  arc(inset, inset, m(1), 0, Math.PI / 2)
  arc(width - inset, inset, m(1), Math.PI / 2, Math.PI)
  arc(inset, height - inset, m(1), -Math.PI / 2, 0)
  arc(width - inset, height - inset, m(1), Math.PI, Math.PI * 1.5)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

// Flat vertical gradient as the scene background — an evening-stadium sky without the
// cost of a real skybox/HDRI.
function buildSkyTexture() {
  const width = 2
  const height = 256
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')

  const gradient = ctx.createLinearGradient(0, 0, 0, height)
  gradient.addColorStop(0, '#04070f')
  gradient.addColorStop(0.55, '#0a1626')
  gradient.addColorStop(1, '#1c3350')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, width, height)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

function disposeScene(scene) {
  scene.traverse((object) => {
    object.geometry?.dispose?.()
    const material = object.material
    const materials = Array.isArray(material) ? material : material ? [material] : []
    for (const m of materials) {
      m.map?.dispose?.()
      m.dispose()
    }
  })
}
