/**
 * Standalone circular isometric radar minimap matching Eteru Survival's
 * Vigil Square HUD (src/survival/minimap.js).
 */

import {TRAIL_REPEAT, trailX} from './mapLogic.js'

const SPAN = 21
const SIDE = 256
const HALF = SIDE / 2
const UNITS = HALF / SPAN
const TAU = Math.PI * 2
const COLOR_BG = '#061521'
const COLOR_RING = '#314254'
const COLOR_TRAIL = '#2d4745'
const COLOR_WALL = '#74879b'
const COLOR_SHRINE = '#52eadf'
const COLOR_TREE = '#4c6d5c'
const COLOR_ARROW = '#fff9e2'
const COLOR_CRATER = '#ff7b4a'

export function createRadarMinimap(canvas, titleEl) {
  canvas.width = canvas.height = SIDE
  const ctx = canvas.getContext('2d', {alpha: false})
  let previousDistrict = ''
  let lastDraw = -Infinity

  function diamond(x, z, size, color) {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(x - size, z)
    ctx.lineTo(x, z - size)
    ctx.lineTo(x + size, z)
    ctx.lineTo(x, z + size)
    ctx.closePath()
    ctx.fill()
  }

  function draw(state, opts = {}) {
    const now = performance.now()
    if (!opts.force && now - lastDraw < 90) return
    lastDraw = now

    if (titleEl && state.district !== previousDistrict) {
      titleEl.textContent = state.district
      previousDistrict = state.district
    }

    ctx.setTransform(1, 0, 0, 1, HALF, HALF)
    ctx.fillStyle = COLOR_BG
    ctx.fillRect(-HALF, -HALF, SIDE, SIDE)

    // Mid-range radar ring
    ctx.strokeStyle = COLOR_RING
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(0, 0, HALF * 0.5, 0, TAU)
    ctx.stroke()

    // Rotate 45° to match fixed isometric camera heading
    ctx.rotate(Math.PI * 0.25)
    ctx.scale(UNITS, UNITS)
    ctx.translate(-state.x, -state.z)

    // Optional district 24m grid
    if (opts.showDebug) {
      ctx.strokeStyle = 'rgba(130, 190, 220, 0.25)'
      ctx.lineWidth = 0.16
      const cellMinX = Math.floor((state.x - SPAN) / 24) * 24 - 12
      const cellMaxX = Math.ceil((state.x + SPAN) / 24) * 24 + 12
      const cellMinZ = Math.floor((state.z - SPAN) / 24) * 24 - 12
      const cellMaxZ = Math.ceil((state.z + SPAN) / 24) * 24 + 12
      ctx.beginPath()
      for (let gx = cellMinX; gx <= cellMaxX; gx += 24) {
        ctx.moveTo(gx, cellMinZ)
        ctx.lineTo(gx, cellMaxZ)
      }
      for (let gz = cellMinZ; gz <= cellMaxZ; gz += 24) {
        ctx.moveTo(cellMinX, gz)
        ctx.lineTo(cellMaxX, gz)
      }
      ctx.stroke()
    }

    // Winding processional stone trail
    const path = Math.round(state.x / TRAIL_REPEAT) * TRAIL_REPEAT
    if (Math.abs(state.x - path) < SPAN + 3) {
      ctx.strokeStyle = COLOR_TRAIL
      ctx.lineWidth = 1.86
      ctx.beginPath()
      for (let v = -SPAN - 2; v <= SPAN + 2; v += 2) {
        ctx.lineTo(path + trailX(state.z + v), state.z + v)
      }
      ctx.stroke()
    }

    // Origin ceremonial medallion marker
    if (Math.abs(state.x) < SPAN + 3 && Math.abs(state.z) < SPAN + 3) {
      ctx.strokeStyle = 'rgba(210, 155, 78, 0.55)'
      ctx.lineWidth = 0.25
      ctx.beginPath()
      ctx.arc(0, 0, 1.8, 0, TAU)
      ctx.stroke()
    }

    // Recent craters / broken ruins
    for (const r of state.rubble) {
      if (Math.abs(r.x - state.x) > SPAN + 2 || Math.abs(r.z - state.z) > SPAN + 2) continue
      ctx.fillStyle = COLOR_CRATER
      ctx.globalAlpha = 0.65
      ctx.fillRect(r.x - 0.35, r.z - 0.35, 0.7, 0.7)
    }
    ctx.globalAlpha = 1

    // Obstacles, trees & active shrines
    for (const w of state.walls) {
      if (Math.abs(w.x - state.x) > SPAN + 2 || Math.abs(w.z - state.z) > SPAN + 2) continue
      if (w.site === 'tree') {
        ctx.fillStyle = COLOR_TREE
        ctx.beginPath()
        ctx.arc(w.x, w.z, 0.55, 0, TAU)
        ctx.fill()
        continue
      }
      ctx.fillStyle = COLOR_WALL
      ctx.fillRect(w.x - w.hx, w.z - w.hz, w.hx * 2, w.hz * 2)
      if (w.site === 'shrine' && !state.spentShrines.has(w.id)) {
        diamond(w.x, w.z, 1.18, COLOR_SHRINE)
        diamond(w.x, w.z, 0.63, '#052434')
      }
    }

    // Explorer chevron
    ctx.translate(state.x, state.z)
    ctx.rotate(-state.aimAngle)
    ctx.fillStyle = COLOR_ARROW
    ctx.beginPath()
    ctx.moveTo(0, 1.43)
    ctx.lineTo(-0.89, -0.88)
    ctx.lineTo(0, -0.52)
    ctx.lineTo(0.89, -0.88)
    ctx.closePath()
    ctx.fill()
  }

  return {draw}
}
