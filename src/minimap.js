import * as THREE from 'three';
import {
  WORLD_SIZE,
  WORLD_HALF,
  SEA_LEVEL,
  getTerrainHeight,
  getGroundColor,
  getPathDistance,
  getBridges,
  PATH_HALF_WIDTH,
} from './terrain.js';
import {
  CITY_WORLD_CENTER,
  CITY_ROTATION_Y,
  BEACH_LOCAL,
  BRIDGE_LOCAL,
  GATE_LOCAL,
  FOUNTAIN_LOCAL,
  STATUE_PLAZA_LOCAL,
  CATHEDRAL_LOCAL,
  KNIGHTS_HQ_LOCAL,
  WINDMILLS_LOCAL,
  ISLAND_WORLD_POLYGON,
  CATHEDRAL_PROMONTORY_WORLD,
  WALL_EAST_WORLD,
  WALL_WEST_WORLD,
  TIER2_WORLD_POLYGON,
  ROADS_LOCAL,
  PARKS_LOCAL,
  PROMONTORY_LAWNS_LOCAL,
  BUILDINGS_LOCAL,
  cityLocalToWorld,
  getCityWorldIcons,
} from './cityLayout.js';
import {
  COBBLE_ROADS,
  VILLAGES,
  WINDRISE_TREE,
  SETTLEMENT_LANDMARKS,
} from './settlements.js';
import { WORLD_POIS, POI_TYPE_META } from './worldData.js';

const ROOF_COLORS = {
  terracotta: '#c85e38',
  woodBrown: '#8b573c',
  teal: '#378f98',
  flower: '#5da684',
  forge: '#6b5344',
  tavern: '#a44336',
};

function drawWorldPoly(ctx, pts, toX, toY) {
  if (!pts || pts.length < 3) return;
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const x = toX(pts[i].x);
    const y = toY(pts[i].z);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawLocalPoly(ctx, pts, toX, toY) {
  if (!pts || pts.length < 3) return;
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const w = cityLocalToWorld(pts[i].lx, pts[i].lz);
    const x = toX(w.x);
    const y = toY(w.z);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawLocalLine(ctx, pts, toX, toY) {
  if (!pts || pts.length < 2) return;
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const w = cityLocalToWorld(pts[i][0], pts[i][1]);
    const x = toX(w.x);
    const y = toY(w.z);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

/**
 * Draw crisp city masterplan overlay directly from `src/cityLayout.js`
 * so the Minimap and World Map (M) match the 3D rotated citadel 100%.
 */
function drawCityMasterplan(ctx, size) {
  const toX = (wx) => ((wx + WORLD_HALF) / WORLD_SIZE) * size;
  const toY = (wz) => ((wz + WORLD_HALF) / WORLD_SIZE) * size;
  const m2px = (m) => (m / WORLD_SIZE) * size;

  // 1. Wide cobblestone regional road network connecting to SE bridge crossroads
  ctx.strokeStyle = '#dfd0ab';
  ctx.lineWidth = Math.max(1.8, m2px(12));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const road of COBBLE_ROADS) {
    ctx.beginPath();
    road.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(toX(pt.x), toY(pt.z));
      else ctx.lineTo(toX(pt.x), toY(pt.z));
    });
    ctx.stroke();
  }

  // 2. Ship-shaped island grass coastline base (matches terrain SDF)
  drawWorldPoly(ctx, ISLAND_WORLD_POLYGON, toX, toY);
  ctx.fillStyle = '#73a351';
  ctx.fill();
  ctx.strokeStyle = '#4adbd2'; // shallow turquoise edge ring
  ctx.lineWidth = Math.max(1.2, m2px(4.5));
  ctx.stroke();

  // 3. NE Golden sandy beach strip outside wall
  drawLocalPoly(
    ctx,
    [
      { lx: BEACH_LOCAL.xMin - 2, lz: BEACH_LOCAL.zMin },
      { lx: BEACH_LOCAL.xMax, lz: BEACH_LOCAL.zMin + 6 },
      { lx: BEACH_LOCAL.xMax, lz: BEACH_LOCAL.zMax - 6 },
      { lx: BEACH_LOCAL.xMin - 2, lz: BEACH_LOCAL.zMax },
    ],
    toX,
    toY
  );
  ctx.fillStyle = '#e5cf8e';
  ctx.fill();

  // 4. Inner Tier 1 paved stone floor inside main wall
  ctx.beginPath();
  const mainWallWorld = [...WALL_EAST_WORLD, cityLocalToWorld(0, -172), ...WALL_WEST_WORLD];
  mainWallWorld.forEach((pt, i) => {
    if (i === 0) ctx.moveTo(toX(pt.x), toY(pt.z));
    else ctx.lineTo(toX(pt.x), toY(pt.z));
  });
  ctx.closePath();
  ctx.fillStyle = '#a4adb3';
  ctx.fill();

  // 5. Tier 2 elevated limestone terrace
  drawWorldPoly(ctx, TIER2_WORLD_POLYGON, toX, toY);
  ctx.fillStyle = '#bcc4c8';
  ctx.fill();
  ctx.strokeStyle = '#6c757b';
  ctx.lineWidth = Math.max(0.8, m2px(1.6));
  ctx.stroke();

  // 6. NW Cathedral rocky promontory (NO castle wall wraps this!)
  drawWorldPoly(ctx, CATHEDRAL_PROMONTORY_WORLD, toX, toY);
  ctx.fillStyle = '#c4cbd0';
  ctx.fill();
  ctx.strokeStyle = '#677177';
  ctx.lineWidth = Math.max(0.9, m2px(1.8));
  ctx.stroke();

  // 7. Helper to draw rotated local rects in world canvas space
  const drawLocalRect = (lx, lz, w, d, rotY, fill, stroke = null, strokeW = 0.8) => {
    const wc = cityLocalToWorld(lx, lz);
    ctx.save();
    ctx.translate(toX(wc.x), toY(wc.z));
    ctx.rotate(-(rotY + CITY_ROTATION_Y));
    ctx.fillStyle = fill;
    ctx.fillRect(-m2px(w) * 0.5, -m2px(d) * 0.5, m2px(w), m2px(d));
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = Math.max(0.6, strokeW);
      ctx.strokeRect(-m2px(w) * 0.5, -m2px(d) * 0.5, m2px(w), m2px(d));
    }
    ctx.restore();
  };

  // 8. 4 green parks + flanking Cathedral lawns
  for (const p of PARKS_LOCAL) {
    drawLocalRect(p.lx, p.lz, p.w, p.d, p.rotY || 0, '#5a9a47', '#457836', 0.6);
  }
  for (const l of PROMONTORY_LAWNS_LOCAL) {
    drawLocalRect(l.lx, l.lz, l.w, l.d, l.rotY || 0, '#5a9a47', '#457836', 0.5);
  }

  // 9. Warm cream boulevards (road_main) & cool slate alleys (alley_stone)
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const road of ROADS_LOCAL) {
    const isAlley = road.kind === 'alley_stone';
    ctx.strokeStyle = isAlley ? '#54595e' : '#a89a7e';
    ctx.lineWidth = Math.max(1.4, m2px(road.width + 1.2));
    drawLocalLine(ctx, road.pts, toX, toY);
    ctx.strokeStyle = isAlley ? '#727578' : '#dfd2b3';
    ctx.lineWidth = Math.max(1.0, m2px(road.width - 0.3));
    drawLocalLine(ctx, road.pts, toX, toY);
  }

  // 10. Tier 1 central Fountain Plaza
  {
    const fw = cityLocalToWorld(FOUNTAIN_LOCAL.lx, FOUNTAIN_LOCAL.lz);
    const fx = toX(fw.x);
    const fy = toY(fw.z);
    ctx.fillStyle = '#dfd2b3';
    ctx.beginPath();
    ctx.arc(fx, fy, Math.max(2.0, m2px(FOUNTAIN_LOCAL.r)), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5c9e3c';
    ctx.beginPath();
    ctx.arc(fx, fy, Math.max(1.8, m2px(FOUNTAIN_LOCAL.r * 0.56)), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#8ec94d';
    ctx.beginPath();
    ctx.arc(fx, fy, Math.max(1.0, m2px(FOUNTAIN_LOCAL.r * 0.28)), 0, Math.PI * 2);
    ctx.fill();
  }

  // 11. Tier 3 circular Statue Plaza drum inside green crescent lawn ring + 8-petal star
  {
    const sw = cityLocalToWorld(STATUE_PLAZA_LOCAL.lx, STATUE_PLAZA_LOCAL.lz);
    const sx = toX(sw.x);
    const sy = toY(sw.z);
    // Crescent green lawn ring
    ctx.fillStyle = '#5a9a47';
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(4.0, m2px(STATUE_PLAZA_LOCAL.crescentOuterR)), 0, Math.PI * 2);
    ctx.fill();
    // Stone drum terrace
    ctx.fillStyle = '#dfd8c8';
    ctx.strokeStyle = '#6f7774';
    ctx.lineWidth = Math.max(0.9, m2px(1.8));
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(3.5, m2px(STATUE_PLAZA_LOCAL.r)), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Reflecting pool
    ctx.fillStyle = '#2da8be';
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(2.0, m2px(STATUE_PLAZA_LOCAL.poolR)), 0, Math.PI * 2);
    ctx.fill();
    // 8-petal turquoise/gold star pedestal
    const petalOuter = Math.max(1.8, m2px(STATUE_PLAZA_LOCAL.poolR * 0.88));
    const petalInner = Math.max(0.8, m2px(STATUE_PLAZA_LOCAL.poolR * 0.36));
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(-CITY_ROTATION_Y);
    ctx.fillStyle = '#d8ece2';
    ctx.strokeStyle = '#3a8e94';
    ctx.lineWidth = Math.max(0.5, m2px(0.8));
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      const r = i % 2 === 0 ? petalOuter : petalInner;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // 12. All deterministic row-aligned buildings (exact OBB w/d footprints!)
  for (const b of BUILDINGS_LOCAL) {
    const w = b.w || 9.0 * (b.scale || 1.0);
    const d = b.d || 7.4 * (b.scale || 1.0);
    let fill = ROOF_COLORS.terracotta;
    if (b.type === 'E') fill = ROOF_COLORS.forge;
    else if (b.type === 'F') fill = ROOF_COLORS.tavern;
    else if (b.type === 'FLOWER') fill = ROOF_COLORS.flower;
    else fill = ROOF_COLORS[b.roof] || ROOF_COLORS.terracotta;
    drawLocalRect(b.lx, b.lz, w, d, b.rot || 0, fill, '#3f2e24', 0.6);
  }

  // 13. Knights HQ footprint w/ 2 teal-slate wings
  {
    const hq = KNIGHTS_HQ_LOCAL;
    drawLocalRect(hq.lx, hq.lz, hq.keepW, hq.keepD, hq.rotY, '#ece6d6', '#3d4c52', 0.8);
    // Offset wings in HQ local frame
    const cosR = Math.cos(hq.rotY);
    const sinR = Math.sin(hq.rotY);
    for (const side of [-1, 1]) {
      const offX = side * 9.5;
      const offZ = 5.5;
      const wlx = hq.lx + offX * cosR + offZ * sinR;
      const wlz = hq.lz - offX * sinR + offZ * cosR;
      drawLocalRect(wlx, wlz, hq.wingW, hq.wingD, hq.rotY, '#3b8d98', '#28555c', 0.6);
    }
  }

  // 14. Cruciform Gothic Cathedral w/ teal-slate roof + transept + EXACT 6 flying buttresses!
  {
    const c = CATHEDRAL_LOCAL;
    const cw = cityLocalToWorld(c.lx, c.lz);
    ctx.save();
    ctx.translate(toX(cw.x), toY(cw.z));
    ctx.rotate(-CITY_ROTATION_Y);
    // 6 flying buttresses (3 per side)
    ctx.strokeStyle = '#6f7976';
    ctx.lineWidth = Math.max(0.9, m2px(1.7));
    for (const bz of c.buttressOffsetsZ) {
      ctx.beginPath();
      ctx.moveTo(-m2px(c.buttressHalfSpan), m2px(bz));
      ctx.lineTo(m2px(c.buttressHalfSpan), m2px(bz));
      ctx.stroke();
    }
    // Transept crossarm
    ctx.fillStyle = '#32828f';
    ctx.strokeStyle = '#1f4c54';
    ctx.lineWidth = Math.max(0.6, m2px(1.0));
    ctx.fillRect(-m2px(c.transeptW * 0.5), -m2px(c.transeptL * 0.5) - m2px(3), m2px(c.transeptW), m2px(c.transeptL));
    ctx.strokeRect(-m2px(c.transeptW * 0.5), -m2px(c.transeptL * 0.5) - m2px(3), m2px(c.transeptW), m2px(c.transeptL));
    // Nave main hall
    ctx.fillRect(-m2px(c.naveW * 0.5), -m2px(c.naveL * 0.5), m2px(c.naveW), m2px(c.naveL));
    ctx.strokeRect(-m2px(c.naveW * 0.5), -m2px(c.naveL * 0.5), m2px(c.naveW), m2px(c.naveL));
    // NW apse semicircle
    ctx.beginPath();
    ctx.arc(0, -m2px(c.naveL * 0.5), m2px(c.naveW * 0.48), Math.PI, 0);
    ctx.fill();
    ctx.stroke();
    // Subtle lighter ridge line
    ctx.strokeStyle = '#79c2c9';
    ctx.lineWidth = Math.max(0.6, m2px(0.9));
    ctx.beginPath();
    ctx.moveTo(0, -m2px(c.naveL * 0.5 + c.naveW * 0.35));
    ctx.lineTo(0, m2px(c.naveL * 0.48));
    ctx.stroke();
    ctx.restore();
  }

  // 15. 3 Windmill tower markers
  for (const wm of WINDMILLS_LOCAL) {
    const ww = cityLocalToWorld(wm.lx, wm.lz);
    ctx.fillStyle = '#4f6269';
    ctx.beginPath();
    ctx.arc(toX(ww.x), toY(ww.z), Math.max(1.4, m2px(4.2)), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f2e8ce';
    ctx.beginPath();
    ctx.arc(toX(ww.x), toY(ww.z), Math.max(0.7, m2px(1.8)), 0, Math.PI * 2);
    ctx.fill();
  }

  // 16. Straight SE Stone Bridge connecting Gate -> mainland crossroads
  {
    const bStart = cityLocalToWorld(BRIDGE_LOCAL.lx, BRIDGE_LOCAL.zStart);
    const bEnd = cityLocalToWorld(BRIDGE_LOCAL.lx, BRIDGE_LOCAL.zEnd);
    ctx.lineCap = 'butt';
    ctx.strokeStyle = '#6c685c';
    ctx.lineWidth = Math.max(2.8, m2px(BRIDGE_LOCAL.width + 2.4));
    ctx.beginPath();
    ctx.moveTo(toX(bStart.x), toY(bStart.z));
    ctx.lineTo(toX(bEnd.x), toY(bEnd.z));
    ctx.stroke();

    ctx.strokeStyle = '#f0e6c8';
    ctx.lineWidth = Math.max(2.0, m2px(BRIDGE_LOCAL.width));
    ctx.beginPath();
    ctx.moveTo(toX(bStart.x), toY(bStart.z));
    ctx.lineTo(toX(bEnd.x), toY(bEnd.z));
    ctx.stroke();
  }

  // 17. Main-city fortress wall polylines ONLY (East & West stopping at Statue Plaza — NO promontory wall!)
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const strokeWallChain = (chain) => {
    ctx.beginPath();
    chain.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(toX(pt.x), toY(pt.z));
      else ctx.lineTo(toX(pt.x), toY(pt.z));
    });
    ctx.strokeStyle = '#3a423e';
    ctx.lineWidth = Math.max(2.2, m2px(6.5));
    ctx.stroke();
    ctx.strokeStyle = '#eef0e8';
    ctx.lineWidth = Math.max(1.2, m2px(3.2));
    ctx.stroke();

    // Tower bastions
    for (const pt of chain) {
      ctx.fillStyle = '#3a423e';
      ctx.beginPath();
      ctx.arc(toX(pt.x), toY(pt.z), Math.max(1.6, m2px(4.5)), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d7dcd4';
      ctx.beginPath();
      ctx.arc(toX(pt.x), toY(pt.z), Math.max(0.9, m2px(2.4)), 0, Math.PI * 2);
      ctx.fill();
    }
  };
  strokeWallChain(WALL_EAST_WORLD);
  strokeWallChain(WALL_WEST_WORLD);

  // Red-accented SE Main Gatehouse arch marker
  {
    const gw = cityLocalToWorld(GATE_LOCAL.lx, GATE_LOCAL.lz);
    ctx.fillStyle = '#b9352f';
    ctx.beginPath();
    ctx.arc(toX(gw.x), toY(gw.z), Math.max(1.5, m2px(3.5)), 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Draw crisp small landmark badge icon matched 1:1 with `getCityWorldIcons()`.
 */
function drawCityIcon(ctx, icon, x, y, scale = 1.0) {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  const r = 5.5 * scale;

  // Dark outline backing circle (except waypoint diamond)
  if (icon.kind === 'waypoint') {
    ctx.rotate(Math.PI * 0.25);
    ctx.fillStyle = '#0e1d26';
    ctx.fillRect(-r * 0.82, -r * 0.82, r * 1.64, r * 1.64);
    ctx.fillStyle = '#38d9f5';
    ctx.fillRect(-r * 0.56, -r * 0.56, r * 1.12, r * 1.12);
    ctx.restore();
    return;
  }

  if (icon.kind === 'gate' || icon.kind === 'fountain') {
    ctx.restore();
    return;
  }

  ctx.fillStyle = 'rgba(12, 20, 18, 0.88)';
  ctx.beginPath();
  ctx.arc(0, 0, r + 1.1, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f5f2e4';
  if (icon.kind === 'cathedral') {
    // Tiny spire silhouette
    ctx.fillStyle = '#6fd3db';
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.82);
    ctx.lineTo(r * 0.56, r * 0.55);
    ctx.lineTo(-r * 0.56, r * 0.55);
    ctx.closePath();
    ctx.fill();
  } else if (icon.kind === 'hq') {
    // Tiny white shield
    ctx.beginPath();
    ctx.moveTo(-r * 0.5, -r * 0.58);
    ctx.lineTo(r * 0.5, -r * 0.58);
    ctx.lineTo(r * 0.5, r * 0.08);
    ctx.lineTo(0, r * 0.7);
    ctx.lineTo(-r * 0.5, r * 0.08);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#2f7f8c';
    ctx.fillRect(-r * 0.14, -r * 0.35, r * 0.28, r * 0.65);
  } else if (icon.kind === 'forge') {
    // Blacksmith anvil shape
    ctx.fillStyle = '#f2b878';
    ctx.fillRect(-r * 0.58, -r * 0.32, r * 1.16, r * 0.32);
    ctx.fillRect(-r * 0.28, 0, r * 0.56, r * 0.45);
  } else if (icon.kind === 'tavern') {
    // Goblet / wine cup
    ctx.fillStyle = '#ef7e69';
    ctx.fillRect(-r * 0.42, -r * 0.55, r * 0.84, r * 0.52);
    ctx.fillRect(-r * 0.12, -r * 0.05, r * 0.24, r * 0.48);
    ctx.fillRect(-r * 0.34, r * 0.38, r * 0.68, r * 0.16);
  } else if (icon.kind === 'food') {
    // Fork + knife vertical bars
    ctx.fillStyle = '#ffd56a';
    ctx.fillRect(-r * 0.38, -r * 0.5, r * 0.22, r * 1.0);
    ctx.fillRect(r * 0.16, -r * 0.5, r * 0.22, r * 1.0);
  } else if (icon.kind === 'alchemy') {
    // Teal diamond crystal
    ctx.fillStyle = '#6fe6cf';
    ctx.rotate(Math.PI * 0.25);
    ctx.fillRect(-r * 0.42, -r * 0.42, r * 0.84, r * 0.84);
  } else if (icon.kind === 'quest') {
    // 4-point compass star
    ctx.fillStyle = '#ffe580';
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.72);
    ctx.lineTo(r * 0.22, -r * 0.22);
    ctx.lineTo(r * 0.72, 0);
    ctx.lineTo(r * 0.22, r * 0.22);
    ctx.lineTo(0, r * 0.72);
    ctx.lineTo(-r * 0.22, r * 0.22);
    ctx.lineTo(-r * 0.72, 0);
    ctx.lineTo(-r * 0.22, -r * 0.22);
    ctx.closePath();
    ctx.fill();
  } else if (icon.kind === 'statue') {
    ctx.fillStyle = '#7cebe0';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.48, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Bake the 2800x2800m continent map into an offscreen crisp Canvas once per seed.
 * Terrain is sampled at `terrainSize` (fast ~320x320) and composited beneath a high-res
 * `mapSize` (840x840) vector city masterplan directly driven by `src/cityLayout.js`.
 */
export function bakeMinimapCanvas(seed, terrainSize = 320, mapSize = 840) {
  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = terrainSize;
  baseCanvas.height = terrainSize;
  const bCtx = baseCanvas.getContext('2d');
  const img = bCtx.createImageData(terrainSize, terrainSize);
  const data = img.data;
  const tmpColor = new THREE.Color();

  for (let py = 0; py < terrainSize; py++) {
    const wz = -WORLD_HALF + (py / (terrainSize - 1)) * WORLD_SIZE;
    for (let px = 0; px < terrainSize; px++) {
      const wx = -WORLD_HALF + (px / (terrainSize - 1)) * WORLD_SIZE;
      const h = getTerrainHeight(wx, wz, seed);
      const idx = (py * terrainSize + px) * 4;

      if (h < SEA_LEVEL) {
        const depth = SEA_LEVEL - h;
        if (depth < 2.2) {
          data[idx] = 62; data[idx + 1] = 224; data[idx + 2] = 213;
        } else if (depth < 5.2) {
          data[idx] = 34; data[idx + 1] = 150; data[idx + 2] = 198;
        } else {
          data[idx] = 22; data[idx + 1] = 90; data[idx + 2] = 156;
        }
      } else {
        getGroundColor(wx, wz, tmpColor, undefined, seed);
        tmpColor.convertLinearToSRGB();
        let r = tmpColor.r;
        let g = tmpColor.g;
        let b = tmpColor.b;

        const hE = getTerrainHeight(wx + 8.0, wz, seed);
        const hS = getTerrainHeight(wx, wz + 8.0, seed);
        const shade = 1.0 + Math.max(-0.24, Math.min(0.24, ((h - hE) + (h - hS)) * 0.055));

        if (getPathDistance(wx, wz, seed) < PATH_HALF_WIDTH + 2.5) {
          r = 0.85; g = 0.72; b = 0.48;
        }

        data[idx] = Math.max(0, Math.min(255, Math.round(r * shade * 255)));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round(g * shade * 255)));
        data[idx + 2] = Math.max(0, Math.min(255, Math.round(b * shade * 255)));
      }
      data[idx + 3] = 255;
    }
  }
  bCtx.putImageData(img, 0, 0);

  const canvas = document.createElement('canvas');
  canvas.width = mapSize;
  canvas.height = mapSize;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(baseCanvas, 0, 0, mapSize, mapSize);

  const toX = (wx) => ((wx + WORLD_HALF) / WORLD_SIZE) * mapSize;
  const toY = (wz) => ((wz + WORLD_HALF) / WORLD_SIZE) * mapSize;

  // High-resolution city masterplan matching 3D geometry 1:1
  drawCityMasterplan(ctx, mapSize);

  // Hero Giant Banyan broad canopy disc at Windrise (WINDRISE_TREE)
  {
    const bx = toX(WINDRISE_TREE.x);
    const by = toY(WINDRISE_TREE.z);
    const br = Math.max(8, (66 / WORLD_SIZE) * mapSize);
    ctx.fillStyle = '#2d6b42';
    ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#4f9e4c';
    ctx.beginPath(); ctx.arc(bx - 1.5, by - 1.5, br * 0.78, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#89cb5a';
    ctx.beginPath(); ctx.arc(bx - 2.5, by - 2.5, br * 0.42, 0, Math.PI * 2); ctx.fill();
  }

  // 4 Ancient ruin cluster markers
  ctx.fillStyle = '#8fa18a';
  const ruinPts = [[-330, -560], [480, -120], [-720, -40], [180, 790]];
  for (const [rx, rz] of ruinPts) {
    ctx.beginPath();
    ctx.arc(toX(rx), toY(rz), Math.max(3, (12 / WORLD_SIZE) * mapSize), 0, Math.PI * 2);
    ctx.fill();
  }

  // 3 Satellite Village clusters
  for (const v of VILLAGES) {
    ctx.fillStyle = v.id === 'dawn_winery' ? '#9e384b' : v.id === 'watchpost' ? '#d4b26a' : '#d66d42';
    const r = Math.max(5, Math.round((v.radius / WORLD_SIZE) * mapSize * 0.65));
    ctx.fillRect(Math.round(toX(v.x) - r), Math.round(toY(v.z) - r), r * 2, r * 2);
  }

  // River bridges
  const bridges = getBridges(seed);
  ctx.fillStyle = '#5c3b20';
  for (const b of bridges) {
    ctx.fillRect(Math.round(toX(b.x) - 5), Math.round(toY(b.z) - 3), 10, 6);
  }

  return canvas;
}

/**
 * Draw crisp Minimap frame supporting BOTH zoom modes:
 * - zoomSpan = 2800 -> full continent view
 * - zoomSpan = 900  -> close-up centered on player showing crisp city icons!
 */
export function drawMinimapFrame(displayCanvas, cachedMapCanvas, playerX, playerZ, yawRad, zoomSpan = WORLD_SIZE) {
  if (!displayCanvas || !cachedMapCanvas) return;
  const ctx = displayCanvas.getContext('2d');
  const w = displayCanvas.width;
  const h = displayCanvas.height;
  const srcSize = cachedMapCanvas.width;

  ctx.imageSmoothingEnabled = zoomSpan < WORLD_SIZE;
  ctx.fillStyle = '#165a9c';
  ctx.fillRect(0, 0, w, h);

  const halfSpan = zoomSpan * 0.5;
  const minX = Math.max(-WORLD_HALF, Math.min(WORLD_HALF - zoomSpan, playerX - halfSpan));
  const minZ = Math.max(-WORLD_HALF, Math.min(WORLD_HALF - zoomSpan, playerZ - halfSpan));

  const sx = ((minX + WORLD_HALF) / WORLD_SIZE) * srcSize;
  const sy = ((minZ + WORLD_HALF) / WORLD_SIZE) * srcSize;
  const sw = (zoomSpan / WORLD_SIZE) * srcSize;
  ctx.drawImage(cachedMapCanvas, sx, sy, sw, sw, 0, 0, w, h);

  const toX = (wx) => ((wx - minX) / zoomSpan) * w;
  const toY = (wz) => ((wz - minZ) / zoomSpan) * h;

  // Draw crisp city landmark icons when zoomed into 900m view
  if (zoomSpan <= 1150) {
    const cityIcons = getCityWorldIcons();
    for (const ic of cityIcons) {
      const ix = toX(ic.x);
      const iy = toY(ic.z);
      if (ix < -10 || ix > w + 10 || iy < -10 || iy > h + 10) continue;
      drawCityIcon(ctx, ic, ix, iy, 0.85);
    }
  }

  // Draw Quest POI tiny crisp dots
  for (const p of WORLD_POIS) {
    const px = toX(p.x);
    const py = toY(p.z);
    if (px < -4 || px > w + 4 || py < -4 || py > h + 4) continue;
    ctx.fillStyle = '#101b14';
    ctx.fillRect(Math.round(px - 2.5), Math.round(py - 2.5), 5, 5);
    ctx.fillStyle = p.color;
    ctx.fillRect(Math.round(px - 1.5), Math.round(py - 1.5), 3, 3);
  }

  // Draw settlement markers (skip zoomed-only city_topdown dot)
  for (const sl of SETTLEMENT_LANDMARKS) {
    if (sl.id === 'city_topdown' || sl.id === 'banyan_under') continue;
    if (zoomSpan <= 1150 && (sl.id === 'city_overview' || sl.id === 'cathedral' || sl.id === 'city_bridge')) continue;
    const lx = toX(sl.x);
    const ly = toY(sl.z);
    if (lx < -5 || lx > w + 5 || ly < -5 || ly > h + 5) continue;
    ctx.fillStyle = '#121f17';
    ctx.fillRect(Math.round(lx - 3), Math.round(ly - 3), 6, 6);
    ctx.fillStyle = sl.color;
    ctx.fillRect(Math.round(lx - 2), Math.round(ly - 2), 4, 4);
  }

  // Player directional cone + dot
  const px = toX(playerX);
  const py = toY(playerZ);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(yawRad);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-7, -14);
  ctx.lineTo(7, -14);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 252, 224, 0.42)';
  ctx.fill();

  ctx.fillStyle = '#101d15';
  ctx.beginPath();
  ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fffef0';
  ctx.beginPath();
  ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Draw full-screen crisp World Map Canvas 2D (`M` key) with all settlements,
 * exact rotated citadel icons, 10 Quest POIs, labels, biome headers, and live player view cone.
 */
export function drawWorldMapFrame(displayCanvas, cachedMapCanvas, playerX, playerZ, yawRad) {
  if (!displayCanvas || !cachedMapCanvas) return;
  const ctx = displayCanvas.getContext('2d');
  const w = displayCanvas.width;
  const h = displayCanvas.height;

  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(cachedMapCanvas, 0, 0, w, h);

  const toX = (wx) => ((wx + WORLD_HALF) / WORLD_SIZE) * w;
  const toY = (wz) => ((wz + WORLD_HALF) / WORLD_SIZE) * h;

  // Subtle biome watermarks for spatial orientation
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255, 255, 240, 0.52)';
  ctx.fillText('CAO NGUYÊN & NÚI TUYẾT', toX(-60), toY(-1020));
  ctx.fillText('RỪNG THU HỔ PHÁCH', toX(900), toY(200));
  ctx.fillText('ĐẦM HỒ TÂY', toX(-840), toY(120));
  ctx.fillText('BIỂN NAM', toX(-60), toY(1190));

  // Helper to draw clean outlined map label pill
  const drawTag = (lx, ly, text, color) => {
    ctx.font = '600 11px system-ui, sans-serif';
    const tw = ctx.measureText(text).width;
    const bx = Math.round(lx - tw * 0.5 - 5);
    const by = Math.round(ly + 8);
    ctx.fillStyle = 'rgba(13, 22, 16, 0.85)';
    ctx.fillRect(bx, by, Math.round(tw + 10), 16);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, Math.round(tw + 10), 16);
    ctx.fillStyle = '#f5f2e4';
    ctx.textAlign = 'center';
    ctx.fillText(text, lx, by + 12);
  };

  // Subtle city title above island
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255, 252, 235, 0.92)';
  ctx.textAlign = 'center';
  ctx.fillText('THÀNH MONDSTADT', toX(CITY_WORLD_CENTER.x + 18), toY(CITY_WORLD_CENTER.z - 335));

  // Crisp small icons inside the rotated island citadel
  const cityIcons = getCityWorldIcons();
  for (const ic of cityIcons) {
    drawCityIcon(ctx, ic, toX(ic.x), toY(ic.z), 0.92);
  }

  // Draw 10 Quest POIs with diamond icons + Vietnamese labels
  for (const p of WORLD_POIS) {
    const px = toX(p.x);
    const py = toY(p.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(Math.PI * 0.25);
    ctx.fillStyle = '#0f1b13';
    ctx.fillRect(-6, -6, 12, 12);
    ctx.fillStyle = p.color;
    ctx.fillRect(-4.5, -4.5, 9, 9);
    ctx.restore();
    drawTag(px, py, p.shortName, p.color);
  }

  // Draw major outer settlements & Windrise (city icons already rendered above)
  for (const sl of SETTLEMENT_LANDMARKS) {
    if (sl.id === 'city_overview' || sl.id === 'city_topdown' || sl.id === 'city_bridge' || sl.id === 'cathedral' || sl.id === 'banyan_under') {
      continue;
    }
    const lx = toX(sl.x);
    const ly = toY(sl.z);
    ctx.fillStyle = '#0e1912';
    ctx.beginPath();
    ctx.arc(lx, ly, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = sl.color;
    ctx.beginPath();
    ctx.arc(lx, ly, 5.2, 0, Math.PI * 2);
    ctx.fill();
    drawTag(lx, ly - 2, sl.label, sl.color);
  }

  // Player directional cone
  const px = toX(playerX);
  const py = toY(playerZ);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(yawRad);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-10, -24);
  ctx.lineTo(10, -24);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 250, 210, 0.45)';
  ctx.fill();
  ctx.fillStyle = '#101d15';
  ctx.beginPath();
  ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fffef0';
  ctx.beginPath();
  ctx.arc(0, 0, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Convert click offset inside the Minimap (with optional zoom window) to world (x, z).
 */
export function minimapClickToWorld(offsetX, offsetY, width, height, zoomSpan = WORLD_SIZE, playerX = 0, playerZ = 0) {
  const nx = Math.max(0, Math.min(1, offsetX / Math.max(1, width)));
  const ny = Math.max(0, Math.min(1, offsetY / Math.max(1, height)));
  const halfSpan = zoomSpan * 0.5;
  const minX = Math.max(-WORLD_HALF, Math.min(WORLD_HALF - zoomSpan, playerX - halfSpan));
  const minZ = Math.max(-WORLD_HALF, Math.min(WORLD_HALF - zoomSpan, playerZ - halfSpan));
  return {
    x: minX + nx * zoomSpan,
    z: minZ + ny * zoomSpan,
  };
}

export { POI_TYPE_META, WINDRISE_TREE };
