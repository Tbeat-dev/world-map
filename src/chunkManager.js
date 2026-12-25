import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createSeededRng } from './layout.js';
import {
  WORLD_SIZE,
  WORLD_HALF,
  CHUNK_SIZE,
  CHUNK_GRID,
  TERRAIN_SEG_HIGH,
  TERRAIN_SEG_LOW,
  TERRAIN_LOD_NEAR_DIST,
  PATH_HALF_WIDTH,
  SNOW_HEIGHT,
  GRASS_LOD_RADIUS,
  TREE_FULL_RADIUS,
  TREE_PROXY_RADIUS,
} from './worldConfig.js';
import {
  createTerrainChunkMesh,
  getBiomeAt,
  getBridges,
  getGrassDensity,
  getGroundColor,
  getPathDistance,
  getRiverInfo,
  getTerrainHeight,
  getTerrainNormal,
  getTerrainSlope,
  isNearBridge,
  fbm2D,
} from './terrain.js';
import {
  WINDRISE_TREE,
  getLakeDepthMask,
  isInsideCityOrVillage,
  isNearCityBridge,
  isOnCobbleRoad,
} from './settlements.js';
import { createGrassMaterial, createStarTuftGeometry } from './grass.js';
import {
  buildBroadleafSkeleton,
  buildPineTree,
  createBridgeMesh,
  createFoliageMaterial,
  createLeafCardGeometry,
  createPineCardGeometry,
} from './trees.js';

export { CHUNK_SIZE, CHUNK_GRID, GRASS_LOD_RADIUS, TREE_FULL_RADIUS, TREE_PROXY_RADIUS };

const GRASS_POOL_CAP = {
  a: 5200,
  b: 5200,
  flower: 2200,
  reed: 1400,
};

const MACRO_CELL_SIZE = 320; // 6x6 macro cells across 1920m for ultra-low draw-call tree LOD

/**
 * Pure placement planner for the 1920x1920m Quest-scale continent across all 5 biomes.
 * Grass is generated lazily per chunk when camera enters < 160m so boot stays instant!
 */
export function generateContinentData(seed = 4207) {
  const rng = createSeededRng(seed + 101);
  const chunks = [];

  for (let iz = 0; iz < CHUNK_GRID; iz++) {
    for (let ix = 0; ix < CHUNK_GRID; ix++) {
      const cx = (ix - CHUNK_GRID / 2 + 0.5) * CHUNK_SIZE;
      const cz = (iz - CHUNK_GRID / 2 + 0.5) * CHUNK_SIZE;
      chunks.push({
        key: `${ix}_${iz}`,
        ix,
        iz,
        cx,
        cz,
        trees: [],
        rocks: [],
        grassLoaded: false,
        grassA: [],
        grassB: [],
        flowers: [],
        reeds: [],
      });
    }
  }

  const getChunk = (wx, wz) => {
    const ix = Math.floor((wx + WORLD_HALF) / CHUNK_SIZE);
    const iz = Math.floor((wz + WORLD_HALF) / CHUNK_SIZE);
    if (ix < 0 || ix >= CHUNK_GRID || iz < 0 || iz >= CHUNK_GRID) return null;
    return chunks[iz * CHUNK_GRID + ix];
  };

  // 1. Place Hero Landmark Windrise Great Tree (~240m SE of Cider Lake shore)
  const landmarkX = WINDRISE_TREE.x;
  const landmarkZ = WINDRISE_TREE.z;
  const landmark = {
    type: 'landmark',
    x: landmarkX,
    y: getTerrainHeight(landmarkX, landmarkZ, seed),
    z: landmarkZ,
    scale: 1.55,
    rotation: rng() * Math.PI * 2,
    canopyRadius: 9.8,
    trunkRadius: 1.45,
    seed: Math.floor(rng() * 100000),
  };

  const allTrees = [landmark];
  getChunk(landmark.x, landmark.z)?.trees.push(landmark);

  const isInHeroSightline = (x, z) => {
    // Keep wide opening corridor from South Bridgehead toward Citadel unobstructed
    if (z > 195 && z < 340 && Math.abs(x) < 42) return true;
    return Math.hypot(x - landmarkX, z - landmarkZ) < 22.0;
  };

  // Spatial hash for fast O(1) trunk spacing check across 1920m
  const cellSize = 18;
  const spatial = new Map();
  const addSpatial = (t) => {
    const key = `${Math.floor(t.x / cellSize)}_${Math.floor(t.z / cellSize)}`;
    let arr = spatial.get(key);
    if (!arr) { arr = []; spatial.set(key, arr); }
    arr.push(t);
  };
  const tooClose = (x, z, minDist) => {
    const gx = Math.floor(x / cellSize);
    const gz = Math.floor(z / cellSize);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const arr = spatial.get(`${gx + dx}_${gz + dz}`);
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const other = arr[i];
          const req = other.type === 'landmark' ? Math.max(minDist, 20.0) : minDist;
          if (Math.hypot(x - other.x, z - other.z) < req) return true;
        }
      }
    }
    return false;
  };
  addSpatial(landmark);

  // 2. Populate ~620 lush biome-authentic trees across the 1920m continent
  const targetTrees = 620;
  let attempts = 0;
  while (allTrees.length < targetTrees && attempts < 11000) {
    attempts++;
    const x = (rng() - 0.5) * (WORLD_SIZE - 260);
    const z = (rng() - 0.5) * (WORLD_SIZE - 260);

    const h = getTerrainHeight(x, z, seed);
    if (h < 1.8 || h > SNOW_HEIGHT - 3.0) continue;

    if (isInsideCityOrVillage(x, z, 10.0)) continue;
    if (isOnCobbleRoad(x, z, 5.5)) continue;
    if (isNearCityBridge(x, z, 12.0)) continue;
    if (getLakeDepthMask(x, z) > 0.05) continue;

    const rInfo = getRiverInfo(x, z, seed);
    if (rInfo.frac < 1.32) continue;
    if (isNearBridge(x, z, 14.0, seed)) continue;
    if (getPathDistance(x, z, seed) < PATH_HALF_WIDTH + 4.5) continue;
    if (getTerrainSlope(x, z, seed) > 0.36) continue;
    if (isInHeroSightline(x, z)) continue;

    const grove = fbm2D(x * 0.0085 + 3.3, z * 0.0085 - 1.9, seed + 503);
    if (grove < 0.31 && attempts < 7500) continue;

    const biome = getBiomeAt(x, z, seed).id;
    if (biome === 'coast' && h < 3.6 && rng() < 0.72) continue;

    let type = 'oak';
    let minSpace = 13.5;
    if (biome === 'autumn') {
      type = rng() < 0.56 ? 'autumnGold' : 'autumnRed';
      minSpace = 13.0;
    } else if (biome === 'highland') {
      type = h > 40.0 ? 'pineSnow' : 'pine';
      minSpace = 11.5;
    } else if (biome === 'wetland') {
      type = rng() < 0.35 ? 'pine' : 'oak';
      minSpace = 13.0;
    } else if (biome === 'coast') {
      type = rng() < 0.45 ? 'pine' : 'oak';
      minSpace = 19.0;
    } else {
      type = rng() < 0.34 ? 'pine' : 'oak';
      minSpace = 14.5;
    }

    if (tooClose(x, z, minSpace)) continue;

    const scale =
      type === 'pine' || type === 'pineSnow'
        ? 1.15 + rng() * 0.75
        : 1.08 + rng() * 0.65;

    const tree = {
      type,
      x,
      y: h,
      z,
      scale,
      rotation: rng() * Math.PI * 2,
      canopyRadius: (type === 'pine' || type === 'pineSnow' ? 2.8 : 3.8) * scale,
      trunkRadius: (type === 'pine' || type === 'pineSnow' ? 0.38 : 0.48) * scale,
      seed: Math.floor(rng() * 100000),
    };

    allTrees.push(tree);
    addSpatial(tree);
    getChunk(x, z)?.trees.push(tree);
  }

  // 3. Populate ~360 boulders across coastlines, highlands, wetlands & trails
  const rocks = [];
  let rAttempts = 0;
  while (rocks.length < 360 && rAttempts < 5200) {
    rAttempts++;
    const x = (rng() - 0.5) * (WORLD_SIZE - 220);
    const z = (rng() - 0.5) * (WORLD_SIZE - 220);
    const h = getTerrainHeight(x, z, seed);
    if (h < -2.0 || h > SNOW_HEIGHT + 12) continue;
    if (isInsideCityOrVillage(x, z, 6.0)) continue;
    if (isOnCobbleRoad(x, z, 4.0)) continue;
    if (isNearCityBridge(x, z, 8.0)) continue;
    if (isNearBridge(x, z, 6.0, seed)) continue;
    if (getPathDistance(x, z, seed) < PATH_HALF_WIDTH + 1.5) continue;
    if (tooClose(x, z, 4.0)) continue;

    const biome = getBiomeAt(x, z, seed).id;
    const isCoastal = biome === 'coast' || h < 2.2;
    const isHighland = biome === 'highland';
    const radius = isHighland ? 1.5 + rng() * 3.0 : isCoastal ? 1.2 + rng() * 2.2 : 0.8 + rng() * 1.4;

    const rock = {
      x,
      y: h,
      z,
      radius,
      scaleX: radius * (0.9 + rng() * 0.55),
      scaleY: radius * (isHighland ? 0.85 + rng() * 0.55 : 0.48 + rng() * 0.35),
      scaleZ: radius * (0.9 + rng() * 0.55),
      rotY: rng() * Math.PI * 2,
      tiltX: (rng() - 0.5) * 0.28,
      tiltZ: (rng() - 0.5) * 0.28,
      shade: isHighland ? 0.78 + rng() * 0.22 : 0.88 + rng() * 0.2,
    };
    rocks.push(rock);
    getChunk(x, z)?.rocks.push(rock);
  }

  return {
    seed,
    chunks,
    landmark,
    trees: allTrees,
    rocks,
    bridges: getBridges(seed),
  };
}

/**
 * Lazily populate 3D swaying grass, wildflowers & riverside reeds inside ONE 128x128m chunk
 * the first time the camera approaches (< 115m fade radius). Zero wasted memory or boot lag!
 */
function ensureChunkGrass(ch, seed) {
  if (ch.grassLoaded) return;
  ch.grassLoaded = true;

  const startX = ch.cx - CHUNK_SIZE * 0.5;
  const startZ = ch.cz - CHUNK_SIZE * 0.5;
  const hCenter = getTerrainHeight(ch.cx, ch.cz, seed);
  // Quick reject deep ocean or high snow peaks
  if (hCenter < -12.0 || hCenter > 56.0) return;

  const rng = createSeededRng(seed + ch.ix * 733 + ch.iz * 1997);
  const tmpColor = new THREE.Color();
  const grassStep = 3.1;

  for (let gz = 0; gz < CHUNK_SIZE; gz += grassStep) {
    for (let gx = 0; gx < CHUNK_SIZE; gx += grassStep) {
      const x = startX + gx + (0.1 + rng() * 0.8) * grassStep;
      const z = startZ + gz + (0.1 + rng() * 0.8) * grassStep;
      const h = getTerrainHeight(x, z, seed);
      if (h < -0.2) continue;

      const rInfo = getRiverInfo(x, z, seed);
      const nearSeaShore = h >= -0.08 && h <= 1.65;
      const nearRiverShore = rInfo.frac >= 0.86 && rInfo.frac <= 1.38 && h >= -0.1 && h <= 5.5;
      if ((nearSeaShore || nearRiverShore) && rng() < (nearRiverShore ? 0.35 : 0.14)) {
        if (!isNearBridge(x, z, 3.0, seed)) {
          getGroundColor(x, z, tmpColor, undefined, seed);
          ch.reeds.push({
            x, y: h - 0.08, z,
            rotY: rng() * Math.PI * 2,
            scaleXZ: 1.0 + rng() * 0.55,
            scaleY: 1.15 + rng() * 0.7,
            r: tmpColor.r, g: tmpColor.g, b: tmpColor.b,
            phase: rng(), tintShift: (rng() - 0.5) * 0.4,
          });
        }
        continue;
      }

      const density = getGrassDensity(x, z, seed);
      if (density <= 0.05) continue;
      if (rng() > 0.32 + density * 0.82) continue;

      getGroundColor(x, z, tmpColor, undefined, seed);
      const biome = getBiomeAt(x, z, seed).id;
      const isFlower = biome !== 'highland' && biome !== 'coast' && density > 0.35 && rng() < 0.16;
      const baseScale = isFlower ? 1.05 + rng() * 0.45 : 1.0 + rng() * 0.55;
      const heightBoost = (0.82 + density * 0.5) * (isFlower ? 1.15 : 1.0);

      const item = {
        x, y: h - 0.06, z,
        rotY: rng() * Math.PI * 2,
        scaleXZ: baseScale * (0.95 + rng() * 0.3),
        scaleY: baseScale * heightBoost,
        r: tmpColor.r, g: tmpColor.g, b: tmpColor.b,
        phase: rng(), tintShift: (rng() - 0.5) * 0.45,
      };
      if (isFlower) ch.flowers.push(item);
      else if (rng() < 0.5) ch.grassA.push(item);
      else ch.grassB.push(item);
    }
  }
}

/**
 * Manage the 15x15 chunk terrain LOD system (with 4.5m skirts),
 * lazy reusable grass pools (< 115m), macro-cell tree LOD (full < 420m, proxy 420..860m),
 * always-visible Windrise Great Tree landmark, rocks, bridges, and blob shadows.
 */
export function createChunkManager(textures, seed = 4207) {
  const data = generateContinentData(seed);
  const rootGroup = new THREE.Group();
  rootGroup.name = 'continent_root';

  const terrainGroup = new THREE.Group();
  terrainGroup.name = 'terrain_chunks';
  rootGroup.add(terrainGroup);

  // 1. Build 15x15 terrain chunks with ONE shared Lambert material + 4.5m downward skirts!
  const terrainMat = new THREE.MeshLambertMaterial({
    map: textures.groundDetail,
    vertexColors: true,
    color: 0xffffff,
  });
  const terrainEntries = [];
  const terrainGeos = [];
  for (const ch of data.chunks) {
    const cxIdx = ch.ix - CHUNK_GRID / 2 + 0.5;
    const czIdx = ch.iz - CHUNK_GRID / 2 + 0.5;
    const lowMesh = createTerrainChunkMesh(cxIdx, czIdx, CHUNK_SIZE, TERRAIN_SEG_LOW, terrainMat, seed);
    terrainGroup.add(lowMesh);
    terrainGeos.push(lowMesh.geometry);

    // Only build high-res mesh for non-deep-ocean chunks (big boot/memory win!)
    const hCenter = getTerrainHeight(ch.cx, ch.cz, seed);
    const hasLand = hCenter > -10.5 ||
      getTerrainHeight(ch.cx - 48, ch.cz - 48, seed) > -8.0 ||
      getTerrainHeight(ch.cx + 48, ch.cz + 48, seed) > -8.0;
    let highMesh = null;
    if (hasLand) {
      highMesh = createTerrainChunkMesh(cxIdx, czIdx, CHUNK_SIZE, TERRAIN_SEG_HIGH, terrainMat, seed);
      highMesh.visible = false;
      terrainGroup.add(highMesh);
      terrainGeos.push(highMesh.geometry);
    }

    terrainEntries.push({ cx: ch.cx, cz: ch.cz, highMesh, lowMesh });
  }

  // 2. Build river bridges (wooden + stone arched bridge near Crossroads Watchpost)
  const bridgeGroup = new THREE.Group();
  bridgeGroup.name = 'bridges';
  const stoneMat = new THREE.MeshLambertMaterial({ map: textures.castleStone, color: 0xded8c8 });
  const cobbleMat = new THREE.MeshLambertMaterial({ map: textures.cobblestone, color: 0xffffff });
  for (const spec of data.bridges) {
    if (spec.stone) {
      const g = new THREE.Group();
      g.position.set(spec.x, spec.deckY, spec.z);
      g.rotation.y = spec.rotY;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(spec.length, 1.0, spec.width), cobbleMat);
      g.add(deck);
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(spec.length, 1.2, 0.8), stoneMat);
        rail.position.set(0, 0.9, side * (spec.width * 0.5 - 0.4));
        g.add(rail);
      }
      for (const px of [-spec.length * 0.3, spec.length * 0.3]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(2.6, 8.5, spec.width + 0.8), stoneMat);
        pier.position.set(px, -4.4, 0);
        g.add(pier);
      }
      bridgeGroup.add(g);
    } else {
      bridgeGroup.add(createBridgeMesh(spec, textures.bridgeWood));
    }
  }
  rootGroup.add(bridgeGroup);

  // 3. Shared tree materials & base geometries
  const barkMat = new THREE.MeshLambertMaterial({ map: textures.bark, vertexColors: true, color: 0xffffff });
  const leafClusterGeo = createLeafCardGeometry(1.0, 0.0);
  const pineCardGeo = createPineCardGeometry();
  const foliageMaterials = new Map();
  const variantTexMap = {
    oak: { tex: textures.broadleaf, isPine: false },
    landmark: { tex: textures.landmarkLeaf, isPine: false },
    autumnGold: { tex: textures.autumnLeafGold, isPine: false },
    autumnRed: { tex: textures.autumnLeafRed, isPine: false },
    pine: { tex: textures.pineBough, isPine: true },
    pineSnow: { tex: textures.pineSnowBough, isPine: true },
  };
  for (const [variant, cfg] of Object.entries(variantTexMap)) {
    foliageMaterials.set(variant, createFoliageMaterial(cfg.tex, variant));
  }

  const dummy = new THREE.Object3D();
  const treeDisposables = [];

  // Helper to assemble trunks + foliage InstancedMeshes for a list of trees into a target Group
  function buildTreeBatchGroup(trees, targetGroup, namePrefix) {
    const woodParts = [];
    const buckets = { oak: [], landmark: [], autumnGold: [], autumnRed: [], pine: [], pineSnow: [] };

    for (const tree of trees) {
      if (tree.type === 'pine' || tree.type === 'pineSnow') {
        buildPineTree(tree, woodParts, buckets[tree.type]);
        continue;
      }
      const isLandmark = tree.type === 'landmark';
      const { lobes, globalCenter, rng } = buildBroadleafSkeleton(tree, woodParts, isLandmark);
      const list = buckets[tree.type];
      const treePhase = rng();
      const tr = isLandmark ? 1.0 : 0.9 + rng() * 0.2;
      const tg = isLandmark ? 1.0 : 0.92 + rng() * 0.16;
      const tb = isLandmark ? 1.0 : 0.86 + rng() * 0.2;
      let minY = Infinity, maxY = -Infinity;
      for (const l of lobes) {
        minY = Math.min(minY, l.center.y - l.radius);
        maxY = Math.max(maxY, l.center.y + l.radius);
      }
      const spanY = Math.max(1, maxY - minY);
      for (const lobe of lobes) {
        const cardsInLobe = isLandmark ? 12 : 5;
        for (let i = 0; i < cardsInLobe; i++) {
          const u = rng() * 2 - 1;
          const theta = rng() * Math.PI * 2;
          const radScale = i < 2 ? 0.25 + rng() * 0.25 : 0.52 + rng() * 0.44;
          const sr = Math.sqrt(Math.max(0, 1 - u * u));
          const py = lobe.center.y + u * lobe.radius * radScale * 0.78;
          list.push({
            x: lobe.center.x + sr * Math.cos(theta) * lobe.radius * radScale,
            y: py,
            z: lobe.center.z + sr * Math.sin(theta) * lobe.radius * radScale,
            rotX: (rng() - 0.5) * 0.65,
            rotY: rng() * Math.PI * 2,
            rotZ: (rng() - 0.5) * 0.65,
            scale: lobe.radius * (isLandmark ? 0.88 + rng() * 0.34 : 0.96 + rng() * 0.34),
            cx: globalCenter.x * 0.68 + lobe.center.x * 0.32,
            cy: globalCenter.y * 0.68 + lobe.center.y * 0.32,
            cz: globalCenter.z * 0.68 + lobe.center.z * 0.32,
            heightT: Math.max(0, Math.min(1, (py - minY) / spanY)),
            ao: Math.max(0.32, Math.min(1.0, 0.35 + radScale * 0.65)),
            phase: treePhase,
            tr, tg, tb,
          });
        }
      }
    }

    if (woodParts.length > 0) {
      const merged = mergeGeometries(woodParts, false);
      woodParts.forEach((p) => p.dispose());
      const wm = new THREE.Mesh(merged, barkMat);
      wm.name = `${namePrefix}_trunks`;
      targetGroup.add(wm);
      treeDisposables.push(merged);
    }

    for (const [variant, cards] of Object.entries(buckets)) {
      if (cards.length === 0) continue;
      const isPine = variantTexMap[variant].isPine;
      const geo = (isPine ? pineCardGeo : leafClusterGeo).clone();
      const mat = foliageMaterials.get(variant);
      const mesh = new THREE.InstancedMesh(geo, mat, cards.length);
      mesh.frustumCulled = false;

      const canopyCenters = new Float32Array(cards.length * 3);
      const crownInfos = new Float32Array(cards.length * 3);
      const leafTints = new Float32Array(cards.length * 3);
      for (let i = 0; i < cards.length; i++) {
        const c = cards[i];
        dummy.position.set(c.x, c.y, c.z);
        if (isPine) {
          dummy.rotation.order = 'YXZ';
          dummy.rotation.set(c.tiltX, c.rotY, 0);
          dummy.scale.set(c.scaleX, c.scaleY, 1);
        } else {
          dummy.rotation.order = 'XYZ';
          dummy.rotation.set(c.rotX, c.rotY, c.rotZ);
          dummy.scale.setScalar(c.scale);
        }
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        canopyCenters[i * 3] = c.cx; canopyCenters[i * 3 + 1] = c.cy; canopyCenters[i * 3 + 2] = c.cz;
        crownInfos[i * 3] = c.heightT; crownInfos[i * 3 + 1] = c.ao; crownInfos[i * 3 + 2] = c.phase;
        leafTints[i * 3] = c.tr; leafTints[i * 3 + 1] = c.tg; leafTints[i * 3 + 2] = c.tb;
      }
      geo.setAttribute('aCanopyCenter', new THREE.InstancedBufferAttribute(canopyCenters, 3));
      geo.setAttribute('aCrownInfo', new THREE.InstancedBufferAttribute(crownInfos, 3));
      geo.setAttribute('aLeafTint', new THREE.InstancedBufferAttribute(leafTints, 3));
      mesh.instanceMatrix.needsUpdate = true;
      targetGroup.add(mesh);
      treeDisposables.push(geo);
    }
  }

  // Always-visible Windrise Great Tree landmark
  const landmarkGroup = new THREE.Group();
  landmarkGroup.name = 'windrise_great_tree';
  buildTreeBatchGroup([data.landmark], landmarkGroup, 'windrise');
  rootGroup.add(landmarkGroup);

  // Macro-cell full canopy groups (< TREE_FULL_RADIUS = 420m)
  const macroMap = new Map();
  for (const tree of data.trees) {
    if (tree.type === 'landmark') continue;
    const mx = Math.floor((tree.x + WORLD_HALF) / MACRO_CELL_SIZE);
    const mz = Math.floor((tree.z + WORLD_HALF) / MACRO_CELL_SIZE);
    const key = `${mx}_${mz}`;
    let entry = macroMap.get(key);
    if (!entry) {
      entry = {
        cx: -WORLD_HALF + (mx + 0.5) * MACRO_CELL_SIZE,
        cz: -WORLD_HALF + (mz + 0.5) * MACRO_CELL_SIZE,
        trees: [],
        group: new THREE.Group(),
      };
      macroMap.set(key, entry);
    }
    entry.trees.push(tree);
  }
  const treeMacroCells = [];
  for (const [key, entry] of macroMap.entries()) {
    buildTreeBatchGroup(entry.trees, entry.group, `macro_${key}`);
    rootGroup.add(entry.group);
    treeMacroCells.push(entry);
  }

  // Distant sparse low-poly cone proxy InstancedMesh (420..860m — ONE single draw call!)
  const proxyGeo = new THREE.ConeGeometry(3.2, 8.5, 5);
  proxyGeo.translate(0, 5.2, 0);
  const proxyMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const proxyIM = new THREE.InstancedMesh(proxyGeo, proxyMat, Math.max(1, data.trees.length));
  proxyIM.name = 'distant_tree_proxies';
  proxyIM.frustumCulled = false;
  const proxyRecords = [];
  const pColor = new THREE.Color();
  for (let i = 0; i < data.trees.length; i++) {
    const t = data.trees[i];
    if (t.type === 'landmark') continue;
    const hex =
      t.type === 'autumnGold' ? '#d48d2a'
      : t.type === 'autumnRed' ? '#bf4b24'
      : t.type === 'pineSnow' ? '#7ea3a6'
      : t.type === 'pine' ? '#2c6b47'
      : '#4d9645';
    proxyRecords.push({
      x: t.x, y: t.y, z: t.z,
      sx: t.scale * (t.type === 'pine' || t.type === 'pineSnow' ? 0.95 : 1.3),
      sy: t.scale * (t.type === 'pine' || t.type === 'pineSnow' ? 1.25 : 0.95),
      color: pColor.set(hex).clone(),
    });
  }

  // 4. Biome rocks in 1 InstancedMesh
  const rockGeo = new THREE.DodecahedronGeometry(1.0, 0);
  const rPos = rockGeo.attributes.position;
  const rCols = new Float32Array(rPos.count * 3);
  const stoneDark = new THREE.Color('#6f746f');
  const stoneMid = new THREE.Color('#979b91');
  const mossTop = new THREE.Color('#5f9446');
  const tmpC = new THREE.Color();
  for (let i = 0; i < rPos.count; i++) {
    let y = rPos.getY(i);
    if (y < -0.2) y *= 0.65;
    rPos.setY(i, y);
    const topT = Math.max(0, Math.min(1, (y + 0.15) / 0.85));
    tmpC.copy(stoneDark).lerp(stoneMid, Math.max(0, (y + 0.7) / 1.1));
    tmpC.lerp(mossTop, Math.pow(topT, 1.55) * 0.68);
    rCols[i * 3] = tmpC.r; rCols[i * 3 + 1] = tmpC.g; rCols[i * 3 + 2] = tmpC.b;
  }
  rockGeo.setAttribute('color', new THREE.BufferAttribute(rCols, 3));
  rockGeo.computeVertexNormals();
  const rockMat = new THREE.MeshLambertMaterial({ map: textures.rock, vertexColors: true, color: 0xffffff });
  const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, Math.max(1, data.rocks.length));
  rockMesh.name = 'continent_rocks';
  const rTint = new THREE.Color();
  const shadowRecords = [];
  for (let i = 0; i < data.trees.length; i++) {
    const t = data.trees[i];
    shadowRecords.push({ x: t.x, y: t.y, z: t.z, radius: t.canopyRadius * 1.1 });
  }
  for (let i = 0; i < data.rocks.length; i++) {
    const r = data.rocks[i];
    dummy.position.set(r.x, r.y + r.scaleY * 0.25, r.z);
    dummy.rotation.set(r.tiltX, r.rotY, r.tiltZ);
    dummy.scale.set(r.scaleX, r.scaleY, r.scaleZ);
    dummy.updateMatrix();
    rockMesh.setMatrixAt(i, dummy.matrix);
    rockMesh.setColorAt(i, rTint.setScalar(r.shade));
    shadowRecords.push({ x: r.x, y: r.y, z: r.z, radius: Math.max(r.scaleX, r.scaleZ) * 1.35 });
  }
  rockMesh.count = data.rocks.length;
  rockMesh.instanceMatrix.needsUpdate = true;
  if (rockMesh.instanceColor) rockMesh.instanceColor.needsUpdate = true;
  rootGroup.add(rockMesh);

  // 5. Blob shadows (1 draw call)
  const shadowGeo = new THREE.PlaneGeometry(2, 2);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.blobShadow, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const shadowMesh = new THREE.InstancedMesh(shadowGeo, shadowMat, Math.max(1, shadowRecords.length));
  const upVec = new THREE.Vector3(0, 1, 0), norm = new THREE.Vector3(), quat = new THREE.Quaternion();
  for (let i = 0; i < shadowRecords.length; i++) {
    const sr = shadowRecords[i];
    getTerrainNormal(sr.x, sr.z, norm, seed);
    quat.setFromUnitVectors(upVec, norm);
    dummy.position.set(sr.x, Math.max(sr.y, -0.05) + 0.08, sr.z);
    dummy.quaternion.copy(quat);
    dummy.scale.set(sr.radius, 1, sr.radius);
    dummy.updateMatrix();
    shadowMesh.setMatrixAt(i, dummy.matrix);
  }
  shadowMesh.count = shadowRecords.length;
  shadowMesh.instanceMatrix.needsUpdate = true;
  rootGroup.add(shadowMesh);
  rootGroup.add(proxyIM);

  // 6. Reusable lazy grass InstancedMesh pools (< 115m!)
  const starGeoBase = createStarTuftGeometry(1.24, 1.05);
  const createGrassPool = (name, capacity, texture, isFlower) => {
    const geo = starGeoBase.clone();
    const colAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    const seedAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    colAttr.setUsage(THREE.DynamicDrawUsage);
    seedAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aGroundColor', colAttr);
    geo.setAttribute('aSeed', seedAttr);
    const mat = createGrassMaterial(texture, isFlower);
    const mesh = new THREE.InstancedMesh(geo, mat, capacity);
    mesh.name = name; mesh.frustumCulled = false; mesh.count = 0;
    rootGroup.add(mesh);
    return { mesh, geo, mat, colAttr, seedAttr, capacity, count: 0 };
  };
  const grassPools = {
    a: createGrassPool('grass_pool_a', GRASS_POOL_CAP.a, textures.grassA, false),
    b: createGrassPool('grass_pool_b', GRASS_POOL_CAP.b, textures.grassB, false),
    flower: createGrassPool('grass_pool_flower', GRASS_POOL_CAP.flower, textures.grassFlower, true),
    reed: createGrassPool('grass_pool_reed', GRASS_POOL_CAP.reed, textures.reedTuft, false),
  };

  let lastGrassCellKey = '';
  let lastLODCellKey = '';
  let activeGrassCount = 0;

  function fillPool(pool, items) {
    let idx = pool.count;
    for (let i = 0; i < items.length && idx < pool.capacity; i++) {
      const it = items[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, it.rotY, 0);
      dummy.scale.set(it.scaleXZ, it.scaleY, it.scaleXZ);
      dummy.updateMatrix();
      pool.mesh.setMatrixAt(idx, dummy.matrix);
      pool.colAttr.array[idx * 3] = it.r; pool.colAttr.array[idx * 3 + 1] = it.g; pool.colAttr.array[idx * 3 + 2] = it.b;
      pool.seedAttr.array[idx * 3] = it.phase; pool.seedAttr.array[idx * 3 + 1] = it.scaleY; pool.seedAttr.array[idx * 3 + 2] = it.tintShift;
      idx++;
    }
    pool.count = idx;
  }

  function refreshGrassLOD(camPos, force = false) {
    const key = `${Math.floor(camPos.x / 32)}_${Math.floor(camPos.z / 32)}`;
    if (!force && key === lastGrassCellKey) return;
    lastGrassCellKey = key;

    grassPools.a.count = 0; grassPools.b.count = 0; grassPools.flower.count = 0; grassPools.reed.count = 0;
    const nearby = [];
    for (const ch of data.chunks) {
      const d = Math.hypot(ch.cx - camPos.x, ch.cz - camPos.z);
      if (d <= GRASS_LOD_RADIUS + CHUNK_SIZE * 0.72) nearby.push({ ch, d });
    }
    nearby.sort((a, b) => a.d - b.d);

    for (const { ch } of nearby) {
      ensureChunkGrass(ch, seed);
      fillPool(grassPools.a, ch.grassA);
      fillPool(grassPools.b, ch.grassB);
      fillPool(grassPools.flower, ch.flowers);
      fillPool(grassPools.reed, ch.reeds);
    }

    activeGrassCount = 0;
    for (const pool of Object.values(grassPools)) {
      pool.mesh.count = pool.count;
      pool.mesh.instanceMatrix.needsUpdate = true;
      pool.colAttr.needsUpdate = true;
      pool.seedAttr.needsUpdate = true;
      activeGrassCount += pool.count;
    }
  }

  function refreshWorldLOD(camPos, force = false) {
    const key = `${Math.floor(camPos.x / 64)}_${Math.floor(camPos.z / 64)}`;
    if (!force && key === lastLODCellKey) return;
    lastLODCellKey = key;

    // 1. Dual terrain chunk LOD toggle (high-res < 460m, low-res >= 460m, seamless skirts!)
    for (let i = 0; i < terrainEntries.length; i++) {
      const te = terrainEntries[i];
      const d = Math.hypot(te.cx - camPos.x, te.cz - camPos.z);
      const useHigh = Boolean(te.highMesh) && d < TERRAIN_LOD_NEAR_DIST;
      if (te.highMesh) te.highMesh.visible = useHigh;
      te.lowMesh.visible = !useHigh;
    }

    // 2. Macro-cell full canopy tree toggle (< TREE_FULL_RADIUS = 420m)
    const activeCells = [];
    for (let i = 0; i < treeMacroCells.length; i++) {
      const mc = treeMacroCells[i];
      const d = Math.hypot(mc.cx - camPos.x, mc.cz - camPos.z);
      const showFull = d < TREE_FULL_RADIUS + MACRO_CELL_SIZE * 0.65;
      mc.group.visible = showFull;
      if (!showFull) activeCells.push(mc);
    }

    // 3. Populate single InstancedMesh proxyIM for distant trees (420..860m!)
    let pCount = 0;
    for (let i = 0; i < proxyRecords.length && pCount < proxyIM.instanceMatrix.count; i++) {
      const pr = proxyRecords[i];
      const d = Math.hypot(pr.x - camPos.x, pr.z - camPos.z);
      if (d < TREE_FULL_RADIUS - 35 || d > TREE_PROXY_RADIUS) continue;
      dummy.position.set(pr.x, pr.y, pr.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(pr.sx, pr.sy, pr.sx);
      dummy.updateMatrix();
      proxyIM.setMatrixAt(pCount, dummy.matrix);
      proxyIM.setColorAt(pCount, pr.color);
      pCount++;
    }
    proxyIM.count = pCount;
    proxyIM.instanceMatrix.needsUpdate = true;
    if (proxyIM.instanceColor) proxyIM.instanceColor.needsUpdate = true;
  }

  function syncAtmosphere(preset, windStrength) {
    for (const pool of Object.values(grassPools)) {
      pool.mat.uniforms.uWindStrength.value = windStrength;
      pool.mat.uniforms.uSunDir.value.copy(preset.sunDir);
      pool.mat.uniforms.uSunColor.value.copy(preset.sunColor);
      pool.mat.uniforms.uSunIntensity.value = preset.sunIntensity;
      pool.mat.uniforms.uHemiSky.value.copy(preset.hemiSky);
      pool.mat.uniforms.uHemiGround.value.copy(preset.hemiGround);
      pool.mat.uniforms.uHemiIntensity.value = preset.hemiIntensity;
      pool.mat.uniforms.uFogColor.value.copy(preset.fogColor);
      pool.mat.uniforms.uFogDensity.value = preset.fogDensity;
      pool.mat.uniforms.uTipTint.value.copy(preset.grassTip);
    }

    for (const [variant, mat] of foliageMaterials.entries()) {
      mat.uniforms.uWindStrength.value = windStrength;
      mat.uniforms.uSunDir.value.copy(preset.sunDir);
      mat.uniforms.uSunColor.value.copy(preset.sunColor);
      mat.uniforms.uSunIntensity.value = preset.sunIntensity;
      mat.uniforms.uHemiSky.value.copy(preset.hemiSky);
      mat.uniforms.uHemiGround.value.copy(preset.hemiGround);
      mat.uniforms.uHemiIntensity.value = preset.hemiIntensity;
      mat.uniforms.uFogColor.value.copy(preset.fogColor);
      mat.uniforms.uFogDensity.value = preset.fogDensity;

      if (variant === 'pine') { mat.uniforms.uShadeTint.value.copy(preset.pineShade); mat.uniforms.uMidTint.value.copy(preset.pineMid); mat.uniforms.uSunTint.value.copy(preset.pineSun); }
      else if (variant === 'pineSnow') { mat.uniforms.uShadeTint.value.copy(preset.pineSnowShade); mat.uniforms.uMidTint.value.copy(preset.pineSnowMid); mat.uniforms.uSunTint.value.copy(preset.pineSnowSun); }
      else if (variant === 'autumnGold') { mat.uniforms.uShadeTint.value.copy(preset.autumnGoldShade); mat.uniforms.uMidTint.value.copy(preset.autumnGoldMid); mat.uniforms.uSunTint.value.copy(preset.autumnGoldSun); }
      else if (variant === 'autumnRed') { mat.uniforms.uShadeTint.value.copy(preset.autumnRedShade); mat.uniforms.uMidTint.value.copy(preset.autumnRedMid); mat.uniforms.uSunTint.value.copy(preset.autumnRedSun); }
      else if (variant === 'landmark') { mat.uniforms.uShadeTint.value.copy(preset.landmarkShade); mat.uniforms.uMidTint.value.copy(preset.landmarkMid); mat.uniforms.uSunTint.value.copy(preset.landmarkSun); }
      else { mat.uniforms.uShadeTint.value.copy(preset.oakShade); mat.uniforms.uMidTint.value.copy(preset.oakMid); mat.uniforms.uSunTint.value.copy(preset.oakSun); }
    }
  }

  function update(elapsedTime, windStrength, camPos) {
    refreshGrassLOD(camPos, false);
    refreshWorldLOD(camPos, false);

    for (const pool of Object.values(grassPools)) {
      pool.mat.uniforms.uTime.value = elapsedTime;
      pool.mat.uniforms.uWindStrength.value = windStrength;
      pool.mat.uniforms.uCamPos.value.copy(camPos);
    }
    for (const mat of foliageMaterials.values()) {
      mat.uniforms.uTime.value = elapsedTime;
      mat.uniforms.uWindStrength.value = windStrength;
    }
  }

  function dispose() {
    for (const g of terrainGeos) g.dispose();
    terrainMat.dispose();
    barkMat.dispose();
    stoneMat.dispose();
    cobbleMat.dispose();
    leafClusterGeo.dispose();
    pineCardGeo.dispose();
    for (const g of treeDisposables) g.dispose();
    for (const mat of foliageMaterials.values()) mat.dispose();
    proxyGeo.dispose();
    proxyMat.dispose();
    rockGeo.dispose();
    rockMat.dispose();
    shadowGeo.dispose();
    shadowMat.dispose();
    starGeoBase.dispose();
    for (const pool of Object.values(grassPools)) { pool.geo.dispose(); pool.mat.dispose(); }
    bridgeGroup.traverse((obj) => {
      if (obj.isMesh && obj.material !== stoneMat && obj.material !== cobbleMat) {
        obj.geometry?.dispose();
        obj.material?.dispose();
      }
    });
  }

  return {
    group: rootGroup,
    data,
    syncAtmosphere,
    refreshGrassLOD: (camPos, force) => { refreshGrassLOD(camPos, force); refreshWorldLOD(camPos, force); },
    update,
    getCounts: () => ({
      chunks: terrainEntries.length,
      trees: data.trees.length,
      rocks: data.rocks.length,
      bridges: data.bridges.length,
      activeGrass: activeGrassCount,
    }),
    dispose,
  };
}
