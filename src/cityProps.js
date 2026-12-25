import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  KIT_CORE_34_FILES,
  KIT_REPO_RAW_BASE,
  normalizeAssetUrl,
  buildKitFileUrl,
} from './kitHouseBuilder.js';
import { applyStylizedShader, checkRendererProgramErrors } from './shaders.js';
import { getTerrainHeight } from './terrain.js';
import {
  cityLocalToWorld,
  cityLocalAngleToWorld,
  ROADS,
  PARKS,
  STAIRS,
  FOUNTAIN_LOCAL,
  STATUE_PLAZA_LOCAL,
  KNIGHTS_HQ_LOCAL,
  WINDMILLS,
  TIER2_RETAINING_Z,
  TIER2_POLYGON_LOCAL,
  WAYPOINT_LOCAL,
  GATE_LOCAL,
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
  /(prop|barrel|crate|box|cart|wagon|wheel|stall|market|bench|table|chair|fence|wall_low|post|lantern|lamp|torch|sign|well|sack|bag|wood|log|hay|forge|anvil|weapon|barrack|tent|banner|flag|pot|vase|bucket|border|brick|vine)/i;

const CORE_34_SET = new Set(KIT_CORE_34_FILES);

// Exact verified prop .gltf candidates inside `building/Medieval Village MegaKit[Standard]/glTF`
// (excluding the 34 core house pieces already loaded by `kitHouseBuilder.js`).
// Used strictly as an offline/fresh-storage fallback matching the real repo listing.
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
  'Roof_Log.gltf',
  'Corner_ExteriorWide_Wood.gltf',
  'Floor_WoodDark.gltf',
  'Floor_WoodDark_Half1.gltf',
  'Floor_Brick.gltf',
];

// Curated 13 real `.gltf` props selected after inspecting Box3 & triangle counts.
// (`Prop_MetalFence_Ornament`: 3988 tris and `Prop_MetalFence_Simple`: 2744 tris are excluded from scatter.)
export const SELECTED_GLTF_PROPS = [
  { fileName: 'Prop_Crate.gltf', sizeTier: 'small', castShadow: false, cullDist: 105 },
  { fileName: 'Prop_Wagon.gltf', sizeTier: 'large', castShadow: true, cullDist: 185 },
  { fileName: 'Prop_WoodenFence_Single.gltf', sizeTier: 'large', castShadow: true, cullDist: 185 },
  { fileName: 'Prop_WoodenFence_Extension1.gltf', sizeTier: 'large', castShadow: true, cullDist: 185 },
  { fileName: 'Prop_WoodenFence_Extension2.gltf', sizeTier: 'large', castShadow: false, cullDist: 185 },
  { fileName: 'Prop_ExteriorBorder_Straight1.gltf', sizeTier: 'small', castShadow: false, cullDist: 105 },
  { fileName: 'Prop_ExteriorBorder_Corner.gltf', sizeTier: 'small', castShadow: false, cullDist: 105 },
  { fileName: 'Prop_Brick1.gltf', sizeTier: 'small', castShadow: false, cullDist: 105 },
  { fileName: 'Prop_Brick2.gltf', sizeTier: 'small', castShadow: false, cullDist: 105 },
  { fileName: 'Prop_Vine1.gltf', sizeTier: 'small', castShadow: false, cullDist: 105 },
  { fileName: 'Prop_Vine2.gltf', sizeTier: 'small', castShadow: false, cullDist: 105 },
  { fileName: 'Prop_Vine4.gltf', sizeTier: 'small', castShadow: false, cullDist: 105 },
  { fileName: 'Corner_ExteriorWide_Wood.gltf', sizeTier: 'large', castShadow: false, cullDist: 185 },
];

const MAX_CONCURRENCY = 6;
const SINK_M = 0.04;

// Pre-allocated math helpers for zero GC inside placement loops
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
    // Storage disabled
  }
  return null;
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
        rootFoldersOutsideBuilding: ['rate_limited_403 (check Props/, enviroment/ manually)'],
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

/**
 * Prepare a geometry safely for `mergeGeometries` (non-indexed, position+normal+uv, optional color).
 */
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
  // Keep strictly matching attribute set so mergeGeometries never fails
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
// ULTRA-LIGHT PROCEDURAL COMPANION PROP GEOMETRIES
// (honestly tagged `source: 'procedural'` in audit — fills barrel, sack, bench,
//  market stall, guard tent, banner, street lantern & signpost roles that do not
//  exist as `.gltf` files inside `building/Medieval Village MegaKit[Standard]/glTF`).
// ============================================================================
function createBarrelGeo() {
  const parts = [
    // Bulged oak stave body (8 sides for low poly crisp pixel-art read)
    buildPartCyl(0.32, 0.35, 0.48, 8, 0, 0.24, 0, '#7a5233'),
    buildPartCyl(0.35, 0.31, 0.48, 8, 0, 0.72, 0, '#855a39'),
    // Dark recessed lid + rim
    buildPartCyl(0.28, 0.28, 0.04, 8, 0, 0.95, 0, '#5a3a22'),
    // Two forged iron hoops
    buildPartCyl(0.358, 0.362, 0.06, 8, 0, 0.22, 0, '#3a3d42'),
    buildPartCyl(0.356, 0.348, 0.06, 8, 0, 0.74, 0, '#3a3d42'),
  ];
  return mergeSafe(parts);
}

function createSackGeo() {
  const parts = [
    buildPartCyl(0.24, 0.32, 0.44, 6, 0, 0.22, 0, '#b99f77'),
    buildPartCyl(0.11, 0.25, 0.28, 6, 0, 0.54, 0, '#c4ab83'),
    buildPartCyl(0.09, 0.12, 0.06, 6, 0, 0.67, 0, '#6e4f33'), // rope tie
    buildPartCyl(0.15, 0.08, 0.12, 6, 0, 0.74, 0, '#cbb48e'), // folded mouth
  ];
  return mergeSafe(parts);
}

function createBenchGeo() {
  const parts = [
    // Seat planks
    buildPartBox(1.85, 0.08, 0.44, 0, 0.46, 0, '#7d5536'),
    buildPartBox(1.85, 0.05, 0.12, 0, 0.49, 0.16, '#8b613f'),
    // Backrest bar + uprights
    buildPartBox(1.85, 0.24, 0.06, 0, 0.80, -0.22, '#7a5233', -0.14, 0, 0),
    buildPartBox(0.10, 0.88, 0.10, -0.78, 0.44, -0.19, '#533722'),
    buildPartBox(0.10, 0.88, 0.10, 0.78, 0.44, -0.19, '#533722'),
    // Front legs + cross stretchers
    buildPartBox(0.10, 0.46, 0.10, -0.78, 0.23, 0.17, '#533722'),
    buildPartBox(0.10, 0.46, 0.10, 0.78, 0.23, 0.17, '#533722'),
    buildPartBox(0.08, 0.08, 0.42, -0.78, 0.18, -0.01, '#4a311e'),
    buildPartBox(0.08, 0.08, 0.42, 0.78, 0.18, -0.01, '#4a311e'),
  ];
  return mergeSafe(parts);
}

function createMarketStallGeo() {
  const parts = [
    // 4 timber posts (rear taller for sloped awning)
    buildPartBox(0.16, 2.75, 0.16, -1.62, 1.375, -0.92, '#5a3a22'),
    buildPartBox(0.16, 2.75, 0.16, 1.62, 1.375, -0.92, '#5a3a22'),
    buildPartBox(0.16, 2.28, 0.16, -1.62, 1.14, 0.92, '#5a3a22'),
    buildPartBox(0.16, 2.28, 0.16, 1.62, 1.14, 0.92, '#5a3a22'),
    // Front counter box + plank top + rear shelf
    buildPartBox(3.15, 0.92, 0.78, 0, 0.46, 0.56, '#7a5233'),
    buildPartBox(3.40, 0.10, 0.94, 0, 0.96, 0.58, '#9a6e47'),
    buildPartBox(3.15, 0.08, 0.52, 0, 0.92, -0.62, '#6b472b'),
    // Cross lintels
    buildPartBox(3.45, 0.14, 0.14, 0, 2.72, -0.92, '#4a301d'),
    buildPartBox(3.45, 0.14, 0.14, 0, 2.25, 0.92, '#4a301d'),
    // Striped canvas roof awning (white neutral stripes — tinted cleanly per instance via setColorAt!)
    buildPartBox(3.86, 0.09, 2.48, 0, 2.55, 0.06, '#ece5d6', 0.24, 0, 0),
    buildPartBox(0.68, 0.11, 2.50, -1.24, 2.56, 0.06, '#b8b8b8', 0.24, 0, 0),
    buildPartBox(0.68, 0.11, 2.50, 0.0, 2.56, 0.06, '#b8b8b8', 0.24, 0, 0),
    buildPartBox(0.68, 0.11, 2.50, 1.24, 2.56, 0.06, '#b8b8b8', 0.24, 0, 0),
    // Front hanging valance trim
    buildPartBox(3.86, 0.28, 0.06, 0, 2.16, 1.26, '#d9d0be'),
    // Goods props baked on counter (tiny low-poly produce boxes)
    buildPartBox(0.56, 0.22, 0.48, -0.95, 1.12, 0.58, '#c89b46'),
    buildPartBox(0.56, 0.22, 0.48, 0.0, 1.12, 0.58, '#b85c3a'),
    buildPartBox(0.56, 0.22, 0.48, 0.95, 1.12, 0.58, '#6a9652'),
  ];
  return mergeSafe(parts);
}

function createGuardTentGeo() {
  const parts = [
    // Raised timber corner posts
    buildPartBox(0.20, 2.45, 0.20, -2.15, 1.225, -2.15, '#593922'),
    buildPartBox(0.20, 2.45, 0.20, 2.15, 1.225, -2.15, '#593922'),
    buildPartBox(0.20, 2.45, 0.20, -2.15, 1.225, 2.15, '#593922'),
    buildPartBox(0.20, 2.45, 0.20, 2.15, 1.225, 2.15, '#593922'),
    // Back & side half-canvas skirts (leaving +Z front open for guard shelter read)
    buildPartBox(4.30, 2.25, 0.14, 0, 1.125, -2.12, '#d5ccb8'),
    buildPartBox(0.14, 2.25, 4.25, -2.12, 1.125, 0, '#cdc3ae'),
    buildPartBox(0.14, 2.25, 4.25, 2.12, 1.125, 0, '#cdc3ae'),
    // Peaked canvas roof (tinted via instanceColor — e.g. Mondstadt guard slate-teal!)
    buildPartBox(3.15, 0.14, 5.10, -1.22, 3.02, 0, '#ece6d8', 0, 0, 0.48),
    buildPartBox(3.15, 0.14, 5.10, 1.22, 3.02, 0, '#ece6d8', 0, 0, -0.48),
    // Ridge beam + finial flagpole
    buildPartBox(0.24, 0.22, 5.15, 0, 3.68, 0, '#4f331e'),
    buildPartCyl(0.05, 0.06, 1.35, 6, 0, 4.35, 2.25, '#4f331e'),
    // Tiny interior table bench
    buildPartBox(1.90, 0.10, 0.90, 0, 0.78, -0.95, '#7c5335'),
    buildPartBox(0.14, 0.78, 0.14, -0.80, 0.39, -0.95, '#533722'),
    buildPartBox(0.14, 0.78, 0.14, 0.80, 0.39, -0.95, '#533722'),
  ];
  return mergeSafe(parts);
}

function createBannerPoleGeo() {
  const parts = [
    buildPartCyl(0.07, 0.10, 4.4, 6, 0, 2.2, 0, '#543823'),
    buildPartBox(0.46, 0.16, 0.46, 0, 0.08, 0, '#6c7075'), // stone base plinth
    buildPartBox(0.95, 0.09, 0.09, 0.46, 4.18, 0, '#4a311e'), // crossbar arm
    buildPartCyl(0.03, 0.11, 0.28, 6, 0, 4.52, 0, '#cfa24a'), // gold finial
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
    buildPartBox(0.42, 0.22, 0.42, 0, 0.11, 0, '#6e7278'), // stone curb footing
    buildPartBox(0.18, 3.95, 0.18, 0, 2.18, 0, '#463224'), // timber upright
    buildPartBox(0.12, 0.12, 0.82, 0, 4.02, 0.34, '#3d2c1f'), // horizontal hanger arm
    buildPartBox(0.10, 0.62, 0.10, 0, 3.74, 0.18, '#3d2c1f', -0.78, 0, 0), // diagonal brace
    buildPartBox(0.38, 0.09, 0.38, 0, 3.90, 0.68, '#2f3237'), // iron lantern cap
    buildPartBox(0.30, 0.06, 0.30, 0, 3.42, 0.68, '#2f3237'), // iron bottom tray
    buildPartCyl(0.03, 0.03, 0.16, 4, 0, 3.98, 0.68, '#2f3237'), // chain link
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
    buildPartBox(0.76, 0.46, 0.06, 0.56, 2.18, 0, '#b9935f'), // hanging wooden sign plaque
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
} = {}) {
  const group = new THREE.Group();
  group.name = 'city_props_instanced_system';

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

  // Reusable shared Lambert vertex-color materials for companion procedural props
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

  /**
   * Build one `THREE.InstancedMesh` for a prop geometry + material + transform array.
   */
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
    im.receiveShadow = false; // save fragment cost on integrated GPUs
    im.userData = {
      isCityProp: true,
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
    im.computeBoundingSphere();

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

  /**
   * Prepare a loaded glTF prop into a single merged geometry + cloned optimized Lambert material
   * patched with the proper `propSmall` or `propLarge` GPU vertex cull tier.
   */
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
    // Clone base optimized Lambert so we attach the exact prop cull hook without mutating house materials!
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

  /**
   * Compute exact local ground height (`tier1Y`/`tier2Y` inside citadel, `getTerrainHeight` outside).
   */
  function getCityLocalGroundY(lx, lz) {
    if (pointInPolygonLocal(lx, lz, TIER2_POLYGON_LOCAL, 0)) return tier2Y;
    if (isInsideMainWallLocal(lx, lz, 4)) return tier1Y;
    const wp = cityLocalToWorld(lx, lz);
    return getTerrainHeight(wp.x, wp.z, seed);
  }

  /**
   * Mount all contextual props inside `cityRoot` right after houses are placed!
   */
  async function mountCityProps({ cityRoot, houseBoxes = [] } = {}) {
    if (!cityRoot) return getAudit();
    if (loadPromise) return loadPromise;

    loadPromise = (async () => {
      THREE.Cache.enabled = true;
      discoveryInfo = discoverGltfPropCandidates();
      const sharedCaches = kitSystem?.getSharedCaches?.() || null;

      // Single optional root-folder check (max 1 GitHub API call, cached in localStorage)
      const rootPromise = checkRootFoldersOnce();

      // Build shared LoadingManager reusing kitHouseBuilder's safe `[Standard]` encoding
      let loadingManager = sharedCaches?.loadingManager || null;
      if (!loadingManager) {
        loadingManager = new THREE.LoadingManager();
        loadingManager.setURLModifier((url) => normalizeAssetUrl(url));
      }
      const loader = new GLTFLoader(loadingManager);
      loader.setCrossOrigin('anonymous');

      const loadedGltfs = new Map();
      const selectedSet = new Set(SELECTED_GLTF_PROPS.map((p) => p.fileName));

      // Record ALL repo candidates first (marking rejected high-poly metal fences honestly)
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
              ? 'rejected (>1200 tris)'
              : 'not needed in 22-DC cap',
          });
        }
      }

      // Load ONLY the 13 selected light `.gltf` props concurrently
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
            note: extracted.tris > 1200 ? 'hero_accent_only' : spec.sizeTier,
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

      // Prepare companion procedural geometries & measure them into candidateRows
      const procDefs = {
        proc_barrel: { geo: createBarrelGeo(), sizeTier: 'small', castShadow: false, cullDist: 105 },
        proc_sack: { geo: createSackGeo(), sizeTier: 'small', castShadow: false, cullDist: 105 },
        proc_bench: { geo: createBenchGeo(), sizeTier: 'small', castShadow: false, cullDist: 105 },
        proc_market_stall: { geo: createMarketStallGeo(), sizeTier: 'large', castShadow: true, cullDist: 185 },
        proc_guard_tent: { geo: createGuardTentGeo(), sizeTier: 'large', castShadow: true, cullDist: 185 },
        proc_banner_pole: { geo: createBannerPoleGeo(), sizeTier: 'large', castShadow: false, cullDist: 185 },
        proc_banner_cloth: { geo: createBannerClothGeo(), sizeTier: 'large', castShadow: false, cullDist: 185 },
        proc_street_lantern_post: { geo: createStreetLanternPostGeo(), sizeTier: 'large', castShadow: false, cullDist: 185 },
        proc_street_lantern_glass: { geo: createStreetLanternGlassGeo(), sizeTier: 'large', castShadow: false, cullDist: 185 },
        proc_signpost: { geo: createSignpostGeo(), sizeTier: 'small', castShadow: false, cullDist: 105 },
      };

      for (const [key, def] of Object.entries(procDefs)) {
        if (!def.geo) continue;
        _tmpBox.setFromBufferAttribute(def.geo.getAttribute('position'));
        _tmpBox.getSize(_tmpSize);
        def.minY = round2(_tmpBox.min.y);
        def.tris = countGeoTris(def.geo);
        candidateRows.push({
          name: key,
          source: 'procedural',
          w: round2(_tmpSize.x),
          h: round2(_tmpSize.y),
          d: round2(_tmpSize.z),
          minY: def.minY,
          tris: def.tris,
          selected: true,
          note: 'companion_no_gltf_in_megakit',
        });
      }

      // Build collision helpers using exact scaled house footprints + balcony stair zones
      const activeHouses = Array.isArray(houseBoxes) ? houseBoxes : [];
      const balconyStairZones = [];
      for (const hb of activeHouses) {
        if (hb.archId === 'mod_balcony') {
          const rot = hb.rot || 0;
          const fx = Math.sin(rot);
          const fz = Math.cos(rot);
          balconyStairZones.push({
            lx: hb.lx + fx * (hb.d * 0.5 + 2.2),
            lz: hb.lz + fz * (hb.d * 0.5 + 2.2),
            w: 4.8,
            d: 4.8,
            rot,
          });
        }
      }

      const placedProps = []; // keep props from overlapping each other

      function isSpotClear(lx, lz, radius, { allowNearRoad = false, roadPad = 0.65, ignoreHouses = false } = {}) {
        if (!isInsideMainWallLocal(lx, lz, -3.5)) return false;
        if (Math.hypot(lx - FOUNTAIN_LOCAL.lx, lz - FOUNTAIN_LOCAL.lz) < FOUNTAIN_LOCAL.r + radius + 1.4) return false;
        if (Math.hypot(lx - STATUE_PLAZA_LOCAL.lx, lz - STATUE_PLAZA_LOCAL.lz) < STATUE_PLAZA_LOCAL.poolR + radius + 3.5) return false;
        if (Math.hypot(lx - WAYPOINT_LOCAL.lx, lz - WAYPOINT_LOCAL.lz) < 6.5 + radius) return false;
        if (Math.hypot(lx - GATE_LOCAL.lx, lz - GATE_LOCAL.lz) < 10.5 && Math.abs(lx) < 11.5) return false;
        const hqBox = { lx: KNIGHTS_HQ_LOCAL.lx, lz: KNIGHTS_HQ_LOCAL.lz + 2, w: 66, d: 50, rot: KNIGHTS_HQ_LOCAL.rotY };
        if (obbOverlap2D({ lx, lz, w: radius * 2, d: radius * 2, rot: 0 }, hqBox, 1.0)) return false;
        for (const wm of WINDMILLS) {
          if (Math.hypot(lx - wm.lx, lz - wm.lz) < wm.padR + radius + 2.5) return false;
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
          for (const hb of activeHouses) {
            if (obbOverlap2D({ lx, lz, w: radius * 2, d: radius * 2, rot: 0 }, hb, 0.28)) return false;
          }
          for (const sz of balconyStairZones) {
            if (obbOverlap2D({ lx, lz, w: radius * 2, d: radius * 2, rot: 0 }, sz, 0.2)) return false;
          }
        }
        for (let i = 0; i < placedProps.length; i++) {
          const pp = placedProps[i];
          if (Math.hypot(lx - pp.lx, lz - pp.lz) < pp.r + radius + 0.15) return false;
        }
        return true;
      }

      function reserve(lx, lz, r) {
        placedProps.push({ lx, lz, r });
      }

      // Placement transform buckets
      const buckets = {
        crates: [],
        wagons: [],
        fenceSingle: [],
        fenceExt1: [],
        fenceExt2: [],
        borderStraight: [],
        borderCorner: [],
        brick1: [],
        brick2: [],
        vine1: [],
        vine2: [],
        vine4: [],
        woodPost: [],
        barrels: [],
        sacks: [],
        benches: [],
        stalls: [],
        tents: [],
        banners: [],
        lanterns: [],
        signposts: [],
      };

      // ====================================================================
      // ZONE 1: QUẢNG TRƯỜNG & QUANH ĐÀI PHUN NƯỚC (Fountain Square)
      // ====================================================================
      const stallPalette = ['#c96442', '#4c7491', '#cfa052', '#5f8a64'];
      const benchAngles = [0.42, 1.15, 1.98, 2.72, 3.55, 4.30, 5.12, 5.88];
      for (let i = 0; i < benchAngles.length; i++) {
        const ang = benchAngles[i];
        const rDist = 22.8;
        const bx = Math.cos(ang) * rDist;
        const bz = Math.sin(ang) * rDist;
        if (!isSpotClear(bx, bz, 1.15)) continue;
        // Orient bench facing inward toward fountain center `(0, 0)`
        const ry = Math.atan2(-bx, -bz);
        buckets.benches.push({ x: bx, y: tier1Y, z: bz, ry, scale: 1.05 });
        reserve(bx, bz, 1.15);
      }

      // Low stone border arcs flanking fountain square
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2 + 0.12;
        const rx = Math.cos(ang) * 20.6;
        const rz = Math.sin(ang) * 20.6;
        if (Math.abs(rx) < 9.5 && rz > 14) continue; // keep boulevard mouth open
        if (Math.abs(rz + 10) < 6.5 && Math.abs(rx) > 15) continue; // keep E/W promenade open
        const ry = Math.atan2(-rx, -rz);
        if (i % 4 === 0) buckets.borderCorner.push({ x: rx, y: tier1Y + 0.02, z: rz, ry, scale: 1.15 });
        else buckets.borderStraight.push({ x: rx, y: tier1Y + 0.02, z: rz, ry, scale: 1.15 });
      }

      // 8 lively market stalls around outer fountain plaza ring
      const stallCandidates = [
        { x: -29.5, z: 22, ry: 0.72 },
        { x: -28.0, z: 10, ry: 1.28 },
        { x: 29.5, z: 22, ry: -0.72 },
        { x: 28.0, z: 10, ry: -1.28 },
        { x: -26.0, z: 36, ry: 1.12 },
        { x: 26.0, z: 36, ry: -1.12 },
        { x: -22.0, z: -24, ry: 0.35 },
        { x: 22.0, z: -24, ry: -0.35 },
        { x: -16.5, z: 66, ry: 1.57 },
        { x: 16.5, z: 66, ry: -1.57 },
      ];
      let stallIdx = 0;
      for (const sc of stallCandidates) {
        if (buckets.stalls.length >= 8) break;
        if (!isSpotClear(sc.x, sc.z, 2.25)) continue;
        const sy = getCityLocalGroundY(sc.x, sc.z);
        buckets.stalls.push({
          x: sc.x,
          y: sy,
          z: sc.z,
          ry: sc.ry,
          scale: 1.0,
          tint: stallPalette[stallIdx % stallPalette.length],
        });
        reserve(sc.x, sc.z, 2.35);
        // Supply crate + barrel + sack tucked right behind stall corner
        const dx = Math.cos(sc.ry) * 2.2;
        const dz = -Math.sin(sc.ry) * 2.2;
        buckets.crates.push({ x: sc.x + dx, y: sy, z: sc.z + dz, ry: sc.ry + 0.3, scale: 0.92 });
        buckets.barrels.push({ x: sc.x - dx * 0.95, y: sy, z: sc.z - dz * 0.95, ry: stallIdx * 0.8, scale: 1.0 });
        buckets.sacks.push({ x: sc.x - dx * 0.65, y: sy, z: sc.z - dz * 0.65 + 0.55, ry: stallIdx * 1.4, scale: 0.95 });
        stallIdx++;
      }

      // Extra plaza perimeter benches along upper terrace & retaining promenade
      const extraBenches = [
        { x: -14, z: -24, ry: 0 },
        { x: 14, z: -24, ry: 0 },
        { x: -34, z: -42, ry: 0.4 },
        { x: 34, z: -42, ry: -0.4 },
        { x: -14, z: 32, ry: 1.57 },
        { x: 14, z: 32, ry: -1.57 },
        { x: -24, z: -128, ry: 0.55 },
        { x: 24, z: -128, ry: -0.55 },
      ];
      for (const eb of extraBenches) {
        if (isSpotClear(eb.x, eb.z, 1.05)) {
          buckets.benches.push({ x: eb.x, y: getCityLocalGroundY(eb.x, eb.z), z: eb.z, ry: eb.ry, scale: 1.0 });
          reserve(eb.x, eb.z, 1.05);
        }
      }

      // 2 plaza-edge parked wooden wagons (hero accent Prop_Wagon.gltf)
      const wagonSpots = [
        { x: -38, z: 26, ry: 0.48 },
        { x: 38, z: 26, ry: -0.52 },
        { x: -46, z: 148, ry: 0.18 },
        { x: 44, z: 148, ry: -0.22 },
        { x: -26, z: 132, ry: 1.32 },
        { x: 26, z: 132, ry: -1.28 },
      ];
      for (const ws of wagonSpots) {
        if (buckets.wagons.length >= 4) break;
        if (!isSpotClear(ws.x, ws.z, 2.35)) continue;
        buckets.wagons.push({ x: ws.x, y: getCityLocalGroundY(ws.x, ws.z), z: ws.z, ry: ws.ry, scale: 0.96 });
        reserve(ws.x, ws.z, 2.45);
      }

      // ====================================================================
      // ZONE 2: SÁT CHÂN TƯỜNG NHÀ & HẺM PHỐ (House flanks, alleys & workshops)
      // ====================================================================
      let housePropCount = 0;
      for (let i = 0; i < activeHouses.length; i++) {
        const hb = activeHouses[i];
        const rot = hb.rot || 0;
        const rx = Math.cos(rot);
        const rz = -Math.sin(rot);
        const fx = Math.sin(rot);
        const fz = Math.cos(rot);
        const side = i % 2 === 0 ? 1 : -1;
        const yBase = hb.yBase ?? getCityLocalGroundY(hb.lx, hb.lz);

        // Side flank spot right next to house wall (keeps mod_balcony front stairs clear!)
        const sx = hb.lx + rx * side * (hb.w * 0.5 + 0.95) - fx * (hb.d * 0.12);
        const sz = hb.lz + rz * side * (hb.w * 0.5 + 0.95) - fz * (hb.d * 0.12);

        if (hb.archId === 'mod_workshop' && buckets.wagons.length < 7 && isSpotClear(sx + rx * side * 1.1, sz + rz * side * 1.1, 2.2)) {
          buckets.wagons.push({
            x: sx + rx * side * 1.1,
            y: yBase,
            z: sz + rz * side * 1.1,
            ry: rot + (side > 0 ? 0.15 : -0.15),
            scale: 0.92,
          });
          reserve(sx + rx * side * 1.1, sz + rz * side * 1.1, 2.25);
        }

        if (isSpotClear(sx, sz, 0.95, { ignoreHouses: true }) && distToPolylineLocal(sx, sz, ROADS[0].pts) > ROADS[0].width * 0.5 + 0.8) {
          let hitsRoad = false;
          for (const r of ROADS) {
            if (distToPolylineLocal(sx, sz, r.pts) < r.width * 0.5 + 0.75) { hitsRoad = true; break; }
          }
          if (!hitsRoad && housePropCount < 68) {
            const h = detHash(i * 19.3 + 4.1);
            // Cluster of 2–3 crates / barrels / sacks hugging wall
            if (buckets.crates.length < 88) {
              buckets.crates.push({ x: sx, y: yBase, z: sz, ry: rot + h * 0.5, scale: 0.86 + h * 0.18 });
            }
            if (buckets.barrels.length < 96) {
              const bx = sx + fx * 0.95;
              const bz = sz + fz * 0.95;
              buckets.barrels.push({ x: bx, y: yBase, z: bz, ry: h * Math.PI * 2, scale: 0.95 + h * 0.15 });
            }
            if (h > 0.45 && buckets.sacks.length < 64) {
              buckets.sacks.push({
                x: sx - fx * 0.85,
                y: yBase,
                z: sz - fz * 0.85,
                ry: h * 3.1,
                scale: 0.88 + h * 0.2,
              });
            }
            if (h > 0.65 && buckets.crates.length < 88) {
              // Stacked small crate on top of lower crate!
              buckets.crates.push({
                x: sx + 0.05,
                y: yBase + 0.90,
                z: sz - 0.04,
                ry: rot + 0.55,
                scale: 0.68,
              });
            }
            reserve(sx, sz, 1.0);
            housePropCount++;
          }
        }

        // Weathered brick/stone rubble clusters along rear corners of masonry houses
        if (i % 4 === 0 && (buckets.brick1.length + buckets.brick2.length) < 42) {
          const brx = hb.lx - rx * side * (hb.w * 0.48 + 0.75) - fx * (hb.d * 0.48 + 0.4);
          const brz = hb.lz - rz * side * (hb.w * 0.48 + 0.75) - fz * (hb.d * 0.48 + 0.4);
          if (isSpotClear(brx, brz, 0.55, { ignoreHouses: true })) {
            const arr = i % 8 === 0 ? buckets.brick1 : buckets.brick2;
            arr.push({ x: brx, y: yBase + 0.04, z: brz, ry: detHash(i * 7.7) * Math.PI * 2, scale: 1.1 + detHash(i * 3.3) * 0.4 });
          }
        }

        // Signposts outside workshops & corner cottages
        if ((hb.archId === 'mod_workshop' || hb.type === 'D') && buckets.signposts.length < 12) {
          const sgx = hb.lx + fx * (hb.d * 0.5 + 1.85) + rx * side * (hb.w * 0.35);
          const sgz = hb.lz + fz * (hb.d * 0.5 + 1.85) + rz * side * (hb.w * 0.35);
          if (isSpotClear(sgx, sgz, 0.7)) {
            buckets.signposts.push({ x: sgx, y: yBase, z: sgz, ry: rot, scale: 1.0 });
            reserve(sgx, sgz, 0.7);
          }
        }

        // Climbing ivy vines along house walls (flush, skipping front door face)
        if (i % 3 === 0 && (buckets.vine1.length + buckets.vine2.length + buckets.vine4.length) < 34) {
          const vx = hb.lx - fx * (hb.d * 0.5 + 0.14);
          const vz = hb.lz - fz * (hb.d * 0.5 + 0.14);
          const pick = i % 9 === 0 ? buckets.vine1 : i % 6 === 0 ? buckets.vine2 : buckets.vine4;
          pick.push({ x: vx, y: yBase + 3.2, z: vz, ry: rot + Math.PI, scale: 0.92 + detHash(i * 11.2) * 0.25 });
        }
      }

      // Retaining wall vines along Tier 2 south masonry wall (`TIER2_RETAINING_Z`)
      for (let lx = -132; lx <= 132; lx += 16) {
        if (Math.abs(lx) < 16) continue; // skip central staircase
        if (Math.abs(lx + 76) < 11 || Math.abs(lx - 76) < 11) continue; // skip side stairs
        const pick = Math.abs(lx) % 32 === 0 ? buckets.vine1 : buckets.vine2;
        pick.push({ x: lx, y: tier2Y - 1.15, z: TIER2_RETAINING_Z + 1.35, ry: 0, scale: 1.05 });
      }

      // ====================================================================
      // ZONE 3: DỌC TƯỜNG ĐÁ THẤP, CỔNG THÀNH & DOANH TRẠI GÁC (Gate Guard Camp)
      // ====================================================================
      // Small neat guard camp inside the main gate (2–3 peaked tents + depot + banners)
      const campAnchors = [
        { x: -34, z: 162, ry: 0.42 },
        { x: -46, z: 158, ry: 0.22 },
        { x: 38, z: 162, ry: -0.45 },
      ];
      const tentTints = ['#4a6f8a', '#4a6f8a', '#8c533c'];
      for (let i = 0; i < campAnchors.length; i++) {
        const ca = campAnchors[i];
        if (!isSpotClear(ca.x, ca.z, 2.75, { allowNearRoad: true, ignoreHouses: true })) continue;
        // Double-check against main boulevard width so guard tents never touch boulevard
        if (distToPolylineLocal(ca.x, ca.z, ROADS[0].pts) < ROADS[0].width * 0.5 + 3.2) continue;
        let overlapsHouse = false;
        for (const hb of activeHouses) {
          if (obbOverlap2D({ lx: ca.x, lz: ca.z, w: 5.2, d: 5.2, rot: ca.ry }, hb, 0.8)) {
            overlapsHouse = true;
            break;
          }
        }
        if (overlapsHouse) continue;
        buckets.tents.push({
          x: ca.x,
          y: tier1Y,
          z: ca.z,
          ry: ca.ry,
          scale: 0.96,
          tint: tentTints[i % tentTints.length],
        });
        reserve(ca.x, ca.z, 3.0);
        // Supply stack beside guard tent
        buckets.crates.push({ x: ca.x + 2.8, y: tier1Y, z: ca.z + 1.6, ry: ca.ry + 0.3, scale: 0.96 });
        buckets.barrels.push({ x: ca.x + 3.8, y: tier1Y, z: ca.z + 1.0, ry: i, scale: 1.05 });
        buckets.sacks.push({ x: ca.x + 2.4, y: tier1Y, z: ca.z + 2.5, ry: i * 1.1, scale: 1.0 });
      }

      // Connected wooden fence runs along retaining wall terrace lip & gate depot edges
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
          if (!isSpotClear(fx, fz, 0.9, { allowNearRoad: false, ignoreHouses: false })) continue;
          if (k === 0) buckets.fenceSingle.push({ x: fx, y: fr.y, z: fz, ry: fr.ry, scale: 1.0 });
          else if (k % 2 === 1) buckets.fenceExt1.push({ x: fx, y: fr.y, z: fz, ry: fr.ry, scale: 1.0 });
          else buckets.fenceExt2.push({ x: fx, y: fr.y, z: fz, ry: fr.ry, scale: 1.0 });
          if (k === 0 || k === fr.count - 1) {
            buckets.woodPost.push({ x: fx - Math.cos(fr.ry) * 1.05, y: fr.y, z: fz + Math.sin(fr.ry) * 1.05, ry: fr.ry, scale: 0.72 });
          }
          reserve(fx, fz, 0.75);
        }
      }

      // Waving banners flanking Main Gate, Fountain entrance & central stairs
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
        buckets.banners.push({
          x: bs.x,
          y: getCityLocalGroundY(bs.x, bs.z),
          z: bs.z,
          ry: bs.ry,
          scale: 1.0,
          tint: bs.tint,
        });
      }

      // ====================================================================
      // ZONE 4: DỌC TRỤC ĐƯỜNG CHÍNH (Curb Street Lanterns — ZERO PointLight!)
      // ====================================================================
      // Main Boulevard (lx = ±9.2, lz from 30 to 168 step 23)
      for (let lz = 30; lz <= 168; lz += 23) {
        buckets.lanterns.push({ x: -9.2, y: tier1Y, z: lz, ry: Math.PI * 0.5, scale: 1.0 });
        buckets.lanterns.push({ x: 9.2, y: tier1Y, z: lz, ry: -Math.PI * 0.5, scale: 1.0 });
      }
      // Tier 1 Fountain E/W promenade
      for (const lx of [-34, -22, 22, 34]) {
        buckets.lanterns.push({ x: lx, y: tier1Y, z: -4.2, ry: Math.PI, scale: 0.96 });
      }
      // Tier 2 main avenue & central axis
      for (const lx of [-66, -34, 34, 66]) {
        buckets.lanterns.push({ x: lx, y: tier2Y, z: -44.2, ry: Math.PI, scale: 0.98 });
      }
      for (const lz of [-66, -92]) {
        buckets.lanterns.push({ x: -9.2, y: tier2Y, z: lz, ry: Math.PI * 0.5, scale: 1.0 });
        buckets.lanterns.push({ x: 9.2, y: tier2Y, z: lz, ry: -Math.PI * 0.5, scale: 1.0 });
      }

      // ====================================================================
      // BUILD ALL INSTANCEDMESHES (Target: <= 25 draw calls, <= 120k tris!)
      // ====================================================================
      clearGroupChildren();

      const addGltfBucket = (fileName, transforms, { vineHang = false } = {}) => {
        const entry = loadedGltfs.get(fileName);
        if (!entry || !transforms || transforms.length === 0) return;
        const offsetY = vineHang ? -entry.maxY + 0.1 : -entry.minY - SINK_M;
        addInstancedProp({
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
      };

      // 13 real `.gltf` props (13 draw calls max)
      addGltfBucket('Prop_Crate.gltf', buckets.crates);
      addGltfBucket('Prop_Wagon.gltf', buckets.wagons);
      addGltfBucket('Prop_WoodenFence_Single.gltf', buckets.fenceSingle);
      addGltfBucket('Prop_WoodenFence_Extension1.gltf', buckets.fenceExt1);
      addGltfBucket('Prop_WoodenFence_Extension2.gltf', buckets.fenceExt2);
      addGltfBucket('Prop_ExteriorBorder_Straight1.gltf', buckets.borderStraight);
      addGltfBucket('Prop_ExteriorBorder_Corner.gltf', buckets.borderCorner);
      addGltfBucket('Prop_Brick1.gltf', buckets.brick1);
      addGltfBucket('Prop_Brick2.gltf', buckets.brick2);
      addGltfBucket('Prop_Vine1.gltf', buckets.vine1, { vineHang: true });
      addGltfBucket('Prop_Vine2.gltf', buckets.vine2, { vineHang: true });
      addGltfBucket('Prop_Vine4.gltf', buckets.vine4, { vineHang: true });
      addGltfBucket('Corner_ExteriorWide_Wood.gltf', buckets.woodPost);

      // 9 ultra-light procedural companion instanced meshes (9 draw calls max -> 22 total <= 25!)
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

      addInstancedProp({
        name: 'proc_barrel',
        source: 'procedural',
        geometry: procDefs.proc_barrel.geo,
        material: matSmallProc,
        transforms: buckets.barrels,
        sizeTier: 'small',
        castShadow: false,
        cullDist: 105,
        minYOffset: -procDefs.proc_barrel.minY - SINK_M,
      });
      addInstancedProp({
        name: 'proc_sack',
        source: 'procedural',
        geometry: procDefs.proc_sack.geo,
        material: matSmallProc,
        transforms: buckets.sacks,
        sizeTier: 'small',
        castShadow: false,
        cullDist: 105,
        minYOffset: -procDefs.proc_sack.minY - SINK_M,
      });
      addInstancedProp({
        name: 'proc_bench',
        source: 'procedural',
        geometry: procDefs.proc_bench.geo,
        material: matSmallProc,
        transforms: buckets.benches,
        sizeTier: 'small',
        castShadow: false,
        cullDist: 105,
        minYOffset: -procDefs.proc_bench.minY - SINK_M,
      });
      addInstancedProp({
        name: 'proc_market_stall',
        source: 'procedural',
        geometry: procDefs.proc_market_stall.geo,
        material: matLargeProc,
        transforms: buckets.stalls,
        sizeTier: 'large',
        castShadow: true,
        cullDist: 185,
        minYOffset: -procDefs.proc_market_stall.minY - SINK_M,
      });
      addInstancedProp({
        name: 'proc_guard_tent',
        source: 'procedural',
        geometry: procDefs.proc_guard_tent.geo,
        material: matLargeProc,
        transforms: buckets.tents,
        sizeTier: 'large',
        castShadow: true,
        cullDist: 185,
        minYOffset: -procDefs.proc_guard_tent.minY - SINK_M,
      });
      addInstancedProp({
        name: 'proc_banner_pole',
        source: 'procedural',
        geometry: procDefs.proc_banner_pole.geo,
        material: matLargeProc,
        transforms: buckets.banners.map((b) => ({ x: b.x, y: b.y, z: b.z, ry: b.ry, scale: b.scale })),
        sizeTier: 'large',
        castShadow: false,
        cullDist: 185,
        minYOffset: -procDefs.proc_banner_pole.minY - SINK_M,
      });
      addInstancedProp({
        name: 'proc_banner_cloth',
        source: 'procedural',
        geometry: procDefs.proc_banner_cloth.geo,
        material: matBannerCloth,
        transforms: buckets.banners,
        sizeTier: 'large',
        castShadow: false,
        cullDist: 185,
        minYOffset: -SINK_M,
      });
      addInstancedProp({
        name: 'proc_street_lantern_post',
        source: 'procedural',
        geometry: procDefs.proc_street_lantern_post.geo,
        material: matLargeProc,
        transforms: buckets.lanterns,
        sizeTier: 'large',
        castShadow: false,
        cullDist: 185,
        minYOffset: -procDefs.proc_street_lantern_post.minY - SINK_M,
      });
      addInstancedProp({
        name: 'proc_street_lantern_glass',
        source: 'procedural',
        geometry: procDefs.proc_street_lantern_glass.geo,
        material: matLanternGlass,
        transforms: buckets.lanterns,
        sizeTier: 'large',
        castShadow: false,
        cullDist: 185,
        minYOffset: -SINK_M,
      });
      addInstancedProp({
        name: 'proc_signpost',
        source: 'procedural',
        geometry: procDefs.proc_signpost.geo,
        material: matSmallProc,
        transforms: buckets.signposts,
        sizeTier: 'small',
        castShadow: false,
        cullDist: 105,
        minYOffset: -procDefs.proc_signpost.minY - SINK_M,
      });

      cityRoot.add(group);
      isMounted = true;
      isLoaded = true;
      return getAudit();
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
          discoverySource: audit.discoverySource,
          rootFoldersOutsideBuilding: audit.rootFoldersOutsideBuilding.join(', ') || '(none)',
          propInstancedDrawCalls: audit.propInstancedDrawCalls,
          propTotalTriangles: audit.propTotalTriangles,
          propSmallTris105m: audit.propSmallTriangles,
          propLargeTris185m: audit.propLargeTriangles,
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
