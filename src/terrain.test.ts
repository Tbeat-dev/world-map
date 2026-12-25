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
  CITY_WALL_RADIUS,
  CITY_GATE_HALF_SPAN,
  CITY_GATE_CENTER,
  CITY_WALL_VERTICES,
  CITY_BRIDGE,
  CITY_EAST_PIER,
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
import { WORLD_POIS } from './worldData.js';
import { generateContinentData, CHUNK_GRID } from './chunkManager.js';
import { minimapClickToWorld } from './minimap.js';

test('getTerrainHeight is deterministic, continuous, 1920m ocean rim, and alpine peaks >= 80m', () => {
  const seed = 4207;
  setTerrainSeed(seed);
  assert.equal(WORLD_SIZE, 1920);
  assert.equal(CHUNK_GRID, 15);

  const h1 = getTerrainHeight(12.5, 310.0, seed);
  const h2 = getTerrainHeight(12.5, 310.0, seed);
  const hNearby = getTerrainHeight(12.7, 310.0, seed);
  assert.equal(h1, h2);
  assert.ok(Number.isFinite(h1));
  assert.ok(Math.abs(h1 - hNearby) < 0.45, 'adjacent terrain heights should transition smoothly');

  // Outer ocean rim at ~900m
  assert.ok(getTerrainHeight(-900, -900, seed) < -4.0);
  assert.ok(getTerrainHeight(900, 900, seed) < -4.0);
  assert.ok(getTerrainHeight(0, 910, seed) < -4.0);

  // Towering northern alpine peak at Snow Altar (-22, -600)
  const peakH = getTerrainHeight(-22, -600, seed);
  assert.ok(peakH >= 80.0, `expected northern peak >= 80m, got ${peakH.toFixed(2)}m`);
  assert.ok(peakH >= SNOW_HEIGHT, `expected northern peak >= SNOW_HEIGHT (${SNOW_HEIGHT}m)`);
});

test('expanded Cider Lake surrounds the ~320m 3-tier Mondstadt citadel, 115m bridge & East pier', () => {
  const seed = 4207;
  setTerrainSeed(seed);
  assert.equal(CITY_WALL_RADIUS, 160);

  // Check stepped tiers rising South -> North inside (0, -60) citadel
  const y1 = getTerrainHeight(0, 20, seed);     // Tier 1 South Market
  const y2 = getTerrainHeight(0, -100, seed);   // Tier 2 Knights / Windmills
  const y3 = getTerrainHeight(0, -180, seed);   // Tier 3 Cathedral Crown
  assert.ok(Math.abs(y1 - CITY_TIER_Y.tier1) < 0.8, `tier 1 expected ~${CITY_TIER_Y.tier1}, got ${y1.toFixed(2)}`);
  assert.ok(Math.abs(y2 - CITY_TIER_Y.tier2) < 1.0, `tier 2 expected ~${CITY_TIER_Y.tier2}, got ${y2.toFixed(2)}`);
  assert.ok(Math.abs(y3 - CITY_TIER_Y.tier3) < 1.0, `tier 3 expected ~${CITY_TIER_Y.tier3}, got ${y3.toFixed(2)}`);

  // Cider Lake ring around island is submerged deep water
  const southLake = getTerrainHeight(0, 155, seed);
  const eastLake = getTerrainHeight(215, -60, seed);
  const westLake = getTerrainHeight(-215, -60, seed);
  assert.ok(southLake < SEA_LEVEL - 1.5, `south Cider Lake should be deep water, got ${southLake.toFixed(2)}`);
  assert.ok(eastLake < SEA_LEVEL - 1.0, `east Cider Lake should be water, got ${eastLake.toFixed(2)}`);
  assert.ok(westLake < SEA_LEVEL - 1.0, `west Cider Lake should be water, got ${westLake.toFixed(2)}`);
  assert.ok(getLakeDepthMask(0, 155) > 0.7);

  // Main South Stone Bridge length ~115m & piers stand in water at offset x = CITY_BRIDGE.x
  const bridgeLen = CITY_BRIDGE.zEnd - CITY_BRIDGE.zStart;
  assert.equal(bridgeLen, 115, `expected 115m stone bridge, got ${bridgeLen}m`);
  for (const pz of CITY_BRIDGE.piersZ) {
    assert.ok(getTerrainHeight(CITY_BRIDGE.x, pz, seed) < SEA_LEVEL, `bridge pier at (${CITY_BRIDGE.x}, ${pz}) must stand in water`);
  }

  // Secondary East Pier spans water cleanly right from the postern gate threshold
  const eastPierLen = CITY_EAST_PIER.xEnd - CITY_EAST_PIER.xStart;
  assert.equal(eastPierLen, 112);
  assert.ok(getTerrainHeight(158, CITY_EAST_PIER.z, seed) < CITY_EAST_PIER.deckY + 0.4, 'East Pier postern threshold must stay unburied');
  for (const px of CITY_EAST_PIER.piersX) {
    assert.ok(getTerrainHeight(px, CITY_EAST_PIER.z, seed) < SEA_LEVEL, `east pier pile at x=${px} must stand in water`);
  }

  assert.ok(Math.abs(getSettlementFlatten(CITY_CENTER.x, -180, 5.0) - CITY_TIER_Y.tier3) < 0.8);

  // Closed asymmetric 14-vertex Mondstadt fortress polygon & strict cobblestone clipping
  assert.equal(CITY_WALL_VERTICES.length, 14);
  assert.equal(CITY_WALL_VERTICES[0].role, 'gate_east');
  assert.equal(CITY_WALL_VERTICES[CITY_WALL_VERTICES.length - 1].role, 'gate_west');
  assert.equal(CITY_WALL_VERTICES[0].x, CITY_GATE_CENTER.x + CITY_GATE_HALF_SPAN);
  assert.equal(CITY_WALL_VERTICES[CITY_WALL_VERTICES.length - 1].x, CITY_GATE_CENTER.x - CITY_GATE_HALF_SPAN);
  assert.equal(isInsideCityWallPolygon(0, 20), true);
  assert.equal(isInsideCityWallPolygon(168, -60), false);
  assert.equal(isInsideCityWallPolygon(CITY_GATE_CENTER.x, 108), false);
  assert.equal(getCobbleGroundBlend(120, 88), 0, 'cobblestone must not bleed outside wall polygon');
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

  // Main South bridgehead road suppresses grass (offset from CITY_BRIDGE.x = 46 -> (64, 258))
  assert.equal(isOnCobbleRoad(51, 215), true);
  assert.equal(getGrassDensity(51, 215, seed), 0);
});

test('continental mask keeps 1450-1550m mainland, outer ocean, and 3 offshore islands', () => {
  const seed = 4207;
  setTerrainSeed(seed);
  assert.ok(getContinentalMask(0, 0, seed) > 0.8);
  assert.ok(getContinentalMask(900, 900, seed) < 0.05);

  const islands = getIslands(seed);
  assert.equal(islands.length, 3);
  for (const isl of islands) {
    assert.ok(getContinentalMask(isl.x, isl.z, seed) > 0.65);
    assert.ok(getTerrainHeight(isl.x, isl.z, seed) > SEA_LEVEL + 1.0);
  }
});

test('getBiomeAt distinguishes all 5 biomes across the 1920m continent', () => {
  const seed = 4207;
  setTerrainSeed(seed);
  const meadow = getBiomeAt(120, 320, seed);
  const autumn = getBiomeAt(520, -40, seed);
  const highland = getBiomeAt(-22, -520, seed);
  const wetland = getBiomeAt(-500, 40, seed);

  assert.equal(meadow.id, 'meadow');
  assert.equal(autumn.id, 'autumn');
  assert.equal(highland.id, 'highland');
  assert.equal(wetland.id, 'wetland');

  let foundCoast = false;
  for (let z = 540; z <= 820; z += 8) {
    const b = getBiomeAt(92, z, seed);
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
  const riverX = getMainRiverCenterX(180, seed);
  assert.ok(getTerrainHeight(riverX, 180, seed) < SEA_LEVEL + 1.0);

  const bridges = getBridges(seed);
  assert.equal(bridges.length, 3);

  const data = generateContinentData(seed);
  assert.equal(data.chunks.length, CHUNK_GRID * CHUNK_GRID);
  assert.equal(data.landmark.type, 'landmark');
  assert.ok(data.trees.length >= 400);

  for (const t of data.trees) {
    assert.ok(t.y >= 1.2, `tree ${t.type} must not spawn underwater`);
    if (t.type === 'landmark') continue; // Windrise Great Tree sits intentionally at (168, 355)
    assert.equal(
      isInsideCityOrVillage(t.x, t.z),
      false,
      `wild tree ${t.type} at (${t.x.toFixed(1)}, ${t.z.toFixed(1)}) must not spawn inside city/villages/POIs`
    );
    assert.equal(isOnCobbleRoad(t.x, t.z), false, 'wild tree must not block cobblestone roads');
    assert.ok(getTerrainSlope(t.x, t.z, seed) <= 1.2);
  }

  // Trail color contrast check
  const pathX = getPathCenterX(420, seed);
  assert.ok(getPathDistance(pathX, 420, seed) < PATH_HALF_WIDTH);
  const pathCol = getGroundColor(pathX, 420, new THREE.Color(), undefined, seed);
  assert.ok(Number.isFinite(pathCol.r));
});

test('minimapClickToWorld supports both 1920m full continent and 500m zoom window', () => {
  const centerFull = minimapClickToWorld(80, 80, 160, 160);
  assert.equal(centerFull.x, 0);
  assert.equal(centerFull.z, 0);
  const tlFull = minimapClickToWorld(0, 0, 160, 160);
  assert.equal(tlFull.x, -WORLD_SIZE / 2);
  assert.equal(tlFull.z, -WORLD_SIZE / 2);

  // 500m zoomed window centered at (200, 300)
  const zCenter = minimapClickToWorld(80, 80, 160, 160, 500, 200, 300);
  assert.equal(zCenter.x, 200);
  assert.equal(zCenter.z, 300);
  const zTL = minimapClickToWorld(0, 0, 160, 160, 500, 200, 300);
  assert.equal(zTL.x, -50);
  assert.equal(zTL.z, 50);
});
