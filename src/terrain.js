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
  getCobbleGroundBlend,
  getLakeDepthMask,
  getSettlementFlatten,
  isInsideCityOrVillage,
  isNearCityBridge,
  isOnCobbleRoad,
} from './settlements.js';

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
    { x: 650 + Math.sin(s) * 28, z: 620 + Math.cos(s) * 22, r: 95, h: 16.0 },
    { x: -690 + Math.cos(s) * 24, z: 480 + Math.sin(s) * 24, r: 84, h: 14.0 },
    { x: 755 + Math.sin(s * 1.4) * 22, z: -260 + Math.cos(s) * 24, r: 78, h: 15.5 },
  ];
}

/**
 * Continental mask in [0, 1]: mainland spans ~1450..1550m across,
 * surrounded by deep open ocean and 3 offshore islands.
 */
export function getContinentalMask(x, z, seed = activeSeed) {
  const angle = Math.atan2(z, x);
  const dist = Math.hypot(x * 0.96, z * 1.0);

  const coastNoise = (fbm2D(x * 0.0022 + 3.1, z * 0.0022 - 2.4, seed + 131) - 0.5) * 220;
  const bayCarve = Math.sin(angle * 3.0 + 0.7) * 58 + Math.cos(angle * 5.0 - 0.4) * 32;
  // Scenic southern bay framing the Harbor & Lighthouse at (92, 668)
  const southBay = smoothstep(320, 620, z) * (1 - smoothstep(40, 220, Math.abs(x - 105))) * 58;

  const coastRadius = 720 + coastNoise + bayCarve - southBay;
  let mask = 1.0 - smoothstep(coastRadius - 90, coastRadius + 55, dist);

  // Add 3 picturesque offshore islets
  const islands = getIslands(seed);
  for (let i = 0; i < islands.length; i++) {
    const isl = islands[i];
    const id = Math.hypot(x - isl.x, z - isl.z);
    const iMask = 1.0 - smoothstep(isl.r * 0.48, isl.r * 1.18, id);
    mask = Math.max(mask, iMask * 0.84);
  }

  return mask;
}

/**
 * Center X of River 1 (Main Winding River): flows N -> S past Crossroads Watchpost
 * between Cider Lake and Amber Autumn Forest down to the southern coast.
 */
export function getMainRiverCenterX(z, seed = activeSeed) {
  const phase = (seed % 997) * 0.0025;
  return (
    340 +
    Math.sin(z * 0.0058 + 0.65 + phase) * 54 +
    Math.sin(z * 0.015 - 1.1) * 18 +
    (z > 180 ? (z - 180) * 0.16 : 0)
  );
}

/**
 * Center Z of River 2 (Western Wetland Stream): meanders from northwest highlands
 * through the western wetland pond out to the western sea.
 */
export function getWestRiverCenterZ(x, seed = activeSeed) {
  const phase = (seed % 787) * 0.003;
  return (
    58 +
    Math.sin(x * 0.0072 + 0.8 + phase) * 62 +
    Math.cos(x * 0.018 - 0.5) * 20
  );
}

/**
 * Distance to nearest river or wetland pond.
 */
export function getRiverInfo(x, z, seed = activeSeed) {
  let dMain = Infinity;
  let wMain = RIVER_HALF_WIDTH + 3.5;
  let mainSourceRamp = 1.0;
  if (z > -380 && z < 780) {
    const rcx = getMainRiverCenterX(z, seed);
    const rcx2 = getMainRiverCenterX(z + 2.0, seed);
    const slope = (rcx2 - rcx) * 0.5;
    dMain = Math.abs(x - rcx) / Math.sqrt(1 + slope * slope);
    if (z > 340) wMain += smoothstep(340, 680, z) * 22.0;
    if (z < -200) {
      wMain -= smoothstep(-200, -380, z) * 6.5;
      mainSourceRamp = smoothstep(-380, -200, z);
    }
  }

  let dWest = Infinity;
  const wWest = RIVER_HALF_WIDTH - 0.8;
  if (x < -270 && x > -820) {
    const rcz = getWestRiverCenterZ(x, seed);
    const rcz2 = getWestRiverCenterZ(x + 2.0, seed);
    const slope = (rcz2 - rcz) * 0.5;
    dWest = Math.abs(z - rcz) / Math.sqrt(1 + slope * slope);
  }

  // Wetland scenic pond at (-455, 60)
  const pondDist = Math.hypot((x + 455) * 0.84, (z - 60) * 1.12);
  const pondRadius = 56.0;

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
  const meadowDist = Math.hypot(x - 45, z - 280);
  const meadowFlat = 1.0 - smoothstep(100.0, 260.0, meadowDist);
  landH = lerp(landH, 4.8 + nHills * 3.8 + nDetail * 0.9, meadowFlat * 0.65);

  // Rolling sightline hills dividing Meadow, Dawn Winery, Autumn Forest, and Coast
  const ridgeDivideSW = (1.0 - smoothstep(30, 145, Math.hypot(x + 210, z - 190))) * 16.0;
  const ridgeDivideSE = (1.0 - smoothstep(35, 165, Math.hypot(x - 240, z - 510))) * 22.0;
  const ridgeAutumn = (1.0 - smoothstep(45, 220, Math.hypot(x - 585, z - 140))) * 24.0;
  const ridgeEast = smoothstep(260, 480, x) * (1 - smoothstep(-160, -400, z) * 0.5) * (9.5 + Math.max(0, nBroad) * 26.0 + Math.abs(nHills) * 11.0);
  landH += ridgeDivideSW + ridgeDivideSE + ridgeAutumn + ridgeEast;

  // Western Wetland basin gently depressed near pond level
  const westBasin = smoothstep(-290, -480, x) * (1 - smoothstep(160, 340, Math.abs(z - 60)));
  landH = lerp(landH, 2.2 + nDetail * 1.4, westBasin * 0.72);

  // Dramatic 80..110m Northern Alpine Mountain Range rising behind the Cathedral!
  const northMask = smoothstep(-265, -490, z) * smoothstep(0.14, 0.72, mask);
  const peakMask = smoothstep(0.16, 0.60, mask);
  const ridgeNoise = Math.max(0, 1.0 - Math.abs(valueNoise2D(x * 0.0052 + 2.2, z * 0.0052 - 1.7, seed + 505) - 0.5) * 2.15);

  const peakMain = (1.0 - smoothstep(25, 290, Math.hypot(x + 22, z + 600))) * 64.0;
  const peakWest = (1.0 - smoothstep(25, 245, Math.hypot(x + 310, z + 510))) * 50.0;
  const peakEast = (1.0 - smoothstep(25, 255, Math.hypot(x - 275, z + 520))) * 52.0;
  const peakFarW = (1.0 - smoothstep(20, 210, Math.hypot(x + 490, z + 390))) * 38.0;
  const peakHeight = Math.max(peakMain, peakWest, peakEast, peakFarW) * peakMask;

  const mountainLift =
    northMask * (12.0 + ridgeNoise * 16.0 + Math.max(0, nHills + 0.25) * 10.0) +
    peakHeight;

  landH += mountainLift;

  // Blend smoothly into coastal sand beach and ocean seabed
  const seaFloor = -18.0 + nHills * 4.0;
  let h = lerp(seaFloor, landH, smoothstep(0.05, 0.42, mask));

  // Subtle raised coastal shoulder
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
  let bx1 = 340;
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
    length: 34.0,
    width: 6.4,
    deckY: 3.2,
  });

  // Bridge 2: Stone arched river bridge near Crossroads Watchpost (NE highway)
  const bzWatch = -125;
  const bxWatch = getMainRiverCenterX(bzWatch, seed);
  bridges.push({
    id: 'bridge_watchpost',
    x: bxWatch,
    z: bzWatch,
    rotY: 0,
    length: 36.0,
    width: 8.4,
    deckY: 4.5,
    stone: true,
  });

  // Bridge 3: Western Wetland footbridge
  const bx2 = -525;
  const bz2 = getWestRiverCenterZ(bx2, seed);
  const rSlope = getWestRiverCenterZ(bx2 + 2.0, seed) - bz2;
  bridges.push({
    id: 'bridge_west',
    x: bx2,
    z: bz2,
    rotY: Math.PI * 0.5 - Math.atan(rSlope * 0.5),
    length: 28.0,
    width: 5.4,
    deckY: 2.2,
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
const _cHighlandRock = new THREE.Color('#6f7b83');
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

  const cliffT = smoothstep(0.20, 0.38, slope);
  if (cliffT > 0.005 && h < SNOW_HEIGHT - 5) {
    target.lerp(_cHighlandRock, cliffT * 0.76);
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

  // Pale golden sandy beach hugging front-right outer base of island citadel (+X, +Z)
  if (x > 128 && x < 186 && z > 0 && z < 84 && h > -1.0 && h < 3.6) {
    const bx = smoothstep(130, 146, x) * (1.0 - smoothstep(172, 186, x));
    const bz = smoothstep(0, 14, z) * (1.0 - smoothstep(66, 84, z));
    target.lerp(_cCoastSand, bx * bz * 0.92);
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
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const tmpColor = new THREE.Color();

  const half = chunkSize * 0.5;
  const step = chunkSize / segments;
  const uvRepeat = chunkSize / 16.0;

  // 1. Top surface vertices
  for (let iz = 0; iz <= segments; iz++) {
    const lz = -half + iz * step;
    const wz = chunkOriginZ + lz;
    for (let ix = 0; ix <= segments; ix++) {
      const lx = -half + ix * step;
      const wx = chunkOriginX + lx;
      const wy = getTerrainHeight(wx, wz, seed);
      getGroundColor(wx, wz, tmpColor, undefined, seed);

      const idx = iz * rowStride + ix;
      positions[idx * 3] = lx;
      positions[idx * 3 + 1] = wy;
      positions[idx * 3 + 2] = lz;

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

  // 3. Downward skirt strips on all 4 edges (North, South, West, East)
  let sBase = topVertCount;
  const addEdgeSkirt = (getTopIdx, flipWinding) => {
    const startVert = sBase;
    for (let k = 0; k <= segments; k++) {
      const tIdx = getTopIdx(k);
      positions[sBase * 3] = positions[tIdx * 3];
      positions[sBase * 3 + 1] = positions[tIdx * 3 + 1] - skirtDepth;
      positions[sBase * 3 + 2] = positions[tIdx * 3 + 2];

      uvs[sBase * 2] = uvs[tIdx * 2];
      uvs[sBase * 2 + 1] = uvs[tIdx * 2 + 1];

      // Slightly darker skirt tone hides seam gracefully
      colors[sBase * 3] = colors[tIdx * 3] * 0.86;
      colors[sBase * 3 + 1] = colors[tIdx * 3 + 1] * 0.86;
      colors[sBase * 3 + 2] = colors[tIdx * 3 + 2] * 0.86;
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
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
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
