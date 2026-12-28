import * as THREE from 'three'
import { GOAL_DEPTH, GOAL_HEIGHT, GOAL_POST_RADIUS, GOAL_WIDTH } from './constants.js'

// A stadium goal as broadcast shows it: white posts and crossbar, a box net held
// out by rear stanchions, and a fine white mesh on the roof, sides and back that
// reads as a solid white net from the stands yet stays see-through up close.

/** How far back the net's roof reaches at crossbar height (the base reaches GOAL_DEPTH). */
const ROOF_DEPTH = 1.6
/** Net mesh cell, in metres (real nets use 10–12 cm). */
const MESH_CELL = 0.12
/** How much the back net bellies out between its frame bars. */
const BACK_SAG = 0.18
const STANCHION_RADIUS = 0.025

let sharedNetTexture = null

/**
 * One goal, its line at `goalLineX`, the net behind it on the `facingSign` side.
 * @param {number} goalLineX
 * @param {1 | -1} facingSign +1 when the net sits at larger x than the goal line
 * @returns {THREE.Group}
 */
export function buildGoal(goalLineX, facingSign) {
  const group = new THREE.Group()
  const postMat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.05, roughness: 0.35, emissive: 0x222222 })

  // Posts and crossbar.
  const postGeo = new THREE.CylinderGeometry(GOAL_POST_RADIUS, GOAL_POST_RADIUS, GOAL_HEIGHT, 16)
  for (const z of [-GOAL_WIDTH / 2, GOAL_WIDTH / 2]) {
    const post = new THREE.Mesh(postGeo, postMat)
    post.position.set(goalLineX, GOAL_HEIGHT / 2, z)
    post.castShadow = true
    group.add(post)
  }
  const crossbar = new THREE.Mesh(
    new THREE.CylinderGeometry(GOAL_POST_RADIUS, GOAL_POST_RADIUS, GOAL_WIDTH + GOAL_POST_RADIUS * 2, 16),
    postMat,
  )
  crossbar.rotation.x = Math.PI / 2
  crossbar.position.set(goalLineX, GOAL_HEIGHT, 0)
  crossbar.castShadow = true
  group.add(crossbar)

  // Rear frame: thin white stanchions from the crossbar ends back and down to
  // the ground bar, which holds the net's base out at full depth.
  const frameMat = new THREE.MeshStandardMaterial({ color: 0xeeeeee, roughness: 0.5 })
  const back = (depth) => goalLineX + facingSign * depth
  const tube = (from, to) => {
    const a = new THREE.Vector3(...from)
    const b = new THREE.Vector3(...to)
    const length = a.distanceTo(b)
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(STANCHION_RADIUS, STANCHION_RADIUS, length, 8), frameMat)
    mesh.position.copy(a).add(b).multiplyScalar(0.5)
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())
    group.add(mesh)
  }
  for (const z of [-GOAL_WIDTH / 2, GOAL_WIDTH / 2]) {
    tube([goalLineX, GOAL_HEIGHT, z], [back(ROOF_DEPTH), GOAL_HEIGHT, z]) // roof edge
    tube([back(ROOF_DEPTH), GOAL_HEIGHT, z], [back(GOAL_DEPTH), 0.02, z]) // stanchion
    tube([goalLineX, 0.02, z], [back(GOAL_DEPTH), 0.02, z]) // ground bar along the side
  }
  tube([back(ROOF_DEPTH), GOAL_HEIGHT, -GOAL_WIDTH / 2], [back(ROOF_DEPTH), GOAL_HEIGHT, GOAL_WIDTH / 2])
  tube([back(GOAL_DEPTH), 0.02, -GOAL_WIDTH / 2], [back(GOAL_DEPTH), 0.02, GOAL_WIDTH / 2])

  const netMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x9a9a9a,
    map: netTexture(),
    alphaMap: netTexture(),
    alphaTest: 0.35,
    transparent: false,
    side: THREE.DoubleSide,
    roughness: 0.9,
  })
  // A ball in the net pushes it out where it strikes; it swings back and settles.
  const push = { uHit: { value: new THREE.Vector3(goalLineX, 0, 0) }, uPush: { value: 0 } }
  netMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, push)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uHit; uniform float uPush;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  float off = length((position - uHit) * vec3(0.7, 1.0, 1.0));
  // Tied to the frame, the net gives most in the middle of a panel.
  float held = smoothstep(0.0, 0.5, position.y) * smoothstep(0.0, 0.7, abs(position.x - (${goalLineX.toFixed(2)})));
  transformed.x += uPush * exp(-off * off * 0.55) * held * ${facingSign.toFixed(1)};
}`,
      )
  }
  netMat.customProgramCacheKey = () => `match3d-net-${goalLineX}-${facingSign}`
  let since = 9
  let strength = 0
  group.userData.hit = (y, z, speed) => {
    push.uHit.value.set(back(GOAL_DEPTH * 0.85), y, z)
    strength = Math.min(0.75, 0.15 + speed * 0.028)
    since = 0
  }
  group.userData.update = (dt) => {
    if (since > 4) return
    since += dt
    push.uPush.value = strength * Math.exp(-since * 1.9) * Math.cos(since * 7.5) * Math.min(1, since / 0.05)
    if (since > 4) push.uPush.value = 0
  }

  const halfW = GOAL_WIDTH / 2
  // Roof: crossbar to the rear top bar.
  group.add(
    netPanel(
      [
        [goalLineX, GOAL_HEIGHT, -halfW],
        [goalLineX, GOAL_HEIGHT, halfW],
        [back(ROOF_DEPTH), GOAL_HEIGHT, halfW],
        [back(ROOF_DEPTH), GOAL_HEIGHT, -halfW],
      ],
      netMat,
      { segments: 14 },
    ),
  )
  // Back: rear top bar down to the ground bar, bellied out.
  group.add(
    netPanel(
      [
        [back(ROOF_DEPTH), GOAL_HEIGHT, -halfW],
        [back(ROOF_DEPTH), GOAL_HEIGHT, halfW],
        [back(GOAL_DEPTH), 0, halfW],
        [back(GOAL_DEPTH), 0, -halfW],
      ],
      netMat,
      { sag: BACK_SAG * facingSign, segments: 28 },
    ),
  )
  // Sides: post, roof edge, stanchion and ground bar.
  for (const z of [-halfW, halfW]) {
    group.add(
      netPanel(
        [
          [goalLineX, GOAL_HEIGHT, z],
          [back(ROOF_DEPTH), GOAL_HEIGHT, z],
          [back(GOAL_DEPTH), 0, z],
          [goalLineX, 0, z],
        ],
        netMat,
        { segments: 10 },
      ),
    )
  }
  return group
}

/**
 * A quad of net between four corners (in order round the edge), its mesh texture
 * repeated so every cell is MESH_CELL across whatever the panel's size. `sag`
 * pushes the middle of the panel out along x, like a net hanging off its frame.
 */
function netPanel(corners, material, { sag = 0, segments = 1 } = {}) {
  const [a, b, c, d] = corners.map((corner) => new THREE.Vector3(...corner))
  const widthM = a.distanceTo(b)
  const heightM = a.distanceTo(d)
  const geometry = new THREE.BufferGeometry()
  const positions = []
  const uvs = []
  const index = []
  for (let j = 0; j <= segments; j += 1) {
    for (let i = 0; i <= segments; i += 1) {
      const u = i / segments
      const v = j / segments
      const top = a.clone().lerp(b, u)
      const bottom = d.clone().lerp(c, u)
      const point = top.lerp(bottom, v)
      point.x += sag * Math.sin(Math.PI * u) * Math.sin(Math.PI * v)
      positions.push(point.x, point.y, point.z)
      uvs.push((u * widthM) / MESH_CELL / 8, (v * heightM) / MESH_CELL / 8)
    }
  }
  for (let j = 0; j < segments; j += 1) {
    for (let i = 0; i < segments; i += 1) {
      const p = j * (segments + 1) + i
      index.push(p, p + 1, p + segments + 1, p + 1, p + segments + 2, p + segments + 1)
    }
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  const mesh = new THREE.Mesh(geometry, material)
  mesh.renderOrder = 1
  return mesh
}

/**
 * Eight diamond cells of white cord on transparent. Mipmaps average the cord
 * into a soft white from far away, which is how a real net reads on television.
 */
function netTexture() {
  if (sharedNetTexture) return sharedNetTexture
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, size, size)
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 5
  ctx.lineCap = 'round'
  const cells = 8
  const step = size / cells
  // Diagonals both ways make the diamond mesh of a knotted net.
  for (let k = -cells; k <= cells * 2; k += 1) {
    ctx.beginPath()
    ctx.moveTo(k * step, 0)
    ctx.lineTo(k * step + size, size)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(k * step, size)
    ctx.lineTo(k * step + size, 0)
    ctx.stroke()
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.anisotropy = 8
  texture.colorSpace = THREE.SRGBColorSpace
  sharedNetTexture = texture
  return texture
}
