import * as THREE from 'three'
import { PITCH_HALF_LENGTH, PITCH_HALF_WIDTH } from './constants.js'

// The turf: one sheet of grass from stand to stand, coloured in the shader from
// where each point lies on the ground. Three things make it read as mown grass
// rather than green paint:
//   - blades: a tiling picture of thousands of them, laid at several sizes so
//     there is grain from the touchline as well as from the gantry;
//   - mowing: the roller leans each band the other way, and a band looks light
//     when it leans away from the viewer. So the bands are worked out from the
//     angle of view and swap over at the other end, as they do on television;
//   - lines: painted on the blades, to the Laws of the Game, worked out as
//     distances instead of read from a picture, so they stay sharp up close.

/** Width of a mown band: twenty between the goal lines. */
export const MOW_BAND = (PITCH_HALF_LENGTH * 2) / 20
/** The Laws allow lines up to 12 cm. */
const LINE_WIDTH = 0.12
/** Metres one copy of the blades picture covers up close. */
const BLADE_TILE = 1.6

/** Red: how lit a blade is; green: its hue, straw to deep green; blue: height, for the bumps. */
function bladesTexture() {
  const size = 1024
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = 'rgb(70,128,40)'
  ctx.fillRect(0, 0, size, size)
  const random = mulberry32(77)
  ctx.lineCap = 'round'
  const blades = 15000
  for (let i = 0; i < blades; i += 1) {
    // Later blades stand higher, so they are lighter and lie over the rest.
    const high = i / blades
    const x = random() * size
    const y = random() * size
    const lean = random() * Math.PI * 2
    const length = 14 + random() * 26
    const r = Math.round(60 + high * 110 + random() * 60)
    const g = Math.round(90 + random() * 80)
    const b = Math.round(40 + high * 200)
    ctx.strokeStyle = `rgb(${r},${g},${b})`
    ctx.lineWidth = 2 + random() * 2.6
    const tx = Math.cos(lean) * length
    const ty = Math.sin(lean) * length
    const bend = (random() - 0.5) * 14
    // Drawn again past each edge it crosses, so the picture tiles.
    for (const ox of [-size, 0, size]) {
      if (x + ox + 50 < 0 || x + ox - 50 > size) continue
      for (const oy of [-size, 0, size]) {
        if (y + oy + 50 < 0 || y + oy - 50 > size) continue
        ctx.beginPath()
        ctx.moveTo(x + ox, y + oy)
        ctx.quadraticCurveTo(x + ox + tx * 0.5 - ty * 0.02 * bend, y + oy + ty * 0.5 + tx * 0.02 * bend, x + ox + tx, y + oy + ty)
        ctx.stroke()
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.NoColorSpace
  texture.anisotropy = 8
  return texture
}

/** Slow unevenness, a different one in each colour, tiling. */
function growthTexture() {
  const size = 256
  const random = mulberry32(5)
  const data = new Uint8Array(size * size * 4).fill(255)
  for (let channel = 0; channel < 3; channel += 1) {
    const values = new Float32Array(size * size)
    for (const [cells, weight] of [[8, 0.5], [19, 0.3], [47, 0.2]]) {
      const grid = Array.from({ length: cells * cells }, random)
      const at = (x, y) => grid[(y % cells) * cells + (x % cells)]
      const ease = (t) => t * t * (3 - 2 * t)
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const gx = (x / size) * cells
          const gy = (y / size) * cells
          const ix = Math.floor(gx)
          const iy = Math.floor(gy)
          const tx = ease(gx - ix)
          const ty = ease(gy - iy)
          const top = at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx
          const low = at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx
          values[y * size + x] += (top * (1 - ty) + low * ty) * weight
        }
      }
    }
    for (let i = 0; i < values.length; i += 1) data[i * 4 + channel] = Math.round(values[i] * 255)
  }
  const texture = new THREE.DataTexture(data, size, size)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

const f = (value) => value.toFixed(4)

const TURF = `
varying vec3 vTurf;
uniform sampler2D uBlades; uniform sampler2D uGrowth;

/**
 * Metres to the nearest painted line, negative on the paint: x, lines across the
 * pitch; y, lines along it; z, curves and spots. Apart, because a pixel covers a
 * different stretch of ground each way. The lines belong to the areas they bound.
 */
vec3 lineDistances(vec2 p, out vec2 outward) {
  const float w = ${f(LINE_WIDTH / 2)};
  vec2 a = abs(p);
  // Both ends at once: metres in from the goal line.
  float x = ${f(PITCH_HALF_LENGTH)} - a.x;
  float y = a.y;
  vec3 lines = abs(vec3(x, x, x) - vec3(0.0, 16.5, 5.5) + vec3(-w, w, w)) - w;
  vec3 spans = y - vec3(${f(PITCH_HALF_WIDTH)}, 20.16, 9.16);
  vec3 over = max(lines, spans);
  float across = min(min(over.x, over.y), min(over.z, max(a.x - w, spans.x)));
  vec3 sides = max(abs(spans + w) - w, max(vec3(-x), x - vec3(60.0, 16.5, 5.5)));
  float along = min(sides.x, min(sides.y, sides.z));
  // One curve is ever near: the centre circle, an arc, or a corner.
  vec2 centre = a.x < 20.0 ? vec2(0.0) : x > 5.0 ? vec2(${f(PITCH_HALF_LENGTH - 11)}, 0.0) : vec2(${f(PITCH_HALF_LENGTH)}, ${f(PITCH_HALF_WIDTH)});
  vec2 from = (y > 20.0 && x <= 5.0 ? a : vec2(a.x, y)) - centre;
  float r = length(from);
  outward = from / max(r, 0.001) * sign(p + 1e-6);
  float ring = abs(r - (x > 5.0 ? 9.15 : 1.0) + w) - w;
  if (a.x >= 20.0 && x > 5.0) ring = max(ring, 16.5 - x);
  if (x <= 5.0) ring = max(ring, max(-x, y - ${f(PITCH_HALF_WIDTH)}));
  else ring = min(ring, r - 0.12);
  return vec3(across, along, ring);
}

float turfPaint;
vec3 turfBlade;
vec3 turfColour() {
  vec2 p = vTurf.xz;
  vec2 turfDx = dFdx(p);
  vec2 turfDy = dFdy(p);
  vec3 toEye = cameraPosition - vTurf;
  float far = length(toEye);
  // The same blades laid three times, each turned and larger, so no tile shows.
  vec3 near = texture2D(uBlades, p / ${f(BLADE_TILE)}).rgb;
  vec3 mid = texture2D(uBlades, mat2(0.80, 0.60, -0.60, 0.80) * p / 6.1).rgb;
  vec3 wide = texture2D(uBlades, mat2(0.28, 0.96, -0.96, 0.28) * p / 19.7).rgb;
  float closeUp = smoothstep(34.0, 6.0, far);
  turfBlade = mix(mix(mid, wide, 0.45), near, 0.35 + 0.5 * closeUp);
  float lit = (turfBlade.r - 0.55) * mix(2.1, 1.5, closeUp);
  // Growth is never even: patches a few metres across, and slow drifts over the pitch.
  vec3 growth = texture2D(uGrowth, p / 38.0).rgb - 0.5;
  float patches = growth.r;
  float drift = growth.g;

  // The bands, their edges a little unsteady as the mower's were.
  float along = p.x / ${f(MOW_BAND)} + growth.b * 0.06;
  float band = clamp((abs(fract(along * 0.5) - 0.5) - 0.25) * ${f(MOW_BAND * 2)} / 0.34, -1.0, 1.0);
  // Seen along the lean they part strongly; from the side, hardly.
  float across = toEye.z / max(length(toEye.xz), 0.001);
  float lean = band * (across * 0.85 + (across < 0.0 ? -0.15 : 0.15));

  vec3 deep = vec3(0.040, 0.098, 0.022);
  vec3 light = vec3(0.082, 0.162, 0.038);
  vec3 grass = mix(deep, light, clamp(0.5 + lean * 0.34 + lit * 0.62 + patches * 0.34 + drift * 0.34, -0.2, 1.5));
  // Straw here and there, more on the light side.
  grass = mix(grass, grass * vec3(1.3, 1.05, 0.85), clamp((turfBlade.g - 0.5) * 1.4 + patches * 0.5, 0.0, 0.55));

  // Lines lie on the blades: the grain shows through and the edges are ragged up close.
  vec2 outward;
  vec3 d = lineDistances(p, outward) + (turfBlade.r - 0.5) * 0.03 * closeUp;
  // How much ground one pixel covers across each kind of line.
  vec3 pixel = max(vec3(abs(turfDx.x) + abs(turfDy.x), abs(turfDx.y) + abs(turfDy.y), abs(dot(outward, turfDx)) + abs(dot(outward, turfDy))), 0.006);
  // Thinner than a pixel, a line fades instead of breaking up.
  vec3 cover = clamp(0.5 - d / pixel, 0.0, 1.0) * min(vec3(1.0), 0.25 + ${f(LINE_WIDTH)} / pixel);
  turfPaint = max(cover.x, max(cover.y, cover.z)) * mix(0.93, 0.80, closeUp);
  return mix(grass, vec3(0.74, 0.77, 0.72) * (0.82 + 0.3 * turfBlade.r), turfPaint);
}
`

/**
 * The grass, lines and all, as one mesh.
 * @param {number} halfLength metres from the centre spot to the stands behind the goals
 * @param {number} halfWidth metres from the centre spot to the side stands
 */
export function buildTurf(halfLength, halfWidth) {
  const blades = bladesTexture()
  const growth = growthTexture()
  const material = new THREE.MeshLambertMaterial()
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBlades = { value: blades }
    shader.uniforms.uGrowth = { value: growth }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTurf;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTurf = (modelMatrix * vec4(position, 1.0)).xyz;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${TURF}`)
      .replace('#include <map_fragment>', 'diffuseColor.rgb = turfColour();')
      // Bumps from the blades' height, fading out before they would shimmer.
      .replace(
        '#include <normal_fragment_maps>',
        `{
  float bump = turfBlade.b * 0.016 * smoothstep(40.0, 8.0, length(vViewPosition));
  vec3 sx = dFdx(-vViewPosition); vec3 sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, normal); vec3 r2 = cross(normal, sx);
  float det = dot(sx, r1);
  vec3 grad = sign(det) * (dFdx(bump) * r1 + dFdy(bump) * r2);
  normal = normalize(abs(det) * normal - grad);
}`,
      )
  }
  material.customProgramCacheKey = () => 'match3d-turf-v4'
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(halfLength * 2, halfWidth * 2), material)
  mesh.rotation.x = -Math.PI / 2
  mesh.receiveShadow = true
  return {
    mesh,
    dispose() {
      mesh.geometry.dispose()
      material.dispose()
      blades.dispose()
      growth.dispose()
    },
  }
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
