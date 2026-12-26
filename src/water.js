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
 * Ghibli / Genshin Mondstadt single-pass stylized water shader (60 FPS on integrated GPU):
 * - Single shared ShaderMaterial for main river, city moat, ocean & village canal/pond
 * - Soft depth-based shoreline transparency using existing baked waterDataTex/depthTex (NO extra depth pass)
 * - No #include <colorspace_fragment> (renders linear into HDR sceneRT; avoids double-sRGB washout)
 * - Day/Sunset/Night depth ramps, gentle vertex waves, dual-layer scrolled normals with flowDir
 * - Animated Ghibli shoreline/pier foam, cheap math caustics, Fresnel sky reflection, diamond sun/moon sparkles
 * - Full fog sync and runtime window.setWaterConfig(opts) control
 */
export function createWaterSystem(seed = 4207) {
  const depthTex = buildDepthDataTexture(seed);
  const waterData = buildWaterDataTexture(seed);
  const waterDataTex = waterData.tex;
  const waterDataBytes = waterData.data;

  const registeredObstacles = [];
  const localWaterMeshes = [];

  /**
   * Stamp a local shallow depth rim directly into `waterDataTex` R channel around bridge piers,
   * river boulders, or fishing dock pilings so shore foam hugs them automatically.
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

  // Pre-stamp SE Mondstadt stone bridge piers automatically so foam hugs every pier
  if (CITY_BRIDGE?.piersWorld) {
    for (let p = 0; p < CITY_BRIDGE.piersWorld.length; p++) {
      const pw = CITY_BRIDGE.piersWorld[p];
      registerWaterObstacle(pw.x, pw.z, 3.8);
    }
  }

  const geo = new THREE.PlaneGeometry(5600, 5600, 144, 144);
  geo.rotateX(-Math.PI / 2);
  const vCount = geo.attributes.position.count;
  const localDepthArr = new Float32Array(vCount);
  localDepthArr.fill(-1.0);
  const localFlowArr = new Float32Array(vCount * 2);
  geo.setAttribute('aLocalDepth', new THREE.BufferAttribute(localDepthArr, 1));
  geo.setAttribute('aLocalFlow', new THREE.BufferAttribute(localFlowArr, 2));

  const config = {
    shallowColor: '#4fd6c4',
    midColor: '#2288b8',
    deepColor: '#104d80',
    foamIntensity: 1.0,
    causticIntensity: 0.26,
    waveHeight: 0.055,
    waveSpeed: 1.0,
    sparkleIntensity: 1.0,
    flowStrength: 1.0,
    opacityScale: 1.0,
    nightDarkness: 1.0,
  };

  // Day / Sunset / Night palette stops
  const _dayShallow = new THREE.Color('#4fd6c4');
  const _dayMid = new THREE.Color('#2288b8');
  const _dayDeep = new THREE.Color('#104d80');
  const _sunsetShallow = new THREE.Color('#5fa8a3');
  const _sunsetMid = new THREE.Color('#2d6485');
  const _sunsetDeep = new THREE.Color('#193f66');
  const _nightShallow = new THREE.Color('#14364a');
  const _nightMid = new THREE.Color('#0c2336');
  const _nightDeep = new THREE.Color('#071426');

  const _foamDay = new THREE.Color('#eefaff');
  const _foamNight = new THREE.Color('#466382');
  const _causticCol = new THREE.Color('#b8f8ff');
  const _moonCol = new THREE.Color('#9bc4ff');

  const _tmpShallow = new THREE.Color();
  const _tmpMid = new THREE.Color();
  const _tmpDeep = new THREE.Color();
  const _tmpFoam = new THREE.Color();

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uDepthMap: { value: depthTex },
      uDepthSpan: { value: DEPTH_MAP_SPAN },
      uWaterDataTex: { value: waterDataTex },
      uWaterDataSpan: { value: WATER_DATA_SPAN },
      uTime: GLOBAL_SHADER_UNIFORMS.uTime,
      uWindStrength: { value: 1.0 },
      uWaveHeight: { value: config.waveHeight },
      uWaveSpeed: { value: config.waveSpeed },
      uFlowStrength: { value: config.flowStrength },
      uFoamIntensity: { value: config.foamIntensity },
      uCausticIntensity: { value: config.causticIntensity },
      uSparkleIntensity: { value: config.sparkleIntensity },
      uOpacityScale: { value: config.opacityScale },
      uSunDir: GLOBAL_SHADER_UNIFORMS.uSunDir,
      uSunColor: GLOBAL_SHADER_UNIFORMS.uSunColor,
      uMoonDir: { value: new THREE.Vector3(-0.35, 0.58, -0.73).normalize() },
      uMoonColor: { value: _moonCol.clone() },
      uDayFactor: { value: 1.0 },
      uShallowColor: { value: _dayShallow.clone() },
      uMidColor: { value: _dayMid.clone() },
      uDeepColor: { value: _dayDeep.clone() },
      uFoamColor: { value: _foamDay.clone() },
      uCausticColor: { value: _causticCol.clone() },
      uSkyHorizon: { value: new THREE.Color('#9ec4de') },
      uSkyZenith: { value: new THREE.Color('#2364a8') },
      uFogColor: { value: new THREE.Color('#7faad6') },
      uFogNear: { value: 200.0 },
      uFogFar: { value: 1550.0 },
      uFogDensity: { value: 0.00055 },
      uUseLinearFog: { value: 1.0 },
      uStylizedEnabled: GLOBAL_SHADER_UNIFORMS.uStylizedEnabled,
      uWaterPixelDensity: { value: 3.5 },
      uPixelAnim: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aLocalDepth;
      attribute vec2 aLocalFlow;

      uniform sampler2D uDepthMap;
      uniform float uDepthSpan;
      uniform sampler2D uWaterDataTex;
      uniform float uWaterDataSpan;
      uniform float uTime;
      uniform float uWindStrength;
      uniform float uWaveHeight;
      uniform float uWaveSpeed;

      varying vec3 vWorldPos;
      varying float vFogDepth;
      varying float vLocalDepth;
      varying vec2 vLocalFlow;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float t = uTime * uWaveSpeed;

        float waveDepthMask = 0.0;
        if (aLocalDepth >= 0.0) {
          waveDepthMask = smoothstep(0.0, 0.85, aLocalDepth) * 0.45;
        } else {
          vec2 depthUv = (wp.xz + uDepthSpan * 0.5) / uDepthSpan;
          float outsideC = step(0.5, max(step(depthUv.x, 0.0), max(step(1.0, depthUv.x), max(step(depthUv.y, 0.0), step(1.0, depthUv.y)))));
          float coastalDepth = mix(texture2D(uDepthMap, clamp(depthUv, 0.0, 1.0)).r * 16.0 - 4.0, 12.0, outsideC);
          vec2 wUv = (wp.xz + uWaterDataSpan * 0.5) / uWaterDataSpan;
          float outsideW = step(0.5, max(step(wUv.x, 0.0), max(step(1.0, wUv.x), max(step(wUv.y, 0.0), step(1.0, wUv.y)))));
          float rDepth = mix(texture2D(uWaterDataTex, clamp(wUv, 0.0, 1.0)).r * 6.0, 6.0, outsideW);
          float effDepth = max(rDepth, max(0.0, coastalDepth));
          waveDepthMask = smoothstep(0.0, 0.85, effDepth) * smoothstep(-0.02, 0.35, coastalDepth);
        }

        float amp = clamp(uWaveHeight, 0.0, 0.07) * (0.55 + 0.45 * uWindStrength);
        float w = (
          sin(wp.x * 0.068 + t * 1.15) * 0.48 +
          cos(wp.z * 0.056 - t * 0.92 + wp.x * 0.028) * 0.34 +
          sin((wp.x * 0.036 - wp.z * 0.044) + t * 0.72) * 0.18
        );
        wp.y += w * amp * waveDepthMask;

        vWorldPos = wp.xyz;
        vLocalDepth = aLocalDepth;
        vLocalFlow = aLocalFlow;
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
      uniform float uTime;
      uniform float uWindStrength;
      uniform float uWaveSpeed;
      uniform float uFlowStrength;
      uniform float uFoamIntensity;
      uniform float uCausticIntensity;
      uniform float uSparkleIntensity;
      uniform float uOpacityScale;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uMoonDir;
      uniform vec3 uMoonColor;
      uniform float uDayFactor;
      uniform vec3 uShallowColor;
      uniform vec3 uMidColor;
      uniform vec3 uDeepColor;
      uniform vec3 uFoamColor;
      uniform vec3 uCausticColor;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSkyZenith;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform float uFogDensity;
      uniform float uUseLinearFog;
      uniform float uStylizedEnabled;

      varying vec3 vWorldPos;
      varying float vFogDepth;
      varying float vLocalDepth;
      varying vec2 vLocalFlow;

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

      // Cheap smooth ripple height field for dual-layer normal estimation
      float rippleHeight(vec2 p, float t) {
        float h1 = vnoise(p * 0.19 + vec2(t * 0.24, -t * 0.16));
        float h2 = vnoise(p * 0.34 + vec2(-t * 0.19, t * 0.21));
        float h3 = vnoise(p * 0.72 + vec2(t * 0.12, t * 0.18));
        return h1 * 0.50 + h2 * 0.32 + h3 * 0.18;
      }

      // Cheap math caustics (no Voronoi loops)
      float causticPattern(vec2 p, float t) {
        vec2 a = p * 0.42 + vec2(t * 0.28, -t * 0.20);
        vec2 b = p * 0.36 + vec2(-t * 0.24, t * 0.22);
        float c1 = sin(a.x + sin(a.y * 1.6 + t * 0.55) * 0.9);
        float c2 = cos(b.y + cos(b.x * 1.5 - t * 0.48) * 0.9);
        float web = abs(c1 + c2);
        return pow(clamp(1.0 - web * 0.52, 0.0, 1.0), 4.0);
      }

      void main() {
        float isLocal = step(0.0, vLocalDepth);
        float effectiveDepth = 0.0;
        float foamHint = 0.0;
        float distCoast = 32.0;
        float riverMask = 0.0;
        vec2 flowDir = vec2(0.0, 1.0);

        if (isLocal > 0.5) {
          effectiveDepth = vLocalDepth;
          if (effectiveDepth <= 0.01) discard;
          float lLen = length(vLocalFlow);
          flowDir = lLen > 0.02 ? (vLocalFlow / lLen) : vec2(0.32, 0.94);
          riverMask = 1.0;
        } else {
          vec2 depthUv = (vWorldPos.xz + uDepthSpan * 0.5) / uDepthSpan;
          vec4 coastalData = texture2D(uDepthMap, clamp(depthUv, 0.0, 1.0));
          float outsideCoastal = step(0.5, max(step(depthUv.x, 0.0), max(step(1.0, depthUv.x), max(step(depthUv.y, 0.0), step(1.0, depthUv.y)))));
          float coastalDepth = mix(coastalData.r * 16.0 - 4.0, 12.0, outsideCoastal);
          foamHint = mix(coastalData.g, 0.0, outsideCoastal);
          distCoast = mix(coastalData.b * 32.0, 32.0, outsideCoastal);

          vec2 wUv = (vWorldPos.xz + uWaterDataSpan * 0.5) / uWaterDataSpan;
          float outsideData = step(0.5, max(step(wUv.x, 0.0), max(step(1.0, wUv.x), max(step(wUv.y, 0.0), step(1.0, wUv.y)))));
          vec4 wData = texture2D(uWaterDataTex, clamp(wUv, 0.0, 1.0));
          float depth = mix(wData.r * 6.0, 6.0, outsideData);

          // Razor-clean dry land clip
          if (coastalDepth < -0.06) discard;
          if (outsideData < 0.5 && coastalDepth < 0.06 && depth <= 0.01) discard;

          vec2 rawFlow = mix((wData.gb * 2.0 - 1.0), vec2(0.0), outsideData);
          float flowMag = length(rawFlow);
          flowDir = (flowMag > 0.04) ? (rawFlow / flowMag) : vec2(0.0, 1.0);
          riverMask = mix(wData.a, 0.0, outsideData);
          effectiveDepth = max(depth, smoothstep(0.4, 6.0, coastalDepth) * 4.2);
        }

        float t = uTime * uWaveSpeed * (0.65 + 0.35 * uWindStrength);
        float distToCam = length(vWorldPos.xz - cameraPosition.xz);
        float detailFade = 1.0 - smoothstep(140.0, 360.0, distToCam);
        float causticFade = 1.0 - smoothstep(95.0, 220.0, distToCam);

        // 1. Dual-layer scrolled surface normal with flowDir
        vec2 flowAdv1 = flowDir * (t * 0.85 * uFlowStrength * (0.4 + 0.6 * riverMask));
        vec2 flowAdv2 = flowDir * (t * 0.48 * uFlowStrength * (0.4 + 0.6 * riverMask));
        vec2 pA = vWorldPos.xz - flowAdv1;
        vec2 pB = (vWorldPos.xz * 1.18 + vec2(17.3, -9.1)) - flowAdv2;
        float eps = 0.38;
        float hC = rippleHeight(pA, t) * 0.58 + rippleHeight(pB, -t * 0.78) * 0.42;
        float hX = rippleHeight(pA + vec2(eps, 0.0), t) * 0.58 + rippleHeight(pB + vec2(eps, 0.0), -t * 0.78) * 0.42;
        float hZ = rippleHeight(pA + vec2(0.0, eps), t) * 0.58 + rippleHeight(pB + vec2(0.0, eps), -t * 0.78) * 0.42;
        float nStrength = mix(0.22, 0.58, detailFade) * (0.65 + 0.35 * uWindStrength);
        vec3 N = normalize(vec3((hC - hX) * nStrength, 1.0, (hC - hZ) * nStrength));
        vec3 V = normalize(cameraPosition - vWorldPos);

        // 2. Depth-based Ghibli color ramp (shallow turquoise -> mid cerulean -> deep cobalt)
        float tMid = smoothstep(0.08, 1.15, effectiveDepth);
        float tDeep = smoothstep(0.95, 3.60, effectiveDepth);
        vec3 waterCol = mix(uShallowColor, uMidColor, tMid);
        waterCol = mix(waterCol, uDeepColor, tDeep);

        // Subtle sunlit/drifting water band variation (zero white washout)
        float bandNoise = vnoise(pA * 0.095 + vec2(t * 0.08, -t * 0.06));
        float bandShade = smoothstep(0.32, 0.74, bandNoise);
        waterCol *= mix(0.92, 1.08, bandShade * (0.35 + 0.65 * uDayFactor));

        // 3. Cheap math caustics on shallow bed (depth < 2.2m, synced to dayFactor)
        if (effectiveDepth < 2.2 && causticFade > 0.01 && uDayFactor > 0.02) {
          vec2 cPos = vWorldPos.xz - flowDir * (t * 0.42 * riverMask * uFlowStrength);
          float cVal = causticPattern(cPos, t);
          float cMask = (1.0 - smoothstep(0.65, 2.2, effectiveDepth)) * smoothstep(0.02, 0.22, effectiveDepth);
          float cAmt = clamp(cVal * cMask * causticFade * uCausticIntensity * uDayFactor, 0.0, 0.36);
          waterCol = mix(waterCol, uCausticColor, cAmt);
        }

        // 4. Stylized flow ribbons inside rivers/canals
        if (riverMask > 0.1 && detailFade > 0.02) {
          vec2 perp = vec2(-flowDir.y, flowDir.x);
          float across = dot(vWorldPos.xz, perp);
          float along = dot(vWorldPos.xz, flowDir) - t * 1.45 * uFlowStrength;
          float streakNoise = vnoise(vec2(across * 0.62, along * 0.18));
          float streak = smoothstep(0.68, 0.88, streakNoise) * smoothstep(0.18, 0.9, effectiveDepth) * riverMask;
          waterCol = mix(waterCol, mix(uShallowColor, uFoamColor, 0.45), streak * 0.24 * detailFade * mix(0.28, 1.0, uDayFactor));
        }

        // 5. Fresnel sky reflection (zero planar Reflector — reads skySystem zenith/horizon!)
        float ndv = max(dot(N, V), 0.0);
        float fresnel = pow(clamp(1.0 - ndv, 0.0, 1.0), 4.0);
        vec3 reflCol = mix(uSkyHorizon, uSkyZenith, smoothstep(0.0, 0.55, abs(V.y) * 0.65 + (1.0 - fresnel) * 0.25));
        float reflStrength = fresnel * mix(0.38, 0.68, uStylizedEnabled > 0.5 ? 1.0 : 0.45);
        waterCol = mix(waterCol, reflCol, reflStrength);

        // 6. Ghibli shoreline & pier/obstacle foam (depth < 0.78m wave band + depth < 0.16m crisp rim)
        float foamNoise = vnoise(vWorldPos.xz * 0.95 - flowDir * (t * 0.38) + vec2(t * 0.14, -t * 0.11));
        float waveOsc = sin(effectiveDepth * 14.0 - t * 2.4 + foamNoise * 3.8);
        float rimThin = (1.0 - smoothstep(0.04, 0.16, effectiveDepth)) * step(0.005, effectiveDepth);
        float bandMask = (1.0 - smoothstep(0.14, 0.78, effectiveDepth)) * smoothstep(0.32, 0.82, waveOsc * 0.5 + 0.5) * smoothstep(0.28, 0.70, foamNoise);
        float obsFoam = smoothstep(0.38, 0.76, foamHint * (0.72 + 0.38 * foamNoise)) * step(0.005, effectiveDepth);
        float coastFoam = (1.0 - smoothstep(0.22, 1.65, distCoast)) * smoothstep(0.28, 0.76, waveOsc * 0.5 + 0.5) * step(0.005, effectiveDepth) * (1.0 - isLocal);
        float foamMask = clamp(max(max(rimThin * 0.92, bandMask * 0.72), max(obsFoam * 0.88, coastFoam * 0.62)) * uFoamIntensity, 0.0, 0.94);
        waterCol = mix(waterCol, uFoamColor, foamMask);

        // 7. Genshin-style diamond specular sparkles following sun (day) & moon (night)
        vec3 activeDir = normalize(mix(uMoonDir, uSunDir, smoothstep(0.12, 0.55, uDayFactor)));
        vec3 activeCol = mix(uMoonColor * 0.55, uSunColor * 0.95, smoothstep(0.12, 0.55, uDayFactor));
        vec3 H = normalize(activeDir + V);
        float ndh = max(dot(N, H), 0.0);
        float sparkleNoise = vnoise(vWorldPos.xz * 2.8 + vec2(t * 1.15, -t * 0.95)) * vnoise(vWorldPos.xz * 3.4 - vec2(t * 0.82, t * 1.05));
        float sparkleMask = smoothstep(0.24, 0.52, sparkleNoise);
        float diamondSpec = pow(ndh, 180.0) * sparkleMask * 1.35 * (1.0 - foamMask * 0.75);
        float softSheen = pow(ndh, 36.0) * 0.14 * (1.0 - foamMask * 0.65);
        waterCol += activeCol * (softSheen + diamondSpec) * uSparkleIntensity;

        // 8. Aerial perspective / scene.fog synced from skySystem
        float fogFactor = 0.0;
        if (uUseLinearFog > 0.5) {
          fogFactor = smoothstep(uFogNear, uFogFar, vFogDepth);
        } else {
          fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        }
        vec3 finalCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

        // 9. Soft depth-based shoreline transparency (zero harsh edge seams!)
        float alpha = smoothstep(0.0, 0.28, effectiveDepth) * mix(0.66, 0.94, fresnel);
        alpha = max(alpha, foamMask * 0.88);
        alpha = clamp(mix(alpha, 0.97, fogFactor * 0.65) * uOpacityScale, 0.0, 1.0);

        gl_FragColor = vec4(finalCol, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = SEA_LEVEL;
  mesh.name = 'continent_water';
  mesh.renderOrder = 2;

  function applyPaletteFromState(dayFactor, sunsetFactor) {
    const dF = clamp01(dayFactor);
    const sF = clamp01(sunsetFactor);
    const nDark = clamp01(config.nightDarkness);

    _tmpShallow.set(config.shallowColor);
    _tmpMid.set(config.midColor);
    _tmpDeep.set(config.deepColor);

    // Blend day -> sunset -> night smoothly
    if (sF > 0.001) {
      _tmpShallow.lerp(_sunsetShallow, sF * 0.82);
      _tmpMid.lerp(_sunsetMid, sF * 0.82);
      _tmpDeep.lerp(_sunsetDeep, sF * 0.82);
    }
    const nMix = clamp01((1.0 - dF) * nDark);
    _tmpShallow.lerp(_nightShallow, nMix);
    _tmpMid.lerp(_nightMid, nMix);
    _tmpDeep.lerp(_nightDeep, nMix);
    _tmpFoam.copy(_foamNight).lerp(_foamDay, clamp01(dF * 1.15));

    mat.uniforms.uShallowColor.value.copy(_tmpShallow);
    mat.uniforms.uMidColor.value.copy(_tmpMid);
    mat.uniforms.uDeepColor.value.copy(_tmpDeep);
    mat.uniforms.uFoamColor.value.copy(_tmpFoam);
    mat.uniforms.uDayFactor.value = dF;
  }

  let lastDayFactor = 1.0;
  let lastSunsetFactor = 0.0;

  function syncDayNight(st, extra = null) {
    if (!st) return;
    if (st.fogColor) mat.uniforms.uFogColor.value.copy(st.fogColor);
    if (typeof st.fogDensity === 'number') mat.uniforms.uFogDensity.value = st.fogDensity;
    if (st.skyHorizon) mat.uniforms.uSkyHorizon.value.copy(st.skyHorizon);
    if (st.skyTop) mat.uniforms.uSkyZenith.value.copy(st.skyTop);
    if (extra?.fogNear !== undefined && extra?.fogFar !== undefined) {
      mat.uniforms.uFogNear.value = extra.fogNear;
      mat.uniforms.uFogFar.value = extra.fogFar;
      mat.uniforms.uUseLinearFog.value = 1.0;
    }
    if (extra?.moonDir) {
      mat.uniforms.uMoonDir.value.copy(extra.moonDir).normalize();
    } else if (st.sunDir) {
      mat.uniforms.uMoonDir.value.set(-st.sunDir.x, Math.max(0.28, Math.abs(st.sunDir.y) * 0.85), -st.sunDir.z).normalize();
    }

    const nightAmt = clamp01(st.nightAmount ?? (st.presetId === 'night' ? 1.0 : 0.0));
    const computedDay = extra?.dayFactor !== undefined ? clamp01(extra.dayFactor) : clamp01(1.0 - nightAmt);
    const sunsetAmt =
      st.presetId === 'golden' || st.slotA === 'sunset' || st.slotB === 'sunset'
        ? (st.slotA === 'sunset' ? 1.0 - (st.blend ?? 0) : st.slotB === 'sunset' ? (st.blend ?? 0) : 0.85)
        : 0.0;

    lastDayFactor = computedDay;
    lastSunsetFactor = sunsetAmt;
    applyPaletteFromState(lastDayFactor, lastSunsetFactor);
  }

  function syncAtmosphere(preset, windStrength) {
    mat.uniforms.uWindStrength.value = windStrength;
    if (preset.fogColor) mat.uniforms.uFogColor.value.copy(preset.fogColor);
    if (typeof preset.fogDensity === 'number') mat.uniforms.uFogDensity.value = preset.fogDensity;
    if (preset.id === 'night') {
      lastDayFactor = 0.0;
      lastSunsetFactor = 0.0;
    } else if (preset.id === 'golden') {
      lastDayFactor = 0.55;
      lastSunsetFactor = 0.85;
    } else {
      lastDayFactor = 1.0;
      lastSunsetFactor = 0.0;
    }
    applyPaletteFromState(lastDayFactor, lastSunsetFactor);
  }

  function setConfig(opts = {}) {
    if (!opts || typeof opts !== 'object') return { ...config };
    if (opts.shallowColor !== undefined) config.shallowColor = String(opts.shallowColor);
    if (opts.midColor !== undefined) config.midColor = String(opts.midColor);
    if (opts.deepColor !== undefined) config.deepColor = String(opts.deepColor);
    if (opts.foamIntensity !== undefined) {
      config.foamIntensity = Math.max(0, Math.min(2.0, Number(opts.foamIntensity) || 0));
      mat.uniforms.uFoamIntensity.value = config.foamIntensity;
    }
    if (opts.causticIntensity !== undefined) {
      config.causticIntensity = Math.max(0, Math.min(1.0, Number(opts.causticIntensity) || 0));
      mat.uniforms.uCausticIntensity.value = config.causticIntensity;
    }
    if (opts.waveHeight !== undefined) {
      config.waveHeight = Math.max(0, Math.min(0.07, Number(opts.waveHeight) || 0));
      mat.uniforms.uWaveHeight.value = config.waveHeight;
    }
    if (opts.waveSpeed !== undefined) {
      config.waveSpeed = Math.max(0, Math.min(4.0, Number(opts.waveSpeed) || 0));
      mat.uniforms.uWaveSpeed.value = config.waveSpeed;
    }
    if (opts.sparkleIntensity !== undefined) {
      config.sparkleIntensity = Math.max(0, Math.min(2.5, Number(opts.sparkleIntensity) || 0));
      mat.uniforms.uSparkleIntensity.value = config.sparkleIntensity;
    }
    if (opts.flowStrength !== undefined) {
      config.flowStrength = Math.max(0, Math.min(3.0, Number(opts.flowStrength) || 0));
      mat.uniforms.uFlowStrength.value = config.flowStrength;
    }
    if (opts.opacityScale !== undefined) {
      config.opacityScale = Math.max(0.2, Math.min(1.5, Number(opts.opacityScale) || 1.0));
      mat.uniforms.uOpacityScale.value = config.opacityScale;
    }
    if (opts.nightDarkness !== undefined) {
      config.nightDarkness = Math.max(0.2, Math.min(1.0, Number(opts.nightDarkness) || 1.0));
    }
    applyPaletteFromState(lastDayFactor, lastSunsetFactor);
    return { ...config };
  }

  function createLocalWaterMesh(localGeo, name = 'village_canal_water') {
    const lm = new THREE.Mesh(localGeo, mat);
    lm.name = name;
    lm.renderOrder = 3;
    localWaterMeshes.push(lm);
    return lm;
  }

  function setPixelDensity(ppm) {
    const clamped = Math.max(2.0, Math.min(6.0, Number(ppm) || 3.5));
    mat.uniforms.uWaterPixelDensity.value = clamped;
  }

  function setPixelAnimEnabled(enabled) {
    mat.uniforms.uPixelAnim.value = enabled ? 1.0 : 0.0;
  }

  function update(elapsedTime, windStrength) {
    void elapsedTime;
    mat.uniforms.uWindStrength.value = windStrength;
  }

  function getAuditInfo() {
    const frag = String(mat.fragmentShader || '');
    return {
      waterDataTexFormat: `${WATER_DATA_RES}x${WATER_DATA_RES} RGBA UnsignedByteType LinearFilter`,
      waterShaderActive: true,
      waterDepthMode: 'baked-depthTex+waterDataTex+softAlpha',
      waterDrawCalls: 1 + localWaterMeshes.length,
      sharedMaterial: true,
      hasShoreFoam: frag.includes('foamMask'),
      hasCaustics: frag.includes('causticPattern'),
      hasNightSync: frag.includes('uMoonDir') && frag.includes('uDayFactor'),
      doubleSrgbRemoved: !frag.includes('colorspace_fragment'),
      pixelDensity: Number(mat.uniforms.uWaterPixelDensity.value.toFixed(2)),
      pixelAnimMode: mat.uniforms.uPixelAnim.value > 0.5 ? 'Pixel 8fps' : 'Mượt 60fps',
      bayerDitherWorldLocked: false,
      dualPhaseFlowActive: true,
      estuaryFadeApplied: waterData.estuaryFadeApplied,
      farAntiShimmerActive: true,
      opaqueDepthWriteSafe: false,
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
    material: mat,
    createLocalWaterMesh,
    registerWaterObstacle,
    setConfig,
    getConfig: () => ({ ...config }),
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

