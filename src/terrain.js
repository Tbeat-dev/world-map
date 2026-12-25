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
  // Steep riser with softer flat shelf transition
  const riser = smoothstep(0.10, 0.72, frac);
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

  const warpX = (fbmCliff2D(x * 0.0028 + 1.7, z * 0.0028 - 3.3, seed + 611) - 0.5) * 165.0;
  const warpZ = (fbmCliff2D(x * 0.0028 - 4.9, z * 0.0028 + 2.1, seed + 719) - 0.5) * 165.0;
  const wx = dx + warpX;
  const wz = dz + warpZ;
  const warpedDist = Math.hypot(wx * 0.96, wz * 1.02);

  const ang = Math.atan2(wz, wx);
  const backArc = smoothstep(0.32, -0.38, Math.sin(ang));
  const westArc = smoothstep(-0.18, -0.82, Math.cos(ang)) * smoothstep(0.45, -0.15, Math.sin(ang));
  const watchpostNotch = 1.0 - (1.0 - smoothstep(65, 165, Math.hypot(x - 620, z + 260))) * 0.9;
  const arcMask = clamp01(Math.max(backArc, westArc * 0.92)) * watchpostNotch;
  if (arcMask < 0.002) return 0;

  const ridgeEdgeNoise = (fbmCliff2D(x * 0.0036 + 8.3, z * 0.0036 - 6.1, seed + 907) - 0.5) * 86.0;
  const innerToe = 562.0 + ridgeEdgeNoise * 0.5;
  // Wide smoothstep band (~68m >= 12 cell widths) guarantees velvety cliffs with ZERO triangle zig-zags
  const crestStart = innerToe + 68.0;
  const outerDrop = 865.0 + ridgeEdgeNoise * 0.42;

  const riseT = smoothstep(innerToe, crestStart, warpedDist);
  const backFall = 1.0 - smoothstep(outerDrop - 90.0, outerDrop + 60.0, warpedDist);
  const northMerge = smoothstep(-480, -710, z);
  const rawEnv = clamp01(riseT * Math.max(backFall, northMerge * 0.85) * arcMask);
  if (rawEnv < 0.002) return 0;

  const terraced = lerp(rawEnv, smoothTerrace(rawEnv, 2.0), 0.62);
  const plateauNoise = (fbmCliff2D(x * 0.0052 - 2.4, z * 0.0052 + 5.7, seed + 1231) - 0.5) * 9.5;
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
  return (
    610 +
    Math.sin(z * 0.0038 + 0.65 + phase) * 68 +
    Math.sin(z * 0.011 - 1.1) * 22 +
    (z > 300 ? (z - 300) * 0.14 : 0)
  );
}

export function getWestRiverCenterZ(x, seed = activeSeed) {
  const phase = (seed % 787) * 0.003;
  return (
    90 +
    Math.sin(x * 0.0048 + 0.8 + phase) * 82 +
    Math.cos(x * 0.013 - 0.5) * 26
  );
}

export function getRiverInfo(x, z, seed = activeSeed) {
  let dMain = Infinity;
  let wMain = RIVER_HALF_WIDTH + 4.5;
  let mainSourceRamp = 1.0;
  if (z > -620 && z < 1180) {
    const rcx = getMainRiverCenterX(z, seed);
    const rcx2 = getMainRiverCenterX(z + 2.0, seed);
    const slope = (rcx2 - rcx) * 0.5;
    dMain = Math.abs(x - rcx) / Math.sqrt(1 + slope * slope);
    if (z > 520) wMain += smoothstep(520, 1020, z) * 28.0;
    if (z < -340) {
      wMain -= smoothstep(-340, -620, z) * 8.0;
      mainSourceRamp = smoothstep(-620, -340, z);
    }
  }

  let dWest = Infinity;
  const wWest = RIVER_HALF_WIDTH - 0.8;
  if (x < -460 && x > -1260) {
    const rcz = getWestRiverCenterZ(x, seed);
    const rcz2 = getWestRiverCenterZ(x + 2.0, seed);
    const slope = (rcz2 - rcz) * 0.5;
    dWest = Math.abs(z - rcz) / Math.sqrt(1 + slope * slope);
  }

  // Wetland scenic pond at (-760, 95)
  const pondDist = Math.hypot((x + 760) * 0.84, (z - 95) * 1.12);
  const pondRadius = 82.0;

  const mainFrac = dMain / wMain;
  const westFrac = dWest / wWest;
  const pondFrac = pondDist / pondRadius;

  const minFrac = Math.min(mainFrac, westFrac, pondFrac);
  const distToEdge =
    minFrac === mainFrac
      ? dMain - wMain
      : minFrac === westFrac
        ? dWest - wWest
        : pondDist - pondRadius;

  return {
    frac: minFrac,
    edgeDist: distToEdge,
    carveScale: minFrac === mainFrac ? mainSourceRamp : 1.0,
    inMain: mainFrac < 1.25,
    inWest: westFrac < 1.25 || pondFrac < 1.15,
    isPond: pondFrac < 1.15,
  };
}

/**
 * Secondary dirt trail curves guiding explorers between wild meadows & regions.
 */
export function getPathCenterX(z, seed = activeSeed) {
  const phase = (seed % 997) * 0.002;
  return (
    Math.sin(z * 0.011 + 0.35 + phase * 0.4) * 38.0 +
    Math.sin(z * 0.028 - 0.9) * 10.0 +
    12.0
  );
}

export function getCrossRoadCenterZ(x, seed = activeSeed) {
  const phase = (seed % 619) * 0.002;
  return 18 + Math.sin(x * 0.0085 + phase) * 26.0 + Math.cos(x * 0.022) * 7.5;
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

  let landH = 6.2 + nBroad * 28.0 + nHills * 12.5 + nDetail * 2.8 + nMicro * 0.65;

  // Gentle meadow basin framing south Cider Lake & Windrise view
  const meadowDist = Math.hypot(x - 140, z - 460);
  const meadowFlat = 1.0 - smoothstep(140.0, 390.0, meadowDist);
  landH = lerp(landH, 5.0 + nHills * 3.8 + nDetail * 0.9, meadowFlat * 0.65);

  // Rolling sightline hills dividing Meadow, Dawn Winery, Autumn Forest, and Coast
  const ridgeDivideSW = (1.0 - smoothstep(45, 220, Math.hypot(x + 390, z - 320))) * 18.0;
  const ridgeDivideSE = (1.0 - smoothstep(55, 250, Math.hypot(x - 390, z - 780))) * 24.0;
  const ridgeAutumn = (1.0 - smoothstep(65, 320, Math.hypot(x - 910, z - 210))) * 26.0;
  const ridgeEast = smoothstep(460, 760, x) * (1 - smoothstep(-280, -640, z) * 0.5) * (10.5 + Math.max(0, nBroad) * 28.0 + Math.abs(nHills) * 12.0);
  landH += ridgeDivideSW + ridgeDivideSE + ridgeAutumn + ridgeEast;

  // Western Wetland basin gently depressed near pond level
  const westBasin = smoothstep(-510, -780, x) * (1 - smoothstep(240, 520, Math.abs(z - 95)));
  landH = lerp(landH, 2.4 + nDetail * 1.4, westBasin * 0.72);

  // Dramatic 95..124m Northern Alpine Mountain Range rising behind the Cathedral!
  const northMask = smoothstep(-490, -780, z) * smoothstep(0.14, 0.72, mask);
  const peakMask = smoothstep(0.16, 0.60, mask);
  const ridgeNoise = Math.max(0, 1.0 - Math.abs(valueNoise2D(x * 0.0038 + 2.2, z * 0.0038 - 1.7, seed + 505) - 0.5) * 2.15);

  const peakMain = (1.0 - smoothstep(40, 410, Math.hypot(x + 36, z + 930))) * 74.0;
  const peakWest = (1.0 - smoothstep(40, 360, Math.hypot(x + 480, z + 790))) * 58.0;
  const peakEast = (1.0 - smoothstep(40, 370, Math.hypot(x - 420, z + 810))) * 60.0;
  const peakFarW = (1.0 - smoothstep(35, 310, Math.hypot(x + 760, z + 610))) * 44.0;
  const peakHeight = Math.max(peakMain, peakWest, peakEast, peakFarW) * peakMask;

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
 * Pure single-source-of-truth terrain elevation function for the 1920x1920m continent.
 */
export function getTerrainHeight(x, z, seed = activeSeed) {
  let h = getBaseLandHeight(x, z, seed);

  const cityDist = Math.hypot(x - CITY_CENTER.x, z - CITY_CENTER.z);
  const rInfo = getRiverInfo(x, z, seed);
  if (rInfo.frac < 1.55 && cityDist > CITY_ISLAND_RADIUS + 8.0 && !isInsideCityOrVillage(x, z, 6.0)) {
    const carveT = (1.0 - smoothstep(0.48, 1.48, rInfo.frac)) * (rInfo.carveScale ?? 1.0);
    const bedDepth = rInfo.isPond ? -3.4 : -2.6;
    const targetBed = Math.min(bedDepth, h - 4.2);
    h = lerp(h, targetBed, carveT);
  }

  if (h > 1.0 && rInfo.frac > 1.15 && !isInsideCityOrVillage(x, z, 4.0)) {
    const pDist = getPathDistance(x, z, seed);
    if (pDist < PATH_HALF_WIDTH + 2.4) {
      const pT = 1.0 - smoothstep(0.8, PATH_HALF_WIDTH + 2.4, pDist);
      h -= pT * 0.28;
    }
  }

  // Add organic domain-warped terraced cliffs framing Cider Lake directly in heightmap
  const lakeCliffH = getLakeCliffHeight(x, z, seed);
  if (lakeCliffH > 0.01) {
    h = Math.max(h, 4.2 + lakeCliffH);
  }

  // Flatten Cider Lake moat, 320m 3-tier citadel, Windrise, 3 villages, 10 POIs & cobblestone roads
  h = getSettlementFlatten(x, z, h);

  return h;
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
  const colors = new Float32Array(totalVerts * 3);
  const tmpColor = new THREE.Color();

  const half = chunkSize * 0.5;
  const step = chunkSize / segments;
  const uvRepeat = chunkSize / 16.0;
  // Global analytic normal step = cellSize * 0.5 (zero chunk boundary seams!)
  const eps = Math.max(0.9, step * 0.5);

  // 1. Top surface vertices with GLOBAL analytic normals (eliminates chunk boundary lighting seams!)
  for (let iz = 0; iz <= segments; iz++) {
    const lz = -half + iz * step;
    const wz = chunkOriginZ + lz;
    for (let ix = 0; ix <= segments; ix++) {
      const lx = -half + ix * step;
      const wx = chunkOriginX + lx;
      const wy = getTerrainHeight(wx, wz, seed);
      getGroundColor(wx, wz, tmpColor, undefined, seed);

      const hL = getTerrainHeight(wx - eps, wz, seed);
      const hR = getTerrainHeight(wx + eps, wz, seed);
      const hD = getTerrainHeight(wx, wz - eps, seed);
      const hU = getTerrainHeight(wx, wz + eps, seed);
      const nx = hL - hR;
      const ny = 2.0 * eps;
      const nz = hD - hU;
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

      colors[idx * 3] = tmpColor.r;
      colors[idx * 3 + 1] = tmpColor.g;
      colors[idx * 3 + 2] = tmpColor.b;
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

  // 3. Downward skirt strips sharing EXACT edge normals & colors (zero dark seam lines!)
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

      // Match edge surface vertex color seamlessly (no artificial darkening)
      colors[sBase * 3] = colors[tIdx * 3];
      colors[sBase * 3 + 1] = colors[tIdx * 3 + 1];
      colors[sBase * 3 + 2] = colors[tIdx * 3 + 2];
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
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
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
      const dRoad = Math.min(rCobble / (COBBLE_ROAD_HALF_WIDTH + 1.6), rDirt / (PATH_HALF_WIDTH + 1.2));
      let roadMask = h > 0.6 ? clamp01(1.0 - smoothstep(0.68, 1.05, dRoad)) : 0.0;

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
    vertexColors: false, // Driven strictly per-pixel in fragment shader!
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTerrainData = { value: terrainDataTex };
    shader.uniforms.uWorldSize = { value: WORLD_SIZE };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;
        `
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `
        #include <worldpos_vertex>
        vec4 _twp = modelMatrix * vec4(transformed, 1.0);
        vTerrainWorldPos = _twp.xyz;
        vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform sampler2D uTerrainData;
        uniform float uWorldSize;
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;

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

        float tFbm(vec2 p) {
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
        // Per-pixel Ghibli terrain coloring (zero vertex-color X/W striping!)
        vec3 wp = vTerrainWorldPos;
        vec3 wn = normalize(vTerrainWorldNormal);
        float flatness = clamp(wn.y, 0.0, 1.0);
        float camDist = length(cameraPosition - wp);

        vec2 dataUv = clamp((wp.xz + uWorldSize * 0.5) / uWorldSize, 0.0, 1.0);
        vec4 tData = texture2D(uTerrainData, dataUv);
        float roadSdf = tData.r;
        float autumnW = tData.g;
        float sandApron = tData.b;
        float wetlandW = tData.a;

        // Soft low-freq world noise for painted Ghibli meadow color washes
        float nMacro = tFbm(wp.xz * 0.0065 + vec2(4.1, -2.3));
        float nMid = tNoise2D(wp.xz * 0.032 + vec2(1.7, 5.2));
        float grainFade = 1.0 - smoothstep(140.0, 620.0, camDist);

        // Distance-fading pixel grain (zero moiré)
        float grassPix = (tHash21(floor(wp.xz * 1.45)) - 0.5) * 0.065 * grainFade;

        // 1. Flatland Meadow base (#48823c gentle moss -> #6ca84b sunlit grass -> warm yellow-green highlights)
        vec3 cGrassShade = vec3(0.282, 0.510, 0.235);
        vec3 cGrassMid = vec3(0.424, 0.659, 0.294);
        vec3 cGrassSun = vec3(0.565, 0.755, 0.310);
        vec3 groundCol = mix(cGrassShade, cGrassMid, smoothstep(0.18, 0.62, nMacro));
        groundCol = mix(groundCol, cGrassSun, smoothstep(0.56, 0.90, nMacro + (nMid - 0.5) * 0.22) * 0.68);
        groundCol += grassPix;

        // Blend Autumn Forest (east) warm honey/ochre meadow
        vec3 cAutumn = mix(vec3(0.52, 0.36, 0.16), vec3(0.76, 0.56, 0.22), nMacro);
        groundCol = mix(groundCol, cAutumn, autumnW * 0.85);

        // Blend Western Wetland moss
        vec3 cWetland = mix(vec3(0.20, 0.44, 0.35), vec3(0.32, 0.58, 0.38), nMacro);
        groundCol = mix(groundCol, cWetland, wetlandW * 0.78);

        // Subtle warm pale dirt wash near cliff toes & outside city wall
        float toeWash = (1.0 - smoothstep(0.70, 0.90, flatness)) * 0.35 + sandApron * 0.55;
        vec3 cWarmSoil = vec3(0.72, 0.64, 0.46);
        groundCol = mix(groundCol, cWarmSoil, clamp(toeWash * (0.45 + 0.55 * nMid), 0.0, 0.58));

        // 2. Horizontal Ghibli geological rock strata (PER-PIXEL, NO stretched XZ UV!)
        float cliffMask = 1.0 - smoothstep(0.56, 0.78, flatness);
        if (cliffMask > 0.005) {
          float warp = (tFbm(wp.xz * 0.015 + vec2(2.3, -1.9)) - 0.5) * 5.2;
          float sA = sin((wp.y + warp) * 0.58) * 0.5 + 0.5;
          float sB = cos((wp.y * 1.42 - warp * 0.75)) * 0.5 + 0.5;
          float strataBand = clamp(sA * 0.66 + sB * 0.34, 0.0, 1.0);
          // Simple triplanar-weighted pixel rock grain so vertical cliffs look crisp at every angle
          vec3 triW = abs(wn);
          triW = triW / (triW.x + triW.y + triW.z + 0.0001);
          float gXY = tHash21(floor(wp.xy * 0.85));
          float gZY = tHash21(floor(wp.zy * 0.85));
          float triGrain = (gXY * triW.z + gZY * triW.x) * 0.075 * grainFade;

          vec3 cRockCool = vec3(0.24, 0.30, 0.36);
          vec3 cRockMid = vec3(0.38, 0.43, 0.47);
          vec3 cRockWarm = vec3(0.49, 0.47, 0.44);
          vec3 rockCol = mix(cRockCool, cRockMid, smoothstep(0.18, 0.62, strataBand));
          rockCol = mix(rockCol, cRockWarm, smoothstep(0.68, 0.96, strataBand) * 0.65);
          rockCol += triGrain;
          // Grounded ambient shade near base of cliff
          rockCol *= mix(0.84, 1.0, smoothstep(1.5, 11.0, wp.y));
          groundCol = mix(groundCol, rockCol, cliffMask);
        }

        // 3. High-altitude alpine snow (y > 42m): hugs flatter ledges, sheds cleanly off steep rock!
        float snowLine = 42.0 + (nMacro - 0.5) * 9.0;
        float snowAlt = smoothstep(snowLine, snowLine + 10.0, wp.y);
        float snowFlat = smoothstep(0.64, 0.78, flatness);
        float snowMask = snowAlt * snowFlat;
        if (snowMask > 0.005) {
          vec3 cSnow = mix(vec3(0.79, 0.86, 0.93), vec3(0.95, 0.97, 1.0), smoothstep(0.25, 0.85, flatness));
          groundCol = mix(groundCol, cSnow, snowMask * 0.95);
        }

        // 4. Sandy beaches, wet shoreline & submerged turquoise seabed
        if (wp.y < 3.4) {
          vec3 cSand = vec3(0.89, 0.81, 0.59);
          vec3 cWetSand = vec3(0.68, 0.61, 0.44);
          vec3 cBed = vec3(0.16, 0.48, 0.52);
          float beachBand = (1.0 - smoothstep(1.2, 3.3, wp.y)) * clamp(sandApron * 0.9 + (1.0 - smoothstep(0.6, 2.2, wp.y)) * 0.85, 0.0, 1.0);
          groundCol = mix(groundCol, mix(cWetSand, cSand, smoothstep(0.3, 2.2, wp.y)), beachBand * 0.92);
          float wetBand = 1.0 - smoothstep(-2.4, 0.8, wp.y);
          groundCol = mix(groundCol, mix(cWetSand, cBed, smoothstep(-0.6, -6.5, wp.y)), wetBand * 0.9);
        }

        // 5. Smooth per-pixel SDF dirt & cobblestone roads (ZERO jagged vertex borders!)
        if (roadSdf > 0.02 && wp.y > 0.55) {
          vec3 cRoadEdge = vec3(0.62, 0.54, 0.36);
          vec3 cRoadCore = vec3(0.82, 0.74, 0.56);
          vec3 roadCol = mix(cRoadEdge, cRoadCore, smoothstep(0.15, 0.68, roadSdf));
          roadCol += (tHash21(floor(wp.xz * 1.1)) - 0.5) * 0.05 * grainFade;
          groundCol = mix(groundCol, roadCol, smoothstep(0.02, 0.32, roadSdf) * 0.94);
        }

        diffuseColor.rgb *= groundCol;
        `
      );
  };

  mat.customProgramCacheKey = () => 'ghibli-terrain-strata-sdf-v1';
  return mat;
}
