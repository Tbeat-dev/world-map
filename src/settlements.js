/**
 * Pure masterplan data and terrain flattening math for the 1920x1920m RPG world.
 * Delegates ALL city island geometry, rotation, tiers, walls, and bridge coords
 * to the single-source-of-truth `src/cityLayout.js`.
 *
 * ZERO Three.js / DOM dependencies — safe for node:test and shared by all modules.
 */

import { WORLD_POIS } from './worldData.js';
import {
  CITY_WORLD_CENTER,
  CITY_ROTATION_Y,
  CITY_TIERS,
  GATE_LOCAL,
  BRIDGE_LOCAL,
  BEACH_LOCAL,
  CROSSROADS_LOCAL,
  CITY_GATE_WORLD,
  CITY_CATHEDRAL_WORLD,
  CITY_CROSSROADS_WORLD,
  CITY_BRIDGE_START_WORLD,
  CITY_BRIDGE_END_WORLD,
  CITY_BRIDGE_CENTER_WORLD,
  CITY_WALL_WORLD_VERTICES,
  cityLocalToWorld,
  worldToCityLocal,
  getShipIslandSDF,
  isInsideIslandLocal,
  isInsideMainWallLocal,
  isInsideCathedralPromontoryLocal,
  isInsideStatuePlazaLocal,
  getCityTierHeightLocal,
  getCityBoundingRadius,
} from './cityLayout.js';

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Re-exported world-space constants derived directly from `src/cityLayout.js`.
 */
export const CITY_CENTER = CITY_WORLD_CENTER;
export { CITY_ROTATION_Y };
export const CITY_WALL_RADIUS = 190;
export const CITY_GATE_HALF_SPAN = GATE_LOCAL.halfSpan;
export const CITY_GATE_CENTER = CITY_GATE_WORLD;
export const CITY_ISLAND_RADIUS = 430; // Approximate bounding radius for broadphase culling
export const LAKE_INNER_RADIUS = 215;
export const LAKE_OUTER_RADIUS = 580;
export const LAKE_BED_HEIGHT = -6.8;

export const CITY_WALL_VERTICES = CITY_WALL_WORLD_VERTICES;

export const CITY_TIER_Y = {
  tier1: CITY_TIERS.tier1,
  tier2: CITY_TIERS.tier2,
  tier3: CITY_TIERS.tier3,
  cathedral: CITY_TIERS.cathedral,
};

/**
 * Rotated SE Stone Bridge world metadata derived directly from `BRIDGE_LOCAL`.
 */
export const CITY_BRIDGE = {
  id: 'city_stone_bridge',
  x: CITY_BRIDGE_CENTER_WORLD.x,
  z: CITY_BRIDGE_CENTER_WORLD.z,
  xStart: CITY_BRIDGE_START_WORLD.x,
  zStart: CITY_BRIDGE_START_WORLD.z,
  xEnd: CITY_BRIDGE_END_WORLD.x,
  zEnd: CITY_BRIDGE_END_WORLD.z,
  length: BRIDGE_LOCAL.zEnd - BRIDGE_LOCAL.zStart,
  width: BRIDGE_LOCAL.width,
  deckY: BRIDGE_LOCAL.deckY,
  archHeight: BRIDGE_LOCAL.archHeight,
  piersWorld: BRIDGE_LOCAL.piersZ.map((pz) => cityLocalToWorld(BRIDGE_LOCAL.lx, pz)),
  piersZ: BRIDGE_LOCAL.piersZ,
};

/**
 * Optional East harbor pier kept null-safe for modules that inspect it.
 */
export const CITY_EAST_PIER = {
  id: 'city_east_pier',
  enabled: false,
  xStart: 9999,
  xEnd: 9999,
  z: 9999,
  width: 0,
  deckY: 3.8,
  piersX: [],
};

/**
 * Exact point-in-polygon check against the main walled city (in rotated local coords).
 */
export function isInsideCityWallPolygon(x, z, radialOffset = 0) {
  const { lx, lz } = worldToCityLocal(x, z);
  return isInsideMainWallLocal(lx, lz, radialOffset);
}

/**
 * Windrise-inspired Giant Great Tree (~260m SE of the lake shore).
 */
export const WINDRISE_TREE = {
  x: 365,
  z: 580,
};

/**
 * 3 Satellite Villages spaced cleanly outside the expanded 2.4x Cider Lake.
 */
export const VILLAGES = [
  {
    id: 'springvale',
    name: 'Làng Thanh Tuyền',
    shortName: 'Thanh Tuyền',
    x: 520,
    z: 680,
    radius: 66,
    targetHeight: 5.5,
    dock: null,
  },
  {
    id: 'dawn_winery',
    name: 'Trang Trại Nho Hoàng Hôn',
    shortName: 'Trang Trại Nho',
    x: -640,
    z: 390,
    radius: 78,
    targetHeight: 6.8,
    dock: { x: -450, z: 175, rotY: -0.68 },
  },
  {
    id: 'watchpost',
    name: 'Trạm Gác & Chợ Ngã Ba',
    shortName: 'Trạm Gác',
    x: 660,
    z: -290,
    radius: 60,
    targetHeight: 9.2,
    dock: null,
  },
];

/**
 * Wide cobblestone road network connecting the SE bridgehead CROSSROADS straight to
 * Watchpost (NE), Windrise & Springvale (SE), and Dawn Winery (SW)!
 */
export const COBBLE_ROAD_HALF_WIDTH = 5.4;

const _cr = CITY_CROSSROADS_WORLD;
const _be = CITY_BRIDGE_END_WORLD;

export const COBBLE_ROADS = [
  // Straight SE bridge landing -> Mainland Crossroads -> Windrise -> Southern Harbor Lighthouse
  [
    { x: _be.x, z: _be.z },
    { x: _cr.x, z: _cr.z },
    { x: 345, z: 365 },
    { x: 375, z: 475 },
    { x: 365, z: 580 },
    { x: 270, z: 750 },
    { x: 205, z: 890 },
    { x: 150, z: 985 },
  ],
  // Mainland Crossroads -> North/NE Highway -> Watchpost
  [
    { x: _cr.x, z: _cr.z },
    { x: 415, z: 80 },
    { x: 525, z: -85 },
    { x: 600, z: -200 },
    { x: 660, z: -290 },
  ],
  // Mainland Crossroads -> South-West shore road -> Dawn Winery
  [
    { x: _cr.x, z: _cr.z },
    { x: 195, z: 410 },
    { x: -10, z: 510 },
    { x: -245, z: 545 },
    { x: -450, z: 485 },
    { x: -640, z: 390 },
  ],
  // Windrise -> Springvale (SE)
  [
    { x: 365, z: 580 },
    { x: 445, z: 635 },
    { x: 520, z: 680 },
  ],
  // Scenic spur Dawn Winery -> Lakeside wooden dock
  [
    { x: -640, z: 390 },
    { x: -535, z: 275 },
    { x: -460, z: 185 },
  ],
  // Springvale -> East Highway -> Crossroads Watchpost
  [
    { x: 520, z: 680 },
    { x: 660, z: 460 },
    { x: 740, z: 180 },
    { x: 730, z: -60 },
    { x: 660, z: -290 },
  ],
  // Watchpost -> Northern Dungeon / Highland trail
  [
    { x: 660, z: -290 },
    { x: 510, z: -480 },
    { x: 355, z: -670 },
    { x: 245, z: -795 },
  ],
  // Watchpost -> Eastern Autumn Forest Ruins
  [
    { x: 660, z: -290 },
    { x: 760, z: -140 },
    { x: 830, z: 40 },
  ],
];

function distToSegment(px, pz, ax, az, bx, bz) {
  const abx = bx - ax;
  const abz = bz - az;
  const len2 = abx * abx + abz * abz;
  if (len2 < 0.0001) return Math.hypot(px - ax, pz - az);
  const t = clamp01(((px - ax) * abx + (pz - az) * abz) / len2);
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

export function getCobbleRoadDistance(x, z) {
  let bestDist = Infinity;
  for (let i = 0; i < COBBLE_ROADS.length; i++) {
    const line = COBBLE_ROADS[i];
    for (let j = 0; j < line.length - 1; j++) {
      const d = distToSegment(x, z, line[j].x, line[j].z, line[j + 1].x, line[j + 1].z);
      if (d < bestDist) bestDist = d;
    }
  }
  return bestDist;
}

export function isOnCobbleRoad(x, z, pad = 0.0) {
  return getCobbleRoadDistance(x, z) <= COBBLE_ROAD_HALF_WIDTH + pad;
}

/**
 * Rotated bridge proximity check in local city coords.
 */
export function isNearCityBridge(x, z, pad = 2.0) {
  const { lx, lz } = worldToCityLocal(x, z);
  return (
    lz >= BRIDGE_LOCAL.zStart - pad &&
    lz <= BRIDGE_LOCAL.zEnd + pad &&
    Math.abs(lx - BRIDGE_LOCAL.lx) <= BRIDGE_LOCAL.width * 0.5 + pad
  );
}

/**
 * Exact 3-tier elevation inside the rotated island citadel.
 */
export function getCityTierHeight(x, z) {
  const { lx, lz } = worldToCityLocal(x, z);
  return getCityTierHeightLocal(lx, lz);
}

/**
 * Compute organic Cider Lake outer shoreline radius along a given angle around CITY_CENTER.
 * Carefully pulls the SE shoreline in near the bridgehead crossroads (lz ≈ 194)
 * while stretching deeper & wider behind the NW Cathedral promontory.
 */
function getLakeOuterDistAtLocal(lx, lz) {
  // Expanded Cider Lake (~140-220m open water gap outside the 2.4x citadel walls!)
  const rx = 410;
  const rz = 515;
  const eDist = Math.hypot(lx / rx, (lz + 58) / rz);
  const ang = Math.atan2(lz, lx);

  // Pull shoreline smoothly near SE bridgehead (~lz 406) so mainland crossroads at lz 424 stays dry!
  const seBridgeDot = Math.max(0, Math.sin(ang));
  const sePull = Math.pow(seBridgeDot, 3.0) * 0.085;
  const damp = 1.0 - seBridgeDot * seBridgeDot * 0.85;
  const wobble = (Math.sin(ang * 3.0 + 0.6) * 0.06 + Math.cos(ang * 5.0 - 0.9) * 0.038) * damp;
  return eDist / (1.0 - sePull + wobble);
}

/**
 * Return freshwater Cider Lake basin weight in [0, 1] (1 = deep water moat surrounding ship island).
 */
export function getLakeDepthMask(x, z) {
  const { lx, lz } = worldToCityLocal(x, z);
  const sdf = getShipIslandSDF(lx, lz); // <0 land, >0 water
  const outerNorm = getLakeOuterDistAtLocal(lx, lz);
  const outsideIsland = smoothstep(-2.0, 14.0, sdf);
  const insideOuterBank = 1.0 - smoothstep(0.88, 1.05, outerNorm);
  return clamp01(outsideIsland * insideOuterBank);
}

/**
 * True if (x, z) falls inside the ship island, Cathedral promontory, Windrise, villages, or POIs.
 */
export function isInsideCityOrVillage(x, z, pad = 0.0) {
  const cityDist = Math.hypot(x - CITY_CENTER.x, z - CITY_CENTER.z);
  if (cityDist <= getCityBoundingRadius() + pad) {
    const { lx, lz } = worldToCityLocal(x, z);
    if (isInsideIslandLocal(lx, lz, pad) || isInsideCathedralPromontoryLocal(lx, lz, pad)) {
      return true;
    }
  }

  if (Math.hypot(x - WINDRISE_TREE.x, z - WINDRISE_TREE.z) <= 22 + pad) return true;

  for (let i = 0; i < VILLAGES.length; i++) {
    const v = VILLAGES[i];
    if (Math.hypot(x - v.x, z - v.z) <= v.radius + pad) return true;
  }

  for (let i = 0; i < WORLD_POIS.length; i++) {
    const p = WORLD_POIS[i];
    if (Math.hypot(x - p.x, z - p.z) <= p.radius + pad) return true;
  }

  return false;
}

/**
 * Master terrain flattening & Cider Lake carving function called by terrain.js.
 * Optional `rawSampler(wx, wz)` ensures POI pads NEVER dig craters to hardcoded low heights.
 */
export function getSettlementFlatten(x, z, rawHeight, rawSampler = null) {
  let h = rawHeight;

  const { lx, lz } = worldToCityLocal(x, z);
  const cityDist = Math.hypot(lx, lz);

  // 1. Carve expanded 2-tone Cider Lake moat around the 2.4x rotated ship-shaped island!
  if (cityDist < 660) {
    const sdf = getShipIslandSDF(lx, lz); // <0 island interior, >0 lake
    const outerNorm = getLakeOuterDistAtLocal(lx, lz);

    if (outerNorm < 1.18) {
      const outsideIsland = smoothstep(-2.0, 20.0, sdf);
      const insideLake = 1.0 - smoothstep(0.90, 1.06, outerNorm);
      const lakeW = clamp01(outsideIsland * insideLake);
      // Shallow turquoise shelf within ~42m of island shoreline & outer banks -> deep blue outside!
      const shelfIsland = 1.0 - smoothstep(6.0, 48.0, sdf);
      const shelfOuter = smoothstep(0.76, 0.94, outerNorm);
      const shelfT = clamp01(Math.max(shelfIsland, shelfOuter * 0.85));
      const targetBed = lerp(LAKE_BED_HEIGHT, -2.5, shelfT);
      if (lakeW > 0.001) {
        h = lerp(h, targetBed, lakeW);
      }

      const rimW = smoothstep(0.95, 1.06, outerNorm) * (1.0 - smoothstep(1.06, 1.24, outerNorm));
      if (rimW > 0.001 && h < 4.8) {
        h = lerp(h, 4.6, rimW * 0.9);
      }
    }

    // 2. Sculpt 2.4x ship-shaped island foundation + 3 stepped tiers + NW Cathedral promontory
    if (sdf < 22.0) {
      const inMain = isInsideMainWallLocal(lx, lz, -1.5);
      const inProm = isInsideCathedralPromontoryLocal(lx, lz, 0.0);
      const inStatue = isInsideStatuePlazaLocal(lx, lz, 1.0);
      const tierY = getCityTierHeightLocal(lx, lz);

      let islandH = tierY - 0.65;
      if (inStatue) {
        islandH = CITY_TIERS.tier3 - 0.65;
      } else if (!inMain && !inProm) {
        // Crisp 4-6m drop from +1.0m grass down to -2.5m lakebed so shoreline never clips water
        const edgeDrop = smoothstep(-4.8, 1.4, sdf);
        const shelfH = Math.min(tierY - 0.65, lz < -215 ? 12.0 : 1.45);
        islandH = lerp(shelfH, -2.5, edgeDrop);
      } else if (inProm && !inMain) {
        // Crisp NW Cathedral promontory cliff drop down to -2.5m across ~5m band
        const pDrop = smoothstep(-2.4, 3.2, sdf);
        islandH = lerp(CITY_TIERS.cathedral - 0.65, -2.5, pDrop * 0.96);
      }

      // Golden sandy beach slope hugging outer NE wall
      if (lx > BEACH_LOCAL.xMin - 8 && lx < BEACH_LOCAL.xMax + 14 && lz > BEACH_LOCAL.zMin - 10 && lz < BEACH_LOCAL.zMax + 10) {
        const bx = smoothstep(BEACH_LOCAL.xMin - 8, BEACH_LOCAL.xMin + 9, lx) * (1.0 - smoothstep(BEACH_LOCAL.xMax - 6, BEACH_LOCAL.xMax + 14, lx));
        const bz = smoothstep(BEACH_LOCAL.zMin - 10, BEACH_LOCAL.zMin + 10, lz) * (1.0 - smoothstep(BEACH_LOCAL.zMax - 10, BEACH_LOCAL.zMax + 10, lz));
        const beachSlope = lerp(2.2, -1.1, clamp01((lx - (BEACH_LOCAL.xMin + 4)) / (BEACH_LOCAL.xMax - BEACH_LOCAL.xMin)));
        islandH = lerp(islandH, beachSlope, bx * bz * 0.96);
      }

      const blendW = 1.0 - smoothstep(1.0, 9.5, sdf);
      h = lerp(h, islandH, blendW);
    }

    // 3. Dry flat landing pad at the SE Bridgehead & Mainland Crossroads (`CROSSROADS_LOCAL = 420`)
    const crDist = Math.hypot((lx - CROSSROADS_LOCAL.lx) * 0.58, lz - (CROSSROADS_LOCAL.lz + 8));
    if (crDist < 32) {
      const crW = 1.0 - smoothstep(14.0, 32.0, crDist);
      h = lerp(h, 4.6, crW * 0.98);
    }
  }

  // 4. Giant Banyan (`Cây Đại Thụ`) serene flat sanctuary pad (~38m radius) so buttress roots & shrine sit flush!
  const wrDist = Math.hypot(x - WINDRISE_TREE.x, z - WINDRISE_TREE.z);
  if (wrDist < 68) {
    const wrW = 1.0 - smoothstep(34, 68, wrDist);
    h = lerp(h, 5.4, wrW * 0.98);
  }

  // 5. Flatten each of the 3 satellite villages cleanly with wide organic skirt
  for (let i = 0; i < VILLAGES.length; i++) {
    const v = VILLAGES[i];
    const vd = Math.hypot(x - v.x, z - v.z);
    const outerSkirt = v.radius + 36;
    if (vd < outerSkirt) {
      const vw = 1.0 - smoothstep(v.radius - 6.0, outerSkirt, vd);
      h = lerp(h, v.targetHeight, vw);
    }
  }

  // 6. Flatten pads cleanly under all 10 Quest POIs — NEVER dig a circular crater using low hardcoded targetY!
  for (let i = 0; i < WORLD_POIS.length; i++) {
    const p = WORLD_POIS[i];
    const pd = Math.hypot(x - p.x, z - p.z);
    const skirt = p.radius + (p.type === 'altar' ? 28 : 26);
    if (pd < skirt) {
      let targetY = rawSampler ? rawSampler(p.x, p.z) : h;
      if (p.type === 'harbor') {
        // Lighthouse cape sits solidly above SEA_LEVEL with a crisp headland shelf
        targetY = Math.max(2.6, Math.min(3.4, targetY));
      } else if (p.type === 'altar') {
        targetY = Math.max(targetY, 104.0);
      } else if (rawSampler) {
        // Check local relief in POI radius: if maxY - minY > 6.0m, DO NOT dig a deep pit!
        let minR = targetY;
        let maxR = targetY;
        const probeR = p.radius * 0.85;
        for (let k = 0; k < 8; k++) {
          const ang = (k * Math.PI) / 4;
          const sy = rawSampler(p.x + Math.cos(ang) * probeR, p.z + Math.sin(ang) * probeR);
          if (sy < minR) minR = sy;
          if (sy > maxR) maxR = sy;
        }
        const relief = maxR - minR;
        if (relief > 6.0) {
          // Gently terrace near natural center elevation only — never carve below local shelf
          targetY = Math.max(targetY, (minR + maxR) * 0.5);
          const pw = (1.0 - smoothstep(p.radius * 0.55, skirt, pd)) * 0.62;
          h = lerp(h, targetY, pw);
          continue;
        }
      } else {
        targetY = p.targetHeight;
      }
      const pw = 1.0 - smoothstep(p.radius * 0.68, skirt, pd);
      h = lerp(h, targetY, pw);
    }
  }

  // 7. Smooth wide road bed grading (blendOuter >= width * 0.5 + 18m, no double parallel ridges!)
  const worldCityDist = Math.hypot(x - CITY_CENTER.x, z - CITY_CENTER.z);
  if (worldCityDist > 440) {
    const rd = getCobbleRoadDistance(x, z);
    const blendOuter = COBBLE_ROAD_HALF_WIDTH + 20.0;
    if (rd < blendOuter && h > 0.8 && h < 76.0) {
      let rw = 1.0 - smoothstep(COBBLE_ROAD_HALF_WIDTH * 0.8, blendOuter, rd);
      for (let i = 0; i < VILLAGES.length; i++) {
        const v = VILLAGES[i];
        const vd = Math.hypot(x - v.x, z - v.z);
        if (vd < v.radius + 14.0) {
          rw *= smoothstep(v.radius * 0.68, v.radius + 14.0, vd);
        }
      }
      if (rw > 0.001) {
        let targetRoadY = h;
        if (rawSampler) {
          // Sample gentle slope average along road corridor for smooth cubic-like grade
          const h1 = rawSampler(x - 10, z - 10);
          const h2 = rawSampler(x + 10, z + 10);
          const h3 = rawSampler(x - 10, z + 10);
          const h4 = rawSampler(x + 10, z - 10);
          targetRoadY = Math.max(3.6, (h * 2.0 + h1 + h2 + h3 + h4) / 6.0);
          // Cap vertical deviation so road never cuts twin walls into hillsides
          targetRoadY = Math.max(h - 2.2, Math.min(h + 2.2, targetRoadY));
        } else {
          targetRoadY = Math.max(3.8, h);
        }
        h = lerp(h, targetRoadY, rw * 0.55);
      }
    }
  }

  return h;
}

/**
 * Cobblestone ground vertex color blend factor in [0, 1].
 */
export function getCobbleGroundBlend(x, z) {
  const { lx, lz } = worldToCityLocal(x, z);
  if (
    isInsideMainWallLocal(lx, lz, -1.5) ||
    isInsideCathedralPromontoryLocal(lx, lz, -1.5) ||
    isInsideStatuePlazaLocal(lx, lz, -0.5)
  ) {
    return 0.94;
  }

  // Straight SE bridge deck apron
  if (
    lz >= BRIDGE_LOCAL.zStart - 2 &&
    lz <= BRIDGE_LOCAL.zEnd + 16 &&
    Math.abs(lx - BRIDGE_LOCAL.lx) < BRIDGE_LOCAL.width * 0.5 + 1.2
  ) {
    return 0.92;
  }

  // Mainland crossroads apron
  const crDist = Math.hypot(lx - CROSSROADS_LOCAL.lx, lz - CROSSROADS_LOCAL.lz);
  if (crDist < 16) {
    return (1.0 - smoothstep(8.0, 16.0, crDist)) * 0.92;
  }

  // Village courtyards
  for (let i = 0; i < VILLAGES.length; i++) {
    const v = VILLAGES[i];
    const vd = Math.hypot(x - v.x, z - v.z);
    const coreR = v.id === 'dawn_winery' ? 28 : 26;
    if (vd < coreR + 8.0) {
      return Math.max(0, 1.0 - smoothstep(coreR - 4.0, coreR + 8.0, vd)) * 0.88;
    }
  }

  // Cobblestone road ribbons
  if (getLakeDepthMask(x, z) < 0.25) {
    const rd = getCobbleRoadDistance(x, z);
    if (rd < COBBLE_ROAD_HALF_WIDTH + 2.0) {
      return (1.0 - smoothstep(COBBLE_ROAD_HALF_WIDTH - 0.5, COBBLE_ROAD_HALF_WIDTH + 2.0, rd)) * 0.90;
    }
  }

  return 0;
}

/**
 * All architectural settlement landmarks for HUD, Minimap & World Map.
 */
export const SETTLEMENT_LANDMARKS = [
  { id: 'city_overview', label: 'Toàn Cảnh Thành', color: '#f2e0a7', x: CITY_WORLD_CENTER.x, z: CITY_WORLD_CENTER.z },
  { id: 'city_topdown', label: 'Bản Đồ 3D Top-Down', color: '#7ee6e0', x: CITY_WORLD_CENTER.x, z: CITY_WORLD_CENTER.z },
  { id: 'city_street', label: 'Dạo Phố (1.8m)', color: '#ffe5a3', x: CITY_GATE_WORLD.x, z: CITY_GATE_WORLD.z },
  { id: 'city_rooftops', label: 'Phố Cổ Mondstadt', color: '#e89b6b', x: CITY_WORLD_CENTER.x, z: CITY_WORLD_CENTER.z },
  { id: 'world_tree_view', label: 'Đại Thụ Trung Tâm', color: '#a8e05a', x: CITY_WORLD_CENTER.x, z: CITY_WORLD_CENTER.z },
  { id: 'city_bridge', label: 'Cầu Thành', color: '#e5cf9c', x: CITY_BRIDGE_CENTER_WORLD.x, z: CITY_BRIDGE_CENTER_WORLD.z },
  { id: 'cathedral', label: 'Đại Giáo Đường', color: '#58b3c2', x: CITY_CATHEDRAL_WORLD.x, z: CITY_CATHEDRAL_WORLD.z },
  { id: 'windrise', label: 'Cây Đại Thụ', color: '#9de065', x: WINDRISE_TREE.x, z: WINDRISE_TREE.z },
  { id: 'banyan_under', label: 'Dưới Gốc Đa (1.8m)', color: '#6ff0b8', x: WINDRISE_TREE.x, z: WINDRISE_TREE.z },
  { id: 'springvale', label: 'Thanh Tuyền', color: '#e88b54', x: 520, z: 680 },
  { id: 'dawn_winery', label: 'Trang Trại Nho', color: '#c45b78', x: -640, z: 390 },
  { id: 'watchpost', label: 'Trạm Gác', color: '#d9b566', x: 660, z: -290 },
];
