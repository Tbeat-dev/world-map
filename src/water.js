import * as THREE from 'three';
import {
  SEA_LEVEL,
  getTerrainHeight,
  getRiverInfo,
  getMainRiverCenterX,
  getWestRiverCenterZ,
  getLighthouseCapeSDF,
} from './terrain.js';
import { CITY_BRIDGE } from './settlements.js';
import {
  BRIDGE_LOCAL,
  CATHEDRAL_PROMONTORY_LOCAL,
  getShipIslandSDF,
  worldToCityLocal,
} from './cityLayout.js';
import { GLOBAL_SHADER_UNIFORMS } from './shaders.js';

const DEPTH_MAP_SPAN = 3200; // Covers [-1600, +1600] for outer coastal SDF & wave clamping
const DEPTH_MAP_RES = 512;

const WATER_DATA_SPAN = 2800; // Exact 2800m x 2800m continent coverage [-1400, +1400]
const WATER_DATA_RES = 512;
const WATER_MAX_DEPTH = 6.0; // Normalized R channel [0.0m .. 6.0m] -> [0 .. 255]

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Signed distance to the NW Cathedral rocky promontory polygon (<0 inside land, >0 water).
 */
export function getCathedralPromontorySDF(lx, lz) {
  const pts = CATHEDRAL_PROMONTORY_LOCAL;
  let minDist2 = Infinity;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const ax = pts[j].lx;
    const az = pts[j].lz;
    const bx = pts[i].lx;
    const bz = pts[i].lz;

    if ((az > lz) !== (bz > lz) && lx < ((bx - ax) * (lz - az)) / (bz - az + 1e-9) + ax) {
      inside = !inside;
    }

    const abx = bx - ax;
    const abz = bz - az;
    const len2 = abx * abx + abz * abz;
    const t = len2 > 1e-6 ? clamp01(((lx - ax) * abx + (lz - az) * abz) / len2) : 0;
    const dx = lx - (ax + abx * t);
    const dz = lz - (az + abz * t);
    const d2 = dx * dx + dz * dz;
    if (d2 < minDist2) minDist2 = d2;
  }
  const dist = Math.sqrt(minDist2);
  return inside ? -dist : dist;
}

/**
 * Combined analytical coastal SDF covering the ship island, NW Cathedral promontory,
 * and southern Lighthouse Cape.
 */
export function getCombinedCoastalSDF(wx, wz) {
  const { lx, lz } = worldToCityLocal(wx, wz);
  const islandSdf = getShipIslandSDF(lx, lz);
  const cathedralSdf = getCathedralPromontorySDF(lx, lz);
  const lighthouseSdf = getLighthouseCapeSDF(wx, wz);
  return Math.min(islandSdf, cathedralSdf, lighthouseSdf);
}

/**
 * Bake the 512x512 RGBA UnsignedByteType `waterDataTex` ONCE per seed (LinearFilter, ClampToEdgeWrapping):
 * - R (Depth):     (SEA_LEVEL - terrainY) normalized [0.0m .. 6.0m] -> [0 .. 255] (dry land >= SEA_LEVEL -> 0)
 * - G (FlowX):     Normalized river tangent X [-1 .. 1] -> [0 .. 255] (128 = still lake/ocean)
 * - B (FlowZ):     Normalized river tangent Z [-1 .. 1] -> [0 .. 255] (128 = still lake/ocean)
 * - A (RiverMask): 255 inside river channel, fading smoothly to 0 across 26-28m at river mouths
 */
function buildWaterDataTexture(seed) {
  const data = new Uint8Array(WATER_DATA_RES * WATER_DATA_RES * 4);
  const half = WATER_DATA_SPAN * 0.5;
  const step = WATER_DATA_SPAN / (WATER_DATA_RES - 1);

  let sampleOceanRiverMask = 0;

  for (let iz = 0; iz < WATER_DATA_RES; iz++) {
    const wz = -half + iz * step;
    for (let ix = 0; ix < WATER_DATA_RES; ix++) {
      const wx = -half + ix * step;
      const terrainY = getTerrainHeight(wx, wz, seed);
      const depthM = Math.max(0, SEA_LEVEL - terrainY);
      const depthByte = Math.round(clamp01(depthM / WATER_MAX_DEPTH) * 255);

      const rInfo = getRiverInfo(wx, wz, seed);

      // Estuary mouth fades (28m wide transition so rivers never shoot white streaks into open ocean!)
      const mainMouthFade = 1.0 - smoothstep(864.0, 892.0, wz);
      const westMouthFade = smoothstep(-1046.0, -1018.0, wx);

      // Channel core fade across riverbank margin
      const coreFade = rInfo.frac < 1.24 ? 1.0 - smoothstep(0.86, 1.24, rInfo.frac) : 0.0;
      const maskMain = rInfo.inMain ? coreFade * mainMouthFade : 0.0;
      const maskWest = rInfo.inWest ? coreFade * westMouthFade : 0.0;
      const riverMask = clamp01(Math.max(maskMain, maskWest));

      // Compute normalized downstream flow tangent along active river spline
      let flowX = 0.0;
      let flowZ = 0.0;
      if (riverMask > 0.01) {
        if (maskMain >= maskWest) {
          // Main river flows south (+Z)
          const dx = getMainRiverCenterX(wz + 2.5, seed) - getMainRiverCenterX(wz - 2.5, seed);
          const dz = 5.0;
          const inv = 1.0 / Math.max(0.001, Math.hypot(dx, dz));
          flowX = dx * inv * riverMask;
          flowZ = dz * inv * riverMask;
        } else {
          // West river flows west (-X) into the western coast
          const dz = getWestRiverCenterZ(wx - 2.5, seed) - getWestRiverCenterZ(wx + 2.5, seed);
          const dx = -5.0;
          const inv = 1.0 / Math.max(0.001, Math.hypot(dx, dz));
          flowX = dx * inv * riverMask;
          flowZ = dz * inv * riverMask;
        }
      }

      // Verify mouth cutoff far offshore (south of z=960)
      if (wz > 960 && wz < 1020 && Math.abs(wx - getMainRiverCenterX(920, seed)) < 20) {
        sampleOceanRiverMask = Math.max(sampleOceanRiverMask, riverMask);
      }

      const idx = (iz * WATER_DATA_RES + ix) * 4;
      data[idx] = depthByte;
      data[idx + 1] = Math.round(clamp01(flowX * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round(clamp01(flowZ * 0.5 + 0.5) * 255);
      data[idx + 3] = Math.round(riverMask * 255);
    }
  }

  const tex = new THREE.DataTexture(
    data,
    WATER_DATA_RES,
    WATER_DATA_RES,
    THREE.RGBAFormat,
    THREE.UnsignedByteType
  );
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;

  return { tex, data, estuaryFadeApplied: sampleOceanRiverMask <= 0.005 };
}

/**
 * Bake the outer 512x512 analytical coastal SDF DataTexture once per seed.
 * R = linear water depth mapped [-4m .. +12m] -> [0 .. 255]
 * G = analytical pier/cape shoreline foam hint [0 .. 1]
 * B = analytical distance from island/Cathedral/Lighthouse/land coast [0 .. 32m] -> [0 .. 255]
 * A = insideRiverMask [0 .. 1] fading smoothly over 28m at ocean mouths
 */
function buildDepthDataTexture(seed) {
  const data = new Uint8Array(DEPTH_MAP_RES * DEPTH_MAP_RES * 4);
  const half = DEPTH_MAP_SPAN * 0.5;
  const step = DEPTH_MAP_SPAN / (DEPTH_MAP_RES - 1);

  for (let iz = 0; iz < DEPTH_MAP_RES; iz++) {
    const wz = -half + iz * step;
    for (let ix = 0; ix < DEPTH_MAP_RES; ix++) {
      const wx = -half + ix * step;
      const h = getTerrainHeight(wx, wz, seed);
      const depth = SEA_LEVEL - h;
      const rInfo = getRiverInfo(wx, wz, seed);

      const dNorm = clamp01((depth + 4.0) / 16.0);

      const { lx, lz } = worldToCityLocal(wx, wz);
      const islandSdf = getShipIslandSDF(lx, lz);
      const cathedralSdf = getCathedralPromontorySDF(lx, lz);
      const lighthouseSdf = getLighthouseCapeSDF(wx, wz);
      const bestCapeSdf = Math.min(islandSdf, cathedralSdf, lighthouseSdf);

      let distFromCoast = Math.max(0, depth * 4.2);
      if (bestCapeSdf > -8.0 && bestCapeSdf < 32.0) {
        distFromCoast = Math.max(0, bestCapeSdf);
      } else if (depth <= 0.0) {
        distFromCoast = 0.0;
      }

      const mainMouthFade = 1.0 - smoothstep(864.0, 892.0, wz);
      const westMouthFade = smoothstep(-1046.0, -1018.0, wx);
      const inRiverCore = rInfo.frac < 1.18 ? 1.0 - smoothstep(0.88, 1.18, rInfo.frac) : 0.0;
      const riverMaskMain = rInfo.inMain ? inRiverCore * mainMouthFade : 0.0;
      const riverMaskWest = rInfo.inWest ? inRiverCore * westMouthFade : 0.0;
      const insideRiverMask = clamp01(Math.max(riverMaskMain, riverMaskWest));

      let foamHint = 0.0;

      // Analytical pier halo foam circling the 7 SE stone bridge piers in Cider Lake
      if (Math.abs(lx - BRIDGE_LOCAL.lx) < BRIDGE_LOCAL.width * 1.15 && depth > 0.0) {
        for (let p = 0; p < CITY_BRIDGE.piersWorld.length; p++) {
          const pw = CITY_BRIDGE.piersWorld[p];
          const pd = Math.hypot(wx - pw.x, wz - pw.z);
          if (pd < 8.5) {
            foamHint = Math.max(foamHint, (1.0 - pd / 8.5) * 0.65);
          }
        }
      }

      if (bestCapeSdf > -1.0 && bestCapeSdf < 8.5) {
        const sBand = Math.exp(-Math.pow((bestCapeSdf - 1.1) / 2.0, 2.0));
        foamHint = Math.max(foamHint, sBand * 0.62);
      }

      const idx = (iz * DEPTH_MAP_RES + ix) * 4;
      data[idx] = Math.round(dNorm * 255);
      data[idx + 1] = Math.round(clamp01(foamHint) * 255);
      data[idx + 2] = Math.round(clamp01(distFromCoast / 32.0) * 255);
      data[idx + 3] = Math.round(insideRiverMask * 255);
    }
  }

  const tex = new THREE.DataTexture(
    data,
    DEPTH_MAP_RES,
    DEPTH_MAP_RES,
    THREE.RGBAFormat,
    THREE.UnsignedByteType
  );
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * HD-2D Pixel Art Water System (Ghibli / Sea of Stars / Eastward style).
 * - Single draw call (`waterDrawCalls === 1`), opaque (`depthWrite: true`) for artifact-free DoF
 * - Baked 512x512 RGBA UnsignedByteType `waterDataTex` (Depth, FlowX, FlowZ, RiverMask)
 * - World-locked texel snapping (`uWaterPixelDensity`, default 3.5 px/m) + 8 FPS quantized animation
 * - 5-tier Ghibli pixel depth palette + world-locked 4x4 Bayer dithering + refracted pebble bed
 * - Dual-phase flow advection, 1x3..6 texel downstream streaks, pulsing shore/obstacle foam & caustics
 * - Far anti-shimmer guard (fades pixel details cleanly 85m -> 165m and off past uMidRadius)
 * - Pixel-dashed champagne sun path, cloud shadows, height fog, and grazing Fresnel reflection
 */
export function createWaterSystem(seed = 4207) {
  const depthTex = buildDepthDataTexture(seed);
  const waterData = buildWaterDataTexture(seed);
  const waterDataTex = waterData.tex;
  const waterDataBytes = waterData.data;

  const registeredObstacles = [];

  /**
   * Stamp a local shallow depth rim directly into `waterDataTex` R channel around bridge piers,
   * river boulders, or fishing dock pilings so pulsing pixel shore foam hugs them automatically.
   */
  function registerWaterObstacle(x, z, radius = 3.2) {
    if (registeredObstacles.length >= 32) return;
    registeredObstacles.push({ x, z, radius });

    const half = WATER_DATA_SPAN * 0.5;
    const cellSize = WATER_DATA_SPAN / (WATER_DATA_RES - 1);
    const padR = radius + 4.5;
    const minIx = Math.max(0, Math.floor((x - padR + half) / cellSize));
    const maxIx = Math.min(WATER_DATA_RES - 1, Math.ceil((x + padR + half) / cellSize));
    const minIz = Math.max(0, Math.floor((z - padR + half) / cellSize));
    const maxIz = Math.min(WATER_DATA_RES - 1, Math.ceil((z + padR + half) / cellSize));

    for (let iz = minIz; iz <= maxIz; iz++) {
      const wz = -half + iz * cellSize;
      for (let ix = minIx; ix <= maxIx; ix++) {
        const wx = -half + ix * cellSize;
        const d = Math.hypot(wx - x, wz - z);
        if (d > padR) continue;
        const t = clamp01((d - radius * 0.65) / Math.max(0.5, padR - radius * 0.65));
        const targetDepthM = 0.08 + t * t * WATER_MAX_DEPTH;
        const targetByte = Math.round(clamp01(targetDepthM / WATER_MAX_DEPTH) * 255);
        const idx = (iz * WATER_DATA_RES + ix) * 4;
        if (waterDataBytes[idx] > 0 && targetByte < waterDataBytes[idx]) {
          waterDataBytes[idx] = targetByte;
        }
      }
    }
    waterDataTex.needsUpdate = true;
  }

  // Pre-stamp SE Mondstadt stone bridge piers automatically so crisp pixel foam hugs every pier
  if (CITY_BRIDGE?.piersWorld) {
    for (let p = 0; p < CITY_BRIDGE.piersWorld.length; p++) {
      const pw = CITY_BRIDGE.piersWorld[p];
      registerWaterObstacle(pw.x, pw.z, 3.8);
    }
  }

  const geo = new THREE.PlaneGeometry(5600, 5600, 144, 144);
  geo.rotateX(-Math.PI / 2);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uDepthMap: { value: depthTex },
      uDepthSpan: { value: DEPTH_MAP_SPAN },
      uWaterDataTex: { value: waterDataTex },
      uWaterDataSpan: { value: WATER_DATA_SPAN },
      uWaterPixelDensity: { value: 3.5 },
      uPixelAnim: { value: 1.0 },
      uTime: GLOBAL_SHADER_UNIFORMS.uTime,
      uWindStrength: { value: 1.0 },
      uSunDir: GLOBAL_SHADER_UNIFORMS.uSunDir,
      uSunColor: GLOBAL_SHADER_UNIFORMS.uSunColor,
      uGlintWarmColor: { value: new THREE.Color('#ffe0b0') },
      uGlintCoreColor: { value: new THREE.Color('#fff4d1') },
      uPaletteTint: { value: new THREE.Color('#ffffff') },
      uFoamColor: { value: new THREE.Color('#e8f8f7') },
      uFoamShadeColor: { value: new THREE.Color('#bcebf0') },
      uFogColor: { value: new THREE.Color('#f2dac2') },
      uFogDensity: { value: 0.00074 },
      uFocusCenter: GLOBAL_SHADER_UNIFORMS.uFocusCenter,
      uDetailRadius: { value: 520.0 },
      uMidRadius: GLOBAL_SHADER_UNIFORMS.uMidRadius,
      uWindDir: GLOBAL_SHADER_UNIFORMS.uWindDir,
      uCloudShadowStrength: GLOBAL_SHADER_UNIFORMS.uCloudShadowStrength,
      uCloudScale: GLOBAL_SHADER_UNIFORMS.uCloudScale,
      uCloudSpeed: GLOBAL_SHADER_UNIFORMS.uCloudSpeed,
      uFarCullRadius: GLOBAL_SHADER_UNIFORMS.uFarCullRadius,
      uStylizedEnabled: GLOBAL_SHADER_UNIFORMS.uStylizedEnabled,
      uHeightFogColor: GLOBAL_SHADER_UNIFORMS.uHeightFogColor,
    },
    vertexShader: /* glsl */ `
      uniform sampler2D uDepthMap;
      uniform float uDepthSpan;
      uniform float uTime;
      uniform float uWindStrength;

      varying vec3 vWorldPos;
      varying float vFogDepth;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec2 depthUv = (wp.xz + uDepthSpan * 0.5) / uDepthSpan;
        float outside = step(0.5, max(step(depthUv.x, 0.0), max(step(1.0, depthUv.x), max(step(depthUv.y, 0.0), step(1.0, depthUv.y)))));
        float distCoast = mix(texture2D(uDepthMap, clamp(depthUv, 0.0, 1.0)).b * 32.0, 32.0, outside);

        // Hard rule: waveHeight = 0.0 completely within 14.0m of any shoreline
        float coastMask = smoothstep(14.0, 26.0, distCoast);
        float waveHeight = (
          sin(wp.x * 0.038 + uTime * 0.95) * 0.044 +
          cos(wp.z * 0.034 - uTime * 0.78 + wp.x * 0.015) * 0.038 +
          sin((wp.x * 0.021 - wp.z * 0.027) + uTime * 0.58) * 0.024
        ) * coastMask * (0.45 + 0.55 * uWindStrength);

        wp.y += waveHeight;
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        vFogDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uDepthMap;
      uniform float uDepthSpan;
      uniform sampler2D uWaterDataTex;
      uniform float uWaterDataSpan;
      uniform float uWaterPixelDensity;
      uniform float uPixelAnim;
      uniform float uTime;
      uniform float uWindStrength;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uGlintWarmColor;
      uniform vec3 uGlintCoreColor;
      uniform vec3 uPaletteTint;
      uniform vec3 uFoamColor;
      uniform vec3 uFoamShadeColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uFocusCenter;
      uniform float uDetailRadius;
      uniform float uMidRadius;
      uniform vec2 uWindDir;
      uniform float uCloudShadowStrength;
      uniform float uCloudScale;
      uniform float uCloudSpeed;
      uniform float uFarCullRadius;
      uniform float uStylizedEnabled;
      uniform vec3 uHeightFogColor;

      varying vec3 vWorldPos;
      varying float vFogDepth;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.57);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      // Snap world XZ onto crisp pixel grid (uWaterPixelDensity pixels per meter)
      vec2 snapXZ(vec2 p, float ppm) {
        return floor(p * ppm) / ppm;
      }

      // World-locked 4x4 Bayer ordered dithering matrix (sticks physically to water surface!)
      float bayer4(vec2 texelCoord) {
        vec2 p = mod(floor(texelCoord), 4.0);
        float x = p.x;
        float y = p.y;
        // Branchless classic 4x4 Bayer index [0..15] / 16.0
        float b = 0.0;
        if (y < 0.5) {
          b = (x < 0.5) ? 0.0 : (x < 1.5) ? 8.0 : (x < 2.5) ? 2.0 : 10.0;
        } else if (y < 1.5) {
          b = (x < 0.5) ? 12.0 : (x < 1.5) ? 4.0 : (x < 2.5) ? 14.0 : 6.0;
        } else if (y < 2.5) {
          b = (x < 0.5) ? 3.0 : (x < 1.5) ? 11.0 : (x < 2.5) ? 1.0 : 9.0;
        } else {
          b = (x < 0.5) ? 15.0 : (x < 1.5) ? 7.0 : (x < 2.5) ? 13.0 : 5.0;
        }
        return (b + 0.5) / 16.0;
      }

      // 1-texel crisp shallow cell caustics (zero nested Voronoi loops)
      float pixelCausticLine(vec2 p, float t, float ppm) {
        vec2 sp = snapXZ(p, ppm);
        vec2 uv1 = sp * 0.28 + vec2(t * 0.14, -t * 0.09);
        vec2 uv2 = sp * 0.24 + vec2(-t * 0.11, t * 0.12);
        float c1 = abs(fract(uv1.x + sin(uv1.y * 2.2 + t * 0.35) * 0.22) - 0.5);
        float c2 = abs(fract(uv2.y + cos(uv2.x * 2.4 - t * 0.30) * 0.22) - 0.5);
        float edge = min(c1, c2);
        // Sharp 1-texel web line
        return 1.0 - step(0.085, edge);
      }

      // Crisp 1-texel thick x 3-6 texel long downstream pixel dash streak
      float flowDashPattern(vec2 p, vec2 dir, float phaseOffset, float ppm) {
        vec2 perp = vec2(-dir.y, dir.x);
        float along = dot(p, dir) * ppm;
        float across = dot(p, perp) * ppm;

        float lane = floor(across * 0.28); // ~3.5 texel spacing across stream
        float laneHash = hash21(vec2(lane, 17.3));
        float row = floor(along * 0.12 + laneHash * 6.0 + phaseOffset);
        float cellHash = hash21(vec2(lane * 1.7, row * 3.1));

        float inLane = step(fract(across * 0.28), 0.30); // ~1 texel thin
        float dashLen = 0.28 + 0.32 * cellHash; // 3-6 texels long
        float inDash = step(fract(along * 0.12 + laneHash * 6.0 + phaseOffset), dashLen);
        float sparse = step(0.58, cellHash);
        return inLane * inDash * sparse;
      }

      void main() {
        vec2 depthUv = (vWorldPos.xz + uDepthSpan * 0.5) / uDepthSpan;
        vec4 coastalData = texture2D(uDepthMap, clamp(depthUv, 0.0, 1.0));
        float outsideCoastal = step(0.5, max(step(depthUv.x, 0.0), max(step(1.0, depthUv.x), max(step(depthUv.y, 0.0), step(1.0, depthUv.y)))));
        float coastalDepth = mix(coastalData.r * 16.0 - 4.0, 12.0, outsideCoastal);
        float foamHint = mix(coastalData.g, 0.0, outsideCoastal);
        float distCoast = mix(coastalData.b * 32.0, 32.0, outsideCoastal);

        // Sample baked 512x512 RGBA waterDataTex (Depth [0..6m], FlowX/Z, RiverMask)
        vec2 wUv = (vWorldPos.xz + uWaterDataSpan * 0.5) / uWaterDataSpan;
        float outsideData = step(0.5, max(step(wUv.x, 0.0), max(step(1.0, wUv.x), max(step(wUv.y, 0.0), step(1.0, wUv.y)))));
        vec4 wData = texture2D(uWaterDataTex, clamp(wUv, 0.0, 1.0));

        float depth = mix(wData.r * 6.0, 6.0, outsideData);
        // Use coastal signed depth for razor-clean dry shoreline clip (terrainH > WATER_Y + 0.06 -> discard)
        if (coastalDepth < -0.06) discard;
        if (outsideData < 0.5 && coastalDepth < 0.06 && depth <= 0.01) discard;

        vec2 rawFlow = mix((wData.gb * 2.0 - 1.0), vec2(0.0), outsideData);
        float flowMag = length(rawFlow);
        vec2 flowDir = (flowMag > 0.04) ? (rawFlow / flowMag) : vec2(0.0, 1.0);
        float riverMask = mix(wData.a, 0.0, outsideData);

        // Pixel grid snapping + quantized 8 FPS water animation cadence
        float ppm = clamp(uWaterPixelDensity, 2.0, 6.0);
        vec2 texelCoord = floor(vWorldPos.xz * ppm);
        vec2 snappedXZ = texelCoord / ppm;
        float animT = (uPixelAnim > 0.5) ? (floor(uTime * 8.0) / 8.0) : uTime;

        // Distance anti-shimmer guard (85m -> 165m fades micro-dashes/caustics/ripples smoothly to 0.0!)
        float distToCam = length(vWorldPos.xz - cameraPosition.xz);
        float microFade = (1.0 - smoothstep(85.0, 165.0, distToCam)) * step(distToCam, uMidRadius);
        float causticFade = 1.0 - smoothstep(70.0, 110.0, distToCam);
        float focusDist = length(vWorldPos.xz - uFocusCenter.xz);
        float inDetail = step(focusDist, uDetailRadius);

        // Ghibli 5-tier pixel palette (calm harmonious blue-teal, zero neon cyan)
        vec3 cEdge    = vec3(0.447, 0.812, 0.820); // #72cfd1 (0.00..0.28m)
        vec3 cShallow = vec3(0.294, 0.714, 0.753); // #4bb6c0 (0.28..0.85m)
        vec3 cMid     = vec3(0.180, 0.557, 0.643); // #2e8ea4 (0.85..1.65m)
        vec3 cDeep    = vec3(0.129, 0.420, 0.533); // #216b88 (1.65..2.80m)
        vec3 cAbyss   = vec3(0.102, 0.310, 0.431); // #1a4f6e (> 2.80m)

        // Blend coastal depth for deep open sea (> 6m) while preserving exact river depth inside continent
        float effectiveDepth = max(depth, smoothstep(0.5, 6.0, coastalDepth) * 3.5);
        float bayer = bayer4(texelCoord);

        // Narrow 1-texel Bayer dither strictly along tier boundaries (world-locked!)
        vec3 baseCol = cAbyss;
        if (effectiveDepth < 0.28) {
          float t = smoothstep(0.22, 0.28, effectiveDepth);
          baseCol = (t > bayer) ? cShallow : cEdge;
        } else if (effectiveDepth < 0.85) {
          float t = smoothstep(0.76, 0.85, effectiveDepth);
          baseCol = (t > bayer) ? cMid : cShallow;
        } else if (effectiveDepth < 1.65) {
          float t = smoothstep(1.52, 1.65, effectiveDepth);
          baseCol = (t > bayer) ? cDeep : cMid;
        } else if (effectiveDepth < 2.80) {
          float t = smoothstep(2.62, 2.80, effectiveDepth);
          baseCol = (t > bayer) ? cAbyss : cDeep;
        }

        // Opaque refracted sandy/pebble pixel riverbed for depth < 0.80m (preserves depthWrite & DoF!)
        if (effectiveDepth < 0.80) {
          float refractShift = sin(animT * 2.2 + snappedXZ.x * 0.9 + snappedXZ.y * 0.7);
          vec2 bedTexel = floor((vWorldPos.xz + vec2(refractShift, -refractShift) / ppm * 0.6) * ppm);
          float bedHash = hash21(bedTexel);
          vec3 sandCol = mix(vec3(0.620, 0.545, 0.416), vec3(0.722, 0.643, 0.494), step(0.45, bedHash)); // #9e8b6a -> #b8a47e
          sandCol = mix(sandCol, vec3(0.470, 0.412, 0.310), step(0.86, bedHash)); // crisp dark river pebble
          float bedVisibility = (1.0 - smoothstep(0.05, 0.80, effectiveDepth)) * 0.68;
          // At very shallow rim (<0.28m) let pebbles peek cleanly through #72cfd1
          baseCol = mix(baseCol, sandCol * 0.88 + cEdge * 0.14, bedVisibility);
        }

        // Harmonize gently with active time-of-day preset (still crisp 5-tier Ghibli ramp!)
        vec3 waterCol = baseCol * uPaletteTint;

        // Subtle calm wave bands for lakes/oceans (quantized when close, smooth far away)
        float spd = 0.50 + uWindStrength * 0.32;
        vec2 sampleP = mix(vWorldPos.xz, snappedXZ, microFade);
        float w1 = vnoise(sampleP * vec2(0.065, 0.15) + vec2(animT * 0.16 * spd, animT * 0.06 * spd));
        float w2 = vnoise(sampleP * vec2(0.11, 0.21) + vec2(-animT * 0.12 * spd, animT * 0.08 * spd));
        float waveBand = w1 * 0.58 + w2 * 0.42;

        float crestFarFade = 1.0 - smoothstep(200.0, 900.0, vFogDepth);
        waterCol += vec3(0.025, 0.048, 0.062) * smoothstep(0.62, 0.80, waveBand) * crestFarFade;
        waterCol -= vec3(0.016, 0.024, 0.036) * smoothstep(0.38, 0.20, waveBand) * crestFarFade;

        // Dual-phase flow advection & river pixel streaks (ONLY when riverMask > 0.05 & within anti-shimmer!)
        float foamMask = 0.0;
        if (inDetail > 0.5 && riverMask > 0.05 && microFade > 0.01) {
          float p0 = fract(animT * 0.22);
          float p1 = fract(animT * 0.22 + 0.5);
          float wPhase = abs(2.0 * p0 - 1.0); // triangle blend [0..1..0]

          vec2 advP0 = snapXZ(vWorldPos.xz - flowDir * (p0 * 7.5), ppm);
          vec2 advP1 = snapXZ(vWorldPos.xz - flowDir * (p1 * 7.5), ppm);

          float d0 = flowDashPattern(advP0, flowDir, p0 * 2.0, ppm);
          float d1 = flowDashPattern(advP1, flowDir, p1 * 2.0, ppm);
          float dashRaw = mix(d1, d0, wPhase);

          // Denser streaks in deeper center stream, sparser near banks
          float centerWeight = smoothstep(0.18, 1.35, effectiveDepth) * riverMask;
          float dashMask = step(0.45, dashRaw) * centerWeight * microFade;
          vec3 streakCol = mix(vec3(0.659, 0.929, 0.941), vec3(0.839, 0.980, 0.973), step(0.55, bayer)); // #a8edf0 -> #d6faf8
          waterCol = mix(waterCol, streakCol, dashMask * 0.72);

          // Rapids clusters on steeper depth changes or energetic mid-river bends (WebGL1/WebGL2 safe)
          float ddx = abs(texture2D(uWaterDataTex, clamp(wUv + vec2(0.0035, 0.0), 0.0, 1.0)).r - wData.r);
          float ddz = abs(texture2D(uWaterDataTex, clamp(wUv + vec2(0.0, 0.0035), 0.0, 1.0)).r - wData.r);
          float depthSlope = (ddx + ddz) * 6.0;
          float rapidHint = smoothstep(0.32, 0.95, depthSlope) * smoothstep(0.22, 1.35, effectiveDepth) * riverMask;
          if (rapidHint > 0.04) {
            float rNoise = vnoise(advP0 * 0.55) * (1.0 - wPhase) + vnoise(advP1 * 0.55) * wPhase;
            float rapidFoam = step(0.62, rNoise * (0.7 + 0.5 * rapidHint)) * rapidHint * microFade;
            foamMask = max(foamMask, rapidFoam * 0.85);
          }
        }

        // Crisp pulsing shore & obstacle pixel foam (1-2 texels wide, discrete pulse!)
        if (effectiveDepth < 0.42 || foamHint > 0.25 || distCoast < 4.5) {
          float pulse = floor(sin(animT * 3.0 + hash21(texelCoord * 0.35) * 6.28318) * 1.5);
          float shoreEdge = 0.22 + pulse * 0.05;
          float nearBank = (1.0 - step(shoreEdge, effectiveDepth)) * step(0.01, effectiveDepth);
          float bankSecondRim = (1.0 - step(shoreEdge + 0.10, effectiveDepth)) * step(shoreEdge, effectiveDepth) * step(0.48, bayer);
          float obsRim = smoothstep(0.42, 0.74, foamHint * (0.72 + 0.40 * waveBand)) * step(0.01, effectiveDepth);

          // Keep coastal foam strictly near shore (NEVER stretching out into open ocean)
          float capeEdge = (1.0 - smoothstep(0.25, 1.85 + pulse * 0.22, distCoast)) * step(0.01, effectiveDepth);
          float localFoam = max(max(nearBank, bankSecondRim * 0.72), max(obsRim * 0.90, capeEdge * 0.78));
          // Fade discrete pixel flicker smoothly far from camera
          foamMask = max(foamMask, localFoam * mix(0.48, 1.0, microFade));
        }

        if (foamMask > 0.02) {
          vec3 foamCol = mix(uFoamShadeColor, uFoamColor, step(0.42, foamMask)); // #bcebf0 -> #e8f8f7
          waterCol = mix(waterCol, foamCol, clamp(foamMask * 0.88, 0.0, 0.92));
        }

        // Shallow pixel caustics (depth < 1.5m, 1-texel crisp web, opacity <= 0.26, off > 110m)
        if (uStylizedEnabled > 0.5 && effectiveDepth < 1.50 && causticFade > 0.01) {
          float cWeb = pixelCausticLine(vWorldPos.xz - flowDir * (animT * 0.18 * riverMask), animT * 0.5, ppm);
          float cMask = (1.0 - smoothstep(0.90, 1.50, effectiveDepth)) * (1.0 - foamMask) * causticFade;
          waterCol = mix(waterCol, vec3(0.596, 0.902, 0.910), cWeb * cMask * 0.24); // #98e6e8 <= 0.26
        }

        // Lighting: Quantized Anisotropic Wave Normal + Grazing Fresnel + Pixel-Dashed Champagne Sun Path
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 sunN = normalize(uSunDir);

        vec2 nCoord = mix(vWorldPos.xz, snappedXZ, microFade);
        float wx1 = vnoise(nCoord * vec2(0.055, 0.24) + vec2(animT * 0.14 * spd, animT * 0.08 * spd));
        float wx2 = vnoise(nCoord * vec2(0.080, 0.30) + vec2(-animT * 0.10 * spd, -animT * 0.06 * spd));
        float qWave = mix(wx1 * 0.56 + wx2 * 0.44, floor((wx1 * 0.56 + wx2 * 0.44) * 5.0) / 5.0, microFade);
        vec3 waveNormal = normalize(vec3((wx1 - wx2) * 0.26, 1.0, (qWave - 0.5) * 0.40));

        if (uStylizedEnabled > 0.5) {
          // Grazing Fresnel reflection smoothly toward dawn/morning peach horizon mist
          float fresnel = pow(clamp(1.0 - max(dot(waveNormal, viewDir), 0.0), 0.0, 1.0), 3.6);
          waterCol = mix(waterCol, mix(uFogColor, uHeightFogColor, 0.72), fresnel * 0.62);

          // Pixel-dashed Champagne Sun Path (broad warm glow <= 0.38 + crisp horizontal glints ~1.18 for piggyback bloom)
          vec3 H = normalize(sunN + viewDir);
          float ndh = max(dot(waveNormal, H), 0.0);

          // Broad soft champagne glow
          float sunGlareBroad = min(pow(ndh, 14.0) * 0.38, 0.38) * (1.0 - foamMask * 0.6);

          // Quantized short horizontal pixel glint bars along sun path (ZERO random ocean confetti!)
          vec2 sunRight = normalize(vec2(-sunN.z, sunN.x));
          vec2 sunFwd = normalize(sunN.xz + vec2(1e-4, 0.0));
          float sAcross = dot(vWorldPos.xz, sunRight) * ppm;
          float sAlong = dot(vWorldPos.xz, sunFwd) * ppm;
          float barRow = floor(sAlong * 0.34);
          float barHash = hash21(vec2(barRow, floor(sAcross * 0.12 + animT * 0.4)));
          float barDash = step(fract(sAlong * 0.34), 0.42) * step(fract(sAcross * 0.12 + barHash), 0.32 + 0.34 * barHash);

          float coreFocus = pow(ndh, 52.0) * (0.68 + 0.52 * qWave);
          float smoothGlint = smoothstep(0.62, 0.94, coreFocus);
          float glintBar = smoothGlint * mix(0.85, barDash, microFade) * (1.0 - foamMask * 0.5);

          waterCol += sunGlareBroad * uGlintWarmColor + glintBar * (uGlintCoreColor * 1.18);
        } else {
          vec3 halfVec = normalize(sunN + viewDir);
          float spec = pow(max(halfVec.y, 0.0), 42.0);
          waterCol = mix(waterCol, mix(uFoamColor, uSunColor, 0.45), clamp(spec * 0.14 * (1.0 - foamMask), 0.0, 0.14));
        }

        // Drifting Ghibli cloud shadows (smoothly shared with shaders.js!)
        if (uStylizedEnabled > 0.5 && focusDist < uFarCullRadius && uCloudShadowStrength > 0.01) {
          vec2 cUv = vWorldPos.xz * uCloudScale - uWindDir * (uTime * uCloudSpeed * uCloudScale);
          float cNoise = vnoise(cUv);
          float cloudMask = smoothstep(0.46, 0.72, cNoise) * uCloudShadowStrength;
          waterCol = mix(waterCol, waterCol * vec3(0.75, 0.82, 0.91), cloudMask);
        }

        // Seamless distance fog melting distant rivers into sky horizon
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        vec3 finalCol = mix(waterCol, mix(uFogColor, uHeightFogColor, 0.35), clamp(fogFactor, 0.0, 1.0));

        // Fully opaque water surface (depthWrite: true keeps DepthTexture crystal clean for HD-2D DoF!)
        gl_FragColor = vec4(finalCol, 1.0);
        #include <colorspace_fragment>
      }
    `,
    transparent: false,
    depthWrite: true,
    side: THREE.FrontSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = SEA_LEVEL;
  mesh.name = 'continent_water';
  mesh.renderOrder = 1;

  const _cMorningWarm = new THREE.Color('#ffe0b0');
  const _cMorningCore = new THREE.Color('#fff4d1');
  const _cNoonWarm = new THREE.Color('#fff4d8');
  const _cNoonCore = new THREE.Color('#fffef2');
  const _cSunsetWarm = new THREE.Color('#ffb975');
  const _cSunsetCore = new THREE.Color('#ffe0a8');
  const _cNightWarm = new THREE.Color('#8cb5e8');
  const _cNightCore = new THREE.Color('#d4e8ff');
  const _cTintMorning = new THREE.Color('#edf0f2');
  const _cTintNoon = new THREE.Color('#ffffff');
  const _cTintSunset = new THREE.Color('#f2e2d4');
  const _cTintNight = new THREE.Color('#445c7d');
  const _cFoamMorning = new THREE.Color('#f2ebe0');
  const _cFoamNoon = new THREE.Color('#e8f8f7');
  const _cFoamSunset = new THREE.Color('#f7efe0');
  const _cFoamNight = new THREE.Color('#a8c5d9');
  const _cFoamShadeMorning = new THREE.Color('#c4dde0');
  const _cFoamShadeNoon = new THREE.Color('#bcebf0');
  const _cFoamShadeSunset = new THREE.Color('#d9d4cc');
  const _cFoamShadeNight = new THREE.Color('#6a90b0');

  function syncDayNight(st) {
    if (!st) return;
    mat.uniforms.uFogColor.value.copy(st.fogColor);
    mat.uniforms.uFogDensity.value = st.fogDensity;

    const pickColors = (slot) => {
      if (slot === 'night') return [_cTintNight, _cFoamNight, _cFoamShadeNight, _cNightWarm, _cNightCore];
      if (slot === 'sunset') return [_cTintSunset, _cFoamSunset, _cFoamShadeSunset, _cSunsetWarm, _cSunsetCore];
      if (slot === 'noon') return [_cTintNoon, _cFoamNoon, _cFoamShadeNoon, _cNoonWarm, _cNoonCore];
      return [_cTintMorning, _cFoamMorning, _cFoamShadeMorning, _cMorningWarm, _cMorningCore];
    };
    const a = pickColors(st.slotA);
    const b = pickColors(st.slotB);
    const t = st.blend;
    mat.uniforms.uPaletteTint.value.copy(a[0]).lerp(b[0], t);
    mat.uniforms.uFoamColor.value.copy(a[1]).lerp(b[1], t);
    mat.uniforms.uFoamShadeColor.value.copy(a[2]).lerp(b[2], t);
    mat.uniforms.uGlintWarmColor.value.copy(a[3]).lerp(b[3], t);
    mat.uniforms.uGlintCoreColor.value.copy(a[4]).lerp(b[4], t);
  }

  function syncAtmosphere(preset, windStrength) {
    mat.uniforms.uWindStrength.value = windStrength;
    mat.uniforms.uFogColor.value.copy(preset.fogColor);
    mat.uniforms.uFogDensity.value = preset.fogDensity;

    if (preset.id === 'night') {
      mat.uniforms.uPaletteTint.value.copy(_cTintNight);
      mat.uniforms.uFoamColor.value.copy(_cFoamNight);
      mat.uniforms.uFoamShadeColor.value.copy(_cFoamShadeNight);
      mat.uniforms.uGlintWarmColor.value.copy(_cNightWarm);
      mat.uniforms.uGlintCoreColor.value.copy(_cNightCore);
    } else if (preset.id === 'golden') {
      mat.uniforms.uPaletteTint.value.copy(_cTintSunset);
      mat.uniforms.uFoamColor.value.copy(_cFoamSunset);
      mat.uniforms.uFoamShadeColor.value.copy(_cFoamShadeSunset);
      mat.uniforms.uGlintWarmColor.value.copy(_cSunsetWarm);
      mat.uniforms.uGlintCoreColor.value.copy(_cSunsetCore);
    } else if (preset.id === 'morning') {
      mat.uniforms.uPaletteTint.value.copy(_cTintMorning);
      mat.uniforms.uFoamColor.value.copy(_cFoamMorning);
      mat.uniforms.uFoamShadeColor.value.copy(_cFoamShadeMorning);
      mat.uniforms.uGlintWarmColor.value.copy(_cMorningWarm);
      mat.uniforms.uGlintCoreColor.value.copy(_cMorningCore);
    } else {
      mat.uniforms.uPaletteTint.value.copy(_cTintNoon);
      mat.uniforms.uFoamColor.value.copy(_cFoamNoon);
      mat.uniforms.uFoamShadeColor.value.copy(_cFoamShadeNoon);
      mat.uniforms.uGlintWarmColor.value.copy(_cNoonWarm);
      mat.uniforms.uGlintCoreColor.value.copy(_cNoonCore);
    }
  }

  function setPixelDensity(ppm) {
    const clamped = Math.max(2.0, Math.min(6.0, Number(ppm) || 3.5));
    mat.uniforms.uWaterPixelDensity.value = clamped;
  }

  function setPixelAnimEnabled(enabled) {
    mat.uniforms.uPixelAnim.value = enabled ? 1.0 : 0.0;
  }

  function update(elapsedTime, windStrength) {
    // uTime stays synced via GLOBAL_SHADER_UNIFORMS; keep wind updated here
    void elapsedTime;
    mat.uniforms.uWindStrength.value = windStrength;
  }

  function getAuditInfo() {
    return {
      waterDataTexFormat: `${WATER_DATA_RES}x${WATER_DATA_RES} RGBA UnsignedByteType LinearFilter`,
      waterDrawCalls: 1,
      pixelDensity: Number(mat.uniforms.uWaterPixelDensity.value.toFixed(2)),
      pixelAnimMode: mat.uniforms.uPixelAnim.value > 0.5 ? 'Pixel 8fps' : 'Mượt 60fps',
      bayerDitherWorldLocked: true,
      dualPhaseFlowActive: true,
      estuaryFadeApplied: waterData.estuaryFadeApplied,
      farAntiShimmerActive: true,
      opaqueDepthWriteSafe: mat.transparent === false && mat.depthWrite === true,
      obstaclesRegistered: registeredObstacles.length,
    };
  }

  function dispose() {
    geo.dispose();
    mat.dispose();
    depthTex.dispose();
    waterDataTex.dispose();
  }

  return {
    mesh,
    registerWaterObstacle,
    setPixelDensity,
    setPixelAnimEnabled,
    getAuditInfo,
    isSunPathEnabled: () => true,
    syncDayNight,
    syncAtmosphere,
    update,
    dispose,
  };
}
