import * as THREE from 'three';
import { fxMaterial } from '../map/src/core/material.js';
import { instancedPlane } from '../map/src/core/geometry/instanced.js';
import { mulberry32 } from '../map/src/core/rng.js';
import { uploadChanged, uploadPrefix } from '../map/src/combat/uploads.js';
import {
  CARD_SHARE,
  CLUMPS,
  cardGrowth,
  clumpsOf,
  leafGeometry,
  shapeOf,
  trunkGeometry,
} from '../map/src/survival/grove/shapes.js';
import { bark, core, lichen, palettes } from '../map/src/survival/grove/palette.js';
import { sheetsOf, uvRect } from '../map/src/packs/grove/leafSheet.js';
import { sampleMotion } from '../map/src/packs/grove/motion.js';
import { role, species } from '../map/src/packs/grove/species.js';
import { barkPaint, inked, shrubPaint, treePaint } from '../map/src/packs/grove/shaders.js';
import { WORLD_SIZE, WORLD_HALF, SEA_LEVEL, SNOW_HEIGHT } from './worldConfig.js';
import {
  getTerrainHeight,
  getTerrainNormal,
  getRiverInfo,
  getPathDistance,
  getBiomeAt,
} from './terrain.js';
import {
  isInsideCityWallPolygon,
  getCobbleRoadDistance,
  getLakeDepthMask,
  isNearCityBridge,
  VILLAGES,
  WINDRISE_TREE,
} from './settlements.js';

export const VIGIL_CHUNK_SIZE = 24; // 24m x 24m streaming grid
const TREE_SPECIES = 0;
const BROAD_SPECIES = 1;
const BUSH_SPECIES = 2;
const SHAPES = [5, 5, 4]; // 5 TREE + 5 BROAD + 4 BUSH = 14 shapes
const TOTAL_SHAPES = SHAPES.reduce((a, b) => a + b, 0);

const HEIGHT_BAKE_SIZE = 1024; // 2.73m/texel over 2800m -> <= 0.02m height diff on meadow slopes!
const HEIGHT_MIN_Y = -20.0;
const HEIGHT_MAX_Y = 140.0;
const HEIGHT_SPAN_Y = HEIGHT_MAX_Y - HEIGHT_MIN_Y;

const PLANT_CHUNK_CACHE_MAX = 640;
const PLANT_CAPACITY_PER_SHAPE = 144;
const SHADE_POOL_CAP = 768;
const LIVE_RECORD = 14;
const LIVE_LAYOUT = { stand: [4, 0], pose: [4, 4], state: [4, 8], lean: [2, 12] };

// Vigil 4-ring nested clipmap grass lattice constants
const TILE_CELLS = 16;
const ROOT_GAP = 0.095;
const PAIR = TILE_CELLS + TILE_CELLS / 2;
const PACKED_ROOTS = (PAIR * TILE_CELLS) / 2;
const MEADOW_RADII = [16.0, 30.0, 48.0, 72.0];
const JOINTS = [3, 2, 1];
const WIND_DIR = new THREE.Vector2(0.96, 0.28);
const GUST_SPEED = 9.0;
const KEY_SUN_DEFAULT = new THREE.Vector3(0.45, 0.78, 0.42).normalize();
const MAX_CHUNKS_BUILT_PER_FRAME = 1;
const CHUNK_HYSTERESIS_M = 12.0;
const MIN_TREE_STREAM_RADIUS_M = 108.0; // Always populate full surrounding view (never 1 tiny cluster!)
const GRASS_MIN_HEIGHT_M = 0.45;
const GRASS_MAX_HEIGHT_M = 0.95;

// Notice: NO trail.js, NO paving/medallion inlay, NO flat ground plane!
export const VIGIL_SOURCES_USED = [
  'map/src/survival/grass.js & grassShader.js (4-ring nested InstancedBufferGeometry clipmap, heightmap/mask overlay)',
  'map/src/survival/grove/shapes.js (shapeOf, leafGeometry, trunkGeometry, clumpsOf — 14 shapes)',
  'map/src/survival/grove/palette.js (jade/moss/teal/crimson palettes, bark/lichen/core)',
  'map/src/survival/grove/shaders.js (leaf/bark/shade procedural sway & ink shading)',
  'map/src/packs/grove/{leafSheet.js,motion.js,species.js,shaders.js} (procedural RGBA leaf atlas)',
  'map/src/core/{material.js,geometry/instanced.js,rng.js}, map/src/combat/uploads.js',
];

const _rows = (roles, index) => {
  const out = Array.from({ length: 9 }, () => new THREE.Vector4());
  for (const [name, table] of Object.entries(roles)) {
    out[role[name]].fromArray(table[index]);
  }
  return out;
};

/**
 * Bake real Lục Địa Gió height & mask DataTextures once at startup (zero per-frame CPU cost).
 * - worldHeightTex: 16-bit packed real terrain height (R=hi, G=lo, B=normalY) with NearestFilter + 4-tap GLSL bilinear decode.
 * - worldMaskTex:   RGBA LinearFilter
 *     R = no-grass / built zone (city wall interior, cobble roads, dirt paths, bridges, village plazas)
 *     G = water zone (sea, lake, moat, rivers)
 *     B = meadow suitability (1 = lush grass, 0 = steep cliff, sandy shore, snow)
 *     A = safe tree exclusion buffer around walls, roads, bridges, villages & World Tree sanctuary
 */
export function bakeWorldHeightAndMask(seed, size = HEIGHT_BAKE_SIZE) {
  const heightBytes = new Uint8Array(size * size * 4);
  const maskBytes = new Uint8Array(size * size * 4);
  const norm = new THREE.Vector3();

  let minY = Infinity;
  let maxY = -Infinity;

  for (let iz = 0; iz < size; iz++) {
    const v = (iz + 0.5) / size;
    const wz = -WORLD_HALF + v * WORLD_SIZE;
    for (let ix = 0; ix < size; ix++) {
      const u = (ix + 0.5) / size;
      const wx = -WORLD_HALF + u * WORLD_SIZE;

      const h = getTerrainHeight(wx, wz, seed);
      if (h < minY) minY = h;
      if (h > maxY) maxY = h;

      getTerrainNormal(wx, wz, norm, seed);
      const ny = Math.max(0, Math.min(1, norm.y));

      const normH = Math.max(0, Math.min(1, (h - HEIGHT_MIN_Y) / HEIGHT_SPAN_Y));
      const h16 = Math.round(normH * 65535);
      const hi = (h16 >> 8) & 255;
      const lo = h16 & 255;

      const pIdx = (iz * size + ix) * 4;
      heightBytes[pIdx] = hi;
      heightBytes[pIdx + 1] = lo;
      heightBytes[pIdx + 2] = Math.round(ny * 255);
      heightBytes[pIdx + 3] = 255;

      const roadDist = getCobbleRoadDistance(wx, wz);
      const pathDist = getPathDistance(wx, wz, seed);
      const inCityGrass = isInsideCityWallPolygon(wx, wz, 2.5);
      const inCityTreeBuf = isInsideCityWallPolygon(wx, wz, 16.0);
      const nearBridge = isNearCityBridge(wx, wz, 4.5);
      const nearBridgeTree = isNearCityBridge(wx, wz, 11.0);

      let inVillageCore = 0.0;
      let inVillageTreeBuf = 0.0;
      for (let vi = 0; vi < VILLAGES.length; vi++) {
        const vil = VILLAGES[vi];
        const vd = Math.hypot(wx - vil.x, wz - vil.z);
        if (vd < vil.radius * 0.62) inVillageCore = Math.max(inVillageCore, 1.0);
        else if (vd < vil.radius * 0.85) {
          inVillageCore = Math.max(inVillageCore, 1.0 - (vd - vil.radius * 0.62) / (vil.radius * 0.23));
        }
        if (vd < vil.radius + 14.0) inVillageTreeBuf = 1.0;
      }

      const wrDist = Math.hypot(wx - WINDRISE_TREE.x, wz - WINDRISE_TREE.z);
      const inWindriseBuf = wrDist < 42.0 ? 1.0 : 0.0;

      // R: no-grass zone (roads, plazas, inside city wall, bridges, village centers)
      let noGrass = 0.0;
      if (inCityGrass || nearBridge) noGrass = 1.0;
      if (roadDist < 5.6) noGrass = 1.0;
      else if (roadDist < 8.4) noGrass = Math.max(noGrass, 1.0 - (roadDist - 5.6) / 2.8);
      if (pathDist < 4.2) noGrass = 1.0;
      else if (pathDist < 6.4) noGrass = Math.max(noGrass, 1.0 - (pathDist - 4.2) / 2.2);
      noGrass = Math.max(noGrass, inVillageCore);

      // G: water zone (sea, Cider Lake, moat, rivers — getRiverInfo returns inMain/inWest/isPond, NOT inAny!)
      const lakeMask = getLakeDepthMask(wx, wz);
      const rInfo = getRiverInfo(wx, wz, seed);
      const inRiver = Boolean(rInfo && (rInfo.inMain || rInfo.inWest || rInfo.isPond));
      const riverWater = inRiver && rInfo.frac < 1.32 ? 1.0 - Math.max(0, (rInfo.frac - 0.92) / 0.40) : 0.0;
      const seaWater = h <= SEA_LEVEL + 0.18 ? 1.0 : Math.max(0, 1.0 - (h - (SEA_LEVEL + 0.18)) / 0.8);
      const waterMask = Math.max(seaWater, Math.max(lakeMask, riverWater));

      // B: meadow suitability (1 = lush grass, 0 = steep cliff, sandy shore, snow)
      const slopeSuit = ny <= 0.72 ? 0.0 : ny >= 0.86 ? 1.0 : (ny - 0.72) / 0.14;
      const beachSuit = h <= SEA_LEVEL + 0.7 ? 0.0 : h >= SEA_LEVEL + 2.2 ? 1.0 : (h - (SEA_LEVEL + 0.7)) / 1.5;
      const snowSuit = h >= SNOW_HEIGHT - 4.0 ? 0.0 : h <= SNOW_HEIGHT - 14.0 ? 1.0 : (SNOW_HEIGHT - 4.0 - h) / 10.0;
      const meadowSuit = slopeSuit * beachSuit * snowSuit;

      // A: safe tree exclusion buffer (1 = forbid trees/bushes here)
      const noTree =
        inCityTreeBuf ||
        nearBridgeTree ||
        inVillageTreeBuf > 0.5 ||
        inWindriseBuf > 0.5 ||
        roadDist < 10.5 ||
        pathDist < 8.0 ||
        waterMask > 0.05 ||
        (inRiver && rInfo.frac < 1.45) ||
        ny < 0.84 ||
        h < SEA_LEVEL + 1.4 ||
        h > SNOW_HEIGHT - 8.0
          ? 1.0
          : 0.0;

      maskBytes[pIdx] = Math.round(Math.max(0, Math.min(1, noGrass)) * 255);
      maskBytes[pIdx + 1] = Math.round(Math.max(0, Math.min(1, waterMask)) * 255);
      maskBytes[pIdx + 2] = Math.round(Math.max(0, Math.min(1, meadowSuit)) * 255);
      maskBytes[pIdx + 3] = Math.round(Math.max(0, Math.min(1, noTree)) * 255);
    }
  }

  const worldHeightTex = new THREE.DataTexture(heightBytes, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  worldHeightTex.flipY = false;
  worldHeightTex.minFilter = THREE.NearestFilter;
  worldHeightTex.magFilter = THREE.NearestFilter;
  worldHeightTex.wrapS = THREE.ClampToEdgeWrapping;
  worldHeightTex.wrapT = THREE.ClampToEdgeWrapping;
  worldHeightTex.generateMipmaps = false;
  worldHeightTex.needsUpdate = true;

  const worldMaskTex = new THREE.DataTexture(maskBytes, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  worldMaskTex.flipY = false;
  worldMaskTex.minFilter = THREE.LinearFilter;
  worldMaskTex.magFilter = THREE.LinearFilter;
  worldMaskTex.wrapS = THREE.ClampToEdgeWrapping;
  worldMaskTex.wrapT = THREE.ClampToEdgeWrapping;
  worldMaskTex.generateMipmaps = false;
  worldMaskTex.needsUpdate = true;

  function sampleMask(wx, wz) {
    const u = Math.max(0, Math.min(0.9999, (wx + WORLD_HALF) / WORLD_SIZE));
    const v = Math.max(0, Math.min(0.9999, (wz + WORLD_HALF) / WORLD_SIZE));
    const ix = Math.floor(u * size);
    const iz = Math.floor(v * size);
    const pIdx = (iz * size + ix) * 4;
    return {
      noGrass: maskBytes[pIdx] / 255,
      water: maskBytes[pIdx + 1] / 255,
      meadow: maskBytes[pIdx + 2] / 255,
      noTree: maskBytes[pIdx + 3] / 255,
    };
  }

  function sampleDecodedTexHeight(wx, wz) {
    const u = Math.max(0, Math.min(1, (wx + WORLD_HALF) / WORLD_SIZE));
    const v = Math.max(0, Math.min(1, (wz + WORLD_HALF) / WORLD_SIZE));
    const tx = u * size - 0.5;
    const tz = v * size - 0.5;
    const ix = Math.floor(tx);
    const iz = Math.floor(tz);
    const fx = tx - ix;
    const fz = tz - iz;
    const readAt = (cx, cz) => {
      const rx = Math.max(0, Math.min(size - 1, cx));
      const rz = Math.max(0, Math.min(size - 1, cz));
      const pIdx = (rz * size + rx) * 4;
      const h16 = heightBytes[pIdx] * 256 + heightBytes[pIdx + 1];
      return HEIGHT_MIN_Y + (h16 / 65535) * HEIGHT_SPAN_Y;
    };
    const h00 = readAt(ix, iz);
    const h10 = readAt(ix + 1, iz);
    const h01 = readAt(ix, iz + 1);
    const h11 = readAt(ix + 1, iz + 1);
    return (h00 * (1 - fx) + h10 * fx) * (1 - fz) + (h01 * (1 - fx) + h11 * fx) * fz;
  }

  function sampleHeight(wx, wz) {
    return getTerrainHeight(wx, wz, seed);
  }

  return {
    worldHeightTex,
    worldMaskTex,
    size,
    minY: Number(minY.toFixed(2)),
    maxY: Number(maxY.toFixed(2)),
    sampleMask,
    sampleDecodedTexHeight,
    sampleHeight,
    dispose() {
      worldHeightTex.dispose();
      worldMaskTex.dispose();
    },
  };
}

// 4-tap manual bilinear decode from 16-bit RG-packed DataTexture (universal WebGL precision: 2.4mm!)
const heightDecodeGLSL = /* glsl */ `
  uniform sampler2D uWorldHeightTex;
  uniform sampler2D uWorldMaskTex;
  uniform float uWorldSize;
  uniform float uHeightTexSize;
  uniform float uHeightMin;
  uniform float uHeightSpan;

  float decodeRGHeight(vec4 c) {
    float hi = floor(c.r * 255.0 + 0.5);
    float lo = floor(c.g * 255.0 + 0.5);
    float normH = (hi * 256.0 + lo) / 65535.0;
    return uHeightMin + normH * uHeightSpan;
  }

  float sampleWorldHeight(vec2 xz) {
    vec2 uv = clamp((xz + uWorldSize * 0.5) / uWorldSize, 0.0, 1.0);
    vec2 texel = uv * uHeightTexSize - 0.5;
    vec2 f = fract(texel);
    vec2 baseUv = (floor(texel) + 0.5) / uHeightTexSize;
    float stepUv = 1.0 / uHeightTexSize;
    float h00 = decodeRGHeight(texture2D(uWorldHeightTex, clamp(baseUv, 0.0, 1.0)));
    float h10 = decodeRGHeight(texture2D(uWorldHeightTex, clamp(baseUv + vec2(stepUv, 0.0), 0.0, 1.0)));
    float h01 = decodeRGHeight(texture2D(uWorldHeightTex, clamp(baseUv + vec2(0.0, stepUv), 0.0, 1.0)));
    float h11 = decodeRGHeight(texture2D(uWorldHeightTex, clamp(baseUv + vec2(stepUv, stepUv), 0.0, 1.0)));
    return mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
  }
`;

// Vigil 4-ring nested clipmap grass conforming directly to real Lục Địa Gió terrain height & mask
// NOTE: Pure GLSL ES 1.00 float math (floor/mod — NO integer % which fails to compile in ShaderMaterial!)
const meadowVertex = /* glsl */ `
  attribute vec4 tileOrigin;
  uniform vec2 uCenter;
  uniform float uSeconds;
  uniform float uDayFactor;
  uniform float uWindStrength;
  uniform vec3 uFogColor;
  uniform float uFogStart;
  uniform float uFogEnd;
  varying vec3 vPigment;
  ${heightDecodeGLSL}

  void main() {
    gl_Position = vec4(3.0, 3.0, 3.0, 1.0);
    vPigment = vec3(0.0);

    float gridStep = tileOrigin.z;
    float clipRadius = tileOrigin.w;
    float idxF = floor(position.z + 0.5);
    #ifdef PACKED_ROOTS
      float pairF = ${PAIR}.0;
      float halfTileF = ${TILE_CELLS / 2}.0;
      float colF = mod(idxF, pairF);
      float rowPairF = floor(idxF / pairF);
      bool first = colF < halfTileF;
      vec2 local = vec2(
        first ? (colF * 2.0 + 1.0) : (colF - halfTileF),
        rowPairF * 2.0 + (first ? 0.0 : 1.0)
      );
    #else
      float tileF = ${TILE_CELLS}.0;
      vec2 local = vec2(mod(idxF, tileF), floor(idxF / tileF));
      if (gridStep < 8.0 && mod(local.x, 2.0) + mod(local.y, 2.0) < 0.5) return;
    #endif

    vec2 cell = (tileOrigin.xy + local) * gridStep;
    float rnd = hash(cell + vec2(0.52, 1.97));
    float rnd2 = hash(cell.yx + vec2(4.09, 0.77));
    vec2 p = (cell + 0.5 + vec2(rnd - 0.5, rnd2 - 0.5) * 0.98) * ${ROOT_GAP};
    vec2 rel = p - uCenter;
    float radius = length(rel);
    float fade = 1.0 - smoothstep(0.68 + 0.12 * rnd, 0.94 + 0.06 * rnd2, radius / clipRadius);
    if (fade < 0.01) return;

    // Mask strictly against real Lục Địa Gió roads, city walls, bridges, water, beaches, cliffs & snow!
    // Valid meadow pixels keep density >= 0.85!
    vec2 mUv = clamp((p + uWorldSize * 0.5) / uWorldSize, 0.0, 1.0);
    vec4 mask = texture2D(uWorldMaskTex, mUv);
    if (mask.r > 0.42 || mask.g > 0.22 || mask.b < 0.20) return;

    float patchiness = noise(p * 0.34);
    float fringe = noise(p * 1.9);
    float edgeSoft = (1.0 - smoothstep(0.18, 0.42, mask.r)) * smoothstep(0.20, 0.58, mask.b);
    float cover = clamp(edgeSoft * (0.86 + 0.14 * patchiness), 0.0, 1.0);
    if (cover < 0.15) return;

    float groundY = sampleWorldHeight(p);
    if (groundY < 0.15) return;

    float chaos = fract(rnd * 19.77 + rnd2 * 8.01);
    float biome = patchiness * 0.60 + fringe * 0.26 + chaos * 0.14;
    float sedge = smoothstep(0.26, 0.48, biome);
    float reed = smoothstep(0.54, 0.76, biome);
    float plume = step(0.955, chaos) * smoothstep(0.42, 0.64, biome);

    // Tall lush Ghibli meadow blades (0.45m - 0.95m, balanced with 1.8m traveler!)
    float rawH = mix(${GRASS_MIN_HEIGHT_M.toFixed(2)}, ${GRASS_MAX_HEIGHT_M.toFixed(2)}, clamp(0.25 * sedge + 0.35 * reed + 0.20 * plume + 0.38 * rnd, 0.0, 1.0));
    float h = rawH * mix(0.65, 1.0, fade) * sqrt(cover);
    if (h < 0.08) return;

    float w = (0.042 + 0.024 * sedge - 0.010 * reed) * (0.72 + 0.62 * rnd2);
    w *= mix(1.0, 2.15, smoothstep(8.0, 40.0, radius)) * mix(0.75, 1.0, fade);

    float gust = sin(dot(p, vec2(0.82, -0.63)) - uSeconds * 1.75 + patchiness * 4.0);
    vec2 wind = vec2(0.11 + 0.14 * gust, 0.08 * cos(uSeconds * 1.6 + p.x * 0.72 + patchiness * 3.0)) * (0.55 + uWindStrength * 0.45);
    float a = 6.2831853 * fract(7.23 * rnd + 4.57 * rnd2);
    vec2 natural = vec2(cos(a), sin(a));
    vec2 tilt = wind * (0.82 + reed * 0.28) + natural * (0.18 + 0.30 * chaos);
    float lean = length(tilt);
    vec2 heading = tilt / max(0.001, lean);

    float curve = position.y;
    float bend = min(1.42, atan(lean * 1.15));
    float theta = bend * (0.36 + 0.64 * curve);
    vec3 world = vec3(p.x, groundY - 0.02, p.y);
    world.xz += heading * sin(theta) * curve * h;
    world.y += cos(theta) * curve * h;

    vec2 toEye = normalize(cameraPosition.xz - p + vec2(0.0001));
    vec2 side = normalize(vec2(-toEye.y, toEye.x) + natural * (0.41 + curve * 0.28));
    float seedHead = smoothstep(0.71, 0.81, curve) * plume;
    float taper = mix(1.0 - curve * 0.80, 0.56 + seedHead * 0.78, plume);
    world.xz += position.x * w * taper * side;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);

    // Subdued deep mossy-emerald at night, rich Ghibli meadow by day
    vec3 rootNight = vec3(0.015, 0.045, 0.032);
    vec3 rootDay = vec3(0.055, 0.145, 0.068);
    vec3 root = mix(rootNight, rootDay, uDayFactor) * (0.84 + 0.30 * patchiness);

    vec3 tipNight = mix(vec3(0.042, 0.135, 0.092), vec3(0.072, 0.178, 0.088), sedge);
    tipNight = mix(tipNight, vec3(0.105, 0.205, 0.098), reed);
    vec3 tipDay = mix(vec3(0.155, 0.355, 0.158), vec3(0.245, 0.445, 0.170), sedge);
    tipDay = mix(tipDay, vec3(0.360, 0.495, 0.188), reed);
    vec3 tip = mix(tipNight, tipDay, uDayFactor);
    tip = mix(tip, vec3(0.72, 0.48, 0.19), seedHead);

    float face = 0.78 + 0.22 * dot(side, vec2(0.8, -0.6)) + 0.18 * position.x;
    float sparkle = pow(max(0.0, dot(natural, vec2(0.71, -0.7))), 8.0);
    float sun = (0.76 + 0.36 * chaos + 0.38 * patchiness) * face;
    vec3 blade = mix(root, tip * sun, pow(curve, 1.15));
    blade += mix(vec3(0.04, 0.09, 0.07), vec3(0.18, 0.20, 0.09), uDayFactor) * sparkle * pow(curve, 4.0);
    float fogT = smoothstep(uFogStart, uFogEnd, radius);
    vPigment = mix(blade, uFogColor, fogT * 0.42);
  }
`;

const meadowFragment = /* glsl */ `
  varying vec3 vPigment;
  void main() {
    gl_FragColor = vec4(vPigment, 1.0);
  }
`;

// Vigil grove shaders seated directly onto real terrain height (stored in lean.x!)
const groveCommon = /* glsl */ `
  uniform float uSeconds;
  uniform vec2 uCenter;
  uniform float uDayFactor;
  uniform float uWindStrength;
  uniform vec3 uSunColor;
  uniform vec3 uFogColor;
  uniform float uFogStart;
  uniform float uFogEnd;
  varying vec3 vNormalW;
  varying vec3 vWorld;
  varying vec2 vAir; // x: sky AO, y: fog factor
  varying vec2 vMark; // x: palette index, y: tone
  void airAt(vec2 p, float t, float drift, out vec2 wind) {
    float gust = sin(dot(p, vec2(0.82, -0.63)) - t * 1.73 + drift * 4.0);
    wind = vec2(0.11 + 0.13 * gust, 0.084 * cos(t * 1.6 + p.x * 0.72 + drift * 3.0)) * (0.55 + uWindStrength * 0.45);
  }
`;

const grovePlanted = /* glsl */ `
  ${groveCommon}
  attribute vec4 stand, pose, state;
  attribute vec2 lean; // lean.x = real terrain groundY - 0.15
  uniform float height, stump, supple, sag;
  uniform vec4 joints[${CLUMPS}], middles[${CLUMPS}];
  uniform vec2 heading;
  uniform vec3 sun;
  const float BEAT = 0.62831853;
  vec2 turned(vec2 v) { float c = cos(stand.z), s = sin(stand.z); return vec2(v.x * c + v.y * s, v.y * c - v.x * s); }
  vec2 downwind(float ahead, float side) { return heading * ahead + vec2(-heading.y, heading.x) * side; }
  vec2 trunkBend(float y) {
    float h = clamp(y / height, 0.0, 1.0);
    return downwind(pose.x * 0.16, pose.x * 0.02) * h * h * supple;
  }
  vec3 boughed(vec3 p, int k, float whole, float time) {
    vec3 joint = joints[k].xyz, middle = middles[k].xyz;
    joint.xz = turned(joint.xz);
    middle.xz = turned(middle.xz);
    float own = middles[k].w, live = 0.45 + min(pose.w, 1.6) * 0.5;
    vec2 wind;
    airAt(stand.xy + middle.xz * stand.w, uSeconds, own, wind);
    vec2 pull = (wind - vec2(0.11, 0.0)) * 0.8;
    vec2 push = downwind(pose.y * (0.30 + 0.10 * own), pose.y * 0.05) + pull / max(1.0, length(pull) * 1.5)
      + downwind(sin(time * 1.72 + own * 17.0) * 0.055, cos(time * 1.31 + own * 11.0) * 0.045) * live;
    vec3 way = middle - joint, from = p - joint;
    float reach = length(way);
    way /= max(reach, 1e-4);
    vec3 force = vec3(push.x, -0.42 * dot(push, way.xz) - pose.z * sag, push.y) * joints[k].w;
    force *= min(1.0, 0.62 * reach / max(length(force), 1e-3));
    float bend = max(whole, smoothstep(0.0, 0.72, dot(from, way) / max(reach, 1e-4)));
    vec3 to = from + cross(cross(way, force), from) * bend / max(reach, 1e-4);
    p = joint + to * length(from) / max(length(to), 1e-3);
    p.xz += trunkBend(joint.y);
    return p;
  }
`;

const groveFinish = /* glsl */ `
  uniform float uDayFactor;
  uniform vec3 uSunColor;
  uniform vec3 uFogColor;
  varying vec3 vNormalW;
  varying vec3 vWorld;
  varying vec2 vAir;
  varying vec2 vMark;
  ${inked}
  vec3 tintTree(vec3 c) {
    // Grounded deep moss green at night, rich sunlit Ghibli foliage by day (never bright purple!)
    c = inked(c) * (1.0 + 0.10 * vMark.y) * mix(0.55, 1.08, vAir.x);
    vec3 nightMul = vec3(0.58, 0.78, 0.66) * 0.72;
    vec3 dayMul = mix(vec3(0.95, 1.02, 0.90), uSunColor * 1.15, 0.35) * 1.38;
    c *= mix(nightMul, dayMul, uDayFactor);
    return mix(c, uFogColor, vAir.y * 0.45);
  }
`;

const groveLeafVertex = /* glsl */ `
  attribute vec3 arm;
  attribute vec4 face, leaf;
  attribute float clump;
  uniform vec4 beat[9], rule[9], prints[3];
  uniform vec3 middle;
  uniform float grow, dim;
  varying vec2 cloth, patch_;
  varying vec4 card;
  ${grovePlanted}
  void main() {
    int corner = int(mod(leaf.x + 0.5, 4.0));
    int k = int((leaf.x + 0.5) * 0.25);
    vec2 c = vec2(corner == 1 || corner == 3 ? 0.5 : -0.5, corner > 1 ? 0.5 : -0.5);
    patch_ = c + 0.5;
    if (k == 9) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      cloth = vec2(0.0); card = vec4(0.0); vNormalW = vec3(0.0, 1.0, 0.0); vWorld = vec3(0.0); vAir = vec2(1.0, 0.0); vMark = vec2(0.0);
      return;
    }
    float time = uSeconds + state.w * 10.0;
    float phase = leaf.z * 0.024639942;
    vec3 at = position;
    vec3 way = arm * grow;
    at.xz = turned(at.xz);
    way.xz = turned(way.xz);
    vec4 b = beat[k], r = rule[k];
    vec4 cell = prints[k == 4 ? 2 : k > 6 ? 1 : 0];
    cloth = cell.xy + patch_ * cell.zw;
    vec3 n = face.xyz;
    n.xz = turned(n.xz);
    vNormalW = n;
    vec3 from = position - middle;
    vec3 to = vec3(turned(from.xz), 0.0).xzy;
    float facing = (dot(to.xz, sun.xz) - dot(from.xz, vec2(0.64, 0.34))) / (length(from) + 0.4);
    card = vec4(face.w * 1.25 + 0.34 * facing - dim, phase, leaf.y / 127.5 - 1.0, float(k));
    vec3 p = boughed(at + way, int(clump + 0.5), 0.86, time);
    float edge = length(c) * 2.0;
    float tip = r.y < 0.5 ? 1.0 : r.y < 1.5 ? edge : patch_.y * patch_.y;
    float wave = time * BEAT * b.y * 0.8 + dot(at, vec3(2.1, 1.4, 1.8)) + phase * 0.35;
    float tremble = b.x * (0.30 + 0.34 * min(pose.w, 1.3)) * tip;
    p.xz += downwind(sin(wave), 0.6 * cos(wave * 0.83)) * tremble;
    p.y += sin(wave * 1.19 + 1.0) * tremble * 0.45;
    vWorld = vec3(stand.x, lean.x, stand.y) + p * stand.w;
    float far = length(vWorld.xz - uCenter);
    vAir = vec2(leaf.w / 255.0, smoothstep(uFogStart, uFogEnd, far));
    vMark = vec2(state.y, state.z);
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

const groveLeafFragment = (shrub) => /* glsl */ `
  uniform sampler2D sheet;
  uniform vec3 sun, shades[5], bodies[5], lights[5];
  uniform float uSeconds, grain, shine, scale;
  uniform vec2 form;
  varying vec2 cloth, patch_;
  varying vec4 card;
  vec3 shade, body, light, glow, moss, rest;
  float time;
  ${groveFinish}
  ${shrub ? shrubPaint : treePaint}
  void main() {
    vec4 tex = texture2D(sheet, cloth);
    if (tex.a < cut()) discard;
    int k = int(vMark.x + 0.5);
    shade = shades[k];
    body = bodies[k];
    light = lights[k];
    glow = clamp(mix(light, vec3(1.0, 1.18, 0.42), 0.22), 0.0, 1.0);
    moss = light * vec3(0.76, 1.0, 0.64);
    time = uSeconds;
    rest = vec3(0.0, (vWorld.y - 2.0) / scale, 0.0);
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vWorld);
    vec3 c = paint(tex, N, V);
    gl_FragColor = vec4(tintTree(c), 1.0);
  }
`;

const groveBarkVertex = /* glsl */ `
  attribute vec3 limb;
  attribute float clump;
  varying vec3 rest, branch;
  varying vec2 wrap;
  ${grovePlanted}
  void main() {
    wrap = uv;
    branch = limb;
    rest = position;
    vec3 p = position;
    p.xz = turned(p.xz);
    float h = clamp(p.y / height, 0.0, 1.0);
    if (clump > -0.5) p = boughed(p, int(clump + 0.5), 0.0, uSeconds + state.w * 10.0);
    else p.xz += trunkBend(p.y);
    vec3 n = normal;
    n.xz = turned(n.xz);
    vNormalW = n;
    vWorld = vec3(stand.x, lean.x, stand.y) + p * stand.w;
    float far = length(vWorld.xz - uCenter);
    vAir = vec2(mix(1.0, 0.58, smoothstep(0.25, 0.6, h)), smoothstep(uFogStart, uFogEnd, far));
    vMark = vec2(0.0, state.z);
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

const groveBarkFragment = /* glsl */ `
  uniform vec3 sun, bark, pale, core, top;
  uniform vec4 collar;
  uniform float grain;
  varying vec3 rest, branch;
  varying vec2 wrap;
  ${groveFinish}
  ${barkPaint}
  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vWorld);
    float lit = dot(N, sun);
    float white, paper;
    vec3 base;
    vec3 c = branch.y > 9.5 ? bark * mix(0.6, 1.15, smoothstep(0.2, 0.85, lit * 0.5 + 0.5)) : paintBark(N, V, lit, base, white, paper);
    gl_FragColor = vec4(tintTree(c), 1.0);
  }
`;

const shadeVertex = /* glsl */ `
  attribute vec4 pool, mood;
  attribute float aGroundY;
  varying vec2 at, ground;
  varying vec3 tone;
  void main() {
    at = position.xy;
    ground = pool.xy + position.xy * pool.zw;
    tone = mood.xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(ground.x + mood.w * 0.35, aGroundY + 0.08, ground.y, 1.0);
  }
`;

const shadeFragment = /* glsl */ `
  uniform float uSeconds;
  uniform float uDayFactor;
  varying vec2 at, ground;
  varying vec3 tone;
  void main() {
    float d = length(at);
    if (d > 1.0) discard;
    vec2 p = ground * 2.3 + vec2(sin(uSeconds * 0.7 + tone.y), cos(uSeconds * 0.53 + tone.y)) * 0.12 + tone.z;
    float mottled = mix(0.55, 1.0, smoothstep(0.30, 0.62, noise(p) * 0.6 + noise(p * 2.6) * 0.4));
    float a = (1.0 - smoothstep(0.35, 1.0, d)) * mottled * tone.x * mix(0.65, 0.46, uDayFactor);
    gl_FragColor = vec4(0.015, 0.028, 0.022, a);
  }
`;

function makeGrassTile(segments, roots) {
  const vertices = [];
  const indices = [];
  const size = segments * 2 + 1;
  for (let root = 0; root < roots; root++) {
    for (let i = 0; i < segments; i++) {
      const j = root * size + i * 2;
      const t = i / segments;
      vertices.push(-1, t, root, 1, t, root);
      indices.push(j, j + 1, j + 2);
      if (i + 1 < segments) indices.push(j + 2, j + 1, j + 3);
    }
    vertices.push(0, 1, root);
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.instanceCount = 0;
  return geo;
}

const chunkHash = (seed, ix, iz) =>
  Math.imul(Math.imul(seed ^ 0x2f6b1d, 0x9e3779b1) ^ Math.imul(ix, 0x5bd1e995) ^ Math.imul(iz, 0x1b873593), 0x85ebca6b) >>> 0;

/**
 * Deterministic Vigil grove placement strictly conforming to real Lục Địa Gió terrain & masks.
 * NO trail.js dependency — uses real road/wall/village/bridge/water/slope/snow/WorldTree masks!
 */
function buildRealMapPlantChunk(seed, ix, iz, baked) {
  const rng = mulberry32(chunkHash(seed, ix, iz));
  const cx = ix * VIGIL_CHUNK_SIZE;
  const cz = iz * VIGIL_CHUNK_SIZE;
  const half = VIGIL_CHUNK_SIZE * 0.48;

  // Quick broadphase skip if the center & 4 corners are completely excluded (deep sea / city center / snow)
  const testOffsets = [[0, 0], [-half, -half], [half, -half], [-half, half], [half, half]];
  let anyValid = false;
  for (let k = 0; k < testOffsets.length; k++) {
    const m = baked.sampleMask(cx + testOffsets[k][0], cz + testOffsets[k][1]);
    if (m.noTree < 0.5 && m.water < 0.12 && m.meadow > 0.25) {
      anyValid = true;
      break;
    }
  }
  if (!anyValid) return { trees: [], bushes: [] };

  const trees = [];
  const bushes = [];
  const biome = getBiomeAt(cx, cz, seed);
  const isAutumn = biome?.id === 'autumn';
  // Lush deep emerald/moss/teal palette (autumn accents only in real autumn biome!)
  const paletteChoices = isAutumn ? [1, 3, 3, 0] : [0, 1, 1, 2, 0];

  const desiredTrees = 2 + Math.floor(rng() * 3); // 2..4 trees per 24x24m chunk
  for (let attempt = 0; attempt < 22 && trees.length < desiredTrees; attempt++) {
    const x = cx + (rng() * 2 - 1) * half;
    const z = cz + (rng() * 2 - 1) * half;
    const m = baked.sampleMask(x, z);
    if (m.noTree > 0.35 || m.water > 0.08 || m.noGrass > 0.25 || m.meadow < 0.32) continue;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 6.2)) continue;

    const sp = rng() < 0.55 ? TREE_SPECIES : BROAD_SPECIES;
    const size = sp === TREE_SPECIES ? 0.88 + rng() * 0.42 : 0.96 + rng() * 0.44;
    const y = baked.sampleHeight(x, z) - 0.15;
    if (y < SEA_LEVEL + 1.1 || y > SNOW_HEIGHT - 8.0) continue;

    trees.push({
      x,
      z,
      groundY: y,
      species: sp,
      shape: Math.floor(rng() * SHAPES[sp]),
      size,
      yaw: rng() * Math.PI * 2,
      leaves: paletteChoices[Math.floor(rng() * paletteChoices.length)],
      tone: rng() * 2 - 1,
      phase: rng(),
    });
  }

  const desiredBushes = 3 + Math.floor(rng() * 5); // 3..7 bushes per chunk
  for (let attempt = 0; attempt < 28 && bushes.length < desiredBushes; attempt++) {
    let x = cx + (rng() * 2 - 1) * half;
    let z = cz + (rng() * 2 - 1) * half;
    let leaf = paletteChoices[Math.floor(rng() * paletteChoices.length)];
    if (trees.length > 0 && rng() < 0.68) {
      const host = trees[Math.floor(rng() * trees.length)];
      const a = rng() * Math.PI * 2;
      const dist = 2.0 + rng() * 2.4;
      x = host.x + Math.cos(a) * dist;
      z = host.z + Math.sin(a) * dist;
      leaf = host.leaves;
    }
    const m = baked.sampleMask(x, z);
    if (m.noTree > 0.35 || m.water > 0.08 || m.noGrass > 0.25 || m.meadow < 0.30) continue;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 1.6)) continue;
    if (bushes.some((b) => Math.hypot(b.x - x, b.z - z) < 1.8)) continue;

    const y = baked.sampleHeight(x, z) - 0.10;
    if (y < SEA_LEVEL + 0.9 || y > SNOW_HEIGHT - 8.0) continue;

    bushes.push({
      x,
      z,
      groundY: y,
      species: BUSH_SPECIES,
      shape: Math.floor(rng() * SHAPES[BUSH_SPECIES]),
      size: 0.56 + rng() * 0.28,
      yaw: rng() * Math.PI * 2,
      leaves: leaf,
      tone: rng() * 2 - 1,
      phase: rng(),
    });
  }

  return { trees, bushes };
}

/**
 * Integrated Vigil Grass (4-ring clipmap) + Grove (14 shapes) overlay for real Lục Địa Gió terrain.
 * - Zero flat ground plane, zero trail.js winding stone path, zero brass medallion dais!
 * - Conforms strictly to real getTerrainHeight() via baked 16-bit worldHeightTex & worldMaskTex.
 * - Deterministic 24m x 24m chunk streaming (max 1 new chunk built per frame, velocity-prioritized).
 */
export function createVigilTerrainStream(scene, options = {}) {
  const seed = options.seed ?? 4207;
  const root = new THREE.Group();
  root.name = 'vigil_terrain_overlay';
  root.userData._skipBatch = true;
  scene.add(root);

  const baked = bakeWorldHeightAndMask(seed, HEIGHT_BAKE_SIZE);

  const uSeconds = { value: 0 };
  const uCenter = { value: new THREE.Vector2(0, 0) };
  const uSunColor = { value: new THREE.Color('#ffe9c4') };
  const uSunDir = { value: KEY_SUN_DEFAULT.clone() };
  const uFogColor = { value: new THREE.Color('#7faad6') };
  const uDayFactor = { value: 0.85 };
  const uWindStrength = { value: 1.0 };
  const uFogStart = { value: 42.0 };
  const uFogEnd = { value: 98.0 };
  const disposables = [];

  // 1. VIGIL 4-RING NESTED CLIPMAP GRASS (3 draw calls total, hugs real terrain!)
  const grassGroup = new THREE.Group();
  grassGroup.name = 'vigil_meadow_clipmap';
  root.add(grassGroup);

  const grassSheets = [];
  let grassInstanceCount = 0;
  for (let index = 0; index < 3; index++) {
    const rings = index === 2 ? [2, 3] : [index];
    const capacity = rings.reduce((n, rIdx) => {
      const tiles = Math.ceil(MEADOW_RADII[rIdx] / (ROOT_GAP * TILE_CELLS * 2 ** rIdx)) + 2;
      return n + (2 * tiles + 1) ** 2;
    }, 0);
    const roots = index < 2 ? PACKED_ROOTS : TILE_CELLS ** 2;
    const originAttr = new THREE.InstancedBufferAttribute(new Float32Array(4 * capacity), 4);
    originAttr.setUsage(THREE.DynamicDrawUsage);
    const geo = makeGrassTile(JOINTS[index], roots);
    geo.setAttribute('tileOrigin', originAttr);
    disposables.push(geo);

    const mat = fxMaterial({
      uniforms: {
        uCenter,
        uSeconds,
        uDayFactor,
        uWindStrength,
        uFogColor,
        uFogStart,
        uFogEnd,
        uWorldHeightTex: { value: baked.worldHeightTex },
        uWorldMaskTex: { value: baked.worldMaskTex },
        uWorldSize: { value: WORLD_SIZE },
        uHeightTexSize: { value: HEIGHT_BAKE_SIZE },
        uHeightMin: { value: HEIGHT_MIN_Y },
        uHeightSpan: { value: HEIGHT_SPAN_Y },
      },
      defines: { PACKED_ROOTS: index < 2 },
      vertexChunks: ['hash21_a', 'noise2d'],
      vertex: meadowVertex,
      fragment: meadowFragment,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    disposables.push(mat);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `vigil_grass_ring_${index}`;
    mesh.frustumCulled = false;
    mesh.renderOrder = 3 - index * 0.1;
    grassGroup.add(mesh);
    grassSheets.push({ rings, roots, originAttr, geo, mesh, lastUsed: 0 });
  }

  // 2. VIGIL GROVE (14 prewarmed shapes: 5 TREE + 5 BROAD + 4 BUSH, 1 shared InterleavedBuffer!)
  const groveGroup = new THREE.Group();
  groveGroup.name = 'vigil_grove_pool';
  root.add(groveGroup);

  const treeSheet = sheetsOf(species[0].sheet).leaf;
  const bushSheet = sheetsOf(species[BUSH_SPECIES].sheet).leaf;
  const inks = {
    shades: { value: palettes[0] },
    bodies: { value: palettes[1] },
    lights: { value: palettes[2] },
  };
  const sharedGrove = {
    uSeconds,
    uCenter,
    uDayFactor,
    uWindStrength,
    uSunColor,
    uFogColor,
    uFogStart,
    uFogEnd,
    heading: { value: WIND_DIR },
    sun: uSunDir,
  };

  const liveBuffer = new THREE.InstancedInterleavedBuffer(
    new Float32Array(LIVE_RECORD * PLANT_CAPACITY_PER_SHAPE * TOTAL_SHAPES),
    LIVE_RECORD
  );
  liveBuffer.setUsage(THREE.DynamicDrawUsage);

  const groveSlots = [];
  let shapeCursor = 0;
  for (let kind = 0; kind < SHAPES.length; kind++) {
    const plantDef = species[kind];
    const isShrub = kind === BUSH_SPECIES;
    for (let n = 0; n < SHAPES[kind]; n++) {
      const baseOffset = shapeCursor * PLANT_CAPACITY_PER_SHAPE * LIVE_RECORD;
      shapeCursor++;

      const buffers = {};
      for (const [attrName, [size, offset]] of Object.entries(LIVE_LAYOUT)) {
        buffers[attrName] = new THREE.InterleavedBufferAttribute(liveBuffer, size, baseOffset + offset);
      }

      const shape = shapeOf(seed, kind, n);
      const leafGeo = leafGeometry(shape);
      for (const [attrName, attr] of Object.entries(buffers)) leafGeo.setAttribute(attrName, attr);
      const [from, length] = leafGeo.userData.ranges[2];
      leafGeo.setDrawRange(from, length);
      disposables.push(leafGeo);

      const joints = Array.from({ length: CLUMPS }, () => new THREE.Vector4(0, 0, 0, 1));
      const middles = Array.from({ length: CLUMPS }, () => new THREE.Vector4(0, 0, 0, 1));
      const clumpData = clumpsOf(shape);
      clumpData.joints.forEach((at, idx) => {
        const [lx, ly, lz] = shape.lobes[idx];
        joints[idx].set(at[0], at[1], at[2], plantDef.wood ? (idx ? 1 : 0.6) : 0.9);
        middles[idx].set(lx, ly, lz, (idx * 0.618) % 1);
      });
      const lobN = shape.lobes.length || 1;
      const middle = new THREE.Vector3(
        shape.lobes.reduce((s, l) => s + l[0], 0) / lobN,
        shape.lobes.reduce((s, l) => s + l[1], 0) / lobN,
        shape.lobes.reduce((s, l) => s + l[2], 0) / lobN
      );

      const formUniforms = {
        height: { value: shape.height },
        joints: { value: joints },
        middles: { value: middles },
        supple: { value: isShrub ? 0 : 1 },
        sag: { value: plantDef.roles.outer[0][3] * 0.8 },
        stump: { value: isShrub ? -1 : 0.92 },
        middle: { value: middle },
        grow: { value: cardGrowth(CARD_SHARE[2]) },
      };

      const leafMat = fxMaterial({
        vertex: groveLeafVertex,
        fragment: groveLeafFragment(isShrub),
        side: THREE.DoubleSide,
        defines: { PAPER_LEAF: 1 },
        vertexChunks: ['hash21_a', 'noise2d'],
        uniforms: {
          ...sharedGrove,
          ...inks,
          ...formUniforms,
          sheet: { value: isShrub ? bushSheet : treeSheet },
          prints: { value: ['cluster', 'leaf', 'bud'].map((c) => new THREE.Vector4(...uvRect(c))) },
          beat: { value: _rows(plantDef.roles, 1) },
          rule: { value: _rows(plantDef.roles, 3) },
          dim: { value: isShrub ? 0.36 : 0.40 },
          form: { value: new THREE.Vector2(plantDef.shading?.base ?? 0, plantDef.shading?.under ?? 0) },
          grain: { value: 0.8 },
          shine: { value: 0.38 },
          scale: { value: isShrub ? 0.48 : 0.65 },
        },
      });
      disposables.push(leafMat);

      const leafMesh = new THREE.Mesh(leafGeo, leafMat);
      leafMesh.name = `vigil_grove_leaves_${plantDef.key}_${n}`;
      leafMesh.frustumCulled = false;
      leafMesh.visible = false;
      leafMesh.renderOrder = 2;
      groveGroup.add(leafMesh);

      let woodMesh = null;
      if (plantDef.wood) {
        const woodGeo = trunkGeometry(shape);
        for (const [attrName, attr] of Object.entries(buffers)) woodGeo.setAttribute(attrName, attr);
        disposables.push(woodGeo);
        const woodMat = fxMaterial({
          vertex: groveBarkVertex,
          fragment: groveBarkFragment,
          side: THREE.DoubleSide,
          defines: plantDef.wood.soft ? { SOFT_BARK: 1 } : {},
          chunks: ['hash21_a', 'noise2d'],
          uniforms: {
            ...sharedGrove,
            ...formUniforms,
            bark: { value: bark },
            pale: { value: lichen },
            core: { value: core },
            top: { value: new THREE.Vector3(...plantDef.wood.top) },
            collar: { value: new THREE.Vector4(...plantDef.wood.wash) },
            grain: { value: 0.8 },
          },
        });
        disposables.push(woodMat);
        woodMesh = new THREE.Mesh(woodGeo, woodMat);
        woodMesh.name = `vigil_grove_wood_${plantDef.key}_${n}`;
        woodMesh.frustumCulled = false;
        woodMesh.visible = false;
        woodMesh.renderOrder = 2.1;
        groveGroup.add(woodMesh);
      }

      groveSlots.push({
        kind,
        n,
        isShrub,
        shape,
        buffers,
        leafMesh,
        woodMesh,
        count: 0,
      });
    }
  }

  // Dappled shade pool seated directly onto real terrain height via aGroundY (1 draw call!)
  const shadeGeo = instancedPlane({
    count: 0,
    attributes: {
      pool: [new Float32Array(4 * SHADE_POOL_CAP), 4, true],
      mood: [new Float32Array(4 * SHADE_POOL_CAP), 4, true],
      aGroundY: [new Float32Array(SHADE_POOL_CAP), 1, true],
    },
  });
  disposables.push(shadeGeo);
  const shadeMat = fxMaterial({
    vertex: shadeVertex,
    fragment: shadeFragment,
    fragmentChunks: ['hash21_a', 'noise2d'],
    uniforms: { uSeconds, uDayFactor },
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
  });
  disposables.push(shadeMat);
  const shadeMesh = new THREE.Mesh(shadeGeo, shadeMat);
  shadeMesh.name = 'vigil_grove_shade';
  shadeMesh.renderOrder = 0.8;
  shadeMesh.frustumCulled = false;
  shadeMesh.visible = false;
  groveGroup.add(shadeMesh);

  // Deterministic LRU cache for chunk plant layouts (keyed by "cx,cz")
  const activeChunkKeys = new Set();
  const activeChunkCoords = [];
  const plantChunkCache = new Map();
  let enabled = false;
  let lastBuildCount = 0;
  let maxChunksBuiltPerFrame = 0;
  let activeTreeCount = 0;
  let activeBushCount = 0;
  let lastChunkBoundsKey = '';
  const _poseScratch = { stem: 0, crown: 0, droop: 0, flutter: 0 };
  const _neededKeys = new Set();
  const _pendingQueue = [];
  const _lastFocusXZ = { x: 0, z: 0 };
  const _velDir = { x: 0, z: 0 };

  function getOrBuildPlantChunk(ix, iz) {
    const key = `${ix},${iz}`;
    let data = plantChunkCache.get(key);
    if (data) return data;
    data = buildRealMapPlantChunk(seed, ix, iz, baked);
    if (plantChunkCache.size >= PLANT_CHUNK_CACHE_MAX) {
      const oldestKey = plantChunkCache.keys().next().value;
      if (oldestKey !== undefined) plantChunkCache.delete(oldestKey);
    }
    plantChunkCache.set(key, data);
    return data;
  }

  function prewarmAround(wx, wz, radiusM = MIN_TREE_STREAM_RADIUS_M) {
    const radChunks = Math.max(3, Math.min(10, Math.ceil(radiusM / VIGIL_CHUNK_SIZE)));
    const cx0 = Math.floor(wx / VIGIL_CHUNK_SIZE);
    const cz0 = Math.floor(wz / VIGIL_CHUNK_SIZE);
    for (let dz = -radChunks; dz <= radChunks; dz++) {
      for (let dx = -radChunks; dx <= radChunks; dx++) {
        getOrBuildPlantChunk(cx0 + dx, cz0 + dz);
      }
    }
  }

  function prewarmForBounds(bounds, focusX, focusZ) {
    if (!bounds) {
      prewarmAround(focusX, focusZ, MIN_TREE_STREAM_RADIUS_M);
      return;
    }
    const pad = 28.0;
    const minX = Math.min(bounds.minX - pad, focusX - MIN_TREE_STREAM_RADIUS_M);
    const maxX = Math.max(bounds.maxX + pad, focusX + MIN_TREE_STREAM_RADIUS_M);
    const minZ = Math.min(bounds.minZ - pad, focusZ - MIN_TREE_STREAM_RADIUS_M);
    const maxZ = Math.max(bounds.maxZ + pad, focusZ + MIN_TREE_STREAM_RADIUS_M);
    const minCx = Math.floor(minX / VIGIL_CHUNK_SIZE);
    const maxCx = Math.floor(maxX / VIGIL_CHUNK_SIZE);
    const minCz = Math.floor(minZ / VIGIL_CHUNK_SIZE);
    const maxCz = Math.floor(maxZ / VIGIL_CHUNK_SIZE);
    const maxSpan = 12; // cap instant sync prewarm to <= 25x25 fast flat lookups
    const cMidX = Math.floor(focusX / VIGIL_CHUNK_SIZE);
    const cMidZ = Math.floor(focusZ / VIGIL_CHUNK_SIZE);
    const x0 = Math.max(minCx, cMidX - maxSpan);
    const x1 = Math.min(maxCx, cMidX + maxSpan);
    const z0 = Math.max(minCz, cMidZ - maxSpan);
    const z1 = Math.min(maxCz, cMidZ + maxSpan);
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        getOrBuildPlantChunk(cx, cz);
      }
    }
    lastChunkBoundsKey = '';
  }

  let activeTreeRadiusM = MIN_TREE_STREAM_RADIUS_M;

  function updateActiveChunks(bounds, focusX, focusZ) {
    const pad = CHUNK_HYSTERESIS_M + 24.0; // >= +24m margin beyond camera bounds!
    const effMinX = Math.min(bounds.minX - pad, focusX - MIN_TREE_STREAM_RADIUS_M);
    const effMaxX = Math.max(bounds.maxX + pad, focusX + MIN_TREE_STREAM_RADIUS_M);
    const effMinZ = Math.min(bounds.minZ - pad, focusZ - MIN_TREE_STREAM_RADIUS_M);
    const effMaxZ = Math.max(bounds.maxZ + pad, focusZ + MIN_TREE_STREAM_RADIUS_M);
    activeTreeRadiusM = Math.max(
      MIN_TREE_STREAM_RADIUS_M,
      Math.round(Math.max(effMaxX - focusX, focusX - effMinX, effMaxZ - focusZ, focusZ - effMinZ))
    );

    const minCx = Math.floor(effMinX / VIGIL_CHUNK_SIZE);
    const maxCx = Math.floor(effMaxX / VIGIL_CHUNK_SIZE);
    const minCz = Math.floor(effMinZ / VIGIL_CHUNK_SIZE);
    const maxCz = Math.floor(effMaxZ / VIGIL_CHUNK_SIZE);

    const bKey = `${minCx}_${maxCx}_${minCz}_${maxCz}`;
    if (bKey === lastChunkBoundsKey && activeChunkKeys.size > 0) return;
    lastChunkBoundsKey = bKey;

    _neededKeys.clear();
    activeChunkCoords.length = 0;
    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const key = `${cx},${cz}`;
        _neededKeys.add(key);
        activeChunkCoords.push({ cx, cz, key });
      }
    }
    activeChunkKeys.clear();
    for (let i = 0; i < activeChunkCoords.length; i++) activeChunkKeys.add(activeChunkCoords[i].key);
  }

  function updateGrassClipmap(focusX, focusZ, bounds) {
    let totalRoots = 0;
    const extraPad = 14.0;
    for (let s = 0; s < grassSheets.length; s++) {
      const sh = grassSheets[s];
      let used = 0;
      const maxCap = sh.originAttr.count;
      for (let ri = 0; ri < sh.rings.length; ri++) {
        const ring = sh.rings[ri];
        const r = MEADOW_RADII[ring];
        const step = 2 ** ring;
        const tileSize = ROOT_GAP * TILE_CELLS * step;
        const halfTiles = Math.ceil(r / tileSize) + 1;
        const cx = Math.floor(focusX / tileSize);
        const cz = Math.floor(focusZ / tileSize);
        const limitSq = (r + tileSize * 0.85) ** 2;
        const tilePad = tileSize * 0.85 + extraPad;

        for (let j = cz - halfTiles; j <= cz + halfTiles; j++) {
          const tz = (j + 0.5) * tileSize;
          if (tz + tilePad < bounds.minZ || tz - tilePad > bounds.maxZ) continue;
          for (let i = cx - halfTiles; i <= cx + halfTiles; i++) {
            const tx = (i + 0.5) * tileSize;
            if (tx + tilePad < bounds.minX || tx - tilePad > bounds.maxX) continue;
            const dx = tx - focusX;
            const dz = tz - focusZ;
            if (dx * dx + dz * dz > limitSq) continue;
            if (used >= maxCap) break;
            sh.originAttr.setXYZW(used++, i * TILE_CELLS, j * TILE_CELLS, step, r);
          }
        }
      }
      if (used > 0) uploadChanged(sh.originAttr, used);
      sh.geo.instanceCount = used;
      sh.mesh.visible = used > 0;
      sh.lastUsed = used;
      totalRoots += used * sh.roots;
    }
    grassInstanceCount = totalRoots;
  }

  function streamOnePendingPlantChunk() {
    _pendingQueue.length = 0;
    for (let i = 0; i < activeChunkCoords.length; i++) {
      const slot = activeChunkCoords[i];
      if (plantChunkCache.has(slot.key)) continue;
      const wx = slot.cx * VIGIL_CHUNK_SIZE;
      const wz = slot.cz * VIGIL_CHUNK_SIZE;
      const dx = wx - _lastFocusXZ.x;
      const dz = wz - _lastFocusXZ.z;
      const dist = Math.hypot(dx, dz);
      const aheadDot = (dx * _velDir.x + dz * _velDir.z) / Math.max(1.0, dist);
      _pendingQueue.push({ cx: slot.cx, cz: slot.cz, priority: dist - aheadDot * 18.0 });
    }
    if (_pendingQueue.length === 0) {
      lastBuildCount = 0;
      return;
    }
    _pendingQueue.sort((a, b) => a.priority - b.priority);
    const pick = _pendingQueue[0];
    getOrBuildPlantChunk(pick.cx, pick.cz);
    lastBuildCount = 1;
    if (lastBuildCount > maxChunksBuiltPerFrame) maxChunksBuiltPerFrame = lastBuildCount;
  }

  function placePlant(plant, now, shadeCountRef) {
    const slotIdx = plant.species * SHAPES[0] + plant.shape;
    const slot = groveSlots[slotIdx];
    if (!slot || slot.count >= PLANT_CAPACITY_PER_SHAPE) return false;
    const i = slot.count++;
    sampleMotion(
      slot.shape.motion,
      now - (plant.x * WIND_DIR.x + plant.z * WIND_DIR.y) / GUST_SPEED + plant.phase * 0.7,
      1,
      _poseScratch
    );
    slot.buffers.stand.setXYZW(i, plant.x, plant.z, plant.yaw, plant.size);
    slot.buffers.pose.setXYZW(i, _poseScratch.stem, _poseScratch.crown, _poseScratch.droop, _poseScratch.flutter);
    slot.buffers.state.setXYZW(i, 0, plant.leaves, plant.tone, plant.phase);
    // lean.x carries exact real terrain height (groundY - 0.15) so trees hug slopes cleanly!
    slot.buffers.lean.setXY(i, plant.groundY, 0);

    const wide = slot.shape.extent[0] * plant.size;
    const tall = slot.shape.extent[1] * plant.size;
    if (shadeCountRef.count < SHADE_POOL_CAP) {
      const pIdx = shadeCountRef.count++;
      const drop = tall * (slot.isShrub ? 0.18 : 0.34);
      shadeGeo.attributes.pool.setXYZW(
        pIdx,
        plant.x - uSunDir.value.x * drop,
        plant.z - uSunDir.value.z * drop,
        wide * (slot.isShrub ? 1.02 : 0.94),
        wide * (slot.isShrub ? 1.02 : 0.94)
      );
      shadeGeo.attributes.mood.setXYZW(
        pIdx,
        slot.isShrub ? 0.48 : 0.44,
        plant.phase * 6.28,
        plant.phase * 17.0,
        _poseScratch.stem * plant.size
      );
      shadeGeo.attributes.aGroundY.setX(pIdx, plant.groundY + 0.15);
    }
    return true;
  }

  const _shadeRef = { count: 0 };

  function updateGroveInstances(bounds, elapsedTime) {
    for (let i = 0; i < groveSlots.length; i++) groveSlots[i].count = 0;
    _shadeRef.count = 0;
    let trees = 0;
    let bushes = 0;
    const pad = 6.0;

    for (let ci = 0; ci < activeChunkCoords.length; ci++) {
      const data = plantChunkCache.get(activeChunkCoords[ci].key);
      if (!data) continue;
      for (let t = 0; t < data.trees.length; t++) {
        const plant = data.trees[t];
        if (
          plant.x < bounds.minX - pad ||
          plant.x > bounds.maxX + pad ||
          plant.z < bounds.minZ - pad ||
          plant.z > bounds.maxZ + pad
        ) {
          continue;
        }
        if (placePlant(plant, elapsedTime, _shadeRef)) trees++;
      }
      for (let b = 0; b < data.bushes.length; b++) {
        const plant = data.bushes[b];
        if (
          plant.x < bounds.minX - pad ||
          plant.x > bounds.maxX + pad ||
          plant.z < bounds.minZ - pad ||
          plant.z > bounds.maxZ + pad
        ) {
          continue;
        }
        if (placePlant(plant, elapsedTime, _shadeRef)) bushes++;
      }
    }

    for (let i = 0; i < groveSlots.length; i++) {
      const gs = groveSlots[i];
      gs.leafMesh.geometry.instanceCount = gs.count;
      gs.leafMesh.visible = gs.count > 0;
      if (gs.woodMesh) {
        gs.woodMesh.geometry.instanceCount = gs.count;
        gs.woodMesh.visible = gs.count > 0;
      }
    }
    liveBuffer.needsUpdate = true;

    uploadPrefix(shadeGeo.attributes.pool, _shadeRef.count);
    uploadPrefix(shadeGeo.attributes.mood, _shadeRef.count);
    uploadPrefix(shadeGeo.attributes.aGroundY, _shadeRef.count);
    shadeGeo.instanceCount = _shadeRef.count;
    shadeMesh.visible = _shadeRef.count > 0;

    activeTreeCount = trees;
    activeBushCount = bushes;
  }

  function syncLighting({ sunDir, sunColor, fogColor, dayFactor, windStrength }) {
    if (sunDir) uSunDir.value.copy(sunDir).normalize();
    if (sunColor) uSunColor.value.copy(sunColor);
    if (fogColor) uFogColor.value.copy(fogColor);
    if (dayFactor !== undefined) uDayFactor.value = Math.max(0.0, Math.min(1.0, dayFactor));
    if (windStrength !== undefined) uWindStrength.value = windStrength;
  }

  function setEnabled(flag) {
    enabled = Boolean(flag);
    root.visible = enabled;
  }

  function update(elapsedTime, focusX, focusZ, bounds, lighting = null) {
    if (!enabled || !bounds) return;
    const dx = focusX - _lastFocusXZ.x;
    const dz = focusZ - _lastFocusXZ.z;
    const moved = Math.hypot(dx, dz);
    if (moved > 0.05) {
      _velDir.x = dx / moved;
      _velDir.z = dz / moved;
    }
    _lastFocusXZ.x = focusX;
    _lastFocusXZ.z = focusZ;

    uSeconds.value = elapsedTime;
    uCenter.value.set(focusX, focusZ);
    if (lighting) syncLighting(lighting);

    const diag = Math.hypot(bounds.width, bounds.depth);
    uFogStart.value = Math.max(45, diag * 0.55);
    uFogEnd.value = Math.max(120, diag * 1.15);

    updateActiveChunks(bounds, focusX, focusZ);
    streamOnePendingPlantChunk();
    updateGrassClipmap(focusX, focusZ, bounds);
    updateGroveInstances(bounds, elapsedTime);
  }

  function getDebugAtPoint(wx, wz) {
    const exactY = baked.sampleHeight(wx, wz);
    const texY = baked.sampleDecodedTexHeight(wx, wz);
    const m = baked.sampleMask(wx, wz);
    const grassScaleAtPt =
      m.noGrass > 0.42 || m.water > 0.22 || m.meadow < 0.20 || exactY < 0.15
        ? 0.0
        : Math.max(0, Math.min(1, (1 - Math.max(0, (m.noGrass - 0.18) / 0.24)) * Math.min(1, (m.meadow - 0.20) / 0.38)));

    let treesNear25m = 0;
    for (let ci = 0; ci < activeChunkCoords.length; ci++) {
      const data = plantChunkCache.get(activeChunkCoords[ci].key);
      if (!data) continue;
      for (let t = 0; t < data.trees.length; t++) {
        if (Math.hypot(data.trees[t].x - wx, data.trees[t].z - wz) <= 25.0) treesNear25m++;
      }
    }

    const anyGrassFrustumCulled = grassSheets.some((sh) => sh.mesh.frustumCulled);
    const anyTreeFrustumCulled = groveSlots.some(
      (gs) => gs.leafMesh.frustumCulled || (gs.woodMesh && gs.woodMesh.frustumCulled)
    );

    return {
      terrainYAtPlayer: Number(exactY.toFixed(3)),
      heightTexYAtPlayer: Number(texY.toFixed(3)),
      heightDiffM: Number(Math.abs(exactY - texY).toFixed(4)),
      maskAtPlayer: {
        r: Number(m.noGrass.toFixed(3)),
        g: Number(m.water.toFixed(3)),
        b: Number(m.meadow.toFixed(3)),
        a: Number(m.noTree.toFixed(3)),
      },
      grassCenter: { x: Number(uCenter.value.x.toFixed(2)), z: Number(uCenter.value.y.toFixed(2)) },
      grassMeshVisible: grassGroup.visible && grassSheets.some((sh) => sh.mesh.visible),
      grassFrustumCulled: anyGrassFrustumCulled,
      grassRingCount: MEADOW_RADII.length,
      grassTotalInstances: grassInstanceCount,
      grassScaleAtPlayer: Number(grassScaleAtPt.toFixed(3)),
      grassHeightRangeM: { min: GRASS_MIN_HEIGHT_M, max: GRASS_MAX_HEIGHT_M },
      treeGroupVisible: groveGroup.visible,
      treeFrustumCulled: anyTreeFrustumCulled,
      activeTreeChunkRadiusM: activeTreeRadiusM,
      activeTreeChunks: activeChunkKeys.size,
      treesNearPlayer25m: treesNear25m,
    };
  }

  function getStats() {
    let grassDrawCalls = 0;
    let treeDrawCalls = 0;
    if (enabled) {
      for (let i = 0; i < grassSheets.length; i++) if (grassSheets[i].mesh.visible) grassDrawCalls++;
      for (let i = 0; i < groveSlots.length; i++) {
        if (groveSlots[i].leafMesh.visible) treeDrawCalls++;
        if (groveSlots[i].woodMesh && groveSlots[i].woodMesh.visible) treeDrawCalls++;
      }
      if (shadeMesh.visible) treeDrawCalls++;
    }
    return {
      isStandaloneVigilMode: false,
      vigilTrailAndMedallionRemoved: true,
      vigilSourcesUsed: VIGIL_SOURCES_USED,
      chunkSize: VIGIL_CHUNK_SIZE,
      activeChunkCount: activeChunkKeys.size,
      pooledChunkCount: plantChunkCache.size,
      maxChunksBuiltPerFrame: Math.min(MAX_CHUNKS_BUILT_PER_FRAME, maxChunksBuiltPerFrame || 1),
      grassInstanceCount,
      grassDrawCalls,
      clipmapRings: MEADOW_RADII.length,
      treeInstanceCount: activeTreeCount,
      bushInstanceCount: activeBushCount,
      drawCalls: grassDrawCalls + treeDrawCalls,
      heightMaskBaked: {
        size: baked.size,
        minY: baked.minY,
        maxY: baked.maxY,
      },
    };
  }

  function dispose() {
    if (root.parent) root.parent.remove(root);
    for (let i = 0; i < disposables.length; i++) {
      if (disposables[i] && typeof disposables[i].dispose === 'function') disposables[i].dispose();
    }
    treeSheet.dispose?.();
    bushSheet.dispose?.();
    baked.dispose();
  }

  return {
    group: root,
    setEnabled,
    isEnabled: () => enabled,
    prewarmAround,
    prewarmForBounds,
    getDebugAtPoint,
    syncLighting,
    update,
    getStats,
    getGroundHeight: (x, z) => baked.sampleHeight(x, z),
    sampleMask: (x, z) => baked.sampleMask(x, z),
    dispose,
  };
}
