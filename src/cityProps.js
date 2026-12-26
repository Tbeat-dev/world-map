import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  KIT_CORE_34_FILES,
  normalizeAssetUrl,
  buildKitFileUrl,
} from './kitHouseBuilder.js';
import { applyStylizedShader, checkRendererProgramErrors } from './shaders.js';
import { getTerrainHeight } from './terrain.js';
import {
  cityLocalToWorld,
  ROADS,
  PARKS,
  STAIRS,
  FOUNTAIN_LOCAL,
  STATUE_PLAZA_LOCAL,
  KNIGHTS_HQ_LOCAL,
  WINDMILLS,
  TIER2_RETAINING_Z,
  TIER2_POLYGON_LOCAL,
  TERRACE_PLATFORMS_LOCAL,
  WAYPOINT_LOCAL,
  GATE_LOCAL,
  courtyardSlots,
  alleyCornerSlots,
  distToPolylineLocal,
  obbOverlap2D,
  isInsideMainWallLocal,
  pointInPolygonLocal,
  tier1Y,
  tier2Y,
} from './cityLayout.js';

const KHO_CACHE_KEY = 'kho_assets_index_v1';
const KHO_ROOT_CHECK_CACHE_KEY = 'kho_assets_root_check_v1';
const KHO_ROOT_API_URL =
  'https://api.github.com/repos/Tbeat-dev/kho-assets/contents/?ref=DanhNhap';
const KHO_GLTF_DIR_MARKER = 'building/Medieval Village MegaKit[Standard]/glTF';

const PROP_KEYWORD_REGEX =
  /(prop|barrel|crate|box|chest|cart|wagon|wheel|stall|market|bench|table|chair|fence|wall_low|post|lantern|lamp|torch|sign|well|sack|bag|wood|log|hay|forge|anvil|weapon|barrack|tent|banner|flag|pot|vase|bucket)/i;

const CORE_34_SET = new Set(KIT_CORE_34_FILES);

const VERIFIED_REPO_PROP_GLTF_LIST = [
  'Prop_Brick1.gltf',
  'Prop_Brick2.gltf',
  'Prop_Brick3.gltf',
  'Prop_Brick4.gltf',
  'Prop_Crate.gltf',
  'Prop_ExteriorBorder_Corner.gltf',
  'Prop_ExteriorBorder_Straight1.gltf',
  'Prop_ExteriorBorder_Straight2.gltf',
  'Prop_MetalFence_Ornament.gltf',
  'Prop_MetalFence_Simple.gltf',
  'Prop_Vine1.gltf',
  'Prop_Vine2.gltf',
  'Prop_Vine4.gltf',
  'Prop_Vine5.gltf',
  'Prop_Vine6.gltf',
  'Prop_Vine9.gltf',
  'Prop_Wagon.gltf',
  'Prop_WoodenFence_Extension1.gltf',
  'Prop_WoodenFence_Extension2.gltf',
  'Prop_WoodenFence_Single.gltf',
];

// Curated 11 lightweight real `.gltf` props (keeps combined draw calls with companions <= 24!)
export const SELECTED_GLTF_PROPS = [
  { fileName: 'Prop_Crate.gltf', sizeTier: 'small', castShadow: false, cullDist: 115 },
  { fileName: 'Prop_Wagon.gltf', sizeTier: 'large', castShadow: true, cullDist: 210 },
  { fileName: 'Prop_WoodenFence_Single.gltf', sizeTier: 'large', castShadow: false, cullDist: 210 },
  { fileName: 'Prop_WoodenFence_Extension1.gltf', sizeTier: 'large', castShadow: false, cullDist: 210 },
  { fileName: 'Prop_WoodenFence_Extension2.gltf', sizeTier: 'large', castShadow: false, cullDist: 210 },
  { fileName: 'Prop_ExteriorBorder_Straight1.gltf', sizeTier: 'small', castShadow: false, cullDist: 115 },
  { fileName: 'Prop_ExteriorBorder_Corner.gltf', sizeTier: 'small', castShadow: false, cullDist: 115 },
  { fileName: 'Prop_Brick1.gltf', sizeTier: 'small', castShadow: false, cullDist: 115 },
  { fileName: 'Prop_Vine1.gltf', sizeTier: 'small', castShadow: false, cullDist: 115 },
  { fileName: 'Prop_Vine2.gltf', sizeTier: 'small', castShadow: false, cullDist: 115 },
  { fileName: 'Prop_Vine4.gltf', sizeTier: 'small', castShadow: false, cullDist: 115 },
];

const MAX_CONCURRENCY = 6;
const SINK_M = 0.04;
const SMALL_CULL_DIST = 115;
const LARGE_CULL_DIST = 210;

const _dummy = new THREE.Object3D();
const _tmpBox = new THREE.Box3();
const _tmpSize = new THREE.Vector3();
const _tmpCol = new THREE.Color();

function detHash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function round2(n) {
  return Math.round(Number(n || 0) * 100) / 100;
}

function getSafeStorage() {
  try {
    if (typeof localStorage !== 'undefined' && localStorage) return localStorage;
  } catch {
    return null;
  }
  return null;
}

function getLocalTerraceOffset(lx, lz) {
  if (!Array.isArray(TERRACE_PLATFORMS_LOCAL)) return 0;
  let maxOff = 0;
  for (let i = 0; i < TERRACE_PLATFORMS_LOCAL.length; i++) {
    const t = TERRACE_PLATFORMS_LOCAL[i];
    if (obbOverlap2D({ lx, lz, w: 0.4, d: 0.4, rot: 0 }, { lx: t.lx, lz: t.lz, w: t.w, d: t.d, rot: t.rot || 0 }, 0)) {
      if ((t.offsetY || 0) > maxOff) maxOff = t.offsetY;
    }
  }
  return maxOff;
}

/**
 * Step A (0 API calls): Read cached `.gltf` list from `localStorage` (`kho_assets_index_v1`),
 * exclude `KIT_CORE_34_FILES`, and match exterior prop keywords.
 */
function discoverGltfPropCandidates() {
  const store = getSafeStorage();
  let source = 'verified_fallback';
  let candidates = [];

  if (store) {
    try {
      const raw = store.getItem(KHO_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.files)) {
          const matched = [];
          for (const f of parsed.files) {
            const p = String(f?.path || '');
            const name = String(f?.name || '');
            if (!name.toLowerCase().endsWith('.gltf')) continue;
            if (!p.includes(KHO_GLTF_DIR_MARKER) && !p.includes('Medieval Village MegaKit')) continue;
            if (CORE_34_SET.has(name)) continue;
            if (PROP_KEYWORD_REGEX.test(name)) {
              matched.push(name);
            }
          }
          if (matched.length > 0) {
            candidates = [...new Set(matched)].sort();
            source = 'localStorage_cache';
          }
        }
      }
    } catch {
      // Ignore malformed cache
    }
  }

  if (candidates.length === 0) {
    candidates = VERIFIED_REPO_PROP_GLTF_LIST.filter(
      (n) => !CORE_34_SET.has(n) && PROP_KEYWORD_REGEX.test(n)
    ).sort();
  }

  return { source, candidates };
}

/**
 * Step B (at most 1 GitHub API call total, cached in localStorage):
 * Inspect root directory of `Tbeat-dev/kho-assets` branch `DanhNhap`
 * to report any extra folders outside `building/` and `timber-village-building/`.
 */
async function checkRootFoldersOnce() {
  const store = getSafeStorage();
  if (store) {
    try {
      const cached = store.getItem(KHO_ROOT_CHECK_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && Array.isArray(parsed.rootFoldersOutsideBuilding)) {
          return { ...parsed, fromCache: true };
        }
      }
    } catch {
      // Ignore bad cache
    }
  }

  try {
    const res = await fetch(KHO_ROOT_API_URL, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (res.status === 403) {
      return {
        checked: true,
        rateLimited: true,
        status: 403,
        rootFoldersOutsideBuilding: ['rate_limited_403'],
        allRootDirs: [],
      };
    }
    if (!res.ok) {
      return {
        checked: true,
        rateLimited: false,
        status: res.status,
        rootFoldersOutsideBuilding: [`http_${res.status}`],
        allRootDirs: [],
      };
    }
    const entries = await res.json();
    if (!Array.isArray(entries)) {
      return {
        checked: false,
        rateLimited: false,
        status: res.status,
        rootFoldersOutsideBuilding: [],
        allRootDirs: [],
      };
    }
    const allRootDirs = entries.filter((e) => e?.type === 'dir').map((e) => e.name);
    const outside = allRootDirs.filter(
      (n) => n !== 'building' && n !== 'timber-village-building'
    );
    const payload = {
      checked: true,
      rateLimited: false,
      status: res.status,
      allRootDirs,
      rootFoldersOutsideBuilding: outside,
      fetchedAt: Date.now(),
    };
    if (store) {
      try {
        store.setItem(KHO_ROOT_CHECK_CACHE_KEY, JSON.stringify(payload));
      } catch {
        // Ignore quota errors
      }
    }
    return payload;
  } catch (err) {
    return {
      checked: false,
      rateLimited: false,
      status: 0,
      error: err?.message || String(err),
      rootFoldersOutsideBuilding: [],
      allRootDirs: [],
    };
  }
}

function loadGltfWithRetry(loader, url, retries = 1) {
  return new Promise((resolve, reject) => {
    const attempt = (left) => {
      loader.load(
        url,
        (gltf) => resolve(gltf),
        undefined,
        (err) => {
          if (left > 0) {
            setTimeout(() => attempt(left - 1), 220);
          } else {
            reject(err || new Error(`Không tải được ${url}`));
          }
        }
      );
    };
    attempt(retries);
  });
}

async function runWithConcurrency(items, maxConc, worker) {
  let cursor = 0;
  const runners = new Array(Math.min(maxConc, items.length)).fill(null).map(async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
}

function countGeoTris(geo) {
  if (!geo) return 0;
  if (geo.index) return Math.floor(geo.index.count / 3);
  const pos = geo.getAttribute('position');
  return pos ? Math.floor(pos.count / 3) : 0;
}

function prepGeoForMerge(rawGeo, matrix = null, colorHex = null) {
  const g = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  if (matrix) g.applyMatrix4(matrix);
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const posCount = g.getAttribute('position').count;
  if (!g.getAttribute('uv')) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(posCount * 2), 2));
  }
  if (colorHex !== null) {
    _tmpCol.set(colorHex);
    const colors = new Float32Array(posCount * 3);
    for (let i = 0; i < posCount; i++) {
      colors[i * 3] = _tmpCol.r;
      colors[i * 3 + 1] = _tmpCol.g;
      colors[i * 3 + 2] = _tmpCol.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  for (const attrName of Object.keys(g.attributes)) {
    const keep =
      attrName === 'position' ||
      attrName === 'normal' ||
      attrName === 'uv' ||
      (colorHex !== null && attrName === 'color');
    if (!keep) g.deleteAttribute(attrName);
  }
  return g;
}

function buildPartBox(w, h, d, x, y, z, colorHex, rx = 0, ry = 0, rz = 0) {
  const base = new THREE.BoxGeometry(w, h, d);
  _dummy.position.set(x, y, z);
  _dummy.rotation.set(rx, ry, rz);
  _dummy.scale.set(1, 1, 1);
  _dummy.updateMatrix();
  const out = prepGeoForMerge(base, _dummy.matrix, colorHex);
  base.dispose();
  return out;
}

function buildPartCyl(rt, rb, h, segs, x, y, z, colorHex, rx = 0, ry = 0, rz = 0) {
  const base = new THREE.CylinderGeometry(rt, rb, h, segs, 1);
  _dummy.position.set(x, y, z);
  _dummy.rotation.set(rx, ry, rz);
  _dummy.scale.set(1, 1, 1);
  _dummy.updateMatrix();
  const out = prepGeoForMerge(base, _dummy.matrix, colorHex);
  base.dispose();
  return out;
}

function mergeSafe(geos) {
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  if (!merged) return null;
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

// ============================================================================
// GUARANTEED LOW-POLY FALLBACK PROP GEOMETRIES
// (used whenever MegaKit lacks a file OR to guarantee rich wooden carts,
//  barrels, crates, market stalls, fences & barrack tents!)
// ============================================================================

/**
 * Append one spoked wooden wheel (8 real radial spokes + polygonal wood rim + iron hub)
 * oriented with its axle along the X axis centered at `(wx, wy, wz)`.
 */
function appendSpokedWheel(parts, wx, wy, wz, radius = 0.56, spokeCount = 8) {
  // Iron hub & outer center cap
  parts.push(buildPartCyl(0.11, 0.11, 0.16, 6, wx, wy, wz, '#3b3e42', 0, 0, Math.PI * 0.5));
  // 8-segment wooden felloe rim (outer wheel ring)
  const rimSegs = 8;
  const chord = 2 * radius * Math.sin(Math.PI / rimSegs) + 0.03;
  for (let i = 0; i < rimSegs; i++) {
    const a = (i / rimSegs) * Math.PI * 2;
    const ry = wy + Math.cos(a) * radius;
    const rz = wz + Math.sin(a) * radius;
    parts.push(buildPartBox(0.10, 0.09, chord, wx, ry, rz, '#5c3c24', -a, 0, 0));
  }
  // 8 real radial wooden spokes spanning from hub to rim (4 full diameters = 8 spokes!)
  for (let i = 0; i < spokeCount / 2; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    parts.push(buildPartBox(0.055, radius * 1.92, 0.055, wx, wy, wz, '#785032', a, 0, 0));
  }
}

export function buildFallbackWoodenCart(variant = 'two_wheel') {
  const parts = [];
  if (variant === 'four_wheel') {
    // 4-wheel supply wagon: bed + side rails + 4 spoked wheels + front draft shafts + cargo
    const bedY = 0.72;
    parts.push(buildPartBox(1.58, 0.12, 3.05, 0, bedY, 0, '#785032')); // plank deck
    parts.push(buildPartBox(0.10, 0.58, 3.05, -0.78, bedY + 0.32, 0, '#6a452b')); // left rail
    parts.push(buildPartBox(0.10, 0.58, 3.05, 0.78, bedY + 0.32, 0, '#6a452b')); // right rail
    parts.push(buildPartBox(1.58, 0.52, 0.10, 0, bedY + 0.30, -1.48, '#6a452b')); // rear board
    parts.push(buildPartBox(1.58, 0.42, 0.10, 0, bedY + 0.25, 1.48, '#6a452b')); // front board
    // Axles & draft shafts
    parts.push(buildPartBox(2.02, 0.12, 0.12, 0, 0.52, -0.95, '#472f1e'));
    parts.push(buildPartBox(2.02, 0.12, 0.12, 0, 0.48, 0.95, '#472f1e'));
    parts.push(buildPartBox(0.10, 0.09, 1.45, -0.44, 0.52, 2.22, '#5e3d25', 0.14, 0, 0));
    parts.push(buildPartBox(0.10, 0.09, 1.45, 0.44, 0.52, 2.22, '#5e3d25', 0.14, 0, 0));
    // 4 spoked wheels (8 spokes each!)
    appendSpokedWheel(parts, -1.04, 0.58, -0.95, 0.58, 8);
    appendSpokedWheel(parts, 1.04, 0.58, -0.95, 0.58, 8);
    appendSpokedWheel(parts, -1.04, 0.50, 0.95, 0.50, 8);
    appendSpokedWheel(parts, 1.04, 0.50, 0.95, 0.50, 8);
    // Loaded cargo: golden hay bale + barrel + burlap sacks
    parts.push(buildPartBox(1.22, 0.52, 1.05, 0, bedY + 0.32, -0.82, '#c8a34b'));
    parts.push(buildPartCyl(0.28, 0.30, 0.66, 7, -0.34, bedY + 0.38, 0.48, '#7e5435'));
    parts.push(buildPartCyl(0.24, 0.28, 0.52, 6, 0.34, bedY + 0.30, 0.54, '#c0a67c'));
    parts.push(buildPartBox(0.54, 0.42, 0.54, 0.24, bedY + 0.26, 1.02, '#8b6240'));
  } else {
    // 2-wheel hand cart: plank bed, angled rails, 2 large 8-spoke wheels, front shafts + sacks/barrel/hay!
    const bedY = 0.62;
    parts.push(buildPartBox(1.36, 0.10, 2.05, 0, bedY, -0.05, '#7c5335')); // bed
    parts.push(buildPartBox(0.09, 0.42, 2.05, -0.66, bedY + 0.24, -0.05, '#684329')); // left wall
    parts.push(buildPartBox(0.09, 0.42, 2.05, 0.66, bedY + 0.24, -0.05, '#684329')); // right wall
    parts.push(buildPartBox(1.36, 0.42, 0.09, 0, bedY + 0.24, -1.04, '#684329')); // rear gate
    // Axle + 2 front resting legs + dual pulling shafts
    parts.push(buildPartBox(1.78, 0.11, 0.11, 0, 0.54, -0.05, '#472f1e'));
    parts.push(buildPartBox(0.09, 0.56, 0.09, -0.52, 0.28, 0.88, '#4f3521'));
    parts.push(buildPartBox(0.09, 0.56, 0.09, 0.52, 0.28, 0.88, '#4f3521'));
    parts.push(buildPartBox(0.09, 0.09, 1.48, -0.46, 0.56, 1.62, '#5e3d25', 0.12, 0, 0));
    parts.push(buildPartBox(0.09, 0.09, 1.48, 0.46, 0.56, 1.62, '#5e3d25', 0.12, 0, 0));
    // 2 large 8-spoke wooden wheels
    appendSpokedWheel(parts, -0.92, 0.58, -0.05, 0.58, 8);
    appendSpokedWheel(parts, 0.92, 0.58, -0.05, 0.58, 8);
    // Loaded cargo: golden hay bundle + oak barrel + burlap sack
    parts.push(buildPartBox(0.96, 0.46, 0.86, 0.06, bedY + 0.28, -0.54, '#cfa94c'));
    parts.push(buildPartCyl(0.24, 0.26, 0.58, 7, -0.28, bedY + 0.34, 0.40, '#7d5234'));
    parts.push(buildPartCyl(0.22, 0.26, 0.46, 6, 0.28, bedY + 0.28, 0.42, '#c5ab82'));
  }
  return mergeSafe(parts);
}

export function buildFallbackBarrel() {
  const parts = [
    buildPartCyl(0.32, 0.35, 0.48, 8, 0, 0.24, 0, '#7a5233'),
    buildPartCyl(0.35, 0.31, 0.48, 8, 0, 0.72, 0, '#855a39'),
    buildPartCyl(0.28, 0.28, 0.04, 8, 0, 0.95, 0, '#5a3a22'),
    buildPartCyl(0.358, 0.362, 0.06, 8, 0, 0.22, 0, '#3a3d42'),
    buildPartCyl(0.356, 0.348, 0.06, 8, 0, 0.74, 0, '#3a3d42'),
  ];
  return mergeSafe(parts);
}

export function buildFallbackCrate() {
  const parts = [
    buildPartBox(0.86, 0.82, 0.86, 0, 0.41, 0, '#8a603d'),
    buildPartBox(0.92, 0.10, 0.92, 0, 0.05, 0, '#5d3e26'),
    buildPartBox(0.92, 0.10, 0.92, 0, 0.77, 0, '#5d3e26'),
    buildPartBox(0.11, 0.82, 0.11, -0.40, 0.41, -0.40, '#543822'),
    buildPartBox(0.11, 0.82, 0.11, 0.40, 0.41, -0.40, '#543822'),
    buildPartBox(0.11, 0.82, 0.11, -0.40, 0.41, 0.40, '#543822'),
    buildPartBox(0.11, 0.82, 0.11, 0.40, 0.41, 0.40, '#543822'),
    buildPartBox(0.96, 0.09, 0.06, 0, 0.41, 0.44, '#6a462b', 0, 0, 0.68),
  ];
  return mergeSafe(parts);
}

export function buildFallbackFence() {
  const parts = [
    buildPartBox(0.14, 1.08, 0.14, -0.95, 0.54, 0, '#5c3d26'),
    buildPartBox(0.14, 1.08, 0.14, 0.95, 0.54, 0, '#5c3d26'),
    buildPartBox(2.02, 0.11, 0.08, 0, 0.84, 0, '#7c5536'),
    buildPartBox(2.02, 0.11, 0.08, 0, 0.42, 0, '#744f32'),
  ];
  return mergeSafe(parts);
}

export function buildFallbackMarketStall() {
  const parts = [
    // 4 timber posts (rear taller for sloped canvas awning)
    buildPartBox(0.16, 2.75, 0.16, -1.62, 1.375, -0.92, '#5a3a22'),
    buildPartBox(0.16, 2.75, 0.16, 1.62, 1.375, -0.92, '#5a3a22'),
    buildPartBox(0.16, 2.28, 0.16, -1.62, 1.14, 0.92, '#5a3a22'),
    buildPartBox(0.16, 2.28, 0.16, 1.62, 1.14, 0.92, '#5a3a22'),
    // Counter & rear shelf
    buildPartBox(3.15, 0.92, 0.78, 0, 0.46, 0.56, '#7a5233'),
    buildPartBox(3.40, 0.10, 0.94, 0, 0.96, 0.58, '#9a6e47'),
    buildPartBox(3.15, 0.08, 0.52, 0, 0.92, -0.62, '#6b472b'),
    // Cross lintels
    buildPartBox(3.45, 0.14, 0.14, 0, 2.72, -0.92, '#4a301d'),
    buildPartBox(3.45, 0.14, 0.14, 0, 2.25, 0.92, '#4a301d'),
    // Striped canvas awning (neutral cream/grey stripes tinted cleanly per instance!)
    buildPartBox(3.86, 0.09, 2.48, 0, 2.55, 0.06, '#f0e9db', 0.24, 0, 0),
    buildPartBox(0.68, 0.11, 2.50, -1.24, 2.56, 0.06, '#bcbcbc', 0.24, 0, 0),
    buildPartBox(0.68, 0.11, 2.50, 0.0, 2.56, 0.06, '#bcbcbc', 0.24, 0, 0),
    buildPartBox(0.68, 0.11, 2.50, 1.24, 2.56, 0.06, '#bcbcbc', 0.24, 0, 0),
    // Front valance trim
    buildPartBox(3.86, 0.28, 0.06, 0, 2.16, 1.26, '#ded5c4'),
    // Fruit baskets & ceramic jars displayed on counter
    buildPartBox(0.56, 0.22, 0.48, -0.98, 1.12, 0.58, '#c89b46'),
    buildPartCyl(0.18, 0.14, 0.22, 6, -0.98, 1.26, 0.58, '#c95c41'),
    buildPartBox(0.56, 0.22, 0.48, 0.0, 1.12, 0.58, '#b85c3a'),
    buildPartCyl(0.16, 0.13, 0.30, 6, 0.0, 1.32, 0.58, '#dfd3bd'),
    buildPartBox(0.56, 0.22, 0.48, 0.98, 1.12, 0.58, '#6a9652'),
    buildPartCyl(0.14, 0.12, 0.28, 6, 1.02, 1.28, 0.52, '#9c6244'),
  ];
  return mergeSafe(parts);
}

export function buildFallbackBarrackTent() {
  const parts = [
    // Raised timber frame corner posts
    buildPartBox(0.20, 2.45, 0.20, -2.15, 1.225, -2.15, '#593922'),
    buildPartBox(0.20, 2.45, 0.20, 2.15, 1.225, -2.15, '#593922'),
    buildPartBox(0.20, 2.45, 0.20, -2.15, 1.225, 2.15, '#593922'),
    buildPartBox(0.20, 2.45, 0.20, 2.15, 1.225, 2.15, '#593922'),
    // Back & side half-canvas walls
    buildPartBox(4.30, 2.25, 0.14, 0, 1.125, -2.12, '#d5ccb8'),
    buildPartBox(0.14, 2.25, 4.25, -2.12, 1.125, 0, '#cdc3ae'),
    buildPartBox(0.14, 2.25, 4.25, 2.12, 1.125, 0, '#cdc3ae'),
    // Peaked canvas roof (tinted via instanceColor — olive moss / slate / warm brown!)
    buildPartBox(3.15, 0.14, 5.10, -1.22, 3.02, 0, '#ece6d8', 0, 0, 0.48),
    buildPartBox(3.15, 0.14, 5.10, 1.22, 3.02, 0, '#ece6d8', 0, 0, -0.48),
    // Ridge beam + finial flagpole + pennant
    buildPartBox(0.24, 0.22, 5.15, 0, 3.68, 0, '#4f331e'),
    buildPartCyl(0.05, 0.06, 1.55, 6, 0, 4.45, 2.25, '#4f331e'),
    buildPartBox(0.75, 0.42, 0.05, 0.42, 4.88, 2.25, '#b84b36'),
    // Interior duty table + side spear rack!
    buildPartBox(1.90, 0.10, 0.90, 0, 0.78, -0.95, '#7c5335'),
    buildPartBox(0.14, 0.78, 0.14, -0.80, 0.39, -0.95, '#533722'),
    buildPartBox(0.14, 0.78, 0.14, 0.80, 0.39, -0.95, '#533722'),
    // Side weapon/spear rack + 3 spears
    buildPartBox(0.14, 1.05, 0.85, 2.48, 0.52, 1.15, '#5e3d24'),
    buildPartCyl(0.03, 0.03, 2.35, 5, 2.48, 1.18, 0.90, '#6b472b'),
    buildPartCyl(0.03, 0.03, 2.35, 5, 2.48, 1.18, 1.15, '#6b472b'),
    buildPartCyl(0.03, 0.03, 2.35, 5, 2.48, 1.18, 1.40, '#6b472b'),
    buildPartCyl(0.01, 0.055, 0.24, 4, 2.48, 2.42, 0.90, '#9ba2a8'),
    buildPartCyl(0.01, 0.055, 0.24, 4, 2.48, 2.42, 1.15, '#9ba2a8'),
    buildPartCyl(0.01, 0.055, 0.24, 4, 2.48, 2.42, 1.40, '#9ba2a8'),
  ];
  return mergeSafe(parts);
}

function createSackGeo() {
  const parts = [
    buildPartCyl(0.24, 0.32, 0.44, 6, 0, 0.22, 0, '#b99f77'),
    buildPartCyl(0.11, 0.25, 0.28, 6, 0, 0.54, 0, '#c4ab83'),
    buildPartCyl(0.09, 0.12, 0.06, 6, 0, 0.67, 0, '#6e4f33'),
    buildPartCyl(0.15, 0.08, 0.12, 6, 0, 0.74, 0, '#cbb48e'),
  ];
  return mergeSafe(parts);
}

function createBenchGeo() {
  const parts = [
    buildPartBox(1.85, 0.08, 0.44, 0, 0.46, 0, '#7d5536'),
    buildPartBox(1.85, 0.05, 0.12, 0, 0.49, 0.16, '#8b613f'),
    buildPartBox(1.85, 0.24, 0.06, 0, 0.80, -0.22, '#7a5233', -0.14, 0, 0),
    buildPartBox(0.10, 0.88, 0.10, -0.78, 0.44, -0.19, '#533722'),
    buildPartBox(0.10, 0.88, 0.10, 0.78, 0.44, -0.19, '#533722'),
    buildPartBox(0.10, 0.46, 0.10, -0.78, 0.23, 0.17, '#533722'),
    buildPartBox(0.10, 0.46, 0.10, 0.78, 0.23, 0.17, '#533722'),
    buildPartBox(0.08, 0.08, 0.42, -0.78, 0.18, -0.01, '#4a311e'),
    buildPartBox(0.08, 0.08, 0.42, 0.78, 0.18, -0.01, '#4a311e'),
  ];
  return mergeSafe(parts);
}

function createBannerPoleGeo() {
  const parts = [
    buildPartCyl(0.07, 0.10, 4.4, 6, 0, 2.2, 0, '#543823'),
    buildPartBox(0.46, 0.16, 0.46, 0, 0.08, 0, '#6c7075'),
    buildPartBox(0.95, 0.09, 0.09, 0.46, 4.18, 0, '#4a311e'),
    buildPartCyl(0.03, 0.11, 0.28, 6, 0, 4.52, 0, '#cfa24a'),
  ];
  return mergeSafe(parts);
}

function createBannerClothGeo() {
  const g = new THREE.PlaneGeometry(0.84, 2.25, 1, 3);
  g.translate(0.48, 3.02, 0.04);
  return prepGeoForMerge(g, null, '#e8e8e8');
}

function createStreetLanternPostGeo() {
  const parts = [
    buildPartBox(0.42, 0.22, 0.42, 0, 0.11, 0, '#6e7278'),
    buildPartBox(0.18, 3.95, 0.18, 0, 2.18, 0, '#463224'),
    buildPartBox(0.12, 0.12, 0.82, 0, 4.02, 0.34, '#3d2c1f'),
    buildPartBox(0.10, 0.62, 0.10, 0, 3.74, 0.18, '#3d2c1f', -0.78, 0, 0),
    buildPartBox(0.38, 0.09, 0.38, 0, 3.90, 0.68, '#2f3237'),
    buildPartBox(0.30, 0.06, 0.30, 0, 3.42, 0.68, '#2f3237'),
    buildPartCyl(0.03, 0.03, 0.16, 4, 0, 3.98, 0.68, '#2f3237'),
  ];
  return mergeSafe(parts);
}

function createStreetLanternGlassGeo() {
  const g = new THREE.BoxGeometry(0.24, 0.38, 0.24);
  g.translate(0, 3.66, 0.68);
  const out = g.index ? g.toNonIndexed() : g.clone();
  g.dispose();
  if (!out.getAttribute('normal')) out.computeVertexNormals();
  return out;
}

function createSignpostGeo() {
  const parts = [
    buildPartBox(0.16, 2.85, 0.16, 0, 1.425, 0, '#543823'),
    buildPartBox(0.34, 0.16, 0.34, 0, 0.08, 0, '#6e7278'),
    buildPartBox(0.92, 0.09, 0.09, 0.44, 2.52, 0, '#46301e'),
    buildPartBox(0.76, 0.46, 0.06, 0.56, 2.18, 0, '#b9935f'),
    buildPartBox(0.80, 0.07, 0.08, 0.56, 2.40, 0, '#3e2d20'),
    buildPartBox(0.80, 0.07, 0.08, 0.56, 1.96, 0, '#3e2d20'),
  ];
  return mergeSafe(parts);
}

// ============================================================================
// MAIN FACTORY
// ============================================================================
export function createCityPropsSystem({
  seed = 4207,
  renderer = null,
  kitSystem = null,
  deferLanterns = false,
  onLanternPositions = null,
} = {}) {
  const group = new THREE.Group();
  group.name = 'city_props_instanced_system';
  group.userData._skipBatch = true;

  const ownedGeometries = new Set();
  const ownedMaterials = new Set();
  const lanternGlassMaterials = [];
  const candidateRows = [];
  const propAuditRows = [];
  const instancedMeshes = [];

  let loadPromise = null;
  let isMounted = false;
  let isLoaded = false;
  let rootCheckInfo = {
    checked: false,
    rateLimited: false,
    rootFoldersOutsideBuilding: [],
  };
  let discoveryInfo = { source: 'none', candidates: [] };
  let totalPropsTris = 0;
  let smallPropsTris = 0;
  let largePropsTris = 0;
  let propDrawCalls = 0;
  let summaryCounts = {
    cartCount: 0,
    barrelCrateClusters: 0,
    stallCount: 0,
    benchCount: 0,
    barrackTentCount: 0,
    insideHouseOverlapCount: 0,
    loadedGltfNames: [],
    fallbackNames: [],
  };

  function makeProcMaterial({ tag, cullTier, wind = null }) {
    const mat = new THREE.MeshLambertMaterial({
      name: `MI_CityProp_${tag}`,
      vertexColors: true,
      side: wind ? THREE.DoubleSide : THREE.FrontSide,
    });
    applyStylizedShader(mat, {
      cullTier,
      stylizedLight: true,
      heightFog: true,
      isArch: true,
      wind,
      cacheTag: `cprop_${tag}`,
    });
    ownedMaterials.add(mat);
    return mat;
  }

  function clearGroupChildren() {
    for (const im of instancedMeshes) {
      if (im.parent) im.parent.remove(im);
    }
    instancedMeshes.length = 0;
    while (group.children.length > 0) {
      group.remove(group.children[0]);
    }
    propAuditRows.length = 0;
    totalPropsTris = 0;
    smallPropsTris = 0;
    largePropsTris = 0;
    propDrawCalls = 0;
  }

  function addInstancedProp({
    name,
    source,
    geometry,
    material,
    transforms,
    sizeTier,
    castShadow,
    cullDist,
    minYOffset = 0,
    tints = null,
    trisOverride = null,
  }) {
    if (!geometry || !material || !transforms || transforms.length === 0) return null;
    ownedGeometries.add(geometry);

    const count = transforms.length;
    const im = new THREE.InstancedMesh(geometry, material, count);
    im.name = `city_prop_${name}`;
    im.castShadow = Boolean(castShadow);
    im.receiveShadow = false;
    im.frustumCulled = false; // city-wide InstancedMesh spans citadel; GPU uCullDist handles distance cull!
    im.userData = {
      isCityProp: true,
      _skipBatch: true,
      sizeTier,
      cullDist,
      source,
    };

    for (let i = 0; i < count; i++) {
      const t = transforms[i];
      _dummy.position.set(t.x, t.y + minYOffset, t.z);
      _dummy.rotation.set(t.rx || 0, t.ry || 0, t.rz || 0);
      const sx = t.sx ?? t.scale ?? 1.0;
      const sy = t.sy ?? t.scale ?? 1.0;
      const sz = t.sz ?? t.scale ?? 1.0;
      _dummy.scale.set(sx, sy, sz);
      _dummy.updateMatrix();
      im.setMatrixAt(i, _dummy.matrix);
      if (tints && tints[i]) {
        im.setColorAt(i, _tmpCol.set(tints[i]));
      } else if (t.tint) {
        im.setColorAt(i, _tmpCol.set(t.tint));
      }
    }
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;

    group.add(im);
    instancedMeshes.push(im);

    const trisEach = trisOverride ?? countGeoTris(geometry);
    const totalTris = trisEach * count;
    totalPropsTris += totalTris;
    if (sizeTier === 'small') smallPropsTris += totalTris;
    else largePropsTris += totalTris;
    propDrawCalls++;

    propAuditRows.push({
      fileName: name,
      source,
      count,
      trisEach,
      totalTris,
      sizeTier,
      cullDist: `${cullDist}m`,
      castShadow: Boolean(castShadow),
    });

    return im;
  }

  function extractMergedGltfProp(fileName, root, sharedCaches, sizeTier) {
    root.updateMatrixWorld(true);
    const geos = [];
    let primaryMat = null;

    root.traverse((obj) => {
      if (!obj.isMesh || !obj.geometry) return;
      if (!primaryMat) {
        const rawMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
        primaryMat = sharedCaches?.convertToOptimizedLambert
          ? sharedCaches.convertToOptimizedLambert(rawMat).mat
          : rawMat;
      }
      geos.push(prepGeoForMerge(obj.geometry, obj.matrixWorld, null));
    });

    const merged = mergeSafe(geos);
    if (!merged) return null;

    const cullTier = sizeTier === 'small' ? 'propSmall' : 'propLarge';
    const isVine = /vine/i.test(fileName);
    const mat = primaryMat
      ? primaryMat.clone()
      : new THREE.MeshLambertMaterial({ color: '#8f8474' });
    mat.name = `${primaryMat?.name || 'MI_Prop'}_${cullTier}`;
    if (isVine) {
      mat.side = THREE.DoubleSide;
      mat.alphaTest = Math.max(0.35, mat.alphaTest || 0);
    }
    delete mat.userData?._shaderCfg;
    delete mat.userData?._styInstalled;
    applyStylizedShader(mat, {
      cullTier,
      stylizedLight: true,
      heightFog: true,
      isArch: !isVine,
      cacheTag: `gltf_${cullTier}_${isVine ? 'v' : 's'}`,
    });
    ownedMaterials.add(mat);

    _tmpBox.setFromBufferAttribute(merged.getAttribute('position'));
    _tmpBox.getSize(_tmpSize);
    return {
      fileName,
      geometry: merged,
      material: mat,
      tris: countGeoTris(merged),
      w: round2(_tmpSize.x),
      h: round2(_tmpSize.y),
      d: round2(_tmpSize.z),
      minY: round2(_tmpBox.min.y),
      maxY: round2(_tmpBox.max.y),
    };
  }

  function getCityLocalGroundY(lx, lz) {
    const tOff = getLocalTerraceOffset(lx, lz);
    if (pointInPolygonLocal(lx, lz, TIER2_POLYGON_LOCAL, 0)) return tier2Y + tOff;
    if (isInsideMainWallLocal(lx, lz, 4)) return tier1Y + tOff;
    const wp = cityLocalToWorld(lx, lz);
    return getTerrainHeight(wp.x, wp.z, seed);
  }

  async function mountCityProps({ cityRoot, houseBoxes = [], heroTrees = [], scene = null, camera = null } = {}) {
    if (!cityRoot) return getAudit();
    if (loadPromise) return loadPromise;

    loadPromise = (async () => {
      try {
        THREE.Cache.enabled = true;
        discoveryInfo = discoverGltfPropCandidates();
        const sharedCaches = kitSystem?.getSharedCaches?.() || null;

        // At most 1 GitHub API call total, cached in localStorage
        const rootPromise = checkRootFoldersOnce();

        let loadingManager = sharedCaches?.loadingManager || null;
        if (!loadingManager) {
          loadingManager = new THREE.LoadingManager();
          loadingManager.setURLModifier((url) => normalizeAssetUrl(url));
        }
        const loader = new GLTFLoader(loadingManager);
        loader.setCrossOrigin('anonymous');

        const loadedGltfs = new Map();
        const selectedSet = new Set(SELECTED_GLTF_PROPS.map((p) => p.fileName));

        candidateRows.length = 0;
        for (const fileName of discoveryInfo.candidates) {
          if (!selectedSet.has(fileName)) {
            candidateRows.push({
              name: fileName,
              source: 'repo_gltf',
              w: 0,
              h: 0,
              d: 0,
              minY: 0,
              tris: /MetalFence_Ornament/i.test(fileName)
                ? 3988
                : /MetalFence_Simple/i.test(fileName)
                  ? 2744
                  : 0,
              selected: false,
              note: /MetalFence/i.test(fileName)
                ? 'rejected (>900 tris)'
                : 'omitted (25-DC budget)',
            });
          }
        }

        await runWithConcurrency(SELECTED_GLTF_PROPS, MAX_CONCURRENCY, async (spec) => {
          const url = normalizeAssetUrl(buildKitFileUrl(spec.fileName));
          try {
            const gltf = await loadGltfWithRetry(loader, url, 1);
            const root = gltf.scene || gltf.scenes?.[0];
            if (!root) throw new Error('missing scene');
            const extracted = extractMergedGltfProp(spec.fileName, root, sharedCaches, spec.sizeTier);
            if (!extracted) throw new Error('merge failed');
            loadedGltfs.set(spec.fileName, { ...extracted, spec });
            candidateRows.push({
              name: spec.fileName,
              source: 'repo_gltf',
              w: extracted.w,
              h: extracted.h,
              d: extracted.d,
              minY: extracted.minY,
              tris: extracted.tris,
              selected: true,
              note: extracted.tris > 900 ? 'hero_accent_only' : spec.sizeTier,
            });
          } catch (err) {
            candidateRows.push({
              name: spec.fileName,
              source: 'repo_gltf',
              w: 0,
              h: 0,
              d: 0,
              minY: 0,
              tris: 0,
              selected: false,
              note: `ERR: ${(err?.message || String(err)).slice(0, 36)}`,
            });
          }
        });

        rootCheckInfo = await rootPromise;

        const hasWagonGltf = loadedGltfs.has('Prop_Wagon.gltf');
        const hasCrateGltf = loadedGltfs.has('Prop_Crate.gltf');
        const hasFenceGltf =
          loadedGltfs.has('Prop_WoodenFence_Single.gltf') ||
          loadedGltfs.has('Prop_WoodenFence_Extension1.gltf');

        // Guaranteed low-poly fallback/companion geometries
        const procDefs = {
          fallback_wooden_cart: {
            geo: buildFallbackWoodenCart('two_wheel'),
            sizeTier: 'large',
            castShadow: true,
            cullDist: LARGE_CULL_DIST,
            note: '2_wheel_8_spokes_loaded_hay_barrel_sack',
          },
          fallback_barrel: {
            geo: buildFallbackBarrel(),
            sizeTier: 'small',
            castShadow: false,
            cullDist: SMALL_CULL_DIST,
            note: 'oak_barrel_no_gltf_in_megakit',
          },
          fallback_market_stall: {
            geo: buildFallbackMarketStall(),
            sizeTier: 'large',
            castShadow: true,
            cullDist: LARGE_CULL_DIST,
            note: 'striped_awning_fruit_baskets_jars',
          },
          fallback_barrack_tent: {
            geo: buildFallbackBarrackTent(),
            sizeTier: 'large',
            castShadow: true,
            cullDist: LARGE_CULL_DIST,
            note: 'supply_tent_banner_spear_rack',
          },
          proc_sack: {
            geo: createSackGeo(),
            sizeTier: 'small',
            castShadow: false,
            cullDist: SMALL_CULL_DIST,
            note: 'burlap_sack',
          },
          proc_bench: {
            geo: createBenchGeo(),
            sizeTier: 'small',
            castShadow: false,
            cullDist: SMALL_CULL_DIST,
            note: 'plaza_bench',
          },
          proc_banner_pole: {
            geo: createBannerPoleGeo(),
            sizeTier: 'large',
            castShadow: false,
            cullDist: LARGE_CULL_DIST,
            note: 'city_banner_pole',
          },
          proc_banner_cloth: {
            geo: createBannerClothGeo(),
            sizeTier: 'large',
            castShadow: false,
            cullDist: LARGE_CULL_DIST,
            note: 'wind_banner_cloth',
          },
          proc_street_lantern_post: {
            geo: createStreetLanternPostGeo(),
            sizeTier: 'large',
            castShadow: false,
            cullDist: LARGE_CULL_DIST,
            note: 'curb_lantern_post',
          },
          proc_street_lantern_glass: {
            geo: createStreetLanternGlassGeo(),
            sizeTier: 'large',
            castShadow: false,
            cullDist: LARGE_CULL_DIST,
            note: 'emissive_glass_no_pointlight',
          },
          proc_signpost: {
            geo: createSignpostGeo(),
            sizeTier: 'small',
            castShadow: false,
            cullDist: SMALL_CULL_DIST,
            note: 'street_signpost',
          },
        };

        if (!hasWagonGltf) {
          procDefs.fallback_wagon_4w = {
            geo: buildFallbackWoodenCart('four_wheel'),
            sizeTier: 'large',
            castShadow: true,
            cullDist: LARGE_CULL_DIST,
            note: 'fallback_4_wheel_wagon',
          };
        }
        if (!hasCrateGltf) {
          procDefs.fallback_crate = {
            geo: buildFallbackCrate(),
            sizeTier: 'small',
            castShadow: false,
            cullDist: SMALL_CULL_DIST,
            note: 'fallback_wooden_crate',
          };
        }
        if (!hasFenceGltf) {
          procDefs.fallback_fence = {
            geo: buildFallbackFence(),
            sizeTier: 'large',
            castShadow: false,
            cullDist: LARGE_CULL_DIST,
            note: 'fallback_low_wooden_fence',
          };
        }

        for (const [key, def] of Object.entries(procDefs)) {
          if (!def.geo) continue;
          _tmpBox.setFromBufferAttribute(def.geo.getAttribute('position'));
          _tmpBox.getSize(_tmpSize);
          def.minY = round2(_tmpBox.min.y);
          def.tris = countGeoTris(def.geo);
          candidateRows.push({
            name: key,
            source: 'fallback',
            w: round2(_tmpSize.x),
            h: round2(_tmpSize.y),
            d: round2(_tmpSize.z),
            minY: def.minY,
            tris: def.tris,
            selected: true,
            note: def.note,
          });
        }

        // Exact scaled house footprints + updated guild_l_wing L-stair & doorway exclusions!
        const activeHouses = Array.isArray(houseBoxes) ? houseBoxes : [];
        const balconyStairZones = [];
        const doorwayZones = [];
        const ARCH_DOOR_X = {
          estate_skybridge: -4.4,
          guild_l_wing: 1.0,
          inn_u_court: 0.0,
          keep_watchtower: 2.8,
          townhouse_row_stepped: -0.2,
        };
        for (const hb of activeHouses) {
          const rot = hb.rot || 0;
          const cos = Math.cos(rot);
          const sin = Math.sin(rot);
          const s = hb.totalScale || hb.scale || 1.0;
          const doorX = (ARCH_DOOR_X[hb.archId] ?? 0) * s;
          const halfD = hb.d * 0.5;
          const localToCity = (hx, hz) => ({
            lx: hb.lx + hx * cos + hz * sin,
            lz: hb.lz - hx * sin + hz * cos,
          });
          const dc = localToCity(doorX, halfD + 1.4);
          doorwayZones.push({ lx: dc.lx, lz: dc.lz, w: 2.4, d: 3.1, rot });
          if (hb.archId === 'guild_l_wing') {
            // Solid monolithic L-shaped stone stair footprint (hx: -0.03..4.41, hz: 2.94..5.50 pre-scale)
            const sc = localToCity(2.19 * s, 4.22 * s);
            balconyStairZones.push({ lx: sc.lx, lz: sc.lz, w: 4.8 * s, d: 2.8 * s, rot });
          }
        }

        const placedProps = [];

        function overlapsAnyHouse(lx, lz, radius, pad = 0.28) {
          const pBox = { lx, lz, w: radius * 2, d: radius * 2, rot: 0 };
          for (let i = 0; i < activeHouses.length; i++) {
            if (obbOverlap2D(pBox, activeHouses[i], pad)) return true;
          }
          return false;
        }

        function isSpotClear(lx, lz, radius, { allowNearRoad = false, roadPad = 0.65, ignoreHouses = false } = {}) {
          if (!isInsideMainWallLocal(lx, lz, -3.8)) return false;
          if (Math.hypot(lx - FOUNTAIN_LOCAL.lx, lz - FOUNTAIN_LOCAL.lz) < FOUNTAIN_LOCAL.r + radius + 1.4) return false;
          if (Math.hypot(lx - STATUE_PLAZA_LOCAL.lx, lz - STATUE_PLAZA_LOCAL.lz) < STATUE_PLAZA_LOCAL.poolR + radius + 3.5) return false;
          if (Math.hypot(lx - WAYPOINT_LOCAL.lx, lz - WAYPOINT_LOCAL.lz) < 6.2 + radius) return false;
          if (Math.hypot(lx - GATE_LOCAL.lx, lz - GATE_LOCAL.lz) < 10.5 && Math.abs(lx) < 11.5) return false;
          const hqBox = { lx: KNIGHTS_HQ_LOCAL.lx, lz: KNIGHTS_HQ_LOCAL.lz + 2, w: 66, d: 50, rot: KNIGHTS_HQ_LOCAL.rotY };
          if (obbOverlap2D({ lx, lz, w: radius * 2, d: radius * 2, rot: 0 }, hqBox, 1.0)) return false;
          for (const wm of WINDMILLS) {
            if (Math.hypot(lx - wm.lx, lz - wm.lz) < wm.padR + radius + 2.2) return false;
          }
          for (const ht of heroTrees) {
            if (Math.hypot(lx - ht.lx, lz - ht.lz) < (ht.planterRadius ?? 4.25) + radius + 1.35) return false;
          }
          for (const st of STAIRS) {
            const zMid = (st.zBottom + st.zTop) * 0.5;
            const zLen = Math.abs(st.zBottom - st.zTop) + 4.0;
            if (obbOverlap2D({ lx, lz, w: radius * 2, d: radius * 2, rot: 0 }, { lx: st.lx, lz: zMid, w: st.width + 2.0, d: zLen, rot: st.rotY || 0 }, 0.8)) {
              return false;
            }
          }
          for (const p of PARKS) {
            if (obbOverlap2D({ lx, lz, w: radius * 2, d: radius * 2, rot: 0 }, { lx: p.lx, lz: p.lz, w: p.w, d: p.d, rot: p.rotY || 0 }, 0.4)) {
              return false;
            }
          }
          if (!allowNearRoad) {
            for (const r of ROADS) {
              if (distToPolylineLocal(lx, lz, r.pts) < r.width * 0.5 + radius + roadPad) return false;
            }
          }
          if (!ignoreHouses) {
            if (overlapsAnyHouse(lx, lz, radius, 0.28)) return false;
            for (const sz of balconyStairZones) {
              if (obbOverlap2D({ lx, lz, w: radius * 2, d: radius * 2, rot: 0 }, sz, 0.25)) return false;
            }
            for (const dz of doorwayZones) {
              if (obbOverlap2D({ lx, lz, w: radius * 2, d: radius * 2, rot: 0 }, dz, 0.15)) return false;
            }
          }
          for (let i = 0; i < placedProps.length; i++) {
            const pp = placedProps[i];
            if (Math.hypot(lx - pp.lx, lz - pp.lz) < pp.r + radius + 0.18) return false;
          }
          return true;
        }

        function reserve(lx, lz, r, kind = 'prop') {
          placedProps.push({ lx, lz, r, kind });
        }

        // Strict placement helper that NEVER inserts inside any house footprint or hero tree planter
        function pushStrict(arr, item, radius) {
          if (overlapsAnyHouse(item.x, item.z, Math.min(radius, 0.45), 0.12)) return false;
          for (const ht of heroTrees) {
            if (Math.hypot(item.x - ht.lx, item.z - ht.lz) < (ht.planterRadius ?? 4.25) + Math.min(radius, 0.45) + 1.0) return false;
          }
          arr.push(item);
          return true;
        }

        const buckets = {
          crates: [],
          wagons: [],
          handCarts: [],
          fenceSingle: [],
          fenceExt1: [],
          fenceExt2: [],
          borderStraight: [],
          borderCorner: [],
          brick1: [],
          vine1: [],
          vine2: [],
          vine4: [],
          barrels: [],
          sacks: [],
          benches: [],
          stalls: [],
          tents: [],
          banners: [],
          lanterns: [],
          signposts: [],
        };
        let barrelCrateClusters = 0;

        // ====================================================================
        // ZONE 1: QUẢNG TRƯỜNG & ĐẠI LỘ (Stalls 12–16, Benches 14–18)
        // ====================================================================
        const stallPalette = ['#c4573a', '#446d8a', '#cfa052', '#527f59', '#9d4c48'];
        const tryPlaceBench = (bx, bz, ry) => {
          if (buckets.benches.length >= 18) return false;
          if (!isSpotClear(bx, bz, 0.85, { roadPad: 0.15 })) return false;
          if (!pushStrict(buckets.benches, { x: bx, y: getCityLocalGroundY(bx, bz), z: bz, ry, scale: 1.0 }, 0.72)) {
            return false;
          }
          reserve(bx, bz, 0.92, 'bench');
          return true;
        };

        // Inner & outer Fountain Square rings facing inward
        for (const rDist of [14.8, 17.8, 21.8]) {
          const count = rDist < 16 ? 8 : 10;
          for (let i = 0; i < count && buckets.benches.length < 18; i++) {
            const ang = (i / count) * Math.PI * 2 + rDist * 0.11;
            const bx = Math.cos(ang) * rDist;
            const bz = Math.sin(ang) * rDist;
            tryPlaceBench(bx, bz, Math.atan2(-bx, -bz));
          }
        }
        // Main boulevard, Statue Plaza & park edge benches
        const extraBenches = [
          { x: -11.4, z: 34, ry: 1.57 }, { x: 11.4, z: 34, ry: -1.57 },
          { x: -11.4, z: 64, ry: 1.57 }, { x: 11.4, z: 64, ry: -1.57 },
          { x: -11.4, z: 92, ry: 1.57 }, { x: 11.4, z: 92, ry: -1.57 },
          { x: -11.4, z: 120, ry: 1.57 }, { x: 11.4, z: 120, ry: -1.57 },
          { x: -14, z: -24, ry: 0 }, { x: 14, z: -24, ry: 0 },
          { x: -20, z: -124, ry: 0.55 }, { x: 20, z: -124, ry: -0.55 },
          { x: -28, z: -112, ry: 0.9 }, { x: 28, z: -112, ry: -0.9 },
          { x: -16, z: -60, ry: 1.57 }, { x: 16, z: -60, ry: -1.57 },
        ];
        for (const eb of extraBenches) tryPlaceBench(eb.x, eb.z, eb.ry);

        // Low stone border arcs flanking fountain square
        for (let i = 0; i < 16; i++) {
          const ang = (i / 16) * Math.PI * 2 + 0.12;
          const rx = Math.cos(ang) * 20.6;
          const rz = Math.sin(ang) * 20.6;
          if (Math.abs(rx) < 9.5 && rz > 14) continue;
          if (Math.abs(rz + 10) < 6.5 && Math.abs(rx) > 15) continue;
          const ry = Math.atan2(-rx, -rz);
          const item = { x: rx, y: getCityLocalGroundY(rx, rz) + 0.02, z: rz, ry, scale: 1.15 };
          if (i % 4 === 0) pushStrict(buckets.borderCorner, item, 0.5);
          else pushStrict(buckets.borderStraight, item, 0.5);
        }

        // Place 14–16 lively market stalls around Fountain Plaza, boulevard & courtyards
        const stallCandidates = [
          { x: -24.5, z: 18, ry: 0.72 }, { x: 24.5, z: 18, ry: -0.72 },
          { x: -24.0, z: 4, ry: 1.45 }, { x: 24.0, z: 4, ry: -1.45 },
          { x: -24.0, z: -12, ry: 1.12 }, { x: 24.0, z: -12, ry: -1.12 },
          { x: -18.5, z: -20, ry: 0.55 }, { x: 18.5, z: -20, ry: -0.55 },
          { x: -13.8, z: 42, ry: 1.57 }, { x: 13.8, z: 42, ry: -1.57 },
          { x: -13.8, z: 58, ry: 1.57 }, { x: 13.8, z: 58, ry: -1.57 },
          { x: -13.8, z: 76, ry: 1.57 }, { x: 13.8, z: 76, ry: -1.57 },
          { x: -13.8, z: 98, ry: 1.57 }, { x: 13.8, z: 98, ry: -1.57 },
          { x: -13.8, z: 118, ry: 1.57 }, { x: 13.8, z: 118, ry: -1.57 },
          { x: -13.8, z: 138, ry: 1.57 }, { x: 13.8, z: 138, ry: -1.57 },
          { x: -28.0, z: 26, ry: 0.78 }, { x: 28.0, z: 26, ry: -0.78 },
          { x: -32.0, z: 14, ry: 1.25 }, { x: 32.0, z: 14, ry: -1.25 },
        ];
        // Add open courtyard slots & Statue Plaza rim candidates
        for (let ci = 0; ci < (courtyardSlots?.length || 0); ci++) {
          const cs = courtyardSlots[ci];
          stallCandidates.push({ x: cs.lx, z: cs.lz, ry: detHash(ci * 17.3) * Math.PI * 2 });
        }
        for (let ai = 0; ai < 12; ai++) {
          const a = (ai / 12) * Math.PI * 2;
          stallCandidates.push({ x: Math.cos(a) * 30.5, z: Math.sin(a) * 30.5, ry: Math.atan2(-Math.cos(a), -Math.sin(a)) });
        }
        let stallIdx = 0;
        for (const sc of stallCandidates) {
          if (buckets.stalls.length >= 15) break;
          if (!isSpotClear(sc.x, sc.z, 1.85, { roadPad: 0.12 })) continue;
          const sy = getCityLocalGroundY(sc.x, sc.z);
          if (!pushStrict(buckets.stalls, {
            x: sc.x,
            y: sy,
            z: sc.z,
            ry: sc.ry,
            scale: 1.0,
            tint: stallPalette[stallIdx % stallPalette.length],
          }, 1.75)) continue;
          reserve(sc.x, sc.z, 1.95, 'stall');
          const dx = Math.cos(sc.ry) * 2.1;
          const dz = -Math.sin(sc.ry) * 2.1;
          const c1 = pushStrict(buckets.crates, { x: sc.x + dx, y: sy, z: sc.z + dz, ry: sc.ry + 0.3, scale: 0.92 }, 0.42);
          const b1 = pushStrict(buckets.barrels, { x: sc.x - dx * 0.95, y: sy, z: sc.z - dz * 0.95, ry: stallIdx * 0.8, scale: 1.0 }, 0.36);
          pushStrict(buckets.sacks, { x: sc.x - dx * 0.65, y: sy, z: sc.z - dz * 0.65 + 0.55, ry: stallIdx * 1.4, scale: 0.95 }, 0.34);
          if (c1 || b1) barrelCrateClusters++;
          stallIdx++;
        }

        // ====================================================================
        // ZONE 2: DOANH TRẠI NHỎ / KHO TIẾP TẾ (Barrack Camp 2–3 tents + fence!)
        // ====================================================================
        const tentCandidates = [
          { x: -34, z: 162, ry: 0.42 },
          { x: -46, z: 158, ry: 0.22 },
          { x: 38, z: 162, ry: -0.45 },
          { x: -24, z: 164, ry: 0.18 },
          { x: 26, z: 166, ry: -0.18 },
        ];
        // Dynamic scan of open pockets near Main Gate & side walls so camp ALWAYS exists!
        for (let lz = 172; lz >= 100; lz -= 8) {
          for (const lx of [-28, 28, -36, 36, -46, 46, -58, 58, -72, 72, -88, 88]) {
            tentCandidates.push({ x: lx, z: lz, ry: lx < 0 ? 0.36 : -0.36 });
          }
        }
        // Fallback scan along wide open northern/western/eastern courtyard pockets
        for (let ci = 0; ci < (courtyardSlots?.length || 0); ci++) {
          const cs = courtyardSlots[ci];
          tentCandidates.push({ x: cs.lx, z: cs.lz, ry: detHash(ci * 13.7) * Math.PI * 2 });
        }
        for (let r = 40; r <= 145; r += 12) {
          for (let ai = 0; ai < 16; ai++) {
            const ang = (ai / 16) * Math.PI * 2;
            tentCandidates.push({ x: Math.cos(ang) * r, z: Math.sin(ang) * r, ry: ang + 0.4 });
          }
        }
        const tentTints = ['#4a6f8a', '#557352', '#8c533c'];
        for (let i = 0; i < tentCandidates.length && buckets.tents.length < 3; i++) {
          const ca = tentCandidates[i];
          if (!isSpotClear(ca.x, ca.z, 2.35, { roadPad: 0.4 })) continue;
          if (distToPolylineLocal(ca.x, ca.z, ROADS[0].pts) < ROADS[0].width * 0.5 + 2.8) continue;
          const cy = getCityLocalGroundY(ca.x, ca.z);
          if (!pushStrict(buckets.tents, {
            x: ca.x,
            y: cy,
            z: ca.z,
            ry: ca.ry,
            scale: 0.96,
            tint: tentTints[buckets.tents.length % tentTints.length],
          }, 2.3)) continue;
          reserve(ca.x, ca.z, 2.6, 'tent');
          pushStrict(buckets.crates, { x: ca.x + 2.7, y: cy, z: ca.z + 1.5, ry: ca.ry + 0.3, scale: 0.96 }, 0.45);
          pushStrict(buckets.barrels, { x: ca.x + 3.6, y: cy, z: ca.z + 0.9, ry: i, scale: 1.05 }, 0.36);
          pushStrict(buckets.sacks, { x: ca.x + 2.3, y: cy, z: ca.z + 2.4, ry: i * 1.1, scale: 1.0 }, 0.34);
          barrelCrateClusters++;
        }

        // ====================================================================
        // ZONE 3: XE GỖ & WAGON (Guaranteed 16–22 wooden carts/wagons!)
        // ====================================================================
        const placeCartOrWagon = (cx, cz, ry, preferWagon = false, scaleMul = 1.0) => {
          const totalCarts = buckets.wagons.length + buckets.handCarts.length;
          if (totalCarts >= 22) return false;
          if (!isSpotClear(cx, cz, 1.75, { roadPad: 0.12 })) return false;
          const cy = getCityLocalGroundY(cx, cz);
          const useWagon = preferWagon && buckets.wagons.length < 7;
          const arr = useWagon ? buckets.wagons : buckets.handCarts;
          if (!pushStrict(arr, { x: cx, y: cy, z: cz, ry, scale: (useWagon ? 0.94 : 1.02) * scaleMul }, 1.45)) {
            return false;
          }
          reserve(cx, cz, 1.9, 'cart');
          return true;
        };

        const heroCartSpots = [
          { x: -13.5, z: 152, ry: 0.34, wagon: true },
          { x: 13.8, z: 146, ry: -0.46, wagon: true },
          { x: -13.2, z: 108, ry: 0.52, wagon: false },
          { x: 13.4, z: 86, ry: -0.38, wagon: false },
          { x: -13.0, z: 46, ry: 0.62, wagon: false },
          { x: 13.2, z: 44, ry: -0.58, wagon: false },
          { x: -34.0, z: 28, ry: 0.48, wagon: true },
          { x: 34.0, z: 28, ry: -0.52, wagon: true },
          { x: -24.0, z: 136, ry: 0.72, wagon: false },
          { x: 24.0, z: 136, ry: -0.68, wagon: false },
          { x: -38.0, z: 154, ry: 0.41, wagon: true },
          { x: 34.0, z: 156, ry: -0.44, wagon: false },
          { x: -22.0, z: -18, ry: 0.55, wagon: false },
          { x: 22.0, z: -18, ry: -0.55, wagon: false },
        ];
        for (const hs of heroCartSpots) {
          placeCartOrWagon(hs.x, hs.z, hs.ry, hs.wagon);
        }

        // Near Windmills (2–3 carts hauling flour!)
        for (let wi = 0; wi < WINDMILLS.length; wi++) {
          const wm = WINDMILLS[wi];
          const ang = wi * 1.1 + 0.6;
          placeCartOrWagon(
            wm.lx + Math.cos(ang) * (wm.padR + 4.2),
            wm.lz + Math.sin(ang) * (wm.padR + 4.2),
            ang + 0.42,
            wi === 0
          );
        }

        // Inside courtyardSlots & outside mod_workshop!
        for (let ci = 0; ci < (courtyardSlots?.length || 0); ci++) {
          if (buckets.wagons.length + buckets.handCarts.length >= 20) break;
          const cs = courtyardSlots[ci];
          const h = detHash(ci * 23.7 + 5.1);
          const ang = (h > 0.5 ? 1 : -1) * (0.28 + h * 0.48);
          placeCartOrWagon(cs.lx + (h - 0.5) * 2.2, cs.lz + (detHash(ci * 9.1) - 0.5) * 2.2, ang, ci % 3 === 0);
        }

        for (let i = 0; i < activeHouses.length; i++) {
          if (buckets.wagons.length + buckets.handCarts.length >= 22) break;
          const hb = activeHouses[i];
          if (hb.archId !== 'keep_watchtower' && hb.archId !== 'guild_l_wing') continue;
          const rot = hb.rot || 0;
          const fx = Math.sin(rot);
          const fz = Math.cos(rot);
          const rx = Math.cos(rot);
          const rz = -Math.sin(rot);
          const side = i % 2 === 0 ? 1 : -1;
          placeCartOrWagon(
            hb.lx + fx * (hb.d * 0.5 + 2.4) + rx * side * 2.6,
            hb.lz + fz * (hb.d * 0.5 + 2.4) + rz * side * 2.6,
            rot + side * 0.42,
            false
          );
        }

        if (buckets.wagons.length + buckets.handCarts.length < 18) {
          for (let r = 24; r <= 128 && buckets.wagons.length + buckets.handCarts.length < 19; r += 8) {
            for (let ai = 0; ai < 14; ai++) {
              const ang = (ai / 14) * Math.PI * 2 + r * 0.13;
              placeCartOrWagon(Math.cos(ang) * r, Math.sin(ang) * r, ang + 0.52, false);
              if (buckets.wagons.length + buckets.handCarts.length >= 19) break;
            }
          }
        }

        // ====================================================================
        // ZONE 4: CỤM THÙNG + KIỆN + BAO TẢI (65–95 clusters hugging walls & alleys!)
        // ====================================================================
        const placeBarrelCrateCluster = (lx, lz, yBase, rot, idxSeed) => {
          if (barrelCrateClusters >= 88) return false;
          const h = detHash(idxSeed * 19.3 + 4.1);
          const fx = Math.sin(rot);
          const fz = Math.cos(rot);
          let placedAny = false;
          if (buckets.crates.length < 120) {
            if (pushStrict(buckets.crates, { x: lx, y: yBase, z: lz, ry: rot + h * 0.5, scale: 0.86 + h * 0.18 }, 0.36)) {
              placedAny = true;
            }
          }
          if (buckets.barrels.length < 120) {
            if (pushStrict(buckets.barrels, { x: lx + fx * 0.86, y: yBase, z: lz + fz * 0.86, ry: h * Math.PI * 2, scale: 0.94 + h * 0.14 }, 0.32)) {
              placedAny = true;
            }
          }
          if (h > 0.36 && buckets.sacks.length < 95) {
            pushStrict(buckets.sacks, {
              x: lx - fx * 0.78,
              y: yBase,
              z: lz - fz * 0.78,
              ry: h * 3.1,
              scale: 0.88 + h * 0.18,
            }, 0.28);
          }
          if (h > 0.72 && buckets.crates.length < 120 && placedAny) {
            pushStrict(buckets.crates, {
              x: lx + 0.04,
              y: yBase + 0.86,
              z: lz - 0.04,
              ry: rot + 0.55,
              scale: 0.68,
            }, 0.34);
          }
          if (placedAny) {
            reserve(lx, lz, 0.76, 'cluster');
            barrelCrateClusters++;
            return true;
          }
          return false;
        };

        // Pass 1: Alley corner & courtyard slots
        for (let ai = 0; ai < (alleyCornerSlots?.length || 0); ai++) {
          const al = alleyCornerSlots[ai];
          if (!isSpotClear(al.lx, al.lz, 0.68, { roadPad: 0.25 })) continue;
          placeBarrelCrateCluster(al.lx, al.lz, getCityLocalGroundY(al.lx, al.lz), ai * 0.7, ai + 500);
        }
        for (let ci = 0; ci < (courtyardSlots?.length || 0); ci++) {
          const cs = courtyardSlots[ci];
          for (const off of [{ x: 2.2, z: -1.8 }, { x: -2.2, z: 1.8 }]) {
            if (!isSpotClear(cs.lx + off.x, cs.lz + off.z, 0.68, { roadPad: 0.25 })) continue;
            placeBarrelCrateCluster(cs.lx + off.x, cs.lz + off.z, getCityLocalGroundY(cs.lx + off.x, cs.lz + off.z), ci * 0.9, ci + 900);
          }
        }

        // Pass 2: Try ALL 4 wall flanks/rear corners of EVERY scaled house!
        for (let i = 0; i < activeHouses.length; i++) {
          const hb = activeHouses[i];
          const rot = hb.rot || 0;
          const rx = Math.cos(rot);
          const rz = -Math.sin(rot);
          const fx = Math.sin(rot);
          const fz = Math.cos(rot);
          const side = i % 2 === 0 ? 1 : -1;
          const yBase = hb.yBase ?? getCityLocalGroundY(hb.lx, hb.lz);

          const wallSpots = [
            { x: hb.lx + rx * side * (hb.w * 0.5 + 0.72) - fx * (hb.d * 0.14), z: hb.lz + rz * side * (hb.w * 0.5 + 0.72) - fz * (hb.d * 0.14) },
            { x: hb.lx - rx * side * (hb.w * 0.5 + 0.72) + fx * (hb.d * 0.08), z: hb.lz - rz * side * (hb.w * 0.5 + 0.72) + fz * (hb.d * 0.08) },
            { x: hb.lx - fx * (hb.d * 0.5 + 0.74) + rx * side * (hb.w * 0.28), z: hb.lz - fz * (hb.d * 0.5 + 0.74) + rz * side * (hb.w * 0.28) },
            { x: hb.lx - fx * (hb.d * 0.5 + 0.74) - rx * side * (hb.w * 0.28), z: hb.lz - fz * (hb.d * 0.5 + 0.74) - rz * side * (hb.w * 0.28) },
          ];
          for (let wi = 0; wi < wallSpots.length && barrelCrateClusters < 84; wi++) {
            const ws = wallSpots[wi];
            if (isSpotClear(ws.x, ws.z, 0.56, { roadPad: 0.22 })) {
              if (placeBarrelCrateCluster(ws.x, ws.z, yBase, rot, i * 4 + wi)) break;
            }
          }

          if (i % 5 === 0 && buckets.brick1.length < 32) {
            const brx = hb.lx - rx * side * (hb.w * 0.48 + 0.85) - fx * (hb.d * 0.48 + 0.55);
            const brz = hb.lz - rz * side * (hb.w * 0.48 + 0.85) - fz * (hb.d * 0.48 + 0.55);
            if (isSpotClear(brx, brz, 0.45, { roadPad: 0.4 })) {
              pushStrict(buckets.brick1, { x: brx, y: yBase + 0.04, z: brz, ry: detHash(i * 7.7) * Math.PI * 2, scale: 1.15 }, 0.36);
            }
          }

          if ((hb.archId === 'keep_watchtower' || hb.archId === 'inn_u_court' || hb.type === 'D') && buckets.signposts.length < 14) {
            const sgx = hb.lx + fx * (hb.d * 0.5 + 2.0) + rx * side * (hb.w * 0.35);
            const sgz = hb.lz + fz * (hb.d * 0.5 + 2.0) + rz * side * (hb.w * 0.35);
            if (isSpotClear(sgx, sgz, 0.55, { roadPad: 0.3 })) {
              if (pushStrict(buckets.signposts, { x: sgx, y: yBase, z: sgz, ry: rot, scale: 1.0 }, 0.45)) {
                reserve(sgx, sgz, 0.55, 'sign');
              }
            }
          }

          if (i % 3 === 0 && (buckets.vine1.length + buckets.vine2.length + buckets.vine4.length) < 34) {
            const vx = hb.lx - fx * (hb.d * 0.5 + 0.14);
            const vz = hb.lz - fz * (hb.d * 0.5 + 0.14);
            const pick = i % 9 === 0 ? buckets.vine1 : i % 6 === 0 ? buckets.vine2 : buckets.vine4;
            pick.push({ x: vx, y: yBase + 3.2, z: vz, ry: rot + Math.PI, scale: 0.92 + detHash(i * 11.2) * 0.25 });
          }
        }

        // Pass 3: Curbside & retaining-wall supply clusters to guarantee 65–88 total clusters
        if (barrelCrateClusters < 72) {
          for (let lz = 166; lz >= -130 && barrelCrateClusters < 76; lz -= 14) {
            for (const lx of [-11.8, 11.8, -14.2, 14.2]) {
              if (barrelCrateClusters >= 76) break;
              if (isSpotClear(lx, lz, 0.62, { roadPad: 0.1 })) {
                placeBarrelCrateCluster(lx, lz, getCityLocalGroundY(lx, lz), lx < 0 ? 0.4 : -0.4, lz + lx * 7);
              }
            }
          }
          for (let r = 26; r <= 145 && barrelCrateClusters < 76; r += 10) {
            for (let ai = 0; ai < 18 && barrelCrateClusters < 76; ai++) {
              const ang = (ai / 18) * Math.PI * 2 + r * 0.07;
              const cx = Math.cos(ang) * r;
              const cz = Math.sin(ang) * r;
              if (isSpotClear(cx, cz, 0.62, { roadPad: 0.2 })) {
                placeBarrelCrateCluster(cx, cz, getCityLocalGroundY(cx, cz), ang, r * 11 + ai);
              }
            }
          }
        }

        // Retaining wall vines along Tier 2 south masonry wall
        for (let lx = -132; lx <= 132; lx += 16) {
          if (Math.abs(lx) < 16 || Math.abs(lx + 76) < 11 || Math.abs(lx - 76) < 11) continue;
          const pick = Math.abs(lx) % 32 === 0 ? buckets.vine1 : buckets.vine2;
          pick.push({ x: lx, y: tier2Y - 1.15, z: TIER2_RETAINING_Z + 1.35, ry: 0, scale: 1.05 });
        }

        // Low wooden fence runs along terrace lip & gate barrack camp edges
        const fenceRuns = [
          { xStart: -116, z: TIER2_RETAINING_Z + 2.6, count: 6, step: 2.05, ry: 0, y: tier1Y },
          { xStart: 28, z: TIER2_RETAINING_Z + 2.6, count: 6, step: 2.05, ry: 0, y: tier1Y },
          { xStart: 88, z: TIER2_RETAINING_Z + 2.6, count: 5, step: 2.05, ry: 0, y: tier1Y },
          { xStart: -52, z: 168, count: 5, step: 2.05, ry: 0.14, y: tier1Y },
          { xStart: 30, z: 168, count: 5, step: 2.05, ry: -0.14, y: tier1Y },
        ];
        for (let ri = 0; ri < fenceRuns.length; ri++) {
          const fr = fenceRuns[ri];
          for (let k = 0; k < fr.count; k++) {
            const fx = fr.xStart + Math.cos(fr.ry) * k * fr.step;
            const fz = fr.z - Math.sin(fr.ry) * k * fr.step;
            if (!isSpotClear(fx, fz, 0.85, { roadPad: 0.4 })) continue;
            const item = { x: fx, y: getCityLocalGroundY(fx, fz), z: fz, ry: fr.ry, scale: 1.0 };
            if (k === 0) pushStrict(buckets.fenceSingle, item, 0.7);
            else if (k % 2 === 1) pushStrict(buckets.fenceExt1, item, 0.7);
            else pushStrict(buckets.fenceExt2, item, 0.7);
            reserve(fx, fz, 0.7, 'fence');
          }
        }

        // Banners flanking gate, fountain square & central stairs
        const bannerSpots = [
          { x: -11.5, z: 174, ry: 0, tint: '#3d7c94' },
          { x: 11.5, z: 174, ry: Math.PI, tint: '#3d7c94' },
          { x: -11.2, z: 120, ry: 0, tint: '#c9933c' },
          { x: 11.2, z: 120, ry: Math.PI, tint: '#c9933c' },
          { x: -11.2, z: 62, ry: 0, tint: '#3d7c94' },
          { x: 11.2, z: 62, ry: Math.PI, tint: '#3d7c94' },
          { x: -12.5, z: -26, ry: 0, tint: '#b5563c' },
          { x: 12.5, z: -26, ry: Math.PI, tint: '#b5563c' },
          { x: -11.5, z: -48, ry: 0, tint: '#3d7c94' },
          { x: 11.5, z: -48, ry: Math.PI, tint: '#3d7c94' },
        ];
        for (const bs of bannerSpots) {
          pushStrict(buckets.banners, {
            x: bs.x,
            y: getCityLocalGroundY(bs.x, bs.z),
            z: bs.z,
            ry: bs.ry,
            scale: 1.0,
            tint: bs.tint,
          }, 0.35);
        }

        // ====================================================================
        // ZONE 5: CỘT ĐÈN LỒNG DỌC ĐẠI LỘ (ZERO PointLight — emissive glass only!)
        // ====================================================================
        for (let lz = 30; lz <= 168; lz += 23) {
          pushStrict(buckets.lanterns, { x: -9.2, y: getCityLocalGroundY(-9.2, lz), z: lz, ry: Math.PI * 0.5, scale: 1.0 }, 0.3);
          pushStrict(buckets.lanterns, { x: 9.2, y: getCityLocalGroundY(9.2, lz), z: lz, ry: -Math.PI * 0.5, scale: 1.0 }, 0.3);
        }
        for (const lx of [-34, -22, 22, 34]) {
          pushStrict(buckets.lanterns, { x: lx, y: getCityLocalGroundY(lx, -4.2), z: -4.2, ry: Math.PI, scale: 0.96 }, 0.3);
        }
        for (const lx of [-66, -34, 34, 66]) {
          pushStrict(buckets.lanterns, { x: lx, y: getCityLocalGroundY(lx, -44.2), z: -44.2, ry: Math.PI, scale: 0.98 }, 0.3);
        }
        for (const lz of [-66, -92]) {
          pushStrict(buckets.lanterns, { x: -9.2, y: getCityLocalGroundY(-9.2, lz), z: lz, ry: Math.PI * 0.5, scale: 1.0 }, 0.3);
          pushStrict(buckets.lanterns, { x: 9.2, y: getCityLocalGroundY(9.2, lz), z: lz, ry: -Math.PI * 0.5, scale: 1.0 }, 0.3);
        }

        // ====================================================================
        // BUILD ALL INSTANCEDMESHES (Target: <= 25 draw calls, <= 120k tris!)
        // ====================================================================
        clearGroupChildren();

        const loadedGltfNames = [];
        const fallbackNames = [];

        const addGltfBucket = (fileName, transforms, { vineHang = false } = {}) => {
          const entry = loadedGltfs.get(fileName);
          if (!entry || !transforms || transforms.length === 0) return false;
          const offsetY = vineHang ? -entry.maxY + 0.1 : -entry.minY - SINK_M;
          const ok = addInstancedProp({
            name: fileName,
            source: 'repo_gltf',
            geometry: entry.geometry,
            material: entry.material,
            transforms,
            sizeTier: entry.spec.sizeTier,
            castShadow: entry.spec.castShadow,
            cullDist: entry.spec.cullDist,
            minYOffset: offsetY,
            trisOverride: entry.tris,
          });
          if (ok) loadedGltfNames.push(fileName);
          return Boolean(ok);
        };

        const matSmallProc = makeProcMaterial({ tag: 'small', cullTier: 'propSmall' });
        const matLargeProc = makeProcMaterial({ tag: 'large', cullTier: 'propLarge' });
        const matBannerCloth = makeProcMaterial({
          tag: 'banner_cloth',
          cullTier: 'propLarge',
          wind: { amp: 0.16, freq: 2.3, worldScale: 0.14, mode: 'flag' },
        });

        const matLanternGlass = new THREE.MeshLambertMaterial({
          name: 'MI_CityLanternGlass',
          color: new THREE.Color('#efe4b8'),
          emissive: new THREE.Color('#ffbe55'),
          emissiveIntensity: 0.12,
        });
        applyStylizedShader(matLanternGlass, {
          cullTier: 'propLarge',
          heightFog: true,
          cacheTag: 'cprop_lantern_glass',
        });
        ownedMaterials.add(matLanternGlass);
        lanternGlassMaterials.push(matLanternGlass);

        // Crates: real glTF OR fallback wooden crate
        if (!addGltfBucket('Prop_Crate.gltf', buckets.crates) && procDefs.fallback_crate) {
          addInstancedProp({
            name: 'fallback_crate',
            source: 'fallback',
            geometry: procDefs.fallback_crate.geo,
            material: matSmallProc,
            transforms: buckets.crates,
            sizeTier: 'small',
            castShadow: false,
            cullDist: SMALL_CULL_DIST,
            minYOffset: -procDefs.fallback_crate.minY - SINK_M,
          });
          fallbackNames.push('fallback_crate');
        }

        // Wagons: real Prop_Wagon.gltf OR fallback 4-wheel wagon
        if (!addGltfBucket('Prop_Wagon.gltf', buckets.wagons) && procDefs.fallback_wagon_4w) {
          addInstancedProp({
            name: 'fallback_wagon_4w',
            source: 'fallback',
            geometry: procDefs.fallback_wagon_4w.geo,
            material: matLargeProc,
            transforms: buckets.wagons,
            sizeTier: 'large',
            castShadow: true,
            cullDist: LARGE_CULL_DIST,
            minYOffset: -procDefs.fallback_wagon_4w.minY - SINK_M,
          });
          fallbackNames.push('fallback_wagon_4w');
        }

        // Guaranteed 2-wheel loaded wooden hand carts (8 spoked wheels!)
        if (buckets.handCarts.length > 0 && procDefs.fallback_wooden_cart) {
          addInstancedProp({
            name: 'fallback_wooden_cart',
            source: 'fallback',
            geometry: procDefs.fallback_wooden_cart.geo,
            material: matLargeProc,
            transforms: buckets.handCarts,
            sizeTier: 'large',
            castShadow: true,
            cullDist: LARGE_CULL_DIST,
            minYOffset: -procDefs.fallback_wooden_cart.minY - SINK_M,
          });
          fallbackNames.push('fallback_wooden_cart');
        }

        // Fences: real glTF OR merged fallback low wooden fence
        const anyFenceLoaded =
          addGltfBucket('Prop_WoodenFence_Single.gltf', buckets.fenceSingle) |
          addGltfBucket('Prop_WoodenFence_Extension1.gltf', buckets.fenceExt1) |
          addGltfBucket('Prop_WoodenFence_Extension2.gltf', buckets.fenceExt2);
        if (!anyFenceLoaded && procDefs.fallback_fence) {
          const allFences = [...buckets.fenceSingle, ...buckets.fenceExt1, ...buckets.fenceExt2];
          addInstancedProp({
            name: 'fallback_fence',
            source: 'fallback',
            geometry: procDefs.fallback_fence.geo,
            material: matLargeProc,
            transforms: allFences,
            sizeTier: 'large',
            castShadow: false,
            cullDist: LARGE_CULL_DIST,
            minYOffset: -procDefs.fallback_fence.minY - SINK_M,
          });
          fallbackNames.push('fallback_fence');
        }

        addGltfBucket('Prop_ExteriorBorder_Straight1.gltf', buckets.borderStraight);
        addGltfBucket('Prop_ExteriorBorder_Corner.gltf', buckets.borderCorner);
        addGltfBucket('Prop_Brick1.gltf', buckets.brick1);
        addGltfBucket('Prop_Vine1.gltf', buckets.vine1, { vineHang: true });
        addGltfBucket('Prop_Vine2.gltf', buckets.vine2, { vineHang: true });
        addGltfBucket('Prop_Vine4.gltf', buckets.vine4, { vineHang: true });

        // Fallback companion meshes (barrels, sacks, benches, stalls, barrack tents, banners, lanterns, signposts)
        const addFallback = (key, material, transforms, extra = {}) => {
          const def = procDefs[key];
          if (!def || !transforms || transforms.length === 0) return;
          addInstancedProp({
            name: key,
            source: 'fallback',
            geometry: def.geo,
            material,
            transforms,
            sizeTier: def.sizeTier,
            castShadow: def.castShadow,
            cullDist: def.cullDist,
            minYOffset: extra.noMinY ? -SINK_M : -def.minY - SINK_M,
          });
          fallbackNames.push(key);
        };

        addFallback('fallback_barrel', matSmallProc, buckets.barrels);
        addFallback('proc_sack', matSmallProc, buckets.sacks);
        addFallback('proc_bench', matSmallProc, buckets.benches);
        addFallback('fallback_market_stall', matLargeProc, buckets.stalls);
        addFallback('fallback_barrack_tent', matLargeProc, buckets.tents);
        addFallback('proc_banner_pole', matLargeProc, buckets.banners.map((b) => ({ x: b.x, y: b.y, z: b.z, ry: b.ry, scale: b.scale })));
        addFallback('proc_banner_cloth', matBannerCloth, buckets.banners, { noMinY: true });
        if (deferLanterns) {
          if (typeof onLanternPositions === 'function' && buckets.lanterns.length > 0) {
            onLanternPositions(buckets.lanterns);
          }
        } else {
          addFallback('proc_street_lantern_post', matLargeProc, buckets.lanterns);
          addFallback('proc_street_lantern_glass', matLanternGlass, buckets.lanterns, { noMinY: true });
        }
        addFallback('proc_signpost', matSmallProc, buckets.signposts);

        // Automated house overlap verification (`insideHouseOverlapCount === 0`!)
        let insideHouseOverlapCount = 0;
        const allCheckArrays = [
          buckets.crates,
          buckets.wagons,
          buckets.handCarts,
          buckets.barrels,
          buckets.sacks,
          buckets.benches,
          buckets.stalls,
          buckets.tents,
          buckets.signposts,
          buckets.lanterns,
        ];
        for (const arr of allCheckArrays) {
          for (let i = 0; i < arr.length; i++) {
            if (overlapsAnyHouse(arr[i].x, arr[i].z, 0.25, 0.0)) {
              insideHouseOverlapCount++;
            }
          }
        }

        summaryCounts = {
          cartCount: buckets.wagons.length + buckets.handCarts.length,
          barrelCrateClusters,
          stallCount: buckets.stalls.length,
          benchCount: buckets.benches.length,
          barrackTentCount: buckets.tents.length,
          insideHouseOverlapCount,
          loadedGltfNames,
          fallbackNames,
        };

        cityRoot.add(group);
        isMounted = true;
        isLoaded = true;

        if (renderer && renderer.shadowMap) {
          renderer.shadowMap.needsUpdate = true;
        }
        if (renderer && scene && camera && typeof renderer.compile === 'function') {
          try {
            renderer.compile(scene, camera);
          } catch {
            // Ignore compile errors in headless contexts
          }
        }
        return getAudit();
      } catch (err) {
        console.error('[CITY_PROPS_ERROR]', err);
        return getAudit();
      }
    })();

    return loadPromise;
  }

  /**
   * Sync nighttime lantern emissive glow ONLY (ZERO PointLights!).
   */
  function syncTimeOfDay(presetId) {
    const isNight = presetId === 'night';
    const isGolden = presetId === 'golden' || presetId === 'sunset';
    for (let i = 0; i < lanternGlassMaterials.length; i++) {
      const m = lanternGlassMaterials[i];
      if (!m || !m.emissive) continue;
      if (isNight) {
        m.color.set('#ffe09a');
        m.emissive.set('#ffb84d');
        m.emissiveIntensity = 2.6;
      } else if (isGolden) {
        m.color.set('#f6d790');
        m.emissive.set('#ffbb52');
        m.emissiveIntensity = 1.35;
      } else {
        m.color.set('#d8d2ba');
        m.emissive.set('#000000');
        m.emissiveIntensity = 0.0;
      }
    }
  }

  function listCityPropCandidates() {
    if (typeof console !== 'undefined' && typeof console.table === 'function') {
      console.table(candidateRows);
    }
    return candidateRows.slice();
  }

  function getAudit({ drawCallsSceneMain = 0, fps = 0 } = {}) {
    return {
      isMounted,
      isLoaded,
      discoverySource: discoveryInfo.source,
      rootFoldersOutsideBuilding: rootCheckInfo.rootFoldersOutsideBuilding || [],
      loadedGltfNames: summaryCounts.loadedGltfNames,
      fallbackNames: summaryCounts.fallbackNames,
      cartCount: summaryCounts.cartCount,
      barrelCrateClusters: summaryCounts.barrelCrateClusters,
      stallCount: summaryCounts.stallCount,
      benchCount: summaryCounts.benchCount,
      barrackTentCount: summaryCounts.barrackTentCount,
      insideHouseOverlapCount: summaryCounts.insideHouseOverlapCount,
      propInstancedDrawCalls: propDrawCalls,
      propTotalTriangles: totalPropsTris,
      propSmallTriangles: smallPropsTris,
      propLargeTriangles: largePropsTris,
      drawCallsSceneMain,
      shaderCompileErrors: checkRendererProgramErrors(renderer),
      fps: Math.round(fps),
      props: propAuditRows.slice(),
    };
  }

  function runCityPropsAudit(runtime = {}) {
    const audit = getAudit(runtime);
    if (typeof console !== 'undefined' && typeof console.table === 'function') {
      console.table([
        {
          rootFoldersOutsideBuilding: audit.rootFoldersOutsideBuilding.join(', ') || '(none)',
          loadedGltfCount: audit.loadedGltfNames.length,
          fallbackCount: audit.fallbackNames.length,
          cartCount: audit.cartCount,
          barrelCrateClusters: audit.barrelCrateClusters,
          stallCount: audit.stallCount,
          barrackTentCount: audit.barrackTentCount,
          insideHouseOverlapCount: audit.insideHouseOverlapCount,
          propInstancedDrawCalls: audit.propInstancedDrawCalls,
          propTotalTriangles: audit.propTotalTriangles,
          drawCallsSceneMain: audit.drawCallsSceneMain,
          shaderCompileErrors: audit.shaderCompileErrors,
          fps: audit.fps,
        },
      ]);
      if (audit.props.length > 0) console.table(audit.props);
    }
    if (typeof window !== 'undefined') {
      window.__cityPropsAudit = audit;
    }
    return audit;
  }

  function dispose() {
    clearGroupChildren();
    for (const g of ownedGeometries) {
      if (g && typeof g.dispose === 'function') g.dispose();
    }
    ownedGeometries.clear();
    for (const m of ownedMaterials) {
      if (m && typeof m.dispose === 'function') m.dispose();
    }
    ownedMaterials.clear();
    lanternGlassMaterials.length = 0;
    if (group.parent) group.parent.remove(group);
  }

  return {
    group,
    mountCityProps,
    syncTimeOfDay,
    listCityPropCandidates,
    getAudit,
    runCityPropsAudit,
    dispose,
  };
}
