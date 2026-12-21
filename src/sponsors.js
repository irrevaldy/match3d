import * as THREE from 'three'

// Pitchside LED hoardings: a run of panels, each a different (invented) sponsor
// with its own colours and layout, so the boards change all the way round the
// ground like a real one instead of repeating one word.

/**
 * @typedef {object} Sponsor
 * @property {string} name   what the board says
 * @property {string} bg     background colour
 * @property {string} fg     text colour
 * @property {string} [accent] stripe/badge colour
 * @property {'center' | 'stripe' | 'badge' | 'split' | 'italic'} [layout]
 */

/** Invented brands; none is a real company. */
export const DEFAULT_SPONSORS = [
  { name: 'NORTHWIND', bg: '#0b2a5b', fg: '#ffffff', accent: '#4fc3f7', layout: 'stripe' },
  { name: 'Velora Bank', bg: '#ffffff', fg: '#0c3d2e', accent: '#1db954', layout: 'badge' },
  { name: 'AEROFIZZ', bg: '#d7262e', fg: '#ffffff', accent: '#ffd400', layout: 'italic' },
  { name: 'Kestrel Air', bg: '#121212', fg: '#f5c400', accent: '#f5c400', layout: 'split' },
  { name: 'PIXELWAVE', bg: '#5b2bd9', fg: '#ffffff', accent: '#00e5ff', layout: 'center' },
  { name: 'Halden Motors', bg: '#e9e9e9', fg: '#1a1a1a', accent: '#c0141c', layout: 'stripe' },
  { name: 'BREWHOUSE 1888', bg: '#2a160a', fg: '#f3d9a4', accent: '#c58b2b', layout: 'badge' },
  { name: 'OrbitPay', bg: '#00a86b', fg: '#ffffff', accent: '#003d27', layout: 'italic' },
  { name: 'SUMMIT TYRES', bg: '#ffd400', fg: '#111111', accent: '#111111', layout: 'split' },
  { name: 'Lumen Mobile', bg: '#ff5a1f', fg: '#ffffff', accent: '#ffffff', layout: 'center' },
  { name: 'CROWNFIELD', bg: '#1a1f3d', fg: '#e7c76a', accent: '#e7c76a', layout: 'badge' },
  { name: 'Tidewater Energy', bg: '#0a6fb5', fg: '#ffffff', accent: '#9be15d', layout: 'stripe' },
]

const PANEL_W = 512
const PANEL_H = 64

/** Builds one panel's texture. */
export function sponsorTexture(sponsor) {
  const canvas = document.createElement('canvas')
  canvas.width = PANEL_W
  canvas.height = PANEL_H
  const ctx = canvas.getContext('2d')
  const { name, bg, fg, accent = fg, layout = 'center' } = sponsor
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, PANEL_W, PANEL_H)
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'
  let x = PANEL_W / 2
  let font = `800 34px "Helvetica Neue", Arial, sans-serif`

  if (layout === 'stripe') {
    ctx.fillStyle = accent
    ctx.fillRect(0, PANEL_H - 9, PANEL_W, 9)
    ctx.fillRect(0, 0, PANEL_W, 4)
  } else if (layout === 'badge') {
    ctx.fillStyle = accent
    ctx.beginPath()
    ctx.arc(46, PANEL_H / 2, 20, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = bg
    ctx.font = `900 22px "Helvetica Neue", Arial, sans-serif`
    ctx.fillText(name[0], 46, PANEL_H / 2 + 1)
    x = PANEL_W / 2 + 24
    font = `700 32px Georgia, "Times New Roman", serif`
  } else if (layout === 'split') {
    ctx.fillStyle = accent
    ctx.beginPath()
    ctx.moveTo(PANEL_W - 140, 0)
    ctx.lineTo(PANEL_W, 0)
    ctx.lineTo(PANEL_W, PANEL_H)
    ctx.lineTo(PANEL_W - 170, PANEL_H)
    ctx.closePath()
    ctx.fill()
    x = (PANEL_W - 150) / 2
  } else if (layout === 'italic') {
    font = `italic 900 36px "Helvetica Neue", Arial, sans-serif`
    ctx.strokeStyle = accent
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.moveTo(24, PANEL_H - 14)
    ctx.lineTo(PANEL_W - 24, PANEL_H - 14)
    ctx.stroke()
  }

  ctx.fillStyle = fg
  ctx.font = font
  // Long names shrink to fit their panel.
  const room = layout === 'split' ? PANEL_W - 190 : layout === 'badge' ? PANEL_W - 110 : PANEL_W - 40
  const measured = ctx.measureText(name).width
  if (measured > room) {
    ctx.save()
    ctx.translate(x, PANEL_H / 2 + 2)
    ctx.scale(room / measured, 1)
    ctx.fillText(name, 0, 0)
    ctx.restore()
  } else {
    ctx.fillText(name, x, PANEL_H / 2 + 2)
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

/**
 * A straight run of hoardings centred on `centre`, facing the pitch centre,
 * made of `panelLength`-metre panels that cycle through the sponsors from
 * `offset` (so each side starts on a different brand).
 */
export function buildHoardingRun({ length, height, centre, alongX, sponsors, materials, offset, panelLength = 8 }) {
  const group = new THREE.Group()
  const count = Math.max(1, Math.round(length / panelLength))
  const size = length / count
  const geometry = new THREE.PlaneGeometry(size, height)
  // A dark frame behind the panels hides their back faces.
  const backMat = new THREE.MeshStandardMaterial({ color: 0x15181d, roughness: 0.8 })
  for (let i = 0; i < count; i += 1) {
    const along = -length / 2 + size * (i + 0.5)
    const sponsor = (offset + i) % sponsors.length
    materials[sponsor] ??= new THREE.MeshBasicMaterial({ map: sponsorTexture(sponsors[sponsor]) })
    const panel = new THREE.Mesh(geometry, materials[sponsor])
    const back = new THREE.Mesh(geometry, backMat)
    const x = alongX ? centre.x + along : centre.x
    const z = alongX ? centre.z : centre.z + along
    // Square to the line it stands on, facing the pitch.
    const nx = alongX ? 0 : -Math.sign(centre.x)
    const nz = alongX ? -Math.sign(centre.z) : 0
    for (const mesh of [panel, back]) {
      mesh.position.set(x, height / 2, z)
      mesh.lookAt(x + nx, height / 2, z + nz)
      group.add(mesh)
    }
    back.rotateY(Math.PI)
    back.position.x -= nx * 0.03
    back.position.z -= nz * 0.03
  }
  return group
}
