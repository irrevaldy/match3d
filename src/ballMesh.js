import * as THREE from 'three'

// The regulation ball (~11cm) is barely a pixel from a broadcast camera, so the mesh is
// drawn larger than life for legibility. Only the mesh scale differs from the physics body.
export const VISUAL_BALL_RADIUS = 0.34

export function createBallMesh() {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(VISUAL_BALL_RADIUS, 24, 18),
    new THREE.MeshStandardMaterial({ map: buildBallTexture(), roughness: 0.45 }),
  )
  mesh.castShadow = true
  return mesh
}

/** The classic ball: twelve dark pentagons on white, with the seams between the hexagons. */
function buildBallTexture() {
  const width = 512
  const height = 256
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  const image = ctx.createImageData(width, height)

  // Pentagons sit on the corners of an icosahedron, hexagons on its faces.
  const g = (1 + Math.sqrt(5)) / 2
  const unit = (v) => {
    const l = Math.hypot(...v)
    return v.map((c) => c / l)
  }
  const pentagons = []
  for (const a of [-1, 1]) for (const b of [-g, g]) pentagons.push(unit([0, a, b]), unit([a, b, 0]), unit([b, 0, a]))
  const hexagons = []
  const near = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2] > 0.4
  for (let i = 0; i < 12; i += 1)
    for (let j = i + 1; j < 12; j += 1)
      for (let k = j + 1; k < 12; k += 1) {
        const [p, q, r] = [pentagons[i], pentagons[j], pentagons[k]]
        if (near(p, q) && near(q, r) && near(p, r)) hexagons.push(unit([p[0] + q[0] + r[0], p[1] + q[1] + r[1], p[2] + q[2] + r[2]]))
      }
  // A pentagon is a little nearer its middle than a hexagon: 0.9395 against 0.9150 (cosines to the faces).
  const panels = [...pentagons.map((c) => ({ c, reach: 0.9393, dark: true })), ...hexagons.map((c) => ({ c, reach: 0.9150, dark: false }))]
  for (let y = 0; y < height; y += 1) {
    const theta = ((y + 0.5) / height) * Math.PI
    for (let x = 0; x < width; x += 1) {
      const phi = ((x + 0.5) / width) * Math.PI * 2
      const v = [-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta)]
      let best = -9
      let second = -9
      let dark = false
      for (const panel of panels) {
        const d = (v[0] * panel.c[0] + v[1] * panel.c[1] + v[2] * panel.c[2]) / panel.reach
        if (d > best) {
          second = best
          best = d
          dark = panel.dark
        } else if (d > second) second = d
      }
      const seam = Math.min(1, (best - second) / 0.022)
      const value = dark ? 26 : 120 + 128 * seam
      image.data.set([value, value, value, 255], (y * width + x) * 4)
    }
  }
  ctx.putImageData(image, 0, 0)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}
