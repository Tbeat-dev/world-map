import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  SEA_LEVEL,
  getIslands,
  getMainRiverCenterX,
  getRiverInfo,
  getTerrainHeight,
  getTerrainNormal,
  getWestRiverCenterZ,
  isNearBridge,
} from './terrain.js';
import { WORLD_POIS, POI_TYPES } from './worldData.js';
import {
  BRIDGE_LOCAL,
  CITY_WORLD_CENTER,
  cityLocalToWorld,
  worldToCityLocal,
} from './cityLayout.js';
import { createPixelTextureSet, type PixelTextureSet } from './pixelTextureFactory.ts';

export type QualityPresetId = 'high' | 'medium' | 'low';

export interface QualityPresetConfig {
  id: QualityPresetId;
  label: string;
  pixelRatioCap: number;
  shadowUpdatesPerSec: number;
  shadowsDynamic: boolean;
  duckweedCount: number;
  fishCount: number;
  rockCount: number;
  mossTuftCount: number;
  mushroomCount: number;
  lamppostCount: number;
  tentCount: number;
  campfireCount: number;
  nearRadius: number;
  midRadius: number;
  farCullRadius: number;
  blurStrength: number;
}

export const QUALITY_PRESETS: Record<QualityPresetId, QualityPresetConfig> = {
  high: {
    id: 'high',
    label: 'High',
    pixelRatioCap: 1.25,
    shadowUpdatesPerSec: 12,
    shadowsDynamic: true,
    duckweedCount: 1600,
    fishCount: 160,
    rockCount: 680,
    mossTuftCount: 920,
    mushroomCount: 380,
    lamppostCount: 56,
    tentCount: 32,
    campfireCount: 14,
    nearRadius: 260,
    midRadius: 520,
    farCullRadius: 1200,
    blurStrength: 0.30,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    pixelRatioCap: 1.0,
    shadowUpdatesPerSec: 10,
    shadowsDynamic: true,
    duckweedCount: 960,
    fishCount: 96,
    rockCount: 400,
    mossTuftCount: 540,
    mushroomCount: 220,
    lamppostCount: 36,
    tentCount: 20,
    campfireCount: 9,
    nearRadius: 180,
    midRadius: 380,
    farCullRadius: 820,
    blurStrength: 0.22,
  },
  low: {
    id: 'low',
    label: 'Low 60FPS',
    pixelRatioCap: 1.0,
    shadowUpdatesPerSec: 0,
    shadowsDynamic: false,
    duckweedCount: 520,
    fishCount: 56,
    rockCount: 220,
    mossTuftCount: 300,
    mushroomCount: 128,
    lamppostCount: 20,
    tentCount: 12,
    campfireCount: 6,
    nearRadius: 110,
    midRadius: 240,
    farCullRadius: 540,
    blurStrength: 0.0,
  },
};

export interface RiverCampSystem {
  group: THREE.Group;
  lampPositions: Array<{ x: number; y: number; z: number; ry?: number; scale?: number }>;
  legacyLampsRemoved: number;
  setQualityPreset: (presetId: QualityPresetId) => void;
  syncDayNight: (state: { emissiveBoost?: number; sunDir?: THREE.Vector3; fogColor?: THREE.Color; fogDensity?: number }) => void;
  update: (elapsedTime: number, windStrength: number, cameraPos: THREE.Vector3) => void;
  getAuditInfo: () => Record<string, unknown>;
  dispose: () => void;
}

// Pre-allocated zero-GC scratch math objects (NEVER allocate inside update!)
const _tmpVec3 = new THREE.Vector3();
const _tmpVec3B = new THREE.Vector3();
const _tmpNormal = new THREE.Vector3();
const _tmpUp = new THREE.Vector3(0, 1, 0);
const _tmpQuat = new THREE.Quaternion();
const _tmpMat4 = new THREE.Matrix4();
const _tmpColor = new THREE.Color();
const _dummy = new THREE.Object3D();

function createRng(seed: number): () => number {
  let s = (seed | 0) || 1337;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalizeGeo(
  src: THREE.BufferGeometry,
  withColor = false,
  tintHex = 0xffffff
): THREE.BufferGeometry {
  const geo = src.index ? src.toNonIndexed() : src.clone();
  src.dispose();
  if (!geo.getAttribute('normal')) {
    geo.computeVertexNormals();
  }
  const posAttr = geo.getAttribute('position');
  if (!geo.getAttribute('uv')) {
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(posAttr.count * 2), 2));
  }
  if (withColor) {
    const col = new Float32Array(posAttr.count * 3);
    _tmpColor.setHex(tintHex);
    for (let i = 0; i < posAttr.count; i++) {
      col[i * 3] = _tmpColor.r;
      col[i * 3 + 1] = _tmpColor.g;
      col[i * 3 + 2] = _tmpColor.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  } else if (geo.getAttribute('color')) {
    geo.deleteAttribute('color');
  }
  for (const key of Object.keys(geo.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv' && !(withColor && key === 'color')) {
      geo.deleteAttribute(key);
    }
  }
  return geo;
}

function safeMerge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) {
    throw new Error('[RiverCampPropsSystem] mergeGeometries returned null');
  }
  merged.computeBoundingSphere();
  return merged;
}

// -------------------------------------------------------------------------
// Geometry Builders
// -------------------------------------------------------------------------

function buildLamppostFrameGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Stone plinth base
  const plinth = new THREE.CylinderGeometry(0.28, 0.36, 0.55, 6);
  plinth.translate(0, 0.275, 0);
  parts.push(normalizeGeo(plinth, true, 0x8b959b));

  // Beveled timber post
  const post = new THREE.BoxGeometry(0.20, 3.15, 0.20);
  post.translate(0, 2.05, 0);
  parts.push(normalizeGeo(post, true, 0x6f4d35));

  // Iron cross arm
  const arm = new THREE.BoxGeometry(0.95, 0.14, 0.14);
  arm.translate(0.38, 3.45, 0);
  parts.push(normalizeGeo(arm, true, 0x35373d));

  // Diagonal strut brace
  const brace = new THREE.BoxGeometry(0.62, 0.09, 0.09);
  brace.rotateZ(Math.PI * 0.25);
  brace.translate(0.26, 3.22, 0);
  parts.push(normalizeGeo(brace, true, 0x35373d));

  // Lantern iron cap & bottom collar
  const cap = new THREE.ConeGeometry(0.34, 0.28, 4);
  cap.rotateY(Math.PI * 0.25);
  cap.translate(0.76, 3.30, 0);
  parts.push(normalizeGeo(cap, true, 0x2c2f36));

  const bottom = new THREE.BoxGeometry(0.36, 0.08, 0.36);
  bottom.translate(0.76, 2.74, 0);
  parts.push(normalizeGeo(bottom, true, 0x2c2f36));

  // Hanging chain link
  const hook = new THREE.BoxGeometry(0.06, 0.16, 0.06);
  hook.translate(0.76, 3.40, 0);
  parts.push(normalizeGeo(hook, true, 0x2c2f36));

  return safeMerge(parts);
}

function buildLamppostGlassGeometry(): THREE.BufferGeometry {
  const glass = new THREE.BoxGeometry(0.28, 0.40, 0.28);
  glass.translate(0.76, 2.98, 0);
  return normalizeGeo(glass, false);
}

function buildCampfireBaseGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Cobble ring (8 chunky stones)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const stone = new THREE.DodecahedronGeometry(0.24 + (i % 2) * 0.04, 0);
    stone.scale(1.15, 0.72, 0.95);
    stone.rotateY(a);
    stone.translate(Math.cos(a) * 0.82, 0.12, Math.sin(a) * 0.82);
    parts.push(normalizeGeo(stone, true, i % 2 === 0 ? 0x7a838a : 0x5c646a));
  }

  // Charred ash mound
  const ash = new THREE.CylinderGeometry(0.55, 0.72, 0.12, 7);
  ash.translate(0, 0.04, 0);
  parts.push(normalizeGeo(ash, true, 0x38322e));

  // Crossed firewood logs (tepee pile)
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.35;
    const log = new THREE.CylinderGeometry(0.08, 0.11, 1.18, 5);
    log.rotateZ(0.72);
    log.rotateY(a);
    log.translate(Math.cos(a) * 0.16, 0.34, Math.sin(a) * 0.16);
    parts.push(normalizeGeo(log, true, 0x5e3b24));
  }
  return safeMerge(parts);
}

function buildCampfireFlameGeometry(): THREE.BufferGeometry {
  // 2 crossed upright quads (renders 4-frame animated pixel flame cleanly from all angles)
  const p1 = new THREE.PlaneGeometry(1.05, 1.35);
  p1.translate(0, 0.82, 0);
  const p2 = new THREE.PlaneGeometry(1.05, 1.35);
  p2.rotateY(Math.PI * 0.5);
  p2.translate(0, 0.82, 0);
  return safeMerge([normalizeGeo(p1, false), normalizeGeo(p2, false)]);
}

function buildTentGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // A-frame tent body (triangular prism facing +Z)
  const shape = new THREE.Shape();
  shape.moveTo(-1.45, 0);
  shape.lineTo(1.45, 0);
  shape.lineTo(0, 2.05);
  shape.closePath();

  const body = new THREE.ExtrudeGeometry(shape, { depth: 3.1, bevelEnabled: false });
  body.translate(0, 0, -1.55);
  // Keep tent fabric tinted white so instanceColor controls tent dye (crimson/indigo/moss/ochre)
  parts.push(normalizeGeo(body, true, 0xffffff));

  // Ridge pole & A-frame wooden supports
  const ridge = new THREE.CylinderGeometry(0.07, 0.07, 3.65, 5);
  ridge.rotateX(Math.PI * 0.5);
  ridge.translate(0, 2.06, 0);
  parts.push(normalizeGeo(ridge, true, 0x5c3c24));

  for (const sz of [-1.58, 1.58]) {
    for (const sx of [-1, 1]) {
      const pole = new THREE.CylinderGeometry(0.05, 0.06, 2.45, 5);
      pole.rotateZ(sx * 0.58);
      pole.translate(sx * 0.72, 1.0, sz);
      parts.push(normalizeGeo(pole, true, 0x6b472c));
    }
  }

  // Guy ropes & corner ground stakes
  for (const sx of [-1, 1]) {
    for (const sz of [-1.25, 1.25]) {
      const stake = new THREE.CylinderGeometry(0.035, 0.045, 0.42, 4);
      stake.rotateZ(sx * -0.25);
      stake.translate(sx * 2.05, 0.14, sz);
      parts.push(normalizeGeo(stake, true, 0x4b311e));

      const rope = new THREE.CylinderGeometry(0.018, 0.018, 1.02, 4);
      rope.rotateZ(sx * 0.92);
      rope.translate(sx * 1.62, 0.56, sz);
      parts.push(normalizeGeo(rope, true, 0xcabca2));
    }
  }
  return safeMerge(parts);
}

/**
 * Pack 3 distinct stepped-bevel IcosahedronGeometry rock variants into ONE single BufferGeometry
 * with vertex attribute `aVariant` so ALL 3 shapes render in 1 single InstancedMesh draw call!
 */
function buildTripleRockVariantGeometry(): THREE.BufferGeometry {
  const variantGeos: THREE.BufferGeometry[] = [];
  for (let v = 0; v < 3; v++) {
    const base = new THREE.IcosahedronGeometry(1.0, 1);
    const nonIdx = base.index ? base.toNonIndexed() : base.clone();
    base.dispose();
    const pos = nonIdx.getAttribute('position');
    const sx = v === 0 ? 1.18 : v === 1 ? 0.95 : 1.42;
    const sy = v === 0 ? 0.78 : v === 1 ? 1.12 : 0.56;
    const sz = v === 0 ? 1.02 : v === 1 ? 0.88 : 1.10;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      // Quantized stepped bevel deformation for chunky pixel-art boulder facets
      const stepN =
        Math.sin(x * 3.1 + v * 2.4) * Math.cos(z * 2.7 - v * 1.5) * 0.18 +
        Math.sin(y * 4.2 + v) * 0.09;
      const quant = Math.round((1.0 + stepN) * 6.0) / 6.0;
      x *= sx * quant;
      y *= sy * quant;
      z *= sz * quant;
      if (y < -0.15) y = -0.15 + (y + 0.15) * 0.35; // flat ground seating
      pos.setXYZ(i, x, y, z);
    }
    nonIdx.computeVertexNormals();
    const norm = normalizeGeo(nonIdx, false);
    const varAttr = new Float32Array(norm.getAttribute('position').count);
    varAttr.fill(v);
    norm.setAttribute('aVariant', new THREE.BufferAttribute(varAttr, 1));
    variantGeos.push(norm);
  }
  const merged = mergeGeometries(variantGeos, false);
  for (const g of variantGeos) g.dispose();
  if (!merged) {
    throw new Error('[RiverCampPropsSystem] failed to merge 3 rock variants');
  }
  merged.computeBoundingSphere();
  return merged;
}

function buildCrossedCutoutQuad(width: number, height: number, yOffset: number): THREE.BufferGeometry {
  const p1 = new THREE.PlaneGeometry(width, height);
  p1.translate(0, yOffset, 0);
  const p2 = new THREE.PlaneGeometry(width, height);
  p2.rotateY(Math.PI * 0.5);
  p2.translate(0, yOffset, 0);
  return safeMerge([normalizeGeo(p1, false), normalizeGeo(p2, false)]);
}

/**
 * Giant Clustered Mushroom (3-5 varied caps & stems merged into ONE single BufferGeometry!).
 * Uses vertexColors to keep stems pale cream while instanceColor tints caps into crimson/brown/jade.
 */
function buildGiantMushroomClusterGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const specs = [
    { x: 0.0, z: 0.0, h: 1.95, r: 0.92, tiltX: 0.06, tiltZ: -0.05 },
    { x: 0.72, z: 0.34, h: 1.32, r: 0.64, tiltX: 0.16, tiltZ: 0.18 },
    { x: -0.62, z: 0.42, h: 1.05, r: 0.52, tiltX: -0.14, tiltZ: 0.22 },
    { x: -0.32, z: -0.64, h: 1.48, r: 0.70, tiltX: -0.18, tiltZ: -0.12 },
    { x: 0.44, z: -0.52, h: 0.88, r: 0.44, tiltX: 0.12, tiltZ: -0.24 },
  ];

  for (const s of specs) {
    // Tapered stem (slightly tinted cream; neutral RGB keeps instanceColor mild)
    const stem = new THREE.CylinderGeometry(s.r * 0.18, s.r * 0.28, s.h, 6);
    stem.translate(0, s.h * 0.5, 0);
    stem.rotateX(s.tiltX);
    stem.rotateZ(s.tiltZ);
    stem.translate(s.x, 0, s.z);
    parts.push(normalizeGeo(stem, true, 0xf4ead8));

    // Rounded toadstool cap (flared bevel dome)
    const cap = new THREE.ConeGeometry(s.r, s.r * 0.72, 7, 1);
    cap.translate(0, s.h + s.r * 0.22, 0);
    cap.rotateX(s.tiltX);
    cap.rotateZ(s.tiltZ);
    cap.translate(s.x, 0, s.z);
    parts.push(normalizeGeo(cap, true, 0xffffff));

    // Cap underside ring skirt
    const rim = new THREE.CylinderGeometry(s.r * 0.94, s.r * 0.42, s.r * 0.16, 7);
    rim.translate(0, s.h - s.r * 0.10, 0);
    rim.rotateX(s.tiltX);
    rim.rotateZ(s.tiltZ);
    rim.translate(s.x, 0, s.z);
    parts.push(normalizeGeo(rim, true, 0xe8d9c0));
  }
  return safeMerge(parts);
}

/**
 * Low-poly pixel fish card geometry aligned along +X (head at +X, tail at -X)
 * subdivided along X so the GPU vertex shader bends the tail fluidly!
 */
function buildSwimmingFishGeometry(): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(1.15, 0.56, 4, 1);
  // Slight dorsal arch & horizontal plane orientation so fish read from both oblique and top views
  const vertical = normalizeGeo(geo.clone(), false);
  const cross = geo.clone();
  cross.rotateX(Math.PI * 0.5);
  const horizontal = normalizeGeo(cross, false);
  geo.dispose();
  return safeMerge([vertical, horizontal]);
}

// -------------------------------------------------------------------------
// Placement Generation (Driven by Terrain Rivers & WORLD_POIS Camps!)
// -------------------------------------------------------------------------

interface PlacementPoint {
  x: number;
  y: number;
  z: number;
  rot: number;
  scale: number;
  flowX?: number;
  flowZ?: number;
  variant?: number;
  colorHex?: number;
}

type WaterZoneId =
  | 'ciderLake'
  | 'mainRiver'
  | 'westRiver'
  | 'ponds'
  | 'coast'
  | 'islands';

const ZONE_ORDER: WaterZoneId[] = [
  'ciderLake',
  'mainRiver',
  'westRiver',
  'ponds',
  'coast',
  'islands',
];

function isOnMondstadtBridge(x: number, z: number, pad = 7): boolean {
  const l = worldToCityLocal(x, z);
  return (
    Math.abs(l.lx - BRIDGE_LOCAL.lx) < BRIDGE_LOCAL.width * 0.5 + pad &&
    l.lz >= BRIDGE_LOCAL.zStart - 12 &&
    l.lz <= BRIDGE_LOCAL.zEnd + 16
  );
}

function isInsideMondstadtCity(x: number, z: number): boolean {
  const l = worldToCityLocal(x, z);
  return Math.abs(l.lx) < 172 && l.lz > -255 && l.lz < 194;
}

function makeZoneBuckets<T>(): Record<WaterZoneId, T[]> {
  return {
    ciderLake: [],
    mainRiver: [],
    westRiver: [],
    ponds: [],
    coast: [],
    islands: [],
  };
}

/**
 * Round-robin interleave items from every water zone so even Medium and Low
 * presets populate ALL water areas across the entire continent instead of
 * slicing only the first zone!
 */
function interleaveZones<T>(
  buckets: Record<WaterZoneId, T[]>,
  maxCount: number,
  priorityPrefix: T[] = []
): T[] {
  const out: T[] = [];
  for (let i = 0; i < priorityPrefix.length && out.length < maxCount; i++) {
    out.push(priorityPrefix[i]);
  }
  const cursors: Record<WaterZoneId, number> = {
    ciderLake: 0,
    mainRiver: 0,
    westRiver: 0,
    ponds: 0,
    coast: 0,
    islands: 0,
  };
  let added = true;
  while (added && out.length < maxCount) {
    added = false;
    for (let zi = 0; zi < ZONE_ORDER.length && out.length < maxCount; zi++) {
      const z = ZONE_ORDER[zi];
      const arr = buckets[z];
      const idx = cursors[z];
      if (idx < arr.length) {
        out.push(arr[idx]);
        cursors[z] = idx + 1;
        added = true;
      }
    }
  }
  return out;
}

function generateEcosystemData(seed: number) {
  const rng = createRng((seed ^ 0x5f3759df) | 0);
  const tmpN = new THREE.Vector3();

  const rockPalette = [0x8b9296, 0x747e82, 0x6f8564, 0x979384, 0x637268];
  const mushroomPalette = [0xc93b32, 0x8f5b3a, 0x3ed6b4, 0xb8493c, 0x56e0c2];
  const tentPalette = [0xb84c3e, 0x3b6c8c, 0x4b7f4f, 0xc7923a, 0xd8cdb8];

  const rockBuckets = makeZoneBuckets<PlacementPoint>();
  const mossBuckets = makeZoneBuckets<PlacementPoint>();
  const mushBuckets = makeZoneBuckets<PlacementPoint>();
  const duckBuckets = makeZoneBuckets<PlacementPoint>();
  const fishBuckets = makeZoneBuckets<PlacementPoint>();

  const heroRocks: PlacementPoint[] = [];
  const heroMoss: PlacementPoint[] = [];
  const heroMush: PlacementPoint[] = [];

  const isClearLand = (x: number, z: number, minH = SEA_LEVEL + 0.05, maxH = 22.0, minNormalY = 0.44): boolean => {
    if (isInsideMondstadtCity(x, z)) return false;
    if (isOnMondstadtBridge(x, z, 8)) return false;
    if (isNearBridge(x, z, 9, seed)) return false;
    const h = getTerrainHeight(x, z, seed);
    if (h < minH || h > maxH) return false;
    getTerrainNormal(x, z, tmpN, seed);
    return tmpN.y >= minNormalY;
  };

  const pushShoreCluster = (
    zone: WaterZoneId,
    x: number,
    z: number,
    scaleMul: number,
    mushChance: number,
    mossPerRock: number,
    outRocks: PlacementPoint[],
    outMoss: PlacementPoint[],
    outMush: PlacementPoint[],
    seedIdx: number
  ) => {
    const y = getTerrainHeight(x, z, seed);
    if (y < SEA_LEVEL - 0.5 || y > 22.0) return;
    if (isInsideMondstadtBridgeSafe(x, z, seed)) return;

    outRocks.push({
      x,
      y: y - 0.16,
      z,
      rot: rng() * Math.PI * 2,
      scale: (0.95 + rng() * 1.15) * scaleMul,
      variant: seedIdx % 3,
      colorHex: rockPalette[seedIdx % rockPalette.length],
    });

    for (let mk = 0; mk < mossPerRock; mk++) {
      const mAng = rng() * Math.PI * 2;
      const mx = x + Math.cos(mAng) * (1.2 + rng() * 2.4);
      const mz = z + Math.sin(mAng) * (1.2 + rng() * 2.4);
      if (isClearLand(mx, mz, SEA_LEVEL + 0.03, 20.0, 0.42)) {
        const my = getTerrainHeight(mx, mz, seed);
        outMoss.push({
          x: mx,
          y: my,
          z: mz,
          rot: rng() * Math.PI * 2,
          scale: (1.08 + rng() * 0.78) * Math.min(1.25, scaleMul),
        });
      }
    }

    if (rng() < mushChance) {
      for (let mt = 0; mt < 3; mt++) {
        const gAng = rng() * Math.PI * 2;
        const gx = x + Math.cos(gAng) * (2.0 + rng() * 4.2);
        const gz = z + Math.sin(gAng) * (2.0 + rng() * 4.2);
        if (isClearLand(gx, gz, SEA_LEVEL + 0.08, 20.0, 0.44)) {
          const gy = getTerrainHeight(gx, gz, seed);
          outMush.push({
            x: gx,
            y: gy - 0.05,
            z: gz,
            rot: rng() * Math.PI * 2,
            scale: (1.18 + rng() * 0.95) * scaleMul,
            colorHex: mushroomPalette[(seedIdx + mt) % mushroomPalette.length],
          });
          break;
        }
      }
    }
  };

  function isInsideMondstadtBridgeSafe(x: number, z: number, s: number): boolean {
    return isInsideMondstadtCity(x, z) || isOnMondstadtBridge(x, z, 7) || isNearBridge(x, z, 8, s);
  }

  const pushDuckweedPatch = (
    zone: WaterZoneId,
    cx: number,
    cz: number,
    count: number,
    radius: number,
    fx: number,
    fz: number,
    minDepth = 0.35
  ) => {
    for (let k = 0; k < count; k++) {
      const ang = rng() * Math.PI * 2;
      const rad = Math.pow(rng(), 0.72) * radius;
      const dx = cx + Math.cos(ang) * rad;
      const dz = cz + Math.sin(ang) * rad;
      if (isOnMondstadtBridge(dx, dz, 4) || isNearBridge(dx, dz, 4, seed)) continue;
      if (getTerrainHeight(dx, dz, seed) > SEA_LEVEL - minDepth) continue;
      duckBuckets[zone].push({
        x: dx,
        y: SEA_LEVEL + 0.14,
        z: dz,
        rot: rng() * Math.PI * 2,
        scale: 0.95 + rng() * 0.90,
        flowX: fx,
        flowZ: fz,
      });
    }
  };

  const pushFishSchool = (
    zone: WaterZoneId,
    cx: number,
    cz: number,
    count: number,
    radius: number,
    fx: number,
    fz: number
  ) => {
    let placed = 0;
    for (let tries = 0; tries < count * 4 && placed < count; tries++) {
      const ang = rng() * Math.PI * 2;
      const rad = rng() * radius;
      const fxPos = cx + Math.cos(ang) * rad;
      const fzPos = cz + Math.sin(ang) * rad;
      if (isOnMondstadtBridge(fxPos, fzPos, 5)) continue;
      if (getTerrainHeight(fxPos, fzPos, seed) > SEA_LEVEL - 0.55) continue;
      fishBuckets[zone].push({
        x: fxPos,
        y: SEA_LEVEL + 0.24 + rng() * 0.18,
        z: fzPos,
        rot: Math.atan2(-fz, fx),
        scale: 1.40 + rng() * 0.75,
        flowX: fx,
        flowZ: fz,
      });
      placed++;
    }
  };

  // =======================================================================
  // 1. HERO Cider Lake & SE Bridge Landing (priority prefix, always visible on spawn)
  // =======================================================================
  const heroShoreLocal: Array<[number, number]> = [
    [-26, 405], [-38, 402], [-56, 406], [-68, 412], [-34, 438], [-62, 436],
    [28, 406], [42, 402], [60, 408], [74, 414], [36, 442], [66, 438],
    [-22, 456], [24, 458], [-82, 424], [84, 426],
  ];
  for (let i = 0; i < heroShoreLocal.length; i++) {
    const [lx, lz] = heroShoreLocal[i];
    const w = cityLocalToWorld(lx, lz);
    pushShoreCluster('ciderLake', w.x, w.z, 1.28, 1.0, 2, heroRocks, heroMoss, heroMush, i);
  }

  // =======================================================================
  // 2. CIDER LAKE 360° (all around Mondstadt moat, outer shores + open water!)
  // =======================================================================
  const lakeRays = 72;
  for (let i = 0; i < lakeRays; i++) {
    const ang = (i / lakeRays) * Math.PI * 2;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    let prevH = getTerrainHeight(CITY_WORLD_CENTER.x + dx * 165, CITY_WORLD_CENTER.z + dz * 165, seed);
    let foundOuterShore = false;
    const waterSamples: Array<{ x: number; z: number }> = [];

    for (let r = 179; r <= 620; r += 14) {
      const x = CITY_WORLD_CENTER.x + dx * r;
      const z = CITY_WORLD_CENTER.z + dz * r;
      const h = getTerrainHeight(x, z, seed);
      if (h < SEA_LEVEL - 0.55 && !isOnMondstadtBridge(x, z, 6)) {
        waterSamples.push({ x, z });
      }
      if (!foundOuterShore && prevH < SEA_LEVEL && h >= SEA_LEVEL) {
        foundOuterShore = true;
        if (!isInsideMondstadtCity(x, z) && !isOnMondstadtBridge(x, z, 9)) {
          // Place mossy rock, moss tufts & mushroom cluster on outer lake bank
          pushShoreCluster(
            'ciderLake',
            x + dx * 2.2,
            z + dz * 2.2,
            1.08,
            0.78,
            2,
            rockBuckets.ciderLake,
            mossBuckets.ciderLake,
            mushBuckets.ciderLake,
            i * 3
          );
          // Slightly inland second ring for lush lakeside depth
          if (i % 2 === 0) {
            const ix = x + dx * (6.5 + rng() * 5.0);
            const iz = z + dz * (6.5 + rng() * 5.0);
            if (isClearLand(ix, iz, SEA_LEVEL + 0.15, 14.0, 0.58)) {
              const iy = getTerrainHeight(ix, iz, seed);
              mossBuckets.ciderLake.push({
                x: ix,
                y: iy,
                z: iz,
                rot: rng() * Math.PI * 2,
                scale: 1.05 + rng() * 0.72,
              });
              if (i % 4 === 0) {
                mushBuckets.ciderLake.push({
                  x: ix + (rng() - 0.5) * 2.5,
                  y: iy - 0.05,
                  z: iz + (rng() - 0.5) * 2.5,
                  rot: rng() * Math.PI * 2,
                  scale: 1.2 + rng() * 0.85,
                  colorHex: mushroomPalette[i % mushroomPalette.length],
                });
              }
            }
          }
        }
        // Floating duckweed ring hugging the outer lake shoreline
        const wx = x - dx * (12 + rng() * 14);
        const wz = z - dz * (12 + rng() * 14);
        pushDuckweedPatch('ciderLake', wx, wz, 7, 13.5, -dz, dx, 0.35);
      }
      prevH = h;
    }

    if (waterSamples.length > 0 && i % 3 === 0) {
      const mid = waterSamples[Math.floor(waterSamples.length * 0.5)];
      pushDuckweedPatch('ciderLake', mid.x, mid.z, 5, 12.0, -dz, dx, 0.45);
    }
    if (waterSamples.length > 0 && i % 6 === 0) {
      const ws = waterSamples[Math.min(waterSamples.length - 1, Math.floor(waterSamples.length * 0.65))];
      pushFishSchool('ciderLake', ws.x, ws.z, 4, 15.0, -dz, dx);
    }
  }

  // Extra dense hero duckweed patches right in view beside SE bridge
  const lakePatchLocals: Array<[number, number]> = [
    [-34, 248], [-58, 268], [-82, 294], [-48, 326], [-66, 376], [-28, 355],
    [32, 248], [62, 272], [88, 302], [52, 330], [72, 374], [30, 358],
  ];
  for (let i = 0; i < lakePatchLocals.length; i++) {
    const [lx, lz] = lakePatchLocals[i];
    const c = cityLocalToWorld(lx, lz);
    pushDuckweedPatch('ciderLake', c.x, c.z, 9, 14.0, 0.45, -0.45, 0.35);
  }

  // =======================================================================
  // 3. MAIN EASTERN RIVER — FULL LENGTH (z = -560 .. +1040, incl. Estuary Delta!)
  // =======================================================================
  let mainStepIdx = 0;
  for (let z = -560; z <= 1040; z += 24) {
    const rcx = getMainRiverCenterX(z, seed);
    const rcx2 = getMainRiverCenterX(z + 8, seed);
    const tdx = rcx2 - rcx;
    const tlen = Math.hypot(tdx, 8) || 1;
    const fx = tdx / tlen;
    const fz = 8 / tlen;
    const nx = -fz;
    const nz = fx;
    const estuaryExtra = z > 520 ? ((z - 520) / 500) * 26.0 : 0;
    const bankOffsetBase = 16.5 + estuaryExtra;

    for (let side = -1; side <= 1; side += 2) {
      let placedBank = false;
      for (let off = bankOffsetBase - 4; off <= bankOffsetBase + 32; off += 4) {
        const bx = rcx + nx * side * off;
        const bz = z + nz * side * off;
        const h = getTerrainHeight(bx, bz, seed);
        if (h >= SEA_LEVEL + 0.05) {
          pushShoreCluster(
            'mainRiver',
            bx,
            bz,
            1.05,
            0.88,
            2,
            rockBuckets.mainRiver,
            mossBuckets.mainRiver,
            mushBuckets.mainRiver,
            mainStepIdx++
          );
          placedBank = true;
          break;
        }
      }
      if (!placedBank && z < 820) {
        const bx = rcx + nx * side * (bankOffsetBase + 6);
        const bz = z + nz * side * (bankOffsetBase + 6);
        if (isClearLand(bx, bz, SEA_LEVEL + 0.03, 20.0, 0.42)) {
          pushShoreCluster(
            'mainRiver',
            bx,
            bz,
            1.02,
            0.82,
            2,
            rockBuckets.mainRiver,
            mossBuckets.mainRiver,
            mushBuckets.mainRiver,
            mainStepIdx++
          );
        }
      }
    }

    // Floating duckweed mats & schooling fish down the ENTIRE river channel & delta!
    const dwX = rcx + (rng() - 0.5) * (10 + estuaryExtra * 0.5);
    pushDuckweedPatch('mainRiver', dwX, z, z > 520 ? 11 : 8, 10.5 + estuaryExtra * 0.3, fx, fz, 0.32);

    if (mainStepIdx % 8 === 0 || (z >= -480 && z <= 920 && Math.abs((z + 560) % 120) < 24)) {
      pushFishSchool('mainRiver', rcx, z, 4, 10.0 + estuaryExtra * 0.25, fx, fz);
    }
  }

  // =======================================================================
  // 4. WEST WETLAND RIVER — FULL LENGTH (x = -1220 .. -440)
  // =======================================================================
  let westStepIdx = 0;
  for (let x = -1220; x <= -440; x += 22) {
    const rcz = getWestRiverCenterZ(x, seed);
    const rcz2 = getWestRiverCenterZ(x + 8, seed);
    const tdz = rcz2 - rcz;
    const tlen = Math.hypot(8, tdz) || 1;
    const fx = -8 / tlen;
    const fz = -tdz / tlen;
    const nx = -fz;
    const nz = fx;

    for (let side = -1; side <= 1; side += 2) {
      for (let off = 10; off <= 44; off += 4) {
        const bx = x + nx * side * off;
        const bz = rcz + nz * side * off;
        const h = getTerrainHeight(bx, bz, seed);
        if (h >= SEA_LEVEL + 0.05) {
          pushShoreCluster(
            'westRiver',
            bx,
            bz,
            1.08,
            0.92,
            2,
            rockBuckets.westRiver,
            mossBuckets.westRiver,
            mushBuckets.westRiver,
            westStepIdx++
          );
          break;
        }
      }
    }

    const dwZ = rcz + (rng() - 0.5) * 9;
    pushDuckweedPatch('westRiver', x, dwZ, 8, 9.5, fx, fz, 0.32);

    if (Math.abs((x + 1220) % 110) < 22) {
      pushFishSchool('westRiver', x, rcz, 4, 10.0, fx, fz);
    }
  }

  // =======================================================================
  // 5. PONDS — Northern Highland Spring Pond & West Wetland Scenic Pond
  // =======================================================================
  const springX = getMainRiverCenterX(-580, seed);
  const ponds: Array<{ cx: number; cz: number; rx: number; rz: number; rays: number; dwPatches: number }> = [
    { cx: -760, cz: 95, rx: 98, rz: 74, rays: 36, dwPatches: 14 }, // West Wetland Pond
    { cx: springX, cz: -585, rx: 42, rz: 40, rays: 24, dwPatches: 8 }, // Northern Highland Spring Pond
  ];
  for (let pi = 0; pi < ponds.length; pi++) {
    const p = ponds[pi];
    for (let i = 0; i < p.rays; i++) {
      const ang = (i / p.rays) * Math.PI * 2;
      const dx = Math.cos(ang);
      const dz = Math.sin(ang);
      let prevH = getTerrainHeight(p.cx + dx * p.rx * 0.45, p.cz + dz * p.rz * 0.45, seed);
      for (let t = 0.52; t <= 1.38; t += 0.08) {
        const bx = p.cx + dx * p.rx * t;
        const bz = p.cz + dz * p.rz * t;
        const h = getTerrainHeight(bx, bz, seed);
        if (prevH < SEA_LEVEL && h >= SEA_LEVEL) {
          pushShoreCluster(
            'ponds',
            bx + dx * 2.0,
            bz + dz * 2.0,
            pi === 0 ? 1.15 : 1.05,
            0.84,
            2,
            rockBuckets.ponds,
            mossBuckets.ponds,
            mushBuckets.ponds,
            pi * 100 + i
          );
          break;
        }
        prevH = h;
      }
    }
    for (let d = 0; d < p.dwPatches; d++) {
      const ang = (d / p.dwPatches) * Math.PI * 2 + rng() * 0.3;
      const frac = 0.25 + rng() * 0.55;
      pushDuckweedPatch(
        'ponds',
        p.cx + Math.cos(ang) * p.rx * frac,
        p.cz + Math.sin(ang) * p.rz * frac,
        9,
        11.0,
        -Math.sin(ang),
        Math.cos(ang),
        0.35
      );
    }
    pushFishSchool('ponds', p.cx, p.cz, pi === 0 ? 18 : 10, p.rx * 0.52, 0.7, 0.7);
  }

  // =======================================================================
  // 6. MAINLAND COASTLINE 360° (beaches, coves & South Bay!)
  // =======================================================================
  const coastRays = 144;
  for (let i = 0; i < coastRays; i++) {
    const ang = (i / coastRays) * Math.PI * 2;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    let prevH = getTerrainHeight(dx * 650, dz * 650, seed);
    for (let r = 666; r <= 1360; r += 16) {
      const x = dx * r;
      const z = dz * r;
      const h = getTerrainHeight(x, z, seed);
      if (prevH >= SEA_LEVEL && h < SEA_LEVEL) {
        // Walk slightly inland to locate solid damp shore (handles shallow & steep beaches)
        for (let back = 4; back <= 28; back += 6) {
          const landX = dx * (r - back);
          const landZ = dz * (r - back);
          if (isClearLand(landX, landZ, SEA_LEVEL + 0.04, 20.0, 0.42)) {
            pushShoreCluster(
              'coast',
              landX,
              landZ,
              1.18,
              0.78,
              2,
              rockBuckets.coast,
              mossBuckets.coast,
              mushBuckets.coast,
              i * 5
            );
            break;
          }
        }
        // Coastal shallow kelp/duckweed mats in gentle bays & coves
        const seaX = dx * (r + 16);
        const seaZ = dz * (r + 16);
        const seaH = getTerrainHeight(seaX, seaZ, seed);
        if (seaH < SEA_LEVEL - 0.35 && seaH > SEA_LEVEL - 9.5) {
          pushDuckweedPatch('coast', seaX, seaZ, 7, 15.0, -dz, dx, 0.35);
          if (i % 4 === 0) {
            pushFishSchool('coast', seaX + dx * 8, seaZ + dz * 8, 4, 18.0, -dz, dx);
          }
        }
        break;
      }
      prevH = h;
    }
  }

  // =======================================================================
  // 7. OFFSHORE ISLANDS (all 3 outer islands!)
  // =======================================================================
  const islands = getIslands(seed);
  for (let ii = 0; ii < islands.length; ii++) {
    const isl = islands[ii];
    const rays = 36;
    for (let i = 0; i < rays; i++) {
      const ang = (i / rays) * Math.PI * 2;
      const dx = Math.cos(ang);
      const dz = Math.sin(ang);
      let prevH = getTerrainHeight(isl.x + dx * 16, isl.z + dz * 16, seed);
      for (let r = 24; r <= isl.r * 1.45; r += 8) {
        const x = isl.x + dx * r;
        const z = isl.z + dz * r;
        const h = getTerrainHeight(x, z, seed);
        if (prevH >= SEA_LEVEL && h < SEA_LEVEL) {
          for (let back = 4; back <= 24; back += 5) {
            const lx = isl.x + dx * (r - back);
            const lz = isl.z + dz * (r - back);
            if (getTerrainHeight(lx, lz, seed) >= SEA_LEVEL + 0.05) {
              pushShoreCluster(
                'islands',
                lx,
                lz,
                1.14,
                0.85,
                2,
                rockBuckets.islands,
                mossBuckets.islands,
                mushBuckets.islands,
                ii * 50 + i
              );
              break;
            }
          }
          const sx = isl.x + dx * (r + 14);
          const sz = isl.z + dz * (r + 14);
          if (i % 2 === 0) {
            pushDuckweedPatch('islands', sx, sz, 7, 13.0, -dz, dx, 0.35);
          }
          if (i % 6 === 0) {
            pushFishSchool('islands', sx + dx * 8, sz + dz * 8, 4, 15.0, -dz, dx);
          }
          break;
        }
        prevH = h;
      }
    }
  }

  // =======================================================================
  // 8. CAMPS, TENTS & TRAIL LAMPPOSTS (Lakefront, Rivers, Ponds, Coast & Island!)
  // =======================================================================
  const campCenters: Array<{ x: number; z: number; riverside: boolean }> = [];
  const heroLeft = cityLocalToWorld(-48, 424);
  const heroRight = cityLocalToWorld(52, 428);
  const lakeNW = cityLocalToWorld(-265, -245);
  const lakeNE = cityLocalToWorld(265, -230);
  campCenters.push({ x: heroLeft.x, z: heroLeft.z, riverside: true });
  campCenters.push({ x: heroRight.x, z: heroRight.z, riverside: true });
  campCenters.push({ x: lakeNW.x, z: lakeNW.z, riverside: true });
  campCenters.push({ x: lakeNE.x, z: lakeNE.z, riverside: true });

  for (const poi of WORLD_POIS) {
    if (poi.type === POI_TYPES.CAMP) {
      campCenters.push({ x: poi.x, z: poi.z, riverside: false });
    }
  }
  const riverCampZ = [-460, -220, 45, 295, 560];
  for (const cz of riverCampZ) {
    const rcx = getMainRiverCenterX(cz, seed);
    const side = cz === 45 || cz === 560 ? -1 : 1;
    campCenters.push({ x: rcx + side * 36, z: cz, riverside: true });
  }
  // West Wetland Pond & River camp + Northern Spring Pond camp + South Bay Beach + Island camp
  campCenters.push({ x: -715, z: getWestRiverCenterZ(-715, seed) - 38, riverside: true });
  campCenters.push({ x: -1020, z: getWestRiverCenterZ(-1020, seed) + 34, riverside: true });
  campCenters.push({ x: springX + 46, z: -575, riverside: true });
  campCenters.push({ x: 165, z: 760, riverside: true }); // South Bay shoreline camp
  if (islands.length > 0) {
    campCenters.push({ x: islands[0].x - 28, z: islands[0].z + 18, riverside: true });
  }

  const campfires: PlacementPoint[] = [];
  const tents: PlacementPoint[] = [];
  const lampposts: PlacementPoint[] = [];

  for (let ci = 0; ci < campCenters.length && campfires.length < QUALITY_PRESETS.high.campfireCount; ci++) {
    const c = campCenters[ci];
    if (isInsideMondstadtCity(c.x, c.z) || isOnMondstadtBridge(c.x, c.z, 12)) continue;
    const gy = getTerrainHeight(c.x, c.z, seed);
    if (gy < SEA_LEVEL + 0.65) continue;

    campfires.push({
      x: c.x,
      y: gy,
      z: c.z,
      rot: rng() * Math.PI * 2,
      scale: 0.95 + rng() * 0.25,
    });

    const tCount = ci < 2 ? 3 : 2;
    for (let ti = 0; ti < tCount && tents.length < QUALITY_PRESETS.high.tentCount; ti++) {
      const ang = (ti / tCount) * Math.PI * 2 + rng() * 0.7 + ci * 0.8;
      const dist = 6.5 + rng() * 4.0;
      const tx = c.x + Math.cos(ang) * dist;
      const tz = c.z + Math.sin(ang) * dist;
      if (isInsideMondstadtBridgeSafe(tx, tz, seed)) continue;
      const rInfo = getRiverInfo(tx, tz, seed);
      if (rInfo.edgeDist < 4.0) continue;
      const ty = getTerrainHeight(tx, tz, seed);
      if (ty < SEA_LEVEL + 0.65) continue;
      tents.push({
        x: tx,
        y: ty - 0.08,
        z: tz,
        rot: Math.atan2(c.x - tx, c.z - tz),
        scale: 0.92 + rng() * 0.28,
        colorHex: tentPalette[(ci + ti) % tentPalette.length],
      });
    }

    const lCount = 4;
    for (let li = 0; li < lCount && lampposts.length < QUALITY_PRESETS.high.lamppostCount; li++) {
      const ang = (li / lCount) * Math.PI * 2 + 0.4;
      const dist = 10.5 + rng() * 4.2;
      const lx = c.x + Math.cos(ang) * dist;
      const lz = c.z + Math.sin(ang) * dist;
      if (isInsideMondstadtBridgeSafe(lx, lz, seed)) continue;
      const rInfo = getRiverInfo(lx, lz, seed);
      if (rInfo.edgeDist < 2.2) continue;
      const ly = getTerrainHeight(lx, lz, seed);
      if (ly < SEA_LEVEL + 0.5) continue;
      lampposts.push({
        x: lx,
        y: ly - 0.05,
        z: lz,
        rot: Math.atan2(c.x - lx, c.z - lz) + Math.PI * 0.5,
        scale: 1.0,
      });
    }
  }

  // Interleave every water zone evenly so High, Medium, AND Low cover ALL water bodies!
  const rocks = interleaveZones(rockBuckets, QUALITY_PRESETS.high.rockCount, heroRocks);
  const mossTufts = interleaveZones(mossBuckets, QUALITY_PRESETS.high.mossTuftCount, heroMoss);
  const mushrooms = interleaveZones(mushBuckets, QUALITY_PRESETS.high.mushroomCount, heroMush);
  const duckweed = interleaveZones(duckBuckets, QUALITY_PRESETS.high.duckweedCount);
  const fish = interleaveZones(fishBuckets, QUALITY_PRESETS.high.fishCount);

  const zoneCounts = {
    ciderLake: {
      rocks: heroRocks.length + rockBuckets.ciderLake.length,
      moss: heroMoss.length + mossBuckets.ciderLake.length,
      mushrooms: heroMush.length + mushBuckets.ciderLake.length,
      duckweed: duckBuckets.ciderLake.length,
      fish: fishBuckets.ciderLake.length,
    },
    mainRiver: {
      rocks: rockBuckets.mainRiver.length,
      moss: mossBuckets.mainRiver.length,
      mushrooms: mushBuckets.mainRiver.length,
      duckweed: duckBuckets.mainRiver.length,
      fish: fishBuckets.mainRiver.length,
    },
    westRiver: {
      rocks: rockBuckets.westRiver.length,
      moss: mossBuckets.westRiver.length,
      mushrooms: mushBuckets.westRiver.length,
      duckweed: duckBuckets.westRiver.length,
      fish: fishBuckets.westRiver.length,
    },
    ponds: {
      rocks: rockBuckets.ponds.length,
      moss: mossBuckets.ponds.length,
      mushrooms: mushBuckets.ponds.length,
      duckweed: duckBuckets.ponds.length,
      fish: fishBuckets.ponds.length,
    },
    coast: {
      rocks: rockBuckets.coast.length,
      moss: mossBuckets.coast.length,
      mushrooms: mushBuckets.coast.length,
      duckweed: duckBuckets.coast.length,
      fish: fishBuckets.coast.length,
    },
    islands: {
      rocks: rockBuckets.islands.length,
      moss: mossBuckets.islands.length,
      mushrooms: mushBuckets.islands.length,
      duckweed: duckBuckets.islands.length,
      fish: fishBuckets.islands.length,
    },
  };

  return { campfires, tents, lampposts, rocks, mossTufts, mushrooms, duckweed, fish, zoneCounts };
}

// -------------------------------------------------------------------------
// Main System Factory
// -------------------------------------------------------------------------

export function createRiverCampPropsSystem(
  seed = 4207,
  initialPreset: QualityPresetId = 'high',
  deferLanterns = false
): RiverCampSystem {
  const group = new THREE.Group();
  group.name = 'river_camp_ecosystem';

  const tex: PixelTextureSet = createPixelTextureSet();
  const data = generateEcosystemData(seed);
  const disposables: Array<{ dispose: () => void }> = [tex];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  // Shared GPU time & wind uniforms (updated ONCE per frame — zero loops!)
  const uTime = { value: 0.0 };
  const uWind = { value: 1.0 };
  const uEmissiveBoost = { value: 1.0 };
  const uSeaLevel = { value: SEA_LEVEL };

  // -----------------------------------------------------------------------
  // 1. LAMPPOSTS (1 post IM + 1 glowing glass IM + 1 additive halo + 1 ground glow decal)
  // -----------------------------------------------------------------------
  const lampPostGeo = trackGeo(buildLamppostFrameGeometry());
  const lampPostMat = trackMat(new THREE.MeshLambertMaterial({
    map: tex.stone,
    vertexColors: true,
  }));
  const lampPostIM = new THREE.InstancedMesh(lampPostGeo, lampPostMat, Math.max(1, data.lampposts.length));
  lampPostIM.name = 'river_lamppost_posts';
  lampPostIM.castShadow = true;
  lampPostIM.receiveShadow = true;
  lampPostIM.frustumCulled = false;

  const lampGlassGeo = trackGeo(buildLamppostGlassGeometry());
  const lampGlassMat = trackMat(new THREE.MeshBasicMaterial({
    map: tex.lanternGlass,
    color: 0xffdf99,
  }));
  const lampGlassIM = new THREE.InstancedMesh(lampGlassGeo, lampGlassMat, Math.max(1, data.lampposts.length));
  lampGlassIM.name = 'river_lamppost_glass';
  lampGlassIM.frustumCulled = false;

  // Additive halo sprites (no extra PointLights!)
  const haloGeo = trackGeo(new THREE.PlaneGeometry(2.6, 2.6));
  const haloMat = trackMat(new THREE.ShaderMaterial({
    uniforms: {
      tMap: { value: tex.halo },
      uBoost: uEmissiveBoost,
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mvCenter = modelViewMatrix * instanceMatrix * vec4(0.76, 2.98, 0.0, 1.0);
        mvCenter.xy += position.xy;
        gl_Position = projectionMatrix * mvCenter;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tMap;
      uniform float uBoost;
      varying vec2 vUv;
      void main() {
        vec4 s = texture2D(tMap, vUv);
        gl_FragColor = vec4(s.rgb * (0.65 * uBoost), s.a * clamp(0.45 * uBoost, 0.0, 0.95));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }));
  const lampHaloIM = new THREE.InstancedMesh(haloGeo, haloMat, Math.max(1, data.lampposts.length));
  lampHaloIM.name = 'river_lamppost_halos';
  lampHaloIM.frustumCulled = false;

  // Ground warm glow decals
  const gGlowGeo = trackGeo(new THREE.PlaneGeometry(5.6, 5.6));
  gGlowGeo.rotateX(-Math.PI * 0.5);
  const gGlowMat = trackMat(new THREE.MeshBasicMaterial({
    map: tex.groundGlow,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0.45,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  }));
  const lampGlowIM = new THREE.InstancedMesh(gGlowGeo, gGlowMat, Math.max(1, data.lampposts.length));
  lampGlowIM.name = 'river_lamppost_ground_glows';
  lampGlowIM.frustumCulled = false;

  for (let i = 0; i < data.lampposts.length; i++) {
    const p = data.lampposts[i];
    _dummy.position.set(p.x, p.y, p.z);
    _dummy.rotation.set(0, p.rot, 0);
    _dummy.scale.setScalar(p.scale);
    _dummy.updateMatrix();
    lampPostIM.setMatrixAt(i, _dummy.matrix);
    lampGlassIM.setMatrixAt(i, _dummy.matrix);
    lampHaloIM.setMatrixAt(i, _dummy.matrix);

    _dummy.position.set(p.x + Math.cos(p.rot) * 0.76, p.y + 0.14, p.z - Math.sin(p.rot) * 0.76);
    _dummy.rotation.set(0, 0, 0);
    _dummy.updateMatrix();
    lampGlowIM.setMatrixAt(i, _dummy.matrix);
  }
  lampPostIM.instanceMatrix.needsUpdate = true;
  lampGlassIM.instanceMatrix.needsUpdate = true;
  lampHaloIM.instanceMatrix.needsUpdate = true;
  lampGlowIM.instanceMatrix.needsUpdate = true;
  if (deferLanterns) {
    lampPostIM.visible = false;
    lampGlassIM.visible = false;
    lampHaloIM.visible = false;
    lampGlowIM.visible = false;
  } else {
    group.add(lampPostIM, lampGlassIM, lampHaloIM, lampGlowIM);
  }

  // -----------------------------------------------------------------------
  // 2. CAMPFIRES (base ring/logs IM + GPU 4-frame flame IM + GPU ember IM + 1 shared PointLight!)
  // -----------------------------------------------------------------------
  const fireBaseGeo = trackGeo(buildCampfireBaseGeometry());
  const fireBaseMat = trackMat(new THREE.MeshLambertMaterial({
    map: tex.wood,
    vertexColors: true,
  }));
  const fireBaseIM = new THREE.InstancedMesh(fireBaseGeo, fireBaseMat, Math.max(1, data.campfires.length));
  fireBaseIM.name = 'river_campfire_bases';
  fireBaseIM.castShadow = true;
  fireBaseIM.receiveShadow = true;
  fireBaseIM.frustumCulled = false;

  const flameGeo = trackGeo(buildCampfireFlameGeometry());
  const flameMat = trackMat(new THREE.ShaderMaterial({
    uniforms: {
      tFlame: { value: tex.flameSheet },
      uTime,
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying float vPhase;
      void main() {
        vUv = uv;
        vPhase = float(gl_InstanceID) * 1.73;
        vec3 p = position;
        float sway = sin(uTime * 8.0 + vPhase + p.y * 2.4) * 0.08 * smoothstep(0.2, 1.4, p.y);
        p.x += sway;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tFlame;
      uniform float uTime;
      varying vec2 vUv;
      varying float vPhase;
      void main() {
        // 4-frame pixel flame UV step at 8 FPS purely on GPU!
        float frameIdx = mod(floor(uTime * 8.0 + vPhase), 4.0);
        vec2 fUv = vec2((vUv.x + frameIdx) * 0.25, vUv.y);
        vec4 s = texture2D(tFlame, fUv);
        if (s.a < 0.5) discard;
        gl_FragColor = vec4(s.rgb * 1.35, 1.0);
      }
    `,
    side: THREE.DoubleSide,
    transparent: false,
    depthWrite: true,
  }));
  const fireFlameIM = new THREE.InstancedMesh(flameGeo, flameMat, Math.max(1, data.campfires.length));
  fireFlameIM.name = 'river_campfire_flames';
  fireFlameIM.frustumCulled = false;

  // Rising pixel embers (8 per campfire in 1 single InstancedMesh, animated purely on GPU!)
  const embersPerFire = 8;
  const totalEmbers = Math.max(1, data.campfires.length * embersPerFire);
  const emberGeo = trackGeo(new THREE.PlaneGeometry(0.16, 0.16));
  const emberSeedArr = new Float32Array(totalEmbers * 3);
  const emberMat = trackMat(new THREE.ShaderMaterial({
    uniforms: {
      tEmber: { value: tex.ember },
      uTime,
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute vec3 aEmberSeed;
      varying vec2 vUv;
      varying float vFade;
      void main() {
        vUv = uv;
        float life = fract(uTime * (0.45 + aEmberSeed.x * 0.35) + aEmberSeed.y);
        float rise = life * 3.1;
        float ang = aEmberSeed.z * 6.28318 + life * 4.2;
        vec3 offset = vec3(cos(ang) * (0.15 + life * 0.48), 0.7 + rise, sin(ang) * (0.15 + life * 0.48));
        vec4 mvCenter = modelViewMatrix * instanceMatrix * vec4(offset, 1.0);
        mvCenter.xy += position.xy * (1.0 - life * 0.45);
        vFade = smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.65, 1.0, life));
        gl_Position = projectionMatrix * mvCenter;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tEmber;
      varying vec2 vUv;
      varying float vFade;
      void main() {
        vec4 s = texture2D(tEmber, vUv);
        if (s.a * vFade < 0.5) discard;
        gl_FragColor = vec4(s.rgb * 1.4, 1.0);
      }
    `,
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
  }));
  const emberIM = new THREE.InstancedMesh(emberGeo, emberMat, totalEmbers);
  emberIM.name = 'river_campfire_embers';
  emberIM.frustumCulled = false;

  const emberRng = createRng(seed + 771);
  let eIdx = 0;
  for (let i = 0; i < data.campfires.length; i++) {
    const f = data.campfires[i];
    _dummy.position.set(f.x, f.y, f.z);
    _dummy.rotation.set(0, f.rot, 0);
    _dummy.scale.setScalar(f.scale);
    _dummy.updateMatrix();
    fireBaseIM.setMatrixAt(i, _dummy.matrix);
    fireFlameIM.setMatrixAt(i, _dummy.matrix);

    for (let k = 0; k < embersPerFire; k++) {
      emberIM.setMatrixAt(eIdx, _dummy.matrix);
      emberSeedArr[eIdx * 3] = emberRng();
      emberSeedArr[eIdx * 3 + 1] = emberRng();
      emberSeedArr[eIdx * 3 + 2] = emberRng();
      eIdx++;
    }
  }
  emberGeo.setAttribute('aEmberSeed', new THREE.InstancedBufferAttribute(emberSeedArr, 3));
  fireBaseIM.instanceMatrix.needsUpdate = true;
  fireFlameIM.instanceMatrix.needsUpdate = true;
  emberIM.instanceMatrix.needsUpdate = true;

  // Strictly MAX 1 shared flickering PointLight (NO castShadow!) following closest visible campfire
  const campLight = new THREE.PointLight(0xff9b42, 0, 18, 1.8);
  campLight.castShadow = false;
  campLight.name = 'river_campfire_shared_light';
  group.add(fireBaseIM, fireFlameIM, emberIM, campLight);

  // -----------------------------------------------------------------------
  // 3. TENTS (1 merged InstancedMesh + GPU cloth wind ripple in vertex shader)
  // -----------------------------------------------------------------------
  const tentGeo = trackGeo(buildTentGeometry());
  const tentMat = trackMat(new THREE.MeshLambertMaterial({
    map: tex.tentFabric,
    vertexColors: true,
  }));
  tentMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.uniforms.uWind = uWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;')
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        float edgeMask = smoothstep(0.05, 0.35, abs(position.x)) * (1.0 - smoothstep(1.3, 2.0, position.y));
        transformed.x += sin(uTime * 2.8 + position.z * 2.2 + float(gl_InstanceID) * 1.9) * 0.045 * uWind * edgeMask;
        `
      );
  };
  tentMat.customProgramCacheKey = () => 'river-tent-cloth-ripple-v1';

  const tentIM = new THREE.InstancedMesh(tentGeo, tentMat, Math.max(1, data.tents.length));
  tentIM.name = 'river_camp_tents';
  tentIM.castShadow = true;
  tentIM.receiveShadow = true;
  tentIM.frustumCulled = false;

  for (let i = 0; i < data.tents.length; i++) {
    const t = data.tents[i];
    _dummy.position.set(t.x, t.y, t.z);
    _dummy.rotation.set(0, t.rot, 0);
    _dummy.scale.setScalar(t.scale);
    _dummy.updateMatrix();
    tentIM.setMatrixAt(i, _dummy.matrix);
    _tmpColor.setHex(t.colorHex ?? 0xd8cdb8);
    tentIM.setColorAt(i, _tmpColor);
  }
  tentIM.instanceMatrix.needsUpdate = true;
  if (tentIM.instanceColor) tentIM.instanceColor.needsUpdate = true;
  group.add(tentIM);

  // -----------------------------------------------------------------------
  // 4. ROCKS (3 stepped IcosahedronGeometry variants in 1 InstancedMesh + Procedural Pixel Moss!)
  //    + Cutout Moss Tufts (alphaTest: 0.5)
  // -----------------------------------------------------------------------
  const rockGeo = trackGeo(buildTripleRockVariantGeometry());
  const rockVarAttr = new Float32Array(Math.max(1, data.rocks.length));
  const rockMat = trackMat(new THREE.MeshLambertMaterial({
    map: tex.stone,
    color: 0xffffff,
  }));
  rockMat.onBeforeCompile = (shader) => {
    shader.uniforms.uSeaLevel = uSeaLevel;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        attribute float aVariant;
        attribute float aInstVariant;
        varying vec3 vRockWorldPos;
        varying vec3 vRockWorldNormal;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        // Keep ONLY the matching variant (0, 1, or 2) in this single InstancedMesh draw call!
        float vMatch = 1.0 - step(0.4, abs(aVariant - aInstVariant));
        transformed *= vMatch;
        `
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `
        #include <worldpos_vertex>
        vec4 _rwp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        vRockWorldPos = _rwp.xyz;
        vRockWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
        `
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uSeaLevel;
        varying vec3 vRockWorldPos;
        varying vec3 vRockWorldNormal;
        float rHash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.17);
          return fract(p.x * p.y);
        }
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        // Procedural Pixel Moss on upward-facing surfaces (normal.y > 0.55) & near river water level!
        vec3 rn = normalize(vRockWorldNormal);
        float nearWater = 1.0 - smoothstep(uSeaLevel + 0.5, uSeaLevel + 9.0, vRockWorldPos.y);
        float mossPix = rHash21(floor(vRockWorldPos.xz * 2.5));
        float mossTop = smoothstep(0.55, 0.72, rn.y + (mossPix - 0.5) * 0.22);
        float mossAmt = mossTop * (0.48 + 0.48 * nearWater);
        vec3 mossCol = mix(vec3(0.06, 0.16, 0.05), vec3(0.18, 0.38, 0.10), step(0.45, mossPix));
        diffuseColor.rgb = mix(diffuseColor.rgb, mossCol, mossAmt);
        `
      );
  };
  rockMat.customProgramCacheKey = () => 'river-rock-triple-pixel-moss-v1';

  const rockIM = new THREE.InstancedMesh(rockGeo, rockMat, Math.max(1, data.rocks.length));
  rockIM.name = 'river_mossy_rocks';
  rockIM.castShadow = true;
  rockIM.receiveShadow = true;
  rockIM.frustumCulled = false;
  for (let i = 0; i < data.rocks.length; i++) {
    const r = data.rocks[i];
    _dummy.position.set(r.x, r.y, r.z);
    _dummy.rotation.set(0, r.rot, 0);
    _dummy.scale.setScalar(r.scale);
    _dummy.updateMatrix();
    rockIM.setMatrixAt(i, _dummy.matrix);
    _tmpColor.setHex(r.colorHex ?? 0x8b9296);
    rockIM.setColorAt(i, _tmpColor);
    rockVarAttr[i] = r.variant ?? (i % 3);
  }
  rockGeo.setAttribute('aInstVariant', new THREE.InstancedBufferAttribute(rockVarAttr, 1));
  rockIM.instanceMatrix.needsUpdate = true;
  if (rockIM.instanceColor) rockIM.instanceColor.needsUpdate = true;

  // Cutout moss tufts (alphaTest: 0.5, transparent: false)
  const mossTuftGeo = trackGeo(buildCrossedCutoutQuad(1.45, 1.15, 0.52));
  const mossTuftMat = trackMat(new THREE.MeshLambertMaterial({
    map: tex.mossTuft,
    alphaTest: 0.5,
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
  }));
  const mossTuftIM = new THREE.InstancedMesh(mossTuftGeo, mossTuftMat, Math.max(1, data.mossTufts.length));
  mossTuftIM.name = 'river_moss_tufts';
  mossTuftIM.receiveShadow = true;
  mossTuftIM.frustumCulled = false;
  for (let i = 0; i < data.mossTufts.length; i++) {
    const m = data.mossTufts[i];
    getTerrainNormal(m.x, m.z, _tmpNormal, seed);
    _tmpQuat.setFromUnitVectors(_tmpUp, _tmpNormal);
    _dummy.position.set(m.x, m.y, m.z);
    _dummy.quaternion.copy(_tmpQuat);
    _dummy.rotateY(m.rot);
    _dummy.scale.setScalar(m.scale);
    _dummy.updateMatrix();
    mossTuftIM.setMatrixAt(i, _dummy.matrix);
  }
  mossTuftIM.instanceMatrix.needsUpdate = true;
  group.add(rockIM, mossTuftIM);

  // -----------------------------------------------------------------------
  // 5A. DUCKWEED (1 InstancedMesh, 480 large crisp cutout mats drifting & bobbing via GPU!)
  // -----------------------------------------------------------------------
  const dwGeo = trackGeo(new THREE.PlaneGeometry(2.8, 2.8));
  dwGeo.rotateX(-Math.PI * 0.5);
  const dwFlowAttr = new Float32Array(Math.max(1, data.duckweed.length) * 3);
  const dwMat = trackMat(new THREE.ShaderMaterial({
    uniforms: {
      tMap: { value: tex.duckweed },
      uTime,
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute vec3 aFlowData;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        // Pure GPU current drift & wave bobbing (0% CPU cost!)
        float ph = aFlowData.z;
        float drift = sin(uTime * 0.55 + ph) * 2.2;
        vec3 wp = (instanceMatrix * vec4(position, 1.0)).xyz;
        wp.xz += aFlowData.xy * drift;
        wp.y += sin(uTime * 2.1 + wp.x * 0.35 + wp.z * 0.25) * 0.08;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tMap;
      varying vec2 vUv;
      void main() {
        vec4 s = texture2D(tMap, vUv);
        if (s.a < 0.5) discard;
        gl_FragColor = s;
      }
    `,
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  }));
  const duckweedIM = new THREE.InstancedMesh(dwGeo, dwMat, Math.max(1, data.duckweed.length));
  duckweedIM.name = 'river_duckweed';
  duckweedIM.frustumCulled = false;
  for (let i = 0; i < data.duckweed.length; i++) {
    const d = data.duckweed[i];
    _dummy.position.set(d.x, d.y, d.z);
    _dummy.rotation.set(0, d.rot, 0);
    _dummy.scale.setScalar(d.scale);
    _dummy.updateMatrix();
    duckweedIM.setMatrixAt(i, _dummy.matrix);
    dwFlowAttr[i * 3] = d.flowX ?? 0;
    dwFlowAttr[i * 3 + 1] = d.flowZ ?? 1;
    dwFlowAttr[i * 3 + 2] = i * 1.13;
  }
  dwGeo.setAttribute('aFlowData', new THREE.InstancedBufferAttribute(dwFlowAttr, 3));
  duckweedIM.instanceMatrix.needsUpdate = true;
  group.add(duckweedIM);

  // -----------------------------------------------------------------------
  // 5B. GIANT CLUSTERED MUSHROOMS (3-5 merged mushrooms per cluster in 1 InstancedMesh!)
  // -----------------------------------------------------------------------
  const mushGeo = trackGeo(buildGiantMushroomClusterGeometry());
  const mushMat = trackMat(new THREE.MeshLambertMaterial({
    map: tex.mushroomCap,
    vertexColors: true,
    color: 0xffffff,
  }));
  mushMat.onBeforeCompile = (shader) => {
    shader.uniforms.uEmissiveBoost = uEmissiveBoost;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uEmissiveBoost;')
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        #include <emissivemap_fragment>
        // Subtle bioluminescent jade glow on teal mushroom caps at dusk/night!
        float jadeMask = smoothstep(0.18, 0.45, diffuseColor.g - diffuseColor.r) * smoothstep(0.15, 0.40, diffuseColor.b);
        totalEmissiveRadiance += diffuseColor.rgb * jadeMask * 0.65 * clamp(uEmissiveBoost, 0.2, 2.0);
        `
      );
  };
  mushMat.customProgramCacheKey = () => 'river-giant-mushroom-glow-v1';

  const mushroomIM = new THREE.InstancedMesh(mushGeo, mushMat, Math.max(1, data.mushrooms.length));
  mushroomIM.name = 'river_giant_mushrooms';
  mushroomIM.castShadow = true;
  mushroomIM.receiveShadow = true;
  mushroomIM.frustumCulled = false;
  for (let i = 0; i < data.mushrooms.length; i++) {
    const m = data.mushrooms[i];
    _dummy.position.set(m.x, m.y, m.z);
    _dummy.rotation.set(0, m.rot, 0);
    _dummy.scale.setScalar(m.scale);
    _dummy.updateMatrix();
    mushroomIM.setMatrixAt(i, _dummy.matrix);
    _tmpColor.setHex(m.colorHex ?? 0xc93b32);
    mushroomIM.setColorAt(i, _tmpColor);
  }
  mushroomIM.instanceMatrix.needsUpdate = true;
  if (mushroomIM.instanceColor) mushroomIM.instanceColor.needsUpdate = true;
  group.add(mushroomIM);

  // -----------------------------------------------------------------------
  // 6. ACTIVE SWIMMING FISH (1 InstancedMesh, 38 fish, 100% GPU Vertex Shader wiggle + swim loop!)
  // -----------------------------------------------------------------------
  const fishGeo = trackGeo(buildSwimmingFishGeometry());
  const fishSeedArr = new Float32Array(Math.max(1, data.fish.length) * 3);
  const fishMat = trackMat(new THREE.ShaderMaterial({
    uniforms: {
      tFish: { value: tex.fish },
      uTime,
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute vec3 aFishSeed;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        float speed = 0.45 + aFishSeed.x * 0.55;
        float ph = aFishSeed.y * 6.28318;
        float radius = 3.2 + aFishSeed.z * 5.8;

        // GPU body/tail undulation (head at +X stays steady, tail at -X wiggles!)
        vec3 p = position;
        float tailMask = clamp((0.5 - p.x) * 1.1, 0.0, 1.0);
        p.z += sin(uTime * (8.0 + speed * 4.0) + ph + p.x * 3.5) * 0.14 * tailMask;

        // Elliptical schooling path along river channel
        float t = uTime * speed * 0.45 + ph;
        float ox = cos(t) * radius;
        float oz = sin(t * 2.0) * (radius * 0.45);
        float vx = -sin(t) * radius;
        float vz = cos(t * 2.0) * (radius * 0.90);
        float yaw = atan(-vz, vx);
        float cy = cos(yaw);
        float sy = sin(yaw);
        vec3 rotP = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);

        vec4 baseW = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec3 worldPos = baseW.xyz + vec3(ox, sin(uTime * 1.6 + ph) * 0.12, oz) + rotP;
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tFish;
      varying vec2 vUv;
      void main() {
        vec4 s = texture2D(tFish, vUv);
        if (s.a < 0.5) discard;
        // Subtle cool underwater tint so fish nestle beneath water surface
        gl_FragColor = vec4(s.rgb * vec3(0.78, 0.92, 0.98), 1.0);
      }
    `,
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
  }));
  const fishIM = new THREE.InstancedMesh(fishGeo, fishMat, Math.max(1, data.fish.length));
  fishIM.name = 'river_swimming_fish';
  fishIM.frustumCulled = false;

  const fishRng = createRng(seed + 1907);
  for (let i = 0; i < data.fish.length; i++) {
    const f = data.fish[i];
    _dummy.position.set(f.x, f.y, f.z);
    _dummy.rotation.set(0, f.rot, 0);
    _dummy.scale.setScalar(f.scale);
    _dummy.updateMatrix();
    fishIM.setMatrixAt(i, _dummy.matrix);
    fishSeedArr[i * 3] = fishRng();
    fishSeedArr[i * 3 + 1] = fishRng();
    fishSeedArr[i * 3 + 2] = fishRng();
  }
  fishGeo.setAttribute('aFishSeed', new THREE.InstancedBufferAttribute(fishSeedArr, 3));
  fishIM.instanceMatrix.needsUpdate = true;
  group.add(fishIM);

  // -----------------------------------------------------------------------
  // Preset Switching & Zero-Allocation Update Loop
  // -----------------------------------------------------------------------
  let activePresetId: QualityPresetId = initialPreset;

  function setQualityPreset(presetId: QualityPresetId) {
    const preset = QUALITY_PRESETS[presetId] || QUALITY_PRESETS.high;
    activePresetId = preset.id;

    lampPostIM.count = Math.min(data.lampposts.length, preset.lamppostCount);
    lampGlassIM.count = lampPostIM.count;
    lampHaloIM.count = lampPostIM.count;
    lampGlowIM.count = lampPostIM.count;

    fireBaseIM.count = Math.min(data.campfires.length, preset.campfireCount);
    fireFlameIM.count = fireBaseIM.count;
    emberIM.count = fireBaseIM.count * embersPerFire;

    tentIM.count = Math.min(data.tents.length, preset.tentCount);
    rockIM.count = Math.min(data.rocks.length, preset.rockCount);
    mossTuftIM.count = Math.min(data.mossTufts.length, preset.mossTuftCount);
    mushroomIM.count = Math.min(data.mushrooms.length, preset.mushroomCount);
    duckweedIM.count = Math.min(data.duckweed.length, preset.duckweedCount);
    fishIM.count = Math.min(data.fish.length, preset.fishCount);

    lampPostIM.castShadow = preset.id !== 'low';
    tentIM.castShadow = preset.id !== 'low';
    rockIM.castShadow = preset.id !== 'low';
    fireBaseIM.castShadow = preset.id !== 'low';
    mushroomIM.castShadow = preset.id === 'high';
  }

  setQualityPreset(initialPreset);

  function syncDayNight(st: { emissiveBoost?: number } = {}) {
    if (typeof st.emissiveBoost === 'number') {
      uEmissiveBoost.value = Math.max(0.25, Math.min(2.2, st.emissiveBoost));
      gGlowMat.opacity = Math.max(0.14, Math.min(0.72, 0.32 * uEmissiveBoost.value));
    }
  }

  function update(elapsedTime: number, windStrength: number, cameraPos: THREE.Vector3) {
    uTime.value = elapsedTime;
    uWind.value = windStrength;

    // Zero-allocation: snap the single shared PointLight to the closest active campfire!
    const count = fireBaseIM.count;
    if (count > 0 && cameraPos) {
      let bestDistSq = Infinity;
      let bestIdx = 0;
      for (let i = 0; i < count; i++) {
        const f = data.campfires[i];
        _tmpVec3.set(f.x - cameraPos.x, f.y - cameraPos.y, f.z - cameraPos.z);
        const dSq = _tmpVec3.lengthSq();
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
      const chosen = data.campfires[bestIdx];
      campLight.position.set(chosen.x, chosen.y + 1.4, chosen.z);
      const flicker = 1.0 + Math.sin(elapsedTime * 9.5) * 0.14 + Math.sin(elapsedTime * 17.3) * 0.07;
      campLight.intensity = bestDistSq < 180 * 180 ? 4.2 * flicker * Math.max(0.45, uEmissiveBoost.value) : 0.0;
    } else {
      campLight.intensity = 0.0;
    }
  }

  function getAuditInfo() {
    return {
      preset: activePresetId,
      lampposts: lampPostIM.count,
      campfires: fireBaseIM.count,
      tents: tentIM.count,
      rocks: rockIM.count,
      mossTufts: mossTuftIM.count,
      mushroomClusters: mushroomIM.count,
      duckweedClusters: duckweedIM.count,
      swimmingFish: fishIM.count,
      pointLightCount: 1,
      pointLightCastsShadow: campLight.castShadow,
      drawCallsTotal: 13, // 1 InstancedMesh per visual layer across all water zones!
      zeroAllocUpdate: true,
      zoneCoverage: data.zoneCounts,
    };
  }

  function dispose() {
    for (const d of disposables) d.dispose();
  }

  // Silence unused scratch warnings cleanly without allocating
  void _tmpVec3B;
  void _tmpMat4;

  return {
    group,
    lampPositions: data.lampposts.map((p) => ({ x: p.x, y: p.y, z: p.z, ry: p.rot, scale: p.scale })),
    legacyLampsRemoved: deferLanterns ? data.lampposts.length : 0,
    setQualityPreset,
    syncDayNight,
    update,
    getAuditInfo,
    dispose,
  };
}
