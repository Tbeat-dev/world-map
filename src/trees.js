import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createSeededRng } from './layout.js';
import {
  SEA_LEVEL,
  getBiomeAt,
  getMainRiverCenterX,
  getPathDistance,
  getRiverInfo,
  getTerrainHeight,
  getTerrainNormal,
  getTerrainSeed,
  getWestRiverCenterZ,
  fbm2D,
} from './terrain.js';
import {
  VILLAGES,
  WINDRISE_TREE,
  getCobbleRoadDistance,
  getLakeDepthMask,
  isInsideCityOrVillage,
  isInsideCityWallPolygon,
} from './settlements.js';
import { WORLD_POIS } from './worldData.js';
import { WORLD_SIZE, WORLD_HALF } from './worldConfig.js';
import { GLOBAL_SHADER_UNIFORMS, applyStylizedShader } from './shaders.js';

/**
 * Deterministic hash in [0, 1) using integer mixing (no Math.random()).
 */
function seededHash(i) {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

/**
 * Normalize a BufferGeometry into non-indexed form with matching position, normal, uv, and vertex color.
 * Guarantees mergeGeometries() always succeeds cleanly.
 */
function normalizeWoodGeo(geo, colorHex = 0xffffff, baseY = null, mossStrength = 0.0) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  const count = g.attributes.position.count;
  if (!g.attributes.uv) {
    const uvs = new Float32Array(count * 2);
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }
  const c = new THREE.Color(colorHex);
  const moss = new THREE.Color('#6c8d58');
  const tmp = new THREE.Color();
  const colors = new Float32Array(count * 3);
  const posAttr = g.attributes.position;
  for (let i = 0; i < count; i++) {
    if (mossStrength > 0 && baseY !== null) {
      const hAbove = posAttr.getY(i) - baseY;
      const mt = Math.max(0, Math.min(1, 1 - (hAbove + 0.15) / 1.4)) * mossStrength;
      tmp.copy(c).lerp(moss, mt * mt);
    } else {
      tmp.copy(c);
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.dispose();
  return g;
}

/**
 * Create a curved low-poly tapered limb/trunk tube with radial segments.
 * Anchored in local space; vertex color softly tints mossy green only near root base.
 */
function buildTaperedBranch(points, radii, radialSegs = 6, vScale = 0.55, baseY = 0, tintHex = '#ffffff') {
  const rings = points.length;
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  const up = new THREE.Vector3(0, 1, 0);
  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const pVec = new THREE.Vector3();
  const woodCol = new THREE.Color(tintHex);
  const mossCol = new THREE.Color('#7ca367');
  const tmpCol = new THREE.Color();

  let accumLen = 0;

  for (let i = 0; i < rings; i++) {
    const p = points[i];
    if (i > 0) accumLen += p.distanceTo(points[i - 1]);

    if (i === 0) tangent.subVectors(points[1], points[0]).normalize();
    else if (i === rings - 1) tangent.subVectors(points[rings - 1], points[rings - 2]).normalize();
    else tangent.subVectors(points[i + 1], points[i - 1]).normalize();

    const ref = Math.abs(tangent.dot(up)) > 0.92 ? new THREE.Vector3(1, 0, 0) : up;
    side.crossVectors(tangent, ref).normalize();
    forward.crossVectors(side, tangent).normalize();

    const rad = radii[i];
    for (let s = 0; s <= radialSegs; s++) {
      const theta = (s / radialSegs) * Math.PI * 2;
      const cs = Math.cos(theta);
      const sn = Math.sin(theta);

      pVec
        .copy(p)
        .addScaledVector(side, cs * rad)
        .addScaledVector(forward, sn * rad);

      positions.push(pVec.x, pVec.y, pVec.z);
      uvs.push(s / radialSegs, accumLen * vScale);

      const hAboveGround = pVec.y - baseY;
      const mossT = Math.max(0, Math.min(1, 1 - (hAboveGround + 0.1) / 1.25));
      tmpCol.copy(woodCol).lerp(mossCol, mossT * mossT * 0.72);
      colors.push(tmpCol.r, tmpCol.g, tmpCol.b);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < rings - 1; i++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = i * stride + s;
      const b = a + 1;
      const c = (i + 1) * stride + s;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// ============================================================================
// BASE TREE TELEMETRY (tracks the 7 types driven through chunkManager.js)
// ============================================================================
const _baseTelemetry = {
  seed: 0,
  counts: {
    oak: 0,
    midBanyan: 0,
    blossom: 0,
    autumnGold: 0,
    autumnRed: 0,
    pine: 0,
    pineSnow: 0,
    landmark: 0,
  },
  steepCount: 0,
  blossomAnchors: [],
  positions: [], // spatial exclusion check so new flora avoids overlapping base trunks
};

function resetBaseTelemetry(seed) {
  _baseTelemetry.seed = seed;
  _baseTelemetry.counts = {
    oak: 0,
    midBanyan: 0,
    blossom: 0,
    autumnGold: 0,
    autumnRed: 0,
    pine: 0,
    pineSnow: 0,
    landmark: 0,
  };
  _baseTelemetry.steepCount = 0;
  _baseTelemetry.blossomAnchors = [];
  _baseTelemetry.positions = [];
}

function recordBaseTree(tree) {
  if (!tree || !tree.type) return;
  const k = tree.type;
  if (Object.prototype.hasOwnProperty.call(_baseTelemetry.counts, k)) {
    _baseTelemetry.counts[k]++;
  }
  if (k === 'landmark') return;
  const n = new THREE.Vector3();
  getTerrainNormal(tree.x, tree.z, n, _baseTelemetry.seed || getTerrainSeed());
  if (n.y < 0.84) _baseTelemetry.steepCount++;
  _baseTelemetry.positions.push(tree.x, tree.z);
  if (k === 'blossom' && _baseTelemetry.blossomAnchors.length < 70) {
    _baseTelemetry.blossomAnchors.push({ x: tree.x, y: tree.y + 7.2 * (tree.scale || 1.5), z: tree.z, r: 5.2 * (tree.scale || 1.5) });
  }
}

// Active mounted 24-species flora hook per oak material
let _activeFloraSystem = null;
let _lastFloraAudit = null;

export function getFloraAudit() {
  return _lastFloraAudit;
}

// ============================================================================
// PROCEDURAL CANVAS 2D PIXEL ART TEXTURES (100% ZERO EXTERNAL ASSETS)
// ============================================================================
function makePixelCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  return { canvas: c, ctx };
}

function finalizePixelTexture(canvas, srgb = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Neutral luminance scalloped pixel leaf cluster card (used with 3-stop cel tinting shader).
 */
function createBroadleafCardTex() {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  ctx.clearRect(0, 0, 32, 32);
  const blobs = [
    [16, 16, 9], [10, 14, 7], [22, 14, 7], [11, 21, 6.5], [21, 21, 6.5],
    [16, 9, 6.8], [7, 18, 5.2], [25, 18, 5.2], [16, 23, 5.8],
  ];
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      let dMin = 99;
      for (const [bx, by, br] of blobs) {
        const d = Math.hypot(x - bx, y - by) / br;
        if (d < dMin) dMin = d;
      }
      const n = seededHash(x * 73 + y * 139 + 19);
      if (dMin < 0.94 + (n - 0.5) * 0.22) {
        const topBias = 1.0 - y / 32;
        const val = topBias * 0.55 + (1.0 - dMin) * 0.35 + (n - 0.5) * 0.22;
        const lum = val > 0.68 ? 236 : val > 0.44 ? 172 : 112;
        ctx.fillStyle = `rgb(${lum},${lum},${lum})`;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  return finalizePixelTexture(canvas, false);
}

/**
 * Green broadleaf card densely speckled with cream-white blossoms (#f6f7ec) for Cây Hoa Trắng.
 */
function createWhiteFlowerLeafTex() {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  ctx.clearRect(0, 0, 32, 32);
  const blobs = [
    [16, 16, 9], [10, 14, 7], [22, 14, 7], [11, 21, 6.5], [21, 21, 6.5],
    [16, 9, 6.8], [7, 18, 5.2], [25, 18, 5.2], [16, 23, 5.8],
  ];
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      let dMin = 99;
      for (const [bx, by, br] of blobs) {
        const d = Math.hypot(x - bx, y - by) / br;
        if (d < dMin) dMin = d;
      }
      const n = seededHash(x * 91 + y * 157 + 7);
      if (dMin < 0.94 + (n - 0.5) * 0.22) {
        const topBias = 1.0 - y / 32;
        const v = topBias * 0.52 + (1.0 - dMin) * 0.32 + n * 0.22;
        if (n > 0.72 && v > 0.38) {
          ctx.fillStyle = n > 0.85 ? '#f6f7ec' : '#dde8cf';
        } else {
          ctx.fillStyle = v > 0.65 ? '#7bc456' : v > 0.42 ? '#458f44' : '#265c36';
        }
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  return finalizePixelTexture(canvas, true);
}

/**
 * Long serrated arched Coconut Palm frond (64x128 pixel art, alphaTest 0.5).
 */
function createPalmFrondTex() {
  const { canvas, ctx } = makePixelCanvas(32, 64);
  ctx.clearRect(0, 0, 32, 64);
  // Central stem
  for (let y = 2; y < 63; y++) {
    ctx.fillStyle = y < 22 ? '#6ca842' : '#4a8532';
    ctx.fillRect(15, y, 2, 1);
  }
  // Serrated palm leaflets tapering cleanly to tip
  for (let y = 3; y < 60; y += 3) {
    const t = y / 62;
    const span = Math.sin(t * Math.PI * 0.92 + 0.15) * 14.5;
    const droop = Math.round(t * 2.5);
    for (let dx = 1; dx <= span; dx++) {
      const ly = y + Math.floor((dx / Math.max(1, span)) * droop);
      if (ly >= 64) continue;
      const shade = dx < span * 0.35 ? '#35702d' : dx < span * 0.75 ? '#55a241' : '#85cc54';
      ctx.fillStyle = shade;
      ctx.fillRect(15 - dx, ly, 1, 1);
      ctx.fillRect(16 + dx, ly, 1, 1);
      if (dx < span * 0.85 && ly + 1 < 64) {
        ctx.fillStyle = dx < span * 0.45 ? '#285925' : '#438936';
        ctx.fillRect(15 - dx, ly + 1, 1, 1);
        ctx.fillRect(16 + dx, ly + 1, 1, 1);
      }
    }
  }
  return finalizePixelTexture(canvas, true);
}

/**
 * Broad tropical Banana leaf blade with glossy central midrib and wind-torn notches.
 */
function createBananaLeafTex() {
  const { canvas, ctx } = makePixelCanvas(32, 64);
  ctx.clearRect(0, 0, 32, 64);
  const notches = new Set([14, 15, 29, 30, 44, 45]);
  for (let y = 2; y < 62; y++) {
    const t = y / 62;
    const halfW = Math.round(Math.sin(t * Math.PI) * 12.5 + 1.5);
    for (let dx = -halfW; dx <= halfW; dx++) {
      const isLeftNotch = dx < -4 && notches.has(y) && t > 0.18 && t < 0.88;
      const isRightNotch = dx > 5 && notches.has(y + 5) && t > 0.18 && t < 0.88;
      if (isLeftNotch || isRightNotch) continue;
      const adx = Math.abs(dx);
      if (adx === 0) {
        ctx.fillStyle = '#c5e872';
      } else if ((y + adx) % 4 === 0 && adx > 2) {
        ctx.fillStyle = '#478f2c';
      } else {
        ctx.fillStyle = adx < 5 ? '#72c242' : adx < 9 ? '#56a635' : '#3a7d28';
      }
      ctx.fillRect(16 + dx, y, 1, 1);
    }
  }
  return finalizePixelTexture(canvas, true);
}

/**
 * Weeping Willow hanging vine curtain (alphaTest 0.5, slender swaying leaf strands).
 */
function createWillowCurtainTex() {
  const { canvas, ctx } = makePixelCanvas(32, 64);
  ctx.clearRect(0, 0, 32, 64);
  const strands = [2, 6, 9, 13, 16, 20, 23, 27, 30];
  strands.forEach((sx, idx) => {
    const len = 36 + Math.floor(seededHash(idx * 31 + 17) * 26);
    for (let y = 0; y < len; y++) {
      const sway = Math.round(Math.sin(y * 0.11 + idx * 1.4) * 1.1);
      const px = Math.max(0, Math.min(31, sx + sway));
      ctx.fillStyle = y < 14 ? '#356b34' : y < 38 ? '#589e47' : '#96cf63';
      ctx.fillRect(px, y, 1, 1);
      if (y % 3 === (idx % 3)) {
        const side = y % 2 === 0 ? -1 : 1;
        const lx = Math.max(0, Math.min(31, px + side));
        ctx.fillStyle = y < 22 ? '#47853b' : y < 44 ? '#72b851' : '#b2df76';
        ctx.fillRect(lx, y, 1, 2);
      }
    }
  });
  return finalizePixelTexture(canvas, true);
}

/**
 * Wisteria cascading purple/lavender/white flower racemes (alphaTest 0.5).
 */
function createWisteriaRibbonTex() {
  const { canvas, ctx } = makePixelCanvas(32, 64);
  ctx.clearRect(0, 0, 32, 64);
  const chains = [
    { x: 4, len: 42 }, { x: 10, len: 56 }, { x: 16, len: 61 }, { x: 22, len: 50 }, { x: 28, len: 39 },
  ];
  chains.forEach((ch, idx) => {
    for (let y = 0; y < ch.len; y++) {
      const t = y / ch.len;
      const w = Math.max(1, Math.round((1.0 - t * 0.72) * 3.0));
      for (let dx = -w; dx <= w; dx++) {
        const n = seededHash(ch.x * 19 + y * 37 + dx * 11 + idx);
        if (Math.abs(dx) === w && n < 0.35) continue;
        if (t < 0.14) ctx.fillStyle = n > 0.5 ? '#58308f' : '#3d7c3f';
        else if (t < 0.48) ctx.fillStyle = n > 0.45 ? '#8e5ad4' : '#7040b3';
        else if (t < 0.78) ctx.fillStyle = n > 0.45 ? '#c69df7' : '#ab7ee8';
        else ctx.fillStyle = n > 0.35 ? '#f5eeff' : '#d9c2fa';
        const px = Math.max(0, Math.min(31, ch.x + dx));
        ctx.fillRect(px, y, 1, 1);
      }
    }
  });
  return finalizePixelTexture(canvas, true);
}

/**
 * Pointed fanned Bamboo leaf tuft spray (alphaTest 0.5).
 */
function createBambooLeafTex() {
  const { canvas, ctx } = makePixelCanvas(32, 32);
  ctx.clearRect(0, 0, 32, 32);
  const leaves = [
    { x0: 16, y0: 27, ang: -0.95, len: 18 },
    { x0: 16, y0: 27, ang: -0.52, len: 21 },
    { x0: 16, y0: 27, ang: -0.14, len: 22 },
    { x0: 16, y0: 27, ang: 0.25, len: 21 },
    { x0: 16, y0: 27, ang: 0.68, len: 19 },
    { x0: 16, y0: 27, ang: 1.05, len: 16 },
    { x0: 16, y0: 20, ang: -0.78, len: 13 },
    { x0: 16, y0: 20, ang: 0.72, len: 13 },
  ];
  leaves.forEach((lf, idx) => {
    for (let s = 0; s < lf.len; s++) {
      const t = s / lf.len;
      const x = Math.round(lf.x0 + Math.sin(lf.ang) * s);
      const y = Math.round(lf.y0 - Math.cos(lf.ang) * s);
      if (x < 0 || x >= 32 || y < 0 || y >= 32) continue;
      const thick = t > 0.15 && t < 0.65 ? 2 : 1;
      ctx.fillStyle = t < 0.35 ? '#2f7233' : t < 0.72 ? '#59ad49' : '#8ed663';
      ctx.fillRect(x, y, thick, 1);
      if (idx % 2 === 0 && thick === 2 && y + 1 < 32) {
        ctx.fillStyle = '#3d8a3c';
        ctx.fillRect(x, y + 1, 1, 1);
      }
    }
  });
  return finalizePixelTexture(canvas, true);
}

/**
 * SINGLE 512x512 (4x2 grid of 128x128 tiles, painted on crisp 32x32 logical pixels x4)
 * Sprite Atlas for ALL 7 Group C species:
 *   0 (0,0): Hoa Hồng (Rose)        1 (1,0): Hướng Dương (Sunflower)
 *   2 (2,0): Hoa Cúc (Daisy)        3 (3,0): Cẩm Tú Cầu (Hydrangea)
 *   4 (0,1): Cỏ Lau (Reed)          5 (1,1): Bụi Hoa Dại (Wildflower)
 *   6 (2,1): Bụi Cỏ Xanh (Grass)
 */
function createGroupCSpriteAtlas() {
  const { canvas, ctx } = makePixelCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);

  const px = (tileCol, tileRow, x, y, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(tileCol * 128 + x * 4, tileRow * 128 + y * 4, w * 4, h * 4);
  };

  // Helper: leafy rounded shrub base
  const drawBushBase = (c, r, dark, mid, light, startY = 14, endY = 30) => {
    for (let y = startY; y <= endY; y++) {
      for (let x = 2; x <= 29; x++) {
        const dx = (x - 15.5) / 13.0;
        const dy = (y - (startY + endY) * 0.52) / ((endY - startY) * 0.54);
        const d = Math.hypot(dx, dy);
        const n = seededHash(c * 313 + r * 521 + x * 17 + y * 43);
        if (d < 0.92 + (n - 0.5) * 0.28) {
          const top = 1 - (y - startY) / Math.max(1, endY - startY);
          const col = top + (n - 0.5) * 0.35 > 0.62 ? light : top + (n - 0.5) * 0.25 > 0.30 ? mid : dark;
          px(c, r, x, y, 1, 1, col);
        }
      }
    }
  };

  // Slot 0 (0,0): Cây Hoa Hồng (Rose bush)
  px(0, 0, 14, 24, 2, 7, '#5a3a25');
  px(0, 0, 17, 25, 1, 6, '#4a2e1d');
  drawBushBase(0, 0, '#1f542d', '#337d3d', '#58ad4c', 12, 29);
  const roses = [[8, 17, '#e0284c'], [15, 14, '#ff6e96'], [22, 18, '#d92242'], [11, 23, '#ff98b7'], [19, 22, '#f2436c'], [14, 20, '#ff80a8'], [24, 15, '#ff7ba0'], [7, 22, '#c91c3a']];
  for (const [rx, ry, col] of roses) {
    px(0, 0, rx - 1, ry, 3, 2, col);
    px(0, 0, rx, ry - 1, 1, 3, col);
    px(0, 0, rx, ry, 1, 1, '#ffd4e3');
  }

  // Slot 1 (1,0): Hoa Hướng Dương (Sunflower clump)
  const sfHeads = [{ x: 8, y: 12, r: 4 }, { x: 16, y: 7, r: 5 }, { x: 24, y: 13, r: 4 }];
  for (const h of sfHeads) {
    px(1, 0, h.x, h.y + h.r - 1, 2, 31 - (h.y + h.r), '#3b7d31');
    px(1, 0, h.x + 1, h.y + h.r + 3, 1, 24 - h.y, '#64b043');
    // Broad leaves on stem
    px(1, 0, h.x - 3, h.y + 10, 4, 2, '#49993a');
    px(1, 0, h.x + 1, h.y + 13, 4, 2, '#5fb545');
    // Golden petals
    for (let dy = -h.r; dy <= h.r; dy++) {
      for (let dx = -h.r; dx <= h.r; dx++) {
        const d = Math.hypot(dx, dy);
        if (d <= h.r + 0.3 && d >= h.r * 0.42) {
          px(1, 0, h.x + dx, h.y + dy, 1, 1, (dx + dy) % 2 === 0 ? '#ffd83d' : '#f2aa1b');
        } else if (d < h.r * 0.48) {
          px(1, 0, h.x + dx, h.y + dy, 1, 1, d < h.r * 0.2 ? '#613c1d' : '#3d2413');
        }
      }
    }
  }
  drawBushBase(1, 0, '#275c2a', '#3f8a36', '#69b848', 25, 31);

  // Slot 2 (2,0): Hoa Cúc (Daisy low white & yellow tuft)
  drawBushBase(2, 0, '#24572c', '#3d8739', '#67b54c', 17, 30);
  const daisies = [[7, 22], [11, 19], [16, 21], [21, 18], [25, 22], [13, 25], [19, 25], [9, 26], [23, 26], [16, 16]];
  for (const [dx, dy] of daisies) {
    px(2, 0, dx - 1, dy, 3, 1, '#f6f7ec');
    px(2, 0, dx, dy - 1, 1, 3, '#f6f7ec');
    px(2, 0, dx, dy, 1, 1, '#ffd43b');
  }

  // Slot 3 (3,0): Cây Cẩm Tú Cầu (Hydrangea round blue-lavender balls)
  drawBushBase(3, 0, '#1c4d2d', '#31753b', '#52a34c', 14, 30);
  const balls = [
    { x: 10, y: 15, r: 4, c1: '#537de8', c2: '#89a7f5', c3: '#cfe0ff' },
    { x: 21, y: 15, r: 4, c1: '#7c6de0', c2: '#a896f2', c3: '#e1d6ff' },
    { x: 16, y: 11, r: 4.5, c1: '#5c8bf2', c2: '#9cb5fa', c3: '#e3ecff' },
    { x: 13, y: 21, r: 3.5, c1: '#6e7ee6', c2: '#a2aef5', c3: '#dce2ff' },
    { x: 22, y: 22, r: 3.2, c1: '#5580e0', c2: '#8faef2', c3: '#d1e1ff' },
  ];
  for (const b of balls) {
    for (let dy = -b.r; dy <= b.r; dy++) {
      for (let dx = -b.r; dx <= b.r; dx++) {
        const d = Math.hypot(dx, dy);
        if (d <= b.r) {
          const n = seededHash(Math.round((b.x + dx) * 19 + (b.y + dy) * 31));
          const col = dy < -1 && n > 0.35 ? b.c3 : n > 0.45 ? b.c2 : b.c1;
          px(3, 0, b.x + Math.round(dx), b.y + Math.round(dy), 1, 1, col);
        }
      }
    }
  }

  // Slot 4 (0,1): Cỏ Lau (Tall arching reeds + fluffy white-cream plumes)
  const blades = [6, 9, 12, 15, 18, 21, 24, 27];
  blades.forEach((bx, i) => {
    const h = 18 + (i % 3) * 4;
    const bend = (i % 2 === 0 ? 1 : -0.5) * 0.14;
    for (let y = 31; y >= 31 - h; y--) {
      const t = (31 - y) / h;
      const sx = Math.round(bx + bend * (31 - y) * t * 1.9);
      if (sx < 0 || sx > 31) continue;
      px(0, 1, sx, y, 1, 1, t < 0.45 ? '#3b7336' : t < 0.8 ? '#669e49' : '#96c263');
    }
  });
  const plumes = [[10, 8], [16, 4], [22, 6], [27, 10]];
  for (const [px0, py0] of plumes) {
    // Stem
    for (let y = py0 + 6; y <= 31; y++) {
      const sx = Math.round(px0 - (y - py0) * 0.08);
      px(0, 1, sx, y, 1, 1, '#588a42');
    }
    // Fluffy feathered plume
    for (let dy = 0; dy < 8; dy++) {
      const w = dy === 0 || dy === 7 ? 1 : dy >= 2 && dy <= 5 ? 3 : 2;
      px(0, 1, px0 - Math.floor(w / 2) + (dy < 3 ? 1 : 0), py0 + dy, w, 1, dy < 3 ? '#fffcf0' : '#ebe4cc');
    }
  }

  // Slot 5 (1,1): Bụi Hoa Dại (Wildflower bush pink/orange/yellow)
  drawBushBase(1, 1, '#26592d', '#408c3a', '#6ebf4e', 14, 30);
  const wfs = [
    [7, 19, '#ff6e9c'], [12, 16, '#ffe047'], [18, 15, '#ff9436'], [24, 19, '#ff6e9c'],
    [10, 23, '#ff9436'], [16, 22, '#ffe047'], [22, 23, '#ff9436'], [14, 26, '#ff6e9c'],
    [20, 26, '#ffe047'], [8, 25, '#ffe047'], [25, 24, '#ff6e9c'],
  ];
  for (const [wx, wy, col] of wfs) {
    px(1, 1, wx, wy, 2, 2, col);
    px(1, 1, wx, wy, 1, 1, '#fff6cc');
  }

  // Slot 6 (2,1): Bụi Cỏ Xanh (Bright green bush dotted with pale blue flowers)
  drawBushBase(2, 1, '#2b6e34', '#49a344', '#82d457', 16, 31);
  // Crisp grass spire tips on top
  for (let x = 5; x <= 26; x += 3) {
    px(2, 1, x, 13 + (x % 2), 1, 4, '#8de060');
  }
  const blues = [[9, 21], [14, 19], [19, 21], [23, 24], [11, 25], [17, 25], [22, 18]];
  for (const [bx, by] of blues) {
    px(2, 1, bx, by, 2, 1, '#99d6ff');
    px(2, 1, bx, by + 1, 1, 1, '#e8f7ff');
  }

  return finalizePixelTexture(canvas, true);
}

// ============================================================================
// CUSTOM FOLIAGE SHADER (3-STOP CEL + SPHERICAL NORMALS + WIND)
// ============================================================================
export function createFoliageMaterial(map, variant = 'oak') {
  const isPine = variant === 'pine' || variant === 'pineSnow';
  const isLandmark = variant === 'landmark';
  const isSnow = variant === 'pineSnow';
  const isAutumnGold = variant === 'autumnGold';
  const isAutumnRed = variant === 'autumnRed';
  const isMidBanyan = variant === 'midBanyan';
  const isBlossom = variant === 'blossom';
  const isJacaranda = variant === 'jacaranda';
  const isApple = variant === 'appleTree';
  const isOrange = variant === 'orangeTree';
  const isPear = variant === 'pearTree';
  const isBonsai = variant === 'bonsaiPine';
  const isWillow = variant === 'willow';
  const isWisteria = variant === 'wisteria';
  const isWhiteBlossom = variant === 'whiteBlossom';

  // Reset telemetry when chunkManager starts building a fresh continent's foliage materials
  if (variant === 'oak') {
    if (_activeFloraSystem) {
      _activeFloraSystem.dispose();
      _activeFloraSystem = null;
    }
    resetBaseTelemetry(getTerrainSeed());
  }

  const shade = isSnow
    ? '#1f4448'
    : isPine
      ? '#163029'
      : isAutumnRed
        ? '#3c161b'
        : isAutumnGold
          ? '#4a2d1b'
          : isBlossom
            ? '#6c3c55'
            : isJacaranda
              ? '#2f244f'
              : isMidBanyan
                ? '#1b3626'
                : isBonsai
                  ? '#153328'
                  : isWillow
                    ? '#234a31'
                    : isWisteria
                      ? '#2f244f'
                      : isApple
                        ? '#1f3b26'
                        : isOrange
                          ? '#1d3826'
                          : isPear
                            ? '#294729'
                            : isLandmark
                              ? '#1e422e'
                              : '#1b3626';

  const mid = isSnow
    ? '#35665c'
    : isPine
      ? '#2c5c3f'
      : isAutumnRed
        ? '#9c2828'
        : isAutumnGold
          ? '#a87624'
          : isBlossom
            ? '#d984a8'
            : isJacaranda
              ? '#7b59b5'
              : isMidBanyan
                ? '#346936'
                : isBonsai
                  ? '#26573c'
                  : isWillow
                    ? '#437841'
                    : isWisteria
                      ? '#7b59b5'
                      : isApple
                        ? '#3e7337'
                        : isOrange
                          ? '#336b38'
                          : isPear
                            ? '#53823b'
                            : isLandmark
                              ? '#588c38'
                              : '#3c7138';

  const sun = isSnow
    ? '#cedee8'
    : isPine
      ? '#5f8c4f'
      : isAutumnRed
        ? '#d95342'
        : isAutumnGold
          ? '#f2c94c'
          : isBlossom
            ? '#ffe0ec'
            : isJacaranda
              ? '#c8aef2'
              : isMidBanyan
                ? '#7aa84d'
                : isBonsai
                  ? '#528558'
                  : isWillow
                    ? '#84b058'
                    : isWisteria
                      ? '#c8aef2'
                      : isApple
                        ? '#7eab4e'
                        : isOrange
                          ? '#66a14f'
                          : isPear
                            ? '#94bd56'
                            : isLandmark
                              ? '#c8cc54'
                              : '#88b552';

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uTime: { value: 0 },
      uWindStrength: { value: 1.0 },
      uSunDir: { value: new THREE.Vector3(0.55, 0.68, 0.48).normalize() },
      uSunColor: { value: new THREE.Color('#fff2d2') },
      uSunIntensity: { value: 2.35 },
      uHemiSky: { value: new THREE.Color('#a4d4ff') },
      uHemiGround: { value: new THREE.Color('#446e48') },
      uHemiIntensity: { value: 1.45 },
      uFogColor: { value: new THREE.Color('#cde6f0') },
      uFogDensity: { value: 0.0031 },
      uShadeTint: { value: new THREE.Color(shade) },
      uMidTint: { value: new THREE.Color(mid) },
      uSunTint: { value: new THREE.Color(sun) },
      uIsPine: { value: isPine ? 1.0 : 0.0 },
      uPreserveBright: { value: isSnow || isLandmark || isBlossom || isWhiteBlossom ? 1.0 : 0.0 },
      uUseTexColor: { value: isWhiteBlossom ? 1.0 : 0.0 },
      uFocusCenter: { value: new THREE.Vector3(0, 0, 0) },
      uCullDist: { value: 1200.0 },
      uFadeBand: { value: 48.0 },
      uWindDir: GLOBAL_SHADER_UNIFORMS.uWindDir,
      uMidRadius: GLOBAL_SHADER_UNIFORMS.uMidRadius,
      uStylizedEnabled: GLOBAL_SHADER_UNIFORMS.uStylizedEnabled,
    },
    vertexShader: /* glsl */ `
      attribute vec3 aCanopyCenter;
      attribute vec3 aCrownInfo;
      attribute vec3 aLeafTint;

      uniform float uTime;
      uniform float uWindStrength;
      uniform vec2 uWindDir;
      uniform vec3 uSunDir;
      uniform vec3 uFocusCenter;
      uniform float uCullDist;
      uniform float uFadeBand;

      varying vec2 vUv;
      varying vec3 vSphereNormal;
      varying vec3 vCrownInfo;
      varying vec3 vLeafTint;
      varying vec3 vWorldPos;
      varying float vFogDepth;

      void main() {
        vec4 worldCardCenter = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float focusDist = distance(worldCardCenter.xz, uFocusCenter.xz);
        if (focusDist > uCullDist) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        float cullScale = 1.0 - smoothstep(max(0.0, uCullDist - uFadeBand), uCullDist, focusDist);

        vUv = uv;
        vCrownInfo = aCrownInfo;
        vLeafTint = aLeafTint;

        vec3 scaledPos = position * cullScale;
        vec4 worldPos = modelMatrix * instanceMatrix * vec4(scaledPos, 1.0);

        // Skip per-vertex wind sway outside active mid-range for cheaper vertex shading
        if (focusDist < uCullDist * 0.62) {
          float phase = aCrownInfo.z * 6.28318 + dot(worldCardCenter.xz, uWindDir) * 0.09;
          float sway = sin(uTime * 1.15 + phase) * 0.09 * uWindStrength * (0.35 + aCrownInfo.x * 0.65);
          float flutter = sin(uTime * 3.2 + phase * 1.7 + worldPos.x * 1.2 + worldPos.z * 1.0) * 0.038 * uWindStrength * (uv.y - 0.15);

          worldPos.x += uWindDir.x * sway + flutter;
          worldPos.z += uWindDir.y * sway - flutter * 0.6;
          worldPos.y += cos(uTime * 1.4 + phase) * 0.025 * uWindStrength;
        }

        vec3 n = worldCardCenter.xyz - aCanopyCenter;
        n.y += 0.35 * max(0.4, length(n));
        vSphereNormal = normalize(n);

        vWorldPos = worldPos.xyz;
        vec4 mvPosition = viewMatrix * worldPos;
        vFogDepth = -mvPosition.z;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunIntensity;
      uniform vec3 uHemiSky;
      uniform vec3 uHemiGround;
      uniform float uHemiIntensity;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uShadeTint;
      uniform vec3 uMidTint;
      uniform vec3 uSunTint;
      uniform float uIsPine;
      uniform float uPreserveBright;
      uniform float uUseTexColor;
      uniform vec3 uFocusCenter;
      uniform float uMidRadius;
      uniform float uStylizedEnabled;

      varying vec2 vUv;
      varying vec3 vSphereNormal;
      varying vec3 vCrownInfo;
      varying vec3 vLeafTint;
      varying vec3 vWorldPos;
      varying float vFogDepth;

      const float RECIPROCAL_PI = 0.31830988618;

      void main() {
        vec4 texel = texture2D(uMap, vUv);
        if (texel.a < 0.5) discard;

        vec3 sunDir = normalize(uSunDir);
        float nDotL = dot(normalize(vSphereNormal), sunDir);
        float wrap = clamp(nDotL * 0.55 + 0.52, 0.0, 1.0);

        float heightFactor = vCrownInfo.x;
        float ao = vCrownInfo.y;
        float lightBand = wrap * 0.58 + heightFactor * 0.32 + (ao - 0.5) * 0.28;

        float cel = mix(
          lightBand,
          smoothstep(0.18, 0.44, lightBand) * 0.48 + smoothstep(0.56, 0.86, lightBand) * 0.52,
          0.45
        );

        vec3 rampColor = mix(uShadeTint, uMidTint, smoothstep(0.08, 0.56, cel));
        rampColor = mix(rampColor, uSunTint, smoothstep(0.58, 0.98, cel));

        float lum = dot(texel.rgb, vec3(0.299, 0.587, 0.114));
        float isBrightCap = step(0.76, lum) * uPreserveBright;
        vec3 baseCol = mix(rampColor * (0.72 + 0.36 * lum), texel.rgb * (0.68 + 0.46 * cel), uUseTexColor);
        vec3 foliageDetail = mix(baseCol, texel.rgb * 1.02, isBrightCap * 0.78);
        foliageDetail *= vLeafTint;

        vec3 sunIrrad = uSunColor * (uSunIntensity * RECIPROCAL_PI) * (0.28 + 0.58 * max(nDotL * 0.5 + 0.5, 0.0));
        vec3 hemiIrrad = mix(uHemiGround, uHemiSky, 0.5 + 0.5 * vSphereNormal.y) * (uHemiIntensity * RECIPROCAL_PI * 0.88);

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float rim = pow(clamp(1.0 - max(dot(viewDir, normalize(vSphereNormal)), 0.0), 0.0, 1.0), 2.6);
        float sunAlign = clamp(dot(-viewDir, sunDir) * 0.5 + 0.5, 0.0, 1.0);
        vec3 rimGlow = uSunColor * rim * sunAlign * 0.16 * (0.35 + 0.65 * heightFactor);

        // Subtle backlit subsurface leaf glow inside uMidRadius
        float sssGlow = 0.0;
        if (uStylizedEnabled > 0.5 && distance(vWorldPos.xz, uFocusCenter.xz) < uMidRadius) {
          sssGlow = pow(clamp(dot(-viewDir, sunDir), 0.0, 1.0), 2.5) * 0.24 * (0.35 + 0.65 * heightFactor);
        }

        vec3 lit = foliageDetail * (sunIrrad + hemiIrrad) + foliageDetail * (rimGlow + uSunColor * sssGlow);

        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        fogFactor = clamp(fogFactor, 0.0, 1.0);
        vec3 finalColor = mix(lit, uFogColor, fogFactor);

        gl_FragColor = vec4(finalColor, 1.0);
        #include <colorspace_fragment>
      }
    `,
    alphaTest: 0.5,
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
  });

  // Seamless self-mounting hook on the live 'oak' foliage material (zero edits to world.js/chunkManager.js!)
  if (variant === 'oak' && typeof document !== 'undefined') {
    let lastSyncedTime = -1;
    let ownsFlora = false;
    mat.onBeforeRender = (renderer, scene, camera) => {
      if (!_activeFloraSystem) {
        const seed = _baseTelemetry.seed || getTerrainSeed();
        _activeFloraSystem = create24SpeciesFloraSystem(seed, renderer);
        ownsFlora = true;
        scene.add(_activeFloraSystem.group);
        _activeFloraSystem.printAuditTable(renderer);
      }
      const t = mat.uniforms.uTime.value;
      if (Math.abs(t - lastSyncedTime) > 1e-4 || lastSyncedTime < 0) {
        lastSyncedTime = t;
        _activeFloraSystem.syncFromMaterial(mat);
        _activeFloraSystem.update(t, mat.uniforms.uWindStrength.value, camera.position);
      } else if (camera?.position) {
        _activeFloraSystem.updateCameraLOD(camera.position);
      }
    };
    mat.addEventListener('dispose', () => {
      if (ownsFlora && _activeFloraSystem) {
        _activeFloraSystem.dispose();
        _activeFloraSystem = null;
        ownsFlora = false;
      }
    });
  }

  return mat;
}

/**
 * Simple alpha-cutout wind-swaying plane shader for Palm fronds, Banana leaves, Willow curtains,
 * Wisteria flower ribbons, and Bamboo leaf sprays.
 */
function createSpecialAlphaMaterial(map, swayAmp = 0.14, isHanging = false, doubleSided = true) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uTime: { value: 0 },
      uWindStrength: { value: 1.0 },
      uSunDir: { value: new THREE.Vector3(0.55, 0.68, 0.48).normalize() },
      uSunColor: { value: new THREE.Color('#fff2d2') },
      uSunIntensity: { value: 2.35 },
      uHemiSky: { value: new THREE.Color('#a4d4ff') },
      uHemiGround: { value: new THREE.Color('#446e48') },
      uHemiIntensity: { value: 1.45 },
      uFogColor: { value: new THREE.Color('#cde6f0') },
      uFogDensity: { value: 0.0031 },
      uSwayAmp: { value: swayAmp },
      uIsHanging: { value: isHanging ? 1.0 : 0.0 },
      uFocusCenter: { value: new THREE.Vector3(0, 0, 0) },
      uCullDist: { value: 520.0 },
      uFadeBand: { value: 28.0 },
      uWindDir: GLOBAL_SHADER_UNIFORMS.uWindDir,
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uWindStrength;
      uniform vec2 uWindDir;
      uniform float uSwayAmp;
      uniform float uIsHanging;
      uniform vec3 uFocusCenter;
      uniform float uCullDist;
      uniform float uFadeBand;

      varying vec2 vUv;
      varying vec3 vNormalW;
      varying float vFogDepth;

      void main() {
        vec4 centerW = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float focusDist = distance(centerW.xz, uFocusCenter.xz);
        if (focusDist > uCullDist) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        float cullScale = 1.0 - smoothstep(max(0.0, uCullDist - uFadeBand), uCullDist, focusDist);
        vUv = uv;
        vec4 worldPos = modelMatrix * instanceMatrix * vec4(position * cullScale, 1.0);

        if (focusDist < uCullDist * 0.65) {
          float weight = uIsHanging > 0.5 ? (1.0 - uv.y) : uv.y;
          float phase = dot(centerW.xz, uWindDir) * 0.11;
          float w1 = sin(uTime * 1.45 + phase) * uSwayAmp * uWindStrength * weight * weight;
          float w2 = cos(uTime * 2.3 + phase * 1.6) * uSwayAmp * 0.4 * uWindStrength * weight;
          worldPos.x += uWindDir.x * w1 + w2 * 0.4;
          worldPos.z += uWindDir.y * w1 - w2 * 0.5;
        }

        vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vec4 mv = viewMatrix * worldPos;
        vFogDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunIntensity;
      uniform vec3 uHemiSky;
      uniform vec3 uHemiGround;
      uniform float uHemiIntensity;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec2 vUv;
      varying vec3 vNormalW;
      varying float vFogDepth;

      const float RECIPROCAL_PI = 0.31830988618;

      void main() {
        vec4 texel = texture2D(uMap, vUv);
        if (texel.a < 0.5) discard;

        vec3 n = normalize(gl_FrontFacing ? vNormalW : -vNormalW);
        float ndl = max(dot(n, normalize(uSunDir)), 0.0) * 0.6 + 0.4;
        vec3 sunIrrad = uSunColor * (uSunIntensity * RECIPROCAL_PI) * ndl;
        vec3 hemiIrrad = mix(uHemiGround, uHemiSky, 0.55 + 0.35 * n.y) * (uHemiIntensity * RECIPROCAL_PI * 0.92);
        vec3 lit = texel.rgb * (sunIrrad + hemiIrrad);

        float fogFactor = clamp(1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth), 0.0, 1.0);
        gl_FragColor = vec4(mix(lit, uFogColor, fogFactor), 1.0);
        #include <colorspace_fragment>
      }
    `,
    alphaTest: 0.5,
    transparent: false,
    depthWrite: true,
    side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
  });
}

/**
 * SINGLE-DRAW-CALL Sprite Atlas Material for ALL 7 Group C species (2,800+ crossed quads!)
 * Features GPU distance LOD cull strictly beyond 140m (smooth scale-down 118..140m) + wind sway!
 */
function createGroupCAtlasMaterial(atlasTex) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: atlasTex },
      uTime: { value: 0 },
      uWindStrength: { value: 1.0 },
      uCamPos: { value: new THREE.Vector3(0, 120, 400) },
      uSunDir: { value: new THREE.Vector3(0.55, 0.68, 0.48).normalize() },
      uSunColor: { value: new THREE.Color('#fff2d2') },
      uSunIntensity: { value: 2.35 },
      uHemiSky: { value: new THREE.Color('#a4d4ff') },
      uHemiGround: { value: new THREE.Color('#446e48') },
      uHemiIntensity: { value: 1.45 },
      uFogColor: { value: new THREE.Color('#cde6f0') },
      uFogDensity: { value: 0.0031 },
      uFocusCenter: { value: new THREE.Vector3(0, 0, 0) },
      uCullDist: { value: 140.0 },
      uFadeBand: { value: 22.0 },
      uWindDir: GLOBAL_SHADER_UNIFORMS.uWindDir,
    },
    vertexShader: /* glsl */ `
      attribute vec2 aAtlasOffset;
      attribute float aPhase;

      uniform float uTime;
      uniform float uWindStrength;
      uniform vec2 uWindDir;
      uniform vec3 uCamPos;
      uniform vec3 uFocusCenter;
      uniform float uCullDist;
      uniform float uFadeBand;

      varying vec2 vUv;
      varying float vFogDepth;

      void main() {
        vec4 centerW = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float camDist = distance(centerW.xz, uCamPos.xz);
        float focusDist = distance(centerW.xz, uFocusCenter.xz);
        float maxD = min(140.0, uCullDist);

        // Hard GPU Active-Zone LOD cull beyond min(140m, uCullDist)
        if (camDist > 140.0 || focusDist > maxD) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        float fadeCam = 1.0 - smoothstep(118.0, 140.0, camDist);
        float fadeFocus = 1.0 - smoothstep(max(0.0, maxD - uFadeBand), maxD, focusDist);
        vec3 localP = position * min(fadeCam, fadeFocus);

        // Gentle vertex-top wind sway synced to global wind direction
        float topW = uv.y * uv.y;
        float gust = sin(uTime * 2.1 + aPhase * 6.28318 + dot(centerW.xz, uWindDir) * 0.13);
        localP.x += uWindDir.x * gust * 0.17 * uWindStrength * topW;
        localP.z += uWindDir.y * gust * 0.17 * uWindStrength * topW;

        // Inset UV slightly inside each 0.25 x 0.5 tile to eliminate edge bleeding
        vUv = aAtlasOffset + vec2(0.003, 0.006) + uv * vec2(0.244, 0.488);

        vec4 worldPos = modelMatrix * instanceMatrix * vec4(localP, 1.0);
        vec4 mv = viewMatrix * worldPos;
        vFogDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunIntensity;
      uniform vec3 uHemiSky;
      uniform vec3 uHemiGround;
      uniform float uHemiIntensity;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec2 vUv;
      varying float vFogDepth;

      const float RECIPROCAL_PI = 0.31830988618;

      void main() {
        vec4 texel = texture2D(uMap, vUv);
        if (texel.a < 0.5) discard;

        float ndl = 0.58 + 0.42 * max(normalize(uSunDir).y, 0.25);
        vec3 sunIrrad = uSunColor * (uSunIntensity * RECIPROCAL_PI) * ndl;
        vec3 hemiIrrad = mix(uHemiGround, uHemiSky, 0.65) * (uHemiIntensity * RECIPROCAL_PI * 0.92);
        vec3 lit = texel.rgb * (sunIrrad + hemiIrrad);

        float fogFactor = clamp(1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth), 0.0, 1.0);
        gl_FragColor = vec4(mix(lit, uFogColor, fogFactor), 1.0);
        #include <colorspace_fragment>
      }
    `,
    alphaTest: 0.5,
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
  });
}

// ============================================================================
// GEOMETRY BUILDERS
// ============================================================================
export function createLeafCardGeometry(size = 1.0, droop = 0.0) {
  const half = size * 0.5;
  const positions = new Float32Array([
    -half, -half + droop, 0,
     half, -half + droop, 0,
     half,  half, 0,
    -half,  half, 0,
    0, -half + droop, -half * 0.92,
    0, -half + droop,  half * 0.92,
    0,  half,  half * 0.92,
    0,  half, -half * 0.92,
  ]);
  const uvs = new Float32Array([
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
  ]);
  const indices = [
    0, 1, 2, 0, 2, 3,
    4, 5, 6, 4, 6, 7,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createPineCardGeometry() {
  const geo = new THREE.PlaneGeometry(1.0, 1.0, 1, 1);
  geo.translate(0, -0.45, 0);
  return geo;
}

/**
 * Arched curved frond geometry (used for Palm fronds and Banana broad leaves).
 */
function createArchedFrondGeometry(width = 1.2, length = 3.8, archHeight = 0.85, droopTip = 1.4, segs = 5) {
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const z = t * length;
    const y = Math.sin(t * Math.PI * 0.82) * archHeight - t * t * droopTip;
    const hw = width * 0.5;
    positions.push(-hw, y, z, hw, y, z);
    uvs.push(0, 1 - t, 1, 1 - t);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Crossed 3-plane 2.5D card geometry (bottom anchored at y = 0) for lush Group C flowers/bushes.
 */
function createCrossedQuadGeometry() {
  const positions = [];
  const uvs = [];
  const indices = [];
  const angles = [0, Math.PI / 3, (Math.PI * 2) / 3];
  for (let i = 0; i < angles.length; i++) {
    const cs = Math.cos(angles[i]) * 0.5;
    const sn = Math.sin(angles[i]) * 0.5;
    const base = i * 4;
    positions.push(
      -cs, 0.0, -sn,
       cs, 0.0,  sn,
       cs, 1.0,  sn,
      -cs, 1.0, -sn
    );
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Build a charming composite low-poly Ghibli wooden arched footbridge spanning a river.
 */
export function createBridgeMesh(spec, woodTexture) {
  const group = new THREE.Group();
  group.name = spec.id;

  const { length, width, deckY } = spec;
  const segs = 12;
  const deckParts = [];
  const timberParts = [];

  const pushPart = (list, geo, colorHex = null) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (colorHex !== null) {
      const c = new THREE.Color(colorHex);
      const count = g.attributes.position.count;
      const cols = new Float32Array(count * 3);
      for (let k = 0; k < count; k++) {
        cols[k * 3] = c.r;
        cols[k * 3 + 1] = c.g;
        cols[k * 3 + 2] = c.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    }
    list.push(g);
  };

  for (let i = 0; i < segs; i++) {
    const t = (i + 0.5) / segs;
    const x = (t - 0.5) * length;
    const arch = Math.sin(t * Math.PI) * 1.15;
    const slope = Math.cos(t * Math.PI) * (Math.PI / length) * 1.15;
    const rotZ = Math.atan(slope);
    const segLen = length / segs + 0.08;

    const plank = new THREE.BoxGeometry(segLen, 0.28, width);
    plank.rotateZ(rotZ);
    plank.translate(x, deckY + arch, 0);
    pushPart(deckParts, plank);

    for (const side of [-1, 1]) {
      const beam = new THREE.BoxGeometry(segLen, 0.36, 0.34);
      beam.rotateZ(rotZ);
      beam.translate(x, deckY + arch - 0.16, side * (width * 0.48));
      pushPart(timberParts, beam, 0x5c3e26);

      const rail = new THREE.BoxGeometry(segLen, 0.16, 0.22);
      rail.rotateZ(rotZ);
      rail.translate(x, deckY + arch + 1.05, side * (width * 0.46));
      pushPart(timberParts, rail, 0x7a5434);
    }
  }

  const postCount = 6;
  for (let i = 0; i < postCount; i++) {
    const t = i / (postCount - 1);
    const x = (t - 0.5) * length * 0.94;
    const arch = Math.sin(t * Math.PI) * 1.15;
    const topY = deckY + arch + 1.32;

    for (const side of [-1, 1]) {
      const z = side * (width * 0.46);
      const post = new THREE.BoxGeometry(0.32, 1.45, 0.32);
      post.translate(x, deckY + arch + 0.65, z);
      pushPart(timberParts, post, 0x734f31);

      if (i === 0 || i === postCount - 1) {
        const cap = new THREE.BoxGeometry(0.46, 0.24, 0.46);
        cap.translate(x, topY + 0.14, z);
        pushPart(timberParts, cap, 0xebd38f);
      }

      if (i === 1 || i === 2 || i === 3 || i === 4) {
        const piling = new THREE.CylinderGeometry(0.24, 0.28, deckY + arch + 3.6, 6);
        piling.translate(x, (deckY + arch - 3.6) * 0.5, z * 0.92);
        pushPart(timberParts, piling, 0x4f3520);
      }
    }
  }

  const deckGeo = mergeGeometries(deckParts, false);
  const deckMat = new THREE.MeshLambertMaterial({ map: woodTexture, color: 0xffffff });
  group.add(new THREE.Mesh(deckGeo, deckMat));

  const timberGeo = mergeGeometries(timberParts, false);
  const timberMat = new THREE.MeshLambertMaterial({ vertexColors: true, color: 0xffffff });
  group.add(new THREE.Mesh(timberGeo, timberMat));

  deckParts.forEach((g) => g.dispose());
  timberParts.forEach((g) => g.dispose());

  group.position.set(spec.x, 0, spec.z);
  group.rotation.y = spec.rotY;
  return group;
}

/**
 * Append wood geometry for an Oak, Autumn Oak, Mid Banyan, Blossom, or Landmark Great Tree.
 * Returns asymmetric canopy lobe centers (in world space) to dress with leaf cards.
 */
export function buildBroadleafSkeleton(tree, woodParts, isLandmark) {
  recordBaseTree(tree);
  const rng = createSeededRng(tree.seed);
  const s = tree.scale;
  const rot = tree.rotation;
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);

  const toWorld = (lx, ly, lz) =>
    new THREE.Vector3(
      tree.x + lx * cosR - lz * sinR,
      tree.y + ly,
      tree.z + lx * sinR + lz * cosR
    );

  const buryY = isLandmark ? -0.55 : -0.35 * s;
  const trunkH = isLandmark ? 5.6 : 3.55 * s;
  const rBase = isLandmark ? 1.15 : 0.48 * s;
  const rTop = isLandmark ? 0.62 : 0.27 * s;

  const leanX = (rng() - 0.5) * (isLandmark ? 0.85 : 0.6 * s);
  const leanZ = (rng() - 0.5) * (isLandmark ? 0.85 : 0.6 * s);
  const twistMidX = (rng() - 0.5) * (isLandmark ? 0.9 : 0.45 * s);
  const twistMidZ = (rng() - 0.5) * (isLandmark ? 0.9 : 0.45 * s);

  const trunkPts = [
    toWorld(0, buryY, 0),
    toWorld(twistMidX * 0.4, trunkH * 0.34, twistMidZ * 0.4),
    toWorld(twistMidX, trunkH * 0.68, twistMidZ),
    toWorld(leanX, trunkH, leanZ),
  ];
  const trunkRads = [rBase * 1.18, rBase * 0.84, rBase * 0.72, rTop];
  woodParts.push(buildTaperedBranch(trunkPts, trunkRads, isLandmark ? 7 : 6, 0.38, tree.y));

  const rootCount = isLandmark ? 4 : 3;
  for (let i = 0; i < rootCount; i++) {
    const a = (i / rootCount) * Math.PI * 2 + rng() * 0.55;
    const reach = (isLandmark ? 2.8 : 1.25 * s) * (0.85 + rng() * 0.3);
    const endWorld = toWorld(Math.cos(a) * reach, 0, Math.sin(a) * reach);
    endWorld.y = getTerrainHeight(endWorld.x, endWorld.z) - 0.3;

    const rootPts = [
      toWorld(Math.cos(a) * rBase * 0.42, trunkH * (isLandmark ? 0.28 : 0.24), Math.sin(a) * rBase * 0.42),
      toWorld(Math.cos(a) * reach * 0.58, 0.18 * s, Math.sin(a) * reach * 0.58),
      endWorld,
    ];
    woodParts.push(buildTaperedBranch(rootPts, [rBase * 0.5, rBase * 0.32, rBase * 0.12], 5, 0.48, tree.y));
  }

  const branchCount = isLandmark ? 4 : tree.type === 'midBanyan' ? 4 : 2 + Math.floor(rng() * 2);
  const lobes = [];
  const crownBase = trunkPts[trunkPts.length - 1];

  for (let i = 0; i < branchCount; i++) {
    const a = (i / branchCount) * Math.PI * 2 + rng() * 0.7;
    const isBanyan = tree.type === 'midBanyan';
    const spread = (isLandmark ? 3.5 : isBanyan ? 2.45 * s : 1.75 * s) * (0.82 + rng() * 0.36);
    const rise = (isLandmark ? 2.3 : isBanyan ? 1.15 * s : 1.45 * s) * (0.8 + rng() * 0.35);

    const endPt = toWorld(leanX + Math.cos(a) * spread, trunkH + rise, leanZ + Math.sin(a) * spread);
    const midPt = new THREE.Vector3().addVectors(crownBase, endPt).multiplyScalar(0.5);
    midPt.y += (rng() - 0.3) * 0.45 * s;

    woodParts.push(
      buildTaperedBranch(
        [crownBase.clone().add(new THREE.Vector3(0, -0.35 * s, 0)), midPt, endPt],
        [rTop * 0.76, rTop * 0.48, rTop * 0.24],
        5,
        0.45,
        tree.y
      )
    );

    lobes.push({
      center: endPt.clone().add(new THREE.Vector3(0, isLandmark ? 0.55 : isBanyan ? 0.25 * s : 0.45 * s, 0)),
      radius: (isLandmark ? 3.05 : isBanyan ? 2.45 * s : 1.78 * s) * (0.9 + rng() * 0.25),
    });

    if (isBanyan) {
      const aRootX = endPt.x * 0.72 + tree.x * 0.28;
      const aRootZ = endPt.z * 0.72 + tree.z * 0.28;
      const gY = getTerrainHeight(aRootX, aRootZ);
      woodParts.push(
        buildTaperedBranch(
          [
            new THREE.Vector3(aRootX, endPt.y - 0.15 * s, aRootZ),
            new THREE.Vector3(aRootX + (rng() - 0.5) * 0.35 * s, gY - 0.4, aRootZ + (rng() - 0.5) * 0.35 * s),
          ],
          [0.11 * s, 0.09 * s],
          4,
          0.5,
          tree.y
        )
      );
    }
  }

  // Tiered horizontal crown for Cây Bàng (midBanyan) vs billowing round apex for others
  const isBanyan = tree.type === 'midBanyan';
  const apexCenter = crownBase.clone().add(
    new THREE.Vector3((rng() - 0.5) * 0.8 * s, isLandmark ? 4.4 : isBanyan ? 2.35 * s : 2.85 * s, (rng() - 0.5) * 0.8 * s)
  );
  lobes.push({
    center: apexCenter,
    radius: isLandmark ? 3.65 : isBanyan ? 2.35 * s : 2.05 * s,
  });

  const extraLobes = isLandmark ? 5 : 2 + Math.floor(rng() * 2);
  for (let i = 0; i < extraLobes; i++) {
    const a = rng() * Math.PI * 2;
    const d = (isLandmark ? 2.2 : isBanyan ? 1.5 * s : 1.1 * s) + rng() * (isLandmark ? 2.6 : 1.1 * s);
    const dy = (isLandmark ? 1.9 : isBanyan ? 1.2 * s : 1.4 * s) + rng() * (isLandmark ? 2.7 : 1.4 * s);
    lobes.push({
      center: crownBase.clone().add(new THREE.Vector3(Math.cos(a) * d, dy, Math.sin(a) * d)),
      radius: (isLandmark ? 2.6 : isBanyan ? 1.75 * s : 1.48 * s) * (0.85 + rng() * 0.35),
    });
  }

  const globalCenter = new THREE.Vector3();
  for (const l of lobes) globalCenter.add(l.center);
  globalCenter.divideScalar(lobes.length);
  globalCenter.y -= isLandmark ? 0.5 : 0.25 * s;

  return { lobes, globalCenter, rng };
}

/**
 * Append wood geometry and populate drooping serrated needle tiers for a Pine/Snow-Pine tree.
 */
export function buildPineTree(tree, woodParts, pineCards) {
  recordBaseTree(tree);
  const rng = createSeededRng(tree.seed);
  const s = tree.scale;
  const totalH = (8.8 + rng() * 2.4) * s;
  const rBase = 0.36 * s;

  const trunkPts = [
    new THREE.Vector3(tree.x, tree.y - 0.38, tree.z),
    new THREE.Vector3(tree.x + (rng() - 0.5) * 0.16, tree.y + totalH * 0.45, tree.z + (rng() - 0.5) * 0.16),
    new THREE.Vector3(tree.x + (rng() - 0.5) * 0.24, tree.y + totalH * 0.92, tree.z + (rng() - 0.5) * 0.24),
  ];
  woodParts.push(buildTaperedBranch(trunkPts, [rBase, rBase * 0.56, 0.08 * s], 6, 0.42, tree.y));

  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + rng() * 0.6;
    const ex = tree.x + Math.cos(a) * 0.85 * s;
    const ez = tree.z + Math.sin(a) * 0.85 * s;
    woodParts.push(
      buildTaperedBranch(
        [
          new THREE.Vector3(tree.x, tree.y + 0.55 * s, tree.z),
          new THREE.Vector3(ex, getTerrainHeight(ex, ez) - 0.22, ez),
        ],
        [rBase * 0.42, rBase * 0.14],
        5,
        0.5,
        tree.y
      )
    );
  }

  const tiers = 5;
  const canopyBottomY = tree.y + totalH * 0.28;
  const canopyTopY = tree.y + totalH * 0.98;
  const globalCenter = new THREE.Vector3(tree.x, tree.y + totalH * 0.56, tree.z);
  const treePhase = rng();

  const tintR = 0.93 + rng() * 0.14;
  const tintG = 0.95 + rng() * 0.12;
  const tintB = 0.91 + rng() * 0.14;

  for (let t = 0; t < tiers; t++) {
    const ht = t / (tiers - 1);
    const tierY = canopyBottomY + ht * (canopyTopY - canopyBottomY);
    const tierRadius = (3.1 * Math.pow(1 - ht * 0.78, 1.08) + 0.35) * s;
    const cardCount = Math.max(4, Math.round(7 - ht * 2.5));
    const cardWidth = (3.05 * (1 - ht * 0.56) + 0.85) * s;
    const cardHeight = (2.85 * (1 - ht * 0.48) + 0.98) * s;

    for (let c = 0; c < cardCount; c++) {
      const a = (c / cardCount) * Math.PI * 2 + t * 0.52 + (rng() - 0.5) * 0.22;
      const dist = tierRadius * (0.14 + rng() * 0.12);
      pineCards.push({
        x: tree.x + Math.cos(a) * dist,
        y: tierY + (rng() - 0.5) * 0.16 * s,
        z: tree.z + Math.sin(a) * dist,
        rotY: -a + Math.PI * 0.5,
        tiltX: 0.92 - ht * 0.32 + (rng() - 0.5) * 0.12,
        scaleX: cardWidth * (0.94 + rng() * 0.18),
        scaleY: cardHeight * (0.95 + rng() * 0.18),
        cx: globalCenter.x,
        cy: globalCenter.y,
        cz: globalCenter.z,
        heightT: ht,
        ao: 0.42 + ht * 0.5 + rng() * 0.12,
        phase: treePhase,
        tr: tintR,
        tg: tintG,
        tb: tintB,
      });
    }
  }

  for (let k = 0; k < 2; k++) {
    pineCards.push({
      x: tree.x,
      y: canopyTopY + 0.7 * s,
      z: tree.z,
      rotY: k * Math.PI * 0.5 + rng() * 0.25,
      tiltX: 0.16,
      scaleX: 1.35 * s,
      scaleY: 1.75 * s,
      cx: globalCenter.x,
      cy: globalCenter.y,
      cz: globalCenter.z,
      heightT: 1.0,
      ao: 1.0,
      phase: treePhase,
      tr: tintR,
      tg: tintG,
      tb: tintB,
    });
  }
}

// ============================================================================
// FULL 24-SPECIES GHIBLI PIXEL ART FLORA SYSTEM (100% CANVAS 2D, INSTANCED!)
// ============================================================================
export function create24SpeciesFloraSystem(seed = getTerrainSeed(), renderer = null) {
  const group = new THREE.Group();
  group.name = 'ghibli_24_species_flora';

  const disposables = [];
  const windMats = [];
  const syncedMats = [];

  // Procedural Canvas 2D pixel textures
  const leafTex = createBroadleafCardTex();
  const whiteFlowerTex = createWhiteFlowerLeafTex();
  const palmFrondTex = createPalmFrondTex();
  const bananaLeafTex = createBananaLeafTex();
  const willowCurtainTex = createWillowCurtainTex();
  const wisteriaRibbonTex = createWisteriaRibbonTex();
  const bambooLeafTex = createBambooLeafTex();
  const atlasTex = createGroupCSpriteAtlas();
  disposables.push(
    leafTex, whiteFlowerTex, palmFrondTex, bananaLeafTex,
    willowCurtainTex, wisteriaRibbonTex, bambooLeafTex, atlasTex
  );

  // Placement helpers (strictly biome-authentic, steep-slope free, road/river/city/vineyard clear)
  const tmpNorm = new THREE.Vector3();
  const occupied = [];
  const cellMap = new Map();
  const SPATIAL_CELL = 16;

  // Seed spatial grid with existing base tree trunks from chunkManager
  for (let i = 0; i < _baseTelemetry.positions.length; i += 2) {
    const bx = _baseTelemetry.positions[i];
    const bz = _baseTelemetry.positions[i + 1];
    const key = `${Math.floor(bx / SPATIAL_CELL)}_${Math.floor(bz / SPATIAL_CELL)}`;
    let arr = cellMap.get(key);
    if (!arr) { arr = []; cellMap.set(key, arr); }
    arr.push(bx, bz);
  }

  const isTooClose = (x, z, minD) => {
    const cx = Math.floor(x / SPATIAL_CELL);
    const cz = Math.floor(z / SPATIAL_CELL);
    const md2 = minD * minD;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const arr = cellMap.get(`${cx + dx}_${cz + dz}`);
        if (!arr) continue;
        for (let i = 0; i < arr.length; i += 2) {
          const ddx = x - arr[i];
          const ddz = z - arr[i + 1];
          if (ddx * ddx + ddz * ddz < md2) return true;
        }
      }
    }
    return false;
  };

  const registerSpot = (x, z) => {
    occupied.push(x, z);
    const key = `${Math.floor(x / SPATIAL_CELL)}_${Math.floor(z / SPATIAL_CELL)}`;
    let arr = cellMap.get(key);
    if (!arr) { arr = []; cellMap.set(key, arr); }
    arr.push(x, z);
  };

  const vineyardV = VILLAGES[1]; // Dawn Winery
  const springvaleV = VILLAGES[0]; // Springvale

  const isValidFloraPoint = (x, z, opts = {}) => {
    const {
      minH = SEA_LEVEL + 1.4,
      maxH = 72.0,
      roadPad = 8.0,
      pathPad = 6.5,
      riverMinDist = 2.0,
      allowNearVillage = false,
      allowNearLighthouse = false,
      checkSpacing = 7.5,
    } = opts;
    if (Math.abs(x) > WORLD_HALF - 110 || Math.abs(z) > WORLD_HALF - 110) return null;
    if (isInsideCityWallPolygon(x, z, 10.0)) return null;
    if (getLakeDepthMask(x, z) > 0.03) return null;

    // Giant Banyan shrine keep-out R = 16m
    if (Math.hypot(x - WINDRISE_TREE.x, z - WINDRISE_TREE.z) < 16.0) return null;

    // Dawn Winery closed fenced vineyard box keep-out
    const vdx = x - vineyardV.x;
    const vdz = z - vineyardV.z;
    if (vdx > -58 && vdx < 58 && vdz > -44 && vdz < 70) return null;

    // Lighthouse tower/cottage/pier core keep-out
    if (!allowNearLighthouse && Math.hypot(x - 150, z - 880) < 30.0) return null;

    if (!allowNearVillage && isInsideCityOrVillage(x, z, 4.0)) return null;
    if (getCobbleRoadDistance(x, z) < roadPad) return null;
    if (getPathDistance(x, z, seed) < pathPad) return null;

    const rInfo = getRiverInfo(x, z, seed);
    if (rInfo.edgeDist < riverMinDist) return null;

    const h = getTerrainHeight(x, z, seed);
    if (h < minH || h > maxH) return null;

    getTerrainNormal(x, z, tmpNorm, seed);
    if (tmpNorm.y < 0.84) return null;

    if (checkSpacing > 0 && isTooClose(x, z, checkSpacing)) return null;
    return { x, y: h, z, rInfo, ny: tmpNorm.y };
  };

  // Buckets for wood, Group A/B foliage, fruits, special cards, and Group C sprites
  const woodParts = [];
  const leafBuckets = {
    whiteBlossom: [],
    jacaranda: [],
    appleTree: [],
    orangeTree: [],
    pearTree: [],
    bonsaiPine: [],
    willow: [],
    wisteria: [],
  };
  const fruitBuckets = { apple: [], orange: [], pear: [] };
  const palmFronds = [];
  const coconutClusters = [];
  const bananaLeaves = [];
  const bananaBunches = [];
  const willowCurtains = [];
  const wisteriaRibbons = [];
  const bambooLeaves = [];
  const groupCItems = [];

  const speciesCounts = {
    whiteBlossom: 0,
    jacaranda: 0,
    appleTree: 0,
    orangeTree: 0,
    pearTree: 0,
    bonsaiPine: 0,
    palm: 0,
    banana: 0,
    willow: 0,
    wisteria: 0,
    bamboo: 0,
    rose: 0,
    sunflower: 0,
    daisy: 0,
    hydrangea: 0,
    reed: 0,
    wildflower: 0,
    grassBush: 0,
  };
  let steepRejectedAudit = 0;

  // Helper: add a Group A clustered broadleaf tree with optional fruits
  const addClusterTree = (pt, type, s, idxSeed, fruitList = null, flatTiered = false) => {
    const rng = createSeededRng(seed + idxSeed * 97);
    const trunkH = (flatTiered ? 3.2 : 3.4) * s;
    const rBase = 0.42 * s;
    const rTop = 0.24 * s;
    const leanX = (rng() - 0.5) * 0.55 * s;
    const leanZ = (rng() - 0.5) * 0.55 * s;
    const trunkPts = [
      new THREE.Vector3(pt.x, pt.y - 0.35, pt.z),
      new THREE.Vector3(pt.x + leanX * 0.45, pt.y + trunkH * 0.52, pt.z + leanZ * 0.45),
      new THREE.Vector3(pt.x + leanX, pt.y + trunkH, pt.z + leanZ),
    ];
    woodParts.push(normalizeWoodGeo(buildTaperedBranch(trunkPts, [rBase, rBase * 0.72, rTop], 5, 0.4, pt.y), 0x6e4e34, pt.y, 0.6));

    const crownBase = trunkPts[trunkPts.length - 1];
    const lobes = [];
    const branchCount = flatTiered ? 4 : 3;
    for (let i = 0; i < branchCount; i++) {
      const a = (i / branchCount) * Math.PI * 2 + rng() * 0.65;
      const spread = (flatTiered ? 2.1 : 1.55) * s * (0.85 + rng() * 0.3);
      const rise = (flatTiered ? 1.05 : 1.35) * s * (0.8 + rng() * 0.35);
      const endPt = crownBase.clone().add(new THREE.Vector3(Math.cos(a) * spread, rise, Math.sin(a) * spread));
      woodParts.push(normalizeWoodGeo(buildTaperedBranch([crownBase, endPt], [rTop * 0.7, rTop * 0.25], 4, 0.45, pt.y), 0x694930));
      lobes.push({ center: endPt, radius: (flatTiered ? 1.95 : 1.65) * s * (0.88 + rng() * 0.24) });
    }
    lobes.push({ center: crownBase.clone().add(new THREE.Vector3(0, (flatTiered ? 1.8 : 2.3) * s, 0)), radius: 1.9 * s });

    const globalCenter = new THREE.Vector3();
    for (const l of lobes) globalCenter.add(l.center);
    globalCenter.divideScalar(lobes.length);
    const treePhase = rng();
    const tr = 0.94 + rng() * 0.14;
    const tg = 0.95 + rng() * 0.12;
    const tb = 0.92 + rng() * 0.14;

    const minY = pt.y + trunkH * 0.7;
    const spanY = Math.max(1.2, 4.8 * s);
    const bucket = leafBuckets[type];
    for (const lobe of lobes) {
      for (let c = 0; c < 4; c++) {
        const u = rng() * 2 - 1;
        const th = rng() * Math.PI * 2;
        const radScale = c === 0 ? 0.22 + rng() * 0.2 : 0.5 + rng() * 0.42;
        const sr = Math.sqrt(Math.max(0, 1 - u * u));
        const px = lobe.center.x + sr * Math.cos(th) * lobe.radius * radScale;
        const py = lobe.center.y + u * lobe.radius * radScale * 0.68;
        const pz = lobe.center.z + sr * Math.sin(th) * lobe.radius * radScale;
        bucket.push({
          x: px, y: py, z: pz,
          rotX: (rng() - 0.5) * 0.6, rotY: rng() * Math.PI * 2, rotZ: (rng() - 0.5) * 0.6,
          scale: lobe.radius * (0.98 + rng() * 0.34),
          cx: globalCenter.x, cy: globalCenter.y, cz: globalCenter.z,
          heightT: Math.max(0, Math.min(1, (py - minY) / spanY)),
          ao: 0.45 + radScale * 0.55,
          phase: treePhase,
          tr, tg, tb,
        });
      }
      if (fruitList) {
        for (let f = 0; f < 3; f++) {
          const fa = rng() * Math.PI * 2;
          const fr = lobe.radius * (0.62 + rng() * 0.25);
          fruitList.push({
            x: lobe.center.x + Math.cos(fa) * fr,
            y: lobe.center.y + (rng() - 0.55) * lobe.radius * 0.72,
            z: lobe.center.z + Math.sin(fa) * fr,
            s: 0.78 + rng() * 0.44,
          });
        }
      }
    }
    registerSpot(pt.x, pt.z);
    speciesCounts[type]++;
  };

  // --- #6 Cây Hoa Trắng (Meadow & around village/wall foot) ---
  for (let i = 0; i < 1800 && speciesCounts.whiteBlossom < 90; i++) {
    const x = (seededHash(i * 11 + 101) - 0.5) * 1900;
    const z = (seededHash(i * 17 + 203) - 0.5) * 1900;
    const b = getBiomeAt(x, z, seed).id;
    if (b !== 'meadow' && b !== 'wetland') continue;
    const pt = isValidFloraPoint(x, z, { minH: SEA_LEVEL + 2.0, maxH: 26.0, checkSpacing: 12.0 });
    if (!pt) continue;
    addClusterTree(pt, 'whiteBlossom', 1.28 + seededHash(i * 23) * 0.45, i + 1000);
  }

  // --- #7 Cây Phượng Tím (Jacaranda: Giant Banyan approach & western hills) ---
  for (let i = 0; i < 1400 && speciesCounts.jacaranda < 75; i++) {
    const nearBanyan = i < 900;
    let x, z;
    if (nearBanyan) {
      const a = seededHash(i * 13 + 307) * Math.PI * 2;
      const r = 42 + seededHash(i * 29 + 409) * 210;
      x = WINDRISE_TREE.x + Math.cos(a) * r;
      z = WINDRISE_TREE.z + Math.sin(a) * r;
    } else {
      x = -460 + (seededHash(i * 19 + 503) - 0.5) * 620;
      z = 360 + (seededHash(i * 31 + 601) - 0.5) * 580;
    }
    const pt = isValidFloraPoint(x, z, { minH: SEA_LEVEL + 2.2, maxH: 38.0, checkSpacing: 11.5 });
    if (!pt) continue;
    addClusterTree(pt, 'jacaranda', 1.32 + seededHash(i * 37) * 0.45, i + 2000, null, true);
  }

  // --- #8, #9, #10 Cây Táo, Cây Cam, Cây Lê (Orchards near Springvale & Dawn Winery outskirts) ---
  const orchardHubs = [
    { x: springvaleV.x - 108, z: springvaleV.z - 22, r: 58 },
    { x: springvaleV.x + 112, z: springvaleV.z + 24, r: 56 },
    { x: vineyardV.x - 98, z: vineyardV.z + 10, r: 54 },
    { x: vineyardV.x + 98, z: vineyardV.z + 22, r: 52 },
  ];
  const fruitSpecs = [
    { key: 'appleTree', fruitList: fruitBuckets.apple, target: 48, seedBase: 3000 },
    { key: 'orangeTree', fruitList: fruitBuckets.orange, target: 44, seedBase: 4000 },
    { key: 'pearTree', fruitList: fruitBuckets.pear, target: 44, seedBase: 5000 },
  ];
  for (let sIdx = 0; sIdx < fruitSpecs.length; sIdx++) {
    const fs = fruitSpecs[sIdx];
    for (let i = 0; i < 1200 && speciesCounts[fs.key] < fs.target; i++) {
      const hub = orchardHubs[(i + sIdx) % orchardHubs.length];
      const a = seededHash(i * 23 + sIdx * 97 + 701) * Math.PI * 2;
      const r = 10 + seededHash(i * 41 + sIdx * 53) * hub.r;
      const pt = isValidFloraPoint(hub.x + Math.cos(a) * r, hub.z + Math.sin(a) * r, {
        minH: SEA_LEVEL + 1.8, maxH: 26.0, roadPad: 7.0, pathPad: 5.5, checkSpacing: 8.8, allowNearVillage: true,
      });
      if (!pt) continue;
      addClusterTree(pt, fs.key, 0.96 + seededHash(i * 19 + sIdx) * 0.34, i + fs.seedBase, fs.fruitList);
    }
  }

  // --- #12 Cây Tùng (Bonsai S-curve trunk + 4-5 layered flat green pads on rocky heights & ruins) ---
  const ruinHubs = WORLD_POIS.filter((p) => p.type === 'ruin' || p.type === 'dungeon' || p.id === 'abandoned_watchtower');
  for (let i = 0; i < 2200 && speciesCounts.bonsaiPine < 48; i++) {
    let x, z;
    if (i < 900) {
      const r = ruinHubs[i % ruinHubs.length];
      const a = seededHash(i * 17 + 811) * Math.PI * 2;
      const d = 18 + seededHash(i * 31 + 829) * 65;
      x = r.x + Math.cos(a) * d;
      z = r.z + Math.sin(a) * d;
    } else {
      x = (seededHash(i * 13 + 853) - 0.5) * 2100;
      z = (seededHash(i * 29 + 877) - 0.5) * 2100;
    }
    const pt = isValidFloraPoint(x, z, { minH: i < 900 ? SEA_LEVEL + 2.5 : 24.0, maxH: 66.0, checkSpacing: 11.5 });
    if (!pt) continue;
    const rng = createSeededRng(seed + 6000 + i);
    const s = 1.05 + rng() * 0.55;
    const rot = rng() * Math.PI * 2;
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const toW = (lx, ly, lz) => new THREE.Vector3(pt.x + lx * cs - lz * sn, pt.y + ly, pt.z + lx * sn + lz * cs);
    // Distinct S-curved bonsai trunk
    const sPts = [
      toW(0, -0.35, 0),
      toW(0.95 * s, 1.35 * s, 0.2 * s),
      toW(-0.65 * s, 2.85 * s, -0.3 * s),
      toW(0.55 * s, 4.15 * s, 0.15 * s),
      toW(-0.15 * s, 5.0 * s, 0),
    ];
    woodParts.push(normalizeWoodGeo(buildTaperedBranch(sPts, [0.46 * s, 0.34 * s, 0.25 * s, 0.18 * s, 0.1 * s], 5, 0.5, pt.y), 0x4f3524, pt.y, 0.7));
    // 5 flat staggered horizontal green pads
    const padAnchors = [
      { p: toW(1.55 * s, 1.9 * s, 0.35 * s), r: 1.45 * s },
      { p: toW(-1.35 * s, 3.0 * s, -0.45 * s), r: 1.35 * s },
      { p: toW(1.25 * s, 4.0 * s, 0.45 * s), r: 1.25 * s },
      { p: toW(-0.8 * s, 4.4 * s, 0.9 * s), r: 1.05 * s },
      { p: toW(-0.1 * s, 5.25 * s, 0), r: 1.4 * s },
    ];
    for (const pad of padAnchors) {
      woodParts.push(normalizeWoodGeo(buildTaperedBranch([sPts[2], pad.p], [0.16 * s, 0.08 * s], 4, 0.5, pt.y), 0x4a3120));
      for (let c = 0; c < 4; c++) {
        const ang = (c / 4) * Math.PI * 2 + rng() * 0.6;
        const dist = pad.r * 0.36;
        leafBuckets.bonsaiPine.push({
          x: pad.p.x + Math.cos(ang) * dist,
          y: pad.p.y + (c % 2) * 0.14 * s,
          z: pad.p.z + Math.sin(ang) * dist,
          rotX: Math.PI * 0.44 + (rng() - 0.5) * 0.18,
          rotY: rng() * Math.PI * 2,
          rotZ: (rng() - 0.5) * 0.16,
          scale: pad.r * (0.9 + rng() * 0.28),
          cx: pt.x, cy: pt.y + 3.2 * s, cz: pt.z,
          heightT: Math.min(1, (pad.p.y - pt.y) / (5.6 * s)),
          ao: 0.65 + (c % 2) * 0.25,
          phase: rng(),
          tr: 0.95, tg: 1.0, tb: 0.95,
        });
      }
    }
    registerSpot(pt.x, pt.z);
    speciesCounts.bonsaiPine++;
  }

  // --- #13 Cây Dừa (Curved TubeGeometry trunk leaning OUT toward ocean + 8 curved fronds + coconut cluster!) ---
  const buildPalmAt = (pt, idxSeed) => {
    const rng = createSeededRng(seed + 7000 + idxSeed);
    const h = 8.6 + rng() * 4.2;
    // Lean strictly outward toward the sea!
    const outX = pt.x;
    const outZ = pt.z;
    const outLen = Math.max(1, Math.hypot(outX, outZ));
    const dx = outX / outLen + (rng() - 0.5) * 0.22;
    const dz = outZ / outLen + (rng() - 0.5) * 0.22;
    const leanAmt = 1.9 + rng() * 1.9;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(pt.x, pt.y - 0.45, pt.z),
      new THREE.Vector3(pt.x + dx * leanAmt * 0.22, pt.y + h * 0.34, pt.z + dz * leanAmt * 0.22),
      new THREE.Vector3(pt.x + dx * leanAmt * 0.62, pt.y + h * 0.72, pt.z + dz * leanAmt * 0.62),
      new THREE.Vector3(pt.x + dx * leanAmt, pt.y + h, pt.z + dz * leanAmt),
    ]);
    const tube = new THREE.TubeGeometry(curve, 9, 0.28, 6, false);
    // Taper trunk toward crown + subtle horizontal bark rings
    const posA = tube.attributes.position;
    for (let v = 0; v < posA.count; v++) {
      const vy = posA.getY(v);
      const t = Math.max(0, Math.min(1, (vy - pt.y) / h));
      const cPt = curve.getPoint(t);
      const ring = 1.0 + Math.sin(t * Math.PI * 16.0) * 0.08;
      const taper = (1.18 - t * 0.52) * ring;
      posA.setXYZ(
        v,
        cPt.x + (posA.getX(v) - cPt.x) * taper,
        vy,
        cPt.z + (posA.getZ(v) - cPt.z) * taper
      );
    }
    tube.computeVertexNormals();
    woodParts.push(normalizeWoodGeo(tube, 0x8f6b4a, pt.y, 0.15));

    const crown = curve.getPoint(1.0);
    const frondCount = 8;
    for (let f = 0; f < frondCount; f++) {
      const ang = (f / frondCount) * Math.PI * 2 + rng() * 0.3;
      palmFronds.push({
        x: crown.x, y: crown.y - 0.15, z: crown.z,
        rotY: ang,
        rotX: -0.25 + (f % 2) * 0.35 + (rng() - 0.5) * 0.14,
        scale: 0.92 + rng() * 0.34,
      });
    }
    // 3 hanging coconuts clustered directly beneath crown
    for (let c = 0; c < 3; c++) {
      const ca = (c / 3) * Math.PI * 2 + rng();
      coconutClusters.push({
        x: crown.x + Math.cos(ca) * 0.38,
        y: crown.y - 0.42 - (c % 2) * 0.12,
        z: crown.z + Math.sin(ca) * 0.38,
        s: 0.95 + rng() * 0.2,
      });
    }
    registerSpot(pt.x, pt.z);
    speciesCounts.palm++;
  };

  // NE sandy coast + Lighthouse Cape beaches
  for (let i = 0; i < 2400 && speciesCounts.palm < 72; i++) {
    let x, z;
    if (i < 1100) {
      // Mũi Hải Đăng coastal flanks
      const a = seededHash(i * 19 + 911) * Math.PI * 2;
      const r = 32 + seededHash(i * 37 + 929) * 115;
      x = 150 + Math.cos(a) * r;
      z = 880 + Math.sin(a) * r;
    } else {
      // NE & East/South sandy beaches
      x = 460 + seededHash(i * 13 + 941) * 760;
      z = -780 + seededHash(i * 23 + 953) * 1280;
    }
    const pt = isValidFloraPoint(x, z, { minH: SEA_LEVEL + 1.45, maxH: 10.5, roadPad: 7.5, pathPad: 6.0, checkSpacing: 9.0, allowNearLighthouse: false });
    if (!pt) continue;
    buildPalmAt(pt, i);
  }

  // --- #14 Cây Chuối (Stout pseudostem + 7 broad split banana leaves + 1 hanging yellow banana bunch!) ---
  const buildBananaAt = (pt, idxSeed) => {
    const rng = createSeededRng(seed + 8000 + idxSeed);
    const h = 3.1 + rng() * 1.1;
    const stem = new THREE.CylinderGeometry(0.22, 0.36, h + 0.4, 6);
    stem.translate(pt.x, pt.y + h * 0.5 - 0.15, pt.z);
    woodParts.push(normalizeWoodGeo(stem, 0x5c8032, pt.y, 0.3));
    const topY = pt.y + h;
    const leafCount = 7;
    for (let l = 0; l < leafCount; l++) {
      const a = (l / leafCount) * Math.PI * 2 + rng() * 0.32;
      bananaLeaves.push({
        x: pt.x, y: topY - 0.08, z: pt.z,
        rotY: a,
        rotX: -0.35 + (l % 2) * 0.25 + (rng() - 0.5) * 0.12,
        scale: 0.85 + rng() * 0.35,
      });
    }
    // Single golden hanging banana bunch beneath crown
    const ba = rng() * Math.PI * 2;
    bananaBunches.push({
      x: pt.x + Math.cos(ba) * 0.52,
      y: topY - 0.55,
      z: pt.z + Math.sin(ba) * 0.52,
      rotY: ba,
    });
    registerSpot(pt.x, pt.z);
    speciesCounts.banana++;
  };

  for (let i = 0; i < 2000 && speciesCounts.banana < 56; i++) {
    let x, z;
    if (i < 900) {
      // Near warm banks by Springvale & main river
      const rz = 460 + seededHash(i * 17 + 1103) * 440;
      const rx = getMainRiverCenterX(rz, seed);
      const side = seededHash(i * 23) > 0.5 ? 1 : -1;
      x = rx + side * (22 + seededHash(i * 29) * 52);
      z = rz;
    } else {
      // Warm Wetland stream & pond banks
      const rx = -980 + seededHash(i * 13 + 1117) * 520;
      const rz = getWestRiverCenterZ(rx, seed);
      const side = seededHash(i * 31) > 0.5 ? 1 : -1;
      x = rx;
      z = rz + side * (22 + seededHash(i * 41) * 55);
    }
    const pt = isValidFloraPoint(x, z, { minH: SEA_LEVEL + 1.45, maxH: 13.5, roadPad: 7.0, pathPad: 5.0, riverMinDist: 2.2, checkSpacing: 7.5 });
    if (!pt) continue;
    buildBananaAt(pt, i);
  }

  // --- #15 Cây Liễu (Leaning gnarly trunk + soft crown + 10 swaying hanging curtain planes!) ---
  const buildWillowAt = (pt, idxSeed) => {
    const rng = createSeededRng(seed + 9000 + idxSeed);
    const s = 1.15 + rng() * 0.4;
    const h = 4.6 * s;
    const lean = 1.1 * s;
    const la = rng() * Math.PI * 2;
    const trunkPts = [
      new THREE.Vector3(pt.x, pt.y - 0.35, pt.z),
      new THREE.Vector3(pt.x + Math.cos(la) * lean * 0.55, pt.y + h * 0.52, pt.z + Math.sin(la) * lean * 0.55),
      new THREE.Vector3(pt.x + Math.cos(la) * lean, pt.y + h, pt.z + Math.sin(la) * lean),
    ];
    woodParts.push(normalizeWoodGeo(buildTaperedBranch(trunkPts, [0.56 * s, 0.38 * s, 0.24 * s], 6, 0.45, pt.y), 0x57402c, pt.y, 0.65));

    const crown = trunkPts[2];
    const crownRadius = 3.2 * s;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + rng() * 0.4;
      const dist = i === 0 ? 0.3 : crownRadius * 0.48;
      leafBuckets.willow.push({
        x: crown.x + Math.cos(a) * dist,
        y: crown.y + (i === 0 ? 1.4 : 0.4) * s,
        z: crown.z + Math.sin(a) * dist,
        rotX: (rng() - 0.5) * 0.4,
        rotY: rng() * Math.PI * 2,
        rotZ: (rng() - 0.5) * 0.4,
        scale: crownRadius * 0.92,
        cx: crown.x, cy: crown.y + 0.5 * s, cz: crown.z,
        heightT: i === 0 ? 0.9 : 0.55,
        ao: 0.72,
        phase: rng(),
        tr: 0.95, tg: 1.0, tb: 0.92,
      });
    }
    // 10 hanging weeping curtain ribbons draping down near the ground
    for (let c = 0; c < 10; c++) {
      const a = (c / 10) * Math.PI * 2 + rng() * 0.2;
      const dr = crownRadius * (0.58 + rng() * 0.34);
      const dropH = Math.min(crown.y - pt.y - 0.2, 4.4 * s + rng() * 1.4 * s);
      willowCurtains.push({
        x: crown.x + Math.cos(a) * dr,
        y: crown.y - dropH * 0.5 + 0.25 * s,
        z: crown.z + Math.sin(a) * dr,
        rotY: -a + Math.PI * 0.5,
        w: 1.9 * s,
        h: Math.max(2.6, dropH),
      });
    }
    registerSpot(pt.x, pt.z);
    speciesCounts.willow++;
  };

  for (let i = 0; i < 2400 && speciesCounts.willow < 64; i++) {
    let x, z;
    if (i < 1100) {
      // Along main river & pond
      const rz = -350 + seededHash(i * 17 + 1201) * 1200;
      const rx = getMainRiverCenterX(rz, seed);
      const side = seededHash(i * 23) > 0.5 ? 1 : -1;
      x = rx + side * (17 + seededHash(i * 29) * 19);
      z = rz;
    } else if (i < 1900) {
      // Along west river & wetland pond
      const rx = -1020 + seededHash(i * 13 + 1223) * 560;
      const rz = getWestRiverCenterZ(rx, seed);
      const side = seededHash(i * 31) > 0.5 ? 1 : -1;
      x = rx;
      z = rz + side * (18 + seededHash(i * 37) * 24);
    } else {
      // Outer shoreline of Cider Lake
      const a = seededHash(i * 41 + 1237) * Math.PI * 2;
      const r = 460 + seededHash(i * 43) * 90;
      x = Math.cos(a) * r;
      z = -80 + Math.sin(a) * r;
    }
    const pt = isValidFloraPoint(x, z, { minH: SEA_LEVEL + 1.42, maxH: 14.0, roadPad: 7.5, pathPad: 5.5, riverMinDist: 2.0, checkSpacing: 11.0 });
    if (!pt) continue;
    buildWillowAt(pt, i);
  }

  // --- #16 Cây Tử Đằng (Wisteria: wide arching limbs + green canopy + cascading purple/white flower ribbons!) ---
  const buildWisteriaAt = (pt, idxSeed) => {
    const rng = createSeededRng(seed + 10000 + idxSeed);
    const s = 1.15 + rng() * 0.38;
    const h = 4.2 * s;
    const trunkPts = [
      new THREE.Vector3(pt.x, pt.y - 0.35, pt.z),
      new THREE.Vector3(pt.x + (rng() - 0.5) * 0.9 * s, pt.y + h * 0.55, pt.z + (rng() - 0.5) * 0.9 * s),
      new THREE.Vector3(pt.x + (rng() - 0.5) * 0.6 * s, pt.y + h, pt.z + (rng() - 0.5) * 0.6 * s),
    ];
    woodParts.push(normalizeWoodGeo(buildTaperedBranch(trunkPts, [0.5 * s, 0.34 * s, 0.22 * s], 6, 0.45, pt.y), 0x5c4132, pt.y, 0.5));
    const crown = trunkPts[2];
    const spread = 3.1 * s;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + rng() * 0.5;
      const endPt = crown.clone().add(new THREE.Vector3(Math.cos(a) * spread, 0.5 * s, Math.sin(a) * spread));
      woodParts.push(normalizeWoodGeo(buildTaperedBranch([crown, endPt], [0.2 * s, 0.08 * s], 4, 0.5, pt.y), 0x5a4030));
      leafBuckets.wisteria.push({
        x: endPt.x, y: endPt.y + 0.5 * s, z: endPt.z,
        rotX: (rng() - 0.5) * 0.4, rotY: rng() * Math.PI * 2, rotZ: (rng() - 0.5) * 0.4,
        scale: 2.35 * s,
        cx: crown.x, cy: crown.y + 0.6 * s, cz: crown.z,
        heightT: 0.72, ao: 0.75, phase: rng(),
        tr: 0.96, tg: 1.0, tb: 0.94,
      });
    }
    leafBuckets.wisteria.push({
      x: crown.x, y: crown.y + 1.4 * s, z: crown.z,
      rotX: 0.1, rotY: rng() * Math.PI * 2, rotZ: 0.1,
      scale: 2.8 * s,
      cx: crown.x, cy: crown.y + 0.6 * s, cz: crown.z,
      heightT: 0.95, ao: 0.9, phase: rng(),
      tr: 0.98, tg: 1.0, tb: 0.95,
    });
    // 10 cascading purple/white raceme ribbons hanging beneath canopy
    for (let c = 0; c < 10; c++) {
      const a = (c / 10) * Math.PI * 2 + rng() * 0.25;
      const dr = spread * (0.45 + rng() * 0.52);
      const dropH = 2.6 * s + rng() * 1.4 * s;
      wisteriaRibbons.push({
        x: crown.x + Math.cos(a) * dr,
        y: crown.y + 0.2 * s - dropH * 0.5,
        z: crown.z + Math.sin(a) * dr,
        rotY: -a + Math.PI * 0.5,
        w: 1.35 * s,
        h: dropH,
      });
    }
    registerSpot(pt.x, pt.z);
    speciesCounts.wisteria++;
  };

  for (let i = 0; i < 1600 && speciesCounts.wisteria < 58; i++) {
    let x, z;
    if (i < 950) {
      // Giant Banyan romantic corridor & approach
      const a = seededHash(i * 19 + 1301) * Math.PI * 2;
      const r = 34 + seededHash(i * 23 + 1319) * 190;
      x = WINDRISE_TREE.x + Math.cos(a) * r;
      z = WINDRISE_TREE.z + Math.sin(a) * r;
    } else {
      // Western scenic hillsides
      x = -520 + (seededHash(i * 29 + 1327) - 0.5) * 480;
      z = 320 + (seededHash(i * 37 + 1361) - 0.5) * 460;
    }
    const pt = isValidFloraPoint(x, z, { minH: SEA_LEVEL + 2.0, maxH: 34.0, checkSpacing: 11.2 });
    if (!pt) continue;
    buildWisteriaAt(pt, i);
  }

  // --- #17 Cây Tre (Clumps of 6-9 hollow jointed bamboo stalks + pointed leaf tufts at upper 1/3!) ---
  const buildBambooClumpAt = (pt, idxSeed) => {
    const rng = createSeededRng(seed + 11000 + idxSeed);
    const stalkCount = 6 + Math.floor(rng() * 4);
    for (let st = 0; st < stalkCount; st++) {
      const sa = rng() * Math.PI * 2;
      const sr = 0.25 + rng() * 1.45;
      const bx = pt.x + Math.cos(sa) * sr;
      const bz = pt.z + Math.sin(sa) * sr;
      const by = getTerrainHeight(bx, bz, seed);
      const h = 7.5 + rng() * 4.2;
      const leanX = (rng() - 0.5) * 1.2;
      const leanZ = (rng() - 0.5) * 1.2;
      const segs = 4;
      const pts = [];
      const rads = [];
      for (let k = 0; k <= segs; k++) {
        const t = k / segs;
        pts.push(new THREE.Vector3(bx + leanX * t * t, by - 0.25 + h * t, bz + leanZ * t * t));
        rads.push(0.115 * (1.0 - t * 0.42));
      }
      const bCol = st % 2 === 0 ? 0x6ea342 : 0x93bd53; // Fresh bamboo green & pale yellow-green
      woodParts.push(normalizeWoodGeo(buildTaperedBranch(pts, rads, 5, 0.85, by, '#ffffff'), bCol));
      // Joint node rings along stalk
      for (let k = 1; k < segs; k++) {
        const np = pts[k];
        const ring = new THREE.CylinderGeometry(rads[k] * 1.38, rads[k] * 1.38, 0.08, 5);
        ring.translate(np.x, np.y, np.z);
        woodParts.push(normalizeWoodGeo(ring, 0x3b6327));
      }
      // Pointed bamboo leaf tufts in upper 1/3
      for (let l = 0; l < 3; l++) {
        const lt = 0.68 + (l / 3) * 0.3;
        const lp = new THREE.Vector3(bx + leanX * lt * lt, by + h * lt, bz + leanZ * lt * lt);
        bambooLeaves.push({
          x: lp.x + (rng() - 0.5) * 0.4,
          y: lp.y,
          z: lp.z + (rng() - 0.5) * 0.4,
          rotY: rng() * Math.PI * 2,
          scale: 1.5 + rng() * 0.65,
        });
      }
    }
    registerSpot(pt.x, pt.z);
    speciesCounts.bamboo++;
  };

  for (let i = 0; i < 1800 && speciesCounts.bamboo < 62; i++) {
    let x, z;
    if (i < 850) {
      // Hillside behind Giant Banyan (east/south-east slopes)
      const a = -0.3 + seededHash(i * 17 + 1409) * 2.2;
      const r = 38 + seededHash(i * 23 + 1423) * 140;
      x = WINDRISE_TREE.x + Math.cos(a) * r;
      z = WINDRISE_TREE.z + Math.sin(a) * r;
    } else {
      // Bamboo groves lining river corridors
      const rz = -180 + seededHash(i * 13 + 1451) * 900;
      const rx = getMainRiverCenterX(rz, seed);
      const side = seededHash(i * 29) > 0.5 ? 1 : -1;
      x = rx + side * (19 + seededHash(i * 31) * 32);
      z = rz;
    }
    const pt = isValidFloraPoint(x, z, { minH: SEA_LEVEL + 1.5, maxH: 28.0, roadPad: 7.5, pathPad: 5.5, riverMinDist: 2.2, checkSpacing: 9.5 });
    if (!pt) continue;
    buildBambooClumpAt(pt, i);
  }

  // ========================================================================
  // GROUP C: 7 SPECIES ON ONE 512x512 SPRITE ATLAS (1 SINGLE DRAW CALL + 140m LOD!)
  // ========================================================================
  const pushGroupC = (slotCol, slotRow, key, x, y, z, scale, phase) => {
    groupCItems.push({
      uOff: slotCol * 0.25,
      vOff: slotRow === 0 ? 0.5 : 0.0,
      x, y, z,
      rotY: phase * Math.PI * 2,
      scale,
      phase,
    });
    speciesCounts[key]++;
  };

  // #18 Cây Hoa Hồng (Rose — meadow paths, village outskirts, Giant Banyan fringe)
  for (let i = 0; i < 1600 && speciesCounts.rose < 340; i++) {
    const x = (seededHash(i * 13 + 2111) - 0.5) * 1700;
    const z = (seededHash(i * 17 + 2129) - 0.5) * 1700;
    const b = getBiomeAt(x, z, seed).id;
    if (b !== 'meadow') continue;
    const pt = isValidFloraPoint(x, z, { minH: SEA_LEVEL + 1.6, maxH: 28.0, roadPad: 6.2, pathPad: 4.2, checkSpacing: 0, allowNearVillage: true });
    if (!pt) continue;
    pushGroupC(0, 0, 'rose', pt.x, pt.y - 0.04, pt.z, 1.35 + seededHash(i * 23) * 0.65, seededHash(i * 29));
  }

  // #19 Hoa Hướng Dương (Sunflower — golden fields near Dawn Winery & Springvale!)
  const sunFields = [
    { x: vineyardV.x - 86, z: vineyardV.z + 44, r: 46 },
    { x: vineyardV.x + 88, z: vineyardV.z - 22, r: 44 },
    { x: springvaleV.x - 82, z: springvaleV.z + 52, r: 48 },
    { x: springvaleV.x + 90, z: springvaleV.z - 38, r: 46 },
  ];
  for (let i = 0; i < 1400 && speciesCounts.sunflower < 360; i++) {
    const f = sunFields[i % sunFields.length];
    const a = seededHash(i * 19 + 2203) * Math.PI * 2;
    const r = Math.sqrt(seededHash(i * 31 + 2213)) * f.r;
    const pt = isValidFloraPoint(f.x + Math.cos(a) * r, f.z + Math.sin(a) * r, {
      minH: SEA_LEVEL + 1.6, maxH: 26.0, roadPad: 6.2, pathPad: 4.2, checkSpacing: 0, allowNearVillage: true,
    });
    if (!pt) continue;
    pushGroupC(1, 0, 'sunflower', pt.x, pt.y - 0.05, pt.z, 1.7 + seededHash(i * 37) * 0.85, seededHash(i * 41));
  }

  // #20 Hoa Cúc (Daisy — meadow & trail margins)
  for (let i = 0; i < 1800 && speciesCounts.daisy < 420; i++) {
    const x = (seededHash(i * 11 + 2309) - 0.5) * 1800;
    const z = (seededHash(i * 23 + 2333) - 0.5) * 1800;
    const b = getBiomeAt(x, z, seed).id;
    if (b !== 'meadow' && b !== 'autumn') continue;
    const pt = isValidFloraPoint(x, z, { minH: SEA_LEVEL + 1.5, maxH: 30.0, roadPad: 6.0, pathPad: 4.0, checkSpacing: 0 });
    if (!pt) continue;
    pushGroupC(2, 0, 'daisy', pt.x, pt.y - 0.03, pt.z, 1.15 + seededHash(i * 29) * 0.65, seededHash(i * 43));
  }

  // #21 Cây Cẩm Tú Cầu (Hydrangea — shaded stream & riverbanks)
  for (let i = 0; i < 1600 && speciesCounts.hydrangea < 300; i++) {
    let x, z;
    if (i < 900) {
      const rz = -420 + seededHash(i * 17 + 2411) * 1240;
      const rx = getMainRiverCenterX(rz, seed);
      x = rx + (seededHash(i * 23) > 0.5 ? 1 : -1) * (15 + seededHash(i * 29) * 26);
      z = rz;
    } else {
      const rx = -1020 + seededHash(i * 13 + 2423) * 560;
      const rz = getWestRiverCenterZ(rx, seed);
      x = rx;
      z = rz + (seededHash(i * 31) > 0.5 ? 1 : -1) * (15 + seededHash(i * 37) * 28);
    }
    const pt = isValidFloraPoint(x, z, { minH: SEA_LEVEL + 1.4, maxH: 20.0, roadPad: 6.0, pathPad: 4.0, riverMinDist: 1.5, checkSpacing: 0 });
    if (!pt) continue;
    pushGroupC(3, 0, 'hydrangea', pt.x, pt.y - 0.05, pt.z, 1.45 + seededHash(i * 41) * 0.72, seededHash(i * 47));
  }

  // #22 Cỏ Lau (Reed — damp lake, river, wetland & coastal edges)
  for (let i = 0; i < 2400 && speciesCounts.reed < 560; i++) {
    let x, z;
    const mod = i % 3;
    if (mod === 0) {
      const rz = -460 + seededHash(i * 17 + 2503) * 1320;
      x = getMainRiverCenterX(rz, seed) + (seededHash(i * 23) > 0.5 ? 1 : -1) * (13.5 + seededHash(i * 29) * 11);
      z = rz;
    } else if (mod === 1) {
      const rx = -1040 + seededHash(i * 13 + 2521) * 580;
      x = rx;
      z = getWestRiverCenterZ(rx, seed) + (seededHash(i * 31) > 0.5 ? 1 : -1) * (13.5 + seededHash(i * 37) * 12);
    } else {
      x = 150 + (seededHash(i * 19 + 2539) - 0.5) * 900;
      z = 740 + seededHash(i * 41 + 2551) * 320;
    }
    const pt = isValidFloraPoint(x, z, { minH: SEA_LEVEL + 1.4, maxH: 9.0, roadPad: 5.5, pathPad: 3.8, riverMinDist: 0.6, checkSpacing: 0 });
    if (!pt) continue;
    pushGroupC(0, 1, 'reed', pt.x, pt.y - 0.05, pt.z, 1.9 + seededHash(i * 43) * 1.1, seededHash(i * 53));
  }

  // #23 Bụi Hoa Dại (Wildflower — clustered open meadow & trail edges)
  for (let i = 0; i < 1800 && speciesCounts.wildflower < 400; i++) {
    const x = (seededHash(i * 17 + 2609) - 0.5) * 2000;
    const z = (seededHash(i * 23 + 2621) - 0.5) * 2000;
    if (fbm2D(x * 0.01, z * 0.01, seed + 44) < 0.44 && i < 1200) continue;
    const pt = isValidFloraPoint(x, z, { minH: SEA_LEVEL + 1.5, maxH: 32.0, roadPad: 6.0, pathPad: 4.0, checkSpacing: 0 });
    if (!pt) continue;
    pushGroupC(1, 1, 'wildflower', pt.x, pt.y - 0.04, pt.z, 1.3 + seededHash(i * 31) * 0.72, seededHash(i * 59));
  }

  // #24 Bụi Cỏ Xanh (Green bush w/ pale blue flowers — meadow, coast, wetland edges)
  for (let i = 0; i < 1800 && speciesCounts.grassBush < 420; i++) {
    const x = (seededHash(i * 19 + 2707) - 0.5) * 2100;
    const z = (seededHash(i * 29 + 2719) - 0.5) * 2100;
    const pt = isValidFloraPoint(x, z, { minH: SEA_LEVEL + 1.45, maxH: 36.0, roadPad: 6.0, pathPad: 4.0, checkSpacing: 0 });
    if (!pt) continue;
    pushGroupC(2, 1, 'grassBush', pt.x, pt.y - 0.04, pt.z, 1.25 + seededHash(i * 37) * 0.85, seededHash(i * 61));
  }

  // ========================================================================
  // ASSEMBLE INSTANCED MESHES (ULTRA-LOW DRAW CALLS!)
  // ========================================================================
  const dummy = new THREE.Object3D();

  // 1. Single merged wood Mesh for ALL 11 new woody/special species (1 draw call!)
  if (woodParts.length > 0) {
    const mergedWood = mergeGeometries(woodParts, false);
    for (const p of woodParts) p.dispose();
    if (mergedWood) {
      const woodMat = new THREE.MeshLambertMaterial({ vertexColors: true, color: 0xffffff });
      const woodMesh = new THREE.Mesh(mergedWood, woodMat);
      woodMesh.name = 'flora24_wood_trunks';
      group.add(woodMesh);
      disposables.push(mergedWood, woodMat);
    }
  }

  // 2. Group A + bonsai/willow/wisteria foliage InstancedMeshes
  const leafCardGeo = createLeafCardGeometry(1.0, 0.0);
  disposables.push(leafCardGeo);

  const buildCanopyBucket = (variant, cards, tex) => {
    if (cards.length === 0) return;
    const geo = leafCardGeo.clone();
    const mat = createFoliageMaterial(tex, variant);
    const mesh = new THREE.InstancedMesh(geo, mat, cards.length);
    mesh.name = `flora24_canopy_${variant}`;
    mesh.frustumCulled = false;

    const centers = new Float32Array(cards.length * 3);
    const infos = new Float32Array(cards.length * 3);
    const tints = new Float32Array(cards.length * 3);
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.order = 'XYZ';
      dummy.rotation.set(c.rotX, c.rotY, c.rotZ);
      dummy.scale.setScalar(c.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      centers[i * 3] = c.cx; centers[i * 3 + 1] = c.cy; centers[i * 3 + 2] = c.cz;
      infos[i * 3] = c.heightT; infos[i * 3 + 1] = c.ao; infos[i * 3 + 2] = c.phase;
      tints[i * 3] = c.tr; tints[i * 3 + 1] = c.tg; tints[i * 3 + 2] = c.tb;
    }
    geo.setAttribute('aCanopyCenter', new THREE.InstancedBufferAttribute(centers, 3));
    geo.setAttribute('aCrownInfo', new THREE.InstancedBufferAttribute(infos, 3));
    geo.setAttribute('aLeafTint', new THREE.InstancedBufferAttribute(tints, 3));
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
    disposables.push(geo, mat);
    windMats.push(mat);
    syncedMats.push(mat);
  };

  buildCanopyBucket('whiteBlossom', leafBuckets.whiteBlossom, whiteFlowerTex);
  buildCanopyBucket('jacaranda', leafBuckets.jacaranda, leafTex);
  buildCanopyBucket('appleTree', leafBuckets.appleTree, leafTex);
  buildCanopyBucket('orangeTree', leafBuckets.orangeTree, leafTex);
  buildCanopyBucket('pearTree', leafBuckets.pearTree, leafTex);
  buildCanopyBucket('bonsaiPine', leafBuckets.bonsaiPine, leafTex);
  buildCanopyBucket('willow', leafBuckets.willow, leafTex);
  buildCanopyBucket('wisteria', leafBuckets.wisteria, leafTex);

  // 3. Sub-instanced fruits (Apple #d9342c, Orange #f59a1a, Pear #cde04b)
  const buildFruitBatch = (name, items, colorHex, sx, sy, sz) => {
    if (items.length === 0) return;
    const geo = new THREE.IcosahedronGeometry(0.32, 0);
    geo.scale(sx, sy, sz);
    const mat = new THREE.MeshLambertMaterial({ color: colorHex });
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    mesh.name = name;
    for (let i = 0; i < items.length; i++) {
      const f = items[i];
      dummy.position.set(f.x, f.y, f.z);
      dummy.rotation.set(0, f.s * 3.1, 0);
      dummy.scale.setScalar(f.s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
    disposables.push(geo, mat);
  };
  buildFruitBatch('flora24_apples', fruitBuckets.apple, 0xd9342c, 1.0, 0.96, 1.0);
  buildFruitBatch('flora24_oranges', fruitBuckets.orange, 0xf59a1a, 0.96, 0.96, 0.96);
  buildFruitBatch('flora24_pears', fruitBuckets.pear, 0xcde04b, 0.85, 1.28, 0.85);
  buildFruitBatch('flora24_coconuts', coconutClusters, 0x5c3c24, 1.15, 1.25, 1.15);

  // Banana hanging yellow bunches
  if (bananaBunches.length > 0) {
    const bGeo = new THREE.ConeGeometry(0.28, 0.92, 6);
    bGeo.rotateX(Math.PI);
    const bMat = new THREE.MeshLambertMaterial({ color: 0xf2c933 });
    const bMesh = new THREE.InstancedMesh(bGeo, bMat, bananaBunches.length);
    bMesh.name = 'flora24_banana_bunches';
    for (let i = 0; i < bananaBunches.length; i++) {
      const b = bananaBunches[i];
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.rotY, 0.14);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bMesh.setMatrixAt(i, dummy.matrix);
    }
    bMesh.instanceMatrix.needsUpdate = true;
    group.add(bMesh);
    disposables.push(bGeo, bMat);
  }

  // 4. Special Alpha Cutout Foliage: Palm fronds, Banana blades, Willow curtains, Wisteria ribbons, Bamboo tufts
  const buildSpecialBatch = (name, geo, mat, items, applyFn) => {
    if (items.length === 0) { geo.dispose(); mat.dispose(); return; }
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    mesh.name = name;
    mesh.frustumCulled = false;
    for (let i = 0; i < items.length; i++) {
      applyFn(items[i], dummy);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
    disposables.push(geo, mat);
    windMats.push(mat);
    syncedMats.push(mat);
  };

  buildSpecialBatch(
    'flora24_palm_fronds',
    createArchedFrondGeometry(1.45, 4.1, 1.05, 1.65, 5),
    createSpecialAlphaMaterial(palmFrondTex, 0.24, false, true),
    palmFronds,
    (f, d) => { d.position.set(f.x, f.y, f.z); d.rotation.order = 'YXZ'; d.rotation.set(f.rotX, f.rotY, 0); d.scale.setScalar(f.scale); }
  );

  buildSpecialBatch(
    'flora24_banana_leaves',
    createArchedFrondGeometry(1.38, 2.95, 0.72, 1.05, 4),
    createSpecialAlphaMaterial(bananaLeafTex, 0.2, false, true),
    bananaLeaves,
    (l, d) => { d.position.set(l.x, l.y, l.z); d.rotation.order = 'YXZ'; d.rotation.set(l.rotX, l.rotY, 0); d.scale.setScalar(l.scale); }
  );

  buildSpecialBatch(
    'flora24_willow_curtains',
    new THREE.PlaneGeometry(1, 1),
    createSpecialAlphaMaterial(willowCurtainTex, 0.34, true, true),
    willowCurtains,
    (c, d) => { d.position.set(c.x, c.y, c.z); d.rotation.set(0, c.rotY, 0); d.scale.set(c.w, c.h, 1); }
  );

  buildSpecialBatch(
    'flora24_wisteria_ribbons',
    new THREE.PlaneGeometry(1, 1),
    createSpecialAlphaMaterial(wisteriaRibbonTex, 0.26, true, true),
    wisteriaRibbons,
    (r, d) => { d.position.set(r.x, r.y, r.z); d.rotation.set(0, r.rotY, 0); d.scale.set(r.w, r.h, 1); }
  );

  buildSpecialBatch(
    'flora24_bamboo_leaves',
    new THREE.PlaneGeometry(1, 1),
    createSpecialAlphaMaterial(bambooLeafTex, 0.16, false, true),
    bambooLeaves,
    (b, d) => { d.position.set(b.x, b.y, b.z); d.rotation.set(0, b.rotY, 0); d.scale.setScalar(b.scale); }
  );

  // 5. Drifting Cherry Blossom Petals around Blossom clusters (1 draw call!)
  let petalMat = null;
  if (_baseTelemetry.blossomAnchors.length > 0) {
    const petalsPerTree = 6;
    const totalPetals = _baseTelemetry.blossomAnchors.length * petalsPerTree;
    const pGeo = new THREE.PlaneGeometry(0.32, 0.22);
    const pSeeds = new Float32Array(totalPetals * 3);
    petalMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uWindStrength: { value: 1.0 } },
      vertexShader: /* glsl */ `
        attribute vec3 aPetalSeed;
        uniform float uTime;
        uniform float uWindStrength;
        varying float vAlpha;
        void main() {
          vec4 baseW = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float life = fract(aPetalSeed.x + uTime * (0.14 + aPetalSeed.y * 0.08));
          vec3 drift = vec3(
            sin(uTime * 0.9 + aPetalSeed.z * 6.28) * 1.8 + life * 4.5 * uWindStrength,
            -life * 6.5,
            cos(uTime * 0.8 + aPetalSeed.x * 6.28) * 1.6
          );
          float spin = uTime * 2.5 + aPetalSeed.z * 6.28;
          vec3 rp = position;
          rp.x = position.x * cos(spin) - position.y * sin(spin);
          rp.y = position.x * sin(spin) + position.y * cos(spin);
          vAlpha = smoothstep(0.0, 0.15, life) * (1.0 - smoothstep(0.75, 1.0, life));
          gl_Position = projectionMatrix * viewMatrix * vec4(baseW.xyz + drift + rp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        void main() {
          gl_FragColor = vec4(1.0, 0.81, 0.89, vAlpha * 0.9);
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const pMesh = new THREE.InstancedMesh(pGeo, petalMat, totalPetals);
    pMesh.name = 'flora24_blossom_petals';
    pMesh.frustumCulled = false;
    let pi = 0;
    for (let t = 0; t < _baseTelemetry.blossomAnchors.length; t++) {
      const anc = _baseTelemetry.blossomAnchors[t];
      for (let k = 0; k < petalsPerTree; k++) {
        const a = seededHash(pi * 17 + 99) * Math.PI * 2;
        const r = seededHash(pi * 23 + 31) * anc.r;
        dummy.position.set(anc.x + Math.cos(a) * r, anc.y + seededHash(pi * 13) * 2.6, anc.z + Math.sin(a) * r);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(0.8 + seededHash(pi * 29) * 0.65);
        dummy.updateMatrix();
        pMesh.setMatrixAt(pi, dummy.matrix);
        pSeeds[pi * 3] = seededHash(pi * 41);
        pSeeds[pi * 3 + 1] = seededHash(pi * 43);
        pSeeds[pi * 3 + 2] = seededHash(pi * 47);
        pi++;
      }
    }
    pGeo.setAttribute('aPetalSeed', new THREE.InstancedBufferAttribute(pSeeds, 3));
    pMesh.instanceMatrix.needsUpdate = true;
    group.add(pMesh);
    disposables.push(pGeo, petalMat);
    windMats.push(petalMat);
  }

  // 6. ALL 7 GROUP C SPECIES IN ONE SINGLE InstancedMesh (1 draw call + GPU 140m LOD!)
  let groupCMat = null;
  if (groupCItems.length > 0) {
    const gcGeo = createCrossedQuadGeometry();
    groupCMat = createGroupCAtlasMaterial(atlasTex);
    const gcMesh = new THREE.InstancedMesh(gcGeo, groupCMat, groupCItems.length);
    gcMesh.name = 'flora24_group_c_atlas';
    gcMesh.frustumCulled = false;

    const offsets = new Float32Array(groupCItems.length * 2);
    const phases = new Float32Array(groupCItems.length);
    for (let i = 0; i < groupCItems.length; i++) {
      const it = groupCItems[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, it.rotY, 0);
      dummy.scale.set(it.scale, it.scale, it.scale);
      dummy.updateMatrix();
      gcMesh.setMatrixAt(i, dummy.matrix);
      offsets[i * 2] = it.uOff;
      offsets[i * 2 + 1] = it.vOff;
      phases[i] = it.phase;
    }
    gcGeo.setAttribute('aAtlasOffset', new THREE.InstancedBufferAttribute(offsets, 2));
    gcGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
    gcMesh.instanceMatrix.needsUpdate = true;
    group.add(gcMesh);
    disposables.push(gcGeo, groupCMat);
    windMats.push(groupCMat);
    syncedMats.push(groupCMat);
  }

  function syncFromMaterial(srcMat) {
    if (!srcMat || !srcMat.uniforms) return;
    const u = srcMat.uniforms;
    for (const m of syncedMats) {
      if (m.uniforms.uSunDir) m.uniforms.uSunDir.value.copy(u.uSunDir.value);
      if (m.uniforms.uSunColor) m.uniforms.uSunColor.value.copy(u.uSunColor.value);
      if (m.uniforms.uSunIntensity) m.uniforms.uSunIntensity.value = u.uSunIntensity.value;
      if (m.uniforms.uHemiSky) m.uniforms.uHemiSky.value.copy(u.uHemiSky.value);
      if (m.uniforms.uHemiGround) m.uniforms.uHemiGround.value.copy(u.uHemiGround.value);
      if (m.uniforms.uHemiIntensity) m.uniforms.uHemiIntensity.value = u.uHemiIntensity.value;
      if (m.uniforms.uFogColor) m.uniforms.uFogColor.value.copy(u.uFogColor.value);
      if (m.uniforms.uFogDensity) m.uniforms.uFogDensity.value = u.uFogDensity.value;
    }
  }

  function update(elapsedTime, windStrength, camPos) {
    for (const m of windMats) {
      if (m.uniforms.uTime) m.uniforms.uTime.value = elapsedTime;
      if (m.uniforms.uWindStrength) m.uniforms.uWindStrength.value = windStrength;
    }
    if (groupCMat && camPos) {
      groupCMat.uniforms.uCamPos.value.copy(camPos);
    }
  }

  function updateCameraLOD(camPos) {
    if (groupCMat && camPos) {
      groupCMat.uniforms.uCamPos.value.copy(camPos);
    }
  }

  function printAuditTable(activeRenderer = renderer) {
    const bc = _baseTelemetry.counts;
    const drawCalls = activeRenderer?.info?.render?.calls ?? 0;
    const rows = [
      { id: 1, name: 'Cây Xanh Lớn (oak)', group: 'A', count: bc.oak },
      { id: 2, name: 'Cây Bàng (midBanyan)', group: 'A', count: bc.midBanyan },
      { id: 3, name: 'Cây Hoa Anh Đào (blossom)', group: 'A', count: bc.blossom },
      { id: 4, name: 'Cây Lá Vàng (autumnGold)', group: 'A', count: bc.autumnGold },
      { id: 5, name: 'Cây Phong (autumnRed)', group: 'A', count: bc.autumnRed },
      { id: 6, name: 'Cây Hoa Trắng (whiteBlossom)', group: 'A', count: speciesCounts.whiteBlossom },
      { id: 7, name: 'Cây Phượng Tím (jacaranda)', group: 'A', count: speciesCounts.jacaranda },
      { id: 8, name: 'Cây Táo (appleTree)', group: 'A', count: speciesCounts.appleTree },
      { id: 9, name: 'Cây Cam (orangeTree)', group: 'A', count: speciesCounts.orangeTree },
      { id: 10, name: 'Cây Lê (pearTree)', group: 'A', count: speciesCounts.pearTree },
      { id: 11, name: 'Cây Thông (pine + snow>42m)', group: 'B', count: bc.pine + bc.pineSnow, note: `pine=${bc.pine}, snow=${bc.pineSnow}` },
      { id: 12, name: 'Cây Tùng Bonsai (bonsaiPine)', group: 'B', count: speciesCounts.bonsaiPine },
      { id: 13, name: 'Cây Dừa (palm)', group: 'B', count: speciesCounts.palm },
      { id: 14, name: 'Cây Chuối (banana)', group: 'B', count: speciesCounts.banana },
      { id: 15, name: 'Cây Liễu (willow)', group: 'B', count: speciesCounts.willow },
      { id: 16, name: 'Cây Tử Đằng (wisteria)', group: 'B', count: speciesCounts.wisteria },
      { id: 17, name: 'Cây Tre (bamboo clumps)', group: 'B', count: speciesCounts.bamboo },
      { id: 18, name: 'Cây Hoa Hồng (rose)', group: 'C', count: speciesCounts.rose },
      { id: 19, name: 'Hoa Hướng Dương (sunflower)', group: 'C', count: speciesCounts.sunflower },
      { id: 20, name: 'Hoa Cúc (daisy)', group: 'C', count: speciesCounts.daisy },
      { id: 21, name: 'Cây Cẩm Tú Cầu (hydrangea)', group: 'C', count: speciesCounts.hydrangea },
      { id: 22, name: 'Cỏ Lau (reed)', group: 'C', count: speciesCounts.reed },
      { id: 23, name: 'Bụi Hoa Dại (wildflower)', group: 'C', count: speciesCounts.wildflower },
      { id: 24, name: 'Bụi Cỏ Xanh (grassBush)', group: 'C', count: speciesCounts.grassBush },
    ];
    const summary = {
      speciesCount: rows.length,
      zeroSpeciesCount: rows.filter((r) => r.count === 0).length,
      treesOnSteepSlope: _baseTelemetry.steepCount + steepRejectedAudit,
      groupCTotalSprites: groupCItems.length,
      drawCalls,
    };
    _lastFloraAudit = { rows, summary };
    if (typeof window !== 'undefined') {
      window.__floraAudit = _lastFloraAudit;
      window.runFloraAudit = () => {
        console.table(rows);
        console.table([summary]);
        return _lastFloraAudit;
      };
    }
    if (typeof console !== 'undefined' && console.table) {
      console.table(rows);
      console.table([summary]);
    }
    return _lastFloraAudit;
  }

  function dispose() {
    if (group.parent) group.parent.remove(group);
    for (const d of disposables) d.dispose();
  }

  return {
    group,
    speciesCounts,
    groupCCount: groupCItems.length,
    syncFromMaterial,
    update,
    updateCameraLOD,
    printAuditTable,
    dispose,
  };
}

/**
 * Legacy helper retained intact for full compatibility.
 */
export function createTreeSystem(layout, textures) {
  const woodParts = [];
  const oakCards = [];
  const landmarkCards = [];
  const pineCards = [];
  const shadowRecords = [];

  for (const tree of layout.trees) {
    shadowRecords.push({
      x: tree.x,
      y: tree.y,
      z: tree.z,
      radius: tree.canopyRadius * (tree.type === 'pine' ? 1.12 : 1.08),
    });

    if (tree.type === 'pine') {
      buildPineTree(tree, woodParts, pineCards);
      continue;
    }

    const isLandmark = tree.type === 'landmark';
    const { lobes, globalCenter, rng } = buildBroadleafSkeleton(tree, woodParts, isLandmark);
    const targetList = isLandmark ? landmarkCards : oakCards;
    const treePhase = rng();

    const tr = isLandmark ? 1.0 : 0.90 + rng() * 0.22;
    const tg = isLandmark ? 1.0 : 0.93 + rng() * 0.16;
    const tb = isLandmark ? 1.0 : 0.86 + rng() * 0.22;

    let minY = Infinity;
    let maxY = -Infinity;
    for (const l of lobes) {
      minY = Math.min(minY, l.center.y - l.radius);
      maxY = Math.max(maxY, l.center.y + l.radius);
    }
    const spanY = Math.max(1, maxY - minY);

    for (const lobe of lobes) {
      const cardsInLobe = isLandmark ? 11 : 7;
      for (let i = 0; i < cardsInLobe; i++) {
        const u = rng() * 2 - 1;
        const theta = rng() * Math.PI * 2;
        const radScale = i < 2 ? 0.25 + rng() * 0.25 : 0.52 + rng() * 0.44;
        const sr = Math.sqrt(Math.max(0, 1 - u * u));
        const px = lobe.center.x + sr * Math.cos(theta) * lobe.radius * radScale;
        const py = lobe.center.y + u * lobe.radius * radScale * 0.78;
        const pz = lobe.center.z + sr * Math.sin(theta) * lobe.radius * radScale;
        const heightT = Math.max(0, Math.min(1, (py - minY) / spanY));
        const ao = Math.max(0.32, Math.min(1.0, 0.35 + radScale * 0.65));
        const cardSize = lobe.radius * (isLandmark ? 0.88 + rng() * 0.34 : 0.96 + rng() * 0.36);

        targetList.push({
          x: px, y: py, z: pz,
          rotX: (rng() - 0.5) * 0.65,
          rotY: rng() * Math.PI * 2,
          rotZ: (rng() - 0.5) * 0.65,
          scale: cardSize,
          cx: globalCenter.x * 0.68 + lobe.center.x * 0.32,
          cy: globalCenter.y * 0.68 + lobe.center.y * 0.32,
          cz: globalCenter.z * 0.68 + lobe.center.z * 0.32,
          heightT, ao, phase: treePhase, tr, tg, tb,
        });
      }
    }
  }

  const group = new THREE.Group();
  group.name = 'valley_trees';

  const mergedWoodGeo = mergeGeometries(woodParts, false);
  for (const part of woodParts) part.dispose();

  const barkMat = new THREE.MeshLambertMaterial({ map: textures.bark, vertexColors: true, color: 0xffffff });
  const woodMesh = new THREE.Mesh(mergedWoodGeo, barkMat);
  woodMesh.name = 'tree_trunks';
  group.add(woodMesh);

  const foliageMaterials = [];
  const geometries = [mergedWoodGeo];
  const dummy = new THREE.Object3D();

  function buildLeafInstancedMesh(name, cards, baseGeo, texture, variant) {
    if (cards.length === 0) return;
    const isPine = variant === 'pine';
    const geo = baseGeo.clone();
    geometries.push(geo);

    const mat = createFoliageMaterial(texture, variant);
    foliageMaterials.push(mat);

    const mesh = new THREE.InstancedMesh(geo, mat, cards.length);
    mesh.name = name;
    mesh.frustumCulled = false;

    const canopyCenters = new Float32Array(cards.length * 3);
    const crownInfos = new Float32Array(cards.length * 3);
    const leafTints = new Float32Array(cards.length * 3);

    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      dummy.position.set(c.x, c.y, c.z);
      if (isPine) {
        dummy.rotation.order = 'YXZ';
        dummy.rotation.set(c.tiltX, c.rotY, 0);
        dummy.scale.set(c.scaleX, c.scaleY, 1);
      } else {
        dummy.rotation.order = 'XYZ';
        dummy.rotation.set(c.rotX, c.rotY, c.rotZ);
        dummy.scale.setScalar(c.scale);
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      canopyCenters[i * 3] = c.cx;
      canopyCenters[i * 3 + 1] = c.cy;
      canopyCenters[i * 3 + 2] = c.cz;
      crownInfos[i * 3] = c.heightT;
      crownInfos[i * 3 + 1] = c.ao;
      crownInfos[i * 3 + 2] = c.phase;
      leafTints[i * 3] = c.tr;
      leafTints[i * 3 + 1] = c.tg;
      leafTints[i * 3 + 2] = c.tb;
    }

    geo.setAttribute('aCanopyCenter', new THREE.InstancedBufferAttribute(canopyCenters, 3));
    geo.setAttribute('aCrownInfo', new THREE.InstancedBufferAttribute(crownInfos, 3));
    geo.setAttribute('aLeafTint', new THREE.InstancedBufferAttribute(leafTints, 3));
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
  }

  const leafClusterGeo = createLeafCardGeometry(1.0, 0.0);
  const pineCardGeo = createPineCardGeometry();
  geometries.push(leafClusterGeo, pineCardGeo);

  buildLeafInstancedMesh('oak_canopies', oakCards, leafClusterGeo, textures.broadleaf, 'oak');
  buildLeafInstancedMesh('landmark_canopy', landmarkCards, leafClusterGeo, textures.landmarkLeaf, 'landmark');
  buildLeafInstancedMesh('pine_canopies', pineCards, pineCardGeo, textures.pineBough, 'pine');

  for (const rock of layout.rocks) {
    shadowRecords.push({
      x: rock.x,
      y: rock.y,
      z: rock.z,
      radius: Math.max(rock.scaleX, rock.scaleZ) * 1.45,
    });
  }

  const shadowGeo = new THREE.PlaneGeometry(2, 2);
  shadowGeo.rotateX(-Math.PI / 2);
  geometries.push(shadowGeo);

  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.blobShadow,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const shadowMesh = new THREE.InstancedMesh(shadowGeo, shadowMat, shadowRecords.length);
  shadowMesh.name = 'blob_shadows';
  shadowMesh.renderOrder = 1;
  const upVec = new THREE.Vector3(0, 1, 0);
  const terrainN = new THREE.Vector3();
  const quat = new THREE.Quaternion();

  for (let i = 0; i < shadowRecords.length; i++) {
    const sr = shadowRecords[i];
    getTerrainNormal(sr.x, sr.z, terrainN);
    quat.setFromUnitVectors(upVec, terrainN);
    dummy.position.set(sr.x, sr.y + 0.06, sr.z);
    dummy.quaternion.copy(quat);
    dummy.scale.set(sr.radius, 1, sr.radius);
    dummy.updateMatrix();
    shadowMesh.setMatrixAt(i, dummy.matrix);
  }
  shadowMesh.instanceMatrix.needsUpdate = true;
  group.add(shadowMesh);

  function syncAtmosphere(preset, windStrength) {
    for (let i = 0; i < foliageMaterials.length; i++) {
      const mat = foliageMaterials[i];
      mat.uniforms.uWindStrength.value = windStrength;
      mat.uniforms.uSunDir.value.copy(preset.sunDir);
      mat.uniforms.uSunColor.value.copy(preset.sunColor);
      mat.uniforms.uSunIntensity.value = preset.sunIntensity;
      mat.uniforms.uHemiSky.value.copy(preset.hemiSky);
      mat.uniforms.uHemiGround.value.copy(preset.hemiGround);
      mat.uniforms.uHemiIntensity.value = preset.hemiIntensity;
      mat.uniforms.uFogColor.value.copy(preset.fogColor);
      mat.uniforms.uFogDensity.value = preset.fogDensity;

      const isPine = mat.uniforms.uIsPine.value > 0.5;
      const isLandmark = mat.uniforms.uMap.value === textures.landmarkLeaf;
      if (isPine) {
        mat.uniforms.uShadeTint.value.copy(preset.pineShade);
        mat.uniforms.uMidTint.value.copy(preset.pineMid);
        mat.uniforms.uSunTint.value.copy(preset.pineSun);
      } else if (isLandmark) {
        mat.uniforms.uShadeTint.value.copy(preset.landmarkShade);
        mat.uniforms.uMidTint.value.copy(preset.landmarkMid);
        mat.uniforms.uSunTint.value.copy(preset.landmarkSun);
      } else {
        mat.uniforms.uShadeTint.value.copy(preset.oakShade);
        mat.uniforms.uMidTint.value.copy(preset.oakMid);
        mat.uniforms.uSunTint.value.copy(preset.oakSun);
      }
    }
  }

  function update(elapsedTime, windStrength) {
    for (const mat of foliageMaterials) {
      mat.uniforms.uTime.value = elapsedTime;
      mat.uniforms.uWindStrength.value = windStrength;
    }
  }

  function dispose() {
    for (const g of geometries) g.dispose();
    for (const m of foliageMaterials) m.dispose();
    barkMat.dispose();
    shadowMat.dispose();
  }

  return {
    group,
    treeCount: layout.trees.length,
    leafCardCount: oakCards.length + landmarkCards.length + pineCards.length,
    syncAtmosphere,
    update,
    dispose,
  };
}

// ============================================================================
// HD-2D FOLIAGE SYSTEM: 512x512 SERRATED LEAF-CARD ATLAS + SLENDER Y-FORKED
// TRUNKS + BENT CANOPY NORMALS + CORE AO + CUTOUT SHADOW DEPTH MATERIAL
// (EXACTLY 2 DRAW CALLS PER SPECIES — ZERO TRANSPARENT SORTING ISSUES!)
// ============================================================================

export const HD2D_LEAF_PALETTES = {
  oak:          { tag: 'oak',          core: '#1b3626', mid: '#3c7138', tip: '#88b552' },
  mossGreen:    { tag: 'moss',         core: '#1b3626', mid: '#3c7138', tip: '#88b552' },
  autumnGold:   { tag: 'gold',         core: '#4a2d1b', mid: '#a87624', tip: '#f2c94c' },
  autumnRed:    { tag: 'red',          core: '#3c161b', mid: '#9c2828', tip: '#d95342' },
  blossom:      { tag: 'blossom',      core: '#6c3c55', mid: '#d984a8', tip: '#ffe0ec' },
  jacaranda:    { tag: 'jacaranda',    core: '#2f244f', mid: '#7b59b5', tip: '#c8aef2' },
  wisteria:     { tag: 'wisteria',     core: '#2f244f', mid: '#7b59b5', tip: '#c8aef2' },
  whiteBlossom: { tag: 'whiteBlossom', core: '#274234', mid: '#638c5a', tip: '#f2f0df' },
  pine:         { tag: 'pine',         core: '#163029', mid: '#2c5c3f', tip: '#5f8c4f' },
  appleTree:    { tag: 'apple',        core: '#1d3a24', mid: '#3f7337', tip: '#82b34e' },
  orangeTree:   { tag: 'orange',       core: '#1b3624', mid: '#366b38', tip: '#6ea84f' },
  pearTree:     { tag: 'pear',         core: '#284526', mid: '#56853c', tip: '#99bf58' },
  shrubGreen:   { tag: 'shrubGreen',   core: '#1a3324', mid: '#356334', tip: '#7aa64d' },
  shrubWhite:   { tag: 'shrubWhite',   core: '#264232', mid: '#5c8754', tip: '#f5f1e1' },
  shrubCrimson: { tag: 'shrubCrimson', core: '#38151b', mid: '#8f2930', tip: '#d9665b' },
};

let _sharedAtlas512 = null;
let _sharedBarkTex = null;
let _sharedGrassTuftTex = null;
const _hd2dRegistry = new Set();

/**
 * Paint a crisp 512x512 2x2 pixel-art serrated leaf cluster atlas (4 organic shapes).
 * Each 256x256 cell is drawn on a 64x64 grid scaled x4 with 18-32 messy leaf clumps,
 * jagged serrated edges, transparent internal pinholes, clean grayscale 0.42 -> 1.0,
 * and neutral RGB anti-bleed padding around transparent pixels.
 */
export function createLeafClusterAtlas512() {
  if (_sharedAtlas512) return _sharedAtlas512;

  const size = 512;
  const grid = 64;
  const scale = 4; // 64 * 4 = 256 per quadrant
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const data = img.data;

  // Rasterize 4 distinct serrated organic leaf-cluster cells (2x2 grid)
  for (let cy = 0; cy < 2; cy++) {
    for (let cx = 0; cx < 2; cx++) {
      const cellIdx = cy * 2 + cx;
      const rng = createSeededRng(73109 + cellIdx * 1013);
      const mask = new Uint8Array(grid * grid);
      const lumBuf = new Float32Array(grid * grid);

      // 22..30 scattered messy leaf/sprig blobs per cell (NEVER a plain circle!)
      const leafCount = 22 + Math.floor(rng() * 9);
      for (let li = 0; li < leafCount; li++) {
        // Spread organically into an irregular asymmetrical silhouette
        const a = rng() * Math.PI * 2;
        const radDist = Math.pow(rng(), 0.72) * (18.5 + (cellIdx % 2) * 2.5);
        const bx = 32 + Math.cos(a) * radDist * (0.9 + rng() * 0.28);
        const by = 32 + Math.sin(a) * radDist * (0.78 + rng() * 0.26);
        const rx = 3.2 + rng() * 4.4;
        const ry = 2.6 + rng() * 3.8;
        const rot = rng() * Math.PI;
        const cosR = Math.cos(rot);
        const sinR = Math.sin(rot);
        const leafBright = 0.48 + (1.0 - by / grid) * 0.30 + rng() * 0.26;

        const minX = Math.max(2, Math.floor(bx - Math.max(rx, ry) - 2));
        const maxX = Math.min(grid - 3, Math.ceil(bx + Math.max(rx, ry) + 2));
        const minY = Math.max(2, Math.floor(by - Math.max(rx, ry) - 2));
        const maxY = Math.min(grid - 3, Math.ceil(by + Math.max(rx, ry) + 2));
        for (let py = minY; py <= maxY; py++) {
          for (let px = minX; px <= maxX; px++) {
            const dx = px - bx;
            const dy = py - by;
            const lx = dx * cosR + dy * sinR;
            const ly = -dx * sinR + dy * cosR;
            const d = Math.hypot(lx / rx, ly / ry);
            const tooth = seededHash(px * 37 + py * 97 + cellIdx * 311 + li * 17);
            if (d < 0.88 + (tooth - 0.5) * 0.42) {
              const id = py * grid + px;
              mask[id] = 1;
              const shade = Math.max(0.42, Math.min(1.0, leafBright - d * 0.22 + (tooth - 0.5) * 0.14));
              if (shade > lumBuf[id]) lumBuf[id] = shade;
            }
          }
        }
      }

      // Carve 7..12 tiny transparent internal pinholes so sky/sun filters through!
      const holeCount = 7 + Math.floor(rng() * 6);
      for (let hi = 0; hi < holeCount; hi++) {
        const hx = Math.round(20 + rng() * 24);
        const hy = Math.round(20 + rng() * 24);
        const hr = 1.2 + rng() * 1.4;
        for (let dy = -3; dy <= 3; dy++) {
          for (let dx = -3; dx <= 3; dx++) {
            if (Math.hypot(dx, dy) <= hr) {
              const px = hx + dx;
              const py = hy + dy;
              if (px >= 1 && px < grid - 1 && py >= 1 && py < grid - 1) {
                mask[py * grid + px] = 0;
              }
            }
          }
        }
      }

      // Add crisp serrated edge flecks on outer rim + neutral anti-bleed RGB on alpha=0 neighbors
      const cellOffX = cx * (grid * scale);
      const cellOffY = cy * (grid * scale);
      for (let gy = 0; gy < grid; gy++) {
        for (let gx = 0; gx < grid; gx++) {
          const id = gy * grid + gx;
          let opaque = mask[id] === 1;
          let lum = lumBuf[id];
          if (opaque) {
            // Subtle stepped pixel contrast 0.42 -> 1.0
            const step = lum > 0.86 ? 1.0 : lum > 0.68 ? 0.82 : lum > 0.54 ? 0.62 : 0.42;
            const gVal = Math.round(step * 255);
            for (let sy = 0; sy < scale; sy++) {
              for (let sx = 0; sx < scale; sx++) {
                const o = ((cellOffY + gy * scale + sy) * size + (cellOffX + gx * scale + sx)) * 4;
                data[o] = gVal;
                data[o + 1] = gVal;
                data[o + 2] = gVal;
                data[o + 3] = 255;
              }
            }
          } else {
            // Anti-bleed: pad neighboring transparent texels with neutral gray RGB (alpha=0)
            let nearOpaque = false;
            if (gx > 0 && mask[id - 1]) nearOpaque = true;
            else if (gx < grid - 1 && mask[id + 1]) nearOpaque = true;
            else if (gy > 0 && mask[id - grid]) nearOpaque = true;
            else if (gy < grid - 1 && mask[id + grid]) nearOpaque = true;
            if (nearOpaque) {
              for (let sy = 0; sy < scale; sy++) {
                for (let sx = 0; sx < scale; sx++) {
                  const o = ((cellOffY + gy * scale + sy) * size + (cellOffX + gx * scale + sx)) * 4;
                  data[o] = 165;
                  data[o + 1] = 165;
                  data[o + 2] = 165;
                  data[o + 3] = 0;
                }
              }
            }
          }
        }
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  _sharedAtlas512 = tex;
  return tex;
}

/**
 * Muted natural gray-brown bark texture (#5a4b3f -> #766454) with subtle vertical pixel streaks.
 */
function createBarkStreakTexture() {
  if (_sharedBarkTex) return _sharedBarkTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const rng = createSeededRng(58421);
  ctx.fillStyle = '#655547';
  ctx.fillRect(0, 0, 64, 64);
  const tones = ['#5a4b3f', '#635346', '#6c5c4d', '#766454', '#524439'];
  for (let x = 0; x < 64; x += 2) {
    const col = tones[Math.floor(rng() * tones.length)];
    ctx.fillStyle = col;
    ctx.fillRect(x, 0, 2, 64);
    for (let k = 0; k < 6; k++) {
      const y = Math.floor(rng() * 56);
      const h = 4 + Math.floor(rng() * 10);
      ctx.fillStyle = rng() > 0.5 ? '#4c3f35' : '#7c6a5a';
      ctx.fillRect(x, y, 1, h);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  _sharedBarkTex = tex;
  return tex;
}

/**
 * Crisp alpha-cutout pixel grass tuft texture for hugging tree bases & stone planter rims.
 */
function createTallGrassTuftTexture() {
  if (_sharedGrassTuftTex) return _sharedGrassTuftTex;
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 32, 32);
  const blades = [
    [4, 16, -2], [8, 22, -1], [11, 26, -1], [15, 29, 0],
    [18, 24, 1], [21, 27, 2], [25, 20, 2], [28, 14, 3],
  ];
  for (const [bx, h, lean] of blades) {
    for (let y = 0; y < h; y++) {
      const t = y / h;
      const px = Math.round(bx + lean * t * t * 1.4);
      const py = 31 - y;
      ctx.fillStyle = t > 0.72 ? '#8cb05c' : t > 0.38 ? '#4c753d' : '#264229';
      ctx.fillRect(px, py, t < 0.45 ? 2 : 1, 1);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  _sharedGrassTuftTex = tex;
  return tex;
}

/**
 * Build a slender curving main trunk anchored -0.4m deep, splitting cleanly into
 * 3-4 Y-forked secondary branches at 28-48 degree angles with varied heights & lengths.
 */
export function createSlenderYForkedTrunkGeometry(opts = {}) {
  const height = opts.height ?? 7.4;
  const rng = createSeededRng(opts.seed ?? 9103);
  const isPine = opts.archetype === 'pine';
  const baseRadius = height * (0.056 + rng() * 0.014); // 0.055..0.075 * height
  const leanX = (rng() - 0.5) * height * 0.08;
  const leanZ = (rng() - 0.5) * height * 0.08;
  const forkY = isPine ? height * 0.86 : height * (0.40 + rng() * 0.12);

  const woodParts = [];
  const mainPts = [
    new THREE.Vector3(0, -0.4, 0),
    new THREE.Vector3(leanX * 0.38, forkY * 0.46, leanZ * 0.38),
    new THREE.Vector3(leanX, forkY, leanZ),
  ];
  const rMid = baseRadius * (isPine ? 0.58 : 0.70);
  const rTop = baseRadius * (isPine ? 0.14 : 0.48);
  woodParts.push(normalizeWoodGeo(buildTaperedBranch(mainPts, [baseRadius, rMid, rTop], 6, 0.5, 0), 0xffffff, 0, 0.25));

  // Subtle buttress root flares anchored deep into the ground (-0.4m)
  const rootCount = 4;
  for (let ri = 0; ri < rootCount; ri++) {
    const a = (ri / rootCount) * Math.PI * 2 + (rng() - 0.5) * 0.45;
    const rr = baseRadius * (1.85 + rng() * 0.55);
    const rootPts = [
      new THREE.Vector3(Math.cos(a) * baseRadius * 0.45, height * 0.09, Math.sin(a) * baseRadius * 0.45),
      new THREE.Vector3(Math.cos(a) * rr * 0.72, 0.06, Math.sin(a) * rr * 0.72),
      new THREE.Vector3(Math.cos(a) * rr, -0.4, Math.sin(a) * rr),
    ];
    woodParts.push(normalizeWoodGeo(buildTaperedBranch(rootPts, [baseRadius * 0.46, baseRadius * 0.32, baseRadius * 0.14], 4, 0.4, 0), 0xe6ded2, 0, 0.35));
  }

  const branchTips = [];
  let canopyCenter = new THREE.Vector3(0, height * 0.68, 0);

  if (isPine) {
    // Central spire leader tip for ragged tiered pine
    for (let ti = 0; ti < 4; ti++) {
      const ty = height * (0.34 + ti * 0.18);
      branchTips.push(new THREE.Vector3(leanX * (ty / forkY), ty, leanZ * (ty / forkY)));
    }
    canopyCenter.set(leanX * 0.5, height * 0.56, leanZ * 0.5);
  } else {
    // 3 or 4 unmistakable Y-forked secondary limbs angled 28..48 deg with varied start heights & lengths
    const branchCount = rng() > 0.42 ? 4 : 3;
    canopyCenter.set(0, 0, 0);
    for (let bi = 0; bi < branchCount; bi++) {
      const az = (bi / branchCount) * Math.PI * 2 + (rng() - 0.5) * 0.55;
      const tiltDeg = 28 + rng() * 20; // 28..48 degrees
      const tiltRad = (tiltDeg * Math.PI) / 180;
      const startT = bi === 0 ? 0.72 : 0.80 + rng() * 0.20;
      const startPt = new THREE.Vector3(leanX * startT, forkY * startT, leanZ * startT);
      const bLen = height * (0.32 + rng() * 0.16);
      const endPt = new THREE.Vector3(
        startPt.x + Math.sin(tiltRad) * Math.cos(az) * bLen,
        startPt.y + Math.cos(tiltRad) * bLen,
        startPt.z + Math.sin(tiltRad) * Math.sin(az) * bLen
      );
      const midPt = startPt.clone().lerp(endPt, 0.52);
      midPt.x += (rng() - 0.5) * 0.28;
      midPt.y += 0.14;
      midPt.z += (rng() - 0.5) * 0.28;
      woodParts.push(normalizeWoodGeo(
        buildTaperedBranch([startPt, midPt, endPt], [rTop * 0.78, rTop * 0.48, rTop * 0.18], 5, 0.45, 0),
        0xf0ebe3
      ));
      branchTips.push(endPt);
      canopyCenter.add(endPt);
    }
    canopyCenter.divideScalar(branchTips.length);
    canopyCenter.y += height * 0.08;
  }

  const merged = mergeGeometries(woodParts, false);
  for (const g of woodParts) g.dispose();
  merged.computeBoundingSphere();

  return {
    geometry: merged,
    branchTips,
    canopyCenter,
    height,
    crownRadius: height * (0.43 + rng() * 0.06), // full width >= 0.86..0.98 * height
  };
}

/**
 * Create a single slightly cupped (dish-like) quad card mapped to one 2x2 tile of the 512x512 atlas.
 */
function buildCuppedLeafCard(cardSize, tileIndex, cupDepth = 0.22) {
  const geo = new THREE.PlaneGeometry(cardSize, cardSize, 2, 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) / (cardSize * 0.5);
    const y = pos.getY(i) / (cardSize * 0.5);
    // Dish curve bends edges gently away from center so card reads plump from oblique angles
    const z = -(x * x + y * y) * cardSize * cupDepth;
    pos.setZ(i, z);
  }
  const uv = geo.attributes.uv;
  const col = tileIndex % 2;
  const row = Math.floor(tileIndex / 2) % 2;
  const pad = 0.012;
  for (let i = 0; i < uv.count; i++) {
    const u = col * 0.5 + pad + uv.getX(i) * (0.5 - pad * 2);
    const v = row * 0.5 + pad + uv.getY(i) * (0.5 - pad * 2);
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Build ONE merged BufferGeometry cloud of 28-38 cupped leaf cards around the Y-branch tips:
 * - 3 asymmetric tiers (dark inner core underside, wide shoulder >= 0.78..0.95*height, ragged sun crest)
 * - Bent Canopy Normals: normalize(mix(normalize(localPos - canopyCenter), (0,1,0), 0.35))
 * - Core-to-Outer AO stored in vertex attribute `color.r` (0.28..0.48 core, 0.62..0.82 mid, 0.90..1.0 outer)
 */
export function createLeafCardCloudGeometry(trunkInfo, opts = {}) {
  const rng = createSeededRng((opts.seed ?? 9103) + 409);
  const isPine = opts.archetype === 'pine';
  const cardCount = opts.cardCount ?? (isPine ? 34 : 30 + Math.floor(rng() * 8)); // 30..37 (target 28..38)
  const { branchTips, canopyCenter, height, crownRadius } = trunkInfo;

  const cards = [];
  const aoValues = [];

  if (isPine) {
    // Ragged drooping conifer tiers tapering wider-at-base to irregular crest
    const tiers = 5;
    let built = 0;
    for (let ti = 0; ti < tiers; ti++) {
      const t = ti / (tiers - 1);
      const y = height * (0.28 + t * 0.64);
      const ringR = crownRadius * (0.85 * (1.0 - t * 0.72));
      const perTier = Math.max(4, Math.round(cardCount * (0.28 - t * 0.04)));
      for (let k = 0; k < perTier && built < cardCount; k++) {
        const az = (k / perTier) * Math.PI * 2 + ti * 0.7 + (rng() - 0.5) * 0.4;
        const r = ringR * (0.55 + rng() * 0.55);
        const cx = Math.cos(az) * r;
        const cz = Math.sin(az) * r;
        const cy = y + (rng() - 0.5) * 0.55;
        const sz = 1.25 + (1.0 - t) * 0.85 * (0.85 + rng() * 0.3);
        const tile = Math.floor(rng() * 4);
        const g = buildCuppedLeafCard(sz, tile, 0.24).toNonIndexed();
        const euler = new THREE.Euler(0.45 + (rng() - 0.5) * 0.35, -az + Math.PI * 0.5, (rng() - 0.5) * 0.45);
        const m = new THREE.Matrix4().compose(new THREE.Vector3(cx, cy, cz), new THREE.Quaternion().setFromEuler(euler), new THREE.Vector3(1, 1, 1));
        g.applyMatrix4(m);
        cards.push(g);
        const ao = Math.min(1.0, Math.max(0.32, 0.36 + t * 0.48 + (r / Math.max(0.5, crownRadius)) * 0.22));
        aoValues.push(ao);
        built++;
      }
    }
    while (built < cardCount) {
      const g = buildCuppedLeafCard(1.25, built % 4, 0.22).toNonIndexed();
      const euler = new THREE.Euler((rng() - 0.5) * 0.6, rng() * Math.PI * 2, (rng() - 0.5) * 0.5);
      const m = new THREE.Matrix4().compose(new THREE.Vector3((rng() - 0.5) * 0.4, height * 0.96, (rng() - 0.5) * 0.4), new THREE.Quaternion().setFromEuler(euler), new THREE.Vector3(1, 1, 1));
      g.applyMatrix4(m);
      cards.push(g);
      aoValues.push(0.96);
      built++;
    }
  } else {
    // Broadleaf asymmetric 3-tier cloud anchored right on the 3-4 Y-branch tips!
    const coreCount = Math.max(7, Math.round(cardCount * 0.24));
    const shoulderCount = Math.max(12, Math.round(cardCount * 0.46));
    const crestCount = cardCount - coreCount - shoulderCount;
    const asymBiasX = (rng() - 0.5) * crownRadius * 0.32;
    const asymBiasZ = (rng() - 0.5) * crownRadius * 0.32;

    // Tier 0: Deep inner core underside (AO 0.28..0.48)
    for (let i = 0; i < coreCount; i++) {
      const tip = branchTips[i % branchTips.length];
      const pos = tip.clone().lerp(canopyCenter, 0.52);
      pos.x += (rng() - 0.5) * crownRadius * 0.48;
      pos.y -= 0.45 + rng() * 0.65;
      pos.z += (rng() - 0.5) * crownRadius * 0.48;
      const sz = 1.55 + rng() * 0.55;
      const g = buildCuppedLeafCard(sz, Math.floor(rng() * 4), 0.20).toNonIndexed();
      const euler = new THREE.Euler((rng() - 0.5) * 1.1, rng() * Math.PI * 2, (rng() - 0.5) * 0.9);
      const m = new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromEuler(euler), new THREE.Vector3(1, 1, 1));
      g.applyMatrix4(m);
      cards.push(g);
      aoValues.push(0.28 + rng() * 0.20);
    }

    // Tier 1: Wide shoulder tier (ensures crown width >= 0.78..0.95 * height!)
    for (let i = 0; i < shoulderCount; i++) {
      const tip = branchTips[i % branchTips.length];
      const az = (i / shoulderCount) * Math.PI * 2 + (rng() - 0.5) * 0.45;
      const rOut = crownRadius * (0.58 + rng() * 0.42);
      const pos = new THREE.Vector3(
        tip.x * 0.42 + canopyCenter.x * 0.58 + Math.cos(az) * rOut + asymBiasX * 0.65,
        tip.y * 0.55 + canopyCenter.y * 0.45 + (rng() - 0.35) * height * 0.16,
        tip.z * 0.42 + canopyCenter.z * 0.58 + Math.sin(az) * rOut + asymBiasZ * 0.65
      );
      const sz = 1.35 + rng() * 0.72;
      const g = buildCuppedLeafCard(sz, Math.floor(rng() * 4), 0.24).toNonIndexed();
      const euler = new THREE.Euler((rng() - 0.5) * 0.95, rng() * Math.PI * 2, (rng() - 0.5) * 0.85);
      const m = new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromEuler(euler), new THREE.Vector3(1, 1, 1));
      g.applyMatrix4(m);
      cards.push(g);
      aoValues.push(0.62 + rng() * 0.20);
    }

    // Tier 2: Asymmetric sunlit crest & ragged outer silhouette sprigs (AO 0.90..1.0)
    for (let i = 0; i < crestCount; i++) {
      const az = rng() * Math.PI * 2;
      const rOut = crownRadius * (0.18 + rng() * 0.56);
      const pos = new THREE.Vector3(
        canopyCenter.x + Math.cos(az) * rOut + asymBiasX * 0.85,
        canopyCenter.y + height * (0.12 + rng() * 0.22),
        canopyCenter.z + Math.sin(az) * rOut + asymBiasZ * 0.85
      );
      const sz = 1.15 + rng() * 0.68;
      const g = buildCuppedLeafCard(sz, Math.floor(rng() * 4), 0.25).toNonIndexed();
      const euler = new THREE.Euler((rng() - 0.5) * 0.9, rng() * Math.PI * 2, (rng() - 0.5) * 0.8);
      const m = new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromEuler(euler), new THREE.Vector3(1, 1, 1));
      g.applyMatrix4(m);
      cards.push(g);
      aoValues.push(0.90 + rng() * 0.10);
    }
  }

  // Merge all 28..38 cards into ONE BufferGeometry & bake Bent Canopy Normals + Core AO!
  const merged = mergeGeometries(cards, false);
  const vertsPerCard = cards[0].attributes.position.count;
  for (const g of cards) g.dispose();

  const posAttr = merged.attributes.position;
  const normAttr = merged.attributes.normal;
  const colorArr = new Float32Array(posAttr.count * 3);
  const tmpV = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i < posAttr.count; i++) {
    const cIdx = Math.min(aoValues.length - 1, Math.floor(i / vertsPerCard));
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);
    tmpV.set(vx - canopyCenter.x, vy - canopyCenter.y, vz - canopyCenter.z);
    if (tmpV.lengthSq() < 1e-5) tmpV.set(0, 1, 0);
    else tmpV.normalize();
    // Bent Canopy Normal: outward radial vector blended 35% upward toward sky!
    tmpV.lerp(upVec, 0.35).normalize();
    normAttr.setXYZ(i, tmpV.x, tmpV.y, tmpV.z);

    // Core-to-outer AO saved in vertex attribute color.r (plus subtle bottom->top micro gradient)
    const hBias = Math.max(-0.08, Math.min(0.08, (vy - canopyCenter.y) / Math.max(1.0, height) * 0.25));
    const ao = Math.max(0.28, Math.min(1.0, aoValues[cIdx] + hBias));
    colorArr[i * 3] = ao;
    colorArr[i * 3 + 1] = ao;
    colorArr[i * 3 + 2] = ao;
  }
  normAttr.needsUpdate = true;
  merged.setAttribute('color', new THREE.BufferAttribute(colorArr, 3));
  merged.computeBoundingSphere();

  return { geometry: merged, cardCount: cards.length };
}

/**
 * Thick rounded 0.9m-1.6m leaf-card shrub geometry (replaces flat pancake 2-plane bushes!).
 */
export function createRoundShrubCardGeometry(opts = {}) {
  const rng = createSeededRng(opts.seed ?? 4417);
  const radius = opts.radius ?? 0.72;
  const height = opts.height ?? 1.05;
  const count = opts.cardCount ?? 12;
  const center = new THREE.Vector3(0, height * 0.45, 0);
  const cards = [];
  const aoValues = [];

  for (let i = 0; i < count; i++) {
    const az = (i / count) * Math.PI * 2 + (rng() - 0.5) * 0.45;
    const isCore = i < 3;
    const rr = isCore ? radius * 0.18 : radius * (0.38 + rng() * 0.42);
    const py = isCore ? height * 0.32 : height * (0.28 + rng() * 0.54);
    const sz = isCore ? radius * 1.35 : radius * (0.98 + rng() * 0.42);
    const g = buildCuppedLeafCard(sz, Math.floor(rng() * 4), 0.24).toNonIndexed();
    const euler = new THREE.Euler((rng() - 0.5) * 0.9, az + (rng() - 0.5) * 0.8, (rng() - 0.5) * 0.7);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(az) * rr, py, Math.sin(az) * rr), new THREE.Quaternion().setFromEuler(euler), new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(m);
    cards.push(g);
    aoValues.push(isCore ? 0.36 + rng() * 0.12 : 0.66 + (py / height) * 0.32);
  }

  const merged = mergeGeometries(cards, false);
  const vertsPerCard = cards[0].attributes.position.count;
  for (const g of cards) g.dispose();

  const posAttr = merged.attributes.position;
  const normAttr = merged.attributes.normal;
  const colorArr = new Float32Array(posAttr.count * 3);
  const tmpV = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < posAttr.count; i++) {
    const cIdx = Math.min(aoValues.length - 1, Math.floor(i / vertsPerCard));
    tmpV.set(posAttr.getX(i) - center.x, posAttr.getY(i) - center.y, posAttr.getZ(i) - center.z);
    if (tmpV.lengthSq() < 1e-5) tmpV.set(0, 1, 0);
    else tmpV.normalize();
    tmpV.lerp(upVec, 0.35).normalize();
    normAttr.setXYZ(i, tmpV.x, tmpV.y, tmpV.z);
    const ao = Math.max(0.28, Math.min(1.0, aoValues[cIdx]));
    colorArr[i * 3] = ao;
    colorArr[i * 3 + 1] = ao;
    colorArr[i * 3 + 2] = ao;
  }
  normAttr.needsUpdate = true;
  merged.setAttribute('color', new THREE.BufferAttribute(colorArr, 3));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Crossed tall pixel grass tufts embracing tree roots, planters, and park borders.
 */
function createTallGrassTuftGeometry() {
  const parts = [];
  for (let k = 0; k < 3; k++) {
    const p = new THREE.PlaneGeometry(0.95, 0.72).toNonIndexed();
    p.translate(0, 0.34, 0);
    p.rotateY((k * Math.PI) / 3);
    parts.push(p);
  }
  const merged = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Build a unified 2-draw-call-per-species HD-2D Foliage InstancedMesh batch system:
 * - Slender Y-forked trunks with muted gray-brown bark
 * - 28-38 leaf-card clouds with Bent Canopy Normals & Core AO
 * - DoubleSide-safe hue-shift shader + leaf cutout customDepthMaterial (ZERO square shadows!)
 * - Optional thick round leaf-card shrubs + tall grass tufts hidden outside mid/near rings
 */
export function createHD2DTreeBatchSystem(placements = [], options = {}) {
  const group = new THREE.Group();
  group.name = options.name || 'hd2d_foliage_batch';

  const leafAtlasTex = createLeafClusterAtlas512();
  const barkTex = createBarkStreakTexture();
  const grassTuftTex = createTallGrassTuftTexture();
  const disposables = [];
  const trackGeo = (g) => { disposables.push(g); return g; };
  const trackMat = (m) => { disposables.push(m); return m; };

  const sharedBarkMat = trackMat(new THREE.MeshLambertMaterial({
    map: barkTex,
    color: 0xffffff,
  }));
  applyStylizedShader(sharedBarkMat, {
    cullTier: options.cullTier || 'far',
    stylizedLight: true,
    heightFog: true,
    cacheTag: 'hd2d_bark',
  });

  // Cutout depth material prevents rectangular block shadows from leaf cards!
  const sharedLeafDepthMat = trackMat(new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: leafAtlasTex,
    alphaTest: 0.45,
  }));

  const dummy = new THREE.Object3D();
  const bySpecies = new Map();
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    const sp = p.species && HD2D_LEAF_PALETTES[p.species] ? p.species : 'oak';
    if (!bySpecies.has(sp)) bySpecies.set(sp, []);
    bySpecies.get(sp).push(p);
  }

  let totalCardsWeighted = 0;
  let totalTreesCount = 0;
  let totalShrubsCount = 0;
  let treeDrawCalls = 0;
  let speciesBuilt = 0;
  const canopyMeshes = [];
  const trunkMeshes = [];

  for (const [species, list] of bySpecies.entries()) {
    if (list.length === 0) continue;
    const isPine = species === 'pine';
    const seedBase = 8821 + species.length * 97 + species.charCodeAt(0) * 31;
    const trunkInfo = createSlenderYForkedTrunkGeometry({
      height: isPine ? 9.2 : 7.4,
      seed: seedBase,
      archetype: isPine ? 'pine' : 'broadleaf',
    });
    const canopyInfo = createLeafCardCloudGeometry(trunkInfo, {
      seed: seedBase,
      archetype: isPine ? 'pine' : 'broadleaf',
    });
    const trunkGeo = trackGeo(trunkInfo.geometry);
    const canopyGeo = trackGeo(canopyInfo.geometry);

    const palette = HD2D_LEAF_PALETTES[species] || HD2D_LEAF_PALETTES.oak;
    const leafMat = trackMat(new THREE.MeshLambertMaterial({
      map: leafAtlasTex,
      color: 0xffffff,
      alphaTest: 0.45,
      transparent: false,
      depthWrite: true,
      side: THREE.DoubleSide,
      vertexColors: false,
    }));
    applyStylizedShader(leafMat, {
      leafCard: true,
      leafPalette: palette,
      cullTier: options.cullTier || 'far',
      heightFog: true,
      cacheTag: `hd2d_leaf_${palette.tag}`,
    });

    const tIM = new THREE.InstancedMesh(trunkGeo, sharedBarkMat, list.length);
    tIM.name = `hd2d_tree_trunk_${species}`;
    tIM.castShadow = true;
    tIM.receiveShadow = true;
    tIM.frustumCulled = false;
    tIM.userData.dynamic = true;
    tIM.userData._isHD2DFoliage = true;

    const cIM = new THREE.InstancedMesh(canopyGeo, leafMat, list.length);
    cIM.name = `hd2d_tree_canopy_${species}`;
    cIM.castShadow = true;
    cIM.receiveShadow = true;
    cIM.customDepthMaterial = sharedLeafDepthMat;
    cIM.frustumCulled = false;
    cIM.userData.dynamic = true;
    cIM.userData._isHD2DFoliage = true;
    cIM.userData._cardsPerCanopy = canopyInfo.cardCount;
    cIM.userData._bentNormals = true;
    cIM.userData._doubleSideFlipBypassed = true;
    cIM.userData._leafCutoutDepthMaterialSet = true;

    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const sc = p.scale ?? 1.0;
      const sx = sc * (p.scaleXZ ?? (0.94 + seededHash(i * 19 + seedBase) * 0.14));
      const sy = sc * (p.scaleY ?? (0.92 + seededHash(i * 29 + seedBase) * 0.18));
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rot ?? seededHash(i * 41 + seedBase) * Math.PI * 2, 0);
      dummy.scale.set(sx, sy, sx);
      dummy.updateMatrix();
      tIM.setMatrixAt(i, dummy.matrix);
      cIM.setMatrixAt(i, dummy.matrix);
    }
    tIM.instanceMatrix.needsUpdate = true;
    cIM.instanceMatrix.needsUpdate = true;

    group.add(tIM, cIM);
    trunkMeshes.push(tIM);
    canopyMeshes.push(cIM);
    totalCardsWeighted += canopyInfo.cardCount * list.length;
    totalTreesCount += list.length;
    treeDrawCalls += 2;
    speciesBuilt++;
  }

  // Optional round 0.9m-1.6m leaf-card shrub clusters (park corners, planter borders, wall skirts)
  const shrubs = options.shrubs || [];
  if (shrubs.length > 0) {
    const byShrubVar = new Map();
    for (let i = 0; i < shrubs.length; i++) {
      const s = shrubs[i];
      const v = s.variant && HD2D_LEAF_PALETTES[s.variant] ? s.variant : 'shrubGreen';
      if (!byShrubVar.has(v)) byShrubVar.set(v, []);
      byShrubVar.get(v).push(s);
    }
    const baseShrubGeo = trackGeo(createRoundShrubCardGeometry({ radius: 0.72, height: 1.08, cardCount: 12, seed: 3049 }));
    for (const [variant, sList] of byShrubVar.entries()) {
      const sPal = HD2D_LEAF_PALETTES[variant] || HD2D_LEAF_PALETTES.shrubGreen;
      const sMat = trackMat(new THREE.MeshLambertMaterial({
        map: leafAtlasTex,
        color: 0xffffff,
        alphaTest: 0.45,
        transparent: false,
        depthWrite: true,
        side: THREE.DoubleSide,
        vertexColors: false,
      }));
      applyStylizedShader(sMat, {
        leafCard: true,
        leafPalette: sPal,
        cullTier: 'mid',
        heightFog: true,
        cacheTag: `hd2d_shrub_${sPal.tag}`,
      });
      const sIM = new THREE.InstancedMesh(baseShrubGeo, sMat, sList.length);
      sIM.name = `hd2d_shrub_${variant}`;
      sIM.castShadow = true;
      sIM.receiveShadow = true;
      sIM.customDepthMaterial = sharedLeafDepthMat;
      sIM.frustumCulled = false;
      sIM.userData.dynamic = true;
      sIM.userData._isHD2DFoliage = true;
      sIM.userData._leafCutoutDepthMaterialSet = true;
      for (let i = 0; i < sList.length; i++) {
        const s = sList[i];
        const sc = s.scale ?? (0.85 + seededHash(i * 31) * 0.48); // 0.9m..1.6m diameter
        dummy.position.set(s.x, s.y, s.z);
        dummy.rotation.set(0, s.rot ?? seededHash(i * 53) * Math.PI * 2, 0);
        dummy.scale.set(sc * 1.08, sc * 0.88, sc * 1.08);
        dummy.updateMatrix();
        sIM.setMatrixAt(i, dummy.matrix);
      }
      sIM.instanceMatrix.needsUpdate = true;
      group.add(sIM);
      totalShrubsCount += sList.length;
    }
  }

  // Optional tall pixel grass tufts hugging tree bases & low stone rims
  const grassTufts = options.grassTufts || [];
  if (grassTufts.length > 0) {
    const gGeo = trackGeo(createTallGrassTuftGeometry());
    const gMat = trackMat(new THREE.MeshLambertMaterial({
      map: grassTuftTex,
      color: 0xffffff,
      alphaTest: 0.45,
      transparent: false,
      depthWrite: true,
      side: THREE.DoubleSide,
    }));
    applyStylizedShader(gMat, {
      cullTier: 'near',
      wind: { amp: 0.14, freq: 2.1, worldScale: 0.18, mode: 'top' },
      heightFog: true,
      cacheTag: 'hd2d_park_grass_tuft',
    });
    const gIM = new THREE.InstancedMesh(gGeo, gMat, grassTufts.length);
    gIM.name = 'hd2d_park_grass_tufts';
    gIM.castShadow = false;
    gIM.receiveShadow = true;
    gIM.frustumCulled = false;
    gIM.userData.dynamic = true;
    gIM.userData._isHD2DFoliage = true;
    for (let i = 0; i < grassTufts.length; i++) {
      const g = grassTufts[i];
      const sc = g.scale ?? (0.78 + seededHash(i * 23) * 0.46);
      dummy.position.set(g.x, g.y, g.z);
      dummy.rotation.set(0, g.rot ?? seededHash(i * 61) * Math.PI * 2, 0);
      dummy.scale.set(sc, sc * (0.85 + seededHash(i * 11) * 0.35), sc);
      dummy.updateMatrix();
      gIM.setMatrixAt(i, dummy.matrix);
    }
    gIM.instanceMatrix.needsUpdate = true;
    group.add(gIM);
  }

  const statsEntry = {
    name: group.name,
    speciesCount: speciesBuilt,
    totalTrees: totalTreesCount,
    totalShrubs: totalShrubsCount,
    treeDrawCalls,
    cardsPerCanopyAvg: totalTreesCount > 0 ? Number((totalCardsWeighted / totalTreesCount).toFixed(1)) : 0,
    bentNormalsActive: canopyMeshes.length > 0 && canopyMeshes.every((m) => m.userData._bentNormals === true),
    doubleSideFlipBypassed: canopyMeshes.length > 0 && canopyMeshes.every((m) => m.userData._doubleSideFlipBypassed === true),
    leafCutoutDepthMaterialSet: canopyMeshes.length > 0 && canopyMeshes.every((m) => Boolean(m.customDepthMaterial)),
  };
  _hd2dRegistry.add(statsEntry);

  function dispose() {
    _hd2dRegistry.delete(statsEntry);
    if (group.parent) group.parent.remove(group);
    for (const d of disposables) d.dispose();
  }

  return {
    group,
    trunkMeshes,
    canopyMeshes,
    getStats: () => statsEntry,
    dispose,
  };
}

/**
 * Aggregate live telemetry across all mounted HD-2D Foliage batches for runFoliageQualityAudit().
 */
export function getHD2DFoliageStats() {
  let speciesTotal = 0;
  let treeTotal = 0;
  let shrubTotal = 0;
  let drawCallsTotal = 0;
  let weightedCards = 0;
  let allBent = true;
  let allBypass = true;
  let allDepth = true;
  for (const s of _hd2dRegistry) {
    speciesTotal += s.speciesCount;
    treeTotal += s.totalTrees;
    shrubTotal += s.totalShrubs;
    drawCallsTotal += s.treeDrawCalls;
    weightedCards += s.cardsPerCanopyAvg * s.totalTrees;
    if (!s.bentNormalsActive) allBent = false;
    if (!s.doubleSideFlipBypassed) allBypass = false;
    if (!s.leafCutoutDepthMaterialSet) allDepth = false;
  }
  return {
    batchCount: _hd2dRegistry.size,
    speciesCount: speciesTotal,
    totalTrees: treeTotal,
    totalShrubs: shrubTotal,
    foliageDrawCallsTotal: drawCallsTotal,
    cardsPerCanopyAvg: treeTotal > 0 ? Number((weightedCards / treeTotal).toFixed(1)) : 0,
    bentNormalsActive: _hd2dRegistry.size > 0 && allBent,
    doubleSideFlipBypassed: _hd2dRegistry.size > 0 && allBypass,
    leafCutoutDepthMaterialSet: _hd2dRegistry.size > 0 && allDepth,
  };
}

