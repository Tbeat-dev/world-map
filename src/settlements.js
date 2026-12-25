/**
 * Pure masterplan data and terrain flattening math for the 1920x1920m RPG world:
 * - Mondstadt-inspired 3-tier island citadel (~320m diameter) + expanded Cider Lake
 * - Main ~115m x 14m stone arched bridge (South) + secondary East wooden pier/causeway
 * - Windrise Great Tree (~240m SE of lake shore)
 * - 3 large satellite villages spaced 240..480m away for genuine Quest journeys
 * - Cobblestone road network linking citadel, villages, and key Quest POIs
 *
 * ZERO Three.js / DOM dependencies — safe for node:test and shared by all modules.
 */

import { WORLD_POIS } from './worldData.js';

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
 * Hero Mondstadt-inspired Island Citadel (~320m wall diameter) & Cider Lake (~2.5x larger).
 */
export const CITY_CENTER = { x: 0, z: -60 };
export const CITY_WALL_RADIUS = 160;       // Approximate perimeter scale (~320m diameter!)
export const CITY_GATE_HALF_SPAN = 12.6;   // Centers of the 2 square gatehouse towers (25.2m apart)
export const CITY_GATE_CENTER = { x: 46, z: 86 }; // Offset front-right (+X, +Z) matching Mondstadt reference!
export const CITY_ISLAND_RADIUS = 172;     // Rocky shore skirt just outside wall
export const LAKE_INNER_RADIUS = 173;
export const LAKE_OUTER_RADIUS = 278;      // Broad sparkling turquoise-to-sapphire moat around island
export const LAKE_BED_HEIGHT = -5.2;

/**
 * Closed counter-clockwise asymmetric fortress wall polygon (14 explicit vertices).
 * Slightly wider along the front (+Z) and gracefully tapering toward the Cathedral crown (-Z).
 * Vertex 0 (gate_east) and Vertex 13 (gate_west) anchor directly into the 2 massive square
 * South-East Gate towers, guaranteeing 100% closed continuity with zero gaps!
 */
export const CITY_WALL_VERTICES = [
  { x: CITY_GATE_CENTER.x + CITY_GATE_HALF_SPAN, z: CITY_GATE_CENTER.z, role: 'gate_east', windVane: false }, // 0
  { x: 116, z: 72, role: 'tower', windVane: true },   // 1: Front-right corner bastion
  { x: 148, z: 22, role: 'tower', windVane: false },  // 2: Beside golden sandy beach strip
  { x: 152, z: -36, role: 'tower', windVane: false }, // 3: East Pier south jamb
  { x: 146, z: -86, role: 'tower', windVane: false }, // 4: East Pier north jamb
  { x: 110, z: -148, role: 'tower', windVane: false },// 5: Back-right bastion
  { x: 62, z: -206, role: 'tower', windVane: false }, // 6: North-east behind Cathedral
  { x: -56, z: -208, role: 'tower', windVane: false },// 7: North-west behind Cathedral
  { x: -118, z: -146, role: 'tower', windVane: true },// 8: Knights HQ outer corner
  { x: -146, z: -66, role: 'tower', windVane: true }, // 9: West flank bastion
  { x: -134, z: 24, role: 'tower', windVane: false }, // 10: Inner chapel corner
  { x: -86, z: 80, role: 'tower', windVane: true },   // 11: Hero front-left bastion
  { x: -24, z: 92, role: 'tower', windVane: false },  // 12: Front curtain relay bastion
  { x: CITY_GATE_CENTER.x - CITY_GATE_HALF_SPAN, z: CITY_GATE_CENTER.z, role: 'gate_west', windVane: false }, // 13
];

/**
 * Exact ray-casting point-in-polygon check for the closed CITY_WALL_VERTICES footprint.
 * Optional radial inset (negative shrinks slightly inside wall) keeps cobbles strictly inside!
 */
export function isInsideCityWallPolygon(x, z, radialOffset = 0) {
  const verts = CITY_WALL_VERTICES;
  const scale = radialOffset === 0 ? 1.0 : Math.max(0.1, (CITY_WALL_RADIUS + radialOffset) / CITY_WALL_RADIUS);
  const px = CITY_CENTER.x + (x - CITY_CENTER.x) / scale;
  const pz = CITY_CENTER.z + (z - CITY_CENTER.z) / scale;

  let inside = false;
  for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
    const xi = verts[i].x;
    const zi = verts[i].z;
    const xj = verts[j].x;
    const zj = verts[j].z;
    const intersect = (zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Stepped citadel elevation tiers (South -> North rising dramatically toward Cathedral Crown).
 */
export const CITY_TIER_Y = {
  tier1: 4.5,   // Lower Market Square, Quest Board, dense Tudor alleys & twin-gable Chapel
  tier2: 14.0,  // Golden ochre boulevard, 3 giant triangle Windmills & Knights of Favonius HQ
  tier3: 27.5,  // Circular Plaza, winged Wind God Statue & towering Gothic Cathedral
};

/**
 * Iconic ~115m x 14m multi-arch stone bridge spanning south Cider Lake
 * straight into the offset South-East Main Gatehouse at (46, 86).
 */
export const CITY_BRIDGE = {
  id: 'city_stone_bridge',
  x: 46,
  zStart: 84,   // Connects neatly into offset Main Gatehouse (46, 86)
  zEnd: 199,    // South lakeside arched gatehouse (115m long!)
  width: 14.0,
  deckY: 4.6,
  archHeight: 3.1,
  piersZ: [110, 128, 146, 164, 182],
};

/**
 * Secondary East harbor wooden causeway & pier projecting cleanly out over turquoise shallows (+X).
 */
export const CITY_EAST_PIER = {
  id: 'city_east_pier',
  z: -60,
  xStart: 146,
  xEnd: 258,    // ~112m across eastern Cider Lake straight from East postern gate
  width: 7.2,
  deckY: 3.8,
  piersX: [182, 202, 222, 242],
};

/**
 * Windrise-inspired Giant Great Tree (~240m SE of south lake rim) with adventurer camp & statue.
 */
export const WINDRISE_TREE = {
  x: 168,
  z: 355,
};

/**
 * 3 Expanded Satellite Villages spaced 360..480m from the citadel for true RPG travel!
 */
export const VILLAGES = [
  {
    id: 'springvale',
    name: 'Làng Thanh Tuyền',
    shortName: 'Thanh Tuyền',
    x: 285,
    z: 425,
    radius: 62,
    targetHeight: 5.5,
    dock: null,
  },
  {
    id: 'dawn_winery',
    name: 'Trang Trại Nho Hoàng Hôn',
    shortName: 'Trang Trại Nho',
    x: -380,
    z: 240,
    radius: 74,
    targetHeight: 6.8,
    dock: { x: -242, z: 102, rotY: -0.68 },
  },
  {
    id: 'watchpost',
    name: 'Trạm Gác & Chợ Ngã Ba',
    shortName: 'Trạm Gác',
    x: 390,
    z: -180,
    radius: 56,
    targetHeight: 9.2,
    dock: null,
  },
];

/**
 * Wide cobblestone road network connecting bridgeheads, Windrise, 3 villages, harbor & northern pass.
 */
export const COBBLE_ROAD_HALF_WIDTH = 4.6;

export const COBBLE_ROADS = [
  // Grand approach South Bridgehead (46, 199) -> Windrise -> Southern Harbor Lighthouse
  [
    { x: 46, z: 199 },
    { x: 64, z: 258 },
    { x: 108, z: 318 },
    { x: 168, z: 355 },
    { x: 145, z: 485 },
    { x: 112, z: 590 },
    { x: 92, z: 660 },
  ],
  // Windrise -> Springvale (SE)
  [
    { x: 168, z: 355 },
    { x: 225, z: 395 },
    { x: 285, z: 425 },
  ],
  // South Bridgehead -> Bandit Camp Meadow -> Dawn Winery (SW)
  [
    { x: 46, z: 204 },
    { x: -35, z: 265 },
    { x: -135, z: 340 },
    { x: -215, z: 315 },
    { x: -305, z: 275 },
    { x: -380, z: 240 },
  ],
  // Scenic spur Dawn Winery -> Lakeside wooden dock
  [
    { x: -380, z: 240 },
    { x: -312, z: 170 },
    { x: -252, z: 110 },
  ],
  // East Pier landing -> Crossroads Watchpost (NE trade road)
  [
    { x: 258, z: -60 },
    { x: 315, z: -90 },
    { x: 355, z: -135 },
    { x: 390, z: -180 },
  ],
  // Springvale -> East Highway -> Crossroads Watchpost (Autumn & Highland route)
  [
    { x: 285, z: 425 },
    { x: 375, z: 310 },
    { x: 435, z: 160 },
    { x: 430, z: -20 },
    { x: 390, z: -180 },
  ],
  // Watchpost -> Northern Dungeon / Highland trail
  [
    { x: 390, z: -180 },
    { x: 310, z: -310 },
    { x: 220, z: -425 },
    { x: 150, z: -505 },
  ],
  // Watchpost -> Eastern Autumn Forest Ruins
  [
    { x: 390, z: -180 },
    { x: 465, z: -110 },
    { x: 530, z: -20 },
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

export function isNearCityBridge(x, z, pad = 2.0) {
  // South Main Stone Bridge
  if (z >= CITY_BRIDGE.zStart - pad && z <= CITY_BRIDGE.zEnd + pad) {
    if (Math.abs(x - CITY_BRIDGE.x) <= CITY_BRIDGE.width * 0.5 + pad) return true;
  }
  // East Secondary Wooden Causeway/Pier
  if (x >= CITY_EAST_PIER.xStart - pad && x <= CITY_EAST_PIER.xEnd + pad) {
    if (Math.abs(z - CITY_EAST_PIER.z) <= CITY_EAST_PIER.width * 0.5 + pad) return true;
  }
  return false;
}

/**
 * Desired stepped elevation inside the ~320m Mondstadt island citadel at (x, z).
 * South half -> Tier 1 (Market), middle band -> Tier 2 (Knights/Windmills),
 * North crown -> Tier 3 (Cathedral).
 */
export function getCityTierHeight(x, z) {
  const lz = z - CITY_CENTER.z; // local Z: -148 (North) .. +152 (South)
  // Diagonal inner terrace separating dense Tier 1 lower town from Tier 2 Golden Boulevard
  const diagShift = -x * 0.08;
  const t1to2 = smoothstep(12.0, -16.0, lz + diagShift);
  let h = lerp(CITY_TIER_Y.tier1, CITY_TIER_Y.tier2, t1to2);

  // Elevated circular Cathedral drum plateau strictly INSIDE the 45m vertical stone drum wall
  // so no sloping terrain mound buries the stone drum or its 6 crimson-gold banners!
  const drumDist = Math.hypot(x * 1.0, z + 164);
  const t2to3 = 1.0 - smoothstep(32.0, 42.0, drumDist);
  h = lerp(h, CITY_TIER_Y.tier3, t2to3);
  return h;
}

/**
 * Return freshwater Cider Lake basin weight in [0, 1] (1 = deep water moat around citadel).
 */
export function getLakeDepthMask(x, z) {
  const dx = x - CITY_CENTER.x;
  const dz = z - CITY_CENTER.z;
  const dist = Math.hypot(dx * 0.96, dz * 1.01);

  const angle = Math.atan2(dz, dx);
  // Damp shore wobble slightly around South bridgehead & East pier landing so they always meet dry land cleanly
  const southLock = Math.abs(Math.sin(angle - Math.PI * 0.5));
  const eastLock = Math.abs(Math.sin(angle));
  const damp = clamp01(Math.min(southLock * 2.5, eastLock * 2.5));
  const wobble = (Math.sin(angle * 3.0 + 0.4) * 11.0 + Math.cos(angle * 5.0 - 0.8) * 6.5) * damp;
  const outerR = LAKE_OUTER_RADIUS + wobble;

  const outsideIsland = smoothstep(CITY_ISLAND_RADIUS - 4.0, CITY_ISLAND_RADIUS + 14.0, dist);
  const insideOuterBank = 1.0 - smoothstep(outerR - 20.0, outerR + 10.0, dist);
  return clamp01(outsideIsland * insideOuterBank);
}

/**
 * True if (x, z) falls inside the island city wall, Windrise clearing, any of the 3 villages,
 * or any of the 10 Quest POIs.
 */
export function isInsideCityOrVillage(x, z, pad = 0.0) {
  const cityDist = Math.hypot(x - CITY_CENTER.x, z - CITY_CENTER.z);
  if (cityDist <= CITY_ISLAND_RADIUS + pad) return true;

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
 */
export function getSettlementFlatten(x, z, rawHeight) {
  let h = rawHeight;

  const dx = x - CITY_CENTER.x;
  const dz = z - CITY_CENTER.z;
  const cityDist = Math.hypot(dx * 0.96, dz * 1.01);

  const angle = Math.atan2(dz, dx);
  const southLock = Math.abs(Math.sin(angle - Math.PI * 0.5));
  const eastLock = Math.abs(Math.sin(angle));
  const damp = clamp01(Math.min(southLock * 2.5, eastLock * 2.5));
  const wobble = (Math.sin(angle * 3.0 + 0.4) * 11.0 + Math.cos(angle * 5.0 - 0.8) * 6.5) * damp;
  const outerR = LAKE_OUTER_RADIUS + wobble;

  // 1. Carve broad Cider Lake moat surrounding the ~320m island citadel
  if (cityDist < outerR + 36) {
    const outsideIsland = smoothstep(CITY_ISLAND_RADIUS - 3.5, CITY_ISLAND_RADIUS + 13.0, cityDist);
    const insideLake = 1.0 - smoothstep(outerR - 20.0, outerR + 14.0, cityDist);
    const lakeW = clamp01(outsideIsland * insideLake);
    if (lakeW > 0.001) {
      h = lerp(h, LAKE_BED_HEIGHT, lakeW);
    }

    // Gentle lakeside rim just outside water
    const rimW = smoothstep(outerR - 6.0, outerR + 14.0, cityDist) * (1.0 - smoothstep(outerR + 14.0, outerR + 38.0, cityDist));
    if (rimW > 0.001 && h < 4.2) {
      h = lerp(h, 4.35, rimW * 0.88);
    }
  }

  // 2. Sculpt asymmetric 3-tiered island citadel foundation keeping lush green skirt outside walls
  if (cityDist < CITY_ISLAND_RADIUS + 10) {
    const tierY = getCityTierHeight(x, z);
    const inWall = isInsideCityWallPolygon(x, z, -1.0);
    const wallEdgeT = inWall ? 0.0 : smoothstep(CITY_WALL_RADIUS - 14.0, CITY_ISLAND_RADIUS + 6.0, cityDist);
    // Lower the lush outer grass embankment slightly outside the wall for dramatic fortress height!
    const outerSkirtTarget = Math.min(tierY, 4.6);
    const islandH = inWall ? tierY : lerp(outerSkirtTarget, LAKE_BED_HEIGHT, wallEdgeT);
    const blendW = 1.0 - smoothstep(CITY_ISLAND_RADIUS + 2.0, CITY_ISLAND_RADIUS + 10.0, cityDist);
    h = lerp(h, islandH, blendW);
  }

  // 3. Level embankments at offset South Bridgehead (46, 199..214) and East Pier landing (258..268, -60)
  const bhDist = Math.hypot((x - CITY_BRIDGE.x) * 0.65, z - (CITY_BRIDGE.zEnd + 9));
  if (bhDist < 22) {
    const bhW = 1.0 - smoothstep(10.0, 22, bhDist);
    h = lerp(h, 4.4, bhW * 0.96);
  }
  const epDist = Math.hypot(x - 266, (z + 60) * 0.72);
  if (epDist < 18) {
    const epW = 1.0 - smoothstep(8.0, 18, epDist);
    h = lerp(h, 3.6, epW * 0.92);
  }
  // Carve a clean flat threshold outside the East Pier postern gate so terrain doesn't bury the portal
  if (x > 140 && x < 186 && Math.abs(z + 60) < 18) {
    const ex = smoothstep(140, 152, x) * (1.0 - smoothstep(170, 186, x));
    const ez = 1.0 - smoothstep(6.5, 18.0, Math.abs(z + 60));
    h = lerp(h, 3.0, ex * ez * 0.98);
  }
  // Keep a solid lush green grass terrace right outside the wall under the gate scaffolding!
  if (x > 56 && x < 118 && z > 66 && z < 99) {
    const sx = smoothstep(56, 62, x) * (1.0 - smoothstep(106, 118, x));
    const sz = smoothstep(66, 74, z) * (1.0 - smoothstep(90, 99, z));
    h = lerp(h, Math.max(h, 3.6), sx * sz * 0.92);
  }
  // Carve a gentle golden sandy beach shelf along the front-right outer base (+X, +Z)
  if (x > 122 && x < 186 && z > -2 && z < 84) {
    const bx = smoothstep(126, 146, x) * (1.0 - smoothstep(166, 186, x));
    const bz = smoothstep(-2, 16, z) * (1.0 - smoothstep(66, 84, z));
    const beachSlope = lerp(2.2, -0.7, clamp01((x - 144) / 30));
    h = lerp(h, beachSlope, bx * bz * 0.85);
  }
  // Raise dramatic flat-topped rocky grey cliffs framing the back (-Z) and left (-X) shores of Cider Lake!
  const cliffNoise = Math.sin(x * 0.017 + z * 0.013) * 14 + Math.cos(x * 0.031 - z * 0.023) * 8;
  const westCliff = Math.hypot((x + 382) * 0.92, (z + 95) * 0.50);
  if (westCliff < 118) {
    const wT = smoothstep(118, 60, westCliff + cliffNoise * 0.45);
    if (wT > 0.001) {
      const ch = lerp(h, 36.0, Math.pow(wT, 0.42));
      if (ch > h) h = ch;
    }
  }
  const backEastCliff = Math.hypot((x - 295) * 0.58, (z + 365) * 0.95);
  if (backEastCliff < 122) {
    const eT = smoothstep(122, 62, backEastCliff + cliffNoise * 0.45);
    if (eT > 0.001) {
      const ch = lerp(h, 39.0, Math.pow(eT, 0.40));
      if (ch > h) h = ch;
    }
  }
  const backCenterCliff = Math.hypot((x + 85) * 0.50, (z + 375) * 0.95);
  if (backCenterCliff < 120) {
    const cT = smoothstep(120, 62, backCenterCliff + cliffNoise * 0.4);
    if (cT > 0.001) {
      const ch = lerp(h, 43.0, Math.pow(cT, 0.42));
      if (ch > h) h = ch;
    }
  }

  // 4. Windrise Great Tree serene meadow mound
  const wrDist = Math.hypot(x - WINDRISE_TREE.x, z - WINDRISE_TREE.z);
  if (wrDist < 42) {
    const wrW = 1.0 - smoothstep(14, 42, wrDist);
    h = lerp(h, 5.2, wrW * 0.85);
  }

  // 5. Flatten each of the 3 satellite villages cleanly
  for (let i = 0; i < VILLAGES.length; i++) {
    const v = VILLAGES[i];
    const vd = Math.hypot(x - v.x, z - v.z);
    const outerSkirt = v.radius + 28;
    if (vd < outerSkirt) {
      const vw = 1.0 - smoothstep(v.radius - 8.0, outerSkirt, vd);
      h = lerp(h, v.targetHeight, vw);
    }
  }

  // 6. Flatten pads cleanly under all 10 Quest POIs
  for (let i = 0; i < WORLD_POIS.length; i++) {
    const p = WORLD_POIS[i];
    const pd = Math.hypot(x - p.x, z - p.z);
    const skirt = p.radius + (p.type === 'altar' ? 24 : 20);
    if (pd < skirt) {
      const pw = 1.0 - smoothstep(p.radius * 0.72, skirt, pd);
      h = lerp(h, p.targetHeight, pw);
    }
  }

  // 7. Gentle road bed grading outside lake & steep peaks
  if (cityDist > outerR - 10) {
    const rd = getCobbleRoadDistance(x, z);
    if (rd < COBBLE_ROAD_HALF_WIDTH + 9.0 && h > 0.8 && h < 48.0) {
      const rw = 1.0 - smoothstep(COBBLE_ROAD_HALF_WIDTH, COBBLE_ROAD_HALF_WIDTH + 9.0, rd);
      const targetRoadY = Math.max(3.6, Math.min(34.0, h));
      h = lerp(h, targetRoadY, rw * 0.42);
    }
  }

  return h;
}

/**
 * Cobblestone ground vertex color blend factor in [0, 1].
 */
export function getCobbleGroundBlend(x, z) {
  // Strictly clipped inside the closed asymmetric fortress wall polygon (never bleeds onto outer grass!)
  if (isInsideCityWallPolygon(x, z, -2.0)) return 0.96;

  // Narrow clean paved approach strip strictly aligned with offset South Bridge deck through gate arch
  if (z >= CITY_BRIDGE.zStart && z <= CITY_BRIDGE.zEnd + 4 && Math.abs(x - CITY_BRIDGE.x) < CITY_BRIDGE.width * 0.5 + 1.2) {
    return 0.92;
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

  // South bridgehead apron
  const bhDist = Math.hypot((x - CITY_BRIDGE.x) * 0.72, z - (CITY_BRIDGE.zEnd + 5));
  if (bhDist < 14) {
    return (1.0 - smoothstep(7.5, 14, bhDist)) * 0.92;
  }

  // Cobblestone road ribbons
  const cityDist = Math.hypot(x - CITY_CENTER.x, z - CITY_CENTER.z);
  if (cityDist > LAKE_OUTER_RADIUS - 14 || z > CITY_BRIDGE.zEnd - 4) {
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
  { id: 'city_overview', label: 'Toàn Cảnh Thành', color: '#f2e0a7', x: 16, z: -20 },
  { id: 'city_bridge', label: 'Cầu Thành', color: '#e5cf9c', x: CITY_BRIDGE.x, z: 148 },
  { id: 'cathedral', label: 'Đại Giáo Đường', color: '#58b3c2', x: 0, z: -168 },
  { id: 'windrise', label: 'Cây Đại Thụ', color: '#9de065', x: WINDRISE_TREE.x, z: WINDRISE_TREE.z },
  { id: 'springvale', label: 'Thanh Tuyền', color: '#e88b54', x: 285, z: 425 },
  { id: 'dawn_winery', label: 'Trang Trại Nho', color: '#c45b78', x: -380, z: 240 },
  { id: 'watchpost', label: 'Trạm Gác', color: '#d9b566', x: 390, z: -180 },
];
