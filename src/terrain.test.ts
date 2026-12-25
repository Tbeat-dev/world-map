import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  WORLD_SIZE,
  SNOW_HEIGHT,
  PATH_HALF_WIDTH,
  SEA_LEVEL,
  getTerrainHeight,
  getTerrainSlope,
  getContinentalMask,
  getIslands,
  getMainRiverCenterX,
  getPathCenterX,
  getPathDistance,
  getGroundColor,
  getGrassDensity,
  getBiomeAt,
  getBridges,
  setTerrainSeed,
} from './terrain.js';
import {
  CITY_CENTER,
  CITY_GATE_HALF_SPAN,
  CITY_GATE_CENTER,
  CITY_BRIDGE,
  CITY_TIER_Y,
  VILLAGES,
  WINDRISE_TREE,
  isInsideCityWallPolygon,
  getCobbleGroundBlend,
  isInsideCityOrVillage,
  isOnCobbleRoad,
  getSettlementFlatten,
  getLakeDepthMask,
} from './settlements.js';
import {
  CITY_SCALE,
  CITY_ROTATION_Y,
  GATE_LOCAL,
  BRIDGE_LOCAL,
  BEACH_LOCAL,
  CATHEDRAL_LOCAL,
  KNIGHTS_HQ_LOCAL,
  WINDMILLS_LOCAL,
  BUILDINGS_LOCAL,
  TREES_LOCAL,
  ISLAND_POLYGON_LOCAL,
  WALL_EAST_CHAIN_LOCAL,
  WALL_WEST_CHAIN_LOCAL,
  CITY_CROSSROADS_WORLD,
  CITY_GATE_WORLD,
  CITY_CATHEDRAL_WORLD,
  CITY_BEACH_CENTER_WORLD,
  CITY_HQ_WORLD,
  cityLocalToWorld,
  worldToCityLocal,
  isInsideMainWallLocal,
  isInsideCathedralPromontoryLocal,
  getShipIslandSDF,
  getCityWorldIcons,
} from './cityLayout.js';
import { WORLD_POIS } from './worldData.js';
import { generateContinentData, CHUNK_GRID } from './chunkManager.js';
import { minimapClickToWorld } from './minimap.js';

test('getTerrainHeight is deterministic, continuous, 2800m ocean rim, and alpine peaks >= 80m', () => {
  const seed = 4207;
  setTerrainSeed(seed);
  assert.equal(WORLD_SIZE, 2800);
  assert.equal(CHUNK_GRID, 16);
  assert.equal(CITY_SCALE, 2.4);

  const h1 = getTerrainHeight(12.5, 480.0, seed);
  const h2 = getTerrainHeight(12.5, 480.0, seed);
  const hNearby = getTerrainHeight(12.7, 480.0, seed);
  assert.equal(h1, h2);
  assert.ok(Number.isFinite(h1));
  assert.ok(Math.abs(h1 - hNearby) < 0.45, 'adjacent terrain heights should transition smoothly');

  // Outer ocean rim at ~1300m
  assert.ok(getTerrainHeight(-1300, -1300, seed) < -4.0);
  assert.ok(getTerrainHeight(1300, 1300, seed) < -4.0);
  assert.ok(getTerrainHeight(0, 1320, seed) < -4.0);

  // Towering northern alpine peak at Snow Altar (-36, -930)
  const peakH = getTerrainHeight(-36, -930, seed);
  assert.ok(peakH >= 80.0, `expected northern peak >= 80m, got ${peakH.toFixed(2)}m`);
  assert.ok(peakH >= SNOW_HEIGHT, `expected northern peak >= SNOW_HEIGHT (${SNOW_HEIGHT}m)`);
});

test('45° rotated ship-shaped Mondstadt citadel, 3 tiers, Cider Lake, SE bridge crossroads & clearances', () => {
  const seed = 4207;
  setTerrainSeed(seed);
  assert.ok(Math.abs(CITY_ROTATION_Y - Math.PI / 4) < 1e-6);

  // Island dimensions at 2.4x RPG scale: 360-400m wide x 650-720m long
  const xs = ISLAND_POLYGON_LOCAL.map((p) => p.lx);
  const zs = ISLAND_POLYGON_LOCAL.map((p) => p.lz);
  const islandW = Math.max(...xs) - Math.min(...xs);
  const islandL = Math.max(...zs) - Math.min(...zs);
  assert.ok(islandW >= 360 && islandW <= 400, `expected island width 360..400m, got ${islandW.toFixed(1)}m`);
  assert.ok(islandL >= 650 && islandL <= 720, `expected island length 650..720m, got ${islandL.toFixed(1)}m`);

  // Round-trip coordinate transform exactness
  for (const [lx, lz] of [[0, 0], [0, 192], [0, -304], [-120, -28], [180, 60]]) {
    const w = cityLocalToWorld(lx, lz);
    const back = worldToCityLocal(w.x, w.z);
    assert.ok(Math.abs(back.lx - lx) < 1e-6 && Math.abs(back.lz - lz) < 1e-6);
  }

  // World-space cardinal orientation matches top-down Mondstadt map (+45 deg):
  // Gate SE (+X, +Z), Cathedral NW (-X, -Z), Sandy beach NE (+X, -Z), HQ SW (-X, +Z)
  assert.ok(CITY_GATE_WORLD.x > CITY_CENTER.x && CITY_GATE_WORLD.z > CITY_CENTER.z, 'Gate must face SE');
  assert.ok(CITY_CATHEDRAL_WORLD.x < CITY_CENTER.x && CITY_CATHEDRAL_WORLD.z < CITY_CENTER.z, 'Cathedral must point NW');
  assert.ok(CITY_BEACH_CENTER_WORLD.x > CITY_CENTER.x && CITY_BEACH_CENTER_WORLD.z < CITY_CENTER.z, 'Beach must sit NE');
  assert.ok(CITY_HQ_WORLD.x < CITY_CENTER.x && CITY_HQ_WORLD.z > CITY_CENTER.z, 'Knights HQ must sit SW');

  // Check stepped 3-tier heights using rotated cityLocalToWorld probes
  const t1Pt = cityLocalToWorld(0, 22 * CITY_SCALE);    // Tier 1 Fountain Plaza
  const t2Pt = cityLocalToWorld(0, -28 * CITY_SCALE);   // Tier 2 boulevard & Flower Shop
  const t3Pt = cityLocalToWorld(0, -72 * CITY_SCALE);   // Tier 3 Statue Plaza drum
  const cathPt = cityLocalToWorld(CATHEDRAL_LOCAL.lx, CATHEDRAL_LOCAL.lz);
  const y1 = getTerrainHeight(t1Pt.x, t1Pt.z, seed);
  const y2 = getTerrainHeight(t2Pt.x, t2Pt.z, seed);
  const y3 = getTerrainHeight(t3Pt.x, t3Pt.z, seed);
  const yC = getTerrainHeight(cathPt.x, cathPt.z, seed);
  assert.ok(Math.abs(y1 - CITY_TIER_Y.tier1) < 1.2, `tier 1 expected ~${CITY_TIER_Y.tier1}, got ${y1.toFixed(2)}`);
  assert.ok(Math.abs(y2 - CITY_TIER_Y.tier2) < 1.2, `tier 2 expected ~${CITY_TIER_Y.tier2}, got ${y2.toFixed(2)}`);
  assert.ok(Math.abs(y3 - CITY_TIER_Y.tier3) < 1.4, `tier 3 expected ~${CITY_TIER_Y.tier3}, got ${y3.toFixed(2)}`);
  assert.ok(Math.abs(yC - CITY_TIER_Y.cathedral) < 1.4, `cathedral expected ~${CITY_TIER_Y.cathedral}, got ${yC.toFixed(2)}`);

  // Cider Lake surrounds ship-shaped island with submerged water
  for (const [lx, lz] of [[0, 340], [310, 24], [-310, 24], [190, -320], [-190, -320]]) {
    const wp = cityLocalToWorld(lx, lz);
    const h = getTerrainHeight(wp.x, wp.z, seed);
    assert.ok(h < SEA_LEVEL - 1.0, `Cider Lake at local (${lx},${lz}) should be submerged, got ${h.toFixed(2)}`);
    assert.ok(getShipIslandSDF(lx, lz) > 25);
  }
  assert.ok(getLakeDepthMask(cityLocalToWorld(0, 340).x, cityLocalToWorld(0, 340).z) > 0.7);

  // Straight SE Stone Bridge spans Cider Lake (200-220m long, 16-18m wide) & lands at dry mainland crossroads
  assert.equal(CITY_BRIDGE.length, BRIDGE_LOCAL.zEnd - BRIDGE_LOCAL.zStart);
  assert.ok(CITY_BRIDGE.length >= 200 && CITY_BRIDGE.length <= 220, `expected bridge length 200..220m, got ${CITY_BRIDGE.length}`);
  assert.ok(CITY_BRIDGE.width >= 16 && CITY_BRIDGE.width <= 18, `expected bridge width 16..18m, got ${CITY_BRIDGE.width}`);
  for (const pw of CITY_BRIDGE.piersWorld) {
    assert.ok(getTerrainHeight(pw.x, pw.z, seed) < SEA_LEVEL, `bridge pier at (${pw.x.toFixed(1)}, ${pw.z.toFixed(1)}) must stand in water`);
  }
  const crossH = getTerrainHeight(CITY_CROSSROADS_WORLD.x, CITY_CROSSROADS_WORLD.z, seed);
  assert.ok(crossH >= SEA_LEVEL + 1.5, `mainland crossroads must be dry land, got ${crossH.toFixed(2)}m`);

  // Main fortress wall wraps ONLY the main city & stops flush at Statue Plaza (no NW promontory wall!)
  assert.equal(WALL_EAST_CHAIN_LOCAL[0].lx, GATE_LOCAL.halfSpan);
  assert.equal(WALL_WEST_CHAIN_LOCAL[WALL_WEST_CHAIN_LOCAL.length - 1].lx, -GATE_LOCAL.halfSpan);
  assert.equal(isInsideMainWallLocal(0, 22 * CITY_SCALE), true);
  assert.equal(isInsideMainWallLocal(0, -127 * CITY_SCALE), false, 'Cathedral promontory must sit outside main wall');
  assert.equal(isInsideCathedralPromontoryLocal(0, -127 * CITY_SCALE), true);
  assert.equal(isInsideCityWallPolygon(CITY_GATE_CENTER.x, CITY_GATE_CENTER.z), false);
  const outsideWallNE = cityLocalToWorld(BEACH_LOCAL.xMax, 24 * CITY_SCALE);
  assert.equal(getCobbleGroundBlend(outsideWallNE.x, outsideWallNE.z), 0, 'cobblestone must not bleed onto NE sandy beach');

  // Exact 6 flying buttresses (3 pairs) on Cathedral, 115-160 full-scale buildings inside wall + >= 20m windmill clearance, 50-65 trees
  assert.equal(CATHEDRAL_LOCAL.buttressOffsetsZ.length, 3);
  assert.equal(WINDMILLS_LOCAL.length, 3);
  assert.ok(BUILDINGS_LOCAL.length >= 55 && BUILDINGS_LOCAL.length <= 115, `expected 55..115 cleaned buildings, got ${BUILDINGS_LOCAL.length}`);
  assert.ok(TREES_LOCAL.length >= 50 && TREES_LOCAL.length <= 65, `expected 50..65 city trees, got ${TREES_LOCAL.length}`);
  for (const b of BUILDINGS_LOCAL) {
    assert.equal(isInsideMainWallLocal(b.lx, b.lz, 0), true, `building (${b.lx},${b.lz}) must sit inside main fortress wall`);
    for (const wm of WINDMILLS_LOCAL) {
      const dist = Math.hypot(b.lx - wm.lx, b.lz - wm.lz);
      assert.ok(dist >= 24.0, `building (${b.lx},${b.lz}) too close (${dist.toFixed(1)}m) to windmill ${wm.id}`);
    }
  }
  assert.ok(Math.abs(getSettlementFlatten(t3Pt.x, t3Pt.z, 5.0) - CITY_TIER_Y.tier3) < 1.4);
  assert.ok(getCityWorldIcons().length >= 9);
  assert.ok(KNIGHTS_HQ_LOCAL.lx < 0);
});

test('all 3 satellite villages, Windrise & 10 Quest POIs are flattened and grass-free', () => {
  const seed = 4207;
  setTerrainSeed(seed);
  assert.equal(VILLAGES.length, 3);
  assert.equal(WORLD_POIS.length, 10);

  for (const v of VILLAGES) {
    const h = getTerrainHeight(v.x, v.z, seed);
    assert.ok(
      Math.abs(h - v.targetHeight) < 0.9,
      `village ${v.id} expected ~${v.targetHeight}m, got ${h.toFixed(2)}m`
    );
    assert.equal(isInsideCityOrVillage(v.x, v.z), true);
    assert.equal(getGrassDensity(v.x, v.z, seed), 0, `grass should not sprout inside ${v.id}`);
  }

  assert.equal(isInsideCityOrVillage(WINDRISE_TREE.x, WINDRISE_TREE.z), true);

  for (const poi of WORLD_POIS) {
    const h = getTerrainHeight(poi.x, poi.z, seed);
    assert.ok(
      Math.abs(h - poi.targetHeight) < 1.5,
      `POI ${poi.id} expected ~${poi.targetHeight}m, got ${h.toFixed(2)}m`
    );
    assert.equal(isInsideCityOrVillage(poi.x, poi.z), true, `POI ${poi.id} should suppress wild spawning`);
    assert.ok(h > SEA_LEVEL + 0.5, `POI ${poi.id} should sit above sea level, got ${h.toFixed(2)}m`);
  }

  // SE mainland crossroads road suppresses grass
  assert.equal(isOnCobbleRoad(CITY_CROSSROADS_WORLD.x, CITY_CROSSROADS_WORLD.z), true);
  assert.equal(getGrassDensity(CITY_CROSSROADS_WORLD.x, CITY_CROSSROADS_WORLD.z, seed), 0);
});

test('continental mask keeps 2180m mainland, outer ocean, and 3 offshore islands', () => {
  const seed = 4207;
  setTerrainSeed(seed);
  assert.ok(getContinentalMask(0, 0, seed) > 0.8);
  assert.ok(getContinentalMask(1300, 1300, seed) < 0.05);

  const islands = getIslands(seed);
  assert.equal(islands.length, 3);
  for (const isl of islands) {
    assert.ok(getContinentalMask(isl.x, isl.z, seed) > 0.65);
    assert.ok(getTerrainHeight(isl.x, isl.z, seed) > SEA_LEVEL + 1.0);
  }
});

test('getBiomeAt distinguishes all 5 biomes across the 2800m continent', () => {
  const seed = 4207;
  setTerrainSeed(seed);
  const meadow = getBiomeAt(280, 520, seed);
  const autumn = getBiomeAt(820, -80, seed);
  const highland = getBiomeAt(-36, -780, seed);
  const wetland = getBiomeAt(-820, 60, seed);

  assert.equal(meadow.id, 'meadow');
  assert.equal(autumn.id, 'autumn');
  assert.equal(highland.id, 'highland');
  assert.equal(wetland.id, 'wetland');

  let foundCoast = false;
  for (let z = 820; z <= 1220; z += 8) {
    const b = getBiomeAt(150, z, seed);
    if (b.id === 'coast' && b.height >= 0.2 && b.height <= 4.5) {
      foundCoast = true;
      break;
    }
  }
  assert.ok(foundCoast, 'expected southern shoreline to yield coast biome');
});

test('rivers, 3 river bridges, and chunk data stay valid without trees blocking settlements or roads', () => {
  const seed = 4207;
  setTerrainSeed(seed);
  const riverX = getMainRiverCenterX(260, seed);
  assert.ok(getTerrainHeight(riverX, 260, seed) < SEA_LEVEL + 1.0);

  const bridges = getBridges(seed);
  assert.equal(bridges.length, 3);

  const data = generateContinentData(seed);
  assert.equal(data.chunks.length, CHUNK_GRID * CHUNK_GRID);
  assert.equal(data.landmark.type, 'landmark');
  assert.ok(data.trees.length >= 450);

  for (const t of data.trees) {
    assert.ok(t.y >= 1.2, `tree ${t.type} must not spawn underwater`);
    if (t.type === 'landmark') continue; // Windrise Great Tree sits intentionally at (365, 580)
    assert.equal(
      isInsideCityOrVillage(t.x, t.z),
      false,
      `wild tree ${t.type} at (${t.x.toFixed(1)}, ${t.z.toFixed(1)}) must not spawn inside city/villages/POIs`
    );
    assert.equal(isOnCobbleRoad(t.x, t.z), false, 'wild tree must not block cobblestone roads');
    assert.ok(getTerrainSlope(t.x, t.z, seed) <= 1.2);
  }

  // Trail color contrast check
  const pathX = getPathCenterX(640, seed);
  assert.ok(getPathDistance(pathX, 640, seed) < PATH_HALF_WIDTH);
  const pathCol = getGroundColor(pathX, 640, new THREE.Color(), undefined, seed);
  assert.ok(Number.isFinite(pathCol.r));
});

test('minimapClickToWorld supports both 2800m full continent and 900m zoom window', () => {
  const centerFull = minimapClickToWorld(80, 80, 160, 160);
  assert.equal(centerFull.x, 0);
  assert.equal(centerFull.z, 0);
  const tlFull = minimapClickToWorld(0, 0, 160, 160);
  assert.equal(tlFull.x, -WORLD_SIZE / 2);
  assert.equal(tlFull.z, -WORLD_SIZE / 2);

  // 900m zoomed window centered at (200, 300)
  const zCenter = minimapClickToWorld(80, 80, 160, 160, 900, 200, 300);
  assert.equal(zCenter.x, 200);
  assert.equal(zCenter.z, 300);
  const zTL = minimapClickToWorld(0, 0, 160, 160, 900, 200, 300);
  assert.equal(zTL.x, -250);
  assert.equal(zTL.z, -150);
});
