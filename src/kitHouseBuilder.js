import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { applyStylizedShader, checkRendererProgramErrors } from './shaders.js';
import { getTerrainHeight } from './terrain.js';
import {
  cityLocalToWorld,
  cityLocalAngleToWorld,
  getTierYByName,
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
import { applyWorldBoxUV } from './textures.js';
import { createHD2DTreeBatchSystem } from './trees.js';

/**
 * Static raw GitHub CDN base URL (branch `DanhNhap`) — NEVER calls `api.github.com`
 * and NEVER downloads the two heavy 102.58 MB `.glb` buildings at boot.
 */
export const KIT_REPO_RAW_BASE =
  'https://raw.githubusercontent.com/Tbeat-dev/kho-assets/DanhNhap/building/Medieval%20Village%20MegaKit%5BStandard%5D/glTF/';

/**
 * Exact 34 modular `.gltf` files confirmed in `kho_assets_index_v1`.
 */
export const KIT_CORE_34_FILES = [
  'Wall_Plaster_Straight.gltf',
  'Wall_Plaster_Straight_Base.gltf',
  'Wall_Plaster_WoodGrid.gltf',
  'Wall_UnevenBrick_Straight.gltf',
  'Wall_Arch.gltf',
  'Corner_Exterior_Wood.gltf',
  'Corner_Exterior_Brick.gltf',
  'Roof_RoundTiles_4x6.gltf',
  'Roof_RoundTiles_6x8.gltf',
  'Roof_Front_Brick4.gltf',
  'Roof_Front_Brick6.gltf',
  'Roof_Dormer_RoundTile.gltf',
  'Roof_Tower_RoundTiles.gltf',
  'Roof_FrontSupports.gltf',
  'Overhang_Plaster_Long.gltf',
  'Overhang_Plaster_Corner.gltf',
  'Overhang_Roof_Plaster.gltf',
  'Prop_Support.gltf',
  'Wall_Plaster_Door_RoundInset.gltf',
  'Wall_UnevenBrick_Door_Round.gltf',
  'Door_1_Round.gltf',
  'Door_2_Flat.gltf',
  'DoorFrame_Round_WoodDark.gltf',
  'Wall_Plaster_Window_Wide_Round.gltf',
  'Wall_UnevenBrick_Window_Thin_Round.gltf',
  'Window_Wide_Round1.gltf',
  'Window_Thin_Flat1.gltf',
  'WindowShutters_Wide_Round_Open.gltf',
  'Prop_Chimney.gltf',
  'Prop_Chimney2.gltf',
  'Stairs_Exterior_Straight.gltf',
  'Balcony_Cross_Straight.gltf',
  'Balcony_Cross_Corner.gltf',
  'Floor_UnevenBrick.gltf',
];

/**
 * 5 Monumental Asymmetric Multi-Wing Mega-Compound Archetypes (replaces 4 tiny single boxes!)
 */
export const KIT_ARCHETYPES = [
  'estate_skybridge',
  'guild_l_wing',
  'inn_u_court',
  'keep_watchtower',
  'townhouse_row_stepped',
];

export const MEGA_COMPOUND_SPECS = {
  estate_skybridge: {
    title: 'Skybridge Estate',
    subtitle: '2 khối nối cầu trên cao',
    footW: 16.4,
    footD: 11.2,
    roofH: 14.2,
    wingCount: 3,
    subFacades: 3,
    hasCrossGableOrBridge: true,
    showroomX: -48,
  },
  guild_l_wing: {
    title: 'Guild L-Wing',
    subtitle: 'Dinh thự chữ L + ban công vòm',
    footW: 12.6,
    footD: 10.8,
    roofH: 14.6,
    wingCount: 3,
    subFacades: 3,
    hasCrossGableOrBridge: true,
    showroomX: -24,
  },
  inn_u_court: {
    title: 'Inn U-Court',
    subtitle: 'Quán trọ chữ U có sân hiên',
    footW: 14.2,
    footD: 11.6,
    roofH: 13.4,
    wingCount: 3,
    subFacades: 3,
    hasCrossGableOrBridge: true,
    showroomX: 0,
  },
  keep_watchtower: {
    title: 'Keep Watchtower',
    subtitle: 'Tháp canh đá + nhà phụ',
    footW: 12.2,
    footD: 9.8,
    roofH: 18.6,
    wingCount: 2,
    subFacades: 2,
    hasCrossGableOrBridge: true,
    showroomX: 24,
  },
  townhouse_row_stepped: {
    title: 'Stepped Row (3)',
    subtitle: 'Dãy phố 3 căn cao thấp',
    footW: 14.6,
    footD: 9.2,
    roofH: 13.8,
    wingCount: 3,
    subFacades: 3,
    hasCrossGableOrBridge: true,
    showroomX: 48,
  },
};

/**
 * Muted Ghibli / Mondstadt architectural color palette (ZERO neon yellow!).
 */
export const CITY_ROOF_TINTS = {
  terracotta: new THREE.Color('#8f382e'),
  terracottaPalette: [
    new THREE.Color('#8f382e'),
    new THREE.Color('#9c4033'),
    new THREE.Color('#7d3129'),
    new THREE.Color('#873a30'),
  ],
  honey: new THREE.Color('#8a5a32'),
  slate: new THREE.Color('#3f596e'),
  slatePalette: [
    new THREE.Color('#3a5266'),
    new THREE.Color('#3f596e'),
    new THREE.Color('#4a6780'),
  ],
};

export const KIT_SCALE_RULES = {
  estate_skybridge: { min: 0.96, max: 1.14, mul: 1.0 },
  guild_l_wing: { min: 0.96, max: 1.16, mul: 1.0 },
  inn_u_court: { min: 0.96, max: 1.14, mul: 1.0 },
  keep_watchtower: { min: 0.98, max: 1.18, mul: 1.02 },
  townhouse_row_stepped: { min: 0.96, max: 1.16, mul: 1.0 },
};

const PLASTER_INSTANCE_TINTS = [
  new THREE.Color('#9aa8b8'),
  new THREE.Color('#91a0b2'),
  new THREE.Color('#a3b0bf'),
  new THREE.Color('#8e9cae'),
];

const SHOWROOM_LOCAL = { lx: -120, lz: 500 };

export const SHOWROOM_HOUSES_META = KIT_ARCHETYPES.map((id) => ({
  id,
  label: id,
  title: MEGA_COMPOUND_SPECS[id].subtitle,
  x: MEGA_COMPOUND_SPECS[id].showroomX,
}));

export { SHOWROOM_LOCAL };

const TINY_EMPTY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const UNUSED_PBR_MAP_REGEX =
  /(_normal|_roughness|_orm|_metallic|_metalness|_ao|_height|_specular|_emissivemask)\.(png|jpg|jpeg|webp)(\?.*)?$/i;

const MAX_CONCURRENCY = 6;
const MAX_TEX_DIM = 512;

function detHash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function round2(n) {
  return Math.round(Number(n || 0) * 100) / 100;
}

export function normalizeAssetUrl(rawUrl) {
  if (!rawUrl) return '';
  if (rawUrl.startsWith('data:') || rawUrl.startsWith('blob:')) return rawUrl;

  let out = String(rawUrl)
    .replace(/%255B/gi, '%5B')
    .replace(/%255D/gi, '%5D')
    .replace(/%2520/gi, '%20');

  const schemeMatch = out.match(/^(https?:\/\/[^/]+)(\/.*)$/i);
  if (schemeMatch) {
    const origin = schemeMatch[1];
    const pathPart = schemeMatch[2]
      .split('/')
      .map((seg) => {
        if (!seg) return '';
        let decoded = seg;
        try {
          decoded = decodeURIComponent(seg);
        } catch {
          decoded = seg;
        }
        return encodeURIComponent(decoded);
      })
      .join('/');
    return `${origin}${pathPart}`;
  }

  return out
    .split('/')
    .map((seg) => {
      if (!seg) return '';
      let decoded = seg;
      try {
        decoded = decodeURIComponent(seg);
      } catch {
        decoded = seg;
      }
      return encodeURIComponent(decoded);
    })
    .join('/');
}

export function buildKitFileUrl(fileName) {
  const safeBase = normalizeAssetUrl(KIT_REPO_RAW_BASE);
  const safeName = encodeURIComponent(String(fileName || ''));
  return `${safeBase}${safeName}`;
}

function getTextureSourceKey(tex) {
  const img = tex?.image;
  if (img && typeof img.currentSrc === 'string' && img.currentSrc) return img.currentSrc;
  if (img && typeof img.src === 'string' && img.src) return img.src;
  if (tex?.source?.uuid) return `src:${tex.source.uuid}`;
  return tex?.uuid || '';
}

function getImageDimensions(img) {
  if (!img) return { w: 0, h: 0 };
  return {
    w: Number(img.naturalWidth || img.videoWidth || img.width || 0),
    h: Number(img.naturalHeight || img.videoHeight || img.height || 0),
  };
}

function optimizeBaseColorTexture(tex, textureCache, maxAniso) {
  if (!tex) return { tex: null, origMaxPx: 0, finalMaxPx: 0 };

  const key = getTextureSourceKey(tex);
  if (key && textureCache.has(key)) {
    return textureCache.get(key);
  }

  const dims = getImageDimensions(tex.image);
  const origMaxPx = Math.max(dims.w, dims.h);
  let outTex = tex;
  let finalMaxPx = origMaxPx;

  if (origMaxPx > MAX_TEX_DIM && typeof document !== 'undefined' && tex.image) {
    const scale = MAX_TEX_DIM / origMaxPx;
    const tw = Math.max(1, Math.round(dims.w * scale));
    const th = Math.max(1, Math.round(dims.h * scale));
    try {
      const canvas = document.createElement('canvas');
      canvas.width = tw;
      canvas.height = th;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'medium';
        ctx.drawImage(tex.image, 0, 0, tw, th);
        const scaledTex = new THREE.CanvasTexture(canvas);
        scaledTex.name = tex.name || '';
        scaledTex.flipY = tex.flipY;
        scaledTex.wrapS = tex.wrapS;
        scaledTex.wrapT = tex.wrapT;
        scaledTex.repeat.copy(tex.repeat);
        scaledTex.offset.copy(tex.offset);
        scaledTex.colorSpace = THREE.SRGBColorSpace;
        outTex = scaledTex;
        finalMaxPx = Math.max(tw, th);
      }
    } catch {
      outTex = tex;
      finalMaxPx = origMaxPx;
    }
  }

  outTex.colorSpace = THREE.SRGBColorSpace;
  outTex.magFilter = THREE.NearestFilter;
  outTex.minFilter = THREE.NearestMipmapLinearFilter;
  outTex.generateMipmaps = true;
  outTex.anisotropy = Math.min(4, Math.max(1, maxAniso || 1));
  outTex.needsUpdate = true;

  const entry = { tex: outTex, origMaxPx, finalMaxPx };
  if (key) textureCache.set(key, entry);
  return entry;
}

function normalizeGeometryAttributes(geo, keepColors = false) {
  if (!geo || !geo.attributes?.position) return geo;
  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  if (!geo.attributes.uv) {
    const count = geo.attributes.position.count;
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  if (keepColors && !geo.attributes.color) {
    const count = geo.attributes.position.count;
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(1), 3));
  }
  const allowed = keepColors
    ? new Set(['position', 'normal', 'uv', 'color'])
    : new Set(['position', 'normal', 'uv']);
  for (const attrName of Object.keys(geo.attributes)) {
    if (!allowed.has(attrName)) {
      geo.deleteAttribute(attrName);
    }
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Bake deep Vertex Cavity & Overhang AO directly into `geometry.attributes.color` (0 draw calls!):
 *   - Ground-contact crevice (y < 0.75m): 0.48 -> 0.96
 *   - Beneath eaves / overhangs / balcony decks / skybridge underside: 0.46 -> 0.62
 *   - Upward sky-facing faces (ny > 0.45): 0.95 -> 1.0
 */
function bakeCompoundVertexAO(geo, aoConfig) {
  if (!geo || !geo.attributes?.position) return geo;
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const count = pos.count;
  const cols = new Float32Array(count * 3);

  const eaveYs = Array.isArray(aoConfig?.eaveYs) ? aoConfig.eaveYs : [3.1, 6.2];
  const overhangBoxes = Array.isArray(aoConfig?.overhangBoxes) ? aoConfig.overhangBoxes : [];

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = norm ? norm.getY(i) : 0;

    let ao = ny > 0.45 ? 0.98 : ny < -0.25 ? 0.56 : 0.90;

    // Ground-base contact shadow (y < 0.75m)
    if (y < 0.75) {
      const gt = Math.max(0, y / 0.75);
      ao = Math.min(ao, 0.48 + 0.48 * gt);
    }

    // Shadow pockets under floor eaves & roof overhangs
    for (let ei = 0; ei < eaveYs.length; ei++) {
      const ey = eaveYs[ei];
      const d = ey - y;
      if (d >= -0.05 && d < 0.85) {
        const et = Math.max(0, d / 0.85);
        ao = Math.min(ao, 0.56 + 0.36 * et);
      }
    }

    // Deep overhang/balcony/skybridge cavity AO pockets
    for (let bi = 0; bi < overhangBoxes.length; bi++) {
      const b = overhangBoxes[bi];
      if (
        x >= b.minX &&
        x <= b.maxX &&
        y >= b.minY &&
        y <= b.maxY &&
        z >= b.minZ &&
        z <= b.maxZ
      ) {
        ao = Math.min(ao, b.ao ?? 0.50);
      }
    }

    // Subtle lift on sky-facing slopes
    if (ny > 0.5 && y > 4.0) {
      ao = Math.max(ao, 0.95);
    }

    ao = Math.max(0.46, Math.min(1.0, ao));
    cols[i * 3] = ao;
    cols[i * 3 + 1] = ao;
    cols[i * 3 + 2] = ao;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

function cloneForSafeMerge(srcGeo, matrixWorld, aoConfig = null) {
  if (!srcGeo || !srcGeo.attributes?.position) return null;
  const g = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo.clone();
  if (matrixWorld) g.applyMatrix4(matrixWorld);
  normalizeGeometryAttributes(g, Boolean(aoConfig));
  if (aoConfig) {
    bakeCompoundVertexAO(g, aoConfig);
  }
  return g;
}

/**
 * Thick pitched gable roof prism with ridge along Z (`axis = 'z'`) or X (`axis = 'x'`).
 * Solid front/back overhangs + eaves, clean world-meter UVs running downslope!
 */
function createGableRoofGeo(spanW, lengthL, ridgeH, { eaveOverhang = 0.42, gableOverhang = 0.36, thickness = 0.24, axis = 'z' } = {}) {
  const hw = spanW * 0.5 + eaveOverhang;
  const hl = lengthL + gableOverhang * 2;
  const slopeLen = Math.hypot(hw, ridgeH);
  const angle = Math.atan2(ridgeH, hw);

  const makeSlope = (side) => {
    const g = new THREE.BoxGeometry(slopeLen, thickness, hl);
    applyWorldBoxUV(g, 2.1, 2.5);
    g.translate(side * slopeLen * 0.5, -thickness * 0.5, 0);
    g.rotateZ(-side * angle);
    g.translate(0, ridgeH, 0);
    return g.index ? g.toNonIndexed() : g;
  };

  const parts = [makeSlope(1), makeSlope(-1)];
  for (const p of parts) normalizeGeometryAttributes(p);
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (merged) {
    if (axis === 'x') merged.rotateY(Math.PI * 0.5);
    normalizeGeometryAttributes(merged);
  }
  return merged;
}

/**
 * Solid triangular gable plaster/stone infill wall beneath a pitched roof.
 */
function createGableTriangleGeo(width, height, depth, axis = 'z') {
  const shape = new THREE.Shape();
  shape.moveTo(-width * 0.5, 0);
  shape.lineTo(width * 0.5, 0);
  shape.lineTo(0, height);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, steps: 1 });
  g.translate(0, 0, -depth * 0.5);
  if (axis === 'x') g.rotateY(Math.PI * 0.5);
  g.computeVertexNormals();
  applyWorldBoxUV(g, 2.2, 2.2);
  return normalizeGeometryAttributes(g.index ? g.toNonIndexed() : g);
}

/**
 * Outward-and-downward facing curved arch corbel bracket (positive signed volume, concave soffit faces +Z/-Y).
 */
function buildCurvedArchCorbelGeo({ depthZ = 1.78, dropY = 1.16, widthX = 0.34, segments = 6 } = {}) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(depthZ, 0);
  shape.lineTo(depthZ, -0.14);
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const z = depthZ * (1.0 - t);
    const y = -0.14 - (dropY - 0.14) * Math.pow(t, 1.45);
    shape.lineTo(z, y);
  }
  shape.lineTo(0, -dropY);
  shape.closePath();

  const g = new THREE.ExtrudeGeometry(shape, { depth: widthX, bevelEnabled: false, steps: 1 });
  g.rotateY(-Math.PI * 0.5);
  g.translate(widthX * 0.5, 0, 0);
  g.computeVertexNormals();
  applyWorldBoxUV(g, 1.6, 1.6);
  return normalizeGeometryAttributes(g.index ? g.toNonIndexed() : g);
}

/**
 * Build a solid wide multi-step stone stoop (3-4 horizontal steps descending +Z).
 */
function buildWideStoneStoopGeo({ width = 3.2, totalH = 0.92, depth = 1.45, stepCount = 3, buriedY = -0.60 } = {}) {
  const shape = new THREE.Shape();
  shape.moveTo(0, buriedY);
  shape.lineTo(depth, buriedY);
  shape.lineTo(depth, 0);
  const stepD = depth / stepCount;
  const stepH = totalH / stepCount;
  for (let i = 0; i < stepCount; i++) {
    const zOut = depth - i * stepD;
    const zIn = depth - (i + 1) * stepD;
    const yTop = (i + 1) * stepH;
    shape.lineTo(zOut, yTop);
    shape.lineTo(zIn, yTop);
  }
  shape.lineTo(0, totalH);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, steps: 1 });
  g.rotateY(-Math.PI * 0.5);
  g.translate(width * 0.5, 0, 0);
  g.computeVertexNormals();
  applyWorldBoxUV(g, 2.0, 2.0);
  return normalizeGeometryAttributes(g.index ? g.toNonIndexed() : g);
}

/**
 * Compact monolithic L-shaped stone stair with 8 clear steps (4 + 4), flat mid-landing & cheek walls.
 */
function buildCompactLStoneStairGroup({
  mat,
  doorThresholdY = 1.15,
  midLandingY = 0.58,
  buriedY = -0.55,
  addTempGeo,
}) {
  const grp = new THREE.Group();
  grp.name = 'balconyStairGroup';
  grp.userData._isBalconyStair = true;

  const pushBox = (w, h, d, x, y, z, name) => {
    const g = new THREE.BoxGeometry(w, h, d);
    applyWorldBoxUV(g, 2.0, 2.0);
    normalizeGeometryAttributes(g);
    addTempGeo(g);
    const m = new THREE.Mesh(g, mat);
    m.name = name;
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.bucket = 'macro';
    grp.add(m);
    return m;
  };

  const topW = 1.65;
  const topD = 1.40;
  pushBox(topW, doorThresholdY - buriedY, topD, 0, (doorThresholdY + buriedY) * 0.5, topD * 0.5 - 0.04, 'stair_top_landing');

  // Flight 1: 4 crisp steps descending rightward (+X)
  const f1Steps = 4;
  const f1StepW = 0.28;
  for (let i = 0; i < f1Steps; i++) {
    const sy = doorThresholdY - (i + 1) * ((doorThresholdY - midLandingY) / f1Steps);
    const sx = topW * 0.5 + f1StepW * 0.5 + i * f1StepW;
    pushBox(f1StepW + 0.02, sy - buriedY, topD, sx, (sy + buriedY) * 0.5, topD * 0.5 - 0.04, `stair_f1_step_${i}`);
  }

  // Flat corner landing turning 90 deg forward (+Z)
  const midX0 = topW * 0.5 + f1Steps * f1StepW;
  const midW = 1.24;
  pushBox(midW, midLandingY - buriedY, topD, midX0 + midW * 0.5, (midLandingY + buriedY) * 0.5, topD * 0.5 - 0.04, 'stair_mid_landing');

  // Flight 2: 4 crisp steps turning forward (+Z) down to street level
  const f2Steps = 4;
  const f2StepD = 0.28;
  const f2StartZ = topD - 0.04;
  for (let i = 0; i < f2Steps; i++) {
    const sy = midLandingY * (1.0 - (i + 1) / (f2Steps + 0.35));
    const sz = f2StartZ + f2StepD * 0.5 + i * f2StepD;
    pushBox(midW, sy - buriedY, f2StepD + 0.02, midX0 + midW * 0.5, (sy + buriedY) * 0.5, sz, `stair_f2_step_${i}`);
  }

  // Thick solid masonry cheek parapet walls framing both edges
  const cheekH = 0.48;
  pushBox(0.24, doorThresholdY + cheekH - buriedY, topD + 0.06, -topW * 0.5 - 0.08, (doorThresholdY + cheekH + buriedY) * 0.5, topD * 0.5 - 0.04, 'stair_cheek_left');
  pushBox(0.24, midLandingY + cheekH - buriedY, topD + f2Steps * f2StepD + 0.08, midX0 + midW + 0.10, (midLandingY + cheekH + buriedY) * 0.5, (topD + f2Steps * f2StepD) * 0.5 - 0.04, 'stair_cheek_right');
  pushBox(midW + 0.36, midLandingY + cheekH - buriedY, 0.22, midX0 + midW * 0.5, (midLandingY + cheekH + buriedY) * 0.5, 0.06, 'stair_cheek_back');

  return grp;
}

/**
 * Crisp 128x128 transparent emerald ivy & moss texture for beams, roofs & stone plinths.
 */
function createHouseIvyTexture128() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const cols = ['#214523', '#2e5d29', '#3f7332', '#52853a'];
    const stems = [24, 64, 104];
    for (let si = 0; si < stems.length; si++) {
      const sx = stems[si];
      const len = si === 1 ? 118 : 90 + si * 10;
      ctx.strokeStyle = '#1e3c1b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.quadraticCurveTo(sx + (si % 2 === 0 ? 10 : -10), len * 0.5, sx, len);
      ctx.stroke();

      for (let i = 0; i < 12; i++) {
        const t = i / 12;
        const y = t * len + 4;
        const x = sx + Math.sin(t * Math.PI * 2 + si) * 7 + (i % 2 === 0 ? -9 : 9);
        const r = (1.0 - t * 0.32) * (8.5 + (i % 3) * 2.5);
        ctx.fillStyle = cols[(i + si) % cols.length];
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * 0.72, i % 2 === 0 ? -0.45 : 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createNamePlaque(title, subtitle) {
  const group = new THREE.Group();
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 76;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#18241d';
    ctx.fillRect(0, 0, 320, 76);
    ctx.strokeStyle = '#c8d69a';
    ctx.lineWidth = 4;
    ctx.strokeRect(3, 3, 314, 70);
    ctx.fillStyle = '#f2ead2';
    ctx.font = 'bold 21px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(title, 160, 32);
    ctx.fillStyle = '#b9cf8e';
    ctx.font = '14px monospace';
    ctx.fillText(subtitle, 160, 56);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(5.6, 1.32),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide })
  );
  board.position.set(0, 1.25, 0);
  group.add(board);

  const post = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 1.0, 0.18),
    new THREE.MeshLambertMaterial({ color: '#4d3623' })
  );
  post.position.set(0, 0.5, -0.06);
  group.add(post);

  group.userData._disposables = [board.geometry, board.material, tex, post.geometry, post.material];
  return group;
}

function createWindmillLatticeSailTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 256);
    ctx.fillStyle = 'rgba(241, 232, 206, 0.88)';
    ctx.fillRect(4, 4, 120, 248);
    ctx.fillStyle = 'rgba(220, 208, 178, 0.55)';
    for (let y = 8; y < 252; y += 16) ctx.fillRect(4, y, 120, 2);
    ctx.fillStyle = '#5c4028';
    ctx.fillRect(0, 0, 8, 256);
    ctx.fillRect(120, 0, 8, 256);
    for (let y = 0; y <= 248; y += 36) ctx.fillRect(0, y, 128, 6);
    ctx.fillRect(61, 0, 6, 256);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function loadGltfOnce(loader, url) {
  return new Promise((resolve, reject) => loader.load(url, resolve, undefined, reject));
}

async function loadGltfWithRetry(loader, url, retries = 1) {
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await loadGltfOnce(loader, url);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

async function runWithConcurrency(items, maxConcurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = [];
  const count = Math.min(maxConcurrency, items.length);
  for (let i = 0; i < count; i++) {
    runners.push(
      (async () => {
        while (cursor < items.length) {
          const idx = cursor++;
          results[idx] = await worker(items[idx], idx);
        }
      })()
    );
  }
  await Promise.all(runners);
  return results;
}

function measureTemplateRoot(fileName, root, texMaxPx, origTexMaxPx) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  box.getSize(size);

  let tris = 0;
  let meshCount = 0;
  const matNames = new Set();
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    meshCount++;
    const g = obj.geometry;
    tris += g.index ? Math.round(g.index.count / 3) : g.attributes?.position ? Math.round(g.attributes.position.count / 3) : 0;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) if (m?.name) matNames.add(m.name);
  });

  return {
    name: fileName.replace(/\.gltf$/i, ''),
    fileName,
    w: round2(size.x),
    h: round2(size.y),
    d: round2(size.z),
    minX: round2(box.min.x),
    minY: round2(box.min.y),
    minZ: round2(box.min.z),
    maxX: round2(box.max.x),
    maxY: round2(box.max.y),
    maxZ: round2(box.max.z),
    tris,
    meshCount,
    materials: Array.from(matNames),
    origTexMaxPx,
    texMaxPx,
    status: 'ok',
  };
}

/**
 * Upgrade all 3 existing Mondstadt windmills inside `cityRoot` WITHOUT modifying `src/architecture.js`.
 */
export function upgradeWindmillsWithKitCap(cityRoot, roofTowerTemplate, textures) {
  if (!cityRoot || !roofTowerTemplate?.root) {
    return { replacedCount: 0, windmillCapReplaced: false };
  }

  const wmGroups = [];
  cityRoot.traverse((obj) => {
    if (obj && obj.name === 'windmill_blade_hub' && obj.parent && !obj.parent.userData._windmillKitUpgraded) {
      wmGroups.push({ wmGroup: obj.parent, hub: obj });
    }
  });

  if (wmGroups.length === 0) return { replacedCount: 0, windmillCapReplaced: false };

  const sailTex = createWindmillLatticeSailTexture();
  const matSail = new THREE.MeshLambertMaterial({
    map: sailTex,
    color: 0xffffff,
    transparent: true,
    alphaTest: 0.15,
    side: THREE.DoubleSide,
  });
  applyStylizedShader(matSail, { isArch: true, stylizedLight: true, heightFog: true, cacheTag: 'wmsail' });

  const matWoodDark = new THREE.MeshLambertMaterial({ color: 0x573b26 });
  applyStylizedShader(matWoodDark, { isArch: true, stylizedLight: true, heightFog: true, cacheTag: 'wmwood' });

  const matPlaster = new THREE.MeshLambertMaterial({
    map: textures?.plasterWall || textures?.city_wall_stone || null,
    color: 0x9aa8b8,
  });
  applyStylizedShader(matPlaster, { isArch: true, stylizedLight: true, heightFog: true, cacheTag: 'wmplas' });

  const matStone = new THREE.MeshLambertMaterial({
    map: textures?.city_wall_stone || textures?.stoneWall || null,
    color: 0x7f878e,
  });
  applyStylizedShader(matStone, { isArch: true, stylizedLight: true, heightFog: true, cacheTag: 'wmstone' });

  const matWinFrame = new THREE.MeshLambertMaterial({ color: 0x3b2618 });
  applyStylizedShader(matWinFrame, { isArch: true, heightFog: true, cacheTag: 'wmwinf' });

  const matWinGlass = new THREE.MeshLambertMaterial({
    color: 0x1b2633,
    emissive: 0xc98a36,
    emissiveIntensity: 0.04,
  });
  applyStylizedShader(matWinGlass, { isArch: true, heightFog: true, cacheTag: 'wmwing' });

  const capMetrics = roofTowerTemplate.metrics;
  const capRadius = Math.max(1.5, Math.max(capMetrics.w, capMetrics.d) * 0.5);
  const createdDisposables = [sailTex, matSail, matWoodDark, matPlaster, matStone, matWinFrame, matWinGlass];

  for (let wIdx = 0; wIdx < wmGroups.length; wIdx++) {
    const { wmGroup, hub } = wmGroups[wIdx];
    wmGroup.userData._windmillKitUpgraded = true;

    const approxScale = Math.max(0.8, Math.min(2.2, hub.position.y / 22.0));
    const baseH = 10.6 * approxScale;
    const upperH = 12.6 * approxScale;
    const rTop = 2.65 * approxScale;
    const rMid = 3.55 * approxScale;
    const rBot = 4.65 * approxScale;

    for (let i = wmGroup.children.length - 1; i >= 0; i--) {
      const child = wmGroup.children[i];
      if (child === hub) continue;
      child.visible = false;
      child.userData._replacedByKit = true;
      child.traverse((sub) => {
        sub.visible = false;
        if (sub.isMesh && sub.geometry && !sub.userData._sharedGeo) sub.geometry.dispose();
      });
      wmGroup.remove(child);
    }

    const baseGeo = new THREE.CylinderGeometry(rMid, rBot, baseH + 4.0, 12);
    applyWorldBoxUV(baseGeo, 3.2, 3.2);
    const baseMesh = new THREE.Mesh(baseGeo, matStone);
    baseMesh.position.y = baseH * 0.5 - 1.5;
    baseMesh.castShadow = true;
    baseMesh.receiveShadow = true;
    baseMesh.userData._skipBatch = true;
    wmGroup.add(baseMesh);
    createdDisposables.push(baseGeo);

    const collarGeo = new THREE.CylinderGeometry(rMid + 0.52 * approxScale, rMid + 0.25 * approxScale, 0.85 * approxScale, 12);
    const collarMesh = new THREE.Mesh(collarGeo, matWoodDark);
    collarMesh.position.y = baseH;
    collarMesh.castShadow = true;
    collarMesh.userData._skipBatch = true;
    wmGroup.add(collarMesh);
    createdDisposables.push(collarGeo);

    const upperGeo = new THREE.CylinderGeometry(rTop, rMid - 0.1 * approxScale, upperH, 12);
    applyWorldBoxUV(upperGeo, 3.2, 3.2);
    const upperMesh = new THREE.Mesh(upperGeo, matPlaster);
    upperMesh.position.y = baseH + upperH * 0.5;
    upperMesh.castShadow = true;
    upperMesh.receiveShadow = true;
    upperMesh.userData._skipBatch = true;
    wmGroup.add(upperMesh);
    createdDisposables.push(upperGeo);

    const doorFrameGeo = new THREE.BoxGeometry(1.7 * approxScale, 3.0 * approxScale, 0.45 * approxScale);
    const doorFrame = new THREE.Mesh(doorFrameGeo, matWinFrame);
    doorFrame.position.set(0, 1.5 * approxScale, rBot - 0.35 * approxScale);
    doorFrame.userData._skipBatch = true;
    wmGroup.add(doorFrame);
    createdDisposables.push(doorFrameGeo);

    const winFrameGeo = new THREE.BoxGeometry(1.35 * approxScale, 1.85 * approxScale, 0.4 * approxScale);
    const winGlassGeo = new THREE.BoxGeometry(0.95 * approxScale, 1.45 * approxScale, 0.46 * approxScale);
    for (const ang of [Math.PI * 0.5, -Math.PI * 0.5]) {
      const wg = new THREE.Group();
      const wf = new THREE.Mesh(winFrameGeo, matWinFrame);
      const gl = new THREE.Mesh(winGlassGeo, matWinGlass);
      wf.userData._skipBatch = true;
      gl.userData._skipBatch = true;
      wg.add(wf, gl);
      const rad = (rTop + rMid) * 0.5 - 0.05;
      wg.position.set(Math.sin(ang) * rad, baseH + upperH * 0.52, Math.cos(ang) * rad);
      wg.rotation.y = ang;
      wmGroup.add(wg);
    }
    createdDisposables.push(winFrameGeo, winGlassGeo);

    const targetCapRadius = rTop + 0.42 * approxScale;
    const capScale = targetCapRadius / capRadius;
    const capInst = roofTowerTemplate.root.clone(true);
    capInst.name = 'windmill_kit_cap';
    capInst.scale.setScalar(capScale);
    capInst.position.set(0, baseH + upperH - Math.max(0.18, -capMetrics.minY * capScale * 0.55), 0);
    capInst.traverse((c) => {
      if (c.isMesh) {
        const srcM = Array.isArray(c.material) ? c.material[0] : c.material;
        if (srcM && /roundtiles/i.test(String(srcM.name || ''))) {
          const capMat = srcM.clone();
          capMat.color.set('#8f382e');
          applyStylizedShader(capMat, {
            isArch: true,
            isKitRoof: true,
            stylizedLight: true,
            heightFog: true,
            cacheTag: 'wmcap_terra',
          });
          c.material = capMat;
          createdDisposables.push(capMat);
        }
        c.castShadow = true;
        c.receiveShadow = true;
        c.visible = true;
        c.userData._skipBatch = true;
      }
    });
    wmGroup.add(capInst);

    for (let i = hub.children.length - 1; i >= 0; i--) {
      const c = hub.children[i];
      c.visible = false;
      hub.remove(c);
    }

    const axleGeo = new THREE.CylinderGeometry(0.55 * approxScale, 0.55 * approxScale, 2.0 * approxScale, 8);
    axleGeo.rotateX(Math.PI * 0.5);
    const axle = new THREE.Mesh(axleGeo, matWoodDark);
    axle.userData._skipBatch = true;
    hub.add(axle);
    createdDisposables.push(axleGeo);

    const bladeLen = 12.6 * approxScale;
    const sailW = 2.65 * approxScale;
    const sailH = 9.8 * approxScale;

    const sparGeo = new THREE.BoxGeometry(0.24 * approxScale, bladeLen, 0.22 * approxScale);
    const ribGeo = new THREE.BoxGeometry(sailW + 0.14 * approxScale, 0.14 * approxScale, 0.14 * approxScale);
    const sailGeo = new THREE.PlaneGeometry(sailW, sailH);
    createdDisposables.push(sparGeo, ribGeo, sailGeo);

    for (let a = 0; a < 4; a++) {
      const arm = new THREE.Group();
      arm.rotation.z = (a * Math.PI) / 2;
      const spar = new THREE.Mesh(sparGeo, matWoodDark);
      spar.position.set(0, bladeLen * 0.5, 0.18 * approxScale);
      spar.userData._skipBatch = true;
      arm.add(spar);

      const sail = new THREE.Mesh(sailGeo, matSail);
      sail.position.set(sailW * 0.52, 2.5 * approxScale + sailH * 0.5, 0.26 * approxScale);
      sail.rotation.y = 0.14;
      sail.userData._skipBatch = true;
      arm.add(sail);

      for (const ry of [3.2, 6.8, 10.6]) {
        const rib = new THREE.Mesh(ribGeo, matWoodDark);
        rib.position.set(sailW * 0.52, ry * approxScale, 0.20 * approxScale);
        rib.userData._skipBatch = true;
        arm.add(rib);
      }
      hub.add(arm);
    }
  }

  return {
    replacedCount: wmGroups.length,
    windmillCapReplaced: wmGroups.length > 0,
    windowGlassMat: matWinGlass,
    disposables: createdDisposables,
  };
}

/**
 * Create the complete Mega-Compound Modular Kit System, Showroom (`?showroom=1`),
 * and Full-City `InstancedMesh` Builder (55–80 large multi-wing compounds -> <= 42 draw calls!).
 */
export function createKitShowroomSystem({ seed = 4207, renderer = null, scene = null, onProgress = null } = {}) {
  THREE.Cache.enabled = true;

  const worldAnchor = cityLocalToWorld(SHOWROOM_LOCAL.lx, SHOWROOM_LOCAL.lz);
  const worldRotY = cityLocalAngleToWorld(0);
  const baseGroundY = Math.max(4.0, getTerrainHeight(worldAnchor.x, worldAnchor.z, seed));

  const rootGroup = new THREE.Group();
  rootGroup.name = 'kit_tudor_showroom';
  rootGroup.position.set(worldAnchor.x, baseGroundY, worldAnchor.z);
  rootGroup.rotation.y = worldRotY;
  rootGroup.visible = false;
  if (scene) scene.add(rootGroup);

  const templates = new Map();
  const auditRows = [];
  const failedLoads = [];
  const textureCache = new Map();
  const materialCache = new Map();
  const ownedGeometries = new Set();
  const extraDisposables = [];
  const windowGlassMaterials = [];
  const cityDisposables = [];

  let gridMeasured = { GRID_U: 2.0, FLOOR_H: 3.0, source: 'default', orientationsOk: false };
  let loadPromise = null;
  let loadedCount = 0;
  let isLoaded = false;
  let isLoading = false;
  let isVisible = false;
  let houseNodes = [];
  let cityInstancedRoot = null;
  let lastPlacedScaledBoxes = [];
  let lastMegaReport = null;

  let cityMetrics = {
    cityMounted: false,
    placedCount: 0,
    placedHouseCount: 0,
    houseInstancedDrawCalls: 0,
    instancedMeshCount: 0,
    isVisibleInScene: false,
    windmillCapLoaded: false,
    clampedScaleCount: 0,
    nanMatrixCount: 0,
    archCounts: {},
    buildError: '',
    macroTriangles: 0,
    detailTriangles: 0,
    houseTotalTriangles: 0,
    failedMergesCount: 0,
    windmillCapReplaced: false,
    windmillReplacedCount: 0,
    topHeavyPartsCulledOrSwapped: '',
  };

  const maxAniso = renderer?.capabilities?.getMaxAnisotropy?.() ?? 4;

  const loadingManager = new THREE.LoadingManager();
  loadingManager.setURLModifier((url) => {
    if (!url) return url;
    if (url.startsWith('data:') || url.startsWith('blob:')) return url;
    const normalized = normalizeAssetUrl(url);
    if (UNUSED_PBR_MAP_REGEX.test(normalized)) return TINY_EMPTY_PNG_DATA_URL;
    return normalized;
  });

  const loader = new GLTFLoader(loadingManager);
  loader.setCrossOrigin('anonymous');

  // =========================================================================
  // CANONICAL 7-MATERIAL GHIBLI/MONDSTADT PALETTE (<= 35–40 draw calls city-wide!)
  // ZERO neon yellow stickers (#ffde4d / #e8a84a)!
  // =========================================================================
  const matMegaGlass = new THREE.MeshLambertMaterial({
    name: 'MI_MegaGlass',
    color: new THREE.Color('#1b2633'),
    emissive: new THREE.Color('#c98a36'),
    emissiveIntensity: 0.04, // <= 0.06 daytime!
    side: THREE.FrontSide,
  });
  applyStylizedShader(matMegaGlass, { isArch: true, heightFog: true, cacheTag: 'megaglass' });
  windowGlassMaterials.push(matMegaGlass);

  const matMegaDoor = new THREE.MeshLambertMaterial({
    name: 'MI_MegaDoor',
    color: new THREE.Color('#422a1a'), // solid dark walnut wood panel — NO black #000000 holes, NO yellow glow!
    side: THREE.FrontSide,
  });
  applyStylizedShader(matMegaDoor, { isArch: true, stylizedLight: true, heightFog: true, cacheTag: 'megadoor' });

  const matMegaWoodSolid = new THREE.MeshLambertMaterial({
    name: 'MI_MegaWood',
    color: new THREE.Color('#573b26'), // deep warm walnut timber
    side: THREE.FrontSide,
  });
  applyStylizedShader(matMegaWoodSolid, { isArch: true, stylizedLight: true, heightFog: true, cacheTag: 'megawood' });

  const matMegaBrickSolid = new THREE.MeshLambertMaterial({
    name: 'MI_MegaBrick',
    color: new THREE.Color('#7f878e'), // cool mossy gray stone
    side: THREE.FrontSide,
  });
  applyStylizedShader(matMegaBrickSolid, { isArch: true, stylizedLight: true, heightFog: true, cacheTag: 'megabrick' });

  const matMegaPlasterSolid = new THREE.MeshLambertMaterial({
    name: 'MI_MegaPlaster',
    color: new THREE.Color('#9aa8b8'), // cool slate-blue-gray plaster
    side: THREE.FrontSide,
  });
  applyStylizedShader(matMegaPlasterSolid, { isArch: true, stylizedLight: true, heightFog: true, cacheTag: 'megaplaster' });

  const matMegaRoofSolid = new THREE.MeshLambertMaterial({
    name: 'MI_MegaRoof',
    color: new THREE.Color('#8f382e'), // crimson-brick terracotta
    side: THREE.FrontSide,
  });
  applyStylizedShader(matMegaRoofSolid, { isArch: true, isKitRoof: true, stylizedLight: true, heightFog: true, cacheTag: 'megaroof' });

  const houseIvyTex = createHouseIvyTexture128();
  const matMegaIvy = new THREE.MeshLambertMaterial({
    name: 'MI_MegaIvy',
    map: houseIvyTex,
    alphaTest: 0.45,
    transparent: false,
    side: THREE.DoubleSide,
    color: new THREE.Color('#b6cfa0'),
  });
  applyStylizedShader(matMegaIvy, { isArch: true, heightFog: true, cacheTag: 'megaivy' });

  const canonicalMats = {
    brick: matMegaBrickSolid,
    plaster: matMegaPlasterSolid,
    wood: matMegaWoodSolid,
    roof: matMegaRoofSolid,
    glass: matMegaGlass,
    door: matMegaDoor,
    ivy: matMegaIvy,
  };
  const persistentDisposables = [
    houseIvyTex,
    matMegaGlass,
    matMegaDoor,
    matMegaWoodSolid,
    matMegaBrickSolid,
    matMegaPlasterSolid,
    matMegaRoofSolid,
    matMegaIvy,
  ];

  /**
   * Convert glTF material directly into one of our canonical 6 textured materials
   * so all 5 mega-compounds merge cleanly into <= 40 draw calls city-wide!
   */
  function convertToOptimizedLambert(srcMat) {
    const matName = String(srcMat?.name || 'MI_Default');
    const isGlass = /glass|window/i.test(matName);
    const isRoof = /roundtiles/i.test(matName);
    const isBrick = /unevenbrick|brick|rock/i.test(matName);
    const isPlaster = /plaster/i.test(matName);
    const isWood = /wood|door/i.test(matName);

    if (isGlass) {
      return { mat: matMegaGlass, origMaxPx: 0, finalMaxPx: 0 };
    }

    const slot = isRoof ? 'roof' : isBrick ? 'brick' : isPlaster ? 'plaster' : isWood ? 'wood' : 'wood';
    const hasMap = Boolean(srcMat?.map);
    const cacheKey = `canon_${slot}`;

    let optTex = null;
    let origMaxPx = 0;
    let finalMaxPx = 0;
    if (hasMap && srcMat.map) {
      const res = optimizeBaseColorTexture(srcMat.map, textureCache, maxAniso);
      optTex = res.tex;
      origMaxPx = res.origMaxPx;
      finalMaxPx = res.finalMaxPx;
    }

    // Upgrade the canonical material's texture map once from the real loaded glTF atlas!
    const targetMat = canonicalMats[slot];
    if (optTex && !targetMat.map) {
      targetMat.map = optTex;
      if (slot === 'brick') targetMat.color.set('#b8c0c6'); // cool mossy tint multiplied onto stone texture
      if (slot === 'plaster') targetMat.color.set('#b4c2d0'); // cool slate-blue-gray plaster multiplied onto map
      if (slot === 'wood') targetMat.color.set('#8f694b'); // deep warm walnut multiplied onto wood grain
      if (slot === 'roof') targetMat.color.set('#8f382e'); // crimson terracotta on GLSL grayscale tile map
      targetMat.needsUpdate = true;
      materialCache.set(cacheKey, targetMat);
    }

    return { mat: targetMat, origMaxPx, finalMaxPx };
  }

  /**
   * Measure REAL Box3 bounds from loaded glTF modules before constructing any compound!
   */
  function measureKitGridMetrics() {
    const wall = templates.get('Wall_Plaster_Straight.gltf')?.metrics;
    const brickWall = templates.get('Wall_UnevenBrick_Straight.gltf')?.metrics;
    const corner = templates.get('Corner_Exterior_Wood.gltf')?.metrics;
    const roof4x6 = templates.get('Roof_RoundTiles_4x6.gltf')?.metrics;
    const balcony = templates.get('Balcony_Cross_Straight.gltf')?.metrics;
    const overhang = templates.get('Overhang_Plaster_Long.gltf')?.metrics;
    const stairs = templates.get('Stairs_Exterior_Straight.gltf')?.metrics;

    const uMeasured = wall?.w > 0.2 ? wall.w : brickWall?.w > 0.2 ? brickWall.w : 2.0;
    const hMeasured =
      corner?.h > 0.5
        ? Math.min(wall?.h > 0.5 ? wall.h : corner.h, corner.h)
        : wall?.h > 0.5
          ? wall.h
          : 3.0;

    gridMeasured = {
      GRID_U: round2(uMeasured),
      FLOOR_H: round2(hMeasured),
      source: wall ? 'gltf_box3' : 'fallback_default',
      roof4x6: roof4x6 ? { w: roof4x6.w, h: roof4x6.h, d: roof4x6.d } : null,
      balcony: balcony ? { w: balcony.w, h: balcony.h, d: balcony.d } : null,
      overhang: overhang ? { w: overhang.w, h: overhang.h, d: overhang.d } : null,
      stairs: stairs ? { w: stairs.w, h: stairs.h, d: stairs.d } : null,
      orientationsOk: Boolean(wall && corner && roof4x6),
    };
    return gridMeasured;
  }

  /**
   * Build one of the 5 monumental multi-wing asymmetric compounds snapped to `(GRID_U, FLOOR_H)`.
   */
  function buildCompoundArchetype(archId, { forCity = false } = {}) {
    const cell = gridMeasured.GRID_U > 0.5 ? gridMeasured.GRID_U : 2.0;
    const floorH = gridMeasured.FLOOR_H > 1.0 ? gridMeasured.FLOOR_H : 3.0;
    const halfCell = cell * 0.5;

    const brickMat = canonicalMats.brick;
    const plasterMat = canonicalMats.plaster;
    const woodMat = canonicalMats.wood;
    const roofMat = canonicalMats.roof;
    const glassMat = canonicalMats.glass;
    const doorMat = canonicalMats.door;
    const ivyMat = canonicalMats.ivy;

    const localTempGeos = [];
    const eaveYs = [floorH, floorH * 2, floorH * 3];
    const overhangBoxes = [];
    const grp = new THREE.Group();
    grp.name = archId;

    const track = (geo) => {
      localTempGeos.push(geo);
      return geo;
    };

    const addBox = (w, h, d, mat, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, bucket = 'macro', uvScale = 2.0, name = '', castShadow = true } = {}) => {
      const geo = track(new THREE.BoxGeometry(w, h, d));
      applyWorldBoxUV(geo, uvScale, uvScale);
      normalizeGeometryAttributes(geo);
      const m = new THREE.Mesh(geo, mat);
      if (name) m.name = name;
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.castShadow = castShadow && bucket === 'macro';
      m.receiveShadow = true;
      m.userData.bucket = bucket;
      grp.add(m);
      return m;
    };

    const addDarkInnerCore = (w, h, d, x, yCenter, z) => {
      // Recessed -0.08m inside shell walls using dark walnut material (zero extra draw call!)
      return addBox(Math.max(0.4, w - 0.16), Math.max(0.4, h), Math.max(0.4, d - 0.16), doorMat, {
        x,
        y: yCenter,
        z,
        bucket: 'macro',
        castShadow: false,
        name: `${archId}_inner_core`,
      });
    };

    const addPiece = (fileName, { x = 0, y = 0, z = 0, rotY = 0, scale = 1.0, snapBottom = true, bucket = 'macro' } = {}) => {
      const entry = templates.get(fileName);
      if (!entry?.root) return null;
      const inst = entry.root.clone(true);
      const offY = snapBottom ? -entry.metrics.minY * scale : 0;
      inst.position.set(x, y + offY, z);
      inst.rotation.y = rotY;
      if (scale !== 1.0) inst.scale.setScalar(scale);
      inst.traverse((obj) => {
        if (!obj.isMesh) return;
        obj.castShadow = bucket === 'macro';
        obj.receiveShadow = true;
        obj.userData.bucket = bucket;
      });
      grp.add(inst);
      return inst;
    };

    /**
     * Recessed dark-slate window (#1b2633) framed by crisp 3D walnut mullions, sill & lintel!
     * ZERO neon yellow stickers!
     */
    const addFramedWindow = (w, h, { x = 0, y = 0, z = 0, rotY = 0, cols = 2, rows = 2 } = {}) => {
      const wg = new THREE.Group();
      wg.position.set(x, y, z);
      wg.rotation.y = rotY;

      const glassGeo = track(new THREE.BoxGeometry(w, h, 0.08));
      normalizeGeometryAttributes(glassGeo);
      const glass = new THREE.Mesh(glassGeo, glassMat);
      glass.position.z = 0.01;
      glass.castShadow = false;
      glass.receiveShadow = false;
      glass.userData.bucket = 'macro';
      wg.add(glass);

      const frameT = 0.09;
      const fGeoV = track(new THREE.BoxGeometry(frameT, h + frameT, 0.14));
      const fGeoH = track(new THREE.BoxGeometry(w + frameT * 2, frameT, 0.14));
      normalizeGeometryAttributes(fGeoV);
      normalizeGeometryAttributes(fGeoH);

      for (const sx of [-w * 0.5, w * 0.5]) {
        const f = new THREE.Mesh(fGeoV, woodMat);
        f.position.set(sx, 0, 0.05);
        f.userData.bucket = 'macro';
        wg.add(f);
      }
      // Lintel & projecting sill
      const top = new THREE.Mesh(fGeoH, woodMat);
      top.position.set(0, h * 0.5 + 0.02, 0.06);
      top.userData.bucket = 'macro';
      wg.add(top);

      const sillGeo = track(new THREE.BoxGeometry(w + 0.28, 0.11, 0.24));
      normalizeGeometryAttributes(sillGeo);
      const sill = new THREE.Mesh(sillGeo, woodMat);
      sill.position.set(0, -h * 0.5 - 0.04, 0.09);
      sill.userData.bucket = 'macro';
      wg.add(sill);

      // Inner wood grid mullions
      const mulVGeo = track(new THREE.BoxGeometry(0.055, h, 0.08));
      const mulHGeo = track(new THREE.BoxGeometry(w, 0.055, 0.08));
      normalizeGeometryAttributes(mulVGeo);
      normalizeGeometryAttributes(mulHGeo);
      for (let c = 1; c < cols; c++) {
        const mv = new THREE.Mesh(mulVGeo, woodMat);
        mv.position.set(-w * 0.5 + (w * c) / cols, 0, 0.065);
        mv.userData.bucket = 'macro';
        wg.add(mv);
      }
      for (let r = 1; r < rows; r++) {
        const mh = new THREE.Mesh(mulHGeo, woodMat);
        mh.position.set(0, -h * 0.5 + (h * r) / rows, 0.065);
        mh.userData.bucket = 'macro';
        wg.add(mh);
      }

      grp.add(wg);
      return wg;
    };

    /**
     * Solid arched dark-walnut wooden door panel with stone/timber portal frame (ZERO yellow glow, ZERO black hole!).
     */
    const addSolidDoor = (w, h, { x = 0, y = 0, z = 0, rotY = 0 } = {}) => {
      const dg = new THREE.Group();
      dg.position.set(x, y, z);
      dg.rotation.y = rotY;

      const panelGeo = track(new THREE.BoxGeometry(w, h, 0.16));
      applyWorldBoxUV(panelGeo, 1.4, 1.8);
      normalizeGeometryAttributes(panelGeo);
      const panel = new THREE.Mesh(panelGeo, doorMat);
      panel.position.set(0, h * 0.5, 0.02);
      panel.userData.bucket = 'macro';
      dg.add(panel);

      // Timber surround jambs + header beam
      const jGeo = track(new THREE.BoxGeometry(0.16, h + 0.16, 0.28));
      const hGeo = track(new THREE.BoxGeometry(w + 0.44, 0.20, 0.34));
      normalizeGeometryAttributes(jGeo);
      normalizeGeometryAttributes(hGeo);
      for (const sx of [-w * 0.5 - 0.08, w * 0.5 + 0.08]) {
        const j = new THREE.Mesh(jGeo, woodMat);
        j.position.set(sx, h * 0.5, 0.08);
        j.userData.bucket = 'macro';
        dg.add(j);
      }
      const hdr = new THREE.Mesh(hGeo, woodMat);
      hdr.position.set(0, h + 0.10, 0.11);
      hdr.userData.bucket = 'macro';
      dg.add(hdr);

      grp.add(dg);
      return dg;
    };

    /**
     * Build a clean X-lattice cantilevered balcony railing wrapped on front + both sides.
     */
    const addXLatticeRailing = (cx, yBase, zWall, w, d, railH = 0.96, openFront = false) => {
      const zFront = zWall + d;
      const cz = zWall + d * 0.5;
      if (!openFront) {
        addBox(w + 0.12, 0.10, 0.12, woodMat, { x: cx, y: yBase + railH, z: zFront, castShadow: false });
        addBox(w + 0.10, 0.08, 0.10, woodMat, { x: cx, y: yBase + 0.08, z: zFront, castShadow: false });
        const posts = w > 3.2 ? [-w * 0.5 + 0.06, -w * 0.16, w * 0.16, w * 0.5 - 0.06] : [-w * 0.5 + 0.06, 0, w * 0.5 - 0.06];
        for (const px of posts) {
          addBox(0.11, railH + 0.06, 0.11, woodMat, { x: cx + px, y: yBase + railH * 0.5, z: zFront, castShadow: false });
        }
        for (let i = 0; i < posts.length - 1; i++) {
          const bx = cx + (posts[i] + posts[i + 1]) * 0.5;
          const bw = posts[i + 1] - posts[i];
          const diagLen = Math.hypot(bw, railH) * 0.92;
          const ang = Math.atan2(railH, bw);
          addBox(diagLen, 0.065, 0.065, woodMat, { x: bx, y: yBase + railH * 0.5, z: zFront, rz: ang, castShadow: false });
          addBox(diagLen, 0.065, 0.065, woodMat, { x: bx, y: yBase + railH * 0.5, z: zFront, rz: -ang, castShadow: false });
        }
      }
      for (const side of [-1, 1]) {
        const sx = cx + side * (w * 0.5 - 0.06);
        addBox(0.11, 0.10, d, woodMat, { x: sx, y: yBase + railH, z: cz, castShadow: false });
        addBox(0.09, 0.08, d, woodMat, { x: sx, y: yBase + 0.08, z: cz, castShadow: false });
        const diagLen = Math.hypot(d, railH) * 0.92;
        const ang = Math.atan2(railH, d);
        addBox(0.065, 0.065, diagLen, woodMat, { x: sx, y: yBase + railH * 0.5, z: cz, rx: ang, castShadow: false });
        addBox(0.065, 0.065, diagLen, woodMat, { x: sx, y: yBase + railH * 0.5, z: cz, rx: -ang, castShadow: false });
      }
    };

    /**
     * Build a crisp modular box-wing with stone/plaster floors, exposed corner timber framing,
     * horizontal belt beams, buried plinth, and dark anti-bleed inner core!
     */
    const addTimberWing = ({ cx, cz, cols, rows, stories, stoneStories = 1, jettyUpper = false, plinthTopY = 0.0, buriedY = -0.80 }) => {
      const w = cols * cell;
      const d = rows * cell;
      // Buried masonry plinth skirt
      const plH = Math.max(0.85, plinthTopY - buriedY);
      addBox(w + 0.36, plH, d + 0.36, brickMat, { x: cx, y: (plinthTopY + buriedY) * 0.5, z: cz, uvScale: 2.2 });

      for (let st = 0; st < stories; st++) {
        const y0 = plinthTopY + st * floorH;
        const isStone = st < stoneStories;
        const ov = jettyUpper && st >= stoneStories ? 0.28 : 0.0;
        const sw = w + ov * 2;
        const sd = d + ov * 2;
        const mat = isStone ? brickMat : plasterMat;
        addBox(sw, floorH, sd, mat, { x: cx, y: y0 + floorH * 0.5, z: cz, uvScale: 2.4 });

        // Corner timber posts + horizontal belt beam defining crisp Tudor framing
        if (!isStone || st === stories - 1) {
          for (const sx of [-1, 1]) {
            for (const sz of [-1, 1]) {
              addBox(0.24, floorH + 0.06, 0.24, woodMat, {
                x: cx + sx * (sw * 0.5 - 0.02),
                y: y0 + floorH * 0.5,
                z: cz + sz * (sd * 0.5 - 0.02),
              });
            }
          }
        }
        // Horizontal dark walnut band between stories + vertical plaster bay posts
        addBox(sw + 0.16, 0.22, sd + 0.16, woodMat, { x: cx, y: y0 + floorH - 0.04, z: cz });
        if (!isStone) {
          for (let i = 1; i < cols; i++) {
            const bx = cx - sw * 0.5 + (sw * i) / cols;
            addBox(0.14, floorH, 0.12, woodMat, { x: bx, y: y0 + floorH * 0.5, z: cz + sd * 0.5 + 0.02 });
            addBox(0.14, floorH, 0.12, woodMat, { x: bx, y: y0 + floorH * 0.5, z: cz - sd * 0.5 - 0.02 });
          }
          for (let j = 1; j < rows; j++) {
            const bz = cz - sd * 0.5 + (sd * j) / rows;
            addBox(0.12, floorH, 0.14, woodMat, { x: cx + sw * 0.5 + 0.02, y: y0 + floorH * 0.5, z: bz });
            addBox(0.12, floorH, 0.14, woodMat, { x: cx - sw * 0.5 - 0.02, y: y0 + floorH * 0.5, z: bz });
          }
        }

        // Corbel brackets under projecting jetty floor
        if (ov > 0.05 && st === stoneStories) {
          overhangBoxes.push({
            minX: cx - sw * 0.5 - 0.2,
            maxX: cx + sw * 0.5 + 0.2,
            minY: y0 - 0.85,
            maxY: y0 + 0.15,
            minZ: cz - sd * 0.5 - 0.2,
            maxZ: cz + sd * 0.5 + 0.2,
            ao: 0.52,
          });
          for (let ci = 0; ci <= cols; ci++) {
            const kx = cx - w * 0.5 + ci * cell;
            addBox(0.20, 0.38, 0.44, woodMat, { x: kx, y: y0 - 0.22, z: cz + d * 0.5 + ov * 0.45 });
            addBox(0.20, 0.38, 0.44, woodMat, { x: kx, y: y0 - 0.22, z: cz - d * 0.5 - ov * 0.45 });
          }
        }
      }

      addDarkInnerCore(w, plinthTopY + stories * floorH, d, cx, (plinthTopY + stories * floorH) * 0.5, cz);
      const topOv = jettyUpper && stories > stoneStories ? 0.28 : 0.0;
      return { w, d, topW: w + topOv * 2, topD: d + topOv * 2, topY: plinthTopY + stories * floorH };
    };

    const addGabledRoofOnWing = ({ cx, cz, topW, topD, topY, ridgeH, axis = 'z', gableMat = plasterMat, ridgeCrest = true, dormer = false, chimney = false }) => {
      const spanW = axis === 'z' ? topW : topD;
      const lengthL = axis === 'z' ? topD : topW;
      const roofGeo = track(createGableRoofGeo(spanW, lengthL, ridgeH, { eaveOverhang: 0.46, gableOverhang: 0.38, thickness: 0.24, axis }));
      const roofMesh = new THREE.Mesh(roofGeo, roofMat);
      roofMesh.position.set(cx, topY - 0.05, cz);
      roofMesh.castShadow = true;
      roofMesh.receiveShadow = true;
      roofMesh.userData.bucket = 'macro';
      grp.add(roofMesh);

      const gWallGeo = track(createGableTriangleGeo(spanW, ridgeH, lengthL, axis));
      const gWall = new THREE.Mesh(gWallGeo, gableMat);
      gWall.position.set(cx, topY, cz);
      gWall.castShadow = true;
      gWall.receiveShadow = true;
      gWall.userData.bucket = 'macro';
      grp.add(gWall);

      if (ridgeCrest) {
        if (axis === 'z') {
          addBox(0.20, 0.22, lengthL + 0.86, woodMat, { x: cx, y: topY + ridgeH + 0.04, z: cz });
        } else {
          addBox(lengthL + 0.86, 0.22, 0.20, woodMat, { x: cx, y: topY + ridgeH + 0.04, z: cz });
        }
      }

      overhangBoxes.push({
        minX: cx - topW * 0.5 - 0.65,
        maxX: cx + topW * 0.5 + 0.65,
        minY: topY - 0.85,
        maxY: topY + 0.20,
        minZ: cz - topD * 0.5 - 0.65,
        maxZ: cz + topD * 0.5 + 0.65,
        ao: 0.56,
      });
      eaveYs.push(topY);

      if (dormer) {
        const dScale = 0.88;
        const dEntry = templates.get('Roof_Dormer_RoundTile.gltf');
        if (dEntry?.root) {
          addPiece('Roof_Dormer_RoundTile.gltf', {
            x: cx + (axis === 'z' ? spanW * 0.28 : 0),
            y: topY + ridgeH * 0.26,
            z: cz + (axis === 'z' ? 0 : spanW * 0.28),
            rotY: axis === 'z' ? Math.PI * 0.5 : 0,
            scale: dScale,
            snapBottom: false,
            bucket: 'macro',
          });
        } else {
          // Crisp fallback structural dormer matching roof slope
          addBox(1.5, 1.5, 1.5, plasterMat, { x: cx + spanW * 0.28, y: topY + ridgeH * 0.35, z: cz });
        }
      }

      if (chimney) {
        const chH = ridgeH + 1.55;
        const chX = cx + (axis === 'z' ? -spanW * 0.26 : lengthL * 0.22);
        const chZ = cz + (axis === 'z' ? -lengthL * 0.22 : -spanW * 0.24);
        addBox(0.95, chH, 0.95, brickMat, { x: chX, y: topY + chH * 0.5, z: chZ });
        addBox(1.18, 0.24, 1.18, brickMat, { x: chX, y: topY + chH + 0.08, z: chZ });
        addBox(0.56, 0.28, 0.56, doorMat, { x: chX, y: topY + chH + 0.26, z: chZ, castShadow: false });
      }
    };

    const addIvyPatch = (w, h, { x = 0, y = 0, z = 0, rotY = 0, rotX = 0 } = {}) => {
      const geo = track(new THREE.PlaneGeometry(w, h));
      normalizeGeometryAttributes(geo);
      const mesh = new THREE.Mesh(geo, ivyMat);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rotX, rotY, 0);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.userData.bucket = 'detail';
      grp.add(mesh);
      return mesh;
    };

    const addCorbel = (depthZ, dropY, widthX, { x = 0, y = 0, z = 0, rotY = 0, mat = plasterMat } = {}) => {
      const g = track(buildCurvedArchCorbelGeo({ depthZ, dropY, widthX, segments: 6 }));
      const m = new THREE.Mesh(g, mat);
      m.name = 'overhang_curved_corbel';
      m.position.set(x, y, z);
      m.rotation.y = rotY;
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData.bucket = 'macro';
      m.userData._isOverhangCorbel = true;
      grp.add(m);
      return m;
    };

    let footW = MEGA_COMPOUND_SPECS[archId].footW;
    let footD = MEGA_COMPOUND_SPECS[archId].footD;
    let roofH = MEGA_COMPOUND_SPECS[archId].roofH;
    let wingCount = MEGA_COMPOUND_SPECS[archId].wingCount;
    let hasCrossGableOrBridge = MEGA_COMPOUND_SPECS[archId].hasCrossGableOrBridge;

    // =========================================================================
    // 1. ESTATE_SKYBRIDGE — Twin 3-Story Houses Linked by Covered Timber Skybridge
    // =========================================================================
    if (archId === 'estate_skybridge') {
      // Left grand 3-story timber-framed house (cols=3, rows=3 at x=-4.4)
      const left = addTimberWing({ cx: -4.4, cz: 0, cols: 3, rows: 3, stories: 3, stoneStories: 1, jettyUpper: true });
      addGabledRoofOnWing({ cx: -4.4, cz: 0, topW: left.topW, topD: left.topD, topY: left.topY, ridgeH: 4.1, axis: 'z', dormer: true, chimney: true });
      // Wide 3-step horizontal stone front stoop + arched walnut door + 2 stone-framed windows
      const stoopGeo = track(buildWideStoneStoopGeo({ width: 3.6, totalH: 0.72, depth: 1.55, stepCount: 3 }));
      const stoop = new THREE.Mesh(stoopGeo, brickMat);
      stoop.position.set(-4.4, 0, 3.0);
      stoop.castShadow = true;
      stoop.receiveShadow = true;
      stoop.userData.bucket = 'macro';
      grp.add(stoop);
      addSolidDoor(1.38, 2.35, { x: -4.4, y: 0.72, z: 3.02 });
      addFramedWindow(1.12, 1.38, { x: -6.2, y: 1.68, z: 3.02 });
      addFramedWindow(1.12, 1.38, { x: -2.6, y: 1.68, z: 3.02 });
      // Floor 2 & 3 windows + recessed timber loggia balcony beneath gable hood!
      addFramedWindow(1.18, 1.48, { x: -5.8, y: floorH + 1.6, z: left.topD * 0.5 + 0.02 });
      addFramedWindow(1.18, 1.48, { x: -3.0, y: floorH + 1.6, z: left.topD * 0.5 + 0.02 });
      addSolidDoor(1.12, 2.15, { x: -4.4, y: floorH * 2, z: left.topD * 0.5 + 0.02 });
      addBox(3.6, 0.20, 1.35, woodMat, { x: -4.4, y: floorH * 2 - 0.08, z: left.topD * 0.5 + 0.68 });
      addXLatticeRailing(-4.4, floorH * 2, left.topD * 0.5, 3.5, 1.28);
      addFramedWindow(0.95, 1.30, { x: -4.4, y: left.topY + 1.55, z: left.topD * 0.5 + 0.02 });
      // Side facade windows for 360-deg richness
      addFramedWindow(1.05, 1.35, { x: -4.4 - left.topW * 0.5 - 0.02, y: floorH + 1.6, z: -0.6, rotY: -Math.PI * 0.5 });
      addFramedWindow(1.05, 1.35, { x: -4.4 - left.topW * 0.5 - 0.02, y: floorH * 2 + 1.6, z: 0.8, rotY: -Math.PI * 0.5 });

      // Right tall narrow 3-story stone townhouse rotated cross-axis ('x') for T cross-gable!
      const right = addTimberWing({ cx: 4.8, cz: 0.4, cols: 2, rows: 3, stories: 3, stoneStories: 2, jettyUpper: true });
      addGabledRoofOnWing({ cx: 4.8, cz: 0.4, topW: right.topW, topD: right.topD, topY: right.topY, ridgeH: 3.9, axis: 'x', dormer: false, chimney: true });
      addSolidDoor(1.22, 2.28, { x: 4.8, y: 0.0, z: 3.42 });
      addFramedWindow(0.95, 1.38, { x: 4.8, y: floorH + 1.55, z: 3.42 });
      // Small high lookout balcony jutting near upper story
      addBox(2.2, 0.18, 1.15, woodMat, { x: 4.8, y: floorH * 2 - 0.08, z: 3.4 + 0.58 });
      addCorbel(1.05, 0.72, 0.22, { x: 4.0, y: floorH * 2 - 0.18, z: 3.4, mat: woodMat });
      addCorbel(1.05, 0.72, 0.22, { x: 5.6, y: floorH * 2 - 0.18, z: 3.4, mat: woodMat });
      addXLatticeRailing(4.8, floorH * 2, 3.4, 2.15, 1.08);
      addSolidDoor(1.0, 2.05, { x: 4.8, y: floorH * 2, z: right.topD * 0.5 + 0.42 });
      addFramedWindow(1.08, 1.40, { x: 4.8 + right.topW * 0.5 + 0.02, y: floorH + 1.55, z: 0.4, rotY: Math.PI * 0.5 });

      // Covered Timber SKYBRIDGE spanning gap between Left & Right wings (underside y >= 3.85m clear!)
      const bridgeY = floorH + 0.95; // clear archway height = ~3.95m >= 3.6m!
      const bridgeSpanX = 3.45;
      const bridgeCx = 0.65;
      const bridgeD = 2.45;
      const bridgeH = 2.45;
      addBox(bridgeSpanX + 0.8, 0.28, bridgeD + 0.24, woodMat, { x: bridgeCx, y: bridgeY, z: 0.2, name: 'skybridge_deck' });
      addBox(bridgeSpanX + 0.6, bridgeH, bridgeD - 0.12, plasterMat, { x: bridgeCx, y: bridgeY + 0.14 + bridgeH * 0.5, z: 0.2, name: 'skybridge_body' });
      // Bridge side timber framing & twin arched dark windows
      for (const sz of [-bridgeD * 0.5 + 0.04, bridgeD * 0.5 - 0.04]) {
        addFramedWindow(0.84, 1.05, { x: bridgeCx - 0.78, y: bridgeY + 1.42, z: 0.2 + sz + (sz > 0 ? 0.02 : -0.02), rotY: sz > 0 ? 0 : Math.PI, cols: 1, rows: 2 });
        addFramedWindow(0.84, 1.05, { x: bridgeCx + 0.78, y: bridgeY + 1.42, z: 0.2 + sz + (sz > 0 ? 0.02 : -0.02), rotY: sz > 0 ? 0 : Math.PI, cols: 1, rows: 2 });
      }
      // Pitched tiled roof capping skybridge
      const bRoofGeo = track(createGableRoofGeo(bridgeD + 0.2, bridgeSpanX + 0.8, 1.25, { eaveOverhang: 0.30, gableOverhang: 0.2, thickness: 0.18, axis: 'x' }));
      const bRoof = new THREE.Mesh(bRoofGeo, roofMat);
      bRoof.position.set(bridgeCx, bridgeY + 0.14 + bridgeH, 0.2);
      bRoof.castShadow = true;
      bRoof.receiveShadow = true;
      bRoof.userData.bucket = 'macro';
      grp.add(bRoof);
      // Curved timber arch knee-braces anchored flush into left & right wing walls beneath bridge deck
      const bridgeLeftAnchorX = -4.4 + left.topW * 0.5 - 0.02;
      const bridgeRightAnchorX = 4.8 - right.topW * 0.5 + 0.02;
      addCorbel(1.05, 0.72, 0.22, { x: bridgeLeftAnchorX, y: bridgeY - 0.12, z: 0.2, rotY: Math.PI * 0.5, mat: woodMat });
      addCorbel(1.05, 0.72, 0.22, { x: bridgeRightAnchorX, y: bridgeY - 0.12, z: 0.2, rotY: -Math.PI * 0.5, mat: woodMat });
      overhangBoxes.push({
        minX: bridgeCx - 2.2,
        maxX: bridgeCx + 2.2,
        minY: bridgeY - 1.2,
        maxY: bridgeY + 0.2,
        minZ: -1.4,
        maxZ: 1.8,
        ao: 0.48,
      });

      // Clinging ivy patches across stone base & bridge edge
      addIvyPatch(1.8, 2.6, { x: -7.65, y: 1.9, z: 1.6, rotY: -Math.PI * 0.5 });
      addIvyPatch(1.6, 2.1, { x: 7.12, y: 2.2, z: -0.9, rotY: Math.PI * 0.5 });
      addIvyPatch(1.5, 1.4, { x: -1.8, y: floorH + 0.2, z: 3.38 });
      roofH = left.topY + 4.25;
      footW = 16.4;
      footD = 11.2;
    }

    // =========================================================================
    // 2. GUILD_L_WING — Asymmetric Guild Manor + Curved Corbel Balcony + L-Stair
    // =========================================================================
    else if (archId === 'guild_l_wing') {
      const doorThresholdY = 1.15;
      const core = addTimberWing({ cx: 0, cz: 0, cols: 2, rows: 3, stories: 2, stoneStories: 1, jettyUpper: false, plinthTopY: doorThresholdY, buriedY: -0.80 });
      const y2 = doorThresholdY + floorH;
      const roofY = y2 + floorH;

      // Arched walnut main door center-right + Floor 2 balcony walnut door
      addSolidDoor(1.24, 2.30, { x: halfCell, y: doorThresholdY, z: 3.02 });
      addSolidDoor(1.16, 2.18, { x: -halfCell, y: y2, z: 3.02 });
      addFramedWindow(0.95, 1.35, { x: halfCell, y: y2 + 1.55, z: 3.02 });
      addFramedWindow(1.05, 1.38, { x: -2.02, y: y2 + 1.55, z: -1.0, rotY: -Math.PI * 0.5 });
      addFramedWindow(1.0, 1.32, { x: -halfCell, y: y2 + 1.55, z: -3.02, rotY: Math.PI });
      addFramedWindow(1.0, 1.32, { x: halfCell, y: y2 + 1.55, z: -3.02, rotY: Math.PI });

      // Front-Left Cantilevered X-Lattice Balcony supported by 4 Curved Plaster Arch Corbels (NO raw posts!)
      const balMinX = -2.65;
      const balMaxX = 0.18;
      const balW = balMaxX - balMinX;
      const balCx = (balMinX + balMaxX) * 0.5;
      const balDepth = 1.86;
      addBox(balW, 0.22, balDepth, woodMat, { x: balCx, y: y2 - 0.08, z: 3.0 + balDepth * 0.5, name: 'balcony_cantilever_deck' });
      for (const ax of [-2.25, -1.55, -0.85, -0.15]) {
        addCorbel(balDepth - 0.08, 1.16, 0.34, { x: ax, y: y2 - 0.18, z: 3.0, mat: plasterMat });
        addCorbel(balDepth - 0.04, 1.22, 0.14, { x: ax, y: y2 - 0.22, z: 3.0, mat: woodMat });
      }
      overhangBoxes.push({ minX: -2.85, maxX: 0.35, minY: y2 - 1.5, maxY: y2 + 0.1, minZ: 2.9, maxZ: 5.1, ao: 0.48 });
      addXLatticeRailing(balCx, y2, 3.0, balW, balDepth);

      // Left low stone wing + sloped wooden lean-to awning
      const leftW = 1.35;
      const leftD = 3.4;
      const leftZ = 0.65;
      addBox(leftW, 2.38, leftD, brickMat, { x: -2.0 - leftW * 0.5, y: 0.62, z: leftZ });
      addBox(leftW + 0.52, 0.14, leftD + 0.4, woodMat, { x: -2.0 - leftW * 0.5 - 0.10, y: 2.12, z: leftZ, rz: 0.38 });
      for (const pz of [leftZ - leftD * 0.44, leftZ + leftD * 0.44]) {
        addBox(0.16, 1.98, 0.16, woodMat, { x: -2.0 - leftW - 0.08, y: 0.76, z: pz });
      }
      addBox(0.10, 0.10, leftD, woodMat, { x: -2.0 - leftW - 0.10, y: 0.92, z: leftZ });

      // Right projecting Wood-Grid Bay Window + 3 curved wood corbels + crimson lean-to roof
      const bayW = 1.18;
      const bayH = 1.88;
      const bayD = 2.85;
      const bayX = 2.0 + bayW * 0.5;
      const bayY = y2 + 1.48;
      const bayZ = 0.55;
      addBox(bayW, bayH, bayD, plasterMat, { x: bayX, y: bayY, z: bayZ });
      addFramedWindow(bayD - 0.35, bayH - 0.38, { x: 2.0 + bayW + 0.02, y: bayY, z: bayZ, rotY: Math.PI * 0.5, cols: 3, rows: 2 });
      addBox(bayW + 0.18, 0.18, bayD + 0.20, woodMat, { x: bayX, y: bayY - bayH * 0.5 - 0.06, z: bayZ });
      for (const cz of [bayZ - bayD * 0.34, bayZ, bayZ + bayD * 0.34]) {
        addCorbel(1.05, 0.72, 0.18, { x: 2.0, y: bayY - bayH * 0.5 - 0.12, z: cz, rotY: Math.PI * 0.5, mat: woodMat });
      }
      const shedGeo = track(new THREE.BoxGeometry(bayW + 0.65, 0.18, bayD + 0.55));
      applyWorldBoxUV(shedGeo, 1.8, 1.8);
      normalizeGeometryAttributes(shedGeo);
      const shedRoof = new THREE.Mesh(shedGeo, roofMat);
      shedRoof.position.set(bayX + 0.08, bayY + bayH * 0.5 + 0.38, bayZ);
      shedRoof.rotation.z = -0.46;
      shedRoof.castShadow = true;
      shedRoof.receiveShadow = true;
      shedRoof.userData.bucket = 'macro';
      grp.add(shedRoof);

      // Compact monolithic L-shaped stone stair (8 crisp steps, buried -0.55m!)
      const stairGrp = buildCompactLStoneStairGroup({
        mat: brickMat,
        doorThresholdY,
        midLandingY: 0.58,
        buriedY: -0.55,
        addTempGeo: track,
      });
      stairGrp.position.set(halfCell, 0, 2.98);
      grp.add(stairGrp);

      // Steep attic gable roof + staggered gable windows + dormer + textured stone rear turret!
      addGabledRoofOnWing({ cx: 0, cz: 0, topW: core.topW, topD: core.topD, topY: roofY, ridgeH: 4.15, axis: 'z', dormer: true, chimney: false });
      addFramedWindow(0.95, 1.35, { x: -0.68, y: roofY + 1.56, z: 3.04, cols: 2, rows: 2 });
      addFramedWindow(0.68, 0.96, { x: 0.72, y: roofY + 0.98, z: 3.04, cols: 1, rows: 2 });

      // Textured stone rear turret drum + crimson conical spire
      const drumGeo = track(new THREE.CylinderGeometry(1.12, 1.24, 4.1, 10));
      applyWorldBoxUV(drumGeo, 2.2, 2.2);
      normalizeGeometryAttributes(drumGeo);
      const drum = new THREE.Mesh(drumGeo, brickMat);
      drum.position.set(-1.35, roofY + 1.35, -2.05);
      drum.castShadow = true;
      drum.receiveShadow = true;
      drum.userData.bucket = 'macro';
      grp.add(drum);

      const capEntry = templates.get('Roof_Tower_RoundTiles.gltf');
      if (capEntry?.root) {
        addPiece('Roof_Tower_RoundTiles.gltf', { x: -1.35, y: roofY + 3.25, z: -2.05, scale: 0.58, snapBottom: false, bucket: 'macro' });
      } else {
        const coneGeo = track(new THREE.ConeGeometry(1.55, 3.2, 10));
        normalizeGeometryAttributes(coneGeo);
        const cone = new THREE.Mesh(coneGeo, roofMat);
        cone.position.set(-1.35, roofY + 4.9, -2.05);
        cone.userData.bucket = 'macro';
        grp.add(cone);
      }

      addIvyPatch(1.5, 2.4, { x: -3.55, y: 1.9, z: 1.2, rotY: -Math.PI * 0.5 });
      addIvyPatch(1.5, 1.6, { x: -1.85, y: y2 + 0.1, z: 4.92 });
      addIvyPatch(1.4, 1.4, { x: bayX + bayW * 0.48, y: bayY + bayH * 0.5, z: bayZ + bayD * 0.48 });
      roofH = roofY + 5.8;
      footW = 12.6;
      footD = 10.8;
    }

    // =========================================================================
    // 3. INN_U_COURT — Grand U-Shaped Courtyard Inn / Hall with Recessed Porch
    // =========================================================================
    else if (archId === 'inn_u_court') {
      // Rear horizontal main hall (ridge along X)
      const hall = addTimberWing({ cx: 0, cz: -2.4, cols: 6, rows: 2, stories: 2, stoneStories: 1, jettyUpper: true });
      addGabledRoofOnWing({ cx: 0, cz: -2.4, topW: hall.topW, topD: hall.topD, topY: hall.topY, ridgeH: 3.9, axis: 'x', dormer: true, chimney: true });
      // Add second matching dormer on front hall slope!
      const dEntry = templates.get('Roof_Dormer_RoundTile.gltf');
      if (dEntry?.root) {
        addPiece('Roof_Dormer_RoundTile.gltf', { x: -3.2, y: hall.topY + 1.0, z: -0.9, rotY: 0, scale: 0.85, snapBottom: false, bucket: 'macro' });
        addPiece('Roof_Dormer_RoundTile.gltf', { x: 3.2, y: hall.topY + 1.0, z: -0.9, rotY: 0, scale: 0.85, snapBottom: false, bucket: 'macro' });
      }
      // Double entry walnut doors + porch lean-to awning inside recessed courtyard
      addSolidDoor(1.68, 2.40, { x: 0, y: 0, z: -0.38 });
      addBox(4.8, 0.16, 2.0, woodMat, { x: 0, y: 2.75, z: 0.55, rx: 0.28, name: 'inn_porch_awning' });
      for (const px of [-2.1, 2.1]) {
        addBox(0.20, 2.55, 0.20, woodMat, { x: px, y: 1.28, z: 1.42 });
      }
      addFramedWindow(1.18, 1.45, { x: -1.6, y: floorH + 1.6, z: -0.10 });
      addFramedWindow(1.18, 1.45, { x: 1.6, y: floorH + 1.6, z: -0.10 });

      // Two perpendicular front wings framing open courtyard (width ~3.8m × depth ~3.6m)
      for (const side of [-1, 1]) {
        const wx = side * 4.0;
        const wing = addTimberWing({ cx: wx, cz: 1.6, cols: 2, rows: 2, stories: 2, stoneStories: 1, jettyUpper: false });
        addGabledRoofOnWing({ cx: wx, cz: 1.6, topW: wing.topW, topD: wing.topD, topY: wing.topY, ridgeH: 3.25, axis: 'z', dormer: false, chimney: false });
        addFramedWindow(1.06, 1.38, { x: wx, y: 1.65, z: 3.62 });
        addFramedWindow(1.12, 1.42, { x: wx, y: floorH + 1.6, z: 3.62 });
        // Courtyard-facing windows
        addFramedWindow(1.02, 1.34, { x: wx - side * 2.02, y: floorH + 1.55, z: 1.8, rotY: side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5 });
      }
      // Stone courtyard cobble apron tying both wings flush
      addBox(12.2, 0.42, 7.6, brickMat, { x: 0, y: -0.19, z: 0.4, uvScale: 2.6, castShadow: false });
      addIvyPatch(1.6, 2.2, { x: -6.12, y: 2.1, z: 2.4, rotY: -Math.PI * 0.5 });
      addIvyPatch(1.6, 2.2, { x: 6.12, y: 2.1, z: 0.8, rotY: Math.PI * 0.5 });
      addIvyPatch(1.8, 1.4, { x: -2.6, y: hall.topY - 0.1, z: -0.05 });
      roofH = hall.topY + 4.05;
      footW = 14.2;
      footD = 11.6;
    }

    // =========================================================================
    // 4. KEEP_WATCHTOWER — Tall Textured Stone Watchtower + Attached 2-Story Wing
    // =========================================================================
    else if (archId === 'keep_watchtower') {
      const twX = -2.45;
      const twZ = 0.0;
      const baseR = 2.95;
      const topR = 2.45;
      const shaftH = 11.8;

      // Buried heavy stone plinth skirt
      const plinthGeo = track(new THREE.CylinderGeometry(baseR + 0.35, baseR + 0.65, 1.9, 12));
      applyWorldBoxUV(plinthGeo, 2.4, 2.4);
      normalizeGeometryAttributes(plinthGeo);
      const plinth = new THREE.Mesh(plinthGeo, brickMat);
      plinth.position.set(twX, 0.05, twZ);
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      plinth.userData.bucket = 'macro';
      grp.add(plinth);

      // FULLY TEXTURED UnevenBrick cylindrical watchtower shaft (NO blank white drum!)
      const shaftGeo = track(new THREE.CylinderGeometry(topR, baseR, shaftH, 12));
      applyWorldBoxUV(shaftGeo, 2.6, 2.6);
      normalizeGeometryAttributes(shaftGeo);
      const shaft = new THREE.Mesh(shaftGeo, brickMat);
      shaft.position.set(twX, shaftH * 0.5, twZ);
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      shaft.userData.bucket = 'macro';
      grp.add(shaft);

      // Horizontal stone & walnut string courses breaking up vertical tower mass
      for (const cy of [3.6, 7.6, shaftH - 0.35]) {
        const rr = baseR + (topR - baseR) * (cy / shaftH) + 0.24;
        const bandGeo = track(new THREE.CylinderGeometry(rr, rr, 0.34, 12));
        normalizeGeometryAttributes(bandGeo);
        const band = new THREE.Mesh(bandGeo, cy > 10 ? woodMat : brickMat);
        band.position.set(twX, cy, twZ);
        band.castShadow = true;
        band.userData.bucket = 'macro';
        grp.add(band);
      }

      // Recessed dark arrow-slit / watch windows around tower shaft
      for (const wy of [5.4, 9.2]) {
        for (const ang of [0, Math.PI * 0.5, Math.PI, -Math.PI * 0.5]) {
          const rad = baseR + (topR - baseR) * (wy / shaftH) + 0.03;
          addFramedWindow(0.76, 1.32, {
            x: twX + Math.sin(ang) * rad,
            y: wy,
            z: twZ + Math.cos(ang) * rad,
            rotY: ang,
            cols: 1,
            rows: 2,
          });
        }
      }

      // Flared overhanging watch gallery / belfry supported on 8 radiating walnut bracket corbels!
      const galY = shaftH;
      const galGeo = track(new THREE.CylinderGeometry(topR + 0.72, topR + 0.56, 2.35, 10));
      applyWorldBoxUV(galGeo, 2.2, 2.2);
      normalizeGeometryAttributes(galGeo);
      const gal = new THREE.Mesh(galGeo, plasterMat);
      gal.position.set(twX, galY + 1.18, twZ);
      gal.castShadow = true;
      gal.receiveShadow = true;
      gal.userData.bucket = 'macro';
      grp.add(gal);

      for (let k = 0; k < 8; k++) {
        const ang = (k / 8) * Math.PI * 2;
        addCorbel(0.88, 0.76, 0.22, {
          x: twX + Math.sin(ang) * (topR - 0.12),
          y: galY + 0.02,
          z: twZ + Math.cos(ang) * (topR - 0.12),
          rotY: ang,
          mat: woodMat,
        });
      }
      // Tall pointed crimson-terracotta spire roof (real glTF Roof_Tower_RoundTiles!)
      const capEntry = templates.get('Roof_Tower_RoundTiles.gltf');
      if (capEntry?.root) {
        const capRad = Math.max(1.5, Math.max(capEntry.metrics.w, capEntry.metrics.d) * 0.5);
        const capScale = (topR + 1.12) / capRad;
        addPiece('Roof_Tower_RoundTiles.gltf', {
          x: twX,
          y: galY + 2.25,
          z: twZ,
          scale: capScale,
          snapBottom: false,
          bucket: 'macro',
        });
      } else {
        const coneGeo = track(new THREE.ConeGeometry(topR + 1.15, 5.2, 10));
        normalizeGeometryAttributes(coneGeo);
        const cone = new THREE.Mesh(coneGeo, roofMat);
        cone.position.set(twX, galY + 4.9, twZ);
        cone.userData.bucket = 'macro';
        grp.add(cone);
      }
      overhangBoxes.push({
        minX: twX - 3.6,
        maxX: twX + 3.6,
        minY: galY - 1.2,
        maxY: galY + 0.2,
        minZ: twZ - 3.6,
        maxZ: twZ + 3.6,
        ao: 0.48,
      });

      // Attached 2-story guardhouse wing fused tightly into tower east flank!
      const annex = addTimberWing({ cx: 2.35, cz: 0.2, cols: 3, rows: 3, stories: 2, stoneStories: 1, jettyUpper: true });
      addGabledRoofOnWing({ cx: 2.35, cz: 0.2, topW: annex.topW, topD: annex.topD, topY: annex.topY, ridgeH: 3.45, axis: 'x', dormer: true, chimney: true });
      const stoopGeo = track(buildWideStoneStoopGeo({ width: 2.4, totalH: 0.55, depth: 1.2, stepCount: 2 }));
      const stoop = new THREE.Mesh(stoopGeo, brickMat);
      stoop.position.set(2.8, 0, 3.2);
      stoop.userData.bucket = 'macro';
      grp.add(stoop);
      addSolidDoor(1.24, 2.25, { x: 2.8, y: 0.55, z: 3.22 });
      addFramedWindow(1.08, 1.38, { x: 2.8, y: floorH + 1.55, z: annex.topD * 0.5 + 0.22 });
      addFramedWindow(1.08, 1.38, { x: 2.35 + annex.topW * 0.5 + 0.02, y: floorH + 1.55, z: 0.2, rotY: Math.PI * 0.5 });

      addIvyPatch(1.6, 2.8, { x: twX - baseR - 0.06, y: 2.2, z: 0.6, rotY: -Math.PI * 0.5 });
      addIvyPatch(1.5, 2.2, { x: 5.42, y: 2.0, z: -1.4, rotY: Math.PI * 0.5 });
      roofH = galY + 6.9;
      footW = 12.2;
      footD = 9.8;
    }

    // =========================================================================
    // 5. TOWNHOUSE_ROW_STEPPED — 3 Narrow Stepped Merchant Houses Merged Flush
    // =========================================================================
    else {
      // Left House: 2 stories, horizontal ridge along X + dormer
      const uL = addTimberWing({ cx: -4.4, cz: 0.2, cols: 2, rows: 3, stories: 2, stoneStories: 1, jettyUpper: false });
      addGabledRoofOnWing({ cx: -4.4, cz: 0.2, topW: uL.topW, topD: uL.topD, topY: uL.topY, ridgeH: 3.15, axis: 'x', dormer: true, chimney: false });
      addSolidDoor(1.12, 2.18, { x: -4.4, y: 0, z: 3.22 });
      addFramedWindow(0.95, 1.32, { x: -4.4, y: floorH + 1.55, z: 3.22 });

      // Center House: Proud tall 3 stories, front-facing steep gable along Z + small Floor 2 balcony!
      const uC = addTimberWing({ cx: -0.2, cz: 0.0, cols: 2, rows: 3, stories: 3, stoneStories: 1, jettyUpper: false });
      addGabledRoofOnWing({ cx: -0.2, cz: 0.0, topW: uC.topW, topD: uC.topD, topY: uC.topY, ridgeH: 4.1, axis: 'z', dormer: false, chimney: true });
      addSolidDoor(1.22, 2.28, { x: -0.2, y: 0, z: 3.02 });
      addBox(2.8, 0.20, 1.32, woodMat, { x: -0.2, y: floorH - 0.08, z: 3.66 });
      addCorbel(1.22, 0.85, 0.26, { x: -1.1, y: floorH - 0.18, z: 3.0, mat: plasterMat });
      addCorbel(1.22, 0.85, 0.26, { x: 0.7, y: floorH - 0.18, z: 3.0, mat: plasterMat });
      addXLatticeRailing(-0.2, floorH, 3.0, 2.74, 1.24);
      addSolidDoor(1.06, 2.10, { x: -0.2, y: floorH, z: 3.02 });
      addFramedWindow(1.05, 1.42, { x: -0.2, y: floorH * 2 + 1.55, z: 3.02 });
      addFramedWindow(0.84, 1.15, { x: -0.2, y: uC.topY + 1.5, z: 3.02, cols: 1, rows: 2 });

      // Right House: 2.5 stories, projecting upper jetty + ground shopfront timber awning!
      const uR = addTimberWing({ cx: 4.1, cz: 0.2, cols: 2, rows: 3, stories: 2, stoneStories: 1, jettyUpper: true });
      addGabledRoofOnWing({ cx: 4.1, cz: 0.2, topW: uR.topW, topD: uR.topD, topY: uR.topY + 0.35, ridgeH: 3.65, axis: 'z', dormer: false, chimney: false });
      addBox(uR.topW, 0.42, uR.topD, plasterMat, { x: 4.1, y: uR.topY + 0.18, z: 0.2 });
      addBox(3.8, 0.16, 1.55, woodMat, { x: 4.1, y: 2.65, z: 3.82, rx: 0.34, name: 'row_shop_awning' });
      addSolidDoor(1.14, 2.18, { x: 3.4, y: 0, z: 3.22 });
      addFramedWindow(1.12, 1.32, { x: 5.0, y: 1.52, z: 3.22, cols: 2, rows: 2 });
      addFramedWindow(1.12, 1.42, { x: 4.1, y: floorH + 1.58, z: uR.topD * 0.5 + 0.22 });

      addIvyPatch(1.5, 2.3, { x: -6.48, y: 2.0, z: 1.4, rotY: -Math.PI * 0.5 });
      addIvyPatch(1.5, 2.1, { x: 6.18, y: 2.2, z: 1.5, rotY: Math.PI * 0.5 });
      addIvyPatch(1.6, 1.4, { x: -0.2, y: floorH - 0.1, z: 4.35 });
      roofH = uC.topY + 4.25;
      footW = 14.6;
      footD = 9.2;
    }

    grp.userData._compoundMeta = {
      archId,
      wingCount,
      hasCrossGableOrBridge,
      subFacades: MEGA_COMPOUND_SPECS[archId].subFacades,
      footW,
      footD,
      roofH,
      aoConfig: { eaveYs, overhangBoxes },
    };

    return { group: grp, footW, footD, roofH, aoConfig: { eaveYs, overhangBoxes }, tempGeos: localTempGeos };
  }

  function clearShowroomChildren() {
    while (rootGroup.children.length > 0) rootGroup.remove(rootGroup.children[0]);
    for (const d of extraDisposables) if (d && typeof d.dispose === 'function') d.dispose();
    extraDisposables.length = 0;
    houseNodes = [];
  }

  function assembleShowroom() {
    clearShowroomChildren();

    // Wide flat turf pad + clean stone inspection walkway (all 5 compounds >= 8m apart!)
    const padGeo = new THREE.BoxGeometry(132, 2.8, 34);
    const padMat = new THREE.MeshLambertMaterial({ color: '#5c7f3f' });
    applyStylizedShader(padMat, { heightFog: true, cacheTag: 'kitpad' });
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.set(0, -1.4, 2.0);
    pad.receiveShadow = true;
    rootGroup.add(pad);
    extraDisposables.push(padGeo, padMat);

    const walkGeo = new THREE.BoxGeometry(126, 0.10, 6.2);
    const walkMat = new THREE.MeshLambertMaterial({ color: '#837f76' });
    applyStylizedShader(walkMat, { isArch: true, heightFog: true, cacheTag: 'kitwalk' });
    const walk = new THREE.Mesh(walkGeo, walkMat);
    walk.position.set(0, 0.02, 10.6);
    walk.receiveShadow = true;
    rootGroup.add(walk);
    extraDisposables.push(walkGeo, walkMat);

    for (let i = 0; i < KIT_ARCHETYPES.length; i++) {
      const id = KIT_ARCHETYPES[i];
      const meta = SHOWROOM_HOUSES_META[i];
      const built = buildCompoundArchetype(id, { forCity: false });
      built.group.position.set(meta.x, 0, 0);
      rootGroup.add(built.group);
      for (const tg of built.tempGeos) extraDisposables.push(tg);

      const plaque = createNamePlaque(meta.label, meta.title);
      plaque.position.set(0, 0, 10.2);
      built.group.add(plaque);
      for (const d of plaque.userData._disposables || []) extraDisposables.push(d);

      houseNodes.push({ id, x: meta.x, z: 0, h: built.roofH, group: built.group });
    }
  }

  /**
   * Merge each of the 5 mega-compound archetypes into compact `InstancedMesh` batches
   * (<= 35–42 draw calls for ALL 55–80 massive multi-wing compounds!).
   */
  function mountCityKitHouses({ cityRoot, buildings, textures }) {
    if (!cityRoot || !Array.isArray(buildings) || buildings.length === 0) return cityMetrics;

    if (cityInstancedRoot) {
      if (cityInstancedRoot.parent) cityInstancedRoot.parent.remove(cityInstancedRoot);
      for (const d of cityDisposables) if (d && typeof d.dispose === 'function') d.dispose();
      cityDisposables.length = 0;
      cityInstancedRoot = null;
    }

    const instRoot = new THREE.Group();
    instRoot.name = 'city_kit_instanced_houses';
    instRoot.visible = true;
    instRoot.userData._skipBatch = true;
    cityRoot.add(instRoot);
    cityInstancedRoot = instRoot;

    try {
      const instMatCache = new Map();
      const fetchInstMat = (baseMat, isDetail, allowInstanceColor) => {
        const key = `${baseMat.uuid}|${isDetail ? 'D' : 'M'}|${allowInstanceColor ? 'C' : '0'}`;
        if (!instMatCache.has(key)) {
          const m = baseMat.clone();
          const isRoof = baseMat.name === 'MI_MegaRoof';
          m.name = `${baseMat.name}_${isDetail ? 'det' : 'mac'}${allowInstanceColor ? '_ic' : ''}`;
          m.visible = true;
          m.vertexColors = !isDetail; // deep baked Cavity & Overhang AO on all macro meshes!
          if (allowInstanceColor) {
            m.color.set('#ffffff');
          }
          applyStylizedShader(m, {
            isArch: true,
            isKitRoof: isRoof,
            stylizedLight: true,
            heightFog: true,
            cullTier: isDetail ? 'kitDetail' : null,
            cacheTag: isDetail ? 'mega_det175' : isRoof ? 'mega_macr' : 'mega_mac',
          });
          if (baseMat.name === 'MI_MegaGlass') windowGlassMaterials.push(m);
          cityDisposables.push(m);
          instMatCache.set(key, m);
        }
        return instMatCache.get(key);
      };

      const bucketsByArch = new Map(KIT_ARCHETYPES.map((id) => [id, []]));
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        const archId = KIT_ARCHETYPES.includes(b.archId) ? b.archId : KIT_ARCHETYPES[i % KIT_ARCHETYPES.length];
        bucketsByArch.get(archId).push({ b, idx: i });
      }

      let failedMergesCount = 0;
      let totalDrawCalls = 0;
      let macroTrisTotal = 0;
      let detailTrisTotal = 0;
      let minHouseHeight = Infinity;
      let maxHouseHeight = 0;
      let clampedScaleCount = 0;
      let nanMatrixCount = 0;
      let instancedMeshCount = 0;
      const archCounts = {};
      const archTrisMap = {};
      const placedScaledBoxes = [];
      const dummy = new THREE.Object3D();

      for (const archId of KIT_ARCHETYPES) {
        const list = bucketsByArch.get(archId) || [];
        if (list.length === 0) continue;
        archCounts[archId] = list.length;

        const built = buildCompoundArchetype(archId, { forCity: true });
        built.group.updateMatrixWorld(true);

        const mergeGroups = new Map();
        built.group.traverse((obj) => {
          if (!obj.isMesh || !obj.geometry || !obj.material) return;
          const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
          const bucket = obj.userData?.bucket === 'detail' ? 'detail' : 'macro';
          const matKey = `${bucket}|${mat.uuid}`;

          let entry = mergeGroups.get(matKey);
          if (!entry) {
            entry = { bucket, mat, geos: [] };
            mergeGroups.set(matKey, entry);
          }
          const cloned = cloneForSafeMerge(
            obj.geometry,
            obj.matrixWorld,
            bucket === 'macro' ? built.aoConfig : null
          );
          if (cloned) entry.geos.push(cloned);
        });

        const transforms = list.map(({ b, idx }) => {
          const yBase = getTierYByName(b.tier) + Number(b.offsetY || 0);
          const rule = KIT_SCALE_RULES[archId] || { min: 0.96, max: 1.15, mul: 1.0 };
          let uScale = Number.isFinite(b.totalScale) ? Number(b.totalScale) : 1.0;
          uScale = Math.max(rule.min, Math.min(rule.max, uScale * rule.mul));

          const box = {
            lx: b.lx,
            lz: b.lz,
            w: built.footW * uScale,
            d: built.footD * uScale,
            rot: b.rot || 0,
          };
          placedScaledBoxes.push({
            ...box,
            archId,
            type: b.type || 'A',
            tier: b.tier || 'tier1',
            district: b.district,
            yBase,
            offsetY: Number(b.offsetY || 0),
            totalScale: uScale,
            roofH: built.roofH * uScale,
          });

          const effH = built.roofH * uScale;
          if (effH < minHouseHeight) minHouseHeight = effH;
          if (effH > maxHouseHeight) maxHouseHeight = effH;

          dummy.position.set(b.lx, yBase, b.lz);
          dummy.rotation.set(0, b.rot || 0, 0);
          dummy.scale.setScalar(uScale);
          dummy.updateMatrix();

          const isNoble = b.roof === 'teal' || b.roof === 'noble' || b.district === 'noble_cathedral';
          const roofCol = isNoble
            ? CITY_ROOF_TINTS.slatePalette[idx % CITY_ROOF_TINTS.slatePalette.length]
            : CITY_ROOF_TINTS.terracottaPalette[idx % CITY_ROOF_TINTS.terracottaPalette.length];
          const plasterCol = PLASTER_INSTANCE_TINTS[idx % PLASTER_INSTANCE_TINTS.length];
          return { matrix: dummy.matrix.clone(), roofCol, plasterCol };
        });

        let trisForThisArch = 0;
        for (const entry of mergeGroups.values()) {
          if (entry.geos.length === 0) continue;
          const merged = mergeGeometries(entry.geos, false);
          for (const g of entry.geos) g.dispose();
          if (!merged) {
            failedMergesCount++;
            continue;
          }
          const isDetail = entry.bucket === 'detail';
          normalizeGeometryAttributes(merged, !isDetail);
          cityDisposables.push(merged);

          const isRoofMat = entry.mat.name === 'MI_MegaRoof';
          const isPlasterMat = entry.mat.name === 'MI_MegaPlaster';
          const useInstanceColor = isRoofMat || isPlasterMat;

          const instMat = fetchInstMat(entry.mat, isDetail, useInstanceColor);
          const im = new THREE.InstancedMesh(merged, instMat, transforms.length);
          im.name = `city_kit_${archId}_${entry.bucket}_${entry.mat.name}`;
          im.visible = true;
          instMat.visible = true;
          im.castShadow = !isDetail && entry.mat.name !== 'MI_MegaGlass';
          im.receiveShadow = true;
          im.frustumCulled = false;
          im.userData._skipBatch = true;
          im.userData.bucket = entry.bucket;
          im.userData.archId = archId;

          for (let i = 0; i < transforms.length; i++) {
            const matEl = transforms[i].matrix.elements;
            for (let k = 0; k < 16; k++) {
              if (!Number.isFinite(matEl[k])) {
                nanMatrixCount++;
                matEl[k] = k % 5 === 0 ? 1 : 0;
              }
            }
            im.setMatrixAt(i, transforms[i].matrix);
            if (useInstanceColor) {
              im.setColorAt(i, isRoofMat ? transforms[i].roofCol : transforms[i].plasterCol);
            }
          }
          im.instanceMatrix.needsUpdate = true;
          if (im.instanceColor) im.instanceColor.needsUpdate = true;

          instRoot.add(im);
          totalDrawCalls++;
          instancedMeshCount++;

          const triPerInst = Math.round(merged.attributes.position.count / 3);
          trisForThisArch += triPerInst;
          const totalTrisForIM = triPerInst * transforms.length;
          if (isDetail) detailTrisTotal += totalTrisForIM;
          else macroTrisTotal += totalTrisForIM;
        }
        archTrisMap[archId] = trisForThisArch;
        for (const tg of built.tempGeos) tg.dispose();
      }

      // Add compact street greenery tucked into open gaps around compounds (reuses trees.js HD-2D system!)
      const streetTreePlacements = [];
      const streetShrubPlacements = [];
      const isSpotClearForGreenery = (lx, lz, radius) => {
        if (!isInsideMainWallLocal(lx, lz, -(radius + 6.5))) return false;
        if (Math.hypot(lx - FOUNTAIN_LOCAL.lx, lz - FOUNTAIN_LOCAL.lz) < FOUNTAIN_LOCAL.r + radius + 2.0) return false;
        if (Math.hypot(lx - STATUE_PLAZA_LOCAL.lx, lz - STATUE_PLAZA_LOCAL.lz) < STATUE_PLAZA_LOCAL.crescentOuterR + radius) return false;
        if (Math.hypot(lx - WAYPOINT_LOCAL.lx, lz - WAYPOINT_LOCAL.lz) < 6.0 + radius) return false;
        if (lz > GATE_LOCAL.lz - 22 && Math.abs(lx) < 22) return false;
        const hqBox = { lx: KNIGHTS_HQ_LOCAL.lx, lz: KNIGHTS_HQ_LOCAL.lz + 2, w: 68, d: 52, rot: KNIGHTS_HQ_LOCAL.rotY };
        if (obbOverlap2D({ lx, lz, w: radius * 2, d: radius * 2, rot: 0 }, hqBox, 1.0)) return false;
        for (const wm of WINDMILLS) {
          if (Math.hypot(lx - wm.lx, lz - wm.lz) < wm.padR + radius + 4.0) return false;
        }
        for (const st of STAIRS) {
          const zMid = (st.zBottom + st.zTop) * 0.5;
          const zLen = Math.abs(st.zBottom - st.zTop) + 5.0;
          if (obbOverlap2D({ lx, lz, w: radius * 2, d: radius * 2, rot: 0 }, { lx: st.lx, lz: zMid, w: st.width + 2.0, d: zLen, rot: st.rotY || 0 }, 0.8)) return false;
        }
        for (const p of PARKS) {
          if (obbOverlap2D({ lx, lz, w: radius * 2, d: radius * 2, rot: 0 }, { lx: p.lx, lz: p.lz, w: p.w, d: p.d, rot: p.rotY || 0 }, 0.6)) return false;
        }
        for (const r of ROADS) {
          if (distToPolylineLocal(lx, lz, r.pts) < r.width * 0.5 + radius + 0.6) return false;
        }
        for (let i = 0; i < placedScaledBoxes.length; i++) {
          if (obbOverlap2D({ lx, lz, w: radius * 2, d: radius * 2, rot: 0 }, placedScaledBoxes[i], 0.45)) return false;
        }
        return true;
      };

      for (let lx = -146; lx <= 146; lx += 8.0) {
        const lz = TIER2_RETAINING_Z + 3.1;
        if (isSpotClearForGreenery(lx, lz, 1.0)) {
          streetShrubPlacements.push({
            x: lx,
            y: tier1Y + 0.04,
            z: lz,
            scale: 0.96 + detHash(lx * 0.71 + 5.2) * 0.42,
            rot: detHash(lx * 1.13) * Math.PI * 2,
            variant: Math.abs(Math.round(lx)) % 5 === 0 ? 'shrubWhite' : 'shrubGreen',
          });
        }
      }

      const streetSpecies = ['oak', 'oak', 'autumnGold', 'whiteBlossom'];
      let scanIdx = 0;
      for (let lz = -126; lz <= 162; lz += 20) {
        for (let lx = -146; lx <= 146; lx += 20) {
          scanIdx++;
          const jx = lx + (detHash(scanIdx * 13.7 + 1.1) - 0.5) * 6.0;
          const jz = lz + (detHash(scanIdx * 23.3 + 4.7) - 0.5) * 6.0;
          const yBase = pointInPolygonLocal(jx, jz, TIER2_POLYGON_LOCAL, 0) ? tier2Y : tier1Y;
          if (streetTreePlacements.length < 18 && isSpotClearForGreenery(jx, jz, 3.2)) {
            const nearExisting = streetTreePlacements.some((t) => Math.hypot(jx - t.x, jz - t.z) < 18.0);
            if (!nearExisting) {
              streetTreePlacements.push({
                x: jx,
                y: yBase + 0.02,
                z: jz,
                rot: detHash(scanIdx * 7.9) * Math.PI * 2,
                scale: 0.78 + detHash(scanIdx * 17.3) * 0.24,
                species: streetSpecies[streetTreePlacements.length % streetSpecies.length],
              });
              streetShrubPlacements.push({ x: jx + 1.7, y: yBase + 0.02, z: jz + 1.2, scale: 0.85, rot: scanIdx * 0.9, variant: 'shrubGreen' });
              continue;
            }
          }
          if (streetShrubPlacements.length < 84 && isSpotClearForGreenery(jx, jz, 1.3)) {
            streetShrubPlacements.push({
              x: jx,
              y: yBase + 0.02,
              z: jz,
              scale: 0.92 + detHash(scanIdx * 29.1) * 0.36,
              rot: detHash(scanIdx * 11.4) * Math.PI * 2,
              variant: scanIdx % 4 === 0 ? 'shrubWhite' : 'shrubGreen',
            });
          }
        }
      }

      let streetGreeneryDC = 0;
      if (streetTreePlacements.length > 0 || streetShrubPlacements.length > 0) {
        const greenerySys = createHD2DTreeBatchSystem(streetTreePlacements, {
          name: 'hd2d_city_street_greenery',
          shrubs: streetShrubPlacements,
          cullTier: 'far',
        });
        greenerySys.group.visible = true;
        greenerySys.group.traverse((obj) => {
          if (obj.isInstancedMesh) {
            obj.visible = true;
            obj.frustumCulled = false;
            obj.instanceMatrix.needsUpdate = true;
            if (obj.instanceColor) obj.instanceColor.needsUpdate = true;
            instancedMeshCount++;
          }
        });
        instRoot.add(greenerySys.group);
        cityDisposables.push(greenerySys);
        const gs = greenerySys.getStats();
        streetGreeneryDC = gs.treeDrawCalls + Math.min(2, streetShrubPlacements.length > 0 ? 2 : 0);
      }

      const roofCapTemplate = templates.get('Roof_Tower_RoundTiles.gltf');
      const wmRes = upgradeWindmillsWithKitCap(cityRoot, roofCapTemplate, textures);
      if (wmRes.windowGlassMat) windowGlassMaterials.push(wmRes.windowGlassMat);
      if (wmRes.disposables) cityDisposables.push(...wmRes.disposables);

      const heightRatio = minHouseHeight > 0 && minHouseHeight < Infinity ? round2(maxHouseHeight / minHouseHeight) : 1.0;

      // Compute pairwise overlapping lots & full Mega Compound audit report
      let overlappingHouseLots = 0;
      for (let i = 0; i < placedScaledBoxes.length; i++) {
        for (let j = i + 1; j < placedScaledBoxes.length; j++) {
          if (obbOverlap2D(placedScaledBoxes[i], placedScaledBoxes[j], -0.15)) overlappingHouseLots++;
        }
      }
      const equivalentSubFacades = placedScaledBoxes.reduce(
        (acc, b) => acc + (MEGA_COMPOUND_SPECS[b.archId]?.subFacades || 2),
        0
      );

      cityMetrics = {
        cityMounted: true,
        placedCount: placedScaledBoxes.length,
        placedHouseCount: placedScaledBoxes.length,
        houseInstancedDrawCalls: totalDrawCalls,
        instancedMeshCount,
        isVisibleInScene: Boolean(instRoot.visible && instRoot.parent),
        windmillCapLoaded: Boolean(roofCapTemplate?.root),
        clampedScaleCount,
        nanMatrixCount,
        archCounts,
        archTrisMap,
        buildError: '',
        streetGreeneryDrawCalls: streetGreeneryDC,
        streetGreeneryCount: streetTreePlacements.length + streetShrubPlacements.length,
        streetTreeCount: streetTreePlacements.length,
        streetShrubCount: streetShrubPlacements.length,
        houseHeightRatio: heightRatio,
        macroTriangles: macroTrisTotal,
        detailTriangles: detailTrisTotal,
        houseTotalTriangles: macroTrisTotal,
        failedMergesCount,
        overlappingHouseLots,
        equivalentSubFacades,
        windmillCapReplaced: wmRes.windmillCapReplaced,
        windmillReplacedCount: wmRes.replacedCount,
        topHeavyPartsCulledOrSwapped: '5 mega-compounds merged by canonical 7-material palette -> <= 40 draw calls',
      };

      lastPlacedScaledBoxes = placedScaledBoxes;
      return cityMetrics;
    } catch (err) {
      const msg = err?.message || String(err);
      console.error('[CITY_BUILD_ERROR]', err);
      cityMetrics = {
        ...cityMetrics,
        cityMounted: false,
        placedCount: 0,
        placedHouseCount: 0,
        isVisibleInScene: false,
        buildError: msg,
      };
      return cityMetrics;
    }
  }

  /**
   * Windows remain deep reflective dark blue-slate (#1b2633) by day (<= 0.06 emissive!),
   * warming subtly only at golden hour / night (0.45!).
   */
  function syncTimeOfDay(presetId) {
    const isNight = presetId === 'night';
    const isGolden = presetId === 'golden' || presetId === 'sunset';
    for (let i = 0; i < windowGlassMaterials.length; i++) {
      const m = windowGlassMaterials[i];
      if (!m || !m.emissive) continue;
      if (isNight) {
        m.color.set('#1f2d3d');
        m.emissive.set('#c98a36');
        m.emissiveIntensity = 0.45;
      } else if (isGolden) {
        m.color.set('#1b2633');
        m.emissive.set('#c98a36');
        m.emissiveIntensity = 0.24;
      } else {
        m.color.set('#1b2633');
        m.emissive.set('#c98a36');
        m.emissiveIntensity = 0.04; // strictly <= 0.06 daytime!
      }
    }
  }

  function runMegaCompoundAudit({ drawCallsSceneMain = 0, fps = 0 } = {}) {
    let yellowStickersFound = 0;
    const archYellowMap = Object.create(null);
    const archVertexAoMap = Object.create(null);
    const archMacroSeen = Object.create(null);

    const resolveArchId = (obj) => {
      let cur = obj;
      while (cur) {
        if (cur.userData?.archId) return cur.userData.archId;
        if (KIT_ARCHETYPES.includes(cur.name)) return cur.name;
        cur = cur.parent;
      }
      return null;
    };

    const scanRoot = (root) => {
      if (!root) return;
      root.traverse((obj) => {
        if (!obj.isMesh || !obj.material) return;
        const archId = resolveArchId(obj);
        if (archId && obj.userData?.bucket !== 'detail') {
          const hasColor = Boolean(obj.geometry?.attributes?.color);
          archMacroSeen[archId] = true;
          archVertexAoMap[archId] = Boolean(archVertexAoMap[archId] || hasColor);
        }
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          const hex = m?.color?.getHexString?.() || '';
          const eHex = m?.emissive?.getHexString?.() || '';
          const eInt = Number(m?.emissiveIntensity || 0);
          if ((hex === 'ffde4d' || hex === 'e8a84a') || ((eHex === 'e8a84a' || eHex === 'ffde4d') && eInt > 0.12)) {
            yellowStickersFound++;
            if (archId) archYellowMap[archId] = (archYellowMap[archId] || 0) + 1;
          }
        }
      });
    };
    scanRoot(cityInstancedRoot);
    scanRoot(rootGroup);

    const archetypes = KIT_ARCHETYPES.map((id) => {
      const spec = MEGA_COMPOUND_SPECS[id];
      return {
        id,
        footprintXZ: `${spec.footW}m × ${spec.footD}m`,
        height: spec.roofH,
        wingCount: spec.wingCount,
        hasCrossGableOrBridge: spec.hasCrossGableOrBridge,
        trisPerInstance: cityMetrics.archTrisMap?.[id] || 0,
        instanceCount: cityMetrics.archCounts?.[id] || 0,
        vertexAoApplied: Boolean(archMacroSeen[id] && archVertexAoMap[id]),
        yellowStickersFound: archYellowMap[id] || 0,
      };
    });

    lastMegaReport = {
      gridMeasured: { GRID_U: gridMeasured.GRID_U, FLOOR_H: gridMeasured.FLOOR_H },
      archetypes,
      totalCompoundCount: cityMetrics.placedHouseCount || 0,
      equivalentSubFacades: cityMetrics.equivalentSubFacades || 0,
      overlappingHouseLots: cityMetrics.overlappingHouseLots || 0,
      allHouseDrawCalls: cityMetrics.houseInstancedDrawCalls || 0,
      drawCallsSceneMain,
      yellowStickersFound,
      shaderCompileErrors: checkRendererProgramErrors(renderer),
      fps,
    };

    if (typeof console !== 'undefined' && typeof console.table === 'function') {
      console.table(archetypes);
      console.table([
        {
          GRID_U: lastMegaReport.gridMeasured.GRID_U,
          FLOOR_H: lastMegaReport.gridMeasured.FLOOR_H,
          totalCompoundCount: lastMegaReport.totalCompoundCount,
          equivalentSubFacades: lastMegaReport.equivalentSubFacades,
          overlappingHouseLots: lastMegaReport.overlappingHouseLots,
          allHouseDrawCalls: lastMegaReport.allHouseDrawCalls,
          drawCallsSceneMain: lastMegaReport.drawCallsSceneMain,
          yellowStickersFound: lastMegaReport.yellowStickersFound,
          shaderCompileErrors: lastMegaReport.shaderCompileErrors,
          fps: lastMegaReport.fps,
        },
      ]);
    }
    if (typeof window !== 'undefined') {
      window.__megaCompoundAudit = lastMegaReport;
    }
    return lastMegaReport;
  }

  /**
   * Remove brown stick trees/shrubs/grass blocking the entire wide 5-compound showroom pad & camera corridor!
   */
  function clearShowroomForegroundObstacles(targetScene) {
    if (!targetScene) return 0;
    let cleared = 0;
    const camPose = getCameraPose(-1);
    const camPos = camPose.cam;
    const center = new THREE.Vector3(worldAnchor.x, baseGroundY, worldAnchor.z);
    const houseBoxes = [];
    for (let hi = 0; hi < houseNodes.length; hi++) {
      const h = houseNodes[hi];
      if (!h.group) continue;
      h.group.updateMatrixWorld(true);
      houseBoxes.push(new THREE.Box3().setFromObject(h.group).expandByScalar(2.0));
    }
    const tmpM = new THREE.Matrix4();
    const tmpP = new THREE.Vector3();
    const tmpZero = new THREE.Matrix4().makeScale(0, 0, 0);

    targetScene.traverse((obj) => {
      if (!obj || !obj.isInstancedMesh) return;
      if (/city_kit_|kit_tudor/i.test(obj.name || '')) return;
      if (!/grass|flower|tree|bush|shrub|flora|foliage|near_grass|trunk|bark/i.test(obj.name || '')) return;
      let dirty = false;
      for (let i = 0; i < obj.count; i++) {
        obj.getMatrixAt(i, tmpM);
        tmpP.setFromMatrixPosition(tmpM);
        const distCenter = tmpP.distanceTo(center);
        const distCam = tmpP.distanceTo(camPos);
        let insideHouse = false;
        for (let hb = 0; hb < houseBoxes.length; hb++) {
          if (houseBoxes[hb].containsPoint(tmpP)) {
            insideHouse = true;
            break;
          }
        }
        if (distCenter < 92 || distCam < 38 || insideHouse) {
          obj.setMatrixAt(i, tmpZero);
          dirty = true;
          cleared++;
        }
      }
      if (dirty) obj.instanceMatrix.needsUpdate = true;
    });
    return cleared;
  }

  async function ensureLoaded() {
    if (isLoaded) return getStatus();
    if (loadPromise) return loadPromise;

    isLoading = true;
    loadedCount = 0;
    failedLoads.length = 0;
    auditRows.length = 0;
    if (onProgress) onProgress({ loaded: 0, total: KIT_CORE_34_FILES.length, failed: 0 });

    loadPromise = (async () => {
      await runWithConcurrency(KIT_CORE_34_FILES, MAX_CONCURRENCY, async (fileName) => {
        const url = buildKitFileUrl(fileName);
        try {
          const gltf = await loadGltfWithRetry(loader, url, 1);
          const root = gltf.scene || gltf.scenes?.[0];
          if (!root) throw new Error('glTF không chứa scene root');

          let maxFinalTex = 0;
          let maxOrigTex = 0;

          root.traverse((obj) => {
            if (!obj.isMesh) return;
            if (obj.geometry) {
              normalizeGeometryAttributes(obj.geometry);
              ownedGeometries.add(obj.geometry);
            }
            const srcMats = Array.isArray(obj.material) ? obj.material : [obj.material];
            const outMats = srcMats.map((m) => {
              const res = convertToOptimizedLambert(m);
              if (res.finalMaxPx > maxFinalTex) maxFinalTex = res.finalMaxPx;
              if (res.origMaxPx > maxOrigTex) maxOrigTex = res.origMaxPx;
              return res.mat;
            });
            obj.material = Array.isArray(obj.material) ? outMats : outMats[0];
          });

          const metrics = measureTemplateRoot(fileName, root, maxFinalTex, maxOrigTex || maxFinalTex);
          templates.set(fileName, { root, metrics });
          auditRows.push(metrics);
        } catch (err) {
          const msg = err?.message || String(err);
          failedLoads.push({ fileName, url, error: msg });
          auditRows.push({
            name: fileName.replace(/\.gltf$/i, ''),
            fileName,
            w: 0,
            h: 0,
            d: 0,
            minX: 0,
            minY: 0,
            minZ: 0,
            maxX: 0,
            maxY: 0,
            maxZ: 0,
            tris: 0,
            meshCount: 0,
            materials: [],
            origTexMaxPx: 0,
            texMaxPx: 0,
            status: `ERR: ${msg.slice(0, 48)}`,
          });
        } finally {
          loadedCount++;
          if (onProgress) onProgress({ loaded: loadedCount, total: KIT_CORE_34_FILES.length, failed: failedLoads.length });
        }
      });

      const orderMap = new Map(KIT_CORE_34_FILES.map((n, i) => [n, i]));
      auditRows.sort((a, b) => (orderMap.get(a.fileName) ?? 999) - (orderMap.get(b.fileName) ?? 999));

      measureKitGridMetrics();
      try {
        assembleShowroom();
      } catch (err) {
        console.error('[CITY_BUILD_ERROR] assembleShowroom failed:', err);
      }
      isLoading = false;
      isLoaded = true;
      return getStatus();
    })();

    return loadPromise;
  }

  function getCameraPose(houseIndex = -1) {
    rootGroup.updateMatrixWorld(true);
    const localTarget = new THREE.Vector3(0, 6.2, 0.5);
    const localCam = new THREE.Vector3(18.0, 22.0, 72.0);

    if (houseIndex >= 0 && houseIndex < houseNodes.length) {
      const h = houseNodes[houseIndex];
      localTarget.set(h.x, h.h * 0.44, h.z);
      localCam.set(h.x + 14.0, Math.max(7.5, h.h * 0.62), h.z + 24.5);
    }

    return {
      cam: localCam.applyMatrix4(rootGroup.matrixWorld),
      target: localTarget.applyMatrix4(rootGroup.matrixWorld),
    };
  }

  function setVisible(val) {
    isVisible = Boolean(val);
    rootGroup.visible = isVisible;
  }

  function getStatus() {
    return {
      isLoaded,
      isLoading,
      isVisible,
      loadedCount,
      totalCount: KIT_CORE_34_FILES.length,
      failedLoads: failedLoads.slice(),
      shaderCompileErrors: checkRendererProgramErrors(renderer),
      cachedMaterials: materialCache.size,
      cachedTextures: textureCache.size,
      gridMeasured,
      houses: SHOWROOM_HOUSES_META.map((h) => h.id),
      anchor: { ...worldAnchor, y: round2(baseGroundY) },
      cityMetrics: { ...cityMetrics },
    };
  }

  function runKitMeasureAudit() {
    return runMegaCompoundAudit({});
  }

  function dispose() {
    clearShowroomChildren();
    if (cityInstancedRoot) {
      if (cityInstancedRoot.parent) cityInstancedRoot.parent.remove(cityInstancedRoot);
      for (const d of cityDisposables) if (d && typeof d.dispose === 'function') d.dispose();
      cityDisposables.length = 0;
      cityInstancedRoot = null;
    }
    for (const g of ownedGeometries) if (g && typeof g.dispose === 'function') g.dispose();
    ownedGeometries.clear();
    for (const d of persistentDisposables) if (d && typeof d.dispose === 'function') d.dispose();
    materialCache.clear();
    for (const entry of textureCache.values()) {
      if (entry?.tex && typeof entry.tex.dispose === 'function') entry.tex.dispose();
    }
    textureCache.clear();
    if (rootGroup.parent) rootGroup.parent.remove(rootGroup);
  }

  return {
    group: rootGroup,
    ensureLoaded,
    mountCityKitHouses,
    syncTimeOfDay,
    clearShowroomForegroundObstacles,
    setVisible,
    getCameraPose,
    getStatus,
    getCityMetrics: () => ({ ...cityMetrics }),
    getPlacedHouseBoxes: () => lastPlacedScaledBoxes,
    getSharedCaches: () => ({
      textureCache,
      materialCache,
      maxAniso,
      loadingManager,
      convertToOptimizedLambert,
    }),
    runKitMeasureAudit,
    runMegaCompoundAudit,
    dispose,
  };
}
