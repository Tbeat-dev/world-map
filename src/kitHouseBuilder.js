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
 * Exact 34 modular `.gltf` files used by the Tudor showroom & instanced city system.
 */
export const KIT_CORE_34_FILES = [
  // Tường & góc (7)
  'Wall_Plaster_Straight.gltf',
  'Wall_Plaster_Straight_Base.gltf',
  'Wall_Plaster_WoodGrid.gltf',
  'Wall_UnevenBrick_Straight.gltf',
  'Wall_Arch.gltf',
  'Corner_Exterior_Wood.gltf',
  'Corner_Exterior_Brick.gltf',
  // Mái & đầu hồi (7)
  'Roof_RoundTiles_4x6.gltf',
  'Roof_RoundTiles_6x8.gltf',
  'Roof_Front_Brick4.gltf',
  'Roof_Front_Brick6.gltf',
  'Roof_Dormer_RoundTile.gltf',
  'Roof_Tower_RoundTiles.gltf',
  'Roof_FrontSupports.gltf',
  // Tầng đua & đỡ (4)
  'Overhang_Plaster_Long.gltf',
  'Overhang_Plaster_Corner.gltf',
  'Overhang_Roof_Plaster.gltf',
  'Prop_Support.gltf',
  // Cửa chính (5)
  'Wall_Plaster_Door_RoundInset.gltf',
  'Wall_UnevenBrick_Door_Round.gltf',
  'Door_1_Round.gltf',
  'Door_2_Flat.gltf',
  'DoorFrame_Round_WoodDark.gltf',
  // Cửa sổ & chớp (5)
  'Wall_Plaster_Window_Wide_Round.gltf',
  'Wall_UnevenBrick_Window_Thin_Round.gltf',
  'Window_Wide_Round1.gltf',
  'Window_Thin_Flat1.gltf',
  'WindowShutters_Wide_Round_Open.gltf',
  // Ống khói (2)
  'Prop_Chimney.gltf',
  'Prop_Chimney2.gltf',
  // Cầu thang, ban công & sàn (4)
  'Stairs_Exterior_Straight.gltf',
  'Balcony_Cross_Straight.gltf',
  'Balcony_Cross_Corner.gltf',
  'Floor_UnevenBrick.gltf',
];

export const KIT_ARCHETYPES = ['mod_cottage', 'mod_jetty', 'mod_workshop', 'mod_balcony'];

/**
 * 3 harmonious muted roof tints multiplied onto a desaturated GRAYSCALE luminance tile texture
 * so cool slate blue NEVER multiplies with warm orange into muddy brown!
 */
export const CITY_ROOF_TINTS = {
  terracotta: new THREE.Color('#c96442'), // Đất nung trầm (~53%)
  honey: new THREE.Color('#cfa052'),      // Vàng mật ong cháy (~25%)
  slate: new THREE.Color('#5a84a1'),      // Xanh đá cổ thật (~22%)
  slatePalette: [
    new THREE.Color('#4c7491'),
    new THREE.Color('#5a84a1'),
    new THREE.Color('#6892ad'),
  ],
};

/**
 * Balanced uniform scale rules keeping house height ratios cleanly within 1.0× .. 1.65×
 * while boosting small cottages 1.40× – 1.62× so streets feel cozy and grounded.
 */
export const KIT_SCALE_RULES = {
  mod_cottage: { min: 1.40, max: 1.62, mul: 1.46 },
  mod_balcony: { min: 1.02, max: 1.20, mul: 1.08 },
  mod_jetty: { min: 0.96, max: 1.16, mul: 1.06 },
  mod_workshop: { min: 0.98, max: 1.16, mul: 1.02 },
  mod_workshop_landmark: { min: 1.22, max: 1.36, mul: 0.82 },
};

/**
 * Subtle plaster wall variation (±6-8%) so timber/stone keep true natural colors.
 */
const PLASTER_INSTANCE_TINTS = [
  new THREE.Color('#ffffff'),
  new THREE.Color('#f7f0e4'),
  new THREE.Color('#ebeef0'),
  new THREE.Color('#f2ece0'),
];

/**
 * Flat dry meadow outside Mondstadt's main gate (`span = 0.77m` across `60m × 20m`).
 */
export const SHOWROOM_LOCAL = { lx: -120, lz: 500 };

export const SHOWROOM_HOUSES_META = [
  { id: 'mod_cottage', label: 'mod_cottage', title: 'Cottage 1 tầng (2×3)', x: -24 },
  { id: 'mod_jetty', label: 'mod_jetty', title: 'Jetty 2 tầng (3×4)', x: -12 },
  { id: 'mod_workshop', label: 'mod_workshop', title: 'Workshop 2 tầng (3×4)', x: 0 },
  { id: 'mod_balcony', label: 'mod_balcony', title: 'Balcony 2 tầng (2×3)', x: 12 },
  { id: 'mod_tower_cap', label: 'mod_tower_cap', title: 'Tower Cap (nóc tháp)', x: 24 },
];

// 1x1 transparent PNG data URL used to bypass downloading unused PBR maps
// (Normal/Roughness/ORM/Metalness) since all materials convert to MeshLambertMaterial.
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

/**
 * Safely encode `[` → `%5B`, `]` → `%5D`, and spaces → `%20` without double-encoding (`%255B`).
 */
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

  // NOTE: Never call ctx.getImageData / ctx.putImageData on remote CDN images (tainted canvas CORS crash).
  // Roof grayscale conversion runs 100% safely in GLSL (`isKitRoof: true` in src/shaders.js).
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

/**
 * Normalize BufferGeometry strictly to `(position, normal, uv)` for safe batching/merging.
 */
function normalizeGeometryAttributes(geo) {
  if (!geo || !geo.attributes?.position) return geo;
  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  if (!geo.attributes.uv) {
    const count = geo.attributes.position.count;
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  const allowed = new Set(['position', 'normal', 'uv']);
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
 * Convert geometry into a clean non-indexed `(position, normal, uv)` clone ready for `mergeGeometries`.
 */
function cloneForSafeMerge(srcGeo, matrixWorld) {
  if (!srcGeo || !srcGeo.attributes?.position) return null;
  let g = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo.clone();
  if (matrixWorld) g.applyMatrix4(matrixWorld);
  normalizeGeometryAttributes(g);
  return g;
}

/**
 * Build a crisp pixel-art thick gabled proxy roof matching `Roof_RoundTiles_4x6` / `6x8`
 * strictly for panoramic `macro` distance (saves ~2,500–3,800 tris/house beyond 150m!).
 */
function createMacroGabledRoofGeo(width, depth, ridgeHeight, eaveDrop = 0.35, thickness = 0.22) {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const slopeLen = Math.hypot(hw, ridgeHeight + eaveDrop);
  const angle = Math.atan2(ridgeHeight + eaveDrop, hw);

  const makeSlope = (side) => {
    const g = new THREE.BoxGeometry(slopeLen, thickness, depth);
    applyWorldBoxUV(g, 2.2, 2.6);
    g.translate(side * slopeLen * 0.5, -thickness * 0.5, 0);
    g.rotateZ(-side * angle);
    g.translate(0, ridgeHeight, 0);
    return g.index ? g.toNonIndexed() : g;
  };

  const parts = [makeSlope(1), makeSlope(-1)];
  for (const p of parts) normalizeGeometryAttributes(p);
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  // Shift slightly downward so the 3D scalloped glTF tile cap sits cleanly on top at < 150m
  if (merged) {
    merged.translate(0, -0.08, 0);
    normalizeGeometryAttributes(merged);
  }
  return merged;
}

/**
 * Build a solid sloped stone masonry support wedge under `Stairs_Exterior_Straight`
 * extending down to `y = -0.6m` so stairs sit solidly on ground with zero floating.
 */
function createStairSupportWedgeGeo(width = 2.0, runZ = 5.4, topY = 2.95, buriedY = -0.6) {
  const shape = new THREE.Shape();
  // (x, y) in shape space -> rotateY(+PI/2) maps +x to -z
  shape.moveTo(0, buriedY);
  shape.lineTo(runZ, buriedY);
  shape.lineTo(runZ, topY);
  shape.lineTo(0, 0.2);
  shape.closePath();

  const g = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  g.translate(0, 0, -width * 0.5);
  g.rotateY(Math.PI * 0.5);
  g.computeVertexNormals();
  applyWorldBoxUV(g, 2.2, 2.2);
  return normalizeGeometryAttributes(g.index ? g.toNonIndexed() : g);
}

/**
 * Create a tiny crisp pixel-art wooden plaque labeling each showroom building.
 */
function createNamePlaque(title, subtitle) {
  const group = new THREE.Group();
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 72;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#18241d';
    ctx.fillRect(0, 0, 256, 72);
    ctx.strokeStyle = '#c8d69a';
    ctx.lineWidth = 4;
    ctx.strokeRect(3, 3, 250, 66);
    ctx.fillStyle = '#f2ead2';
    ctx.font = 'bold 22px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(title, 128, 32);
    ctx.fillStyle = '#b9cf8e';
    ctx.font = '14px monospace';
    ctx.fillText(subtitle, 128, 55);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(3.6, 1.0),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide })
  );
  board.position.set(0, 1.05, 0);
  group.add(board);

  const post = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.9, 0.14),
    new THREE.MeshLambertMaterial({ color: '#4d3623' })
  );
  post.position.set(0, 0.45, -0.06);
  group.add(post);

  group.userData._disposables = [board.geometry, board.material, tex, post.geometry, post.material];
  return group;
}

/**
 * Create a crisp woven cream-canvas grid texture for windmill lattice sails (zero external assets).
 */
function createWindmillLatticeSailTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 256);
    // Warm cream woven sailcloth base (slightly translucent)
    ctx.fillStyle = 'rgba(241, 232, 206, 0.88)';
    ctx.fillRect(4, 4, 120, 248);

    // Subtle woven fabric stripes
    ctx.fillStyle = 'rgba(220, 208, 178, 0.55)';
    for (let y = 8; y < 252; y += 16) {
      ctx.fillRect(4, y, 120, 2);
    }

    // Crisp wooden lattice crossbars across the cream sail
    ctx.fillStyle = '#5c4028';
    ctx.fillRect(0, 0, 8, 256);
    ctx.fillRect(120, 0, 8, 256);
    for (let y = 0; y <= 248; y += 36) {
      ctx.fillRect(0, y, 128, 6);
    }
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
  return new Promise((resolve, reject) => {
    loader.load(url, resolve, undefined, reject);
  });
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
    if (g.index) {
      tris += Math.round(g.index.count / 3);
    } else if (g.attributes?.position) {
      tris += Math.round(g.attributes.position.count / 3);
    }
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (m?.name) matNames.add(m.name);
    }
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
 * Upgrade all 3 existing Mondstadt windmills inside `cityRoot` WITHOUT modifying `src/architecture.js`:
 * - Replaces the old teal checkerboard cone cap & finial with `Roof_Tower_RoundTiles.gltf`
 *   scaled uniformly so wooden eaves overhang +0.42m wider than the tower rim.
 * - Replaces upper cylinder with clean plaster + small door/window accents.
 * - Replaces 6 broad solid blades with 4 slender wooden lattice cross-frame arms + cream grid sails,
 *   mounted directly onto the existing animated `windmill_blade_hub` (zero extra animation loops!).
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

  if (wmGroups.length === 0) {
    return { replacedCount: 0, windmillCapReplaced: false };
  }

  const sailTex = createWindmillLatticeSailTexture();
  const matSail = new THREE.MeshLambertMaterial({
    map: sailTex,
    color: 0xffffff,
    transparent: true,
    alphaTest: 0.15,
    side: THREE.DoubleSide,
  });
  applyStylizedShader(matSail, { isArch: true, stylizedLight: true, heightFog: true, cacheTag: 'wmsail' });

  const matWoodDark = new THREE.MeshLambertMaterial({ color: 0x4f3825 });
  applyStylizedShader(matWoodDark, { isArch: true, stylizedLight: true, heightFog: true, cacheTag: 'wmwood' });

  const matPlaster = new THREE.MeshLambertMaterial({
    map: textures?.plasterWall || textures?.city_wall_stone || null,
    color: 0xeae1cf,
  });
  applyStylizedShader(matPlaster, { isArch: true, stylizedLight: true, heightFog: true, cacheTag: 'wmplas' });

  const matStone = new THREE.MeshLambertMaterial({
    map: textures?.city_wall_stone || textures?.stoneWall || null,
    color: 0xbcb7aa,
  });
  applyStylizedShader(matStone, { isArch: true, stylizedLight: true, heightFog: true, cacheTag: 'wmstone' });

  const matWinFrame = new THREE.MeshLambertMaterial({ color: 0x3f2d1e });
  applyStylizedShader(matWinFrame, { isArch: true, heightFog: true, cacheTag: 'wmwinf' });

  const matWinGlass = new THREE.MeshLambertMaterial({
    color: 0x263f57,
    emissive: 0x000000,
    emissiveIntensity: 0.0,
  });
  applyStylizedShader(matWinGlass, { isArch: true, heightFog: true, cacheTag: 'wmwing' });

  const capMetrics = roofTowerTemplate.metrics;
  const capRadius = Math.max(1.5, Math.max(capMetrics.w, capMetrics.d) * 0.5);

  const createdDisposables = [sailTex, matSail, matWoodDark, matPlaster, matStone, matWinFrame, matWinGlass];

  for (let wIdx = 0; wIdx < wmGroups.length; wIdx++) {
    const { wmGroup, hub } = wmGroups[wIdx];
    wmGroup.userData._windmillKitUpgraded = true;

    // Infer exact windmill scale from hub height (`baseH + upperH - 1.2 * scale` = 22.0 * scale)
    const approxScale = Math.max(0.8, Math.min(2.2, hub.position.y / 22.0));
    const baseH = 10.6 * approxScale;
    const upperH = 12.6 * approxScale;
    const rTop = 2.65 * approxScale;
    const rMid = 3.55 * approxScale;
    const rBot = 4.65 * approxScale;

    // Hide AND safely dispose legacy blue cone cap meshes inside this windmill group
    // (keep `windmill_blade_hub` alive for existing rotation animation!).
    for (let i = wmGroup.children.length - 1; i >= 0; i--) {
      const child = wmGroup.children[i];
      if (child === hub) continue;
      child.visible = false;
      child.userData._replacedByKit = true;
      child.traverse((sub) => {
        sub.visible = false;
        if (sub.isMesh && sub.geometry && !sub.userData._sharedGeo) {
          sub.geometry.dispose();
        }
      });
      wmGroup.remove(child);
    }

    // 1. Clean tapered stone foundation base with clean cylindrical UVs
    const baseGeo = new THREE.CylinderGeometry(rMid, rBot, baseH + 4.0, 12);
    applyWorldBoxUV(baseGeo, 3.2, 3.2);
    const baseMesh = new THREE.Mesh(baseGeo, matStone);
    baseMesh.position.y = baseH * 0.5 - 1.5;
    baseMesh.castShadow = true;
    baseMesh.receiveShadow = true;
    baseMesh.userData._skipBatch = true;
    wmGroup.add(baseMesh);
    createdDisposables.push(baseGeo);

    // Dark timber collar band dividing stone base & plaster shaft
    const collarGeo = new THREE.CylinderGeometry(rMid + 0.52 * approxScale, rMid + 0.25 * approxScale, 0.85 * approxScale, 12);
    const collarMesh = new THREE.Mesh(collarGeo, matWoodDark);
    collarMesh.position.y = baseH;
    collarMesh.castShadow = true;
    collarMesh.userData._skipBatch = true;
    wmGroup.add(collarMesh);
    createdDisposables.push(collarGeo);

    // 2. Clean tapered plaster upper tower (ZERO checkerboard stretched UV!)
    const upperGeo = new THREE.CylinderGeometry(rTop, rMid - 0.1 * approxScale, upperH, 12);
    applyWorldBoxUV(upperGeo, 3.2, 3.2);
    const upperMesh = new THREE.Mesh(upperGeo, matPlaster);
    upperMesh.position.y = baseH + upperH * 0.5;
    upperMesh.castShadow = true;
    upperMesh.receiveShadow = true;
    upperMesh.userData._skipBatch = true;
    wmGroup.add(upperMesh);
    createdDisposables.push(upperGeo);

    // Small protruding door at base + 2 framed upper windows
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

    // 3. Replace conical teal cap with real `Roof_Tower_RoundTiles.gltf`
    // Uniform scale so wooden eaves overhang +0.42m wider than the tower rim (+0.35..+0.50m target!)
    const targetCapRadius = rTop + 0.42 * approxScale;
    const capScale = targetCapRadius / capRadius;
    const capInst = roofTowerTemplate.root.clone(true);
    capInst.name = 'windmill_kit_cap';
    capInst.scale.setScalar(capScale);
    // Align real Box3 minY slightly buried below the top rim so zero light leaks through
    capInst.position.set(0, baseH + upperH - Math.max(0.18, -capMetrics.minY * capScale * 0.55), 0);
    capInst.traverse((c) => {
      if (c.isMesh) {
        // Force muted terracotta cap (`#c96442`) via CORS-safe GLSL grayscale — NEVER slate blue!
        const srcM = Array.isArray(c.material) ? c.material[0] : c.material;
        if (srcM && /roundtiles/i.test(String(srcM.name || ''))) {
          const capMat = srcM.clone();
          capMat.color.set('#c96442');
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

    // 4. Replace solid broad blades inside `windmill_blade_hub` with 4 slender lattice cross-frame sails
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

    // Build 4 slender arms (cross-frame) rotating smoothly with `hub`
    for (let a = 0; a < 4; a++) {
      const arm = new THREE.Group();
      arm.rotation.z = (a * Math.PI) / 2;

      const spar = new THREE.Mesh(sparGeo, matWoodDark);
      spar.position.set(0, bladeLen * 0.5, 0.18 * approxScale);
      spar.userData._skipBatch = true;
      arm.add(spar);

      const sail = new THREE.Mesh(sailGeo, matSail);
      sail.position.set(sailW * 0.52, 2.5 * approxScale + sailH * 0.5, 0.26 * approxScale);
      sail.rotation.y = 0.14; // slight aerodynamic pitch catches sunlight beautifully!
      sail.userData._skipBatch = true;
      arm.add(sail);

      // 3 crisp wooden cross-ribs reinforcing the lattice frame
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
 * Create the complete Modular glTF Tudor Kit Loader, Showroom (`?showroom=1`),
 * and Full-City `InstancedMesh` Builder (111 houses -> <= 40 draw calls!).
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

  const templates = new Map(); // fileName -> { root, metrics }
  const auditRows = [];
  const failedLoads = [];
  const textureCache = new Map();
  const materialCache = new Map();
  const ownedGeometries = new Set();
  const extraDisposables = [];
  const windowGlassMaterials = [];
  const cityDisposables = [];

  let loadPromise = null;
  let loadedCount = 0;
  let isLoaded = false;
  let isLoading = false;
  let isVisible = false;
  let houseNodes = [];
  let cityInstancedRoot = null;
  let lastPlacedScaledBoxes = [];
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
    if (UNUSED_PBR_MAP_REGEX.test(normalized)) {
      return TINY_EMPTY_PNG_DATA_URL;
    }
    return normalized;
  });

  const loader = new GLTFLoader(loadingManager);
  loader.setCrossOrigin('anonymous');

  // Lightweight shared materials for flat distant macro window & door quads (2 tris/opening!)
  const macroGlassFallbackMat = new THREE.MeshLambertMaterial({
    name: 'MI_MacroWindowDark',
    color: new THREE.Color('#1e3a4c'),
    emissive: new THREE.Color('#000000'),
    emissiveIntensity: 0.0,
    side: THREE.DoubleSide,
  });
  applyStylizedShader(macroGlassFallbackMat, {
    isArch: true,
    heightFog: true,
    cacheTag: 'kitmacwin',
  });
  windowGlassMaterials.push(macroGlassFallbackMat);

  const macroDoorFallbackMat = new THREE.MeshLambertMaterial({
    name: 'MI_MacroDoorWood',
    color: new THREE.Color('#4a2e1d'),
    side: THREE.DoubleSide,
  });
  applyStylizedShader(macroDoorFallbackMat, {
    isArch: true,
    stylizedLight: true,
    heightFog: true,
    cacheTag: 'kitmacdoor',
  });

  /**
   * Convert a PBR material into a shared optimized `MeshLambertMaterial` patched with
   * `applyStylizedShader` (preserving `uCullDist`, `uHeightFogColor`, and Day-Night lighting).
   * Roof tile materials use a desaturated grayscale luminance texture so instanceColor slate blues render cleanly!
   */
  function convertToOptimizedLambert(srcMat) {
    const matName = String(srcMat?.name || 'MI_Default');
    const isGlass = /glass|window/i.test(matName);
    const isRoofTiles = /roundtiles/i.test(matName);
    const hasMap = Boolean(srcMat?.map) && !isGlass;
    const cacheKey = `${matName}|${hasMap ? getTextureSourceKey(srcMat.map) : 'nomap'}|${srcMat?.color?.getHexString?.() || 'ffffff'}|${isRoofTiles ? 'roof' : 'std'}`;

    if (materialCache.has(cacheKey)) {
      return { mat: materialCache.get(cacheKey), origMaxPx: 0, finalMaxPx: 0 };
    }

    let optTex = null;
    let origMaxPx = 0;
    let finalMaxPx = 0;
    if (hasMap && srcMat.map) {
      const res = optimizeBaseColorTexture(srcMat.map, textureCache, maxAniso);
      optTex = res.tex;
      origMaxPx = res.origMaxPx;
      finalMaxPx = res.finalMaxPx;
    }

    const lambertOpts = {
      name: matName,
      color: isGlass
        ? new THREE.Color('#263f57') // deep slate-blue by day
        : isRoofTiles
          ? new THREE.Color('#c96442') // default terracotta for showroom & windmill caps
          : srcMat?.color
            ? srcMat.color.clone()
            : new THREE.Color('#ffffff'),
      map: optTex,
      side: THREE.FrontSide,
      transparent: false,
      depthWrite: true,
    };

    if (isGlass) {
      lambertOpts.emissive = new THREE.Color('#000000');
      lambertOpts.emissiveIntensity = 0.0;
    } else if (srcMat?.alphaTest > 0) {
      lambertOpts.alphaTest = srcMat.alphaTest;
    }

    const lambert = new THREE.MeshLambertMaterial(lambertOpts);
    applyStylizedShader(lambert, {
      isArch: true,
      isKitRoof: isRoofTiles,
      stylizedLight: true,
      heightFog: true,
      cacheTag: isRoofTiles ? 'kit34roof' : 'kit34',
    });

    if (isGlass) {
      windowGlassMaterials.push(lambert);
    }

    materialCache.set(cacheKey, lambert);
    return { mat: lambert, origMaxPx, finalMaxPx };
  }

  /**
   * Look up a cached kit `MeshLambertMaterial` by its glTF material name prefix.
   */
  function findBaseMaterialByName(matNameSubstr) {
    const lower = matNameSubstr.toLowerCase();
    for (const mat of materialCache.values()) {
      if (String(mat.name || '').toLowerCase().includes(lower)) return mat;
    }
    return null;
  }

  /**
   * Spawn a lightweight stone corner box (`12 tris`) replacing heavy `Corner_Exterior_Brick` (`3,102 tris`).
   */
  function buildLightBrickCornerMesh(mat) {
    const g = new THREE.BoxGeometry(0.42, 3.04, 0.42);
    applyWorldBoxUV(g, 2.0, 2.0);
    normalizeGeometryAttributes(g);
    const m = new THREE.Mesh(g, mat);
    m.position.y = 1.52;
    return { mesh: m, geo: g };
  }

  /**
   * Build one of the 4 Tudor archetypes (`mod_cottage`, `mod_jetty`, `mod_workshop`, `mod_balcony`)
   * with strict `macro` / `detail` tagging and ZERO `Door_2_Flat` (6,032 tris) / `Corner_Exterior_Brick` (3,102 tris).
   */
  function buildArchetypeGroup(archId, { forCity = false } = {}) {
    const wallMetrics = templates.get('Wall_Plaster_Straight.gltf')?.metrics;
    const cornerMetrics = templates.get('Corner_Exterior_Wood.gltf')?.metrics;
    const cell = wallMetrics?.w > 0.2 ? wallMetrics.w : 2.0;
    const floorH = wallMetrics?.h > 0.5 ? wallMetrics.h : 3.12;
    const storyH = cornerMetrics?.h > 0.5 ? Math.min(floorH, cornerMetrics.h) : floorH;
    const halfCell = cell * 0.5;

    const brickMat = findBaseMaterialByName('unevenbrick') || findBaseMaterialByName('brick') || findBaseMaterialByName('rock');
    const woodMat = findBaseMaterialByName('woodtrim') || brickMat;
    const roofMat = findBaseMaterialByName('roundtiles') || brickMat;
    const rockMat = findBaseMaterialByName('rocktrim') || brickMat;
    const localTempGeos = [];

    const g = new THREE.Group();
    g.name = archId;

    // Helper: spawn piece tagged as `macro` or `detail`
    const addPiece = (fileName, { x = 0, y = 0, z = 0, rotY = 0, snapBottom = true, bucket = 'macro', tintHex = null } = {}) => {
      const entry = templates.get(fileName);
      if (!entry || !entry.root) return null;
      const inst = entry.root.clone(true);
      const offY = snapBottom ? -entry.metrics.minY : 0;
      inst.position.set(x, y + offY, z);
      inst.rotation.y = rotY;
      inst.traverse((obj) => {
        if (!obj.isMesh) return;
        obj.castShadow = bucket === 'macro';
        obj.receiveShadow = true;
        obj.userData.bucket = bucket;
        if (tintHex) obj.userData._tintHex = tintHex;
      });
      g.add(inst);
      return inst;
    };

    const addCenteredDoor = (fileName, { x = 0, y = 0, z = 0, rotY = 0, bucket = 'detail' } = {}) => {
      const entry = templates.get(fileName);
      if (!entry || !entry.root) return null;
      const cx = (entry.metrics.minX + entry.metrics.maxX) * 0.5;
      const cos = Math.cos(rotY);
      const sin = Math.sin(rotY);
      return addPiece(fileName, {
        x: x - cx * cos,
        y,
        z: z + cx * sin,
        rotY,
        snapBottom: false,
        bucket,
      });
    };

    const addBox = (w, h, d, mat, { x = 0, y = 0, z = 0, bucket = 'macro', uvScale = 2.0 } = {}) => {
      const geo = new THREE.BoxGeometry(w, h, d);
      applyWorldBoxUV(geo, uvScale, uvScale);
      normalizeGeometryAttributes(geo);
      localTempGeos.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = bucket === 'macro';
      mesh.receiveShadow = true;
      mesh.userData.bucket = bucket;
      g.add(mesh);
      return mesh;
    };

    const buildWallRing = ({ cols, rows, y = 0, wallPick, cornerKind = 'wood' }) => {
      const halfW = cols * halfCell;
      const halfD = rows * halfCell;
      for (let i = 0; i < cols; i++) {
        const lx = -halfW + halfCell + i * cell;
        addPiece(wallPick('front', i, cols), { x: lx, y, z: halfD, rotY: 0, bucket: 'macro' });
        addPiece(wallPick('back', i, cols), { x: lx, y, z: -halfD, rotY: Math.PI, bucket: 'macro' });
      }
      for (let j = 0; j < rows; j++) {
        const lz = -halfD + halfCell + j * cell;
        addPiece(wallPick('right', j, rows), { x: halfW, y, z: lz, rotY: Math.PI * 0.5, bucket: 'macro' });
        addPiece(wallPick('left', j, rows), { x: -halfW, y, z: lz, rotY: -Math.PI * 0.5, bucket: 'macro' });
      }
      const corners = [
        { x: halfW, z: halfD, r: 0 },
        { x: -halfW, z: halfD, r: -Math.PI * 0.5 },
        { x: halfW, z: -halfD, r: Math.PI * 0.5 },
        { x: -halfW, z: -halfD, r: Math.PI },
      ];
      for (const c of corners) {
        if (cornerKind === 'stone' && brickMat) {
          // Lightweight 12-tri stone corner pier replacing heavy Corner_Exterior_Brick (3,102 tris!)
          const { mesh, geo } = buildLightBrickCornerMesh(brickMat);
          localTempGeos.push(geo);
          mesh.position.set(c.x, y + 1.52, c.z);
          mesh.rotation.y = c.r;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.userData.bucket = 'macro';
          g.add(mesh);
        } else {
          addPiece('Corner_Exterior_Wood.gltf', { x: c.x, y, z: c.z, rotY: c.r, bucket: 'macro' });
        }
      }
    };

    const addGablePair = (fileName, rows, y) => {
      const halfD = rows * halfCell;
      addPiece(fileName, { x: 0, y, z: halfD, rotY: 0, snapBottom: false, bucket: 'macro' });
      addPiece(fileName, { x: 0, y, z: -halfD, rotY: Math.PI, snapBottom: false, bucket: 'macro' });
    };

    // Add a clean pitched macro roof envelope seated slightly beneath the real 3D glTF roof cap
    // so distant panoramic city frames keep crisp roofs at ~12 tris/slope instead of 3,800 tris!
    const addMacroRoofProxy = (width, depth, ridgeHeight, y) => {
      if (!roofMat) return;
      const proxyGeo = createMacroGabledRoofGeo(width, depth, ridgeHeight);
      if (!proxyGeo) return;
      localTempGeos.push(proxyGeo);
      const proxyMesh = new THREE.Mesh(proxyGeo, roofMat);
      proxyMesh.position.set(0, y, 0);
      proxyMesh.castShadow = true;
      proxyMesh.receiveShadow = true;
      proxyMesh.userData.bucket = 'macro';
      g.add(proxyMesh);
    };

    // Ultra-lightweight flat 2-tri macro opening quads (dark blue glass #1e3a4c & brown wood door #4a2e1d)
    // recessed neatly inside window/door openings so distant houses (>175m) NEVER turn into blank cream walls!
    const addMacroOpeningQuad = (w, h, mat, { x = 0, y = 0, z = 0, rotY = 0 } = {}) => {
      const geo = new THREE.PlaneGeometry(w, h);
      normalizeGeometryAttributes(geo);
      localTempGeos.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.rotation.y = rotY;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.userData.bucket = 'macro';
      g.add(mesh);
      return mesh;
    };

    let footW = 4.5;
    let footD = 6.5;
    let roofH = 6.5;

    if (archId === 'mod_cottage') {
      const cols = 2;
      const rows = 3;
      const halfW = cols * halfCell;
      const halfD = rows * halfCell;
      footW = cols * cell + 1.0;
      footD = rows * cell + 1.0;

      // Buried stone plinth skirt (prevents floating on gentle hills!)
      if (rockMat) {
        addBox(cols * cell + 0.36, 0.90, rows * cell + 0.36, rockMat, { y: -0.30, bucket: 'macro' });
      }
      buildWallRing({
        cols,
        rows,
        y: 0,
        cornerKind: 'wood',
        wallPick: (side, idx) => {
          if (side === 'front' && idx === 0) return 'Wall_Plaster_Door_RoundInset.gltf';
          if (side === 'front' && idx === 1) return 'Wall_Plaster_Window_Wide_Round.gltf';
          if ((side === 'right' || side === 'left') && idx === 1) return 'Wall_Plaster_Window_Wide_Round.gltf';
          return idx % 2 === 0 ? 'Wall_Plaster_Straight_Base.gltf' : 'Wall_Plaster_Straight.gltf';
        },
      });
      addCenteredDoor('Door_1_Round.gltf', { x: -halfCell, y: 0, z: halfD - 0.80, rotY: 0, bucket: 'detail' });
      addMacroOpeningQuad(1.12, 2.28, macroDoorFallbackMat, { x: -halfCell, y: 1.15, z: halfD - 0.86, rotY: 0 });
      addPiece('Window_Wide_Round1.gltf', { x: halfCell, y: 0, z: halfD, rotY: 0, snapBottom: false, bucket: 'detail' });
      addPiece('WindowShutters_Wide_Round_Open.gltf', { x: halfCell, y: 0, z: halfD, rotY: 0, snapBottom: false, bucket: 'detail' });
      addMacroOpeningQuad(1.12, 1.48, macroGlassFallbackMat, { x: halfCell, y: 1.84, z: halfD + 0.04, rotY: 0 });
      addPiece('Window_Wide_Round1.gltf', { x: halfW, y: 0, z: 0, rotY: Math.PI * 0.5, snapBottom: false, bucket: 'detail' });
      addMacroOpeningQuad(1.12, 1.48, macroGlassFallbackMat, { x: halfW + 0.04, y: 1.84, z: 0, rotY: Math.PI * 0.5 });
      addPiece('Window_Wide_Round1.gltf', { x: -halfW, y: 0, z: 0, rotY: -Math.PI * 0.5, snapBottom: false, bucket: 'detail' });
      addMacroOpeningQuad(1.12, 1.48, macroGlassFallbackMat, { x: -halfW - 0.04, y: 1.84, z: 0, rotY: -Math.PI * 0.5 });
      // Back window rhythm for panoramic overview angles
      addMacroOpeningQuad(0.92, 1.24, macroGlassFallbackMat, { x: -halfCell, y: 1.84, z: -halfD - 0.11, rotY: Math.PI });
      addMacroOpeningQuad(0.92, 1.24, macroGlassFallbackMat, { x: halfCell, y: 1.84, z: -halfD - 0.11, rotY: Math.PI });

      // Macro roof envelope + close-range 3D scalloped glTF tile cap + brick gables + light chimney2
      addMacroRoofProxy(5.45, 7.45, 3.68, storyH);
      addPiece('Roof_RoundTiles_4x6.gltf', { x: 0, y: storyH, z: 0, rotY: 0, snapBottom: false, bucket: forCity ? 'detail' : 'macro' });
      addGablePair('Roof_Front_Brick4.gltf', rows, storyH);
      addPiece('Prop_Chimney2.gltf', { x: 1.25, y: storyH + 0.55, z: -1.1, rotY: 0, bucket: 'macro', tintHex: '#a3a8ad' });
      roofH = storyH + 3.8;
    } else if (archId === 'mod_jetty') {
      const cols = 3;
      const rows = 4;
      const halfW = cols * halfCell;
      const halfD = rows * halfCell;
      footW = cols * cell + 1.2;
      footD = rows * cell + 2.4;

      if (rockMat) {
        addBox(cols * cell + 0.42, 0.90, rows * cell + 0.42, rockMat, { y: -0.30, bucket: 'macro' });
      }
      buildWallRing({
        cols,
        rows,
        y: 0,
        cornerKind: 'stone', // 12-tri stone corner pier (replaces 3,102-tri Corner_Exterior_Brick!)
        wallPick: (side, idx) => {
          if (side === 'front' && idx === 1) return 'Wall_UnevenBrick_Door_Round.gltf';
          if (side === 'front' && idx !== 1) return 'Wall_UnevenBrick_Window_Thin_Round.gltf';
          if (side === 'right' && idx === 1) return 'Wall_UnevenBrick_Window_Thin_Round.gltf';
          return 'Wall_UnevenBrick_Straight.gltf';
        },
      });
      addCenteredDoor('Door_1_Round.gltf', { x: 0, y: 0, z: halfD - 0.12, rotY: 0, bucket: 'detail' });
      addMacroOpeningQuad(1.12, 2.28, macroDoorFallbackMat, { x: 0, y: 1.15, z: halfD - 0.18, rotY: 0 });
      addPiece('DoorFrame_Round_WoodDark.gltf', { x: 0, y: 0, z: halfD, rotY: 0, snapBottom: false, bucket: 'detail' });
      addPiece('Window_Thin_Flat1.gltf', { x: -cell, y: 0, z: halfD, rotY: 0, snapBottom: false, bucket: 'detail' });
      addMacroOpeningQuad(0.76, 1.44, macroGlassFallbackMat, { x: -cell, y: 1.74, z: halfD + 0.04, rotY: 0 });
      addPiece('Window_Thin_Flat1.gltf', { x: cell, y: 0, z: halfD, rotY: 0, snapBottom: false, bucket: 'detail' });
      addMacroOpeningQuad(0.76, 1.44, macroGlassFallbackMat, { x: cell, y: 1.74, z: halfD + 0.04, rotY: 0 });

      const y2 = storyH;
      for (let i = 0; i < cols; i++) {
        const lx = -halfW + halfCell + i * cell;
        addPiece('Overhang_Plaster_Long.gltf', { x: lx, y: y2, z: halfD, rotY: 0, bucket: 'macro' });
        addPiece('Overhang_Roof_Plaster.gltf', { x: lx, y: y2 + storyH, z: halfD + halfCell, rotY: 0, snapBottom: false, bucket: 'macro' });
        addPiece('Prop_Support.gltf', { x: lx, y: y2 - storyH, z: halfD, rotY: 0, snapBottom: false, bucket: 'detail' });
        addPiece('Wall_Plaster_Straight.gltf', { x: lx, y: y2, z: -halfD, rotY: Math.PI, bucket: 'macro' });
      }
      addPiece('Overhang_Plaster_Corner.gltf', { x: halfW - halfCell, y: y2, z: halfD, rotY: 0, bucket: 'macro' });
      addPiece('Overhang_Plaster_Corner.gltf', { x: -halfW + halfCell, y: y2, z: halfD, rotY: -Math.PI * 0.5, bucket: 'macro' });
      for (let j = 0; j < rows; j++) {
        const lz = -halfD + halfCell + j * cell;
        const fName = j === 1 || j === 2 ? 'Wall_Plaster_Window_Wide_Round.gltf' : 'Wall_Plaster_Straight.gltf';
        addPiece(fName, { x: halfW, y: y2, z: lz, rotY: Math.PI * 0.5, bucket: 'macro' });
        addPiece(fName, { x: -halfW, y: y2, z: lz, rotY: -Math.PI * 0.5, bucket: 'macro' });
        if (j === 1 || j === 2) {
          addPiece('Window_Wide_Round1.gltf', { x: halfW, y: y2, z: lz, rotY: Math.PI * 0.5, snapBottom: false, bucket: 'detail' });
          addMacroOpeningQuad(1.12, 1.48, macroGlassFallbackMat, { x: halfW + 0.04, y: y2 + 1.84, z: lz, rotY: Math.PI * 0.5 });
          addPiece('Window_Wide_Round1.gltf', { x: -halfW, y: y2, z: lz, rotY: -Math.PI * 0.5, snapBottom: false, bucket: 'detail' });
          addMacroOpeningQuad(1.12, 1.48, macroGlassFallbackMat, { x: -halfW - 0.04, y: y2 + 1.84, z: lz, rotY: -Math.PI * 0.5 });
        }
      }
      addPiece('Window_Wide_Round1.gltf', { x: 0, y: y2, z: halfD + cell, rotY: 0, snapBottom: false, bucket: 'detail' });
      addPiece('WindowShutters_Wide_Round_Open.gltf', { x: 0, y: y2, z: halfD + cell, rotY: 0, snapBottom: false, bucket: 'detail' });
      addMacroOpeningQuad(1.16, 1.52, macroGlassFallbackMat, { x: 0, y: y2 + 1.84, z: halfD + cell + 0.11, rotY: 0 });
      addMacroOpeningQuad(0.92, 1.32, macroGlassFallbackMat, { x: -cell, y: y2 + 1.84, z: -halfD - 0.11, rotY: Math.PI });
      addMacroOpeningQuad(0.92, 1.32, macroGlassFallbackMat, { x: cell, y: y2 + 1.84, z: -halfD - 0.11, rotY: Math.PI });

      const roofY = y2 + storyH;
      addMacroRoofProxy(8.15, 9.60, 4.82, roofY);
      addPiece('Roof_RoundTiles_6x8.gltf', { x: 0, y: roofY, z: 0, rotY: 0, snapBottom: false, bucket: forCity ? 'detail' : 'macro' });
      addGablePair('Roof_Front_Brick6.gltf', rows, roofY);
      addPiece('Roof_Dormer_RoundTile.gltf', { x: 1.55, y: roofY + 0.55, z: 0, rotY: 0, bucket: 'detail' });
      // FIX mod_jetty: sink Prop_Chimney2 -0.55m deeper into roof slope + muted slate-grey tint!
      addPiece('Prop_Chimney2.gltf', { x: -1.7, y: roofY + 0.85, z: -1.6, rotY: 0, bucket: 'macro', tintHex: '#9aa0a6' });
      roofH = roofY + 4.9;
    } else if (archId === 'mod_workshop') {
      const cols = 3;
      const rows = 4;
      const halfW = cols * halfCell;
      const halfD = rows * halfCell;
      footW = cols * cell + 1.2;
      footD = rows * cell + 1.2;

      if (rockMat) {
        addBox(cols * cell + 0.42, 0.90, rows * cell + 0.42, rockMat, { y: -0.30, bucket: 'macro' });
      }
      buildWallRing({
        cols,
        rows,
        y: 0,
        cornerKind: 'stone',
        wallPick: (side, idx) => {
          if (side === 'front' && idx === 1) return 'Wall_UnevenBrick_Door_Round.gltf';
          if (side === 'left' && idx === 1) return 'Wall_UnevenBrick_Window_Thin_Round.gltf';
          return 'Wall_UnevenBrick_Straight.gltf';
        },
      });
      // Decorative flanking front archways placed in `detail` layer (culled > 150m!)
      addPiece('Wall_Arch.gltf', { x: -cell, y: 0, z: halfD + 0.08, rotY: 0, bucket: 'detail' });
      addPiece('Wall_Arch.gltf', { x: cell, y: 0, z: halfD + 0.08, rotY: 0, bucket: 'detail' });
      // FIX tris guard: replaced heavy Door_2_Flat (6,032 tris) with Door_1_Round (470 tris)!
      addCenteredDoor('Door_1_Round.gltf', { x: 0, y: 0, z: halfD - 0.12, rotY: 0, bucket: 'detail' });
      addMacroOpeningQuad(1.12, 2.28, macroDoorFallbackMat, { x: 0, y: 1.15, z: halfD - 0.18, rotY: 0 });
      addPiece('DoorFrame_Round_WoodDark.gltf', { x: 0, y: 0, z: halfD, rotY: 0, snapBottom: false, bucket: 'detail' });

      const y2 = storyH;
      buildWallRing({
        cols,
        rows,
        y: y2,
        cornerKind: 'wood',
        wallPick: (side, idx) => {
          if (side === 'front' && idx === 1) return 'Wall_Plaster_Window_Wide_Round.gltf';
          if (side === 'front') return 'Wall_Plaster_WoodGrid.gltf'; // showcase timber grid on front elevation!
          if ((side === 'right' || side === 'left') && idx === 2) return 'Wall_Plaster_Window_Wide_Round.gltf';
          return idx % 2 === 0 ? 'Wall_Plaster_WoodGrid.gltf' : 'Wall_Plaster_Straight.gltf';
        },
      });
      addPiece('Window_Thin_Flat1.gltf', { x: 0, y: y2, z: halfD, rotY: 0, snapBottom: false, bucket: 'detail' });
      addMacroOpeningQuad(0.84, 1.48, macroGlassFallbackMat, { x: 0, y: y2 + 1.78, z: halfD + 0.04, rotY: 0 });
      addPiece('Window_Thin_Flat1.gltf', { x: halfW, y: y2, z: halfCell, rotY: Math.PI * 0.5, snapBottom: false, bucket: 'detail' });
      addMacroOpeningQuad(0.84, 1.48, macroGlassFallbackMat, { x: halfW + 0.04, y: y2 + 1.78, z: halfCell, rotY: Math.PI * 0.5 });
      addPiece('Window_Thin_Flat1.gltf', { x: -halfW, y: y2, z: halfCell, rotY: -Math.PI * 0.5, snapBottom: false, bucket: 'detail' });
      addMacroOpeningQuad(0.84, 1.48, macroGlassFallbackMat, { x: -halfW - 0.04, y: y2 + 1.78, z: halfCell, rotY: -Math.PI * 0.5 });
      // Extra distant window rhythm on front flanks & rear facade
      addMacroOpeningQuad(0.92, 1.24, macroGlassFallbackMat, { x: -cell, y: y2 + 1.78, z: halfD + 0.11, rotY: 0 });
      addMacroOpeningQuad(0.92, 1.24, macroGlassFallbackMat, { x: cell, y: y2 + 1.78, z: halfD + 0.11, rotY: 0 });
      addMacroOpeningQuad(0.92, 1.24, macroGlassFallbackMat, { x: -cell, y: y2 + 1.78, z: -halfD - 0.11, rotY: Math.PI });
      addMacroOpeningQuad(0.92, 1.24, macroGlassFallbackMat, { x: cell, y: y2 + 1.78, z: -halfD - 0.11, rotY: Math.PI });

      const roofY = y2 + storyH;
      addMacroRoofProxy(8.15, 9.60, 4.82, roofY);
      addPiece('Roof_RoundTiles_6x8.gltf', { x: 0, y: roofY, z: 0, rotY: 0, snapBottom: false, bucket: forCity ? 'detail' : 'macro' });
      addGablePair('Roof_Front_Brick6.gltf', rows, roofY);
      addPiece('Prop_Chimney.gltf', { x: 1.65, y: roofY + 0.65, z: -1.8, rotY: 0, bucket: 'detail', tintHex: '#9aa0a6' });
      roofH = roofY + 4.9;
    } else if (archId === 'mod_balcony') {
      const cols = 2;
      const rows = 3;
      const halfW = cols * halfCell;
      const halfD = rows * halfCell;
      footW = cols * cell + 2.8;
      footD = rows * cell + 3.6;

      if (rockMat) {
        addBox(cols * cell + 0.38, 0.90, rows * cell + 0.38, rockMat, { y: -0.30, bucket: 'macro' });
      }
      buildWallRing({
        cols,
        rows,
        y: 0,
        cornerKind: 'stone',
        wallPick: (side, idx) => {
          if (side === 'front' && idx === 0) return 'Wall_UnevenBrick_Door_Round.gltf';
          return 'Wall_UnevenBrick_Straight.gltf';
        },
      });
      addCenteredDoor('Door_1_Round.gltf', { x: -halfCell, y: 0, z: halfD - 0.12, rotY: 0, bucket: 'detail' });
      addMacroOpeningQuad(1.12, 2.28, macroDoorFallbackMat, { x: -halfCell, y: 1.15, z: halfD - 0.18, rotY: 0 });
      addPiece('DoorFrame_Round_WoodDark.gltf', { x: -halfCell, y: 0, z: halfD, rotY: 0, snapBottom: false, bucket: 'detail' });

      const y2 = storyH;
      buildWallRing({
        cols,
        rows,
        y: y2,
        cornerKind: 'wood',
        wallPick: (side, idx) => {
          if (side === 'front' && idx === 1) return 'Wall_Plaster_Window_Wide_Round.gltf';
          if (side === 'front' && idx === 0) return 'Wall_Plaster_Door_RoundInset.gltf';
          return idx % 2 === 0 ? 'Wall_Plaster_WoodGrid.gltf' : 'Wall_Plaster_Straight.gltf';
        },
      });
      addCenteredDoor('Door_1_Round.gltf', { x: -halfCell, y: y2, z: halfD - 0.80, rotY: 0, bucket: 'detail' });
      addMacroOpeningQuad(1.12, 2.28, macroDoorFallbackMat, { x: -halfCell, y: y2 + 1.15, z: halfD - 0.86, rotY: 0 });
      addPiece('Window_Wide_Round1.gltf', { x: halfCell, y: y2, z: halfD, rotY: 0, snapBottom: false, bucket: 'detail' });
      addMacroOpeningQuad(1.12, 1.48, macroGlassFallbackMat, { x: halfCell, y: y2 + 1.84, z: halfD + 0.04, rotY: 0 });
      addMacroOpeningQuad(0.92, 1.24, macroGlassFallbackMat, { x: -halfCell, y: y2 + 1.84, z: -halfD - 0.11, rotY: Math.PI });
      addMacroOpeningQuad(0.92, 1.24, macroGlassFallbackMat, { x: halfCell, y: y2 + 1.84, z: -halfD - 0.11, rotY: Math.PI });
      addMacroOpeningQuad(0.92, 1.24, macroGlassFallbackMat, { x: halfW + 0.11, y: y2 + 1.84, z: 0, rotY: Math.PI * 0.5 });
      addMacroOpeningQuad(0.92, 1.24, macroGlassFallbackMat, { x: -halfW - 0.11, y: y2 + 1.84, z: 0, rotY: -Math.PI * 0.5 });

      // Balcony deck extending +Z (`Floor_UnevenBrick`) + landing pad on +X side
      const deckZ = halfD + halfCell;
      const stairX = halfCell + cell;
      addPiece('Floor_UnevenBrick.gltf', { x: -halfCell, y: y2, z: deckZ, rotY: 0, snapBottom: false, bucket: 'macro' });
      addPiece('Floor_UnevenBrick.gltf', { x: halfCell, y: y2, z: deckZ, rotY: 0, snapBottom: false, bucket: 'macro' });
      addPiece('Floor_UnevenBrick.gltf', { x: stairX, y: y2, z: deckZ, rotY: 0, snapBottom: false, bucket: 'macro' });

      // Railings in detail bucket
      addPiece('Balcony_Cross_Corner.gltf', { x: -halfCell, y: y2, z: deckZ, rotY: -Math.PI * 0.5, snapBottom: false, bucket: 'detail' });
      addPiece('Balcony_Cross_Straight.gltf', { x: halfCell, y: y2, z: deckZ, rotY: 0, snapBottom: false, bucket: 'detail' });
      addPiece('Balcony_Cross_Corner.gltf', { x: stairX, y: y2, z: deckZ, rotY: 0, snapBottom: false, bucket: 'detail' });

      // FIX mod_balcony (zero floating!): 2 vertical timber posts buried down to y = -0.6m!
      if (woodMat) {
        const postH = y2 + 0.6;
        addBox(0.28, postH, 0.28, woodMat, { x: -halfCell * 2 + 0.16, y: (y2 - 0.6) * 0.5, z: deckZ + halfCell - 0.16, bucket: 'macro' });
        addBox(0.28, postH, 0.28, woodMat, { x: stairX + halfCell - 0.16, y: (y2 - 0.6) * 0.5, z: deckZ + halfCell - 0.16, bucket: 'macro' });
      }

      // 3 exterior stairs + SOLID sloped stone masonry support wedge & bottom ground step down to y = -0.6m!
      for (let step = 0; step < 3; step++) {
        addPiece('Stairs_Exterior_Straight.gltf', {
          x: stairX,
          y: step * 1.0,
          z: deckZ + (2 - step) * 1.85 - 0.4,
          rotY: Math.PI,
          snapBottom: false,
          bucket: 'macro',
        });
      }
      if (brickMat) {
        const wedgeGeo = createStairSupportWedgeGeo(1.94, 5.4, y2 - 0.08, -0.6);
        localTempGeos.push(wedgeGeo);
        const wedgeMesh = new THREE.Mesh(wedgeGeo, brickMat);
        wedgeMesh.position.set(stairX, 0, deckZ + 4.35);
        wedgeMesh.rotation.y = Math.PI;
        wedgeMesh.castShadow = true;
        wedgeMesh.receiveShadow = true;
        wedgeMesh.userData.bucket = 'macro';
        g.add(wedgeMesh);

        // Grounded bottom stone landing step pad anchored into y = -0.6m
        addBox(2.2, 0.72, 1.35, brickMat, { x: stairX, y: -0.24, z: deckZ + 4.85, bucket: 'macro' });
      }

      const roofY = y2 + storyH;
      addMacroRoofProxy(5.45, 7.45, 3.68, roofY);
      addPiece('Roof_RoundTiles_4x6.gltf', { x: 0, y: roofY, z: 0, rotY: 0, snapBottom: false, bucket: forCity ? 'detail' : 'macro' });
      addGablePair('Roof_Front_Brick4.gltf', rows, roofY);
      addPiece('Roof_FrontSupports.gltf', { x: 0, y: roofY - 0.1, z: halfD + 0.1, rotY: 0, snapBottom: false, bucket: 'detail' });
      roofH = roofY + 3.8;
    }

    return { group: g, footW, footD, roofH, tempGeos: localTempGeos };
  }

  function clearShowroomChildren() {
    while (rootGroup.children.length > 0) {
      rootGroup.remove(rootGroup.children[0]);
    }
    for (const d of extraDisposables) {
      if (d && typeof d.dispose === 'function') d.dispose();
    }
    extraDisposables.length = 0;
    houseNodes = [];
  }

  function assembleShowroom() {
    clearShowroomChildren();

    const wallMetrics = templates.get('Wall_Plaster_Straight.gltf')?.metrics;
    if (!wallMetrics) return;

    // Flat turf showroom pad with buried 2.6m skirt so zero houses float.
    const padGeo = new THREE.BoxGeometry(64, 2.6, 24);
    const padMat = new THREE.MeshLambertMaterial({ color: '#6b9448' });
    applyStylizedShader(padMat, { heightFog: true, cacheTag: 'kitpad' });
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.set(0, -1.3, 2.5);
    pad.receiveShadow = true;
    rootGroup.add(pad);
    extraDisposables.push(padGeo, padMat);

    // Subtle stone inspection walkway along front facades
    const walkGeo = new THREE.BoxGeometry(60, 0.08, 4.4);
    const walkMat = new THREE.MeshLambertMaterial({ color: '#8f897c' });
    applyStylizedShader(walkMat, { isArch: true, heightFog: true, cacheTag: 'kitwalk' });
    const walk = new THREE.Mesh(walkGeo, walkMat);
    walk.position.set(0, 0.02, 8.6);
    walk.receiveShadow = true;
    rootGroup.add(walk);
    extraDisposables.push(walkGeo, walkMat);

    const addHousePlaque = (parent, meta, zPos = 8.8) => {
      const plaque = createNamePlaque(meta.label, meta.title);
      plaque.position.set(0, 0, zPos);
      parent.add(plaque);
      for (const d of plaque.userData._disposables || []) extraDisposables.push(d);
    };

    for (let i = 0; i < 4; i++) {
      const meta = SHOWROOM_HOUSES_META[i];
      const built = buildArchetypeGroup(meta.id, { forCity: false });
      built.group.position.set(meta.x, 0, 0);
      rootGroup.add(built.group);
      for (const tg of built.tempGeos) extraDisposables.push(tg);
      addHousePlaque(built.group, meta, i === 1 || i === 2 || i === 3 ? 9.6 : 7.6);
      houseNodes.push({ id: meta.id, x: meta.x, z: 0, h: built.roofH, group: built.group });
    }

    // 5. mod_tower_cap (x = +24): Roof_Tower_RoundTiles seated atop a stone drum column
    {
      const meta = SHOWROOM_HOUSES_META[4];
      const g = new THREE.Group();
      g.name = meta.id;
      g.position.set(meta.x, 0, 0);
      rootGroup.add(g);

      const drumH = 4.6;
      const drumGeo = new THREE.CylinderGeometry(2.1, 2.35, drumH, 12);
      const drumMat = new THREE.MeshLambertMaterial({ color: '#9c9586' });
      applyStylizedShader(drumMat, { isArch: true, stylizedLight: true, heightFog: true, cacheTag: 'kitdrum' });
      const drum = new THREE.Mesh(drumGeo, drumMat);
      drum.position.set(0, drumH * 0.5, 0);
      drum.castShadow = true;
      drum.receiveShadow = true;
      g.add(drum);

      const plinthGeo = new THREE.CylinderGeometry(2.5, 2.65, 0.7, 12);
      const plinthMat = new THREE.MeshLambertMaterial({ color: '#6b675e' });
      applyStylizedShader(plinthMat, { isArch: true, heightFog: true, cacheTag: 'kitplinth' });
      const plinth = new THREE.Mesh(plinthGeo, plinthMat);
      plinth.position.set(0, 0.35, 0);
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      g.add(plinth);
      extraDisposables.push(drumGeo, drumMat, plinthGeo, plinthMat);

      const capEntry = templates.get('Roof_Tower_RoundTiles.gltf');
      if (capEntry?.root) {
        const inst = capEntry.root.clone(true);
        inst.position.set(0, drumH - 0.15, 0);
        inst.traverse((obj) => {
          if (obj.isMesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });
        g.add(inst);
      }

      addHousePlaque(g, meta, 7.6);
      houseNodes.push({ id: meta.id, x: meta.x, z: 0, h: drumH + 6.8, group: g });
    }
  }

  /**
   * Merge each of the 4 Tudor archetypes into `macro` and `detail` `THREE.InstancedMesh` batches
   * (<= 40 draw calls for ALL 111 Mondstadt buildings!), and upgrade all 3 Windmills!
   */
  function mountCityKitHouses({ cityRoot, buildings, textures }) {
    if (!cityRoot || !Array.isArray(buildings) || buildings.length === 0) return cityMetrics;

    // Clean up previous instanced mount if regenerating continent
    if (cityInstancedRoot) {
      if (cityInstancedRoot.parent) cityInstancedRoot.parent.remove(cityInstancedRoot);
      for (const d of cityDisposables) {
        if (d && typeof d.dispose === 'function') d.dispose();
      }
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

    // Prepare instanceColor-enabled material clones so roof colors vary without tinting wood/stone
    // AND preserve isolated `tintHex` (e.g. grey chimneys) without mutating shared rock/plinth materials!
    const getInstancedMaterial = (baseMat, isDetail, allowInstanceColor, tintHex = null) => {
      const m = baseMat.clone();
      const isRoof = /roundtiles/i.test(String(baseMat.name || ''));
      m.name = `${baseMat.name || 'kit'}_${isDetail ? 'det' : 'mac'}${allowInstanceColor ? '_ic' : ''}${tintHex ? `_${tintHex.slice(1)}` : ''}`;
      m.visible = true;
      m.vertexColors = false; // let Three.js native USE_INSTANCING_COLOR drive vColor safely!
      if (allowInstanceColor) {
        m.color.set('#ffffff');
      } else if (tintHex) {
        m.color.set(tintHex);
      }
      applyStylizedShader(m, {
        isArch: true,
        isKitRoof: isRoof,
        stylizedLight: true,
        heightFog: true,
        cullTier: isDetail ? 'kitDetail' : null,
        cacheTag: isDetail ? (isRoof ? 'kit_det175r' : 'kit_det175') : (isRoof ? 'kit_macr' : 'kit_mac'),
      });
      if (/glass|window/i.test(m.name)) {
        windowGlassMaterials.push(m);
      }
      cityDisposables.push(m);
      return m;
    };

    const instMatCache = new Map();
    const fetchInstMat = (baseMat, isDetail, allowInstanceColor, tintHex = null) => {
      const key = `${baseMat.uuid}|${isDetail ? 'D' : 'M'}|${allowInstanceColor ? 'C' : '0'}|${tintHex || ''}`;
      if (!instMatCache.has(key)) {
        instMatCache.set(key, getInstancedMaterial(baseMat, isDetail, allowInstanceColor, tintHex));
      }
      return instMatCache.get(key);
    };

    // Assign every one of the 111 lots in `BUILDINGS_LOCAL` to one of the 4 Tudor archetypes
    const bucketsByArch = new Map(KIT_ARCHETYPES.map((id) => [id, []]));
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      const h = detHash(i * 19.3 + 7.1);
      let archId = 'mod_cottage';
      if (b.type === 'E' || b.type === 'F') {
        archId = 'mod_workshop';
      } else if (b.type === 'FLOWER' || b.type === 'D') {
        archId = 'mod_balcony'; // wide noble/landmark lots give stairs plenty of clearance
      } else if (b.type === 'C') {
        archId = h > 0.35 ? 'mod_workshop' : 'mod_jetty';
      } else if (b.type === 'B') {
        archId = h > 0.25 ? 'mod_jetty' : 'mod_cottage';
      } else {
        // Type A: mostly cottages, sprinkle mod_balcony only on widest lots
        archId = b.w >= 10.2 && h > 0.86 ? 'mod_balcony' : 'mod_cottage';
      }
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
    const placedScaledBoxes = [];
    const dummy = new THREE.Object3D();

    for (const archId of KIT_ARCHETYPES) {
      const list = bucketsByArch.get(archId) || [];
      if (list.length === 0) continue;
      archCounts[archId] = list.length;

      const built = buildArchetypeGroup(archId, { forCity: true });
      built.group.updateMatrixWorld(true);

      // Group child geometries strictly by `(bucket, material.uuid, tintHex)`
      const mergeGroups = new Map();
      built.group.traverse((obj) => {
        if (!obj.isMesh || !obj.geometry || !obj.material) return;
        const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
        const bucket = obj.userData?.bucket === 'detail' ? 'detail' : 'macro';
        const tintHex = obj.userData?._tintHex || null;
        const matKey = `${bucket}|${mat.uuid}|${tintHex || ''}`;

        let entry = mergeGroups.get(matKey);
        if (!entry) {
          entry = { bucket, mat, tintHex, geos: [] };
          mergeGroups.set(matKey, entry);
        }
        const cloned = cloneForSafeMerge(obj.geometry, obj.matrixWorld);
        if (cloned) entry.geos.push(cloned);
      });

      // Compute balanced uniform scale so small cottages grow 1.40×–1.62×
      // and tall workshops/landmarks are capped so max/min height ratio stays cleanly in 1.0×..1.65×!
      const transforms = list.map(({ b, idx }) => {
        const yBase = getTierYByName(b.tier);
        const baseSx = (b.w || 9.0) / Math.max(4.0, built.footW);
        const baseSz = (b.d || 7.4) / Math.max(4.0, built.footD);
        let uScale = Math.min(baseSx, baseSz);

        if (archId === 'mod_cottage') {
          const rule = KIT_SCALE_RULES.mod_cottage;
          uScale = Math.max(rule.min, Math.min(rule.max, uScale * rule.mul));
        } else if (archId === 'mod_balcony') {
          const rule = KIT_SCALE_RULES.mod_balcony;
          uScale = Math.max(rule.min, Math.min(rule.max, uScale * rule.mul));
        } else if (archId === 'mod_jetty') {
          const rule = KIT_SCALE_RULES.mod_jetty;
          uScale = Math.max(rule.min, Math.min(rule.max, uScale * rule.mul));
        } else {
          const rule = (b.type === 'E' || b.type === 'F')
            ? KIT_SCALE_RULES.mod_workshop_landmark
            : KIT_SCALE_RULES.mod_workshop;
          uScale = Math.max(rule.min, Math.min(rule.max, uScale * rule.mul));
        }

        // Guard scaled footprint against main roads & existing neighbors (NEVER drop a building — only shrink gently!)
        let box = { lx: b.lx, lz: b.lz, w: built.footW * uScale, d: built.footD * uScale, rot: b.rot || 0 };
        let wasClamped = false;
        for (let attempt = 0; attempt < 4; attempt++) {
          let blocked = false;
          for (let ri = 0; ri < ROADS.length; ri++) {
            const r = ROADS[ri];
            if (distToPolylineLocal(box.lx, box.lz, r.pts) < r.width * 0.5 + Math.max(box.w, box.d) * 0.36) {
              blocked = true;
              break;
            }
          }
          if (!blocked) {
            for (let pi = 0; pi < placedScaledBoxes.length; pi++) {
              if (obbOverlap2D(box, placedScaledBoxes[pi], 0.35)) {
                blocked = true;
                break;
              }
            }
          }
          if (!blocked) break;
          wasClamped = true;
          uScale = Math.max(0.88, uScale * 0.93);
          box = { lx: b.lx, lz: b.lz, w: built.footW * uScale, d: built.footD * uScale, rot: b.rot || 0 };
        }
        if (wasClamped) clampedScaleCount++;
        placedScaledBoxes.push({
          ...box,
          archId,
          type: b.type || 'A',
          tier: b.tier || 'tier1',
          yBase,
          roofH: built.roofH * uScale,
        });

        const effH = built.roofH * uScale;
        if (effH < minHouseHeight) minHouseHeight = effH;
        if (effH > maxHouseHeight) maxHouseHeight = effH;

        dummy.position.set(b.lx, yBase, b.lz);
        dummy.rotation.set(0, b.rot || 0, 0);
        dummy.scale.setScalar(uScale);
        dummy.updateMatrix();

        // Varied roof palette on grayscale luminance tile map (~53% terracotta, ~25% honey, ~22% cool slate!)
        const rh = detHash(idx * 31.7 + 13.3);
        const isPrestige = b.type === 'D' || b.type === 'FLOWER' || Math.abs(b.lz - 140) < 42;
        let roofCol = CITY_ROOF_TINTS.terracotta;
        const slatePick = CITY_ROOF_TINTS.slatePalette[idx % CITY_ROOF_TINTS.slatePalette.length];
        if (isPrestige && rh > 0.42) roofCol = slatePick;
        else if (rh > 0.78) roofCol = slatePick;
        else if (rh > 0.53) roofCol = CITY_ROOF_TINTS.honey;

        const plasterCol = PLASTER_INSTANCE_TINTS[idx % PLASTER_INSTANCE_TINTS.length];
        return { matrix: dummy.matrix.clone(), roofCol, plasterCol };
      });

      // Build ONE InstancedMesh per `(bucket, material, tintHex)` group for this archetype
      for (const entry of mergeGroups.values()) {
        if (entry.geos.length === 0) continue;
        const merged = mergeGeometries(entry.geos, false);
        for (const g of entry.geos) g.dispose();

        if (!merged) {
          failedMergesCount++;
          continue;
        }
        normalizeGeometryAttributes(merged);
        cityDisposables.push(merged);

        const matName = String(entry.mat.name || '').toLowerCase();
        const isRoofMat = matName.includes('roundtiles');
        const isPlasterMat = matName.includes('plaster');
        const useInstanceColor = (isRoofMat || isPlasterMat) && !entry.tintHex;
        const isDetail = entry.bucket === 'detail';

        const instMat = fetchInstMat(entry.mat, isDetail, useInstanceColor, entry.tintHex);

        const im = new THREE.InstancedMesh(merged, instMat, transforms.length);
        im.name = `city_kit_${archId}_${entry.bucket}_${entry.mat.name || 'mat'}`;
        im.visible = true;
        instMat.visible = true;
        im.castShadow = !isDetail;
        im.receiveShadow = true;
        im.frustumCulled = false; // city-wide InstancedMesh spans citadel; GPU uCullDist handles detail!
        im.userData._skipBatch = true;
        im.userData.bucket = entry.bucket;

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
        const totalTrisForIM = triPerInst * transforms.length;
        if (isDetail) detailTrisTotal += totalTrisForIM;
        else macroTrisTotal += totalTrisForIM;
      }

      for (const tg of built.tempGeos) tg.dispose();
    }

    // Add 1-pass HD-2D street trees & low hedge shrubs along retaining wall feet, open corners & plaza edges
    // (reuses `createHD2DTreeBatchSystem` from src/trees.js — ZERO legacy sphere/cone trees!)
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
        if (obbOverlap2D({ lx, lz, w: radius * 2, d: radius * 2, rot: 0 }, placedScaledBoxes[i], 0.4)) return false;
      }
      return true;
    };

    // Low green hedge shrubs lining the foot of the Tier 2 retaining wall (excluding stair openings)
    for (let lx = -146; lx <= 146; lx += 7.5) {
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

    // Deterministic compact street trees & hedges tucked into open cobblestone gaps between scaled houses
    const streetSpecies = ['oak', 'oak', 'autumnGold', 'whiteBlossom'];
    let scanIdx = 0;
    for (let lz = -126; lz <= 162; lz += 18) {
      for (let lx = -146; lx <= 146; lx += 18) {
        scanIdx++;
        const jx = lx + (detHash(scanIdx * 13.7 + 1.1) - 0.5) * 6.0;
        const jz = lz + (detHash(scanIdx * 23.3 + 4.7) - 0.5) * 6.0;
        const isTier2 = pointInPolygonLocal(jx, jz, TIER2_POLYGON_LOCAL, 0);
        const yBase = isTier2 ? tier2Y : tier1Y;
        if (streetTreePlacements.length < 22 && isSpotClearForGreenery(jx, jz, 3.2)) {
          let nearExisting = false;
          for (let ti = 0; ti < streetTreePlacements.length; ti++) {
            if (Math.hypot(jx - streetTreePlacements[ti].x, jz - streetTreePlacements[ti].z) < 16.0) {
              nearExisting = true;
              break;
            }
          }
          if (!nearExisting) {
            streetTreePlacements.push({
              x: jx,
              y: yBase + 0.02,
              z: jz,
              rot: detHash(scanIdx * 7.9) * Math.PI * 2,
              scale: 0.78 + detHash(scanIdx * 17.3) * 0.24,
              species: streetSpecies[streetTreePlacements.length % streetSpecies.length],
            });
            // Pair each corner tree with 1–2 low hugging hedges
            streetShrubPlacements.push({
              x: jx + 1.8,
              y: yBase + 0.02,
              z: jz + 1.2,
              scale: 0.85,
              rot: scanIdx * 0.9,
              variant: 'shrubGreen',
            });
            if (scanIdx % 2 === 0) {
              streetShrubPlacements.push({
                x: jx - 1.5,
                y: yBase + 0.02,
                z: jz + 1.5,
                scale: 0.72,
                rot: scanIdx * 1.6,
                variant: 'shrubWhite',
              });
            }
            continue;
          }
        }
        if (streetShrubPlacements.length < 96 && isSpotClearForGreenery(jx, jz, 1.3)) {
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

    // Upgrade all 3 Windmills right inside `cityRoot` using `Roof_Tower_RoundTiles.gltf`!
    const roofCapTemplate = templates.get('Roof_Tower_RoundTiles.gltf');
    const wmRes = upgradeWindmillsWithKitCap(cityRoot, roofCapTemplate, textures);
    if (wmRes.windowGlassMat) windowGlassMaterials.push(wmRes.windowGlassMat);
    if (wmRes.disposables) cityDisposables.push(...wmRes.disposables);

    const heightRatio = minHouseHeight > 0 && minHouseHeight < Infinity
      ? round2(maxHouseHeight / minHouseHeight)
      : 1.0;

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
      buildError: '',
      streetGreeneryDrawCalls: streetGreeneryDC,
      streetGreeneryCount: streetTreePlacements.length + streetShrubPlacements.length,
      streetTreeCount: streetTreePlacements.length,
      streetShrubCount: streetShrubPlacements.length,
      houseHeightRatio: heightRatio,
      macroTriangles: macroTrisTotal,
      detailTriangles: detailTrisTotal,
      houseTotalTriangles: macroTrisTotal, // panoramic overview renders macro bucket (detail GPU-culled > 175m!)
      failedMergesCount,
      windmillCapReplaced: wmRes.windmillCapReplaced,
      windmillReplacedCount: wmRes.replacedCount,
      topHeavyPartsCulledOrSwapped:
        'Door_2_Flat(6032)->Door_1_Round(470,detail@175m); Corner_Exterior_Brick(3102)->Box12; Roof_RoundTiles(2520/3796)->detail@175m+macroProxy+2triOpenings',
    };

    lastPlacedScaledBoxes = placedScaledBoxes;
    if (typeof console !== 'undefined') {
      console.log(
        `[CITY_BUILD_OK] placedHouseCount=${cityMetrics.placedHouseCount} archCounts=${JSON.stringify(archCounts)} clamped=${clampedScaleCount} nanMatrices=${nanMatrixCount} instancedMeshes=${instancedMeshCount} streetGreenery=${cityMetrics.streetGreeneryCount} windmillCapReplaced=${cityMetrics.windmillCapReplaced}`
      );
    }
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
   * Sync nighttime window glow (`MI_WindowGlass` ONLY — frames stay dark wood!).
   */
  function syncTimeOfDay(presetId) {
    const isNight = presetId === 'night';
    const isGolden = presetId === 'golden' || presetId === 'sunset';
    for (let i = 0; i < windowGlassMaterials.length; i++) {
      const m = windowGlassMaterials[i];
      if (!m || !m.emissive) continue;
      if (isNight) {
        m.color.set('#334b63');
        m.emissive.set('#ffc15a');
        m.emissiveIntensity = 1.85;
      } else if (isGolden) {
        m.color.set('#2b455e');
        m.emissive.set('#ffbe55');
        m.emissiveIntensity = 0.92;
      } else {
        m.color.set('#263f57');
        m.emissive.set('#000000');
        m.emissiveIntensity = 0.0;
      }
    }
  }

  /**
   * Hide any distant/scattered chunk grass or trees blocking the front view corridor of `?showroom=1`.
   */
  function clearShowroomForegroundObstacles(targetScene) {
    if (!targetScene) return 0;
    let cleared = 0;
    const camPose = getCameraPose(-1);
    const camPos = camPose.cam;
    const center = new THREE.Vector3(worldAnchor.x, baseGroundY, worldAnchor.z);
    const tmpM = new THREE.Matrix4();
    const tmpP = new THREE.Vector3();
    const tmpZero = new THREE.Matrix4().makeScale(0, 0, 0);

    targetScene.traverse((obj) => {
      if (!obj || !obj.isInstancedMesh) return;
      if (/city_kit_|kit_tudor/i.test(obj.name || '')) return;
      if (!/grass|flower|tree|bush|shrub|flora|foliage|near_grass/i.test(obj.name || '')) return;
      let dirty = false;
      for (let i = 0; i < obj.count; i++) {
        obj.getMatrixAt(i, tmpM);
        tmpP.setFromMatrixPosition(tmpM);
        const distCenter = tmpP.distanceTo(center);
        const distCam = tmpP.distanceTo(camPos);
        if (distCenter < 38 || distCam < 16) {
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

          if (maxFinalTex === 0) {
            root.traverse((obj) => {
              if (!obj.isMesh) return;
              const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
              for (const m of mats) {
                const dims = getImageDimensions(m?.map?.image);
                const px = Math.max(dims.w, dims.h);
                if (px > maxFinalTex) maxFinalTex = px;
              }
            });
          }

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
          if (onProgress) {
            onProgress({
              loaded: loadedCount,
              total: KIT_CORE_34_FILES.length,
              failed: failedLoads.length,
            });
          }
        }
      });

      const orderMap = new Map(KIT_CORE_34_FILES.map((n, i) => [n, i]));
      auditRows.sort((a, b) => (orderMap.get(a.fileName) ?? 999) - (orderMap.get(b.fileName) ?? 999));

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
    const localTarget = new THREE.Vector3(0, 3.8, 0.5);
    const localCam = new THREE.Vector3(11.5, 9.5, 29.5);

    if (houseIndex >= 0 && houseIndex < houseNodes.length) {
      const h = houseNodes[houseIndex];
      localTarget.set(h.x, h.h * 0.45, h.z);
      localCam.set(h.x + 11.5, Math.max(5.5, h.h * 0.62), h.z + 13.8);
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
      houses: SHOWROOM_HOUSES_META.map((h) => h.id),
      anchor: { ...worldAnchor, y: round2(baseGroundY) },
      cityMetrics: { ...cityMetrics },
    };
  }

  function runKitMeasureAudit() {
    const compact = auditRows.map((r) => ({
      name: r.name,
      w: r.w,
      h: r.h,
      d: r.d,
      minY: r.minY,
      minZ: r.minZ,
      maxZ: r.maxZ,
      tris: r.tris,
      texMaxPx: r.texMaxPx,
      status: r.status,
    }));
    if (typeof console !== 'undefined' && typeof console.table === 'function') {
      console.table(compact);
    }
    if (typeof window !== 'undefined') {
      window.__kitMeasureAudit = {
        rows: compact,
        failedLoads: failedLoads.slice(),
        shaderCompileErrors: checkRendererProgramErrors(renderer),
      };
    }
    return compact;
  }

  function dispose() {
    clearShowroomChildren();
    if (cityInstancedRoot) {
      if (cityInstancedRoot.parent) cityInstancedRoot.parent.remove(cityInstancedRoot);
      for (const d of cityDisposables) {
        if (d && typeof d.dispose === 'function') d.dispose();
      }
      cityDisposables.length = 0;
      cityInstancedRoot = null;
    }
    for (const g of ownedGeometries) {
      if (g && typeof g.dispose === 'function') g.dispose();
    }
    ownedGeometries.clear();
    for (const m of materialCache.values()) {
      if (m && typeof m.dispose === 'function') m.dispose();
    }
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
    dispose,
  };
}
