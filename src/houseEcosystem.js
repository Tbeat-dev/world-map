import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as cityLayout from './cityLayout.js';
import {
  BUILDINGS_LOCAL,
  ROADS,
  PARKS,
  STAIRS,
  FOUNTAIN_LOCAL,
  STATUE_PLAZA_LOCAL,
  KNIGHTS_HQ_LOCAL,
  WINDMILLS,
  WAYPOINT_LOCAL,
  GATE_LOCAL,
  TIER2_RETAINING_Z,
  cityLocalToWorld,
  distToPolylineLocal,
  obbOverlap2D,
  isInsideMainWallLocal,
  getTierYByName,
} from './cityLayout.js';
import { getTerrainHeight } from './terrain.js';
import { createLeafClusterAtlas512 } from './trees.js';
import {
  GLOBAL_SHADER_UNIFORMS,
  applyStylizedShader,
  checkRendererProgramErrors,
} from './shaders.js';

const KHO_CACHE_KEY = 'kho_assets_index_v1';
const ECO_GLTF_REGEX = /(flower|bush|vine|ivy|plant|pot)/i;
const KHO_GLTF_DIR_MARKER = 'Medieval Village MegaKit';

// Raw (pre-scale) archetype geometry dimensions matching kitHouseBuilder.js (cell = 2.0m)
const ARCH_SPECS = {
  estate_skybridge: { footW: 16.4, footD: 11.2, wallHalfW: 7.4, wallHalfD: 3.8, doorX: -4.4, wallH: 6.2, hasStairs: false },
  guild_l_wing: { footW: 12.6, footD: 10.8, wallHalfW: 3.45, wallHalfD: 3.5, doorX: 1.0, wallH: 6.2, hasStairs: true, stairX: 1.0, deckZ: 4.9 },
  inn_u_court: { footW: 14.2, footD: 11.6, wallHalfW: 6.2, wallHalfD: 4.8, doorX: 0.0, wallH: 5.8, hasStairs: false },
  keep_watchtower: { footW: 12.2, footD: 9.8, wallHalfW: 5.4, wallHalfD: 4.0, doorX: 2.8, wallH: 9.5, hasStairs: false },
  townhouse_row_stepped: { footW: 14.6, footD: 9.2, wallHalfW: 6.6, wallHalfD: 3.8, doorX: -0.2, wallH: 6.0, hasStairs: false },
  // Legacy aliases kept strictly for compatibility
  mod_cottage: { footW: 5.0, footD: 7.0, wallHalfW: 2.0, wallHalfD: 3.0, doorX: -1.0, wallH: 3.0, hasStairs: false },
  mod_jetty: { footW: 7.2, footD: 9.6, wallHalfW: 3.0, wallHalfD: 4.0, doorX: 0.0, wallH: 3.1, hasStairs: false },
  mod_workshop: { footW: 7.2, footD: 9.2, wallHalfW: 3.0, wallHalfD: 4.0, doorX: 0.0, wallH: 3.1, hasStairs: false },
  mod_balcony: { footW: 6.9, footD: 8.8, wallHalfW: 2.0, wallHalfD: 3.0, doorX: 1.0, wallH: 4.15, hasStairs: true, stairX: 1.0, deckZ: 4.86 },
};

// Harmonious, desaturated Ghibli Mondstadt palettes applied via instanceColor
const DISTRICT_PALETTES = {
  fountain_plaza: {
    turf: [0x7c9c4e, 0x86a354, 0x6f8f47],
    grass: [0x7fa34f, 0x8dab58, 0x6d9146],
    shrub: [0x6e9448, 0x7c9f52, 0x5f8540],
    flower: [0xc75c50, 0xd9a44c, 0xebe0c7], // coral red, warm marigold, cream
    vine: [0x58823f, 0x679148],
    stone: [0xb4aa99, 0xa89f90, 0xc0b6a6],
  },
  noble_cathedral: {
    turf: [0x618a66, 0x6a936e, 0x557d5e],
    grass: [0x5e8c68, 0x6b9772, 0x537f60],
    shrub: [0x517d63, 0x5f8a6e, 0x477058],
    flower: [0x9f8ec4, 0x7094b8, 0xebe9df], // pale lavender, muted hydrangea blue, ivory
    vine: [0x4c785c, 0x5a8668],
    stone: [0xa9adb0, 0x9ea4a8, 0xb6bac0],
  },
  artisan_outer: {
    turf: [0x758c49, 0x809652, 0x697f42],
    grass: [0x78914c, 0x849b56, 0x6b8244],
    shrub: [0x647d47, 0x718952, 0x597040],
    flower: [0xe6e2d0, 0xd9c676, 0xd8d6bf], // chamomile white, pale yellow, herb cream
    vine: [0x567340, 0x65824a],
    stone: [0xa89f92, 0x9d9488, 0xb3aa9c],
  },
};

const POT_COLORS = [0xa86446, 0x9c5a3f, 0xb36f4f, 0x7e6146, 0x755940]; // terracotta & weathered wood boxes

const DOOR_CLEAR_HALF_W = 0.95; // >= 1.9m clear corridor centered on doorway
const DOOR_CLEAR_DEPTH = 3.2;

function detHash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function makeRng(seed) {
  let s = (Math.floor(seed) | 0) || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function countGeoTris(geo) {
  if (!geo) return 0;
  if (geo.index) return Math.round(geo.index.count / 3);
  const pos = geo.getAttribute('position');
  return pos ? Math.round(pos.count / 3) : 0;
}

/**
 * Deterministic fallback archetype assignment identical to kitHouseBuilder.js
 * (used only before kitHouseBuilder supplies final scaled boxes).
 */
function inferArchetype(b, idx) {
  if (b.archId && ARCH_SPECS[b.archId]) return b.archId;
  const h = detHash(idx * 19.3 + 7.1);
  if (b.type === 'E' || b.type === 'F') return 'keep_watchtower';
  if (b.type === 'FLOWER' || b.type === 'D') return 'guild_l_wing';
  if (b.type === 'C') return h > 0.45 ? 'inn_u_court' : 'estate_skybridge';
  if (b.type === 'B') return h > 0.45 ? 'estate_skybridge' : 'townhouse_row_stepped';
  return 'townhouse_row_stepped';
}

function classifyDistrict(hb) {
  if (hb.district && DISTRICT_PALETTES[hb.district]) return hb.district;
  const dFountain = Math.hypot(hb.lx - FOUNTAIN_LOCAL.lx, hb.lz - FOUNTAIN_LOCAL.lz);
  const dStatue = Math.hypot(hb.lx - STATUE_PLAZA_LOCAL.lx, hb.lz - STATUE_PLAZA_LOCAL.lz);
  const nearWindmill = WINDMILLS.some((wm) => Math.hypot(hb.lx - wm.lx, hb.lz - wm.lz) < 34);
  if (hb.archId === 'keep_watchtower' || hb.archId === 'mod_workshop' || hb.type === 'E' || hb.type === 'F' || nearWindmill) {
    return 'artisan_outer';
  }
  if (hb.tier === 'tier2' || hb.tier === 'cathedral' || hb.archId === 'guild_l_wing' || hb.archId === 'estate_skybridge' || hb.archId === 'mod_balcony' || hb.type === 'D' || hb.type === 'FLOWER' || dStatue < 98) {
    return 'noble_cathedral';
  }
  if (dFountain < 102 || hb.lz > -15) {
    return 'fountain_plaza';
  }
  return 'artisan_outer';
}

/**
 * 0-API-call scan of cached `kho_assets_index_v1` in localStorage for lightweight eco glTF names.
 */
function scanOptionalEcoGltfCache() {
  const found = [];
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return found;
    const raw = localStorage.getItem(KHO_CACHE_KEY);
    if (!raw) return found;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.files)) return found;
    const seen = new Set();
    for (let i = 0; i < parsed.files.length; i++) {
      const f = parsed.files[i];
      const name = String(f?.name || '');
      const path = String(f?.path || '');
      if (!name.toLowerCase().endsWith('.gltf')) continue;
      if (!path.includes(KHO_GLTF_DIR_MARKER) && !path.includes('glTF')) continue;
      if (!ECO_GLTF_REGEX.test(name)) continue;
      if (seen.has(name)) continue;
      seen.add(name);
      found.push(name);
    }
    found.sort();
  } catch {
    // Ignore storage / parse failures
  }
  return found;
}

/**
 * Build crisp 512x512 2x2 pixel-art botanical atlas using direct canvas fillRect calls
 * (ZERO getImageData — 100% CORS-safe, NearestFilter, alphaTest cutout).
 *   Q0 (top-left):     Neutral grass/weed tuft blades (tints cleanly to district greens)
 *   Q1 (top-right):    Tall fern / herb spray
 *   Q2 (bottom-left):  White/ivory wildflower blossom heads (pure district petal colors!)
 *   Q3 (bottom-right): Lush basal flower leaves & stems
 */
function createEcoAtlas512() {
  const size = 512;
  const q = 256;
  const g = 32; // 32x32 pixel grid per quadrant -> 8px crisp pixel blocks
  const px = q / g;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const paintCell = (ox, oy, ix, iy, color) => {
    if (ix < 0 || ix >= g || iy < 0 || iy >= g) return;
    ctx.fillStyle = color;
    ctx.fillRect(ox + ix * px, oy + iy * px, px, px);
  };

  // Q0 (top-left: 0, 0) — Grass & weed blades
  {
    const rng = makeRng(1107);
    const blades = [
      { bx: 5, h: 17, lean: -3, w: 2 },
      { bx: 9, h: 24, lean: -2, w: 2 },
      { bx: 13, h: 21, lean: -1, w: 2 },
      { bx: 16, h: 27, lean: 1, w: 2 },
      { bx: 19, h: 23, lean: 2, w: 2 },
      { bx: 23, h: 19, lean: 3, w: 2 },
      { bx: 26, h: 14, lean: 3, w: 2 },
    ];
    for (const b of blades) {
      for (let t = 0; t < b.h; t++) {
        const ratio = t / b.h;
        const iy = g - 1 - t;
        const ix = Math.round(b.bx + b.lean * ratio * ratio);
        const shade =
          ratio < 0.25 ? '#6d7863' :
          ratio < 0.58 ? '#9cab89' :
          ratio < 0.84 ? '#c4d4ac' :
          '#e3eccf';
        paintCell(0, 0, ix, iy, shade);
        if (t < b.h * 0.68 && b.w > 1) {
          paintCell(0, 0, ix + (b.lean >= 0 ? -1 : 1), iy, ratio < 0.35 ? '#5f6a56' : '#8d9c7a');
        }
      }
    }
    // Base moss specks for full grounding
    for (let i = 3; i < g - 3; i++) {
      if (rng() > 0.28) paintCell(0, 0, i, g - 1, '#58644f');
      if (rng() > 0.45) paintCell(0, 0, i, g - 2, '#69755f');
    }
  }

  // Q1 (top-right: 256, 0) — Courtyard tall fern & herb fronds
  {
    const fronds = [
      { cx: 15, tx: 4, top: 6, side: -1 },
      { cx: 16, tx: 16, top: 3, side: 0 },
      { cx: 17, tx: 27, top: 7, side: 1 },
      { cx: 13, tx: 9, top: 10, side: -1 },
      { cx: 19, tx: 23, top: 11, side: 1 },
    ];
    for (const fr of fronds) {
      const steps = g - 1 - fr.top;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const iy = g - 1 - i;
        const ix = Math.round(fr.cx + (fr.tx - fr.cx) * Math.pow(t, 1.35));
        const stemCol = t < 0.28 ? '#55664c' : t < 0.65 ? '#7c946b' : '#b2c997';
        paintCell(q, 0, ix, iy, stemCol);
        if (i > 3 && i % 2 === 0 && t < 0.94) {
          const span = Math.round(1 + (1 - Math.abs(t - 0.5) * 1.6) * 2.2);
          const leafCol = t < 0.4 ? '#6e845e' : t < 0.78 ? '#9ab57e' : '#cfe3b2';
          for (let d = 1; d <= span; d++) {
            paintCell(q, 0, ix - d, iy - (d > 1 ? 1 : 0), leafCol);
            paintCell(q, 0, ix + d, iy - (d > 1 ? 1 : 0), leafCol);
          }
        }
      }
    }
  }

  // Q2 (bottom-left: 0, 256) — Pure white/ivory flower heads (clean instanceColor tinting!)
  {
    const blossoms = [
      { cx: 9, cy: 11, r: 3 },
      { cx: 16, cy: 6, r: 3 },
      { cx: 23, cy: 10, r: 3 },
      { cx: 13, cy: 16, r: 2.5 },
      { cx: 20, cy: 16, r: 2.5 },
      { cx: 7, cy: 18, r: 2 },
      { cx: 25, cy: 18, r: 2 },
      { cx: 16, cy: 12, r: 2.5 },
    ];
    for (const fl of blossoms) {
      const r = Math.round(fl.r);
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const d = Math.hypot(dx, dy);
          if (d > r + 0.15) continue;
          const isCenter = d < 0.95;
          const isOuter = d > r - 0.85;
          const col = isCenter ? '#d9cfa8' : isOuter ? '#e6e4de' : '#ffffff';
          paintCell(0, q, fl.cx + dx, fl.cy + dy, col);
        }
      }
    }
  }

  // Q3 (bottom-right: 256, 256) — Flower basal stems & leaves
  {
    const stems = [
      { bx: 12, tx: 9, ty: 12 },
      { bx: 16, tx: 16, ty: 7 },
      { bx: 20, tx: 23, ty: 11 },
      { bx: 14, tx: 13, ty: 17 },
      { bx: 18, tx: 20, ty: 17 },
      { bx: 11, tx: 7, ty: 19 },
      { bx: 21, tx: 25, ty: 19 },
    ];
    for (const st of stems) {
      const steps = g - 1 - st.ty;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const ix = Math.round(st.bx + (st.tx - st.bx) * t);
        const iy = g - 1 - i;
        paintCell(q, q, ix, iy, t < 0.35 ? '#3e5e32' : t < 0.72 ? '#598245' : '#78a65a');
      }
    }
    // Broad basal leaf cluster near root
    for (let dx = -10; dx <= 10; dx++) {
      const lh = Math.round(6 + Math.cos(dx * 0.32) * 3.5);
      for (let dy = 0; dy < lh; dy++) {
        const col = dy < 2 ? '#314c28' : dy < 5 ? '#4c733a' : '#6c9951';
        paintCell(q, q, 16 + dx, g - 1 - dy, col);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Crisp 128x128 scalloped moss/soil/grass ground border pad texture (alphaTest cutout, ZERO transparent!).
 */
function createTurfSkirtTexture() {
  const size = 128;
  const grid = 32;
  const px = size / grid;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const rng = makeRng(8841);
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      const nx = (x + 0.5) / grid * 2 - 1;
      const ny = (y + 0.5) / grid * 2 - 1;
      const ang = Math.atan2(ny, nx);
      const lobe = 0.72 + Math.sin(ang * 5.0 + 0.6) * 0.08 + Math.cos(ang * 7.0 - 0.9) * 0.06;
      const edgeNoise = (rng() - 0.5) * 0.08;
      const dist = Math.hypot(nx * 0.96, ny * 1.12);
      if (dist > lobe + edgeNoise) continue;
      // Rich dark soil edge transitioning into lush mottled moss/grass interior
      let col = '#6f6349';
      if (dist < lobe - 0.12) {
        const v = rng();
        col = v > 0.68 ? '#c7d9a6' : v > 0.32 ? '#9db879' : '#7b995e';
      } else if (dist < lobe - 0.03) {
        col = rng() > 0.45 ? '#6d8251' : '#5e6b48';
      }
      ctx.fillStyle = col;
      ctx.fillRect(x * px, y * px, px, px);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Remap PlaneGeometry UVs to one 2x2 atlas quadrant.
 * qx, qy in {0, 1}; qy=1 is top row in WebGL UV space!
 */
function remapPlaneQuadUV(geo, qx, qy, inset = 0.012) {
  const uv = geo.getAttribute('uv');
  const u0 = qx * 0.5 + inset;
  const u1 = (qx + 1) * 0.5 - inset;
  const v0 = qy * 0.5 + inset;
  const v1 = (qy + 1) * 0.5 - inset;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  }
  uv.needsUpdate = true;
}

/**
 * Build crossed plane cluster geometry (2 or 3 intersecting quads, base seated at y=0).
 */
function createCrossedAtlasGeo(planeCount, width, height, qx, qy, tilt = 0.08) {
  const parts = [];
  for (let i = 0; i < planeCount; i++) {
    const p = new THREE.PlaneGeometry(width, height).toNonIndexed();
    p.translate(0, height * 0.5, 0);
    if (tilt > 0) p.rotateX((i % 2 === 0 ? 1 : -1) * tilt);
    p.rotateY((i / planeCount) * Math.PI);
    remapPlaneQuadUV(p, qx, qy);
    parts.push(p);
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Build tall courtyard fern / herb spray geometry (3 arched intersecting cards, 6 tris).
 */
function createFernSprayGeo() {
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const p = new THREE.PlaneGeometry(0.92, 0.88, 1, 2).toNonIndexed();
    const pos = p.getAttribute('position');
    for (let k = 0; k < pos.count; k++) {
      const y = pos.getY(k) + 0.44;
      const t = Math.max(0, Math.min(1, y / 0.88));
      pos.setY(k, y);
      pos.setZ(k, pos.getZ(k) + t * t * 0.16);
    }
    pos.needsUpdate = true;
    p.rotateY((i / 3) * Math.PI * 2);
    remapPlaneQuadUV(p, 1, 1); // Q1 top-right
    parts.push(p);
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Build 5-card domed low shrub matching `src/trees.js` serrated leaf atlas (10 tris/inst).
 */
function createCompactShrubDomeGeo() {
  const rng = makeRng(4419);
  const parts = [];
  const specs = [
    { x: 0, y: 0.40, z: 0, sz: 0.92, rx: -0.18, ry: 0.25 },
    { x: 0.22, y: 0.34, z: 0.18, sz: 0.78, rx: 0.26, ry: 1.45 },
    { x: -0.24, y: 0.34, z: 0.14, sz: 0.80, rx: 0.24, ry: 2.65 },
    { x: 0.02, y: 0.36, z: -0.24, sz: 0.78, rx: -0.26, ry: 3.90 },
    { x: 0.0, y: 0.62, z: 0.02, sz: 0.68, rx: -1.12, ry: 0.85 }, // rounded crown cap
  ];
  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i];
    const p = new THREE.PlaneGeometry(sp.sz, sp.sz).toNonIndexed();
    p.rotateX(sp.rx);
    p.rotateY(sp.ry);
    p.translate(sp.x, sp.y, sp.z);
    const qx = i % 2;
    const qy = Math.floor(rng() * 2);
    remapPlaneQuadUV(p, qx, qy, 0.02);
    parts.push(p);
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  merged.computeVertexNormals();
  // Gently bend normals upward/outward like soft Ghibli shrub domes
  const n = merged.getAttribute('normal');
  const pos = merged.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < n.count; i++) {
    v.set(pos.getX(i), Math.max(0.15, pos.getY(i) - 0.18), pos.getZ(i)).normalize();
    v.lerp(new THREE.Vector3(0, 1, 0), 0.38).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  n.needsUpdate = true;
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Low-poly 6-sided terracotta pot / wooden planter (~20 tris, open top tucked with flowers).
 */
function createHexPlanterPotGeo() {
  const body = new THREE.CylinderGeometry(0.28, 0.21, 0.38, 6, 1, false).toNonIndexed();
  body.translate(0, 0.19, 0);
  const rim = new THREE.CylinderGeometry(0.32, 0.29, 0.08, 6, 1, false).toNonIndexed();
  rim.translate(0, 0.38, 0);
  const merged = mergeGeometries([body, rim], false);
  body.dispose();
  rim.dispose();
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Gently arched hanging vine/ivy wall card (4 tris, anchored near top edge, curves outward slightly).
 */
function createWallVineGeo() {
  const p = new THREE.PlaneGeometry(1.18, 1.55, 1, 2).toNonIndexed();
  const pos = p.getAttribute('position');
  const uv = p.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    // Shift so y=0 is top anchor & vine hangs/drapes cleanly to y=-1.55 (or positive when flipped)
    const t = Math.max(0, Math.min(1, (y + 0.775) / 1.55));
    const bow = Math.sin(t * Math.PI) * 0.07; // slight organic outward drape
    pos.setZ(i, pos.getZ(i) + bow);
    pos.setY(i, y + 0.775); // base at y=0, crown at y=1.55
    uv.setXY(i, uv.getX(i) * 0.46 + 0.02, uv.getY(i) * 0.46 + 0.52);
  }
  pos.needsUpdate = true;
  uv.needsUpdate = true;
  p.computeVertexNormals();
  p.computeBoundingSphere();
  return p;
}

/**
 * Low beveled stone edging prism (~8 tris) framing turf skirt pads.
 */
function createBorderStoneGeo() {
  const g = new THREE.CylinderGeometry(0.24, 0.28, 0.14, 5, 1, false).toNonIndexed();
  g.scale(1.45, 1.0, 0.85);
  g.translate(0, 0.06, 0);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/**
 * Attach root-pinned vertex wind sway (ONLY vertices with uv.y > 0.2 move!)
 * plus subtle root AO darkening BEFORE `applyStylizedShader` installs `uCullDist` & fog.
 */
function makeEcoMaterial(
  baseOpts,
  { cullTier, swayAmp = 0.0, swayFreq = 1.9, hangMode = false, rootAO = 0.0, uvMinY = 0.0, uvMaxY = 1.0, cacheTag }
) {
  const mat = new THREE.MeshLambertMaterial({
    vertexColors: false,
    ...baseOpts,
  });

  if (swayAmp > 0 || rootAO > 0) {
    const uvSpan = Math.max(0.05, uvMaxY - uvMinY);
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = GLOBAL_SHADER_UNIFORMS.uTime;
      shader.uniforms.uWindDir = GLOBAL_SHADER_UNIFORMS.uWindDir;
      shader.uniforms.uWindStrength = GLOBAL_SHADER_UNIFORMS.uWindStrength;
      shader.uniforms.uFocusCenter = GLOBAL_SHADER_UNIFORMS.uFocusCenter;

      if (!shader.vertexShader.includes('uniform float uTime;')) {
        shader.vertexShader = shader.vertexShader.replace(
          '#include <common>',
          `#include <common>
uniform float uTime;
uniform vec2 uWindDir;
uniform float uWindStrength;
uniform vec3 uFocusCenter;
varying float vEcoAO;`
        );
      } else {
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float vEcoAO;');
      }

      const normVExpr = `clamp((uv.y - ${uvMinY.toFixed(4)}) / ${uvSpan.toFixed(4)}, 0.0, 1.0)`;
      const weightExpr = hangMode
        ? 'clamp(1.0 - _ecoV, 0.0, 1.0)' // top-anchored vines sway at hanging bottom tips
        : 'smoothstep(0.20, 0.95, _ecoV)'; // ground plants strictly pinned at roots (local v <= 0.2)!
      const aoExpr = rootAO > 0
        ? `mix(${(1.0 - rootAO).toFixed(3)}, 1.0, smoothstep(0.05, 0.65, _ecoV))`
        : '1.0';

      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
#ifdef USE_UV
  float _ecoV = ${normVExpr};
  vEcoAO = ${aoExpr};
  ${swayAmp > 0 ? `
  vec4 _ecoInstW = vec4(0.0, 0.0, 0.0, 1.0);
  #ifdef USE_INSTANCING
    _ecoInstW = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  #else
    _ecoInstW = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  #endif
  if (distance(_ecoInstW.xz, uFocusCenter.xz) < 120.0) {
    float _ecoW = ${weightExpr};
    float _ecoPhase = (_ecoInstW.x * 0.27 + _ecoInstW.z * 0.21) + position.x * 0.6;
    float _ecoWave = sin(uTime * ${swayFreq.toFixed(2)} + _ecoPhase) * ${swayAmp.toFixed(4)} * uWindStrength * _ecoW;
    transformed.x += uWindDir.x * _ecoWave;
    transformed.z += uWindDir.y * _ecoWave;
  }` : ''}
#else
  vEcoAO = 1.0;
#endif`
      );

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vEcoAO;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
diffuseColor.rgb *= vEcoAO;`
        );
    };
    mat.customProgramCacheKey = () => `eco-rootwind-${cacheTag}`;
  }

  // Layer unified GPU vertex cull + aerial valley height fog (NEVER overwrites baseCompile!)
  applyStylizedShader(mat, {
    cullTier,
    stylizedLight: false,
    heightFog: true,
    cacheTag: `eco_${cacheTag}`,
  });
  return mat;
}

/**
 * Create the complete contextual house-front & courtyard micro-ecosystem.
 * Call `populate(placedHouseBoxes)` after `cityBuildings` / `kitHouseBuilder` finishes placing houses.
 */
export function createHouseEcosystem(options = {}) {
  const { seed = 4207, renderer = null, scene = null, camera = null } = options;

  const group = new THREE.Group();
  group.name = 'house_ecosystem_root';
  group.userData._skipBatch = true;

  const disposables = [];
  const track = (obj) => {
    disposables.push(obj);
    return obj;
  };

  let ecoAtlas = null;
  let turfTex = null;
  let leafAtlas = null;

  const meshes = [];
  let lastAudit = {
    housesDecorated: 0,
    ecoInstancedDrawCalls: 0,
    ecoTotalTriangles: 0,
    doorwayBlockedCount: 0,
    optionalEcoGltfFound: [],
    instanceCounts: {},
    buildError: '',
  };

  // Scan localStorage cache ONCE (0 network / API calls!)
  const optionalEcoGltfFound = scanOptionalEcoGltfCache();
  if (optionalEcoGltfFound.length > 0 && typeof console !== 'undefined') {
    console.info('[HOUSE_ECO] Optional eco glTF found in localStorage cache:', optionalEcoGltfFound);
  }

  // Shared geometries & materials built once (9 InstancedMesh draw calls max!)
  let shared = null;

  function ensureResources() {
    if (shared) return shared;
    ecoAtlas = track(createEcoAtlas512());
    turfTex = track(createTurfSkirtTexture());
    leafAtlas = createLeafClusterAtlas512(); // shared singleton owned by trees.js — do NOT dispose!

    const geoTurf = track(new THREE.PlaneGeometry(1.85, 1.35));
    geoTurf.rotateX(-Math.PI * 0.5);
    geoTurf.computeBoundingSphere();

    const geoStone = track(createBorderStoneGeo());
    const geoShrub = track(createCompactShrubDomeGeo());
    const geoGrass = track(createCrossedAtlasGeo(3, 0.78, 0.62, 0, 1, 0.06));
    const geoFern = track(createFernSprayGeo());
    const geoFlowerFoliage = track(createCrossedAtlasGeo(2, 0.64, 0.50, 1, 0, 0.08));
    const geoFlowerBlossom = track(createCrossedAtlasGeo(2, 0.66, 0.52, 0, 0, 0.08));
    const geoPot = track(createHexPlanterPotGeo());
    const geoVine = track(createWallVineGeo());

    const matTurf = track(makeEcoMaterial(
      {
        map: turfTex,
        alphaTest: 0.45,
        transparent: false,
        depthWrite: true,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      },
      { cullTier: 'propLarge', swayAmp: 0, rootAO: 0, cacheTag: 'turf' }
    ));

    const matStone = track(makeEcoMaterial(
      {
        color: 0xffffff,
      },
      { cullTier: 'propSmall', swayAmp: 0, rootAO: 0, cacheTag: 'stone' }
    ));

    const matShrub = track(makeEcoMaterial(
      {
        map: leafAtlas,
        alphaTest: 0.45,
        transparent: false,
        depthWrite: true,
        side: THREE.DoubleSide,
      },
      { cullTier: 'propLarge', swayAmp: 0.036, swayFreq: 1.5, rootAO: 0.24, uvMinY: 0.0, uvMaxY: 1.0, cacheTag: 'shrub' }
    ));

    const matGrass = track(makeEcoMaterial(
      {
        map: ecoAtlas,
        alphaTest: 0.45,
        transparent: false,
        depthWrite: true,
        side: THREE.DoubleSide,
      },
      { cullTier: 'propSmall', swayAmp: 0.075, swayFreq: 2.0, rootAO: 0.28, uvMinY: 0.512, uvMaxY: 0.988, cacheTag: 'grass' }
    ));

    const matFern = track(makeEcoMaterial(
      {
        map: ecoAtlas,
        alphaTest: 0.45,
        transparent: false,
        depthWrite: true,
        side: THREE.DoubleSide,
      },
      { cullTier: 'propSmall', swayAmp: 0.068, swayFreq: 1.75, rootAO: 0.26, uvMinY: 0.512, uvMaxY: 0.988, cacheTag: 'fern' }
    ));

    const matFlowerFoliage = track(makeEcoMaterial(
      {
        map: ecoAtlas,
        alphaTest: 0.45,
        transparent: false,
        depthWrite: true,
        side: THREE.DoubleSide,
      },
      { cullTier: 'propSmall', swayAmp: 0.062, swayFreq: 2.1, rootAO: 0.22, uvMinY: 0.012, uvMaxY: 0.488, cacheTag: 'ffol' }
    ));

    const matFlowerBlossom = track(makeEcoMaterial(
      {
        map: ecoAtlas,
        alphaTest: 0.45,
        transparent: false,
        depthWrite: true,
        side: THREE.DoubleSide,
      },
      { cullTier: 'propSmall', swayAmp: 0.062, swayFreq: 2.1, rootAO: 0.14, uvMinY: 0.012, uvMaxY: 0.488, cacheTag: 'fblos' }
    ));

    const matPot = track(makeEcoMaterial(
      {
        color: 0xffffff,
      },
      { cullTier: 'propSmall', swayAmp: 0, rootAO: 0, cacheTag: 'pot' }
    ));

    const matVine = track(makeEcoMaterial(
      {
        map: leafAtlas,
        alphaTest: 0.45,
        transparent: false,
        depthWrite: true,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      },
      { cullTier: 'propSmall', swayAmp: 0.048, swayFreq: 1.4, hangMode: true, rootAO: 0.16, uvMinY: 0.52, uvMaxY: 0.98, cacheTag: 'vine' }
    ));

    shared = {
      geoTurf, geoStone, geoShrub, geoGrass, geoFern, geoFlowerFoliage, geoFlowerBlossom, geoPot, geoVine,
      matTurf, matStone, matShrub, matGrass, matFern, matFlowerFoliage, matFlowerBlossom, matPot, matVine,
    };
    return shared;
  }

  function clearMeshes() {
    for (let i = 0; i < meshes.length; i++) {
      const m = meshes[i];
      if (m.parent) m.parent.remove(m);
      if (typeof m.dispose === 'function') m.dispose();
    }
    meshes.length = 0;
  }

  function populate(sourceHouses = null) {
    try {
      clearMeshes();
      const res = ensureResources();

      const rawHouses = Array.isArray(sourceHouses) && sourceHouses.length > 0 ? sourceHouses : BUILDINGS_LOCAL;
      const offsetByKey = new Map();
      for (let bi = 0; bi < BUILDINGS_LOCAL.length; bi++) {
        const bl = BUILDINGS_LOCAL[bi];
        if (bl.offsetY) {
          offsetByKey.set(`${Math.round(bl.lx * 10)}|${Math.round(bl.lz * 10)}`, Number(bl.offsetY));
        }
      }
      const houses = rawHouses.map((b, idx) => {
        const archId = inferArchetype(b, idx);
        const spec = ARCH_SPECS[archId] || ARCH_SPECS.townhouse_row_stepped;
        const footW = b.w || spec.footW;
        const footD = b.d || spec.footD;
        const uScale = Number.isFinite(b.totalScale)
          ? Math.max(0.75, Math.min(2.6, Number(b.totalScale)))
          : Math.max(0.75, Math.min(2.6, footW / spec.footW));
        const rot = Number(b.rot || 0);
        const baseTierY = Number.isFinite(b.yBase) ? b.yBase : getTierYByName(b.tier);
        const key = `${Math.round(Number(b.lx || 0) * 10)}|${Math.round(Number(b.lz || 0) * 10)}`;
        const offsetY = Number.isFinite(b.offsetY) ? Number(b.offsetY) : (offsetByKey.get(key) || 0);
        const tierY = baseTierY + offsetY;
        const district = classifyDistrict({ ...b, archId });
        return {
          idx,
          lx: Number(b.lx || 0),
          lz: Number(b.lz || 0),
          w: footW,
          d: footD,
          rot,
          cos: Math.cos(rot),
          sin: Math.sin(rot),
          archId,
          spec,
          uScale,
          wallHalfW: spec.wallHalfW * uScale + 0.21 * uScale, // match stone plinth outer rim
          wallHalfD: spec.wallHalfD * uScale + 0.21 * uScale,
          plasterHalfW: spec.wallHalfW * uScale + 0.08 * uScale,
          plasterHalfD: spec.wallHalfD * uScale + 0.08 * uScale,
          doorLocalX: spec.doorX * uScale,
          tierY,
          tier: b.tier || 'tier1',
          type: b.type || 'A',
          district,
          ivyFlag: Boolean(b.ivy),
          lotId: b.lotId || '',
        };
      });

      const localToCity = (h, hx, hz) => ({
        lx: h.lx + hx * h.cos + hz * h.sin,
        lz: h.lz - hx * h.sin + hz * h.cos,
      });

      const sampleGroundY = (lx, lz, fallbackY) => {
        const wp = cityLocalToWorld(lx, lz);
        const th = getTerrainHeight(wp.x, wp.z, seed);
        return Number.isFinite(th) && Math.abs(th - fallbackY) < 0.85 ? th : fallbackY;
      };

      const isInsideBalconyStairZone = (h, hx, hz, pad = 0.28) => {
        if (!h.spec.hasStairs) return false;
        const s = h.uScale;
        // Compact L-shaped stone stair anchored to front arched door (local x ∈ [-0.03, 4.31], z ∈ [2.9, 5.4])
        if (hx >= -0.1 * s - pad && hx <= 4.35 * s + pad && hz >= 2.9 * s - pad && hz <= 5.5 * s + pad) {
          return true;
        }
        // Left stone wing + wooden awning footprint (local x ∈ [-3.2, -2.0], z ∈ [-1.0, 2.4])
        if (hx >= -3.2 * s - pad && hx <= -1.9 * s + pad && hz >= -1.0 * s - pad && hz <= 2.4 * s + pad) {
          return true;
        }
        return false;
      };

      const isOnMainRoad = (lx, lz, pad = 0.35) => {
        for (let i = 0; i < ROADS.length; i++) {
          const r = ROADS[i];
          if (distToPolylineLocal(lx, lz, r.pts) < r.width * 0.5 + pad) return true;
        }
        return false;
      };

      const isInsideOtherHouse = (lx, lz, skipIdx, pad = 0.25) => {
        const box = { lx, lz, w: pad * 2, d: pad * 2, rot: 0 };
        for (let i = 0; i < houses.length; i++) {
          if (i === skipIdx) continue;
          const oh = houses[i];
          if (Math.abs(lx - oh.lx) > oh.w + oh.d + 2 || Math.abs(lz - oh.lz) > oh.w + oh.d + 2) continue;
          const wallBox = { lx: oh.lx, lz: oh.lz, w: oh.wallHalfW * 2, d: oh.wallHalfD * 2, rot: oh.rot };
          if (obbOverlap2D(box, wallBox, 0.25)) return true;
        }
        return false;
      };

      const isInsideOwnHouseFootprint = (h, hx, hz, pad = 0.25) => {
        return Math.abs(hx) < h.wallHalfW + pad && Math.abs(hz) < h.wallHalfD + pad;
      };

      const isValidCitySpot = (lx, lz, pad = 0.28, roadPad = 0.25) => {
        if (!isInsideMainWallLocal(lx, lz, -(pad + 2.8))) return false;
        if (Math.hypot(lx - FOUNTAIN_LOCAL.lx, lz - FOUNTAIN_LOCAL.lz) < FOUNTAIN_LOCAL.r + pad + 0.6) return false;
        if (Math.hypot(lx - STATUE_PLAZA_LOCAL.lx, lz - STATUE_PLAZA_LOCAL.lz) < STATUE_PLAZA_LOCAL.poolR + pad + 2.6) return false;
        if (Math.hypot(lx - WAYPOINT_LOCAL.lx, lz - WAYPOINT_LOCAL.lz) < 5.5 + pad) return false;
        if (lz > GATE_LOCAL.lz - 18 && Math.abs(lx) < 15.0) return false;
        if (Math.abs(lz - TIER2_RETAINING_Z) < pad + 0.8) return false;
        const hqBox = { lx: KNIGHTS_HQ_LOCAL.lx, lz: KNIGHTS_HQ_LOCAL.lz + 2, w: 66, d: 50, rot: KNIGHTS_HQ_LOCAL.rotY };
        if (obbOverlap2D({ lx, lz, w: pad * 2, d: pad * 2, rot: 0 }, hqBox, 0.6)) return false;
        for (let i = 0; i < WINDMILLS.length; i++) {
          if (Math.hypot(lx - WINDMILLS[i].lx, lz - WINDMILLS[i].lz) < WINDMILLS[i].padR + pad + 1.2) return false;
        }
        for (let i = 0; i < STAIRS.length; i++) {
          const st = STAIRS[i];
          const zMid = (st.zBottom + st.zTop) * 0.5;
          const zLen = Math.abs(st.zBottom - st.zTop) + 3.6;
          if (obbOverlap2D({ lx, lz, w: pad * 2, d: pad * 2, rot: 0 }, { lx: st.lx, lz: zMid, w: st.width + 1.4, d: zLen, rot: st.rotY || 0 }, 0.35)) {
            return false;
          }
        }
        for (let i = 0; i < PARKS.length; i++) {
          const p = PARKS[i];
          if (obbOverlap2D({ lx, lz, w: pad * 2, d: pad * 2, rot: 0 }, { lx: p.lx, lz: p.lz, w: p.w, d: p.d, rot: p.rotY || 0 }, 0.25)) {
            return false;
          }
        }
        if (isOnMainRoad(lx, lz, roadPad)) return false;
        return true;
      };

      const isInsideAnyDoorwayCorridor = (lx, lz) => {
        for (let i = 0; i < houses.length; i++) {
          const h = houses[i];
          const dx = lx - h.lx;
          const dz = lz - h.lz;
          if (dx * dx + dz * dz > (h.wallHalfD + 5.0) * (h.wallHalfD + 5.0)) continue;
          const hx = dx * h.cos - dz * h.sin;
          const hz = dx * h.sin + dz * h.cos;
          if (Math.abs(hx - h.doorLocalX) < DOOR_CLEAR_HALF_W && hz > h.wallHalfD - 0.15 && hz < h.wallHalfD + DOOR_CLEAR_DEPTH) {
            return true;
          }
        }
        return false;
      };

      // Buffers for up to 9 InstancedMeshes
      const buckets = {
        turf: [],
        stone: [],
        shrub: [],
        grass: [],
        fern: [],
        flowerFoliage: [],
        flowerBlossom: [],
        pot: [],
        vine: [],
      };

      const _dummy = new THREE.Object3D();
      const _col = new THREE.Color();
      const pushInst = (list, x, y, z, rx, ry, rz, sx, sy, sz, hexColor) => {
        _dummy.position.set(x, y, z);
        _dummy.rotation.set(rx, ry, rz);
        _dummy.scale.set(sx, sy, sz);
        _dummy.updateMatrix();
        list.push({
          matrix: _dummy.matrix.clone(),
          color: hexColor,
          lx: x,
          lz: z,
        });
      };

      const pick = (arr, rng) => arr[Math.floor(rng() * arr.length) % arr.length];
      let housesDecorated = 0;

      // =====================================================================
      // PASS 1: Contextual micro-ecosystem hugging EVERY house
      // =====================================================================
      for (let i = 0; i < houses.length; i++) {
        const h = houses[i];
        const pal = DISTRICT_PALETTES[h.district] || DISTRICT_PALETTES.fountain_plaza;
        const rng = makeRng(seed + i * 97 + Math.round(h.lx * 3 + h.lz * 5));
        let addedForHouse = 0;

        const safePlace = (hx, hz, pad, roadPad = 0.22) => {
          if (isInsideOwnHouseFootprint(h, hx, hz, 0.25)) return null;
          if (isInsideBalconyStairZone(h, hx, hz, pad)) return null;
          if (Math.abs(hx - h.doorLocalX) < DOOR_CLEAR_HALF_W + pad * 0.25 && hz > h.wallHalfD - 0.15 && hz < h.wallHalfD + DOOR_CLEAR_DEPTH) {
            return null;
          }
          const c = localToCity(h, hx, hz);
          if (!isValidCitySpot(c.lx, c.lz, pad, roadPad)) return null;
          if (isInsideOtherHouse(c.lx, c.lz, i, Math.max(0.25, pad * 0.65))) return null;
          return c;
        };

        // 1. Flanking doorway terracotta pots / wooden flower boxes (corridor >= 1.9m clear!)
        for (const side of [-1, 1]) {
          const asym = (rng() - 0.5) * 0.28; // ±0.14m organic asymmetry
          const hx = h.doorLocalX + side * (DOOR_CLEAR_HALF_W + 0.36) + asym * side;
          const hz = h.wallHalfD + 0.44 + (rng() - 0.5) * 0.14;
          const spot = safePlace(hx, hz, 0.32, 0.16);
          if (!spot) continue;
          const gy = sampleGroundY(spot.lx, spot.lz, h.tierY);
          const potScale = 0.88 + rng() * 0.26;
          const potCol = pick(POT_COLORS, rng);
          pushInst(buckets.pot, spot.lx, gy - 0.02, spot.lz, 0, rng() * Math.PI * 2, 0, potScale, potScale, potScale, potCol);
          // Overflowing foliage + district blossom inside pot (sits securely at rim height)
          const flTopY = gy + 0.36 * potScale;
          const fScale = potScale * (0.76 + rng() * 0.18);
          const fRot = rng() * Math.PI;
          pushInst(buckets.flowerFoliage, spot.lx, flTopY, spot.lz, 0, fRot, 0, fScale, fScale, fScale, pick(pal.grass, rng));
          pushInst(buckets.flowerBlossom, spot.lx, flTopY + 0.04, spot.lz, 0, fRot, 0, fScale, fScale, fScale, pick(pal.flower, rng));
          addedForHouse++;
        }

        // 2. Soft scalloped turf skirt pads + low stone border pebbles hugging wall edges (+0.03m polygonOffset)
        const turfSpecs = [];
        // Front non-door side(s)
        const frontLeftW = (h.doorLocalX - DOOR_CLEAR_HALF_W) - (-h.wallHalfW);
        const frontRightW = h.wallHalfW - (h.doorLocalX + DOOR_CLEAR_HALF_W);
        if (frontLeftW > 0.9) {
          turfSpecs.push({ hx: -h.wallHalfW + frontLeftW * 0.46, hz: h.wallHalfD + 0.56, sx: Math.min(1.8, frontLeftW * 0.62), sz: 0.95, ry: h.rot });
        }
        if (frontRightW > 0.9 && !h.spec.hasStairs) {
          turfSpecs.push({ hx: h.wallHalfW - frontRightW * 0.46, hz: h.wallHalfD + 0.56, sx: Math.min(1.9, frontRightW * 0.62), sz: 0.98, ry: h.rot });
        }
        // Both side flanks
        turfSpecs.push({ hx: -h.wallHalfW - 0.52, hz: (rng() - 0.5) * h.wallHalfD * 0.55, sx: 0.92, sz: Math.min(2.6, h.wallHalfD * 0.92), ry: h.rot });
        turfSpecs.push({ hx: h.wallHalfW + 0.52, hz: (rng() - 0.5) * h.wallHalfD * 0.55, sx: 0.92, sz: Math.min(2.6, h.wallHalfD * 0.92), ry: h.rot });

        for (let ti = 0; ti < turfSpecs.length; ti++) {
          const ts = turfSpecs[ti];
          const spot = safePlace(ts.hx, ts.hz, 0.36, 0.30);
          if (!spot) continue;
          const gy = sampleGroundY(spot.lx, spot.lz, h.tierY);
          pushInst(buckets.turf, spot.lx, gy + 0.03, spot.lz, 0, ts.ry + (rng() - 0.5) * 0.08, 0, ts.sx, 1.0, ts.sz, pick(pal.turf, rng));
          // Low edging stones along outer front edge of turf bed
          if (rng() > 0.25) {
            const stSpot = safePlace(ts.hx + (ts.hx < 0 ? -0.32 : ts.hx > 0 ? 0.32 : 0), ts.hz + (ti < 2 ? 0.45 : 0), 0.20, 0.22);
            if (stSpot) {
              const sgy = sampleGroundY(stSpot.lx, stSpot.lz, h.tierY);
              const sc = 0.78 + rng() * 0.42;
              pushInst(buckets.stone, stSpot.lx, sgy - 0.02, stSpot.lz, 0, ts.ry + (rng() - 0.5) * 0.6, 0, sc, sc, sc, pick(pal.stone, rng));
            }
          }
          addedForHouse++;
        }

        // 3. Plinth skirt weeds, moss tufts & tiny wildflowers (front + both sides, emphasized corners!)
        const isArtisan = h.district === 'artisan_outer';
        const grassScaleBoost = isArtisan ? 1.24 : 1.0;

        // 4 plinth corners (denser grounding tufts!)
        const corners = [
          [-h.wallHalfW - 0.24, h.wallHalfD + 0.22],
          [h.wallHalfW + 0.24, h.wallHalfD + 0.22],
          [-h.wallHalfW - 0.24, -h.wallHalfD - 0.22],
          [h.wallHalfW + 0.24, -h.wallHalfD - 0.22],
        ];
        for (let ci = 0; ci < corners.length; ci++) {
          const [cx, cz] = corners[ci];
          const spot = safePlace(cx + (rng() - 0.5) * 0.16, cz + (rng() - 0.5) * 0.16, 0.24, 0.14);
          if (!spot) continue;
          const gy = sampleGroundY(spot.lx, spot.lz, h.tierY);
          const sc = (0.85 + rng() * 0.45) * grassScaleBoost;
          pushInst(buckets.grass, spot.lx, gy - 0.02, spot.lz, 0, rng() * Math.PI, 0, sc, sc * (0.9 + rng() * 0.25), sc, pick(pal.grass, rng));
          if (ci < 2 && rng() > 0.34) {
            const shSpot = safePlace(cx * 1.08, cz + (cz > 0 ? 0.22 : -0.22), 0.48, 0.34);
            if (shSpot) {
              const sgy = sampleGroundY(shSpot.lx, shSpot.lz, h.tierY);
              const shSc = (0.72 + rng() * 0.36) * (h.archId === 'townhouse_row_stepped' ? 1.06 : 0.96);
              pushInst(buckets.shrub, shSpot.lx, sgy - 0.03, shSpot.lz, 0, rng() * Math.PI * 2, 0, shSc, shSc * (0.85 + rng() * 0.25), shSc, pick(pal.shrub, rng));
            }
          }
          addedForHouse++;
        }

        // Front plinth skirt (skip doorway corridor)
        const frontSteps = 4;
        for (let fi = 0; fi < frontSteps; fi++) {
          const t = (fi + 0.5) / frontSteps;
          const hx = -h.wallHalfW + t * (h.wallHalfW * 2);
          const hz = h.wallHalfD + 0.28 + rng() * 0.28;
          const spot = safePlace(hx, hz, 0.22, 0.16);
          if (!spot) continue;
          const gy = sampleGroundY(spot.lx, spot.lz, h.tierY);
          const sc = (0.76 + rng() * 0.42) * grassScaleBoost;
          pushInst(buckets.grass, spot.lx, gy - 0.02, spot.lz, 0, rng() * Math.PI, 0, sc, sc, sc, pick(pal.grass, rng));
          if (rng() > 0.42) {
            const flSc = 0.72 + rng() * 0.34;
            const rot = rng() * Math.PI;
            pushInst(buckets.flowerFoliage, spot.lx + (rng() - 0.5) * 0.18, gy - 0.02, spot.lz + 0.12, 0, rot, 0, flSc, flSc, flSc, pick(pal.grass, rng));
            pushInst(buckets.flowerBlossom, spot.lx + (rng() - 0.5) * 0.18, gy + 0.01, spot.lz + 0.12, 0, rot, 0, flSc, flSc, flSc, pick(pal.flower, rng));
          }
          addedForHouse++;
        }

        // Both side plinth skirts
        for (const side of [-1, 1]) {
          const sideSteps = 3;
          for (let si = 0; si < sideSteps; si++) {
            const t = (si + 0.5) / sideSteps;
            const hz = -h.wallHalfD * 0.78 + t * (h.wallHalfD * 1.56);
            const hx = side * (h.wallHalfW + 0.28 + rng() * 0.24);
            const spot = safePlace(hx, hz, 0.22, 0.18);
            if (!spot) continue;
            const gy = sampleGroundY(spot.lx, spot.lz, h.tierY);
            const sc = (0.78 + rng() * 0.42) * grassScaleBoost;
            pushInst(buckets.grass, spot.lx, gy - 0.02, spot.lz, 0, rng() * Math.PI, 0, sc, sc, sc, pick(pal.grass, rng));
            if (isArtisan && rng() > 0.55) {
              const fnSc = 0.72 + rng() * 0.36;
              pushInst(buckets.fern, spot.lx + side * 0.16, gy - 0.02, spot.lz, 0, rng() * Math.PI * 2, 0, fnSc, fnSc, fnSc, pick(pal.grass, rng));
            } else if (rng() > 0.62) {
              const flSc = 0.68 + rng() * 0.32;
              const rot = rng() * Math.PI;
              pushInst(buckets.flowerFoliage, spot.lx + side * 0.10, gy - 0.02, spot.lz, 0, rot, 0, flSc, flSc, flSc, pick(pal.grass, rng));
              pushInst(buckets.flowerBlossom, spot.lx + side * 0.10, gy + 0.01, spot.lz, 0, rot, 0, flSc, flSc, flSc, pick(pal.flower, rng));
            }
            addedForHouse++;
          }
        }

        // 4. Wall-climbing vines & window-sill trailing ivy
        const vineChance = h.archId === 'inn_u_court' || h.archId === 'townhouse_row_stepped' ? 0.58 : h.ivyFlag ? 0.65 : h.lotId === 'infill' ? 0.48 : 0.34;
        if (rng() < vineChance) {
          const wallOut = 0.055; // strict +0.04..0.06m offset outside plaster/stone (zero z-fighting!)
          // Side wall vine climbing from base plinth upward
          const vineSide = rng() > 0.5 ? 1 : -1;
          const vZ = (rng() - 0.5) * h.wallHalfD * 1.1;
          const vc = localToCity(h, vineSide * (h.plasterHalfW + wallOut + 0.14 * h.uScale), vZ);
          const vgy = sampleGroundY(vc.lx, vc.lz, h.tierY);
          const vSc = h.uScale * (0.85 + rng() * 0.38);
          pushInst(
            buckets.vine,
            vc.lx,
            vgy + 0.28 * h.uScale,
            vc.lz,
            0,
            h.rot + (vineSide > 0 ? Math.PI * 0.5 : -Math.PI * 0.5),
            0,
            vSc,
            vSc * (1.05 + rng() * 0.35),
            1.0,
            pick(pal.vine, rng)
          );
          // Optional front trailing vine beneath window sill (away from doorway & stairs!)
          const frontWinX = h.archId === 'townhouse_row_stepped' ? h.uScale * 1.4 : -h.uScale * 1.75;
          if (Math.abs(frontWinX - h.doorLocalX) > DOOR_CLEAR_HALF_W + 0.35 && !isInsideBalconyStairZone(h, frontWinX, h.wallHalfD + 0.2, 0.25)) {
            const fvc = localToCity(h, frontWinX, h.plasterHalfD + wallOut + 0.14 * h.uScale);
            const fgy = sampleGroundY(fvc.lx, fvc.lz, h.tierY);
            pushInst(
              buckets.vine,
              fvc.lx,
              fgy + 0.92 * h.uScale,
              fvc.lz,
              0,
              h.rot,
              0,
              vSc * 0.86,
              vSc * 0.92,
              1.0,
              pick(pal.vine, rng)
            );
          }
          addedForHouse++;
        }

        if (addedForHouse > 0) housesDecorated++;
      }

      // =====================================================================
      // PASS 2: Courtyard & alley-corner wild clusters
      // (reads cityLayout.courtyardSlots / alleyCornerSlots if exported, else deterministic probe)
      // =====================================================================
      const explicitSlots = [];
      if (Array.isArray(cityLayout.courtyardSlots)) {
        for (const s of cityLayout.courtyardSlots) explicitSlots.push({ lx: s.lx, lz: s.lz, tier: s.tier || 'tier1', kind: 'courtyard' });
      }
      if (Array.isArray(cityLayout.alleyCornerSlots)) {
        for (const s of cityLayout.alleyCornerSlots) explicitSlots.push({ lx: s.lx, lz: s.lz, tier: s.tier || 'tier1', kind: 'alley' });
      }

      const cornerCandidates = explicitSlots.length > 0 ? explicitSlots : [];
      if (cornerCandidates.length === 0) {
        // Deterministically probe back/side pockets nestled near every 2nd house
        for (let i = 0; i < houses.length; i += 2) {
          const h = houses[i];
          const c = localToCity(h, (i % 4 === 0 ? -1 : 1) * (h.wallHalfW + 1.45), -h.wallHalfD - 1.35);
          if (isValidCitySpot(c.lx, c.lz, 0.85, 0.55) && !isInsideOtherHouse(c.lx, c.lz, i, 0.55) && !isInsideAnyDoorwayCorridor(c.lx, c.lz)) {
            cornerCandidates.push({ lx: c.lx, lz: c.lz, tier: h.tier, district: h.district, tierY: h.tierY });
          }
        }
      }

      for (let ci = 0; ci < cornerCandidates.length && ci < 78; ci++) {
        const slot = cornerCandidates[ci];
        if (!isValidCitySpot(slot.lx, slot.lz, 0.65, 0.55) || isInsideAnyDoorwayCorridor(slot.lx, slot.lz)) continue;
        const rng = makeRng(seed + 5003 + ci * 131);
        const district = slot.district || classifyDistrict(slot);
        const pal = DISTRICT_PALETTES[district] || DISTRICT_PALETTES.artisan_outer;
        const gy = sampleGroundY(slot.lx, slot.lz, slot.tierY ?? getTierYByName(slot.tier));

        // 1 compact domed shrub
        const shSc = 0.82 + rng() * 0.42;
        pushInst(buckets.shrub, slot.lx, gy - 0.03, slot.lz, 0, rng() * Math.PI * 2, 0, shSc, shSc * 0.92, shSc, pick(pal.shrub, rng));

        // 2–3 tall fern / weed / wildflower sprays hugging the shrub
        const sprayCount = 2 + (rng() > 0.45 ? 1 : 0);
        for (let k = 0; k < sprayCount; k++) {
          const ang = (k / sprayCount) * Math.PI * 2 + rng() * 0.8;
          const dist = 0.58 + rng() * 0.52;
          const sx = slot.lx + Math.cos(ang) * dist;
          const sz = slot.lz + Math.sin(ang) * dist;
          if (!isValidCitySpot(sx, sz, 0.28, 0.42) || isInsideAnyDoorwayCorridor(sx, sz)) continue;
          const sgy = sampleGroundY(sx, sz, gy);
          const fnSc = 0.78 + rng() * 0.42;
          pushInst(buckets.fern, sx, sgy - 0.02, sz, 0, rng() * Math.PI * 2, 0, fnSc, fnSc, fnSc, pick(pal.grass, rng));
          if (k === 0) {
            const flSc = 0.82 + rng() * 0.34;
            const rot = rng() * Math.PI;
            pushInst(buckets.flowerFoliage, sx + 0.14, sgy - 0.02, sz - 0.12, 0, rot, 0, flSc, flSc, flSc, pick(pal.grass, rng));
            pushInst(buckets.flowerBlossom, sx + 0.14, sgy + 0.01, sz - 0.12, 0, rot, 0, flSc, flSc, flSc, pick(pal.flower, rng));
          }
        }
      }

      // =====================================================================
      // BUILD <= 9 INSTANCED MESH DRAW CALLS (frustumCulled = false!)
      // =====================================================================
      const buildIM = (name, geo, mat, list, receiveShadow) => {
        if (!list.length) return null;
        const im = new THREE.InstancedMesh(geo, mat, list.length);
        im.name = name;
        im.castShadow = false;
        im.receiveShadow = receiveShadow;
        im.frustumCulled = false; // city-wide InstancedMesh; GPU uCullDist handles exact 2-tier distance culling!
        im.userData._skipBatch = true;
        im.userData._isHouseEco = true;
        for (let i = 0; i < list.length; i++) {
          im.setMatrixAt(i, list[i].matrix);
          _col.setHex(list[i].color);
          im.setColorAt(i, _col);
        }
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        group.add(im);
        meshes.push(im);
        return im;
      };

      buildIM('eco_turf_skirt', res.geoTurf, res.matTurf, buckets.turf, true);
      buildIM('eco_border_stones', res.geoStone, res.matStone, buckets.stone, true);
      buildIM('eco_shrub_domes', res.geoShrub, res.matShrub, buckets.shrub, true);
      buildIM('eco_grass_weeds', res.geoGrass, res.matGrass, buckets.grass, true);
      buildIM('eco_ferns_courtyard', res.geoFern, res.matFern, buckets.fern, true);
      buildIM('eco_flower_foliage', res.geoFlowerFoliage, res.matFlowerFoliage, buckets.flowerFoliage, false);
      buildIM('eco_flower_blossoms', res.geoFlowerBlossom, res.matFlowerBlossom, buckets.flowerBlossom, false);
      buildIM('eco_planter_pots', res.geoPot, res.matPot, buckets.pot, false);
      buildIM('eco_vines_wall', res.geoVine, res.matVine, buckets.vine, false);

      // Compute exact triangle & doorway-blocking audit counts
      const totalTris =
        buckets.turf.length * countGeoTris(res.geoTurf) +
        buckets.stone.length * countGeoTris(res.geoStone) +
        buckets.shrub.length * countGeoTris(res.geoShrub) +
        buckets.grass.length * countGeoTris(res.geoGrass) +
        buckets.fern.length * countGeoTris(res.geoFern) +
        buckets.flowerFoliage.length * countGeoTris(res.geoFlowerFoliage) +
        buckets.flowerBlossom.length * countGeoTris(res.geoFlowerBlossom) +
        buckets.pot.length * countGeoTris(res.geoPot) +
        buckets.vine.length * countGeoTris(res.geoVine);

      let doorwayBlockedCount = 0;
      const checkBlocking = (list) => {
        for (let i = 0; i < list.length; i++) {
          if (isInsideAnyDoorwayCorridor(list[i].lx, list[i].lz)) doorwayBlockedCount++;
        }
      };
      checkBlocking(buckets.pot);
      checkBlocking(buckets.shrub);
      checkBlocking(buckets.stone);

      lastAudit = {
        housesDecorated,
        ecoInstancedDrawCalls: meshes.length,
        ecoTotalTriangles: totalTris,
        doorwayBlockedCount,
        optionalEcoGltfFound,
        instanceCounts: {
          turf: buckets.turf.length,
          stone: buckets.stone.length,
          shrub: buckets.shrub.length,
          grass: buckets.grass.length,
          fern: buckets.fern.length,
          flowerFoliage: buckets.flowerFoliage.length,
          flowerBlossom: buckets.flowerBlossom.length,
          pot: buckets.pot.length,
          vine: buckets.vine.length,
        },
        buildError: '',
      };

      if (renderer && scene && camera && typeof renderer.compile === 'function') {
        try {
          renderer.compile(scene, camera);
        } catch (compileErr) {
          console.error('[HOUSE_ECO_ERROR]', compileErr);
        }
      }
      return lastAudit;
    } catch (err) {
      console.error('[HOUSE_ECO_ERROR]', err);
      lastAudit = {
        ...lastAudit,
        buildError: err?.message || String(err),
      };
      return lastAudit;
    }
  }

  function getAuditInfo({ fps = 60, drawCallsSceneMain = 0 } = {}) {
    const shaderCompileErrors = renderer ? checkRendererProgramErrors(renderer) : 0;
    return {
      housesDecorated: lastAudit.housesDecorated,
      ecoInstancedDrawCalls: lastAudit.ecoInstancedDrawCalls,
      ecoTotalTriangles: lastAudit.ecoTotalTriangles,
      doorwayBlockedCount: lastAudit.doorwayBlockedCount,
      optionalEcoGltfFound: lastAudit.optionalEcoGltfFound,
      drawCallsSceneMain,
      shaderCompileErrors,
      fps: Math.round(fps),
    };
  }

  function dispose() {
    clearMeshes();
    for (let i = 0; i < disposables.length; i++) {
      const d = disposables[i];
      if (d && typeof d.dispose === 'function') d.dispose();
    }
    disposables.length = 0;
    shared = null;
    if (group.parent) group.parent.remove(group);
  }

  return {
    group,
    populate,
    getAuditInfo,
    dispose,
  };
}
