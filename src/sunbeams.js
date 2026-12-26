import * as THREE from 'three';
import {
  PLAZA_CENTER,
  CATHEDRAL_LOCAL,
  WINDMILLS,
  tier1Y,
  tier2Y,
  cathedralY,
  cityLocalToWorld,
} from './cityLayout.js';
import { checkRendererProgramErrors } from './shaders.js';

function createSeededRng(seed = 2026) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0, edge1, x) {
  if (edge0 === edge1) return x >= edge1 ? 1 : 0;
  if (edge0 > edge1) {
    const t = clamp((x - edge1) / (edge0 - edge1), 0, 1);
    return 1.0 - t * t * (3 - 2 * t);
  }
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function countGeoTriangles(geo) {
  if (!geo) return 0;
  if (geo.index) return Math.floor(geo.index.count / 3);
  const pos = geo.attributes?.position;
  return pos ? Math.floor(pos.count / 3) : 0;
}

function degToDir(elevDeg, azimDeg, outVec) {
  const el = THREE.MathUtils.degToRad(clamp(elevDeg, 4, 82));
  const az = THREE.MathUtils.degToRad(azimDeg);
  const cosEl = Math.cos(el);
  return outVec.set(Math.sin(az) * cosEl, Math.sin(el), Math.cos(az) * cosEl).normalize();
}

function dirToDeg(dir) {
  const len = dir.length();
  const nx = len > 1e-5 ? dir.x / len : 0;
  const ny = len > 1e-5 ? dir.y / len : 0.5;
  const nz = len > 1e-5 ? dir.z / len : -0.866;
  return {
    elevDeg: THREE.MathUtils.radToDeg(Math.asin(clamp(ny, -1, 1))),
    azimDeg: THREE.MathUtils.radToDeg(Math.atan2(nx, nz)),
  };
}

const DAY_PALETTE = {
  bodyTop: new THREE.Color('#ffd038'),
  bodyMid: new THREE.Color('#f29700'),
  bodyBot: new THREE.Color('#d96b00'),
  sunsetDeep: new THREE.Color('#ff8f24'),
  core: new THREE.Color().setRGB(1.0, 0.56, 0.04),
  pool: new THREE.Color('#ff8f14'),
  dust: new THREE.Color('#ffc857'),
};

const MOON_PRESETS = {
  'silver-blue': {
    bodyTop: new THREE.Color('#cfe6ff'),
    bodyMid: new THREE.Color('#7cb0f5'),
    bodyBot: new THREE.Color('#3b5fa8'),
    core: new THREE.Color().setRGB(0.38, 0.68, 1.0),
    pool: new THREE.Color('#7cb8ff'),
    dust: new THREE.Color('#b5dbff'),
  },
  'jade-moon': {
    bodyTop: new THREE.Color('#c9fff1'),
    bodyMid: new THREE.Color('#68c9be'),
    bodyBot: new THREE.Color('#2f6e78'),
    core: new THREE.Color().setRGB(0.28, 0.78, 0.72),
    pool: new THREE.Color('#68c9be'),
    dust: new THREE.Color('#b8fff0'),
  },
  periwinkle: {
    bodyTop: new THREE.Color('#dce3ff'),
    bodyMid: new THREE.Color('#8fa3ff'),
    bodyBot: new THREE.Color('#4a55a8'),
    core: new THREE.Color().setRGB(0.45, 0.54, 1.0),
    pool: new THREE.Color('#8fa3ff'),
    dust: new THREE.Color('#d2dcff'),
  },
};

/**
 * Build merged non-indexed BufferGeometry of axial-billboarded ribbon shafts.
 * Supports both fixed Hero Shafts (aIsWrapped = 0) and infinite World-Wrap Field shafts (aIsWrapped = 1).
 */
function buildRibbonShaftGeometry(shafts) {
  const count = shafts.length;
  const vertsPerShaft = 6;
  const totalVerts = count * vertsPerShaft;

  const position = new Float32Array(totalVerts * 3);
  const aAnchor = new Float32Array(totalVerts * 3);
  const aBaseXZ = new Float32Array(totalVerts * 2);
  const aSide = new Float32Array(totalVerts);
  const aAlong = new Float32Array(totalVerts);
  const aLength = new Float32Array(totalVerts);
  const aWidth = new Float32Array(totalVerts);
  const aOpacity = new Float32Array(totalVerts);
  const aSeed = new Float32Array(totalVerts);
  const aIsWrapped = new Float32Array(totalVerts);

  const quadSides = [-1, 1, 1, -1, 1, -1];
  const quadAlongs = [0, 0, 1, 0, 1, 1];

  for (let i = 0; i < count; i++) {
    const s = shafts[i];
    const baseV = i * vertsPerShaft;
    for (let v = 0; v < vertsPerShaft; v++) {
      const idx = baseV + v;
      const i3 = idx * 3;
      const i2 = idx * 2;
      position[i3] = s.x;
      position[i3 + 1] = s.y;
      position[i3 + 2] = s.z;

      aAnchor[i3] = s.x;
      aAnchor[i3 + 1] = s.y;
      aAnchor[i3 + 2] = s.z;

      aBaseXZ[i2] = s.x;
      aBaseXZ[i2 + 1] = s.z;

      aSide[idx] = quadSides[v];
      aAlong[idx] = quadAlongs[v];
      aLength[idx] = s.length;
      aWidth[idx] = s.width;
      aOpacity[idx] = s.opacity;
      aSeed[idx] = s.seed;
      aIsWrapped[idx] = s.isWrapped ? 1.0 : 0.0;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('aAnchor', new THREE.BufferAttribute(aAnchor, 3));
  geo.setAttribute('aBaseXZ', new THREE.BufferAttribute(aBaseXZ, 2));
  geo.setAttribute('aSide', new THREE.BufferAttribute(aSide, 1));
  geo.setAttribute('aAlong', new THREE.BufferAttribute(aAlong, 1));
  geo.setAttribute('aLength', new THREE.BufferAttribute(aLength, 1));
  geo.setAttribute('aWidth', new THREE.BufferAttribute(aWidth, 1));
  geo.setAttribute('aOpacity', new THREE.BufferAttribute(aOpacity, 1));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(aSeed, 1));
  geo.setAttribute('aIsWrapped', new THREE.BufferAttribute(aIsWrapped, 1));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Build flat ground-pool quads ONLY over the flat World Tree Plaza & Main Boulevard.
 */
function buildGroundPoolGeometry(pools) {
  const count = pools.length;
  const vertsPerQuad = 6;
  const totalVerts = count * vertsPerQuad;

  const position = new Float32Array(totalVerts * 3);
  const aOrigin = new Float32Array(totalVerts * 3);
  const aLocal = new Float32Array(totalVerts * 2);
  const aGroundY = new Float32Array(totalVerts);
  const aSize = new Float32Array(totalVerts * 2);
  const aOpacity = new Float32Array(totalVerts);
  const aSeed = new Float32Array(totalVerts);

  const cornersX = [-1, 1, 1, -1, 1, -1];
  const cornersZ = [-1, -1, 1, -1, 1, 1];

  for (let i = 0; i < count; i++) {
    const p = pools[i];
    const baseV = i * vertsPerQuad;
    for (let v = 0; v < vertsPerQuad; v++) {
      const idx = baseV + v;
      const i3 = idx * 3;
      const i2 = idx * 2;
      position[i3] = p.x;
      position[i3 + 1] = p.groundY + 0.05;
      position[i3 + 2] = p.z;

      aOrigin[i3] = p.x;
      aOrigin[i3 + 1] = p.y;
      aOrigin[i3 + 2] = p.z;

      aLocal[i2] = cornersX[v];
      aLocal[i2 + 1] = cornersZ[v];

      aGroundY[idx] = p.groundY;
      aSize[i2] = p.radiusX;
      aSize[i2 + 1] = p.radiusZ;
      aOpacity[idx] = p.opacity;
      aSeed[idx] = p.seed;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('aOrigin', new THREE.BufferAttribute(aOrigin, 3));
  geo.setAttribute('aLocal', new THREE.BufferAttribute(aLocal, 2));
  geo.setAttribute('aGroundY', new THREE.BufferAttribute(aGroundY, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(aSize, 2));
  geo.setAttribute('aOpacity', new THREE.BufferAttribute(aOpacity, 1));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(aSeed, 1));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Build ~200 ambient light dust motes wrapped seamlessly around cameraPosition (spanXYZ = 70, 32, 70).
 */
function buildWrappedDustGeometry(count = 200, rng = createSeededRng(7717)) {
  const position = new Float32Array(count * 3);
  const aBase = new Float32Array(count * 3);
  const aSeed = new Float32Array(count);
  const aSize = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const bx = rng() * 70.0;
    const by = rng() * 32.0;
    const bz = rng() * 70.0;
    const i3 = i * 3;
    position[i3] = bx;
    position[i3 + 1] = by;
    position[i3 + 2] = bz;
    aBase[i3] = bx;
    aBase[i3 + 1] = by;
    aBase[i3 + 2] = bz;
    aSeed[i] = rng();
    aSize[i] = 1.8 + rng() * 2.2; // strictly <= 4.0px
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('aBase', new THREE.BufferAttribute(aBase, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(aSeed, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(aSize, 1));
  geo.computeBoundingSphere();
  return geo;
}

const RIBBON_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aAnchor;
  attribute vec2 aBaseXZ;
  attribute float aSide;
  attribute float aAlong;
  attribute float aLength;
  attribute float aWidth;
  attribute float aOpacity;
  attribute float aSeed;
  attribute float aIsWrapped;

  uniform vec3 uBeamDir;
  uniform float uSpan;
  uniform float uHalfSpan;
  uniform float uWorldEnabled;
  uniform float uWorldIntensity;

  varying vec2 vUv;
  varying float vOpacity;
  varying float vSeed;
  varying float vIsWrapped;

  void main() {
    vec3 rayDir = normalize(uBeamDir);

    vec3 anchor = aAnchor;
    float wrapWeight = 1.0;
    if (aIsWrapped > 0.5) {
      vec2 rel = mod(aBaseXZ - cameraPosition.xz + uHalfSpan, uSpan) - uHalfSpan;
      vec2 worldXZ = cameraPosition.xz + rel;
      float wrapFade = 1.0 - smoothstep(uHalfSpan * 0.68, uHalfSpan, length(rel));
      anchor = vec3(worldXZ.x, max(aAnchor.y, cameraPosition.y + 115.0), worldXZ.y);
      wrapWeight = wrapFade * uWorldEnabled * uWorldIntensity;
    }

    vec3 toCam = cameraPosition - anchor;
    float toCamLen = max(length(toCam), 0.001);
    vec3 viewDir = toCam / toCamLen;

    float dAlign = abs(dot(rayDir, viewDir));
    vec3 fallbackAxis = abs(rayDir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 rawRight = dAlign > 0.99 ? cross(rayDir, fallbackAxis) : cross(rayDir, viewDir);
    vec3 right = normalize(rawRight);

    float width = mix(aWidth * 0.58, aWidth * 1.48, aAlong);
    vec3 centerPos = anchor + rayDir * (aAlong * aLength);
    vec3 worldPos = centerPos + right * (aSide * width);

    float barrelFade = 1.0 - smoothstep(0.58, 0.95, dAlign);
    float camDistFade = smoothstep(4.0, 18.0, length(cameraPosition - centerPos));

    vUv = vec2(aSide * 0.5 + 0.5, aAlong);
    vOpacity = aOpacity * wrapWeight * barrelFade * camDistFade;
    vSeed = aSeed;
    vIsWrapped = aIsWrapped;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(worldPos, 1.0);
  }
`;

const BODY_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uBeamWeight;
  uniform float uGoldSaturation;
  uniform float uIsNight;
  uniform float uSunsetMix;
  uniform vec3 uBodyColorTop;
  uniform vec3 uBodyColorMid;
  uniform vec3 uBodyColorBot;
  uniform vec3 uSunsetDeep;

  varying vec2 vUv;
  varying float vOpacity;
  varying float vSeed;
  varying float vIsWrapped;

  void main() {
    float xCentered = abs(vUv.x * 2.0 - 1.0);
    float edge = pow(max(0.0, 1.0 - xCentered), 1.65);

    // 3–5 scrolling streaks inside each shaft (0.65x slower at night)
    float streakCount = 3.0 + mod(floor(vSeed * 7.3), 3.0);
    float scrollSpeed = mix(0.085, 0.085 * 0.65, uIsNight);
    float slowT = uTime * scrollSpeed + vSeed * 6.28318;
    float waveA = 0.5 + 0.5 * sin(vUv.x * streakCount * 6.28318 + slowT + vUv.y * 0.45);
    float waveB = 0.5 + 0.5 * sin(vUv.x * (streakCount + 2.0) * 6.28318 - slowT * 0.72 + vSeed * 11.4);
    float streaks = mix(0.42, 1.0, pow(waveA, 1.45) * 0.72 + pow(waveB, 1.8) * 0.42);

    float vFade = smoothstep(0.0, 0.22, vUv.y) * (1.0 - smoothstep(0.42, 1.0, vUv.y));

    vec3 grad = mix(uBodyColorTop, uBodyColorMid, smoothstep(0.05, 0.55, vUv.y));
    grad = mix(grad, uBodyColorBot, smoothstep(0.45, 0.96, vUv.y));
    // Deepen sun shafts warmer at sunset; leave moon presets pure
    grad = mix(grad, uSunsetDeep, uSunsetMix * 0.45 * (1.0 - uIsNight));

    float sat = mix(uGoldSaturation, 1.08, uIsNight);
    float luma = dot(grad, vec3(0.2126, 0.7152, 0.0722));
    vec3 finalColor = max(vec3(0.0), mix(vec3(luma), grad, sat));

    // World-wrap wide cloud-break beams read slightly softer than Hero shafts
    float wrapSoft = mix(1.0, 0.76, vIsWrapped);
    float alpha = vOpacity * wrapSoft * edge * streaks * vFade * uBeamWeight;
    if (alpha <= 0.002) discard;

    gl_FragColor = vec4(finalColor, clamp(alpha, 0.0, 0.62));
  }
`;

const CORE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uBeamWeight;
  uniform float uGoldSaturation;
  uniform float uIsNight;
  uniform vec3 uCoreColor;

  varying vec2 vUv;
  varying float vOpacity;
  varying float vSeed;
  varying float vIsWrapped;

  void main() {
    float xCentered = abs(vUv.x * 2.0 - 1.0);
    float edge = pow(max(0.0, 1.0 - xCentered), 2.15);

    float streakCount = 3.0 + mod(floor(vSeed * 5.7), 3.0);
    float scrollSpeed = mix(0.09, 0.09 * 0.65, uIsNight);
    float slowT = uTime * scrollSpeed + vSeed * 5.1;
    float sA = 0.5 + 0.5 * sin(vUv.x * streakCount * 6.28318 + slowT);
    float sB = 0.5 + 0.5 * sin(vUv.x * (streakCount + 1.0) * 6.28318 - slowT * 0.65 + vSeed * 9.0);
    float streaks = 0.35 + 0.65 * pow(max(sA * 0.68 + sB * 0.42, 0.0), 1.6);

    float vFade = smoothstep(0.0, 0.22, vUv.y) * (1.0 - smoothstep(0.42, 1.0, vUv.y));
    float wrapSoft = mix(1.0, 0.68, vIsWrapped);
    float strength = vOpacity * wrapSoft * edge * streaks * vFade * uBeamWeight;
    if (strength <= 0.002) discard;

    // Keep day core amber low-blue; preserve pure cool hue for moon core
    vec3 dayCore = vec3(
      uCoreColor.r,
      uCoreColor.g * mix(1.08, 0.92, clamp(uGoldSaturation - 0.5, 0.0, 1.0)),
      uCoreColor.b * max(0.25, 1.4 - uGoldSaturation * 0.5)
    );
    vec3 col = mix(dayCore, uCoreColor, uIsNight);
    gl_FragColor = vec4(col * strength, strength);
  }
`;

const POOL_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aOrigin;
  attribute vec2 aLocal;
  attribute float aGroundY;
  attribute vec2 aSize;
  attribute float aOpacity;
  attribute float aSeed;

  uniform vec3 uBeamDir;

  varying vec2 vLocal;
  varying float vOpacity;
  varying float vSeed;

  void main() {
    vec3 rayDir = normalize(uBeamDir);
    float denom = rayDir.y < -0.14 ? rayDir.y : -0.14;
    float t = clamp((aGroundY - aOrigin.y) / denom, 0.0, 128.0);
    vec3 hitPos = aOrigin + rayDir * t;

    vec2 hDir = rayDir.xz;
    float hLen = length(hDir);
    vec2 fwd = hLen > 0.001 ? (hDir / hLen) : vec2(0.0, 1.0);
    vec2 right = vec2(-fwd.y, fwd.x);

    float stretch = clamp(1.0 / max(0.32, abs(rayDir.y)), 1.15, 2.35);
    vec2 offset = right * (aLocal.x * aSize.x) + fwd * (aLocal.y * aSize.y * stretch);

    vec3 worldPos = vec3(hitPos.x + offset.x, aGroundY + 0.05, hitPos.z + offset.y);
    vLocal = aLocal;
    vOpacity = aOpacity;
    vSeed = aSeed;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(worldPos, 1.0);
  }
`;

const POOL_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uBeamWeight;
  uniform float uIsNight;
  uniform vec3 uPoolColor;

  varying vec2 vLocal;
  varying float vOpacity;
  varying float vSeed;

  void main() {
    float r = length(vLocal);
    if (r >= 1.0) discard;

    float radial = pow(1.0 - r, 1.85);
    float speed = mix(0.35, 0.22, uIsNight);
    float dapple = 0.72 + 0.28 * sin(vLocal.x * 5.2 + uTime * speed + vSeed * 6.0) * cos(vLocal.y * 4.6 - uTime * (speed * 0.8) + vSeed * 4.0);
    // Slightly softer moonlight ground pool ratio (day 0.14–0.22, night 0.10–0.16)
    float modeMul = mix(1.0, 0.72, uIsNight);
    float alpha = radial * dapple * vOpacity * uBeamWeight * modeMul;
    if (alpha <= 0.002) discard;

    gl_FragColor = vec4(uPoolColor * alpha, alpha);
  }
`;

const DUST_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aBase;
  attribute float aSeed;
  attribute float aSize;

  uniform float uTime;
  uniform float uIsNight;
  uniform float uMoonDustTwinkle;

  varying float vFade;

  void main() {
    vec3 spanXYZ = vec3(70.0, 32.0, 70.0);
    vec3 halfSpan = spanXYZ * 0.5;
    float t = uTime * (0.42 + aSeed * 0.75) + aSeed * 6.28318;
    vec3 drift = vec3(sin(t * 0.55) * 2.6, sin(t * 0.36) * 1.5, cos(t * 0.48) * 2.6);

    vec3 rel = mod(aBase + drift - cameraPosition + halfSpan, spanXYZ) - halfSpan;
    vec3 worldPos = cameraPosition + rel;

    vec4 mvPos = modelViewMatrix * vec4(worldPos, 1.0);
    float dist = max(1.0, length(mvPos.xyz));
    float edgeFade = 1.0 - smoothstep(halfSpan.x * 0.55, halfSpan.x, length(rel.xz));
    float nearFade = smoothstep(2.5, 9.0, dist);

    float dayTwinkle = 0.72 + 0.28 * sin(uTime * 1.4 + aSeed * 9.0);
    float nightTwinkle = 0.55 + 0.45 * sin(uTime * (1.2 + aSeed * 1.8) + aSeed * 12.0);
    float twinkle = mix(dayTwinkle, mix(0.85, nightTwinkle, uMoonDustTwinkle), uIsNight);

    vFade = edgeFade * nearFade * twinkle;
    gl_PointSize = clamp(aSize * (58.0 / dist), 1.4, 4.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const DUST_FRAGMENT_SHADER = /* glsl */ `
  uniform float uDustOpacity;
  uniform float uBeamWeight;
  uniform vec3 uDustColor;

  varying float vFade;

  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    if (d > 1.0) discard;

    float spark = pow(1.0 - d, 2.2);
    float alpha = spark * vFade * uDustOpacity * uBeamWeight;
    if (alpha <= 0.002) discard;

    gl_FragColor = vec4(uDustColor * alpha, alpha);
  }
`;

/**
 * Map-wide Sunbeams & Moonbeams (Hero Shafts + infinite World-Wrap Field + Plaza Ground Pools + Wrapped Dust).
 * Strictly 4 draw calls total (<= 5), ~164 triangles (<= 1500), zero-opacity twilight flip.
 */
export function createSunbeamSystem(scene, options = {}) {
  const rng = createSeededRng(options.seed ?? 2026);
  const group = new THREE.Group();
  group.name = 'golden_volumetric_sunbeams';
  group.userData._skipBatch = true;

  const config = {
    enabled: true,
    intensity: 1.0,
    goldSaturation: 1.18,
    elevationDeg: null,
    azimuthDeg: null,
    ambientCoolness: 1.0,
    dustOpacity: 0.72,
    worldFieldEnabled: true,
    worldSpan: 360.0,
    worldIntensity: 1.0,
    moonEnabled: true,
    moonIntensity: 0.85,
    moonPreset: 'silver-blue',
    moonElevationDeg: null,
    moonAzimuthDeg: null,
    moonDustTwinkle: true,
  };

  const COL_DIR_WARM = new THREE.Color('#ffcb69');
  const COL_DIR_SUNSET = new THREE.Color('#ff8f24');
  const COL_HEMI_COOL_SKY = new THREE.Color('#7aa4d6');
  const COL_HEMI_COOL_GROUND = new THREE.Color('#4b5a73');

  const _sunDir = new THREE.Vector3(0.42, 0.44, -0.79).normalize();
  const _moonDir = new THREE.Vector3(-0.32, 0.53, 0.78).normalize();
  const _beamDir = new THREE.Vector3(-0.42, -0.44, 0.79).normalize();

  let lockedMode = 'day'; // 'day' | 'twilight-gap' | 'night'
  let lastSunElevDeg = 26.0;
  let lastActiveOpacity = 0.0;
  let lastMoonOpacity = 0.0;

  // -------------------------------------------------------------------------
  // 1. Build 12 Hero Shafts + 34 Infinite World-Wrap Field Shafts = 46 Body
  // -------------------------------------------------------------------------
  const bodyShafts = [];
  const coreShafts = [];
  const groundPools = [];
  let heroBeamCount = 0;
  let wrappedWorldBeamCount = 0;

  const pushHeroShaft = (lx, y, lz, length, width, opacity, addCore = true, addPool = false, groundY = tier1Y) => {
    const wp = cityLocalToWorld(lx, lz);
    const seed = rng();
    heroBeamCount++;
    bodyShafts.push({
      x: wp.x,
      y,
      z: wp.z,
      length,
      width,
      opacity,
      seed,
      isWrapped: false,
    });
    if (addCore) {
      coreShafts.push({
        x: wp.x,
        y,
        z: wp.z,
        length: length * 0.94,
        width: width * 0.44,
        opacity: clamp(opacity * 1.15, 0.22, 0.38),
        seed: seed + 0.37,
        isWrapped: false,
      });
    }
    if (addPool) {
      groundPools.push({
        x: wp.x,
        y,
        z: wp.z,
        groundY,
        radiusX: width * 1.15,
        radiusZ: width * 0.95,
        opacity: 0.14 + rng() * 0.08,
        seed,
      });
    }
  };

  // 5 Hero shafts radiating through World Tree canopy gaps
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2 + 0.25;
    const rad = i % 2 === 0 ? 24 + rng() * 14 : 46 + rng() * 20;
    pushHeroShaft(
      PLAZA_CENTER.lx + Math.cos(ang) * rad,
      50 + rng() * 14,
      PLAZA_CENTER.lz + Math.sin(ang) * rad,
      110 + rng() * 28,
      11.0 + rng() * 5.0,
      0.24 + rng() * 0.09,
      true,
      true,
      tier1Y
    );
  }
  // 3 Hero shafts along Main Boulevard (flat inner-city ground pools!)
  pushHeroShaft(-16, 48, 56, 102, 12.2, 0.25, true, true, tier1Y);
  pushHeroShaft(20, 50, 106, 106, 12.8, 0.26, true, true, tier1Y);
  pushHeroShaft(-14, 52, 156, 112, 13.0, 0.24, true, true, tier1Y);

  // 1 Hero shaft framing Cathedral spires
  pushHeroShaft(CATHEDRAL_LOCAL.lx, cathedralY + 78, CATHEDRAL_LOCAL.lz + 22, 165, 17.5, 0.29, true, false, cathedralY);

  // 3 Hero shafts framing the 3 Windmills
  for (let i = 0; i < WINDMILLS.length; i++) {
    const wm = WINDMILLS[i];
    pushHeroShaft(wm.lx + (i === 2 ? -8 : 10), tier2Y + 48, wm.lz - 10, 122, 13.0, 0.25, true, false, tier2Y);
  }

  // Additional 4 flat plaza/boulevard ground pools for 12 total pools (strictly in flat inner city!)
  const extraPoolLocals = [
    { lx: 18, lz: -18, y: 52, r: 14 },
    { lx: -24, lz: 18, y: 50, r: 13 },
    { lx: 8, lz: 82, y: 48, r: 12.5 },
    { lx: -8, lz: 132, y: 50, r: 12.5 },
  ];
  for (const ep of extraPoolLocals) {
    const wp = cityLocalToWorld(ep.lx, ep.lz);
    groundPools.push({
      x: wp.x,
      y: ep.y,
      z: wp.z,
      groundY: tier1Y,
      radiusX: ep.r,
      radiusZ: ep.r * 0.85,
      opacity: 0.14 + rng() * 0.08,
      seed: rng(),
    });
  }

  // 34 Infinite World-Wrap Field shafts (broad cloud-break / moonlight shafts covering whole map)
  const wrapCount = 34;
  const baseSpan = config.worldSpan;
  for (let i = 0; i < wrapCount; i++) {
    const bx = rng() * baseSpan;
    const bz = rng() * baseSpan;
    const y = 145.0 + rng() * 65.0; // 145m - 210m safe above outer mountains
    const len = 220.0 + rng() * 60.0; // 220m - 280m
    const w = 15.5 + rng() * 11.5;
    const op = 0.18 + rng() * 0.11;
    const seed = rng();
    wrappedWorldBeamCount++;
    bodyShafts.push({
      x: bx,
      y,
      z: bz,
      length: len,
      width: w,
      opacity: op,
      seed,
      isWrapped: true,
    });
    if (i < 12) {
      coreShafts.push({
        x: bx,
        y,
        z: bz,
        length: len * 0.94,
        width: w * 0.42,
        opacity: clamp(op * 1.15, 0.20, 0.34),
        seed: seed + 0.51,
        isWrapped: true,
      });
    }
  }

  const bodyGeo = buildRibbonShaftGeometry(bodyShafts);
  const coreGeo = buildRibbonShaftGeometry(coreShafts);
  const poolGeo = buildGroundPoolGeometry(groundPools);
  const dustGeo = buildWrappedDustGeometry(200, rng);

  // Shared reactive uniforms
  const uBeamDir = { value: _beamDir.clone() };
  const uTime = { value: 0.0 };
  const uBeamWeight = { value: 1.0 };
  const uGoldSaturation = { value: config.goldSaturation };
  const uIsNight = { value: 0.0 };
  const uSunsetMix = { value: 0.0 };
  const uSpan = { value: config.worldSpan };
  const uHalfSpan = { value: config.worldSpan * 0.5 };
  const uWorldEnabled = { value: config.worldFieldEnabled ? 1.0 : 0.0 };
  const uWorldIntensity = { value: config.worldIntensity };
  const uDustOpacity = { value: config.dustOpacity };
  const uMoonDustTwinkle = { value: config.moonDustTwinkle ? 1.0 : 0.0 };

  const uBodyColorTop = { value: DAY_PALETTE.bodyTop.clone() };
  const uBodyColorMid = { value: DAY_PALETTE.bodyMid.clone() };
  const uBodyColorBot = { value: DAY_PALETTE.bodyBot.clone() };
  const uSunsetDeep = { value: DAY_PALETTE.sunsetDeep.clone() };
  const uCoreColor = { value: DAY_PALETTE.core.clone() };
  const uPoolColor = { value: DAY_PALETTE.pool.clone() };
  const uDustColor = { value: DAY_PALETTE.dust.clone() };

  const bodyMat = new THREE.ShaderMaterial({
    name: 'sunbeams_body_normal_mat',
    uniforms: {
      uBeamDir,
      uTime,
      uBeamWeight,
      uGoldSaturation,
      uIsNight,
      uSunsetMix,
      uSpan,
      uHalfSpan,
      uWorldEnabled,
      uWorldIntensity,
      uBodyColorTop,
      uBodyColorMid,
      uBodyColorBot,
      uSunsetDeep,
    },
    vertexShader: RIBBON_VERTEX_SHADER,
    fragmentShader: BODY_FRAGMENT_SHADER,
    transparent: true,
    blending: THREE.NormalBlending,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    fog: false,
  });

  const coreMat = new THREE.ShaderMaterial({
    name: 'sunbeams_core_additive_mat',
    uniforms: {
      uBeamDir,
      uTime,
      uBeamWeight,
      uGoldSaturation,
      uIsNight,
      uSpan,
      uHalfSpan,
      uWorldEnabled,
      uWorldIntensity,
      uCoreColor,
    },
    vertexShader: RIBBON_VERTEX_SHADER,
    fragmentShader: CORE_FRAGMENT_SHADER,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    fog: false,
  });

  const poolMat = new THREE.ShaderMaterial({
    name: 'sunbeams_ground_pool_mat',
    uniforms: {
      uBeamDir,
      uTime,
      uBeamWeight,
      uIsNight,
      uPoolColor,
    },
    vertexShader: POOL_VERTEX_SHADER,
    fragmentShader: POOL_FRAGMENT_SHADER,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.DoubleSide,
    fog: false,
  });

  const dustMat = new THREE.ShaderMaterial({
    name: 'sunbeams_dust_motes_mat',
    uniforms: {
      uTime,
      uIsNight,
      uMoonDustTwinkle,
      uDustOpacity,
      uBeamWeight,
      uDustColor,
    },
    vertexShader: DUST_VERTEX_SHADER,
    fragmentShader: DUST_FRAGMENT_SHADER,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    fog: false,
  });

  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.name = 'sunbeams_body_normal';
  bodyMesh.frustumCulled = false;
  bodyMesh.renderOrder = 4;
  bodyMesh.userData._skipBatch = true;

  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.name = 'sunbeams_core_additive';
  coreMesh.frustumCulled = false;
  coreMesh.renderOrder = 5;
  coreMesh.userData._skipBatch = true;

  const poolMesh = new THREE.Mesh(poolGeo, poolMat);
  poolMesh.name = 'sunbeams_ground_pools';
  poolMesh.frustumCulled = false;
  poolMesh.renderOrder = 2;
  poolMesh.userData._skipBatch = true;

  const dustPoints = new THREE.Points(dustGeo, dustMat);
  dustPoints.name = 'sunbeams_dust_motes';
  dustPoints.frustumCulled = false;
  dustPoints.renderOrder = 6;
  dustPoints.userData._skipBatch = true;

  group.add(poolMesh);
  group.add(bodyMesh);
  group.add(coreMesh);
  group.add(dustPoints);

  if (scene) scene.add(group);

  const totalTriangles =
    countGeoTriangles(bodyGeo) +
    countGeoTriangles(coreGeo) +
    countGeoTriangles(poolGeo);

  function applyPaletteForMode(mode) {
    if (mode === 'night') {
      const mp = MOON_PRESETS[config.moonPreset] || MOON_PRESETS['silver-blue'];
      uBodyColorTop.value.copy(mp.bodyTop);
      uBodyColorMid.value.copy(mp.bodyMid);
      uBodyColorBot.value.copy(mp.bodyBot);
      uCoreColor.value.copy(mp.core);
      uPoolColor.value.copy(mp.pool);
      uDustColor.value.copy(mp.dust);
    } else {
      uBodyColorTop.value.copy(DAY_PALETTE.bodyTop);
      uBodyColorMid.value.copy(DAY_PALETTE.bodyMid);
      uBodyColorBot.value.copy(DAY_PALETTE.bodyBot);
      uCoreColor.value.copy(DAY_PALETTE.core);
      uPoolColor.value.copy(DAY_PALETTE.pool);
      uDustColor.value.copy(DAY_PALETTE.dust);
    }
  }

  function resolveSunAndMoonDirs(skyState, dayFactor) {
    const rawSun = skyState?.sunDir || _sunDir;
    const sunAngles = dirToDeg(rawSun);

    // Resolve sunDir (biased into crisp 26°–34° band during day/golden when not manually overridden)
    if (config.elevationDeg !== null || config.azimuthDeg !== null) {
      const el = config.elevationDeg !== null ? config.elevationDeg : sunAngles.elevDeg;
      const az = config.azimuthDeg !== null ? config.azimuthDeg : sunAngles.azimDeg;
      degToDir(el, az, _sunDir);
    } else {
      _sunDir.copy(rawSun).normalize();
      if (dayFactor > 0.35) {
        const horizLen = Math.hypot(_sunDir.x, _sunDir.z);
        const targetSin = clamp(_sunDir.y, Math.sin(THREE.MathUtils.degToRad(26)), Math.sin(THREE.MathUtils.degToRad(34)));
        const targetCos = Math.sqrt(Math.max(0.01, 1.0 - targetSin * targetSin));
        if (horizLen > 0.001) {
          const s = targetCos / horizLen;
          _sunDir.set(_sunDir.x * s, targetSin, _sunDir.z * s).normalize();
        }
      }
    }

    // Resolve moonDir: use skyState.moonDir if provided, otherwise fallback azimuth = sunAz + 165°, elev = 32°
    if (skyState?.moonDir) {
      _moonDir.copy(skyState.moonDir).normalize();
    } else {
      const resolvedSunAngles = dirToDeg(_sunDir);
      const fallbackAz = resolvedSunAngles.azimDeg + 165.0;
      const fallbackEl = 32.0;
      degToDir(
        config.moonElevationDeg !== null ? config.moonElevationDeg : fallbackEl,
        config.moonAzimuthDeg !== null ? config.moonAzimuthDeg : fallbackAz,
        _moonDir
      );
    }
  }

  function applyWarmCoolContrast(atmosphere, skyState, dayFactor) {
    if (!atmosphere) return;
    const coolWeight = clamp(config.ambientCoolness, 0, 1.5);
    const isNight = skyState?.presetId === 'night' || dayFactor <= 0.08;
    if (isNight || coolWeight <= 0.001) return;

    const isSunset = skyState?.presetId === 'golden' || skyState?.presetId === 'sunset';
    if (atmosphere.sunLight) {
      atmosphere.sunLight.color.lerp(
        isSunset ? COL_DIR_SUNSET : COL_DIR_WARM,
        clamp(coolWeight * (isSunset ? 0.65 : 0.52), 0, 0.85)
      );
    }
    if (atmosphere.hemiLight) {
      const hemiMix = clamp(coolWeight * (dayFactor > 0.35 ? 0.55 : 0.35), 0, 0.85);
      atmosphere.hemiLight.color.lerp(COL_HEMI_COOL_SKY, hemiMix);
      atmosphere.hemiLight.groundColor.lerp(COL_HEMI_COOL_GROUND, hemiMix);
    }
  }

  function update(elapsedTime, skyState) {
    const nightAmount = clamp(Number(skyState?.nightAmount ?? 0), 0, 1);
    const dayFactor = Number.isFinite(Number(skyState?.dayFactor))
      ? clamp(Number(skyState.dayFactor), 0, 1)
      : clamp(1.0 - nightAmount, 0, 1);

    resolveSunAndMoonDirs(skyState, dayFactor);
    lastSunElevDeg = dirToDeg(_sunDir).elevDeg;

    // Guaranteed zero-opacity twilight gap between dayFactor 0.24..0.28 so uBeamDir never sweeps!
    const rawSunWeight = smoothstep(0.02, 0.22, _sunDir.y) * smoothstep(0.28, 0.50, dayFactor);
    const rawMoonWeight = config.moonEnabled
      ? smoothstep(0.02, 0.22, _moonDir.y) * smoothstep(0.24, 0.06, dayFactor) * config.moonIntensity
      : 0.0;

    let targetMode = 'twilight-gap';
    let targetWeight = 0.0;
    if (rawSunWeight > 0.005) {
      targetMode = 'day';
      targetWeight = rawSunWeight * config.intensity;
    } else if (rawMoonWeight > 0.005) {
      targetMode = 'night';
      targetWeight = rawMoonWeight * config.intensity;
    }

    // Flip uBeamDir ONLY across zero opacity (never rotate beams while visible!)
    if (targetMode !== lockedMode) {
      if (targetMode === 'twilight-gap' || lockedMode === 'twilight-gap' || lastActiveOpacity <= 0.005) {
        lockedMode = targetMode;
      } else {
        // One-step zero-opacity flip when jumping straight day <-> night
        lockedMode = targetMode;
        targetWeight = Math.min(targetWeight, 0.0);
        lastActiveOpacity = 0.0;
      }
    }

    if (lockedMode === 'night') {
      _beamDir.copy(_moonDir).negate().normalize();
      uIsNight.value = 1.0;
      applyPaletteForMode('night');
      lastMoonOpacity = clamp(targetWeight * 0.20, 0, 0.35); // representative normal-layer moon opacity
    } else if (lockedMode === 'day') {
      _beamDir.copy(_sunDir).negate().normalize();
      uIsNight.value = 0.0;
      applyPaletteForMode('day');
      lastMoonOpacity = 0.0;
    } else {
      targetWeight = 0.0;
      lastMoonOpacity = 0.0;
    }

    lastActiveOpacity = targetWeight;
    const isSunset = skyState?.presetId === 'golden' || skyState?.presetId === 'sunset';
    const sunsetMix = isSunset ? 1.0 : clamp((0.62 - dayFactor) * 1.4, 0, 1);

    group.visible = config.enabled && targetWeight > 0.005;
    uBeamDir.value.copy(_beamDir);
    uTime.value = elapsedTime;
    uBeamWeight.value = targetWeight;
    uGoldSaturation.value = config.goldSaturation;
    uSunsetMix.value = sunsetMix;
    uSpan.value = config.worldSpan;
    uHalfSpan.value = config.worldSpan * 0.5;
    uWorldEnabled.value = config.worldFieldEnabled ? 1.0 : 0.0;
    uWorldIntensity.value = config.worldIntensity;
    uDustOpacity.value = config.dustOpacity;
    uMoonDustTwinkle.value = config.moonDustTwinkle ? 1.0 : 0.0;

    return {
      sunDir: _sunDir,
      moonDir: _moonDir,
      beamDir: _beamDir,
      dayFactor,
      elevDeg: lastSunElevDeg,
      activeMode: lockedMode,
      active: group.visible,
    };
  }

  function setConfig(partial = {}) {
    if (!partial || typeof partial !== 'object') return getConfig();
    if (partial.enabled !== undefined) config.enabled = Boolean(partial.enabled);
    if (Number.isFinite(Number(partial.intensity))) config.intensity = clamp(Number(partial.intensity), 0, 3.0);
    if (Number.isFinite(Number(partial.goldSaturation))) config.goldSaturation = clamp(Number(partial.goldSaturation), 0, 2.5);
    if (partial.elevationDeg === null) config.elevationDeg = null;
    else if (Number.isFinite(Number(partial.elevationDeg))) config.elevationDeg = clamp(Number(partial.elevationDeg), 4, 82);
    if (partial.azimuthDeg === null) config.azimuthDeg = null;
    else if (Number.isFinite(Number(partial.azimuthDeg))) config.azimuthDeg = Number(partial.azimuthDeg);
    if (Number.isFinite(Number(partial.ambientCoolness))) config.ambientCoolness = clamp(Number(partial.ambientCoolness), 0, 1.5);
    if (Number.isFinite(Number(partial.dustOpacity))) config.dustOpacity = clamp(Number(partial.dustOpacity), 0, 2.0);
    if (partial.worldFieldEnabled !== undefined) config.worldFieldEnabled = Boolean(partial.worldFieldEnabled);
    if (Number.isFinite(Number(partial.worldSpan))) config.worldSpan = clamp(Number(partial.worldSpan), 120, 900);
    if (Number.isFinite(Number(partial.worldIntensity))) config.worldIntensity = clamp(Number(partial.worldIntensity), 0, 2.5);
    if (partial.moonEnabled !== undefined) config.moonEnabled = Boolean(partial.moonEnabled);
    if (Number.isFinite(Number(partial.moonIntensity))) config.moonIntensity = clamp(Number(partial.moonIntensity), 0, 2.5);
    if (typeof partial.moonPreset === 'string' && MOON_PRESETS[partial.moonPreset]) config.moonPreset = partial.moonPreset;
    if (partial.moonElevationDeg === null) config.moonElevationDeg = null;
    else if (Number.isFinite(Number(partial.moonElevationDeg))) config.moonElevationDeg = clamp(Number(partial.moonElevationDeg), 4, 82);
    if (partial.moonAzimuthDeg === null) config.moonAzimuthDeg = null;
    else if (Number.isFinite(Number(partial.moonAzimuthDeg))) config.moonAzimuthDeg = Number(partial.moonAzimuthDeg);
    if (partial.moonDustTwinkle !== undefined) config.moonDustTwinkle = Boolean(partial.moonDustTwinkle);
    applyPaletteForMode(lockedMode);
    return getConfig();
  }

  function getConfig() {
    return { ...config };
  }

  function getAuditInfo({ renderer = null, fps = 0 } = {}) {
    const shaderCompileErrors = renderer ? checkRendererProgramErrors(renderer) : 0;
    const report = {
      heroBeamCount,
      wrappedWorldBeamCount,
      groundPoolCount: groundPools.length,
      beamCountNormal: bodyShafts.length,
      beamCountAdditive: coreShafts.length,
      activeMode: lockedMode,
      moonActive: lockedMode === 'night' && group.visible,
      moonPreset: config.moonPreset,
      moonOpacity: Number(lastMoonOpacity.toFixed(3)),
      sunElevationDeg: Number(lastSunElevDeg.toFixed(1)),
      moonDir: {
        x: Number(_moonDir.x.toFixed(3)),
        y: Number(_moonDir.y.toFixed(3)),
        z: Number(_moonDir.z.toFixed(3)),
      },
      drawCallsAdded: group.visible ? 4 : 0,
      totalTriangles,
      shaderCompileErrors,
      fps,
    };
    if (typeof console !== 'undefined' && typeof console.table === 'function') {
      console.table([report]);
    }
    return report;
  }

  function dispose() {
    if (group.parent) group.parent.remove(group);
    bodyGeo.dispose();
    coreGeo.dispose();
    poolGeo.dispose();
    dustGeo.dispose();
    bodyMat.dispose();
    coreMat.dispose();
    poolMat.dispose();
    dustMat.dispose();
  }

  return {
    group,
    update,
    applyWarmCoolContrast,
    setConfig,
    getConfig,
    getSunDir: () => _sunDir,
    getMoonDir: () => _moonDir,
    isEnabled: () => config.enabled,
    getAuditInfo,
    dispose,
  };
}
