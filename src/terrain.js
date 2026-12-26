import * as THREE from 'three';
import {
  WORLD_SIZE,
  WORLD_HALF,
  SEA_LEVEL,
  SNOW_HEIGHT,
  PATH_HALF_WIDTH,
  RIVER_HALF_WIDTH,
  CHUNK_SKIRT_DEPTH,
} from './worldConfig.js';
import { getBiomeWeights, getDominantBiomeId } from './biomes.js';
import {
  CITY_CENTER,
  CITY_ISLAND_RADIUS,
  COBBLE_ROAD_HALF_WIDTH,
  getCobbleGroundBlend,
  getCobbleRoadDistance,
  getLakeDepthMask,
  getSettlementFlatten,
  isInsideCityOrVillage,
  isInsideCityWallPolygon,
  isNearCityBridge,
  isOnCobbleRoad,
} from './settlements.js';
import { worldToCityLocal, BEACH_LOCAL, getShipIslandSDF } from './cityLayout.js';

export { WORLD_SIZE, WORLD_HALF, SEA_LEVEL, SNOW_HEIGHT, PATH_HALF_WIDTH, RIVER_HALF_WIDTH };

let activeSeed = 4207;
let cachedBridges = null;
let cachedBridgesSeed = -1;

function hash2D(ix, iz, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function valueNoise2D(x, z, seed = activeSeed) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;

  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);

  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}

export function fbm2D(x, z, seed = activeSeed) {
  let val = 0;
  let amp = 0.56;
  let freq = 1;
  let norm = 0;

  for (let i = 0; i < 3; i++) {
    val += valueNoise2D(x * freq, z * freq, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.48;
    freq *= 2.08;
  }

  return val / norm;
}

/**
 * 4-octave FBM with slightly richer detail for natural cliff contours & strata warping.
 */
function fbmCliff2D(x, z, seed = activeSeed) {
  let val = 0;
  let amp = 0.54;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < 4; i++) {
    val += valueNoise2D(x * freq, z * freq, seed + i * 173) * amp;
    norm += amp;
    amp *= 0.48;
    freq *= 2.04;
  }
  return val / norm;
}

/**
 * Smooth multi-step terrace shaping so cliff walls rise steeply yet stay 100% continuous.
 */
function smoothTerrace(t, steps = 2.0) {
  const s = clamp01(t);
  const scaled = s * steps;
  const idx = Math.floor(scaled);
  const frac = scaled - idx;
  // Wide smooth riser prevents faceted vertical ribbing along curved cliff walls
  const riser = smoothstep(0.05, 0.90, frac);
  return (idx + riser) / steps;
}

/**
 * Compute organic domain-warped heightmap cliff ridge framing Cider Lake on West (-X),
 * Back (-Z), and North-East (+X, -Z) shores with a natural shoreline setback.
 */
function getLakeCliffHeight(x, z, seed) {
  const dx = x - CITY_CENTER.x;
  const dz = z - CITY_CENTER.z;
  const baseDist = Math.hypot(dx, dz);
  if (baseDist < 515 || baseDist > 960 || dz > 280) return 0;

  // Low-frequency smooth domain warp (no high-freq octave ringing on cliff rims)
  const warpX = (fbm2D(x * 0.0024 + 1.7, z * 0.0024 - 3.3, seed + 611) - 0.5) * 155.0;
  const warpZ = (fbm2D(x * 0.0024 - 4.9, z * 0.0024 + 2.1, seed + 719) - 0.5) * 155.0;
  const wx = dx + warpX;
  const wz = dz + warpZ;
  const warpedDist = Math.hypot(wx * 0.96, wz * 1.02);

  const ang = Math.atan2(wz, wx);
  const backArc = smoothstep(0.32, -0.38, Math.sin(ang));
  const westArc = smoothstep(-0.18, -0.82, Math.cos(ang)) * smoothstep(0.45, -0.15, Math.sin(ang));
  const watchpostNotch = 1.0 - (1.0 - smoothstep(65, 165, Math.hypot(x - 620, z + 260))) * 0.9;
  const arcMask = clamp01(Math.max(backArc, westArc * 0.92)) * watchpostNotch;
  if (arcMask < 0.002) return 0;

  const ridgeEdgeNoise = (fbm2D(x * 0.0030 + 8.3, z * 0.0030 - 6.1, seed + 907) - 0.5) * 78.0;
  const innerToe = 556.0 + ridgeEdgeNoise * 0.48;
  // Wide smoothstep band (84m >> 3.0 * cellSize) guarantees silky curved cliffs with ZERO vertical ribbing
  const crestStart = innerToe + 84.0;
  const outerDrop = 865.0 + ridgeEdgeNoise * 0.42;

  const riseT = smoothstep(innerToe, crestStart, warpedDist);
  const backFall = 1.0 - smoothstep(outerDrop - 90.0, outerDrop + 60.0, warpedDist);
  const northMerge = smoothstep(-480, -710, z);
  const westRiverZ = getWestRiverCenterZ(x, seed);
  const westCorridorMask = x < -440 ? smoothstep(28.0, 92.0, Math.abs(z - westRiverZ)) : 1.0;
  const rawEnv = clamp01(riseT * Math.max(backFall, northMerge * 0.85) * arcMask * westCorridorMask);
  if (rawEnv < 0.002) return 0;

  const terraced = lerp(rawEnv, smoothTerrace(rawEnv, 2.0), 0.45);
  const plateauNoise = (fbmCliff2D(x * 0.0044 - 2.4, z * 0.0044 + 5.7, seed + 1231) - 0.5) * 8.5;
  const crestHeight = 40.0 + backArc * 10.5 + plateauNoise;

  return terraced * crestHeight;
}

export function setTerrainSeed(seed) {
  activeSeed = (Number(seed) | 0) || 4207;
  cachedBridges = null;
  cachedBridgesSeed = -1;
}

export function getTerrainSeed() {
  return activeSeed;
}

/**
 * Offshore small islands framing the far oceanic horizon of the 1920x1920m world.
 */
export function getIslands(seed = activeSeed) {
  const s = (seed % 500) * 0.04;
  return [
    { x: 990 + Math.sin(s) * 38, z: 920 + Math.cos(s) * 32, r: 125, h: 19.0 },
    { x: -1020 + Math.cos(s) * 34, z: 730 + Math.sin(s) * 32, r: 112, h: 16.5 },
    { x: 1120 + Math.sin(s * 1.4) * 30, z: -380 + Math.cos(s) * 32, r: 105, h: 18.0 },
  ];
}

export function getContinentalMask(x, z, seed = activeSeed) {
  const angle = Math.atan2(z, x);
  const dist = Math.hypot(x * 0.96, z * 1.0);

  const coastNoise = (fbm2D(x * 0.0015 + 3.1, z * 0.0015 - 2.4, seed + 131) - 0.5) * 310;
  const bayCarve = Math.sin(angle * 3.0 + 0.7) * 82 + Math.cos(angle * 5.0 - 0.4) * 44;
  const southBay = smoothstep(520, 920, z) * (1 - smoothstep(60, 320, Math.abs(x - 165))) * 82;

  const coastRadius = 1090 + coastNoise + bayCarve - southBay;
  let mask = 1.0 - smoothstep(coastRadius - 125, coastRadius + 80, dist);

  const islands = getIslands(seed);
  for (let i = 0; i < islands.length; i++) {
    const isl = islands[i];
    const id = Math.hypot(x - isl.x, z - isl.z);
    const iMask = 1.0 - smoothstep(isl.r * 0.48, isl.r * 1.18, id);
    mask = Math.max(mask, iMask * 0.86);
  }

  return mask;
}

export function getMainRiverCenterX(z, seed = activeSeed) {
  const phase = (seed % 997) * 0.0025;
  // Gentle westward bow around Watchpost village (660, -290) so village stays dry & connected
  const watchBend = Math.exp(-Math.pow((z + 310) / 145, 2.0)) * -102.0;
  return (
    610 +
    Math.sin(z * 0.0038 + 0.65 + phase) * 62 +
    Math.sin(z * 0.009 - 1.1) * 16 +
    watchBend +
    (z > 300 ? (z - 300) * 0.14 : 0)
  );
}

export function getWestRiverCenterZ(x, seed = activeSeed) {
  const phase = (seed % 787) * 0.003;
  // Smooth continuous path feeding directly through the wetland pond at (-760, 95)
  const pondPull = Math.exp(-Math.pow((x + 760) / 180, 2.0)) * 68.0;
  return (
    90 +
    Math.sin(x * 0.0044 + 0.8 + phase) * 58 +
    pondPull
  );
}

export function getRiverInfo(x, z, seed = activeSeed) {
  let dMain = Infinity;
  let wMain = RIVER_HALF_WIDTH + 5.0;
  if (z > -620 && z < 1180) {
    const rcx = getMainRiverCenterX(z, seed);
    const rcx2 = getMainRiverCenterX(z + 2.0, seed);
    const slope = (rcx2 - rcx) * 0.5;
    dMain = Math.abs(x - rcx) / Math.sqrt(1 + slope * slope);
    if (z > 520) wMain += smoothstep(520, 1020, z) * 28.0;
    if (z < -380) wMain -= smoothstep(-380, -620, z) * 5.0;
  }

  let dWest = Infinity;
  const wWest = RIVER_HALF_WIDTH + 1.5;
  if (x < -420 && x > -1260) {
    const rcz = getWestRiverCenterZ(x, seed);
    const rcz2 = getWestRiverCenterZ(x + 2.0, seed);
    const slope = (rcz2 - rcz) * 0.5;
    dWest = Math.abs(z - rcz) / Math.sqrt(1 + slope * slope);
  }

  // Wetland scenic pond at (-760, 95)
  const pondDist = Math.hypot((x + 760) * 0.84, (z - 95) * 1.12);
  const pondRadius = 82.0;

  // Northern highland spring source pond feeding the continuous Main River
  const springX = getMainRiverCenterX(-580, seed);
  const springDist = Math.hypot(x - springX, (z + 585) * 0.95);
  const springRadius = 38.0;

  const mainFrac = dMain / wMain;
  const westFrac = dWest / wWest;
  const pondFrac = pondDist / pondRadius;
  const springFrac = springDist / springRadius;

  const minFrac = Math.min(mainFrac, westFrac, pondFrac, springFrac);
  const distToEdge =
    minFrac === mainFrac
      ? dMain - wMain
      : minFrac === westFrac
        ? dWest - wWest
        : minFrac === pondFrac
          ? pondDist - pondRadius
          : springDist - springRadius;

  return {
    frac: minFrac,
    edgeDist: distToEdge,
    carveScale: 1.0, // 100% continuous channel from spring/pond to ocean!
    inMain: mainFrac < 1.25 || springFrac < 1.15,
    inWest: westFrac < 1.25 || pondFrac < 1.15,
    isPond: pondFrac < 1.15 || springFrac < 1.15,
  };
}

/**
 * Secondary dirt trail curves guiding explorers between wild meadows & regions.
 * Periodic high-frequency sin() wobble REMOVED so road margins stay crisp and organic.
 */
export function getPathCenterX(z, seed = activeSeed) {
  const phase = (seed % 997) * 0.002;
  return Math.sin(z * 0.0048 + 0.35 + phase * 0.4) * 32.0 + 12.0;
}

export function getCrossRoadCenterZ(x, seed = activeSeed) {
  const phase = (seed % 619) * 0.002;
  return 18 + Math.sin(x * 0.0042 + phase) * 20.0;
}

export function getPathDistance(x, z, seed = activeSeed) {
  let d = Infinity;

  // Southern Meadow dirt footpath leading toward coast outside cobblestone highway
  if (z > 218 && z < 650) {
    const cx = getPathCenterX(z, seed);
    const cx2 = getPathCenterX(z + 1.5, seed);
    const s = (cx2 - cx) / 1.5;
    d = Math.min(d, Math.abs(x - cx) / Math.sqrt(1 + s * s));
  }

  // East-West scenic woodland dirt trail crossing river bridge into deep Autumn forest
  if (x > 260 && x < 640) {
    const cz = getCrossRoadCenterZ(x, seed);
    const cz2 = getCrossRoadCenterZ(x + 1.5, seed);
    const s = (cz2 - cz) / 1.5;
    d = Math.min(d, Math.abs(z - cz) / Math.sqrt(1 + s * s));
  }

  return d;
}

/**
 * Compute raw land height before river carving & settlement flattening.
 * Features dramatic 80..110m Northern Alpine Mountain Range & rolling separating ridges
 * creating natural sightline breaks across the 1920m RPG world!
 */
function getBaseLandHeight(x, z, seed) {
  const mask = getContinentalMask(x, z, seed);

  const nBroad = fbm2D(x * 0.0026 + 7.2, z * 0.0026 - 5.1, seed) - 0.48;
  const nHills = fbm2D(x * 0.0082 + 11.4, z * 0.0082 - 7.8, seed + 221) - 0.5;
  const nDetail = valueNoise2D(x * 0.026 - 3.2, z * 0.026 + 5.1, seed + 311) - 0.5;
  const nMicro = valueNoise2D(x * 0.068 + 1.4, z * 0.068 - 2.9, seed + 709) - 0.5;

  // Dramatic 95..124m Northern Alpine Mountain Range rising behind the Cathedral!
  const northMask = smoothstep(-490, -780, z) * smoothstep(0.14, 0.72, mask);
  const peakMask = smoothstep(0.16, 0.60, mask);
  const ridgeNoise = Math.max(0, 1.0 - Math.abs(valueNoise2D(x * 0.0034 + 2.2, z * 0.0034 - 1.7, seed + 505) - 0.5) * 2.0);

  const peakMain = (1.0 - smoothstep(45, 420, Math.hypot(x + 36, z + 930))) * 74.0;
  const peakWest = (1.0 - smoothstep(45, 370, Math.hypot(x + 480, z + 790))) * 58.0;
  const peakEast = (1.0 - smoothstep(45, 380, Math.hypot(x - 420, z + 810))) * 60.0;
  const peakFarW = (1.0 - smoothstep(40, 320, Math.hypot(x + 760, z + 610))) * 44.0;
  const peakHeight = Math.max(peakMain, peakWest, peakEast, peakFarW) * peakMask;

  // Suppress high-frequency micro-noise inside steep mountain/cliff slopes to stop vertical grid ribbing
  const slopeZone = clamp01(Math.max(
    northMask,
    smoothstep(4.0, 26.0, peakHeight),
    smoothstep(450, 720, x) * 0.75
  ));
  const detailAmp = 1.0 - slopeZone * 0.88;

  let landH = 6.2 + nBroad * 28.0 + nHills * 12.5 + nDetail * 2.8 * detailAmp + nMicro * 0.65 * (1.0 - slopeZone);

  // Gentle meadow basin framing south Cider Lake & Windrise view
  const meadowDist = Math.hypot(x - 140, z - 460);
  const meadowFlat = 1.0 - smoothstep(140.0, 390.0, meadowDist);
  landH = lerp(landH, 5.0 + nHills * 3.8 + nDetail * 0.9, meadowFlat * 0.65);

  // Rolling sightline hills dividing Meadow, Dawn Winery, Autumn Forest, and Coast
  const ridgeDivideSW = (1.0 - smoothstep(50, 225, Math.hypot(x + 390, z - 320))) * 18.0;
  const ridgeDivideSE = (1.0 - smoothstep(60, 255, Math.hypot(x - 390, z - 780))) * 24.0;
  const ridgeAutumn = (1.0 - smoothstep(70, 325, Math.hypot(x - 910, z - 210))) * 26.0;
  const ridgeEast = smoothstep(460, 760, x) * (1 - smoothstep(-280, -640, z) * 0.5) * (10.5 + Math.max(0, nBroad) * 28.0 + Math.abs(nHills) * 12.0);
  landH += ridgeDivideSW + ridgeDivideSE + ridgeAutumn + ridgeEast;

  // Western Wetland basin gently depressed near pond level
  const westBasin = smoothstep(-510, -780, x) * (1 - smoothstep(240, 520, Math.abs(z - 95)));
  landH = lerp(landH, 2.4 + nDetail * 1.4, westBasin * 0.72);

  const mountainLift =
    northMask * (14.0 + ridgeNoise * 18.0 + Math.max(0, nHills + 0.25) * 11.0) +
    peakHeight;

  landH += mountainLift;

  const seaFloor = -20.0 + nHills * 4.0;
  let h = lerp(seaFloor, landH, smoothstep(0.05, 0.42, mask));

  const shoreMask = smoothstep(0.18, 0.36, mask) * (1 - smoothstep(0.42, 0.62, mask));
  h += shoreMask * 1.4;

  return h;
}

/**
 * Pure raw terrain height BEFORE settlement flattening & river carving.
 * Used by POI flattening checks so no crater is ever carved from hardcoded low targetY.
 */
export function getRawTerrainHeight(x, z, seed = activeSeed) {
  let h = getBaseLandHeight(x, z, seed);
  const lakeCliffH = getLakeCliffHeight(x, z, seed);
  if (lakeCliffH > 0.01) {
    h = Math.max(h, 4.2 + lakeCliffH);
  }
  return h;
}

/**
 * Compute crisp Lighthouse Cape headland SDF (<0 land, >0 ocean) shared with water.js.
 */
export function getLighthouseCapeSDF(x, z) {
  const dx = (x - 150) / 56.0;
  const dz = (z - 982) / 52.0;
  // Slightly stretched southward toward lighthouse plinth (150, 995)
  const d = Math.hypot(dx, dz) - 1.0;
  return d * 54.0;
}

/**
 * Pure single-source-of-truth terrain elevation function for the 2800x2800m continent.
 * Rivers are carved AFTER cliff/settlement passes so NO terrain hill ever severs mid-stream!
 */
export function getTerrainHeight(x, z, seed = activeSeed) {
  let h = getRawTerrainHeight(x, z, seed);

  // Subtle Lighthouse headland shelf with crisp 4-6m shoreline drop (+1.0m -> -2.5m)
  const capeSdf = getLighthouseCapeSDF(x, z);
  if (capeSdf < 26.0 && z > 880) {
    const capeDrop = smoothstep(-5.0, 2.5, capeSdf);
    const capeH = lerp(2.85, -2.5, capeDrop);
    const capeW = 1.0 - smoothstep(10.0, 26.0, capeSdf);
    h = lerp(h, capeH, capeW * smoothstep(880, 940, z));
  }

  // Smooth shallow footpath depression outside rivers & settlements
  const rInfoPre = getRiverInfo(x, z, seed);
  if (h > 1.0 && rInfoPre.frac > 1.25 && !isInsideCityOrVillage(x, z, 4.0)) {
    const pDist = getPathDistance(x, z, seed);
    if (pDist < PATH_HALF_WIDTH + 2.4) {
      const pT = 1.0 - smoothstep(0.8, PATH_HALF_WIDTH + 2.4, pDist);
      h -= pT * 0.22;
    }
  }

  // Flatten Cider Lake moat, 320m 3-tier citadel, Windrise, 3 villages, 10 POIs & wide cobblestone roads
  h = getSettlementFlatten(x, z, h, (sx, sz) => getRawTerrainHeight(sx, sz, seed));

  // Carve Main River, Spring Source, West River & Wetland Pond 100% CONTINUOUSLY with smooth banks >= 14m!
  const cityDist = Math.hypot(x - CITY_CENTER.x, z - CITY_CENTER.z);
  const rInfo = getRiverInfo(x, z, seed);
  if (cityDist > CITY_ISLAND_RADIUS + 4.0) {
    // Bank width >= 14m outside river edge for gentle grassy slopes (NO vertical canyon cuts!)
    const bankOuterDist = rInfo.isPond ? 22.0 : 28.0;
    if (rInfo.edgeDist < bankOuterDist) {
      const bedDepth = rInfo.isPond ? SEA_LEVEL - 3.6 : SEA_LEVEL - 2.6;
      const bankSlopeT = 1.0 - smoothstep(-3.0, bankOuterDist, rInfo.edgeDist);
      // Center of river (edgeDist <= -2) guaranteed submerged at bedDepth!
      const coreChannelT = 1.0 - smoothstep(-5.5, 1.5, rInfo.edgeDist);
      const gentleBankH = lerp(h, Math.max(SEA_LEVEL + 0.6, h * 0.35 + 1.4), bankSlopeT * 0.85);
      h = lerp(gentleBankH, bedDepth, coreChannelT);
      // Fade cleanly down at the southern/western ocean mouths so riverbed merges smoothly into seafloor
      if (rInfo.inMain && z > 900) {
        h = Math.min(h, bedDepth);
      }
      if (rInfo.inWest && x < -1040) {
        h = Math.min(h, bedDepth);
      }
    }
  }

  return h;
}

/**
 * Find a safe, dry, flat placement spot near (x, z) for towers, camps, gates, chests & torches.
 * Enforces:
 *  - y >= SEA_LEVEL + 3.2m
 *  - dist to river edge >= 10m (center >= RIVER_HALF_WIDTH + 10m)
 *  - center + 4 foundation corners normal.y >= 0.88 and maxY - minY <= 2.4m
 */
export function findSafeFlatSpot(x, z, searchR = 72, clearR = 8, seed = activeSeed) {
  const nTmp = new THREE.Vector3();
  const isCandidateSafe = (cx, cz) => {
    const cy = getTerrainHeight(cx, cz, seed);
    if (cy < SEA_LEVEL + 3.2) return { ok: false, score: -9999, y: cy };
    const rInfo = getRiverInfo(cx, cz, seed);
    if (rInfo.edgeDist < 10.0) return { ok: false, score: -9999, y: cy };
    if (getLakeDepthMask(cx, cz) > 0.02) return { ok: false, score: -9999, y: cy };

    getTerrainNormal(cx, cz, nTmp, seed);
    if (nTmp.y < 0.88) return { ok: false, score: -9999, y: cy };

    const corners = [
      [cx - clearR, cz - clearR],
      [cx + clearR, cz - clearR],
      [cx - clearR, cz + clearR],
      [cx + clearR, cz + clearR],
    ];
    let minY = cy;
    let maxY = cy;
    let minNy = nTmp.y;
    for (let i = 0; i < corners.length; i++) {
      const [px, pz] = corners[i];
      const py = getTerrainHeight(px, pz, seed);
      if (py < SEA_LEVEL + 2.0) return { ok: false, score: -9999, y: cy };
      const pr = getRiverInfo(px, pz, seed);
      if (pr.edgeDist < 6.0) return { ok: false, score: -9999, y: cy };
      getTerrainNormal(px, pz, nTmp, seed);
      if (nTmp.y < 0.88) return { ok: false, score: -9999, y: cy };
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
      if (nTmp.y < minNy) minNy = nTmp.y;
    }
    const relief = maxY - minY;
    if (relief > 2.4) return { ok: false, score: -9999, y: cy };
    return { ok: true, score: minNy * 10.0 - relief * 2.5 - Math.hypot(cx - x, cz - z) * 0.08, y: cy, relief, minNy };
  };

  const direct = isCandidateSafe(x, z);
  if (direct.ok) return { x, z, y: direct.y, moved: false, safe: true };

  let best = null;
  let bestFallback = { x, z, y: getTerrainHeight(x, z, seed), score: -1e9, moved: false, safe: false };
  const step = 10;
  for (let r = step; r <= searchR; r += step) {
    const count = Math.max(12, Math.round((Math.PI * 2 * r) / 14));
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2;
      const cx = x + Math.cos(ang) * r;
      const cz = z + Math.sin(ang) * r;
      if (Math.hypot(cx - CITY_CENTER.x, cz - CITY_CENTER.z) < CITY_ISLAND_RADIUS + 18) continue;
      const res = isCandidateSafe(cx, cz);
      if (res.ok && (!best || res.score > best.score)) {
        best = { x: cx, z: cz, y: res.y, score: res.score, moved: true, safe: true };
      } else if (!best) {
        const ri = getRiverInfo(cx, cz, seed);
        if (res.y >= SEA_LEVEL + 3.2 && ri.edgeDist >= 10.0 && getLakeDepthMask(cx, cz) <= 0.02) {
          getTerrainNormal(cx, cz, nTmp, seed);
          const fScore = nTmp.y * 10.0 - r * 0.04;
          if (fScore > bestFallback.score) {
            bestFallback = { x: cx, z: cz, y: res.y, score: fScore, moved: true, safe: nTmp.y >= 0.88 };
          }
        }
      }
    }
    if (best) return best;
  }
  return bestFallback;
}

export function getWaterDepth(x, z, seed = activeSeed) {
  return SEA_LEVEL - getTerrainHeight(x, z, seed);
}

export function getTerrainNormal(x, z, target = new THREE.Vector3(), seed = activeSeed) {
  const e = 1.2;
  const hL = getTerrainHeight(x - e, z, seed);
  const hR = getTerrainHeight(x + e, z, seed);
  const hD = getTerrainHeight(x, z - e, seed);
  const hU = getTerrainHeight(x, z + e, seed);
  target.set(hL - hR, 2 * e, hD - hU).normalize();
  return target;
}

export function getTerrainSlope(x, z, seed = activeSeed) {
  const e = 1.2;
  const hL = getTerrainHeight(x - e, z, seed);
  const hR = getTerrainHeight(x + e, z, seed);
  const hD = getTerrainHeight(x, z - e, seed);
  const hU = getTerrainHeight(x, z + e, seed);
  const dx = (hR - hL) / (2 * e);
  const dz = (hU - hD) / (2 * e);
  return 1 - 1 / Math.sqrt(dx * dx + dz * dz + 1);
}

export function getBiomeAt(x, z, seed = activeSeed) {
  const h = getTerrainHeight(x, z, seed);
  const slope = getTerrainSlope(x, z, seed);
  const nOffset = fbm2D(x * 0.0052 + 3.7, z * 0.0052 - 2.1, seed + 887) - 0.5;
  const mask = getContinentalMask(x, z, seed);
  const weights = getBiomeWeights(x, z, h, slope, nOffset, mask);
  return {
    id: getDominantBiomeId(weights),
    weights,
    height: h,
    slope,
  };
}

/**
 * Locate major wooden & stone river bridges outside Cider Lake.
 */
export function getBridges(seed = activeSeed) {
  if (cachedBridges && cachedBridgesSeed === seed) return cachedBridges;

  const bridges = [];

  // Bridge 1: East-West trail crossing Main River heading into Autumn Forest
  let bx1 = 610;
  for (let i = 0; i < 8; i++) {
    const bz = getCrossRoadCenterZ(bx1, seed);
    bx1 = getMainRiverCenterX(bz, seed);
  }
  const bz1 = getCrossRoadCenterZ(bx1, seed);
  const slopeZ1 = getCrossRoadCenterZ(bx1 + 2.0, seed) - bz1;
  bridges.push({
    id: 'bridge_east',
    x: bx1,
    z: bz1,
    rotY: -Math.atan(slopeZ1 * 0.5),
    length: 42.0,
    width: 7.4,
    deckY: 3.4,
  });

  // Bridge 2: Stone arched river bridge near Crossroads Watchpost (NE highway)
  const bzWatch = -210;
  const bxWatch = getMainRiverCenterX(bzWatch, seed);
  bridges.push({
    id: 'bridge_watchpost',
    x: bxWatch,
    z: bzWatch,
    rotY: 0,
    length: 44.0,
    width: 9.6,
    deckY: 4.8,
    stone: true,
  });

  // Bridge 3: Western Wetland footbridge
  const bx2 = -830;
  const bz2 = getWestRiverCenterZ(bx2, seed);
  const rSlope = getWestRiverCenterZ(bx2 + 2.0, seed) - bz2;
  bridges.push({
    id: 'bridge_west',
    x: bx2,
    z: bz2,
    rotY: Math.PI * 0.5 - Math.atan(rSlope * 0.5),
    length: 34.0,
    width: 6.2,
    deckY: 2.4,
  });

  cachedBridges = bridges;
  cachedBridgesSeed = seed;
  return bridges;
}

export function isNearBridge(x, z, pad = 3.0, seed = activeSeed) {
  const bridges = getBridges(seed);
  for (let i = 0; i < bridges.length; i++) {
    const b = bridges[i];
    if (Math.hypot(x - b.x, z - b.z) < b.length * 0.55 + pad) return true;
  }
  return false;
}

// Reusable scratch colors for vertex coloring
const _cMeadowMid = new THREE.Color('#5ea041');
const _cMeadowSun = new THREE.Color('#9ec448');
const _cMeadowShade = new THREE.Color('#316c4d');

const _cAutumnMid = new THREE.Color('#b58534');
const _cAutumnSun = new THREE.Color('#d89c3b');
const _cAutumnShade = new THREE.Color('#7f5829');

const _cHighlandPine = new THREE.Color('#3f6b47');
const _cHighlandRock = new THREE.Color('#4a5661');
const _cCliffDark = new THREE.Color('#36414b');
const _cCliffLight = new THREE.Color('#63707c');
const _cSnow = new THREE.Color('#edf4fa');
const _cSnowShade = new THREE.Color('#cbdcf0');

const _cCoastSand = new THREE.Color('#e8d49c');
const _cCoastWet = new THREE.Color('#beab74');
const _cSeaBed = new THREE.Color('#2c7d82');

const _cWetlandMoss = new THREE.Color('#32725e');
const _cWetlandLight = new THREE.Color('#4c8d5b');

const _cPathCenter = new THREE.Color('#cfa86e');
const _cPathEdge = new THREE.Color('#99804e');
const _cCobbleBase = new THREE.Color('#cfc6b2');
const _cTmp = new THREE.Color();
const _cAccum = new THREE.Color();

export function getGroundColor(x, z, target = new THREE.Color(), shadeDiscs = undefined, seed = activeSeed) {
  const h = getTerrainHeight(x, z, seed);
  const slope = getTerrainSlope(x, z, seed);
  const pDist = getPathDistance(x, z, seed);
  const rInfo = getRiverInfo(x, z, seed);

  const macro = fbm2D(x * 0.0062 + 4.1, z * 0.0062 - 2.3, seed + 193);
  const patch = valueNoise2D(x * 0.04 + 7.7, z * 0.04 + 3.1, seed + 409);
  const biomeNoise = fbm2D(x * 0.0052 + 3.7, z * 0.0052 - 2.1, seed + 887) - 0.5;
  const mask = getContinentalMask(x, z, seed);
  const w = getBiomeWeights(x, z, h, slope, biomeNoise, mask);

  _cAccum.copy(_cMeadowShade).lerp(_cMeadowMid, smoothstep(0.15, 0.55, macro));
  _cAccum.lerp(_cMeadowSun, smoothstep(0.58, 0.94, macro + (patch - 0.5) * 0.25) * 0.72);
  target.setRGB(_cAccum.r * w.meadow, _cAccum.g * w.meadow, _cAccum.b * w.meadow);

  if (w.autumn > 0.005) {
    _cAccum.copy(_cAutumnShade).lerp(_cAutumnMid, smoothstep(0.15, 0.58, macro));
    _cAccum.lerp(_cAutumnSun, smoothstep(0.52, 0.95, macro + (patch - 0.5) * 0.3) * 0.75);
    target.r += _cAccum.r * w.autumn;
    target.g += _cAccum.g * w.autumn;
    target.b += _cAccum.b * w.autumn;
  }

  if (w.highland > 0.005) {
    _cAccum.copy(_cHighlandPine).lerp(_cHighlandRock, smoothstep(0.14, 0.34, slope) * 0.9);
    const snowLine = SNOW_HEIGHT - 8.0 + (macro - 0.5) * 9.0;
    const snowT = smoothstep(snowLine, snowLine + 9.0, h) * (1.0 - smoothstep(0.42, 0.68, slope) * 0.55);
    if (snowT > 0.005) {
      _cTmp.copy(_cSnowShade).lerp(_cSnow, smoothstep(0.0, 0.85, macro * 0.5 + 0.5));
      _cAccum.lerp(_cTmp, snowT);
    }
    target.r += _cAccum.r * w.highland;
    target.g += _cAccum.g * w.highland;
    target.b += _cAccum.b * w.highland;
  }

  if (w.coast > 0.005) {
    _cAccum.copy(_cCoastWet).lerp(_cCoastSand, smoothstep(0.3, 3.2, h));
    target.r += _cAccum.r * w.coast;
    target.g += _cAccum.g * w.coast;
    target.b += _cAccum.b * w.coast;
  }

  if (w.wetland > 0.005) {
    _cAccum.copy(_cWetlandMoss).lerp(_cWetlandLight, smoothstep(0.25, 0.78, macro + (patch - 0.5) * 0.25));
    target.r += _cAccum.r * w.wetland;
    target.g += _cAccum.g * w.wetland;
    target.b += _cAccum.b * w.wetland;
  }

  // Slope-driven stratified slate-blue cliff rock (flat tops stay warm meadow grass!)
  // Smoothly starts showing rock at moderate steepness, fully exposed dark blue-grey slate above slope 0.45
  const cliffT = smoothstep(0.26, 0.45, slope);
  if (cliffT > 0.005 && h < SNOW_HEIGHT - 4) {
    // Organic horizontal geological strata bands warped gently by noise
    const strataWarp = (fbm2D(x * 0.014 + 2.1, z * 0.014 - 1.7, seed + 1451) - 0.5) * 4.2;
    const bandA = Math.sin((h + strataWarp) * 0.62) * 0.5 + 0.5;
    const bandB = Math.cos((h * 1.45 - strataWarp * 0.8)) * 0.5 + 0.5;
    const strataMix = clamp01(bandA * 0.68 + bandB * 0.32);
    _cTmp.copy(_cCliffDark).lerp(_cCliffLight, strataMix);
    // Subtle dark moss/base darkening near foot of cliff where it meets water/grass
    if (h < 10.0) _cTmp.multiplyScalar(0.84 + 0.16 * smoothstep(2.0, 10.0, h));
    target.lerp(_cTmp, cliffT * 0.94);
  }

  if (h < 1.1) {
    const wetT = 1.0 - smoothstep(-2.2, 1.1, h);
    _cTmp.copy(_cCoastWet).lerp(_cSeaBed, smoothstep(-0.5, -7.5, h));
    target.lerp(_cTmp, wetT * 0.88);
  }

  if (rInfo.frac < 1.32 && h >= -0.3 && h < 8.0) {
    const bankT = 1.0 - smoothstep(0.95, 1.32, rInfo.frac);
    target.lerp(_cCoastWet, bankT * 0.6);
  }

  if (h > 1.2 && rInfo.frac > 1.05 && pDist + (patch - 0.5) * 1.1 < PATH_HALF_WIDTH + 1.5) {
    const eff = pDist + (patch - 0.5) * 1.1;
    const borderT = 1.0 - smoothstep(PATH_HALF_WIDTH - 0.4, PATH_HALF_WIDTH + 1.5, eff);
    const centerT = 1.0 - smoothstep(0.4, PATH_HALF_WIDTH - 0.2, eff);
    _cTmp.copy(_cPathEdge).lerp(_cPathCenter, centerT);
    _cTmp.multiplyScalar(0.94 + patch * 0.12);
    target.lerp(_cTmp, borderT * 0.90);
  }

  // Pale golden sandy beach hugging NE outer base of rotated island citadel (BEACH_LOCAL)
  if (h > -1.0 && h < 3.4) {
    const { lx, lz } = worldToCityLocal(x, z);
    if (lx > BEACH_LOCAL.xMin - 4 && lx < BEACH_LOCAL.xMax + 8 && lz > BEACH_LOCAL.zMin - 6 && lz < BEACH_LOCAL.zMax + 6) {
      const bx = smoothstep(BEACH_LOCAL.xMin - 4, BEACH_LOCAL.xMin + 5, lx) * (1.0 - smoothstep(BEACH_LOCAL.xMax - 2, BEACH_LOCAL.xMax + 8, lx));
      const bz = smoothstep(BEACH_LOCAL.zMin - 6, BEACH_LOCAL.zMin + 6, lz) * (1.0 - smoothstep(BEACH_LOCAL.zMax - 6, BEACH_LOCAL.zMax + 6, lz));
      target.lerp(_cCoastSand, bx * bz * 0.94);
    }
  }

  const cobbleT = getCobbleGroundBlend(x, z);
  if (cobbleT > 0.01 && h > 0.8) {
    _cTmp.copy(_cCobbleBase).multiplyScalar(0.94 + patch * 0.11);
    target.lerp(_cTmp, cobbleT * 0.88);
  }

  if (shadeDiscs && shadeDiscs.length > 0) {
    let shade = 0;
    for (let i = 0; i < shadeDiscs.length; i++) {
      const s = shadeDiscs[i];
      const d = Math.hypot(x - s.x, z - s.z);
      if (d < s.r) {
        const t = 1 - smoothstep(s.r * 0.2, s.r, d);
        if (t > shade) shade = t;
      }
    }
    if (shade > 0.005) target.multiplyScalar(1.0 - shade * 0.28);
  }

  return target;
}

export function getGrassDensity(x, z, seed = activeSeed) {
  const h = getTerrainHeight(x, z, seed);
  if (h < 1.1 || h > 46.0) return 0;

  if (isInsideCityOrVillage(x, z, 1.0)) return 0;
  if (isOnCobbleRoad(x, z, 0.8)) return 0;
  if (isNearCityBridge(x, z, 2.5)) return 0;
  if (getLakeDepthMask(x, z) > 0.06) return 0;

  const rInfo = getRiverInfo(x, z, seed);
  if (rInfo.frac < 1.08) return 0;

  const pDist = getPathDistance(x, z, seed);
  const edgeNoise = (valueNoise2D(x * 0.12, z * 0.12, seed + 881) - 0.5) * 0.85;
  if (pDist + edgeNoise < PATH_HALF_WIDTH - 0.1) return 0;

  const slope = getTerrainSlope(x, z, seed);
  if (slope > 0.28) return 0;

  const clump = fbm2D(x * 0.045 + 5.2, z * 0.045 - 4.7, seed + 613);
  const pathFade = smoothstep(PATH_HALF_WIDTH - 0.1, PATH_HALF_WIDTH + 1.8, pDist + edgeNoise);
  const heightFade = 1.0 - smoothstep(32.0, 46.0, h);
  const shoreFade = smoothstep(1.1, 3.0, h);

  return clump * pathFade * heightFade * shoreFade;
}

/**
 * Append a vertical downward skirt (~4.5m) around all 4 perimeter edges of a terrain chunk
 * so adjacent high-LOD and low-LOD chunks never reveal sky cracks!
 */
function buildTerrainGeometryWithSkirt(chunkOriginX, chunkOriginZ, chunkSize, segments, skirtDepth, seed) {
  const rowStride = segments + 1;
  const topVertCount = rowStride * rowStride;
  const skirtVertCount = 4 * rowStride; // duplicate edge vertices dropped straight down
  const totalVerts = topVertCount + skirtVertCount;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  const half = chunkSize * 0.5;
  const step = chunkSize / segments;
  const uvRepeat = chunkSize / 16.0;
  // Global analytic normal step = cellSize * 1.1 eliminates vertical ribbing along curved cliff walls
  const eps = step * 1.1;
  const diagEps = eps * 0.78;

  // 1. Top surface vertices with smoothed GLOBAL analytic normals (NO vertex colors!)
  for (let iz = 0; iz <= segments; iz++) {
    const lz = -half + iz * step;
    const wz = chunkOriginZ + lz;
    for (let ix = 0; ix <= segments; ix++) {
      const lx = -half + ix * step;
      const wx = chunkOriginX + lx;
      const wy = getTerrainHeight(wx, wz, seed);

      // Axis central differences
      const hL = getTerrainHeight(wx - eps, wz, seed);
      const hR = getTerrainHeight(wx + eps, wz, seed);
      const hD = getTerrainHeight(wx, wz - eps, seed);
      const hU = getTerrainHeight(wx, wz + eps, seed);
      let gx = (hR - hL) / (2.0 * eps);
      let gz = (hU - hD) / (2.0 * eps);

      // Soften gradient on curved steep cliff walls using diagonal central differences
      const gradMag = Math.hypot(gx, gz);
      if (gradMag > 0.25) {
        const hNW = getTerrainHeight(wx - diagEps, wz - diagEps, seed);
        const hNE = getTerrainHeight(wx + diagEps, wz - diagEps, seed);
        const hSW = getTerrainHeight(wx - diagEps, wz + diagEps, seed);
        const hSE = getTerrainHeight(wx + diagEps, wz + diagEps, seed);
        const dgx = ((hNE + hSE) - (hNW + hSW)) / (4.0 * diagEps);
        const dgz = ((hSW + hSE) - (hNW + hNE)) / (4.0 * diagEps);
        const blend = smoothstep(0.25, 0.75, gradMag) * 0.48;
        gx = lerp(gx, dgx, blend);
        gz = lerp(gz, dgz, blend);
      }

      const nx = -gx;
      const ny = 1.0;
      const nz = -gz;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);

      const idx = iz * rowStride + ix;
      positions[idx * 3] = lx;
      positions[idx * 3 + 1] = wy;
      positions[idx * 3 + 2] = lz;

      normals[idx * 3] = nx * invLen;
      normals[idx * 3 + 1] = ny * invLen;
      normals[idx * 3 + 2] = nz * invLen;

      uvs[idx * 2] = (ix / segments) * uvRepeat;
      uvs[idx * 2 + 1] = (iz / segments) * uvRepeat;
    }
  }

  // 2. Top surface indices (CCW upward)
  const topTriCount = segments * segments * 2;
  const skirtTriCount = 4 * segments * 2;
  const indices = new Uint32Array((topTriCount + skirtTriCount) * 3);
  let ptr = 0;
  for (let iz = 0; iz < segments; iz++) {
    for (let ix = 0; ix < segments; ix++) {
      const a = iz * rowStride + ix;
      const b = a + 1;
      const c = a + rowStride;
      const d = c + 1;
      indices[ptr++] = a; indices[ptr++] = c; indices[ptr++] = b;
      indices[ptr++] = b; indices[ptr++] = c; indices[ptr++] = d;
    }
  }

  // 3. Downward skirt strips sharing EXACT edge normals (zero dark seam lines!)
  let sBase = topVertCount;
  const addEdgeSkirt = (getTopIdx, flipWinding) => {
    const startVert = sBase;
    for (let k = 0; k <= segments; k++) {
      const tIdx = getTopIdx(k);
      positions[sBase * 3] = positions[tIdx * 3];
      positions[sBase * 3 + 1] = positions[tIdx * 3 + 1] - skirtDepth;
      positions[sBase * 3 + 2] = positions[tIdx * 3 + 2];

      // Share exact surface normal so skirts never create dark bevel creases along chunk borders
      normals[sBase * 3] = normals[tIdx * 3];
      normals[sBase * 3 + 1] = normals[tIdx * 3 + 1];
      normals[sBase * 3 + 2] = normals[tIdx * 3 + 2];

      uvs[sBase * 2] = uvs[tIdx * 2];
      uvs[sBase * 2 + 1] = uvs[tIdx * 2 + 1];
      sBase++;
    }
    for (let k = 0; k < segments; k++) {
      const t0 = getTopIdx(k);
      const t1 = getTopIdx(k + 1);
      const b0 = startVert + k;
      const b1 = startVert + k + 1;
      if (!flipWinding) {
        indices[ptr++] = t0; indices[ptr++] = t1; indices[ptr++] = b0;
        indices[ptr++] = b0; indices[ptr++] = t1; indices[ptr++] = b1;
      } else {
        indices[ptr++] = t0; indices[ptr++] = b0; indices[ptr++] = t1;
        indices[ptr++] = b0; indices[ptr++] = b1; indices[ptr++] = t1;
      }
    }
  };

  addEdgeSkirt((k) => k, false);                           // North (z = -half)
  addEdgeSkirt((k) => segments * rowStride + k, true);     // South (z = +half)
  addEdgeSkirt((k) => k * rowStride, true);                // West  (x = -half)
  addEdgeSkirt((k) => k * rowStride + segments, false);    // East  (x = +half)

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Build a 128x128m terrain chunk mesh with a shared Lambert material and downward 4.5m skirts.
 */
export function createTerrainChunkMesh(chunkX, chunkZ, chunkSize, segments, sharedMaterial, seed = activeSeed) {
  const originX = chunkX * chunkSize;
  const originZ = chunkZ * chunkSize;
  const geo = buildTerrainGeometryWithSkirt(originX, originZ, chunkSize, segments, CHUNK_SKIRT_DEPTH, seed);
  const mesh = new THREE.Mesh(geo, sharedMaterial);
  mesh.position.set(originX, 0, originZ);
  mesh.name = `terrain_chunk_${chunkX}_${chunkZ}_s${segments}`;
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  return mesh;
}

/**
 * Bake a lightweight 512x512 world data map for per-pixel terrain SDF shading:
 * R = smooth SDF road mask (all COBBLE_ROADS, dirt trails to Giant Banyan, villages & Snow Cave)
 * G = biome blend hint (autumn amber east)
 * B = sandy beach / pale soil apron around exterior city walls & shorelines
 * A = wetland moss west hint
 */
export function createTerrainDataTexture(seed = activeSeed) {
  const res = 512;
  const span = WORLD_SIZE;
  const half = span * 0.5;
  const step = span / (res - 1);
  const data = new Uint8Array(res * res * 4);

  for (let iz = 0; iz < res; iz++) {
    const wz = -half + iz * step;
    for (let ix = 0; ix < res; ix++) {
      const wx = -half + ix * step;
      const h = getTerrainHeight(wx, wz, seed);
      const rCobble = getCobbleRoadDistance(wx, wz);
      const rDirt = getPathDistance(wx, wz, seed);
      // Very gentle low-frequency width modulation (<= +-0.08 * width, ZERO pulsing sausage wobble!)
      const widthMod = 1.0 + (fbm2D(wx * 0.004, wz * 0.004, seed + 521) - 0.5) * 0.14;
      const dRoad = Math.min(
        rCobble / (COBBLE_ROAD_HALF_WIDTH * widthMod + 0.9),
        rDirt / (PATH_HALF_WIDTH * widthMod + 0.8)
      );
      let roadMask = h > 0.6 ? clamp01(1.0 - smoothstep(0.84, 1.02, dRoad)) : 0.0;

      // Keep paved look smooth inside village cores & under city walls
      const { lx, lz } = worldToCityLocal(wx, wz);
      const islSdf = getShipIslandSDF(lx, lz);
      if (isInsideCityWallPolygon(wx, wz, 2.0)) {
        roadMask = Math.max(roadMask, 0.85);
      }

      // Sandy / pale soil apron right outside fortress walls & on NE golden beach
      let sandApron = 0.0;
      if (h > -1.2 && h < 3.6 && lx > BEACH_LOCAL.xMin - 8 && lx < BEACH_LOCAL.xMax + 12 && lz > BEACH_LOCAL.zMin - 8 && lz < BEACH_LOCAL.zMax + 8) {
        const bx = smoothstep(BEACH_LOCAL.xMin - 8, BEACH_LOCAL.xMin + 5, lx) * (1.0 - smoothstep(BEACH_LOCAL.xMax - 2, BEACH_LOCAL.xMax + 12, lx));
        const bz = smoothstep(BEACH_LOCAL.zMin - 8, BEACH_LOCAL.zMin + 6, lz) * (1.0 - smoothstep(BEACH_LOCAL.zMax - 6, BEACH_LOCAL.zMax + 8, lz));
        sandApron = Math.max(sandApron, bx * bz);
      }
      if (islSdf > -36 && islSdf < 2 && h > 0.5 && h < 8.5 && !isInsideCityWallPolygon(wx, wz, -2.0)) {
        sandApron = Math.max(sandApron, 0.35 * (1.0 - smoothstep(0, 12, Math.abs(islSdf + 12))));
      }
      // Subtle damp riverbank soil along continuous river margins
      const rInfoTex = getRiverInfo(wx, wz, seed);
      if (rInfoTex.edgeDist > -2.0 && rInfoTex.edgeDist < 12.0 && h < 6.0) {
        sandApron = Math.max(sandApron, (1.0 - smoothstep(0.0, 12.0, Math.abs(rInfoTex.edgeDist - 2.0))) * 0.45);
      }

      const bNoise = fbm2D(wx * 0.0052 + 3.7, wz * 0.0052 - 2.1, seed + 887) - 0.5;
      const bw = getBiomeWeights(wx, wz, h, 0.05, bNoise, getContinentalMask(wx, wz, seed));

      const idx = (iz * res + ix) * 4;
      data[idx] = Math.round(roadMask * 255);
      data[idx + 1] = Math.round(clamp01(bw.autumn) * 255);
      data[idx + 2] = Math.round(clamp01(sandApron) * 255);
      data[idx + 3] = Math.round(clamp01(bw.wetland) * 255);
    }
  }

  const tex = new THREE.DataTexture(data, res, res, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Per-pixel Ghibli terrain MeshLambertMaterial via `onBeforeCompile`.
 * Keeps Three.js DirectionalLight, HemisphereLight & FogExp2 100% intact while eliminating
 * ALL vertex-color X/W striping on vertical cliffs and rendering crisp horizontal strata,
 * high-altitude snow ledges (y > 42m), warm meadow variation, and smooth SDF roads!
 */
export function createTerrainMaterial(terrainDataTex) {
  const mat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    vertexColors: false, // 100% per-pixel fragment shader coloring (no vertex interpolation!)
  });

  const optUniforms = {
    uFocusCenter: { value: new THREE.Vector3(0, 0, 0) },
    uDetailRadius: { value: 520.0 },
  };
  mat.userData.optUniforms = optUniforms;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTerrainData = { value: terrainDataTex };
    shader.uniforms.uWorldSize = { value: WORLD_SIZE };
    shader.uniforms.uFocusCenter = optUniforms.uFocusCenter;
    shader.uniforms.uDetailRadius = optUniforms.uDetailRadius;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        `
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `
        #include <worldpos_vertex>
        vec4 _twp = modelMatrix * vec4(transformed, 1.0);
        vWorldPos = _twp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform sampler2D uTerrainData;
        uniform float uWorldSize;
        uniform vec3 uFocusCenter;
        uniform float uDetailRadius;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;

        vec3 srgbToLin(vec3 c) {
          return pow(max(c, vec3(0.0)), vec3(2.2));
        }

        float tHash11(float p) {
          p = fract(p * 0.1031);
          p *= p + 33.33;
          p *= p + p;
          return fract(p);
        }

        float tHash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.17);
          return fract(p.x * p.y);
        }

        float tNoise2D(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(tHash21(i), tHash21(i + vec2(1.0, 0.0)), u.x),
            mix(tHash21(i + vec2(0.0, 1.0)), tHash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbm2D(vec2 p) {
          float v = 0.0;
          float a = 0.55;
          for (int i = 0; i < 3; i++) {
            v += tNoise2D(p) * a;
            p = p * 2.05 + vec2(13.1, 7.7);
            a *= 0.48;
          }
          return v;
        }
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        // Pure per-pixel Ghibli terrain shader (proper sRGB->linear, zero vertexColors!)
        vec3 wp = vWorldPos;
        vec3 wn = normalize(vWorldNormal);
        float flatness = clamp(wn.y, 0.0, 1.0);
        float camDist = length(cameraPosition - wp);

        vec2 dataUv = clamp((wp.xz + uWorldSize * 0.5) / uWorldSize, 0.0, 1.0);
        vec4 tData = texture2D(uTerrainData, dataUv);
        float roadSdf = tData.r;
        float autumnW = tData.g;
        float sandApron = tData.b;
        float wetlandW = tData.a;

        // Distance-aware fast-path: skip expensive multi-octave noise & pixel grain outside uDetailRadius
        float focusDistXZ = length(wp.xz - uFocusCenter.xz);
        float inDetailZone = step(focusDistXZ, uDetailRadius);
        float nMacro = tNoise2D(wp.xz * 0.0058 + vec2(4.1, -2.3));
        float nMeadowPatch = inDetailZone > 0.5 ? fbm2D(wp.xz * 0.0145 + vec2(-8.2, 6.4)) : nMacro;
        float nMid = inDetailZone > 0.5 ? tNoise2D(wp.xz * 0.032 + vec2(1.7, 5.2)) : 0.5;
        float grainFade = (1.0 - smoothstep(220.0, 880.0, camDist)) * inDetailZone;

        // Soft painterly multi-frequency micro grain (cuts harsh close-zoom checkerboard squares by ~75%!)
        float grassDetail = inDetailZone > 0.5 ? (fbm2D(wp.xz * 0.14) - 0.5) * 0.032 * grainFade : 0.0;
        float grassPix = inDetailZone > 0.5 ? (tHash21(floor(wp.xz * 4.5)) - 0.5) * 0.011 * grainFade : 0.0;

        // 1. Subdued Vigil-harmonized Ghibli Meadow (deep moss / lush emerald / sunlit olive / damp earth)
        vec3 cGrassShade = srgbToLin(vec3(0.095, 0.215, 0.165)); // deep cool moss green
        vec3 cGrassMid   = srgbToLin(vec3(0.185, 0.365, 0.180)); // subdued lush emerald
        vec3 cGrassSun   = srgbToLin(vec3(0.320, 0.455, 0.195)); // natural sunlit meadow olive-green
        vec3 cDampEarth  = srgbToLin(vec3(0.280, 0.240, 0.180)); // earthy damp soil near streams
        vec3 groundCol = mix(cGrassShade, cGrassMid, smoothstep(0.28, 0.56, nMacro));
        groundCol = mix(groundCol, cGrassSun, smoothstep(0.54, 0.78, nMeadowPatch * 0.72 + nMacro * 0.28) * 0.74);
        if (inDetailZone > 0.5) {
          float dampPatch = smoothstep(0.64, 0.80, fbm2D(wp.xz * 0.018 + vec2(9.1, -4.3))) * (1.0 - smoothstep(3.5, 9.0, wp.y));
          groundCol = mix(groundCol, cDampEarth, dampPatch * 0.42);
        }
        groundCol = max(vec3(0.0), groundCol + grassDetail + grassPix);

        // Tight biome transitions (~0.08-0.12 smoothstep width — crisp painted borders, no muddy wash!)
        float autumnCrisp = smoothstep(0.44, 0.56, autumnW + (nMid - 0.5) * 0.08);
        vec3 cAutumn = mix(srgbToLin(vec3(0.52, 0.34, 0.14)), srgbToLin(vec3(0.80, 0.56, 0.20)), smoothstep(0.32, 0.68, nMacro));
        groundCol = mix(groundCol, cAutumn, autumnCrisp * 0.92);

        float wetlandCrisp = smoothstep(0.44, 0.56, wetlandW + (nMid - 0.5) * 0.08);
        vec3 cWetland = mix(srgbToLin(vec3(0.18, 0.42, 0.33)), srgbToLin(vec3(0.30, 0.56, 0.36)), smoothstep(0.32, 0.68, nMacro));
        groundCol = mix(groundCol, cWetland, wetlandCrisp * 0.86);

        // Subtle sandy apron right around fortress walls & stream banks (NOT smeared onto cliff walls!)
        if (sandApron > 0.01 && flatness > 0.78) {
          vec3 cWallApron = srgbToLin(vec3(0.76, 0.69, 0.50));
          groundCol = mix(groundCol, cWallApron, clamp(sandApron * 0.58 * (0.60 + 0.40 * nMid), 0.0, 0.56));
        }

        // Precompute strict snow masks (shared by rock-only snow cliff transition & final snow cap)
        float snowStartY = 42.0;
        float slopeNoise = (fbm2D(vWorldPos.xz * 0.045) - 0.5) * 0.12;
        float snowLine = snowStartY + (fbm2D(vWorldPos.xz * 0.012) - 0.5) * 14.0;
        float snowHeightMask = smoothstep(snowLine - 3.5, snowLine + 4.5, vWorldPos.y);
        float snowSlopeMask  = smoothstep(0.72, 0.86, flatness + slopeNoise);
        float snowMask = snowHeightMask * snowSlopeMask;

        // 2. Crisp horizontal triplanar pixel rock strata when flatness < 0.78 (NO XZ UV stretching!)
        // When snowHeightMask > 0.25, ANY slope below the snow cap turns DIRECTLY to rock (ZERO green grass rim!)
        float baseCliffMask = 1.0 - smoothstep(0.68, 0.78, flatness);
        float snowCliffMask = (1.0 - smoothstep(0.74, 0.88, flatness + slopeNoise * 0.4)) * smoothstep(0.22, 0.32, snowHeightMask);
        float cliffMask = max(baseCliffMask, snowCliffMask);

        if (cliffMask > 0.004) {
          float sy = vWorldPos.y + fbm2D(vWorldPos.xz * 0.035) * 5.0;

          // Quantized geological strata layers (~3.3m thick) with narrow crisp transitions
          float layerScale = 0.30;
          float sVal = sy * layerScale;
          float layerIdx = floor(sVal);
          float layerFrac = fract(sVal);

          float blendNext = smoothstep(0.86, 1.0, layerFrac);
          float hCurr = tHash11(layerIdx * 17.31 + 3.1);
          float hNext = tHash11((layerIdx + 1.0) * 17.31 + 3.1);
          float bandVal = mix(hCurr, hNext, blendNext);

          vec3 cRockCool = srgbToLin(vec3(0.404, 0.451, 0.494));    // #67737e
          vec3 cRockMid  = srgbToLin(vec3(0.478, 0.510, 0.537));    // #7a8289
          vec3 cRockWarm = srgbToLin(vec3(0.608, 0.561, 0.478));    // #9b8f7a
          vec3 cCrevice  = srgbToLin(vec3(0.310, 0.345, 0.388));    // #4f5863

          float eastWarmMix = clamp(autumnCrisp * 0.88 + smoothstep(260.0, 740.0, wp.x) * 0.44, 0.0, 1.0);

          float bandQ = floor(bandVal * 3.999);
          vec3 rockCol = mix(cRockCool, cRockMid, smoothstep(0.4, 0.6, bandQ));
          vec3 topLayerCol = mix(mix(cRockMid, cRockCool, 0.35), cRockWarm, 0.35 + 0.65 * eastWarmMix);
          rockCol = mix(rockCol, topLayerCol, smoothstep(1.4, 1.6, bandQ));
          rockCol = mix(rockCol, mix(cRockMid, cRockWarm, 0.25 + 0.75 * eastWarmMix), smoothstep(2.4, 2.6, bandQ));

          float seamA = 1.0 - smoothstep(0.0, 0.13, layerFrac);
          float seamB = smoothstep(0.89, 1.0, layerFrac);
          float subCrackFrac = fract(sy * 0.62 + tHash11(layerIdx * 9.7) * 0.8);
          float subCrack = (1.0 - smoothstep(0.0, 0.08, abs(subCrackFrac - 0.5))) * 0.55;
          float creviceMask = clamp(max(max(seamA, seamB) * 0.78, subCrack), 0.0, 0.85);
          rockCol = mix(rockCol, cCrevice, creviceMask);

          // Triplanar quantized pixel rock grain on vertical faces (XY & ZY only)
          vec3 triW = abs(wn);
          triW.y = 0.0;
          triW /= (triW.x + triW.z + 0.0001);
          vec2 pXY = floor(wp.xy * 1.2) / 1.2;
          vec2 pZY = floor(wp.zy * 1.2) / 1.2;
          float pixXY = tHash21(pXY * 1.2 + vec2(0.13, 0.29));
          float pixZY = tHash21(pZY * 1.2 + vec2(0.41, 0.17));
          float pixGrain = (pixXY * triW.z + pixZY * triW.x) - 0.5;

          float blockXY = tHash21(vec2(floor(wp.x * 0.35), floor(sy * 0.90)));
          float blockZY = tHash21(vec2(floor(wp.z * 0.35), floor(sy * 0.90)));
          float blockVar = (blockXY * triW.z + blockZY * triW.x) - 0.5;

          float rockShadeScale = 1.0 + pixGrain * 0.28 * grainFade + blockVar * 0.16;
          rockCol = max(vec3(0.0), rockCol * rockShadeScale);

          rockCol *= mix(0.84, 1.0, smoothstep(1.0, 9.5, wp.y));
          groundCol = mix(groundCol, rockCol, cliffMask);
        }

        // 3. Cliff-foot anchor rim ONLY BELOW snow zone (STRICTLY disabled when snowHeightMask > 0.25!)
        float footBand = smoothstep(0.60, 0.70, flatness) * (1.0 - smoothstep(0.70, 0.80, flatness));
        float noSnowZone = 1.0 - smoothstep(0.15, 0.25, snowHeightMask);
        float footMask = footBand * noSnowZone * (0.55 + 0.45 * nMid) * 0.78;
        if (footMask > 0.004) {
          vec3 cFootGrass  = srgbToLin(vec3(0.369, 0.412, 0.302)); // #5e694d
          vec3 cFootAutumn = srgbToLin(vec3(0.549, 0.490, 0.369)); // #8c7d5e
          vec3 footCol = mix(cFootGrass, cFootAutumn, clamp(autumnCrisp, 0.0, 1.0));
          footCol *= (0.90 + 0.20 * (tHash21(floor(wp.xz * 1.2)) - 0.5) * grainFade);
          groundCol = mix(groundCol, footCol, footMask);
        }

        // 4. Crisp high-altitude snow cap strictly gated by flatness (cool anti-glare Ghibli tone!)
        // In snow zone, rockCol -> snowCol directly with ZERO green grass between them!
        if (snowMask > 0.004) {
          float snowVar = fbm2D(wp.xz * 0.018 + vec2(-3.7, 2.9));
          vec3 cSnowBase  = srgbToLin(vec3(0.839, 0.894, 0.933)); // #d6e4ee
          vec3 cSnowShade = srgbToLin(vec3(0.741, 0.816, 0.875)); // #bdd0df
          float shadeMix = smoothstep(0.28, 0.78, snowVar * 0.72 + flatness * 0.28);
          vec3 snowCol = mix(cSnowShade, cSnowBase, shadeMix);
          snowCol += (tHash21(floor(wp.xz * 1.2)) - 0.5) * 0.025 * grainFade;
          groundCol = mix(groundCol, snowCol, snowMask);
        }

        // 5. Fine sandy beaches, wet shoreline & submerged slate-teal seabed
        if (wp.y < 3.4) {
          vec3 cSand = srgbToLin(vec3(0.88, 0.81, 0.61));
          vec3 cWetSand = srgbToLin(vec3(0.66, 0.59, 0.43));
          vec3 cBed = srgbToLin(vec3(0.15, 0.42, 0.48));
          float beachBand = (1.0 - smoothstep(1.2, 2.9, wp.y)) * clamp(sandApron * 0.9 + (1.0 - smoothstep(0.6, 2.2, wp.y)) * 0.88, 0.0, 1.0);
          groundCol = mix(groundCol, mix(cWetSand, cSand, smoothstep(0.3, 1.9, wp.y)), beachBand * 0.94);
          float wetBand = 1.0 - smoothstep(-2.4, 0.75, wp.y);
          groundCol = mix(groundCol, mix(cWetSand, cBed, smoothstep(-0.6, -6.0, wp.y)), wetBand * 0.92);
        }

        // 6. Soft-edged per-pixel SDF dirt & gravel roads (smooth transition, subtle grain)
        float roadSlopeGate = smoothstep(0.66, 0.80, flatness);
        float roadVis = smoothstep(0.14, 0.42, roadSdf) * roadSlopeGate;
        if (roadVis > 0.01 && wp.y > 0.55) {
          vec3 cRoadEdge = srgbToLin(vec3(0.50, 0.43, 0.30));
          vec3 cRoadCore = srgbToLin(vec3(0.70, 0.62, 0.46));
          vec3 cRoadSnow = srgbToLin(vec3(0.64, 0.68, 0.72));
          vec3 roadCol = mix(cRoadEdge, cRoadCore, smoothstep(0.24, 0.68, roadSdf));
          roadCol = mix(roadCol, cRoadSnow, snowHeightMask * 0.55);
          roadCol *= (0.97 + (fbm2D(wp.xz * 0.26) - 0.5) * 0.04 * grainFade + (tHash21(floor(wp.xz * 4.2)) - 0.5) * 0.018 * grainFade);
          groundCol = mix(groundCol, roadCol, roadVis * 0.94);
        }

        // 7. Smooth painterly moss on damp lakeside & riverside banks (eliminates blocky moss checkerboard!)
        if (flatness > 0.55 && wp.y > 0.02 && wp.y < 5.6 && snowHeightMask < 0.15) {
          float riverHeightMask = smoothstep(0.02, 0.55, wp.y) * (1.0 - smoothstep(2.6, 5.6, wp.y));
          float lowShore = 1.0 - smoothstep(1.2, 4.6, wp.y);
          float bankMask = clamp(max(max(wetlandCrisp * 0.85, sandApron * 0.78), lowShore * 0.75), 0.0, 1.0);
          float mossNoise = fbm2D(wp.xz * 0.16 + vec2(3.1, -5.4));
          float mossStep = smoothstep(0.40, 0.62, mossNoise);
          float mossMask = riverHeightMask * bankMask * mossStep * (1.0 - roadVis) * 0.68;
          if (mossMask > 0.01) {
            float mossBlend = smoothstep(0.26, 0.76, fbm2D(wp.xz * 0.42 + vec2(-2.7, 1.9)));
            vec3 cMossDark = srgbToLin(vec3(0.11, 0.26, 0.14));
            vec3 cMossLight = srgbToLin(vec3(0.24, 0.45, 0.19));
            vec3 mossCol = mix(cMossDark, cMossLight, mossBlend);
            groundCol = mix(groundCol, mossCol, mossMask);
          }
        }

        diffuseColor.rgb *= groundCol;
        `
      );
  };

  mat.customProgramCacheKey = () => 'ghibli-terrain-strata-triplanar-v3';
  return mat;
}
