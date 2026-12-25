import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createLeafClusterAtlas512 } from './trees.js';
import {
  applyStylizedShader,
  checkRendererProgramErrors,
} from './shaders.js';
import {
  BUILDINGS_LOCAL,
  WALL_POLYGON_LOCAL,
  TIER2_POLYGON_LOCAL,
  FOUNTAIN_LOCAL,
  STATUE_PLAZA_LOCAL,
  KNIGHTS_HQ_LOCAL,
  WAYPOINT_LOCAL,
  WINDMILLS,
  ROADS,
  PARKS,
  STAIRS,
  tier1Y,
  tier2Y,
  isInsideMainWallLocal,
  pointInPolygonLocal,
  distToPolygonEdgeLocal,
  distToPolylineLocal,
  obbOverlap2D,
} from './cityLayout.js';

const FALLBACK_OUTER_WALL_HEIGHT = 16.0;

/**
 * Dynamically measure actual outer fortress wall height relative to tier1Y via Box3.
 * Falls back cleanly to 16.0m when cityRoot is unavailable (e.g. Node unit checks).
 */
function measureOuterWallHeight(cityRoot) {
  if (!cityRoot || typeof cityRoot.traverse !== 'function') {
    return FALLBACK_OUTER_WALL_HEIGHT;
  }
  try {
    cityRoot.updateMatrixWorld?.(true);
    const heights = [];
    const box = new THREE.Box3();
    cityRoot.traverse((obj) => {
      if (!obj.isMesh || !obj.geometry) return;
      const n = String(obj.name || '');
      if (
        n.includes('wall_parapet_macro') ||
        n.includes('wall_walk_macro') ||
        n.includes('wall_body_macro')
      ) {
        if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
        box.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
        const h = box.max.y - tier1Y;
        if (Number.isFinite(h) && h > 10 && h < 34) {
          heights.push(h);
        }
      }
    });
    if (heights.length === 0) return FALLBACK_OUTER_WALL_HEIGHT;
    heights.sort((a, b) => a - b);
    // Median captures the authentic perimeter fortress height (gate 14.7m -> north 23.2m)
    const mid = heights[Math.floor(heights.length * 0.5)];
    return Number(Math.max(14.0, Math.min(24.0, mid)).toFixed(2));
  } catch {
    return FALLBACK_OUTER_WALL_HEIGHT;
  }
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function makeColossalSpecs(wallH, mode = 'colossal') {
  const isSecondary = mode === 'secondary';
  return [
    {
      id: 'colossal_oak_nw',
      label: isSecondary
        ? 'Cây Điểm Nhấn 1 (Tây Bắc — Sồi Cổ)'
        : 'Cổ Thụ 1 (Tây Bắc — Thần Mộc Xanh Sồi Cổ)',
      searchCenters: [
        { lx: -68, lz: -46 },
        { lx: -66, lz: -54 },
        { lx: -72, lz: -64 },
        { lx: -62, lz: -38 },
        { lx: -56, lz: -58 },
        { lx: -74, lz: -112 },
      ],
      height: isSecondary ? 17.6 : clamp(wallH * 2.25, 34, 46),
      canopySpan: isSecondary ? 13.8 : clamp(wallH * 1.95, 28, 38),
      trunkDiameter: isSecondary ? 1.85 : 4.3,
      buttressRadius: isSecondary ? 3.2 : 6.9,
      planterRadius: isSecondary ? 3.8 : 6.8,
      rootCount: isSecondary ? 5 : 8,
      boughCount: isSecondary ? 5 : 7,
      domeCount: isSecondary ? 4 : 7,
      vineCount: isSecondary ? 5 : 16,
      benchCount: isSecondary ? 2 : 4,
      lanternCount: isSecondary ? 1 : 3,
      minWindmillDist: 28.5,
      seed: 9101,
      palette: { tag: 'colossalOak', core: '#274d24', mid: '#467a32', tip: '#6ba13a' },
      petalColor: '#6d9b41',
      petalAltColor: '#8eb352',
      flowerColors: [0xe6dfc4, 0xd4dc98, 0xeee8d2],
      canopyKey: 'oak',
    },
    {
      id: 'colossal_spring_east',
      label: isSecondary
        ? 'Cây Điểm Nhấn 2 (Đông — Hoa Xuân Dịu)'
        : 'Cổ Thụ 2 (Đông / Đông Bắc — Hoa Xuân Dịu)',
      searchCenters: [
        { lx: 90, lz: -24 },
        { lx: 86, lz: -18 },
        { lx: 94, lz: -10 },
        { lx: 84, lz: -34 },
        { lx: 98, lz: 8 },
        { lx: 64, lz: -118 },
      ],
      height: isSecondary ? 16.0 : clamp(wallH * 1.95, 28, 38),
      canopySpan: isSecondary ? 12.6 : clamp(wallH * 1.65, 24, 32),
      trunkDiameter: isSecondary ? 1.6 : 3.6,
      buttressRadius: isSecondary ? 2.9 : 5.75,
      planterRadius: isSecondary ? 3.55 : 5.9,
      rootCount: isSecondary ? 5 : 7,
      boughCount: isSecondary ? 5 : 6,
      domeCount: isSecondary ? 4 : 6,
      vineCount: isSecondary ? 4 : 13,
      benchCount: isSecondary ? 2 : 3,
      lanternCount: isSecondary ? 1 : 3,
      minWindmillDist: 30.5,
      seed: 9202,
      palette: { tag: 'colossalSpring', core: '#36583a', mid: '#6f9660', tip: '#eedad4' },
      petalColor: '#edd7d2',
      petalAltColor: '#f3ece4',
      flowerColors: [0xf2dce0, 0xf3ecdc, 0xe8c9cf],
      canopyKey: 'spring',
    },
    {
      id: 'colossal_gold_sw',
      label: isSecondary
        ? 'Cây Điểm Nhấn 3 (Tây Nam — Vàng Thu)'
        : 'Cổ Thụ 3 (Tây Nam — Vàng Thu / Nắng Ấm)',
      searchCenters: [
        { lx: -50, lz: 40 },
        { lx: -54, lz: 48 },
        { lx: -46, lz: 34 },
        { lx: -58, lz: 56 },
        { lx: -48, lz: 64 },
      ],
      height: isSecondary ? 14.8 : clamp(wallH * 1.75, 26, 34),
      canopySpan: isSecondary ? 11.8 : clamp(wallH * 1.50, 22, 29),
      trunkDiameter: isSecondary ? 1.45 : 3.2,
      buttressRadius: isSecondary ? 2.65 : 5.15,
      planterRadius: isSecondary ? 3.4 : 5.35,
      rootCount: isSecondary ? 5 : 6,
      boughCount: isSecondary ? 4 : 6,
      domeCount: isSecondary ? 4 : 6,
      vineCount: isSecondary ? 4 : 12,
      benchCount: isSecondary ? 2 : 3,
      lanternCount: isSecondary ? 1 : 2,
      minWindmillDist: 28.5,
      seed: 9303,
      palette: { tag: 'colossalGold', core: '#3c4f24', mid: '#4f6e30', tip: '#c49a3a' },
      petalColor: '#c49a3a',
      petalAltColor: '#a87d2e',
      flowerColors: [0xe9c97a, 0xeee1b4, 0xd8a852],
      canopyKey: 'gold',
    },
  ];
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

function prepGeo(raw, matrix = null, colorHex = null) {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (matrix) g.applyMatrix4(matrix);
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const count = g.getAttribute('position').count;
  if (!g.getAttribute('uv')) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  if (colorHex !== null) {
    const c = new THREE.Color(colorHex);
    const cols = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      cols[i * 3] = c.r;
      cols[i * 3 + 1] = c.g;
      cols[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  } else if (!g.getAttribute('color')) {
    const cols = new Float32Array(count * 3).fill(1);
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  }
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal' && attr !== 'uv' && attr !== 'color') {
      g.deleteAttribute(attr);
    }
  }
  return g;
}

function getLocalGroundY(lx, lz) {
  return pointInPolygonLocal(lx, lz, TIER2_POLYGON_LOCAL, 0) ? tier2Y : tier1Y;
}

function buildHouseExclusionBoxes(houses) {
  const out = [];
  for (let i = 0; i < houses.length; i++) {
    const b = houses[i];
    out.push({ lx: b.lx, lz: b.lz, w: b.w, d: b.d, rot: b.rot || 0 });
    if (b.archId === 'mod_balcony') {
      const s = b.totalScale || b.scale || 1.0;
      const c = Math.cos(b.rot || 0);
      const sn = Math.sin(b.rot || 0);
      const scx = b.lx + 6.05 * s * c + 4.0 * s * sn;
      const scz = b.lz - 6.05 * s * sn + 4.0 * s * c;
      out.push({ lx: scx, lz: scz, w: 4.5 * s, d: 2.3 * s, rot: b.rot || 0 });
    }
  }
  return out;
}

function pointToObbDist(px, pz, box) {
  const c = Math.cos(box.rot || 0);
  const sn = Math.sin(box.rot || 0);
  const dx = px - box.lx;
  const dz = pz - box.lz;
  const hx = dx * c - dz * sn;
  const hz = dx * sn + dz * c;
  const ox = Math.max(0, Math.abs(hx) - (box.w || 0) * 0.5);
  const oz = Math.max(0, Math.abs(hz) - (box.d || 0) * 0.5);
  return Math.hypot(ox, oz);
}

function measureClearances(lx, lz, houseExcl, planterRadius) {
  const insideWall = isInsideMainWallLocal(lx, lz, -1.0);
  const dWall = insideWall
    ? distToPolygonEdgeLocal(lx, lz, WALL_POLYGON_LOCAL)
    : -distToPolygonEdgeLocal(lx, lz, WALL_POLYGON_LOCAL);
  let dWindmill = 9999;
  for (const wm of WINDMILLS) {
    dWindmill = Math.min(dWindmill, Math.hypot(lx - wm.lx, lz - wm.lz));
  }
  let dRoad = Math.hypot(lx - FOUNTAIN_LOCAL.lx, lz - FOUNTAIN_LOCAL.lz) - FOUNTAIN_LOCAL.r;
  for (const r of ROADS) {
    dRoad = Math.min(dRoad, distToPolylineLocal(lx, lz, r.pts) - r.width * 0.5);
  }
  let dHouse = 9999;
  for (const hb of houseExcl) {
    dHouse = Math.min(dHouse, pointToObbDist(lx, lz, hb));
  }
  const dStatue =
    Math.hypot(lx - STATUE_PLAZA_LOCAL.lx, lz - STATUE_PLAZA_LOCAL.lz) - STATUE_PLAZA_LOCAL.poolR;
  const dWp = Math.hypot(lx - WAYPOINT_LOCAL.lx, lz - WAYPOINT_LOCAL.lz);
  const pad = planterRadius * 0.72;
  const hitsPark = PARKS.some((p) =>
    obbOverlap2D({ lx, lz, w: pad * 2, d: pad * 2, rot: 0 }, { lx: p.lx, lz: p.lz, w: p.w, d: p.d, rot: p.rotY || 0 }, 0.4)
  );
  const hitsStair = STAIRS.some((st) =>
    obbOverlap2D(
      { lx, lz, w: pad * 2.1, d: pad * 2.1, rot: 0 },
      { lx: st.lx, lz: (st.zBottom + st.zTop) * 0.5, w: st.width + 2.0, d: Math.abs(st.zBottom - st.zTop) + 4.0, rot: st.rotY || 0 },
      0.5
    )
  );
  const hitsHq = obbOverlap2D(
    { lx, lz, w: pad * 2, d: pad * 2, rot: 0 },
    { lx: KNIGHTS_HQ_LOCAL.lx, lz: KNIGHTS_HQ_LOCAL.lz + 2, w: 66, d: 50, rot: KNIGHTS_HQ_LOCAL.rotY },
    1.5
  );
  return { dWall, dWindmill, dRoad, dHouse, dStatue, dWp, hitsPark, hitsStair, hitsHq };
}

function negotiateTreePosition(spec, houseExcl, placed) {
  const minHouseEdge = 4.5 + spec.planterRadius; // >= 4.5m from planter edge to any house
  const isOk = (cl, lx, lz) =>
    cl.dWall >= 12.0 &&
    cl.dWindmill >= spec.minWindmillDist &&
    cl.dRoad >= 6.5 &&
    cl.dHouse >= minHouseEdge &&
    cl.dStatue >= 7.5 &&
    cl.dWp >= 8.5 &&
    !cl.hitsPark &&
    !cl.hitsStair &&
    !cl.hitsHq &&
    placed.every((p) => Math.hypot(lx - p.lx, lz - p.lz) >= 34.0);

  let best = null;
  let bestScore = -99999;

  for (const center of spec.searchCenters) {
    const cl0 = measureClearances(center.lx, center.lz, houseExcl, spec.planterRadius);
    if (isOk(cl0, center.lx, center.lz)) {
      return { lx: center.lx, lz: center.lz, ...cl0 };
    }
    // Shift within 18m radius around anchor to locate clearest spot
    for (let r = 2.5; r <= 18.0; r += 2.5) {
      const steps = 16;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const tx = Math.round((center.lx + Math.cos(a) * r) * 10) / 10;
        const tz = Math.round((center.lz + Math.sin(a) * r) * 10) / 10;
        const cl = measureClearances(tx, tz, houseExcl, spec.planterRadius);
        if (isOk(cl, tx, tz)) {
          return { lx: tx, lz: tz, ...cl };
        }
        const score =
          Math.min(cl.dWall, 18) * 1.4 +
          Math.min(cl.dWindmill, 34) * 1.3 +
          Math.min(cl.dRoad, 10) * 1.8 +
          Math.min(cl.dHouse, minHouseEdge + 6) * 1.2 -
          r * 0.25 -
          (cl.hitsPark || cl.hitsStair || cl.hitsHq ? 120 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = { lx: tx, lz: tz, ...cl };
        }
      }
    }
  }
  return best || { lx: spec.searchCenters[0].lx, lz: spec.searchCenters[0].lz, ...measureClearances(spec.searchCenters[0].lx, spec.searchCenters[0].lz, houseExcl, spec.planterRadius) };
}

/**
 * Custom tapered tube along a CatmullRomCurve3 with bark vertex-color darkening in crevices.
 */
function buildTaperedBranchTube(points, rStart, rEnd, tubularSegs, radialSegs, opts = {}) {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const verts = [];
  const norms = [];
  const uvs = [];
  const cols = [];
  const indices = [];

  const furrowAmp = opts.furrowAmp ?? 0.08;
  const furrowFreq = opts.furrowFreq ?? 5.0;
  const baseColor = new THREE.Color(opts.baseColor || '#4d3a2c');
  const tipColor = new THREE.Color(opts.tipColor || '#705844');
  const grooveDark = opts.grooveDark ?? 0.28;
  const uvVScale = opts.uvVScale ?? 3.5;
  const pt = new THREE.Vector3();
  const nVec = new THREE.Vector3();
  const cTmp = new THREE.Color();

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, pt);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    // Flared base profile for monumental ancient trunk
    const flare = opts.baseFlare ? Math.pow(1 - t, 3.6) * opts.baseFlare : 0;
    const radius = Math.max(0.08, THREE.MathUtils.lerp(rStart, rEnd, t) * (1 + flare));

    for (let j = 0; j <= radialSegs; j++) {
      const vFrac = j / radialSegs;
      const theta = vFrac * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);

      const ridge =
        Math.sin(theta * furrowFreq + t * (opts.twist ?? 3.2)) *
        furrowAmp *
        (1.0 - t * 0.45);
      const rMod = radius * (1.0 + ridge);

      nVec.set(
        cos * N.x + sin * B.x,
        cos * N.y + sin * B.y,
        cos * N.z + sin * B.z
      ).normalize();

      verts.push(
        pt.x + nVec.x * rMod,
        pt.y + nVec.y * rMod,
        pt.z + nVec.z * rMod
      );
      norms.push(nVec.x, nVec.y, nVec.z);
      uvs.push(vFrac * (opts.uvUScale ?? 2.0), t * uvVScale);

      // Deep vertex color AO in bark grooves + root base + crotch darkening
      const ridgeShade = 1.0 - grooveDark * Math.max(0, -ridge / Math.max(0.001, furrowAmp));
      const heightShade = THREE.MathUtils.lerp(0.58, 1.05, Math.min(1, t * 1.4));
      cTmp.copy(baseColor).lerp(tipColor, t).multiplyScalar(ridgeShade * heightShade);
      cols.push(cTmp.r, cTmp.g, cTmp.b);
    }
  }

  const row = radialSegs + 1;
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * row + j;
      const b = (i + 1) * row + j;
      const c = (i + 1) * row + (j + 1);
      const d = i * row + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return prepGeo(geo);
}

/**
 * Build a cupped 2x2 atlas leaf-card mapped to one quadrant tile (matching src/trees.js atlas!).
 */
function buildCuppedLeafCard(cardSize, tileIndex, cupDepth = 0.24) {
  const geo = new THREE.PlaneGeometry(cardSize, cardSize, 2, 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) / (cardSize * 0.5);
    const y = pos.getY(i) / (cardSize * 0.5);
    pos.setZ(i, -(x * x + y * y) * cardSize * cupDepth);
  }
  const uv = geo.attributes.uv;
  const col = tileIndex % 2;
  const row = Math.floor(tileIndex / 2) % 2;
  const pad = 0.015;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(
      i,
      col * 0.5 + pad + uv.getX(i) * (0.5 - pad * 2),
      row * 0.5 + pad + uv.getY(i) * (0.5 - pad * 2)
    );
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Build a multi-dome asymmetric umbrella canopy made strictly of cupped leaf-cards
 * with bent canopy normals and core-to-outer AO encoded in vertex attribute color.r.
 */
function buildColossalCanopyGeometry(domes, seed) {
  const rng = makeRng(seed);
  const parts = [];
  const up = new THREE.Vector3(0, 1, 0);
  const tmpV = new THREE.Vector3();
  const dummy = new THREE.Object3D();

  for (let di = 0; di < domes.length; di++) {
    const d = domes[di];
    const center = d.center;
    const rx = d.rx;
    const ry = d.ry;
    const rz = d.rz;
    const count = d.cardCount;

    for (let ci = 0; ci < count; ci++) {
      // Fibonacci-like distribution favoring wide fluffy dome outer shell + dark interior core
      const isCore = ci < Math.floor(count * 0.28);
      const phi = Math.acos(clamp(isCore ? -0.55 + rng() * 0.9 : -0.35 + rng() * 1.25, -1, 1));
      const theta = (ci * 2.39996 + rng() * 0.45) % (Math.PI * 2);
      const shellR = isCore ? 0.42 + rng() * 0.28 : 0.72 + rng() * 0.30;

      const lx = center.x + Math.sin(phi) * Math.cos(theta) * rx * shellR;
      const ly = center.y + Math.cos(phi) * ry * shellR;
      const lz = center.z + Math.sin(phi) * Math.sin(theta) * rz * shellR;

      const cardSize = d.cardSize * (0.86 + rng() * 0.34);
      const tileIdx = Math.floor(rng() * 4);
      const card = buildCuppedLeafCard(cardSize, tileIdx, 0.22);

      // Orient cards radially outward/upward with playful organic roll
      dummy.position.set(lx, ly, lz);
      dummy.lookAt(lx + (lx - center.x) * 1.4, ly + (ly - center.y) * 1.2 + ry * 0.7, lz + (lz - center.z) * 1.4);
      dummy.rotateZ((rng() - 0.5) * 1.4);
      dummy.rotateX((rng() - 0.5) * 0.48);
      dummy.scale.set(1.0 + (rng() - 0.5) * 0.16, 1.0 + (rng() - 0.5) * 0.14, 1);
      dummy.updateMatrix();
      card.applyMatrix4(dummy.matrix);

      // Compute Bent Canopy Normal + Core-to-Outer AO (matches src/trees.js leafCard shader!)
      const pAttr = card.getAttribute('position');
      const nAttr = card.getAttribute('normal');
      const cols = new Float32Array(pAttr.count * 3);
      const radialFrac = clamp(shellR, 0.35, 1.05);
      const vertFrac = clamp((ly - (center.y - ry)) / Math.max(0.5, ry * 2.0), 0, 1);
      const baseAo = isCore
        ? 0.28 + rng() * 0.16
        : clamp(0.48 + radialFrac * 0.26 + vertFrac * 0.26, 0.42, 1.0);

      for (let vi = 0; vi < pAttr.count; vi++) {
        tmpV.set(
          pAttr.getX(vi) - center.x,
          pAttr.getY(vi) - center.y,
          pAttr.getZ(vi) - center.z
        );
        if (tmpV.lengthSq() < 1e-4) tmpV.set(0, 1, 0);
        else tmpV.normalize();
        tmpV.lerp(up, 0.38).normalize();
        nAttr.setXYZ(vi, tmpV.x, tmpV.y, tmpV.z);
        const cornerBias = clamp(((pAttr.getY(vi) - ly) / cardSize) * 0.14, -0.07, 0.08);
        const ao = clamp(baseAo + cornerBias, 0.28, 1.0);
        cols[vi * 3] = ao;
        cols[vi * 3 + 1] = ao;
        cols[vi * 3 + 2] = ao;
      }
      nAttr.needsUpdate = true;
      card.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      parts.push(prepGeo(card));
      card.dispose();
    }
  }

  const merged = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Slender crossed-quad understory tuft (tall grass / fern / low bush) with alpha-tested canvas texture.
 */
function createUnderstoryTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const blades = [
      { x: 64, h: 108, w: 18, tilt: 0 },
      { x: 42, h: 92, w: 16, tilt: -22 },
      { x: 86, h: 94, w: 16, tilt: 22 },
      { x: 24, h: 72, w: 14, tilt: -34 },
      { x: 104, h: 74, w: 14, tilt: 34 },
      { x: 52, h: 78, w: 14, tilt: -10 },
      { x: 76, h: 80, w: 14, tilt: 11 },
    ];
    for (const b of blades) {
      ctx.beginPath();
      ctx.moveTo(b.x - b.w * 0.5, size);
      ctx.quadraticCurveTo(b.x + b.tilt * 0.45 - b.w * 0.25, size - b.h * 0.55, b.x + b.tilt, size - b.h);
      ctx.quadraticCurveTo(b.x + b.tilt * 0.45 + b.w * 0.25, size - b.h * 0.55, b.x + b.w * 0.5, size);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, size, 0, size - b.h);
      grad.addColorStop(0, '#5a6e42');
      grad.addColorStop(0.55, '#a8c27d');
      grad.addColorStop(1, '#e6f0c8');
      ctx.fillStyle = grad;
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createCrossedTuftGeometry(width, height) {
  const parts = [];
  for (let i = 0; i < 2; i++) {
    const p = new THREE.PlaneGeometry(width, height, 1, 1);
    p.translate(0, height * 0.5, 0);
    p.rotateY((i * Math.PI) / 2 + Math.PI * 0.12);
    parts.push(prepGeo(p));
    p.dispose();
  }
  const merged = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  return merged;
}

function createCurvedBenchParts(parts, x, y, z, rotY) {
  const dummy = new THREE.Object3D();
  dummy.position.set(x, y, z);
  dummy.rotation.set(0, rotY, 0);
  dummy.updateMatrix();
  const baseM = dummy.matrix.clone();

  const localM = new THREE.Matrix4();
  const addPart = (geo, px, py, pz, rx, ry, rz, colorHex) => {
    dummy.position.set(px, py, pz);
    dummy.rotation.set(rx, ry, rz);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    localM.multiplyMatrices(baseM, dummy.matrix);
    parts.push(prepGeo(geo, localM, colorHex));
    geo.dispose();
  };

  // Curved 3-segment wooden seat + backrest + stout legs
  const segs = 3;
  for (let i = 0; i < segs; i++) {
    const f = i - 1;
    const ang = f * 0.14;
    addPart(new THREE.BoxGeometry(0.95, 0.10, 0.58), f * 0.88, 0.50, Math.abs(f) * 0.08, 0, ang, 0, '#7c5838');
    addPart(new THREE.BoxGeometry(0.92, 0.08, 0.09), f * 0.88, 0.86, Math.abs(f) * 0.08 - 0.27, -0.14, ang, 0, '#6e4d31');
  }
  for (const lx of [-1.05, 0, 1.05]) {
    addPart(new THREE.BoxGeometry(0.14, 0.52, 0.46), lx, 0.24, Math.abs(lx) * 0.06, 0, 0, 0, '#4f3a29');
    addPart(new THREE.BoxGeometry(0.10, 0.46, 0.09), lx, 0.72, Math.abs(lx) * 0.06 - 0.26, -0.14, 0, 0, '#4f3a29');
  }
}

function createStoneLanternParts(stoneParts, glassMatrices, x, y, z, rotY) {
  const dummy = new THREE.Object3D();
  dummy.position.set(x, y, z);
  dummy.rotation.set(0, rotY, 0);
  dummy.updateMatrix();
  const baseM = dummy.matrix.clone();
  const localM = new THREE.Matrix4();

  const addStone = (geo, px, py, pz, colorHex) => {
    dummy.position.set(px, py, pz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    localM.multiplyMatrices(baseM, dummy.matrix);
    stoneParts.push(prepGeo(geo, localM, colorHex));
    geo.dispose();
  };

  // Low European/RPG carved stone pedestal lantern (~1.75m tall, grounded deeply to -0.20m)
  addStone(new THREE.CylinderGeometry(0.42, 0.48, 0.42, 6), 0, 0.01, 0, '#8d8b7e');
  addStone(new THREE.CylinderGeometry(0.16, 0.24, 0.88, 6), 0, 0.62, 0, '#a39f90');
  addStone(new THREE.CylinderGeometry(0.32, 0.22, 0.16, 6), 0, 1.12, 0, '#8d8b7e');
  addStone(new THREE.CylinderGeometry(0.05, 0.46, 0.34, 6), 0, 1.66, 0, '#7c7e74');
  // 4 thin corner mullions framing the lantern glass
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    addStone(new THREE.BoxGeometry(0.06, 0.36, 0.06), Math.cos(a) * 0.20, 1.36, Math.sin(a) * 0.20, '#6a6a62');
  }
  dummy.position.set(0, 1.36, 0);
  dummy.rotation.set(0, 0, 0);
  dummy.scale.set(1, 1, 1);
  dummy.updateMatrix();
  localM.multiplyMatrices(baseM, dummy.matrix);
  glassMatrices.push(localM.clone());
}

/**
 * Create the 3 Colossal Landmark Ancient Trees + full micro-ecosystems inside the citadel.
 */
export function createCityHeroTreesSystem({
  renderer = null,
  textures = {},
  houses = BUILDINGS_LOCAL,
  cityRoot = null,
  mode = 'colossal',
} = {}) {
  const group = new THREE.Group();
  group.name = 'city_hero_trees_system';

  const ownedGeos = [];
  const ownedMats = [];
  const ownedTexs = [];
  const treeCentersLocal = [];
  const treeAuditRows = [];

  let isBuilt = false;
  let outerWallHeight = FALLBACK_OUTER_WALL_HEIGHT;
  let drawCalls = 0;
  let totalTris = 0;

  let lanternGlassMat = null;
  let understoryGroupRefs = [];
  let driftPoints = null;
  let driftData = null;

  function build() {
    try {
      outerWallHeight = measureOuterWallHeight(cityRoot);
      const specs = makeColossalSpecs(outerWallHeight, mode);
      const lowestClearanceTarget = mode === 'secondary' ? 4.8 : Math.max(9.0, outerWallHeight * 0.65);

      const atlas512 = createLeafClusterAtlas512();
      const tuftTex = createUnderstoryTexture();
      ownedTexs.push(tuftTex);

      const houseExcl = buildHouseExclusionBoxes(houses);

      const trunkParts = [];
      const stoneParts = [];
      const soilParts = [];
      const benchParts = [];
      const vineParts = [];
      const lanternGlassMatrices = [];

      const foliageTransforms = []; // crossed grass/fern/bush
      const foliageColors = [];
      const flowerTransforms = []; // wildflowers & mushrooms
      const flowerColors = [];
      const fallenTransforms = []; // wide leaf/petal apron
      const fallenColors = [];

      const driftPositions = [];
      const driftColors = [];
      const driftPhases = [];
      const driftRadii = [];
      const driftCenters = [];
      const driftBaseYs = [];
      const driftMaxYs = [];

      const dummy = new THREE.Object3D();
      const tmpColor = new THREE.Color();

      for (let ti = 0; ti < specs.length; ti++) {
        const spec = specs[ti];
        const rng = makeRng(spec.seed);
        const pos = negotiateTreePosition(spec, houseExcl, treeCentersLocal);
        treeCentersLocal.push({
          id: spec.id,
          lx: pos.lx,
          lz: pos.lz,
          planterRadius: spec.planterRadius,
        });

        const baseY = getLocalGroundY(pos.lx, pos.lz);
        const pr = spec.planterRadius;
        const rBase = spec.trunkDiameter * 0.5;
        const yawOffset = rng() * Math.PI * 2;
        const cosY = Math.cos(yawOffset);
        const sinY = Math.sin(yawOffset);
        const toLocal = (dx, dy, dz) =>
          new THREE.Vector3(
            pos.lx + dx * cosY - dz * sinY,
            baseY + dy,
            pos.lz + dx * sinY + dz * cosY
          );

        // 1. Gnarled slightly leaning & twisted colossal trunk
        const leanX = (rng() - 0.5) * 1.4;
        const leanZ = (rng() - 0.5) * 1.4;
        const splitY = Math.max(lowestClearanceTarget + 0.8, spec.height * 0.36);
        const trunkPts = [
          toLocal(0, -0.55, 0),
          toLocal(leanX * 0.25, splitY * 0.32, leanZ * 0.25),
          toLocal(leanX * 0.72 + Math.sin(ti + 1) * 0.5, splitY * 0.68, leanZ * 0.65),
          toLocal(leanX * 0.9, splitY, leanZ * 0.9),
          toLocal(leanX * 0.65, spec.height * 0.56, leanZ * 0.65),
          toLocal(leanX * 0.45, spec.height * 0.72, leanZ * 0.45),
        ];
        trunkParts.push(
          buildTaperedBranchTube(trunkPts, rBase, rBase * 0.30, 14, 10, {
            baseFlare: 0.42,
            furrowAmp: 0.14,
            furrowFreq: 7.0,
            twist: 3.6,
            baseColor: '#413022',
            tipColor: '#69533e',
            grooveDark: 0.34,
            uvUScale: 3.0,
            uvVScale: 6.5,
          })
        );

        // 2. 6-8 Flared Buttress Roots climbing up the trunk & spilling slightly over stone curb
        for (let ri = 0; ri < spec.rootCount; ri++) {
          const a = (ri / spec.rootCount) * Math.PI * 2 + (rng() - 0.5) * 0.28;
          const reach = spec.buttressRadius * (0.88 + rng() * 0.18);
          const climbH = 3.2 + rng() * 2.2;
          const wobble = (rng() - 0.5) * 0.26;
          const rPts = [
            toLocal(Math.cos(a) * rBase * 0.55, climbH, Math.sin(a) * rBase * 0.55),
            toLocal(Math.cos(a + wobble * 0.5) * rBase * 1.45, climbH * 0.42, Math.sin(a + wobble * 0.5) * rBase * 1.45),
            toLocal(Math.cos(a + wobble) * (pr * 0.78), 0.72 + rng() * 0.28, Math.sin(a + wobble) * (pr * 0.78)),
            toLocal(Math.cos(a + wobble * 1.2) * reach, 0.18, Math.sin(a + wobble * 1.2) * reach),
            toLocal(Math.cos(a + wobble * 1.25) * (reach + 0.45), -0.35, Math.sin(a + wobble * 1.25) * (reach + 0.45)),
          ];
          trunkParts.push(
            buildTaperedBranchTube(rPts, rBase * 0.36, 0.24, 9, 6, {
              furrowAmp: 0.10,
              furrowFreq: 4.0,
              baseColor: '#3c2d21',
              tipColor: '#584434',
              grooveDark: 0.30,
              uvVScale: 2.5,
            })
          );
        }

        // 3. Asymmetric Primary Boughs (starting strictly above lowestClearanceTarget!) + Secondary Limbs + Canopy Domes
        const domes = [];
        const canopyRadiusXZ = spec.canopySpan * 0.5;
        const vineAnchors = [];

        // Central upper crown dome
        domes.push({
          center: new THREE.Vector3(
            pos.lx + leanX * 0.4,
            baseY + spec.height * 0.80,
            pos.lz + leanZ * 0.4
          ),
          rx: canopyRadiusXZ * 0.62,
          ry: spec.height * 0.16,
          rz: canopyRadiusXZ * 0.58,
          cardCount: 44,
          cardSize: spec.canopySpan * 0.26,
        });

        const crownStartLocalY = Math.max(lowestClearanceTarget + 1.2, splitY);
        for (let bi = 0; bi < spec.boughCount; bi++) {
          const a = (bi / spec.boughCount) * Math.PI * 2 + (rng() - 0.5) * 0.42;
          const bReach = canopyRadiusXZ * (0.58 + rng() * 0.24);
          const startY = crownStartLocalY + (bi % 3) * (spec.height * 0.085);
          const endY = Math.max(
            lowestClearanceTarget + 2.8,
            spec.height * (0.58 + (bi % 3) * 0.09 + rng() * 0.06)
          );
          const midY = (startY + endY) * 0.5 + 0.8;

          const p0 = toLocal(leanX * 0.7, startY, leanZ * 0.7);
          const p1 = toLocal(
            leanX * 0.6 + Math.cos(a) * bReach * 0.48,
            midY,
            leanZ * 0.6 + Math.sin(a) * bReach * 0.48
          );
          const p2 = toLocal(
            leanX * 0.5 + Math.cos(a + 0.12) * bReach,
            endY,
            leanZ * 0.5 + Math.sin(a + 0.12) * bReach
          );

          trunkParts.push(
            buildTaperedBranchTube([p0, p1, p2], rBase * 0.34, rBase * 0.12, 8, 6, {
              furrowAmp: 0.07,
              furrowFreq: 4.0,
              baseColor: '#4c3829',
              tipColor: '#6d553f',
              uvVScale: 3.0,
            })
          );

          // Store vine anchor along mid-outer bough
          vineAnchors.push(p1.clone().lerp(p2, 0.35));
          vineAnchors.push(p2.clone());

          // 2 secondary sub-branches per primary bough reaching into the canopy clouds
          for (let sbi = 0; sbi < 2; sbi++) {
            const sa = a + (sbi === 0 ? -0.45 : 0.45) + (rng() - 0.5) * 0.2;
            const sLen = canopyRadiusXZ * (0.28 + rng() * 0.14);
            const sp0 = p1.clone().lerp(p2, 0.45);
            const sp1 = toLocal(
              leanX * 0.5 + Math.cos(a) * bReach * 0.75 + Math.cos(sa) * sLen,
              endY + 1.8 + rng() * 2.2,
              leanZ * 0.5 + Math.sin(a) * bReach * 0.75 + Math.sin(sa) * sLen
            );
            trunkParts.push(
              buildTaperedBranchTube([sp0, sp1], rBase * 0.15, 0.14, 5, 5, {
                baseColor: '#564030',
                tipColor: '#755c44',
                uvVScale: 2.0,
              })
            );
          }

          if (domes.length < spec.domeCount + 1) {
            const domeY = Math.max(
              lowestClearanceTarget + 3.8 + spec.height * 0.06,
              endY + spec.height * 0.06
            );
            domes.push({
              center: new THREE.Vector3(p2.x, baseY + (domeY - 0.0), p2.z),
              rx: canopyRadiusXZ * (0.38 + rng() * 0.12),
              ry: spec.height * (0.10 + rng() * 0.035),
              rz: canopyRadiusXZ * (0.36 + rng() * 0.12),
              cardCount: 28,
              cardSize: spec.canopySpan * 0.24,
            });
          }
        }

        // Build merged leaf-card canopy mesh (far cull = 1200m, alphaTest: 0.45, NO transparent!)
        const canopyGeo = buildColossalCanopyGeometry(domes, spec.seed + 91);
        canopyGeo.computeBoundingBox();
        const cSize = new THREE.Vector3();
        canopyGeo.boundingBox.getSize(cSize);
        const actualWidth = Math.max(cSize.x, cSize.z);
        const targetSpan = spec.canopySpan;
        const cScaleXZ = actualWidth > 1.0 ? targetSpan / actualWidth : 1.0;

        // Guarantee lowest leaf edge stays >= lowestClearanceTarget
        const rawMinY = canopyGeo.boundingBox.min.y - baseY;
        const liftY = rawMinY < lowestClearanceTarget ? lowestClearanceTarget - rawMinY : 0;

        const leafMat = new THREE.MeshLambertMaterial({
          name: `MI_ColossalLeaf_${spec.id}`,
          map: atlas512,
          alphaTest: 0.45,
          transparent: false,
          side: THREE.DoubleSide,
          vertexColors: true,
        });
        applyStylizedShader(leafMat, {
          leafCard: true,
          leafPalette: spec.palette,
          heightFog: true,
          stylizedLight: true,
          cullTier: 'far', // visible from Toàn Cảnh Thành / Cầu Thành!
          cacheTag: `colossal_leaf_${spec.palette.tag}`,
        });
        ownedMats.push(leafMat);

        const canopyMesh = new THREE.Mesh(canopyGeo, leafMat);
        canopyMesh.name = `city_colossal_canopy_${spec.canopyKey}`;
        // Scale around tree local center so canopy stays anchored directly over trunk
        canopyMesh.position.set(pos.lx * (1 - cScaleXZ), liftY, pos.lz * (1 - cScaleXZ));
        canopyMesh.scale.set(cScaleXZ, 1.0, cScaleXZ);
        canopyMesh.castShadow = true;
        canopyMesh.receiveShadow = true;
        canopyMesh.frustumCulled = false;
        canopyMesh.userData._skipBatch = true;
        group.add(canopyMesh);
        ownedGeos.push(canopyGeo);
        totalTris += countGeoTris(canopyGeo);
        drawCalls++;

        // 4. 10-18 hanging banyan aerial roots & trailing vines (stop >= 3.2m above ground)
        for (let vi = 0; vi < spec.vineCount; vi++) {
          const anchor = vineAnchors[vi % vineAnchors.length];
          const vRad = 0.045 + rng() * 0.04;
          const distFromTrunk = Math.hypot(anchor.x - pos.lx, anchor.z - pos.lz);
          const minTipY = distFromTrunk > pr + 0.5 ? baseY + 3.4 + rng() * 2.2 : baseY + 2.6 + rng() * 1.4;
          const maxLen = Math.max(2.0, anchor.y - minTipY);
          const len = maxLen * (0.55 + rng() * 0.42);
          const vineGeo = new THREE.PlaneGeometry(vRad * 2.6, len, 1, 3);
          // Shift so top is y=0 (attached to branch), bottom is -len
          vineGeo.translate(0, -len * 0.5, 0);
          vineGeo.rotateY(rng() * Math.PI);
          vineGeo.translate(anchor.x + (rng() - 0.5) * 0.8, anchor.y, anchor.z + (rng() - 0.5) * 0.8);
          // Color: darker greenish-brown near bark, softer olive near tip
          const pCount = vineGeo.getAttribute('position').count;
          const vCols = new Float32Array(pCount * 3);
          const uvA = vineGeo.getAttribute('uv');
          for (let k = 0; k < pCount; k++) {
            const topMix = uvA.getY(k);
            vCols[k * 3] = THREE.MathUtils.lerp(0.28, 0.36, topMix);
            vCols[k * 3 + 1] = THREE.MathUtils.lerp(0.42, 0.30, topMix);
            vCols[k * 3 + 2] = THREE.MathUtils.lerp(0.22, 0.21, topMix);
          }
          vineGeo.setAttribute('color', new THREE.BufferAttribute(vCols, 3));
          vineParts.push(prepGeo(vineGeo));
          vineGeo.dispose();
        }

        // 5. Giant Octagonal/Rugged Stone Curbstone Planter (10..14m diameter, wall 0.55m buried to -0.45m)
        const sides = 10;
        const wallH = 1.0; // spans [-0.45, +0.55]
        const wallThick = 0.62;
        const chord = 2 * pr * Math.tan(Math.PI / sides) + 0.36;
        for (let si = 0; si < sides; si++) {
          const a = (si / sides) * Math.PI * 2;
          const curbWobble = (rng() - 0.5) * 0.16;
          const curb = new THREE.BoxGeometry(chord, wallH, wallThick);
          dummy.position.set(
            pos.lx + Math.sin(a) * (pr + curbWobble),
            baseY + 0.05,
            pos.lz + Math.cos(a) * (pr + curbWobble)
          );
          dummy.rotation.set(0, a, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          stoneParts.push(prepGeo(curb, dummy.matrix, si % 2 === 0 ? '#a9a395' : '#9c9789'));
          curb.dispose();

          // Flat coping lip along top of stone curbstone
          const cap = new THREE.BoxGeometry(chord + 0.08, 0.14, wallThick + 0.18);
          dummy.position.y = baseY + 0.55;
          dummy.updateMatrix();
          stoneParts.push(prepGeo(cap, dummy.matrix, '#bdb6a7'));
          cap.dispose();
        }

        // 4-6 large mossy boulders nestled between buttress roots
        const boulderCount = 4 + (ti === 0 ? 2 : 1);
        for (let bi = 0; bi < boulderCount; bi++) {
          const a = (bi / boulderCount) * Math.PI * 2 + rng() * 0.55;
          const rad = pr * (0.46 + rng() * 0.28);
          const bSize = 0.72 + rng() * 0.45;
          const rock = new THREE.DodecahedronGeometry(bSize, 0);
          dummy.position.set(pos.lx + Math.cos(a) * rad, baseY + 0.52, pos.lz + Math.sin(a) * rad);
          dummy.rotation.set(rng(), rng() * Math.PI, rng());
          dummy.scale.set(1.25 + rng() * 0.25, 0.65 + rng() * 0.2, 1.05 + rng() * 0.2);
          dummy.updateMatrix();
          stoneParts.push(prepGeo(rock, dummy.matrix, bi % 2 === 0 ? '#6e7e64' : '#858578'));
          rock.dispose();
        }

        // Bumpy mossy earth mound (+0.35m .. +0.75m inside stone curb)
        const moundOuter = new THREE.CylinderGeometry(pr - 0.18, pr - 0.04, 0.80, 12);
        dummy.position.set(pos.lx, baseY - 0.04, pos.lz);
        dummy.rotation.set(0, Math.PI / 12, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        soilParts.push(prepGeo(moundOuter, dummy.matrix, '#446334'));
        moundOuter.dispose();

        const moundInner = new THREE.CylinderGeometry(pr * 0.52, pr * 0.78, 0.42, 10);
        dummy.position.set(pos.lx, baseY + 0.54, pos.lz);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        soilParts.push(prepGeo(moundInner, dummy.matrix, '#4c6e38'));
        moundInner.dispose();

        // 6. 3-4 Curved Wooden Benches hugging the outer stone curb
        for (let bni = 0; bni < spec.benchCount; bni++) {
          const ba = (bni / spec.benchCount) * Math.PI * 2 + 0.35 + ti * 0.45;
          const dist = pr + 0.86;
          createCurvedBenchParts(
            benchParts,
            pos.lx + Math.sin(ba) * dist,
            baseY,
            pos.lz + Math.cos(ba) * dist,
            ba
          );
        }

        // 7. 2-3 Low European Stone Lanterns flanking planter perimeter (emissive glow ONLY, NO PointLight!)
        for (let li = 0; li < spec.lanternCount; li++) {
          const la = (li / spec.lanternCount) * Math.PI * 2 + Math.PI / spec.benchCount + 0.25 + ti * 0.5;
          const lDist = pr + 1.15;
          createStoneLanternParts(
            stoneParts,
            lanternGlassMatrices,
            pos.lx + Math.sin(la) * lDist,
            baseY,
            pos.lz + Math.cos(la) * lDist,
            la
          );
        }

        // 8. Lush Understory (~75% coverage inside mossy mound: grass, ferns, low shrubs + hanging curb moss)
        const grassCount = 92;
        for (let gi = 0; gi < grassCount; gi++) {
          const a = rng() * Math.PI * 2;
          const r = rBase * 0.92 + Math.sqrt(rng()) * (pr - rBase * 1.0 - 0.15);
          const moundY = r < pr * 0.62 ? baseY + 0.68 : baseY + 0.36;
          dummy.position.set(pos.lx + Math.cos(a) * r, moundY, pos.lz + Math.sin(a) * r);
          dummy.rotation.set(0, rng() * Math.PI * 2, 0);
          const scXZ = 0.85 + rng() * 0.95;
          const scY = 0.72 + rng() * 1.05;
          dummy.scale.set(scXZ, scY, scXZ);
          dummy.updateMatrix();
          foliageTransforms.push(dummy.matrix.clone());
          foliageColors.push(gi % 3 === 0 ? '#4f7a38' : gi % 3 === 1 ? '#628e42' : '#3d6330');
        }
        // Trailing moss draping over outer lip of stone curb
        for (let mi = 0; mi < 14; mi++) {
          const a = (mi / 14) * Math.PI * 2 + rng() * 0.2;
          const mr = pr + 0.36;
          dummy.position.set(pos.lx + Math.sin(a) * mr, baseY + 0.16, pos.lz + Math.cos(a) * mr);
          dummy.rotation.set(0, a, 0);
          dummy.scale.set(1.1 + rng() * 0.6, 0.55 + rng() * 0.35, 0.45);
          dummy.updateMatrix();
          foliageTransforms.push(dummy.matrix.clone());
          foliageColors.push('#4d7335');
        }

        // Wildflowers & small woodland mushroom clusters
        const flCount = 42;
        for (let fi = 0; fi < flCount; fi++) {
          const a = rng() * Math.PI * 2;
          const r = rBase + 0.35 + Math.sqrt(rng()) * (pr - rBase - 0.55);
          const moundY = r < pr * 0.62 ? baseY + 0.74 : baseY + 0.42;
          const isMushroom = fi % 6 === 0;
          dummy.position.set(pos.lx + Math.cos(a) * r, moundY, pos.lz + Math.sin(a) * r);
          dummy.rotation.set(0, rng() * Math.PI * 2, 0);
          const sc = isMushroom ? 0.55 + rng() * 0.45 : 0.7 + rng() * 0.75;
          dummy.scale.set(sc, isMushroom ? sc * 0.7 : sc * 1.15, sc);
          dummy.updateMatrix();
          flowerTransforms.push(dummy.matrix.clone());
          flowerColors.push(isMushroom ? 0xd9a774 : spec.flowerColors[fi % spec.flowerColors.length]);
        }

        // 9. Wide Fallen Leaf / Petal Apron (r = 8m..13m outside stone curb, polygonOffset +0.03m)
        const fallenCount = 62;
        for (let fi = 0; fi < fallenCount; fi++) {
          const a = rng() * Math.PI * 2;
          const r = pr + 0.75 + Math.sqrt(rng()) * (5.8 + ti * 0.35);
          dummy.position.set(pos.lx + Math.cos(a) * r, baseY + 0.03, pos.lz + Math.sin(a) * r);
          dummy.rotation.set(0, rng() * Math.PI * 2, 0);
          const sc = 0.7 + rng() * 1.25;
          dummy.scale.set(sc, 1, sc);
          dummy.updateMatrix();
          fallenTransforms.push(dummy.matrix.clone());
          fallenColors.push(fi % 2 === 0 ? spec.petalColor : spec.petalAltColor);
        }

        // 10. Drifting Leaf / Petal Particles (33 per tree -> 99 total <= 110!)
        const pCount = 33;
        for (let pi = 0; pi < pCount; pi++) {
          const a = rng() * Math.PI * 2;
          const rad = 2.8 + rng() * (canopyRadiusXZ * 0.85);
          const minY = baseY + Math.max(3.5, lowestClearanceTarget * 0.45);
          const maxY = baseY + spec.height * 0.88;
          const py = minY + rng() * (maxY - minY);
          driftPositions.push(pos.lx + Math.cos(a) * rad, py, pos.lz + Math.sin(a) * rad);
          tmpColor.set(pi % 2 === 0 ? spec.petalColor : spec.petalAltColor);
          driftColors.push(tmpColor.r, tmpColor.g, tmpColor.b);
          driftPhases.push(rng() * Math.PI * 2);
          driftRadii.push(rad);
          driftCenters.push(pos.lx, pos.lz);
          driftBaseYs.push(minY);
          driftMaxYs.push(maxY);
        }

        treeAuditRows.push({
          id: spec.id,
          label: spec.label,
          lx: Number(pos.lx.toFixed(1)),
          lz: Number(pos.lz.toFixed(1)),
          heightM: Number(spec.height.toFixed(1)),
          canopyWidthM: Number((actualWidth * cScaleXZ).toFixed(1)),
          trunkDiameterM: spec.trunkDiameter,
          buttressRadiusM: spec.buttressRadius,
          planterDiameterM: Number((pr * 2).toFixed(1)),
          lowestClearanceM: Number((rawMinY + liftY).toFixed(1)),
          distWallM: Number(pos.dWall.toFixed(1)),
          distWindmillM: Number(pos.dWindmill.toFixed(1)),
          distRoadM: Number(pos.dRoad.toFixed(1)),
          distHouseM: Number((pos.dHouse - pr).toFixed(1)), // planter edge to house!
        });
      }

      // --- Assemble batched meshes (13 draw calls total <= 16!) ---

      // Draw call: trunks + buttress roots + primary & secondary boughs (far cull = 1200m)
      const trunkMerged = mergeGeometries(trunkParts, false);
      for (const g of trunkParts) g.dispose();
      const trunkMat = new THREE.MeshLambertMaterial({
        name: 'MI_ColossalTreeTrunk',
        vertexColors: true,
        map: textures.bark || null,
      });
      applyStylizedShader(trunkMat, {
        isArch: true,
        stylizedLight: true,
        heightFog: true,
        cullTier: 'far',
        cacheTag: 'colossal_trunk',
      });
      const trunkMesh = new THREE.Mesh(trunkMerged, trunkMat);
      trunkMesh.name = 'city_colossal_trunks';
      trunkMesh.castShadow = true;
      trunkMesh.receiveShadow = true;
      trunkMesh.frustumCulled = false;
      trunkMesh.userData._skipBatch = true;
      group.add(trunkMesh);
      ownedGeos.push(trunkMerged);
      ownedMats.push(trunkMat);
      totalTris += countGeoTris(trunkMerged);
      drawCalls++;

      // Draw call: giant stone curbstone planters + mossy boulders + stone lantern pedestals (far cull)
      const stoneMerged = mergeGeometries(stoneParts, false);
      for (const g of stoneParts) g.dispose();
      const stoneMat = new THREE.MeshLambertMaterial({
        name: 'MI_ColossalPlanterStone',
        vertexColors: true,
      });
      applyStylizedShader(stoneMat, {
        isArch: true,
        stylizedLight: true,
        heightFog: true,
        cullTier: 'far',
        cacheTag: 'colossal_stone',
      });
      const stoneMesh = new THREE.Mesh(stoneMerged, stoneMat);
      stoneMesh.name = 'city_colossal_planter_stone';
      stoneMesh.castShadow = true;
      stoneMesh.receiveShadow = true;
      stoneMesh.frustumCulled = false;
      stoneMesh.userData._skipBatch = true;
      group.add(stoneMesh);
      ownedGeos.push(stoneMerged);
      ownedMats.push(stoneMat);
      totalTris += countGeoTris(stoneMerged);
      drawCalls++;

      // Draw call: mossy soil mounds (far cull)
      const soilMerged = mergeGeometries(soilParts, false);
      for (const g of soilParts) g.dispose();
      const soilMat = new THREE.MeshLambertMaterial({
        name: 'MI_ColossalSoilMound',
        vertexColors: true,
      });
      applyStylizedShader(soilMat, {
        stylizedLight: true,
        heightFog: true,
        cullTier: 'far',
        cacheTag: 'colossal_soil',
      });
      const soilMesh = new THREE.Mesh(soilMerged, soilMat);
      soilMesh.name = 'city_colossal_soil_mounds';
      soilMesh.castShadow = true;
      soilMesh.receiveShadow = true;
      soilMesh.frustumCulled = false;
      soilMesh.userData._skipBatch = true;
      group.add(soilMesh);
      ownedGeos.push(soilMerged);
      ownedMats.push(soilMat);
      totalTris += countGeoTris(soilMerged);
      drawCalls++;

      // Draw call: curved wooden benches (castShadow = true, propLarge cull)
      const benchMerged = mergeGeometries(benchParts, false);
      for (const g of benchParts) g.dispose();
      const benchMat = new THREE.MeshLambertMaterial({
        name: 'MI_ColossalBenchWood',
        vertexColors: true,
      });
      applyStylizedShader(benchMat, {
        stylizedLight: true,
        heightFog: true,
        cullTier: 'propLarge',
        cacheTag: 'colossal_bench',
      });
      const benchMesh = new THREE.Mesh(benchMerged, benchMat);
      benchMesh.name = 'city_colossal_benches';
      benchMesh.castShadow = true;
      benchMesh.receiveShadow = true;
      benchMesh.frustumCulled = false;
      benchMesh.userData._skipBatch = true;
      group.add(benchMesh);
      ownedGeos.push(benchMerged);
      ownedMats.push(benchMat);
      totalTris += countGeoTris(benchMerged);
      drawCalls++;

      // Draw call: low stone lantern warm emissive glass (NO PointLight!)
      if (lanternGlassMatrices.length > 0) {
        const lgGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.34, 6);
        lanternGlassMat = new THREE.MeshLambertMaterial({
          name: 'MI_ColossalLanternGlass',
          color: 0xffe4ad,
          emissive: 0xffb347,
          emissiveIntensity: 0.55,
        });
        const lgInst = new THREE.InstancedMesh(lgGeo, lanternGlassMat, lanternGlassMatrices.length);
        lgInst.name = 'city_colossal_lantern_glass';
        lgInst.castShadow = false;
        lgInst.receiveShadow = false;
        lgInst.frustumCulled = false;
        lgInst.userData._skipBatch = true;
        for (let i = 0; i < lanternGlassMatrices.length; i++) {
          lgInst.setMatrixAt(i, lanternGlassMatrices[i]);
        }
        lgInst.instanceMatrix.needsUpdate = true;
        group.add(lgInst);
        ownedGeos.push(lgGeo);
        ownedMats.push(lanternGlassMat);
        totalTris += countGeoTris(lgGeo) * lanternGlassMatrices.length;
        drawCalls++;
      }

      // Draw call: hanging banyan aerial roots & trailing vines (gentle vertex wind sway, shadow OFF, culled >145m)
      if (vineParts.length > 0) {
        const vineMerged = mergeGeometries(vineParts, false);
        for (const g of vineParts) g.dispose();
        const vineMat = new THREE.MeshLambertMaterial({
          name: 'MI_ColossalHangingVines',
          vertexColors: true,
          side: THREE.DoubleSide,
        });
        applyStylizedShader(vineMat, {
          stylizedLight: true,
          heightFog: true,
          wind: { mode: 'hang', amp: 0.16, freq: 1.35, worldScale: 0.08 },
          cacheTag: 'colossal_vines',
        });
        const vineMesh = new THREE.Mesh(vineMerged, vineMat);
        vineMesh.name = 'city_colossal_hanging_vines';
        vineMesh.castShadow = false;
        vineMesh.receiveShadow = false;
        vineMesh.frustumCulled = false;
        vineMesh.userData._skipBatch = true;
        group.add(vineMesh);
        understoryGroupRefs.push(vineMesh);
        ownedGeos.push(vineMerged);
        ownedMats.push(vineMat);
        totalTris += countGeoTris(vineMerged);
        drawCalls++;
      }

      // Draw call: InstancedMesh crossed-quad understory (grass, ferns, low shrubs, trailing curb moss)
      if (foliageTransforms.length > 0) {
        const tuftGeo = createCrossedTuftGeometry(0.92, 0.86);
        const tuftMat = new THREE.MeshLambertMaterial({
          name: 'MI_ColossalUnderstory',
          map: tuftTex,
          alphaTest: 0.45,
          transparent: false,
          side: THREE.DoubleSide,
        });
        applyStylizedShader(tuftMat, {
          stylizedLight: true,
          heightFog: true,
          cullTier: 'propSmall',
          wind: { mode: 'top', amp: 0.09, freq: 2.0, worldScale: 0.25 },
          cacheTag: 'colossal_understory',
        });
        const tuftInst = new THREE.InstancedMesh(tuftGeo, tuftMat, foliageTransforms.length);
        tuftInst.name = 'city_colossal_understory_foliage';
        tuftInst.castShadow = false;
        tuftInst.receiveShadow = true;
        tuftInst.frustumCulled = false;
        tuftInst.userData._skipBatch = true;
        for (let i = 0; i < foliageTransforms.length; i++) {
          tuftInst.setMatrixAt(i, foliageTransforms[i]);
          tmpColor.set(foliageColors[i]);
          tuftInst.setColorAt(i, tmpColor);
        }
        tuftInst.instanceMatrix.needsUpdate = true;
        if (tuftInst.instanceColor) tuftInst.instanceColor.needsUpdate = true;
        group.add(tuftInst);
        understoryGroupRefs.push(tuftInst);
        ownedGeos.push(tuftGeo);
        ownedMats.push(tuftMat);
        totalTris += countGeoTris(tuftGeo) * foliageTransforms.length;
        drawCalls++;
      }

      // Draw call: InstancedMesh wildflowers & small mushroom clusters
      if (flowerTransforms.length > 0) {
        const flGeo = new THREE.CylinderGeometry(0.20, 0.08, 0.28, 5);
        flGeo.translate(0, 0.14, 0);
        const flMat = new THREE.MeshLambertMaterial({
          name: 'MI_ColossalWildflowers',
          color: 0xffffff,
        });
        applyStylizedShader(flMat, {
          stylizedLight: true,
          heightFog: true,
          cullTier: 'propSmall',
          cacheTag: 'colossal_flowers',
        });
        const flInst = new THREE.InstancedMesh(flGeo, flMat, flowerTransforms.length);
        flInst.name = 'city_colossal_understory_flowers';
        flInst.castShadow = false;
        flInst.receiveShadow = false;
        flInst.frustumCulled = false;
        flInst.userData._skipBatch = true;
        for (let i = 0; i < flowerTransforms.length; i++) {
          flInst.setMatrixAt(i, flowerTransforms[i]);
          tmpColor.setHex(flowerColors[i]);
          flInst.setColorAt(i, tmpColor);
        }
        flInst.instanceMatrix.needsUpdate = true;
        if (flInst.instanceColor) flInst.instanceColor.needsUpdate = true;
        group.add(flInst);
        understoryGroupRefs.push(flInst);
        ownedGeos.push(flGeo);
        ownedMats.push(flMat);
        totalTris += countGeoTris(flGeo) * flowerTransforms.length;
        drawCalls++;
      }

      // Draw call: InstancedMesh wide fallen leaf / petal apron (polygonOffset, +0.03m, shadow OFF)
      if (fallenTransforms.length > 0) {
        const petGeo = new THREE.PlaneGeometry(0.46, 0.34);
        petGeo.rotateX(-Math.PI * 0.5);
        const petMat = new THREE.MeshLambertMaterial({
          name: 'MI_ColossalFallenPetals',
          color: 0xffffff,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        });
        applyStylizedShader(petMat, {
          stylizedLight: true,
          heightFog: true,
          cullTier: 'propSmall',
          cacheTag: 'colossal_fallen',
        });
        const petInst = new THREE.InstancedMesh(petGeo, petMat, fallenTransforms.length);
        petInst.name = 'city_colossal_fallen_petals';
        petInst.castShadow = false;
        petInst.receiveShadow = true;
        petInst.frustumCulled = false;
        petInst.userData._skipBatch = true;
        for (let i = 0; i < fallenTransforms.length; i++) {
          petInst.setMatrixAt(i, fallenTransforms[i]);
          tmpColor.set(fallenColors[i]);
          petInst.setColorAt(i, tmpColor);
        }
        petInst.instanceMatrix.needsUpdate = true;
        if (petInst.instanceColor) petInst.instanceColor.needsUpdate = true;
        group.add(petInst);
        understoryGroupRefs.push(petInst);
        ownedGeos.push(petGeo);
        ownedMats.push(petMat);
        totalTris += countGeoTris(petGeo) * fallenTransforms.length;
        drawCalls++;
      }

      // Draw call: Single THREE.Points drifting leaf/petal swirl (99 <= 110 particles, depthWrite: false)
      const ptGeo = new THREE.BufferGeometry();
      const posArr = new Float32Array(driftPositions);
      ptGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      ptGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(driftColors), 3));
      const ptMat = new THREE.PointsMaterial({
        size: 0.42,
        vertexColors: true,
        transparent: true,
        opacity: 0.90,
        depthWrite: false,
      });
      driftPoints = new THREE.Points(ptGeo, ptMat);
      driftPoints.name = 'city_colossal_drift_particles';
      driftPoints.frustumCulled = false;
      driftPoints.userData._skipBatch = true;
      group.add(driftPoints);
      ownedGeos.push(ptGeo);
      ownedMats.push(ptMat);
      drawCalls++;

      driftData = {
        posArr,
        phases: driftPhases,
        radii: driftRadii,
        centers: driftCenters,
        baseYs: driftBaseYs,
        maxYs: driftMaxYs,
        count: driftPhases.length,
      };

      isBuilt = true;
    } catch (err) {
      console.error('[CITY_HERO_TREES_ERROR]', err);
    }
  }

  function syncTimeOfDay(presetId) {
    if (!lanternGlassMat) return;
    if (presetId === 'night') {
      lanternGlassMat.emissiveIntensity = 2.25;
      lanternGlassMat.color.setHex(0xffe0a3);
    } else if (presetId === 'golden' || presetId === 'sunset') {
      lanternGlassMat.emissiveIntensity = 1.15;
      lanternGlassMat.color.setHex(0xffe6b5);
    } else if (presetId === 'morning') {
      lanternGlassMat.emissiveIntensity = 0.52;
      lanternGlassMat.color.setHex(0xfff0cc);
    } else {
      lanternGlassMat.emissiveIntensity = 0.22;
      lanternGlassMat.color.setHex(0xfff5dc);
    }
  }

  function update(dt, elapsedTime, cameraLocalPos) {
    if (!isBuilt || treeCentersLocal.length === 0) return;
    let minD = 9999;
    if (cameraLocalPos) {
      for (let i = 0; i < treeCentersLocal.length; i++) {
        const t = treeCentersLocal[i];
        const d = Math.hypot(cameraLocalPos.lx - t.lx, cameraLocalPos.lz - t.lz);
        if (d < minD) minD = d;
      }
    } else {
      minD = 0;
    }

    // Toggle understory details & hanging vines off beyond 150m to protect FPS
    const showDetails = minD <= 150.0;
    for (let i = 0; i < understoryGroupRefs.length; i++) {
      understoryGroupRefs[i].visible = showDetails;
    }

    // Pause and hide drifting particles when camera > 160m
    if (!driftPoints || !driftData) return;
    if (minD > 160.0) {
      driftPoints.visible = false;
      return;
    }
    driftPoints.visible = true;
    const { posArr, phases, radii, centers, baseYs, maxYs, count } = driftData;
    const safeDt = Math.min(dt || 0.016, 0.05);
    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      const ph = phases[i] + elapsedTime * 0.42;
      const cx = centers[i * 2];
      const cz = centers[i * 2 + 1];
      const rad = radii[i];
      posArr[idx] = cx + Math.cos(ph * 0.65) * rad + Math.sin(ph * 1.45) * 0.85;
      posArr[idx + 2] = cz + Math.sin(ph * 0.65) * rad + Math.cos(ph * 1.25) * 0.85;
      let py = posArr[idx + 1] - safeDt * (0.48 + (i % 5) * 0.10);
      if (py < baseYs[i]) py = maxYs[i];
      posArr[idx + 1] = py;
    }
    driftPoints.geometry.attributes.position.needsUpdate = true;
  }

  function getAuditInfo({ fps = 60, drawCallsSceneMain = 0 } = {}) {
    const minDistToWall = treeAuditRows.length ? Math.min(...treeAuditRows.map((r) => r.distWallM)) : 0;
    const minDistToWindmill = treeAuditRows.length ? Math.min(...treeAuditRows.map((r) => r.distWindmillM)) : 0;
    const minDistToRoad = treeAuditRows.length ? Math.min(...treeAuditRows.map((r) => r.distRoadM)) : 0;
    const minDistToHouse = treeAuditRows.length ? Math.min(...treeAuditRows.map((r) => r.distHouseM)) : 0;
    return {
      isBuilt,
      outerWallHeight,
      treeCount: treeAuditRows.length,
      trees: treeAuditRows.slice(),
      minDistToWall,
      minDistToWindmill,
      minDistToRoad,
      minDistToHouse,
      heroTreeDrawCalls: drawCalls,
      heroTreeTriangles: totalTris,
      particleCount: driftData ? driftData.count : 0,
      shaderCompileErrors: checkRendererProgramErrors(renderer),
      drawCallsSceneMain,
      fps: Math.round(fps),
    };
  }

  function dispose() {
    while (group.children.length > 0) group.remove(group.children[0]);
    for (const g of ownedGeos) g.dispose();
    ownedGeos.length = 0;
    for (const m of ownedMats) m.dispose();
    ownedMats.length = 0;
    for (const t of ownedTexs) t.dispose();
    ownedTexs.length = 0;
    understoryGroupRefs = [];
    lanternGlassMat = null;
    driftPoints = null;
    driftData = null;
    if (group.parent) group.parent.remove(group);
  }

  build();

  return {
    group,
    update,
    syncTimeOfDay,
    getAuditInfo,
    getTreePositionsLocal: () => treeCentersLocal.slice(),
    dispose,
  };
}
