import * as THREE from 'three'
import { PITCH_HALF_LENGTH } from './constants.js'
import { buildGoal } from './goal.js'
import { buildStadium } from './stadium.js'

// Night-stadium scene: the goals and a football ground round them (src/stadium.js,
// with the turf from src/turf.js), under floodlights.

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
  const scene = new THREE.Scene()
  scene.background = buildSkyTexture()
  scene.fog = new THREE.Fog(0x0a1626, 140, 420)

  // Light from the sky and thrown back off the grass.
  scene.add(new THREE.HemisphereLight(0xc4d4ee, 0x5d6b45, 1.75))

  // The floodlights, as two banks: the far side's is the stronger, so shadows fall
  // towards the main stand's cameras, and the other gives the second, softer shadow
  // players have at night. Both follow the play, which keeps the shadows sharp.
  const banks = [
    floodBank(0xfff4e0, 2.9, [34, 52, -44], 2048),
    floodBank(0xe6efff, 1.4, [-40, 50, 38], 1024),
  ]
  for (const bank of banks) scene.add(bank, bank.target)
  const follow = (x, z) => {
    for (const bank of banks) {
      // Whole steps: a shadow map that creeps makes edges crawl.
      const sx = Math.round(x / 2) * 2
      const sz = Math.round(z / 2) * 2
      bank.target.position.set(sx, 0, sz)
      bank.position.set(sx + bank.userData.from[0], bank.userData.from[1], sz + bank.userData.from[2])
    }
  }
  follow(0, 0)

  const goals = { 1: buildGoal(PITCH_HALF_LENGTH, 1), [-1]: buildGoal(-PITCH_HALF_LENGTH, -1) }
  scene.add(goals[1], goals[-1])

  const stadium = buildStadium(scene, options)

  return {
    scene,
    /** The staff round the pitch: place, pose and colours. */
    people: stadium.people,
    /** The taken seats, when the app draws the crowd itself. */
    seats: stadium.crowd.seats ?? [],
    /** Advance the crowd (sway, cheers); call once a frame. */
    update: (dtSeconds) => {
      goals[1].userData.update(dtSeconds)
      goals[-1].userData.update(dtSeconds)
      stadium.crowd.update(dtSeconds)
      stadium.update(dtSeconds)
    },
    /** Dress the dugouts, officials' area and pitchside staff in the rigged body (from loadHumanModel). */
    useHumanModel: (model) => stadium.useHumanModel(model),
    /** Make the crowd jump: 1 for a goal, less for a near miss. */
    cheer: (strength = 1) => stadium.crowd.cheer(strength),
    /** Two lines on the big screen, e.g. ['ARS 1 - 0 MCI', "27'"]. */
    showScreen: (lines) => stadium.screen.show(lines),
    /** Keep the shadows sharp round this spot (the ball); call as it moves. */
    follow,
    /** For a slow computer: one set of shadows, from a smaller map. */
    plainLight: () => {
      // Faded out and left as it is: taking it away would have every material built anew.
      banks[1].shadow.intensity = 0
      banks[1].shadow.autoUpdate = false
      banks[0].shadow.mapSize.set(1024, 1024)
      banks[0].shadow.map?.dispose()
      banks[0].shadow.map = null
    },
    /** The ball strikes a net: `end` is +1 or -1, then where and how fast (m/s). */
    netHit: (end, y, z, speed) => goals[end].userData.hit(y, z, speed),
    dispose: () => {
      for (const bank of banks) bank.dispose()
      stadium.dispose()
      disposeScene(scene)
    },
  }
}

function floodBank(colour, intensity, from, mapSize) {
  const light = new THREE.DirectionalLight(colour, intensity)
  light.userData.from = from
  light.castShadow = true
  light.shadow.mapSize.set(mapSize, mapSize)
  Object.assign(light.shadow.camera, { left: -46, right: 46, top: 36, bottom: -36, near: 5, far: 160 })
  light.shadow.bias = -0.0004
  light.shadow.normalBias = 0.03
  light.shadow.radius = 2.5
  return light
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
