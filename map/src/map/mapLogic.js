/**
 * Pure, DOM-free and Three.js-free map logic facade for Eteru Survival's
 * Graveyard / Vigil Square map. Reuses the exact upstream algorithms so any
 * rebuild (Three.js, Bevy, Unity, Godot, Phaser) gets identical coordinates,
 * seeds, district layouts, trails, shrines, and collisions.
 */

import {lcgStep} from '../core/rng.js'
import {
  RUIN_SPACING,
  SHRINE_RADIUS,
  SITE_CAPACITY,
  meteorImpact,
  monuments,
  placeMonument,
  updateRuins
} from '../survival/districts.js'
import {TRAIL_REPEAT, trailDistance, trailX} from '../survival/trail.js'
import {
  discContact,
  pathDistance,
  separateWalls,
  wallContact
} from '../survival/arena.js'
import {MAP_CONFIG, DISTRICT_ARCHETYPES, ORIGIN_DISTRICT_NAME} from './mapConfig.js'

export const SHRINE_SECONDS = MAP_CONFIG.shrineHoldSeconds
export const BLESSING_TIME = 1.34

export {
  RUIN_SPACING,
  SHRINE_RADIUS,
  SITE_CAPACITY,
  TRAIL_REPEAT,
  monuments,
  placeMonument,
  trailX,
  trailDistance,
  separateWalls,
  wallContact,
  discContact,
  pathDistance
}

/**
 * Create a clean map state compatible with every upstream survival world module
 * (districts, paving, grass, grove, ruins, fluidMist, minimap).
 */
export function createMapState(seed = MAP_CONFIG.defaultSeed, options = {}) {
  const x = Number.isFinite(options.x) ? options.x : 0
  const z = Number.isFinite(options.z) ? options.z : 0
  const state = {
    seed: (Number(seed) >>> 0) || MAP_CONFIG.defaultSeed,
    x,
    z,
    vx: 0,
    vz: 0,
    prevX: x,
    prevZ: z,
    aimAngle: MAP_CONFIG.camera.heading,
    elapsed: 0,
    airTime: 0,
    cellX: NaN,
    cellZ: NaN,
    district: ORIGIN_DISTRICT_NAME,
    sites: [],
    walls: [],
    trees: [],
    bushes: [],
    shrines: [],
    rubble: [],
    plots: new Map(),
    uprooted: new Map(),
    broken: new Map(),
    spentShrines: new Set(),
    manual: false,
    shrineAt: null,
    shrineTime: 0,
    blessing: null,
    hero: {accent: '#ffb454', facing: 0},
    cast: null,
    dash: null,
    enemies: [],
    chests: [],
    pickups: [],
    input: {x: 0, z: 0, hasPointer: false, tx: x, tz: z},
    fx: null,
    mist: null,
    notify: options.notify || null
  }
  updateRuins(state)
  return state
}

/**
 * Update the 5x5 active district ring whenever the explorer crosses a 24m boundary.
 * When state.manual is true (custom editor map), keeps user-placed objects intact.
 * Returns true if the district cell changed.
 */
export function updateMapStreaming(state) {
  const prevX = state.cellX
  const prevZ = state.cellZ
  if (state.manual) {
    state.cellX = Math.round(state.x / RUIN_SPACING)
    state.cellZ = Math.round(state.z / RUIN_SPACING)
    state.district = state.customName || 'Custom Map'
    return state.cellX !== prevX || state.cellZ !== prevZ
  }
  updateRuins(state)
  return state.cellX !== prevX || state.cellZ !== prevZ
}

/**
 * Convert WASD / Arrow keys into screen-relative movement on the fixed
 * 45-degree isometric ground plane (identical to src/survival/movement.js).
 */
export function readIsoMovement(input, keys) {
  const right = Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft'))
  const down = Number(keys.has('KeyS') || keys.has('ArrowDown')) - Number(keys.has('KeyW') || keys.has('ArrowUp'))
  const norm = Math.hypot(right + down, down - right) || 1
  input.x = (right + down) / norm
  input.z = (down - right) / norm
  return input
}

/**
 * Advance explorer locomotion with exponential damping and wall separation.
 */
export function stepExplorer(state, dt, speed = MAP_CONFIG.heroBaseSpeed) {
  const safeDt = Math.min(0.05, Math.max(0, dt))
  state.elapsed += safeDt
  state.airTime += safeDt
  state.prevX = state.x
  state.prevZ = state.z

  const moveX = state.input.x || 0
  const moveZ = state.input.z || 0
  const hasInput = Math.abs(moveX) > 1e-4 || Math.abs(moveZ) > 1e-4
  const damp = 1 - Math.exp(-safeDt * (hasInput ? 26 : 32))

  state.vx += (moveX * speed - state.vx) * damp
  state.vz += (moveZ * speed - state.vz) * damp
  state.x += state.vx * safeDt
  state.z += state.vz * safeDt

  separateWalls(state.walls, state, MAP_CONFIG.heroCollisionRadius)

  if (Math.hypot(state.vx, state.vz) > 0.25) {
    state.aimAngle = Math.atan2(state.vx, state.vz)
  }

  const changedDistrict = updateMapStreaming(state)
  const shrineEvent = stepShrine(state, safeDt)

  if (state.mist) {
    state.mist.emitActor(state.prevX, state.prevZ, state.x, state.z, state.vx, state.vz, {
      radius: 0.72,
      clear: 0.88,
      baseHeat: 0.11,
      runHeat: 0.20
    })
  }

  return {changedDistrict, shrineEvent}
}

/**
 * Trigger a meteor / crater impact at world coordinates (x, z).
 * Breaks destructible monuments (except shrines), uproots bushes, records rubble,
 * and pushes the optional fluid mist simulation.
 */
export function triggerMeteorImpact(state, x, z, radius = 3.2) {
  const beforeWalls = state.walls.length
  const beforeBushes = state.uprooted.size
  meteorImpact(state, x, z, radius)
  return {
    destroyedWalls: Math.max(0, beforeWalls - state.walls.length),
    uprootedBushes: Math.max(0, state.uprooted.size - beforeBushes)
  }
}

/**
 * Pure shrine proximity/charge logic (standalone version of src/survival/shrine.js).
 */
export function stepShrine(state, dt) {
  if (state.blessing) {
    state.blessing.age += dt
    if (state.blessing.age >= BLESSING_TIME) state.blessing = null
  }
  const prevId = state.shrineAt
  state.shrineAt = null
  for (const w of state.shrines) {
    const dx = w.x - state.x
    const dz = w.z - state.z
    if (dx * dx + dz * dz > SHRINE_RADIUS * SHRINE_RADIUS) continue
    state.shrineAt = w.id
    if (state.spentShrines.has(w.id)) {
      state.shrineTime = 0
      return {id: w.id, status: 'spent', progress: 1}
    }
    if (prevId !== w.id) state.shrineTime = 0
    state.shrineTime = Math.min(1, state.shrineTime + dt / SHRINE_SECONDS)
    state.mist?.emitField?.(w.x, w.z, SHRINE_RADIUS, -0.94, 1.08, 0.46)
    if (state.shrineTime >= 1 - 1e-8) {
      state.shrineTime = 0
      state.spentShrines.add(w.id)
      state.blessing = {id: w.id, x: w.x, z: w.z, age: 0}
      state.mist?.emitImpulse?.(w.x, w.z, -dx, -dz, SHRINE_RADIUS * 1.34, 1.64, 0.8, 1.22, 0.47)
      state.notify?.(`Shrine blessed (${w.id})`)
      return {id: w.id, status: 'blessed', progress: 1}
    }
    return {id: w.id, status: 'charging', progress: state.shrineTime}
  }
  state.shrineTime = 0
  return null
}

/**
 * Predict the biome archetype and whether a district holds a sacred shrine
 * using the exact upstream hash formulas.
 */
export function inspectDistrict(seed, ix, iz) {
  const s = (Number(seed) >>> 0) || MAP_CONFIG.defaultSeed
  const bits = lcgStep(s ^ Math.imul(ix, 378551) ^ Math.imul(iz, 458333))
  const kind = (bits >>> 26) & 3
  const origin = ix === 0 && iz === 0
  const archetype = DISTRICT_ARCHETYPES[kind]
  const u = Math.floor(ix / 3)
  const v = Math.floor(iz / 3)
  const sBits = lcgStep(lcgStep(s ^ Math.imul(u, 828887) ^ Math.imul(v, 246259)))
  const hasShrine = ix - u * 3 === ((sBits >>> 30) & 1) && iz - v * 3 === (sBits >>> 31)
  return {
    ix,
    iz,
    kind,
    key: archetype.key,
    name: origin ? ORIGIN_DISTRICT_NAME : archetype.name,
    centerX: ix * RUIN_SPACING,
    centerZ: iz * RUIN_SPACING,
    hasShrine,
    isOrigin: origin
  }
}

/**
 * Find the first district matching a given biome key (or 'shrine') near origin.
 */
export function findDistrictByArchetype(seed, targetKey, maxRadius = 6) {
  if (targetKey === 'vigil') return {ix: 0, iz: 0, name: ORIGIN_DISTRICT_NAME}
  for (let r = 1; r <= maxRadius; r++) {
    for (let ix = -r; ix <= r; ix++) {
      for (let iz = -r; iz <= r; iz++) {
        if (Math.max(Math.abs(ix), Math.abs(iz)) !== r) continue
        const info = inspectDistrict(seed, ix, iz)
        if (targetKey === 'shrine' ? info.hasShrine : info.key === targetKey) {
          return info
        }
      }
    }
  }
  return {ix: 0, iz: 0, name: ORIGIN_DISTRICT_NAME}
}

/**
 * Export a portable, engine-agnostic JSON snapshot of the currently loaded map.
 */
export function getMapSnapshot(state) {
  return {
    generator: 'Eteru-Survival-Graveyard-Map',
    version: '2026.12.17',
    seed: state.seed,
    districtSize: RUIN_SPACING,
    trailRepeat: TRAIL_REPEAT,
    shrineRadius: SHRINE_RADIUS,
    currentCell: {ix: state.cellX, iz: state.cellZ},
    district: state.district,
    explorer: {
      x: Number(state.x.toFixed(3)),
      z: Number(state.z.toFixed(3)),
      aimAngle: Number(state.aimAngle.toFixed(3)),
      trailOffset: Number(trailDistance(state.x, state.z).toFixed(3))
    },
    counts: {
      monuments: state.walls.filter(w => w.site !== 'tree').length,
      trees: state.trees.length,
      bushes: state.bushes.length,
      shrines: state.shrines.length,
      broken: state.broken.size,
      uprooted: state.uprooted.size,
      rubble: state.rubble.length
    },
    monuments: state.walls
      .filter(w => w.site !== 'tree')
      .map(w => ({
        id: w.id,
        site: w.site,
        x: Number(w.x.toFixed(2)),
        z: Number(w.z.toFixed(2)),
        hx: Number(w.hx.toFixed(2)),
        hz: Number(w.hz.toFixed(2)),
        height: Number(w.height.toFixed(2)),
        turn: !!w.turn,
        spent: w.site === 'shrine' ? state.spentShrines.has(w.id) : undefined
      })),
    trees: state.trees.map(t => ({
      id: t.id,
      species: t.species,
      x: Number(t.x.toFixed(2)),
      z: Number(t.z.toFixed(2)),
      radius: Number(t.hx.toFixed(2)),
      height: Number(t.height.toFixed(2))
    })),
    bushes: state.bushes.map(b => ({
      id: b.id,
      x: Number(b.x.toFixed(2)),
      z: Number(b.z.toFixed(2)),
      size: Number(b.size.toFixed(2)),
      uprooted: state.uprooted.has(b.id)
    })),
    brokenIds: [...state.broken.keys()],
    spentShrineIds: [...state.spentShrines]
  }
}

export const EDITOR_OBJECT_TYPES = Object.freeze([
  {key: 'crypt',  label: 'Crypt',         category: 'monument', hx: 1.68, hz: 0.76, height: 1.46},
  {key: 'gate',   label: 'Gate',          category: 'monument', hx: 1.66, hz: 0.38, height: 1.85},
  {key: 'graves', label: 'Graves',        category: 'monument', hx: 1.45, hz: 0.47, height: 1.26},
  {key: 'shrine', label: 'Shrine',        category: 'monument', hx: 0.94, hz: 0.94, height: 2.90},
  {key: 'pine',   label: 'Pine Tree',     category: 'tree',     species: 0, hx: 0.21, hz: 0.21, height: 3.40},
  {key: 'broad',  label: 'Broadleaf Tree',category: 'tree',     species: 1, hx: 0.21, hz: 0.21, height: 2.90},
  {key: 'bush',   label: 'Bush',          category: 'bush',     species: 2, hx: 0.45, hz: 0.45, height: 0.85}
])

export const LEAF_PALETTES = Object.freeze([
  {index: 0, name: 'Jade',    color: '#4f8263'},
  {index: 1, name: 'Moss',    color: '#77894a'},
  {index: 2, name: 'Teal',    color: '#4a827f'},
  {index: 3, name: 'Crimson', color: '#8b3f31'},
  {index: 4, name: 'Plum',    color: '#6d4560'}
])

let _customSeq = 1
function nextCustomId(prefix) {
  return `custom/${prefix}/${_customSeq++}`
}

function hashPos(x, z, salt = 0) {
  return lcgStep((Math.round(x * 100) * 73856093) ^ (Math.round(z * 100) * 19349663) ^ (salt * 83492791)) >>> 0
}

/**
 * Lock the current map objects into manual editing mode so procedural streaming
 * does not overwrite user edits.
 */
export function enableManualMode(state, name = 'Custom Map') {
  state.manual = true
  state.customName = name
  state.district = name
  return state
}

/**
 * Clear all monuments, shrines, trees, bushes, craters, and broken state for a blank canvas.
 */
export function clearMapObjects(state) {
  enableManualMode(state, 'Custom Map')
  state.walls.length = 0
  state.shrines.length = 0
  state.trees.length = 0
  state.bushes.length = 0
  state.rubble.length = 0
  state.broken.clear()
  state.uprooted.clear()
  state.spentShrines.clear()
  state.shrineAt = null
  state.shrineTime = 0
  state.blessing = null
  return state
}

/**
 * Snap a world coordinate to the specified grid spacing when snap > 0.
 */
export function snapCoord(value, snap = 0) {
  if (!snap || snap <= 0) return value
  return Math.round(value / snap) * snap
}

/**
 * Place a monument, shrine, tree, or bush directly onto the map state.
 */
export function addMapObject(state, spec) {
  enableManualMode(state, state.customName || 'Custom Map')
  const type = spec.type || spec.site || 'crypt'
  const x = Number(spec.x) || 0
  const z = Number(spec.z) || 0
  const turn = Boolean(spec.turn)
  const leaves = Number.isInteger(spec.leaves) ? Math.max(0, Math.min(4, spec.leaves)) : 2
  const size = Number.isFinite(spec.size) ? Math.max(0.35, Math.min(1.8, spec.size)) : null
  const id = spec.id || nextCustomId(type)
  const mark = Number.isFinite(spec.mark) ? (spec.mark >>> 0) : hashPos(x, z, _customSeq)

  if (type === 'crypt' || type === 'gate' || type === 'graves' || type === 'shrine') {
    const obj = {id, mark, site: type, x, z, turn, hx: 1, hz: 1, height: 1}
    placeMonument(obj, type, x, z, turn)
    state.walls.push(obj)
    if (type === 'shrine') state.shrines.push(obj)
    return obj
  }

  if (type === 'pine' || type === 'broad' || type === 'tree') {
    const species = type === 'broad' ? 1 : (spec.species === 1 ? 1 : 0)
    const shape = Number.isInteger(spec.shape) ? Math.max(0, Math.min(4, spec.shape)) : (mark % 5)
    const finalSize = size ?? (species === 1 ? 0.78 : 0.72)
    const yaw = Number.isFinite(spec.yaw) ? spec.yaw : ((mark & 0xffff) / 65536) * Math.PI * 2
    const tone = Number.isFinite(spec.tone) ? spec.tone : (((mark >>> 8) & 0xff) / 127.5 - 1)
    const phase = Number.isFinite(spec.phase) ? spec.phase : (((mark >>> 16) & 0xff) / 255)
    const height = species === 1 ? 2.9 : 3.4
    const tree = {
      id, x, z, species, shape, size: finalSize, yaw, leaves, tone, phase,
      site: 'tree', turn: false, hx: 0.21, hz: 0.21, height, mark
    }
    state.trees.push(tree)
    state.walls.push(tree)
    return tree
  }

  if (type === 'bush') {
    const shape = Number.isInteger(spec.shape) ? Math.max(0, Math.min(3, spec.shape)) : (mark % 4)
    const finalSize = size ?? 0.56
    const yaw = Number.isFinite(spec.yaw) ? spec.yaw : ((mark & 0xffff) / 65536) * Math.PI * 2
    const tone = Number.isFinite(spec.tone) ? spec.tone : (((mark >>> 8) & 0xff) / 127.5 - 1)
    const phase = Number.isFinite(spec.phase) ? spec.phase : (((mark >>> 16) & 0xff) / 255)
    const bush = {id, x, z, species: 2, shape, size: finalSize, yaw, leaves, tone, phase}
    state.bushes.push(bush)
    return bush
  }

  return null
}

function findNearestObject(state, x, z, maxRadius = 2.6) {
  let best = null
  let bestDist2 = maxRadius * maxRadius
  const consider = (kind, item, pad = 0) => {
    const dx = item.x - x
    const dz = item.z - z
    const d2 = Math.max(0, Math.hypot(dx, dz) - pad) ** 2
    if (d2 <= bestDist2) {
      bestDist2 = d2
      best = {kind, item}
    }
  }
  for (const w of state.walls) {
    if (w.site === 'tree') continue
    consider(w.site === 'shrine' ? 'shrine' : 'monument', w, Math.max(w.hx, w.hz) * 0.55)
  }
  for (const t of state.trees) consider('tree', t, 0.55)
  for (const b of state.bushes) consider('bush', b, 0.45)
  return best
}

/**
 * Remove the nearest monument, shrine, tree, or bush within maxRadius.
 * Returns the removed descriptor or null.
 */
export function removeMapObjectNear(state, x, z, maxRadius = 2.6) {
  const hit = findNearestObject(state, x, z, maxRadius)
  if (!hit) return null
  enableManualMode(state, state.customName || 'Custom Map')
  const id = hit.item.id
  if (hit.kind === 'monument' || hit.kind === 'shrine') {
    const wi = state.walls.findIndex(w => w.id === id)
    if (wi >= 0) state.walls.splice(wi, 1)
    if (hit.kind === 'shrine') {
      const si = state.shrines.findIndex(s => s.id === id)
      if (si >= 0) state.shrines.splice(si, 1)
      state.spentShrines.delete(id)
    }
    state.broken.delete(id)
  } else if (hit.kind === 'tree') {
    const ti = state.trees.findIndex(t => t.id === id)
    if (ti >= 0) state.trees.splice(ti, 1)
    const wi = state.walls.findIndex(w => w.id === id)
    if (wi >= 0) state.walls.splice(wi, 1)
    state.broken.delete(id)
  } else if (hit.kind === 'bush') {
    const bi = state.bushes.findIndex(b => b.id === id)
    if (bi >= 0) state.bushes.splice(bi, 1)
    state.uprooted.delete(id)
  }
  return hit
}

/**
 * Rotate the nearest object within maxRadius (swaps hx/hz for monuments, rotates yaw for plants).
 */
export function rotateMapObjectNear(state, x, z, maxRadius = 2.6) {
  const hit = findNearestObject(state, x, z, maxRadius)
  if (!hit) return null
  enableManualMode(state, state.customName || 'Custom Map')
  if (hit.kind === 'monument' || hit.kind === 'shrine') {
    const w = hit.item
    placeMonument(w, w.site, w.x, w.z, !w.turn)
  } else {
    hit.item.yaw = (hit.item.yaw + Math.PI / 4) % (Math.PI * 2)
  }
  return hit
}

/**
 * Export a full round-trippable custom map JSON payload (re-importable via importCustomMap).
 */
export function exportCustomMap(state, name = state.customName || state.district || 'Custom Map') {
  return {
    generator: 'Eteru-Survival-Graveyard-Map',
    format: 'custom-map-v1',
    version: '2026.12.17',
    name,
    seed: state.seed,
    manual: Boolean(state.manual),
    districtSize: RUIN_SPACING,
    trailRepeat: TRAIL_REPEAT,
    shrineRadius: SHRINE_RADIUS,
    spawn: {x: Number(state.x.toFixed(3)), z: Number(state.z.toFixed(3))},
    monuments: state.walls
      .filter(w => w.site !== 'tree')
      .map(w => ({
        id: w.id,
        site: w.site,
        x: Number(w.x.toFixed(3)),
        z: Number(w.z.toFixed(3)),
        turn: Boolean(w.turn),
        mark: w.mark >>> 0
      })),
    trees: state.trees.map(t => ({
      id: t.id,
      species: t.species,
      shape: t.shape,
      x: Number(t.x.toFixed(3)),
      z: Number(t.z.toFixed(3)),
      size: Number(t.size.toFixed(3)),
      yaw: Number(t.yaw.toFixed(3)),
      leaves: t.leaves,
      tone: Number(t.tone.toFixed(3)),
      phase: Number(t.phase.toFixed(3)),
      mark: t.mark >>> 0
    })),
    bushes: state.bushes.map(b => ({
      id: b.id,
      shape: b.shape,
      x: Number(b.x.toFixed(3)),
      z: Number(b.z.toFixed(3)),
      size: Number(b.size.toFixed(3)),
      yaw: Number(b.yaw.toFixed(3)),
      leaves: b.leaves,
      tone: Number(b.tone.toFixed(3)),
      phase: Number(b.phase.toFixed(3))
    }))
  }
}

/**
 * Load a custom map JSON payload (either custom-map-v1 or a legacy getMapSnapshot export)
 * onto an existing mapState in manual editing mode.
 */
export function importCustomMap(state, data) {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid map JSON payload')
  }
  const seed = (Math.floor(Number(data.seed)) >>> 0) || MAP_CONFIG.defaultSeed
  state.seed = seed
  clearMapObjects(state)
  const name = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : 'Custom Map'
  enableManualMode(state, name)

  if (data.spawn && Number.isFinite(data.spawn.x) && Number.isFinite(data.spawn.z)) {
    state.x = data.spawn.x
    state.z = data.spawn.z
  } else if (data.explorer && Number.isFinite(data.explorer.x) && Number.isFinite(data.explorer.z)) {
    state.x = data.explorer.x
    state.z = data.explorer.z
  }

  for (const m of Array.isArray(data.monuments) ? data.monuments : []) {
    if (!m || !Number.isFinite(m.x) || !Number.isFinite(m.z)) continue
    addMapObject(state, {
      id: m.id,
      type: m.site || m.type,
      x: m.x,
      z: m.z,
      turn: Boolean(m.turn),
      mark: m.mark
    })
  }
  for (const t of Array.isArray(data.trees) ? data.trees : []) {
    if (!t || !Number.isFinite(t.x) || !Number.isFinite(t.z)) continue
    addMapObject(state, {
      id: t.id,
      type: t.species === 1 ? 'broad' : 'pine',
      species: t.species === 1 ? 1 : 0,
      shape: t.shape,
      x: t.x,
      z: t.z,
      size: t.size,
      yaw: t.yaw,
      leaves: t.leaves,
      tone: t.tone,
      phase: t.phase,
      mark: t.mark
    })
  }
  for (const b of Array.isArray(data.bushes) ? data.bushes : []) {
    if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.z)) continue
    addMapObject(state, {
      id: b.id,
      type: 'bush',
      shape: b.shape,
      x: b.x,
      z: b.z,
      size: b.size,
      yaw: b.yaw,
      leaves: b.leaves,
      tone: b.tone,
      phase: b.phase
    })
  }
  state.cellX = Math.round(state.x / RUIN_SPACING)
  state.cellZ = Math.round(state.z / RUIN_SPACING)
  return state
}
