import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MAP_CONFIG,
  ORIGIN_DISTRICT_NAME
} from '../src/map/mapConfig.js'
import {
  RUIN_SPACING,
  SHRINE_RADIUS,
  SHRINE_SECONDS,
  createMapState,
  findDistrictByArchetype,
  getMapSnapshot,
  inspectDistrict,
  readIsoMovement,
  stepExplorer,
  stepShrine,
  triggerMeteorImpact,
  updateMapStreaming
} from '../src/map/mapLogic.js'

test('origin district is deterministically named Vigil Square and streams a 5x5 ring', () => {
  const a = createMapState(MAP_CONFIG.defaultSeed)
  const b = createMapState(MAP_CONFIG.defaultSeed)
  assert.equal(a.district, ORIGIN_DISTRICT_NAME)
  assert.equal(a.cellX, 0)
  assert.equal(a.cellZ, 0)
  assert.equal(a.walls.length, b.walls.length)
  assert.equal(a.trees.length, b.trees.length)
  assert.equal(a.shrines.length, b.shrines.length)
  assert.ok(a.walls.length > 0)
  assert.ok(a.shrines.length > 0)
})

test('readIsoMovement maps WASD keys onto normalized 45-degree isometric ground vectors', () => {
  const input = {x: 0, z: 0}
  readIsoMovement(input, new Set(['KeyW']))
  assert.ok(Math.abs(Math.hypot(input.x, input.z) - 1) < 1e-6)
  assert.ok(input.x < 0 && input.z < 0)

  readIsoMovement(input, new Set(['KeyD']))
  assert.ok(Math.abs(Math.hypot(input.x, input.z) - 1) < 1e-6)
  assert.ok(input.x > 0 && input.z < 0)
})

test('crossing a 24m district boundary updates streamed cell coordinates', () => {
  const state = createMapState(4767)
  assert.equal(updateMapStreaming(state), false)
  state.x = RUIN_SPACING + 1
  assert.equal(updateMapStreaming(state), true)
  assert.equal(state.cellX, 1)
  assert.equal(state.cellZ, 0)
})

test('meteor impact destroys nearby destructible monuments without breaking shrines', () => {
  const state = createMapState(4767)
  const monument = state.walls.find(w => w.site === 'crypt' || w.site === 'graves' || w.site === 'gate')
  assert.ok(monument, 'expected a destructible monument in initial ring')
  const res = triggerMeteorImpact(state, monument.x, monument.z, 3.5)
  assert.ok(res.destroyedWalls >= 1)
  assert.ok(state.broken.size >= 1)

  const shrine = state.shrines[0]
  assert.ok(shrine, 'expected at least one shrine in initial ring')
  const shrinesBefore = state.shrines.length
  triggerMeteorImpact(state, shrine.x, shrine.z, 4.0)
  assert.equal(state.shrines.length, shrinesBefore)
})

test('shrine charges over SHRINE_SECONDS and becomes spent after blessing', () => {
  const state = createMapState(4767)
  const shrine = state.shrines[0]
  state.x = shrine.x
  state.z = shrine.z + SHRINE_RADIUS * 0.25

  const charging = stepShrine(state, SHRINE_SECONDS * 0.5)
  assert.equal(charging?.status, 'charging')
  assert.ok(charging.progress > 0.45 && charging.progress < 0.55)

  const blessed = stepShrine(state, SHRINE_SECONDS * 0.6)
  assert.equal(blessed?.status, 'blessed')
  assert.equal(state.spentShrines.has(shrine.id), true)

  const spent = stepShrine(state, 0.1)
  assert.equal(spent?.status, 'spent')
})

test('findDistrictByArchetype locates valid biomes and getMapSnapshot returns portable JSON', () => {
  const info = inspectDistrict(4767, 0, 0)
  assert.equal(info.isOrigin, true)
  const shrineCell = findDistrictByArchetype(4767, 'shrine')
  assert.equal(inspectDistrict(4767, shrineCell.ix, shrineCell.iz).hasShrine, true)

  const state = createMapState(4767)
  stepExplorer(state, 0.016)
  const snap = getMapSnapshot(state)
  assert.equal(snap.generator, 'Eteru-Survival-Graveyard-Map')
  assert.equal(snap.seed, 4767)
  assert.equal(snap.district, ORIGIN_DISTRICT_NAME)
  assert.ok(Array.isArray(snap.monuments))
  assert.ok(Array.isArray(snap.trees))
  assert.ok(Array.isArray(snap.bushes))
})

test('custom map editor clears, adds, rotates, removes objects and round-trips JSON without procedural overwrite', async () => {
  const {
    addMapObject,
    clearMapObjects,
    exportCustomMap,
    importCustomMap,
    removeMapObjectNear,
    rotateMapObjectNear,
    snapCoord
  } = await import('../src/map/mapLogic.js')

  const state = createMapState(4767)
  clearMapObjects(state)
  assert.equal(state.manual, true)
  assert.equal(state.walls.length, 0)
  assert.equal(state.shrines.length, 0)
  assert.equal(state.trees.length, 0)
  assert.equal(state.bushes.length, 0)

  const crypt = addMapObject(state, {type: 'crypt', x: snapCoord(3.4, 1), z: snapCoord(-2.6, 1), turn: false})
  assert.equal(crypt.x, 3)
  assert.equal(crypt.z, -3)
  assert.equal(crypt.hx, 1.68)
  assert.equal(crypt.hz, 0.76)

  const shrine = addMapObject(state, {type: 'shrine', x: 0, z: 4})
  const pine = addMapObject(state, {type: 'pine', x: -4, z: -2, leaves: 2})
  const bush = addMapObject(state, {type: 'bush', x: 2, z: 1, leaves: 3})
  assert.equal(state.walls.length, 3)
  assert.equal(state.shrines.length, 1)
  assert.equal(state.trees.length, 1)
  assert.equal(state.bushes.length, 1)

  // Moving past a 24m boundary in manual mode must not replace custom objects with procedural ones.
  state.x = RUIN_SPACING * 2
  updateMapStreaming(state)
  assert.equal(state.walls.length, 3)
  assert.equal(state.bushes.length, 1)

  const rotated = rotateMapObjectNear(state, crypt.x, crypt.z, 2)
  assert.ok(rotated)
  assert.equal(crypt.turn, true)
  assert.equal(crypt.hx, 0.76)
  assert.equal(crypt.hz, 1.68)

  const exported = exportCustomMap(state, 'Arena Riêng')
  assert.equal(exported.format, 'custom-map-v1')
  assert.equal(exported.monuments.length, 2)
  assert.equal(exported.trees.length, 1)
  assert.equal(exported.bushes.length, 1)

  const fresh = createMapState(9999)
  importCustomMap(fresh, exported)
  assert.equal(fresh.manual, true)
  assert.equal(fresh.district, 'Arena Riêng')
  assert.equal(fresh.walls.length, 3)
  assert.equal(fresh.shrines.length, 1)
  assert.equal(fresh.trees[0].leaves, 2)
  assert.equal(fresh.bushes[0].leaves, 3)

  assert.ok(removeMapObjectNear(fresh, bush.x, bush.z, 1.5))
  assert.equal(fresh.bushes.length, 0)
  assert.ok(removeMapObjectNear(fresh, shrine.x, shrine.z, 1.5))
  assert.equal(fresh.shrines.length, 0)
  assert.ok(removeMapObjectNear(fresh, pine.x, pine.z, 1.5))
  assert.equal(fresh.trees.length, 0)
})
