/**
 * Single-source-of-truth deterministic masterplan for the 2.4x RPG-scale
 * 3D Pixel Art Ghibli Mondstadt citadel.
 *
 * ZERO Three.js / DOM dependencies. ZERO Math.random().
 * Local coordinate system `(lx, lz)` centered at Fountain Square `(0, 0)`:
 *   +lz = Main Gate & 214m Stone Bridge (rotated +45° -> world SE: +X, +Z)
 *   -lz = NW Cathedral Promontory       (rotated +45° -> world NW: -X, -Z)
 *   -lx = SW Forge & Knights HQ         (rotated +45° -> world SW: -X, +Z)
 *   +lx = NE Tavern & Golden Beach      (rotated +45° -> world NE: +X, -Z)
 */
import { CITY_SCALE } from './worldConfig.js';

export { CITY_SCALE };

export const CITY_WORLD_CENTER = { x: 0, z: -80 };
export const CITY_ROTATION_Y = Math.PI / 4; // +45°
const _COS = Math.cos(CITY_ROTATION_Y);
const _SIN = Math.sin(CITY_ROTATION_Y);

// Explicit vertical tier heights (all derived from ISLAND_BASE_Y)
export const ISLAND_BASE_Y = 4.8;
export const tier1Y = ISLAND_BASE_Y;          // 4.8m
export const tier2Y = ISLAND_BASE_Y + 6.0;    // 10.8m
export const tier3Y = ISLAND_BASE_Y + 13.5;   // 18.3m
export const cathedralY = ISLAND_BASE_Y + 16.5; // 21.3m

export const CITY_TIERS = {
  tier1: tier1Y,
  tier2: tier2Y,
  tier3: tier3Y,
  cathedral: cathedralY,
};

export function cityLocalToWorld(lx, lz) {
  return {
    x: CITY_WORLD_CENTER.x + lx * _COS + lz * _SIN,
    z: CITY_WORLD_CENTER.z - lx * _SIN + lz * _COS,
  };
}

export function worldToCityLocal(wx, wz) {
  const dx = wx - CITY_WORLD_CENTER.x;
  const dz = wz - CITY_WORLD_CENTER.z;
  return {
    lx: dx * _COS - dz * _SIN,
    lz: dx * _SIN + dz * _COS,
  };
}

export function cityLocalAngleToWorld(localRotY) {
  return localRotY + CITY_ROTATION_Y;
}

// =========================================================================
// KEY LANDMARK ANCHORS (LOCAL COORDS, CENTERED AT FOUNTAIN (0, 0))
// =========================================================================
export const GATE_LOCAL = { lx: 0, lz: 188, halfSpan: 17.5 };

export const BRIDGE_LOCAL = {
  lx: 0,
  zStart: 188,
  zEnd: 402, // 214m straight multi-arch stone bridge
  width: 17.0,
  deckY: tier1Y,
  archHeight: 3.6,
  piersZ: [236, 260, 284, 308, 332, 356, 380],
};

export const CROSSROADS_LOCAL = { lx: 0, lz: BRIDGE_LOCAL.zEnd + 18 }; // 420

export const BEACH_LOCAL = {
  xMin: 162,
  xMax: 198,
  zMin: 14,
  zMax: 118,
};

export const FOUNTAIN_LOCAL = { lx: 0, lz: 0, r: 19.0 };

export const STATUE_PLAZA_LOCAL = {
  lx: 0,
  lz: -172,
  r: 55.0,
  crescentOuterR: 72.0,
  poolR: 25.0,
};

export const CATHEDRAL_LOCAL = {
  lx: 0,
  lz: -295,
  naveW: 30.0,
  naveL: 78.0,
  transeptW: 54.0,
  transeptL: 22.0,
  buttressOffsetsZ: [-26.0, -8.0, 14.0], // 3 pairs = EXACT 6 flying buttresses
  buttressHalfSpan: 24.5,
};

export const KNIGHTS_HQ_LOCAL = {
  lx: -112,
  lz: -54,
  rotY: 0.0,
  keepW: 40.0,
  keepD: 20.0,
  wingW: 12.0,
  wingD: 22.0,
  courtyardD: 18.0,
};

export const WAYPOINT_LOCAL = { lx: -84, lz: -38 };

// 3 balanced Windmills on raised 0.45m stone pads (R = 12.5m), clearR = 20m
export const WINDMILLS = [
  { id: 'wm_sw', lx: -118, lz: -104, rotY: 0.55, scale: 1.32, phase: 0.0, blades: 6, padR: 12.5, clearR: 20.0, tier: 'tier2' },
  { id: 'wm_center', lx: -56, lz: -78, rotY: 0.18, scale: 1.30, phase: 1.15, blades: 6, padR: 12.5, clearR: 20.0, tier: 'tier2' },
  { id: 'wm_ne', lx: 112, lz: -82, rotY: -0.68, scale: 1.28, phase: 2.3, blades: 6, padR: 12.5, clearR: 20.0, tier: 'tier2' },
];
export const WINDMILLS_LOCAL = WINDMILLS;

// =========================================================================
// SHIP-SHAPED ISLAND (~396m wide x ~662m long), PROMONTORY & WALLS
// =========================================================================
export const ISLAND_POLYGON_LOCAL = [
  { lx: -58, lz: 210 },
  { lx: 0, lz: 216 },
  { lx: 58, lz: 210 },
  { lx: 130, lz: 182 },
  { lx: 178, lz: 124 },
  { lx: 199, lz: 62 },   // NE golden sandy beach bulge
  { lx: 194, lz: -14 },
  { lx: 172, lz: -92 },
  { lx: 124, lz: -162 },
  { lx: 82, lz: -226 },
  { lx: 64, lz: -284 },
  { lx: 62, lz: -386 },
  { lx: 40, lz: -436 },
  { lx: 0, lz: -446 },   // NW rocky tip beneath Cathedral apse
  { lx: -40, lz: -436 },
  { lx: -62, lz: -386 },
  { lx: -64, lz: -284 },
  { lx: -82, lz: -226 },
  { lx: -124, lz: -162 },
  { lx: -168, lz: -92 },
  { lx: -188, lz: -10 },
  { lx: -188, lz: 82 },
  { lx: -160, lz: 154 },
  { lx: -110, lz: 196 },
];

// Rectangular NW rocky promontory supporting Cathedral (NO curtain wall!)
export const CATHEDRAL_PROMONTORY_LOCAL = [
  { lx: -55, lz: -232 },
  { lx: 55, lz: -232 },
  { lx: 55, lz: -365 },
  { lx: 40, lz: -412 },
  { lx: 0, lz: -424 },
  { lx: -40, lz: -412 },
  { lx: -55, lz: -365 },
];

// Open fortress wall chains wrapping ONLY Tier 1 & Tier 2 (stopping flush at Statue Plaza drum!)
export const WALL_EAST_CHAIN_LOCAL = [
  { lx: 17.5, lz: 188, windVane: false, gate: 'east' },
  { lx: 108, lz: 174, windVane: false },
  { lx: 162, lz: 118, windVane: true },
  { lx: 176, lz: 42, windVane: false },
  { lx: 168, lz: -34, windVane: false },
  { lx: 142, lz: -112, windVane: true },
  { lx: 46, lz: -146, windVane: false, tieToDrum: true },
];

export const WALL_WEST_CHAIN_LOCAL = [
  { lx: -46, lz: -146, windVane: false, tieToDrum: true },
  { lx: -146, lz: -112, windVane: true },
  { lx: -168, lz: -34, windVane: false },
  { lx: -170, lz: 44, windVane: false },
  { lx: -152, lz: 128, windVane: true },
  { lx: -96, lz: 176, windVane: false },
  { lx: -17.5, lz: 188, windVane: false, gate: 'west' },
];

// Closed polygon representing main walled citadel (`lx ∈ [-170, 176], lz ∈ [-146, 188]`)
export const wallVertices = [
  ...WALL_EAST_CHAIN_LOCAL,
  { lx: 0, lz: -172 },
  ...WALL_WEST_CHAIN_LOCAL,
];
export const WALL_POLYGON_LOCAL = wallVertices;

// Tier 2 elevated plateau: straight retaining wall at lz = -32 across main city
export const TIER2_RETAINING_Z = -32;
export const TIER2_POLYGON_LOCAL = [
  { lx: -168, lz: -32 },
  { lx: -146, lz: -112 },
  { lx: -46, lz: -146 },
  { lx: 46, lz: -146 },
  { lx: 142, lz: -112 },
  { lx: 168, lz: -32 },
];

// =========================================================================
// ROADS[] — MAIN CREAM AVENUES (road_main) & DARK SLATE ALLEYS (alley_stone)
// =========================================================================
export const ROADS = [
  // Grand Gate Entry Boulevard (16m cream road_main)
  {
    id: 'main_boulevard',
    kind: 'road_main',
    width: 16.0,
    tier: 'tier1',
    pts: [[0, 188], [0, 18]],
  },
  // Tier 1 north connector across fountain edge
  {
    id: 'tier1_cross_north',
    kind: 'alley_stone',
    width: 8.0,
    tier: 'tier1',
    pts: [[-150, 50], [154, 50]],
  },
  // Tier 1 south cross street framing Blacksmith & south blocks
  {
    id: 'tier1_cross_south',
    kind: 'alley_stone',
    width: 8.0,
    tier: 'tier1',
    pts: [[-140, 108], [148, 108]],
  },
  // Tier 1 outer perimeter alley loop (West -> South -> East -> North apron)
  {
    id: 'tier1_ring_west',
    kind: 'alley_stone',
    width: 9.0,
    tier: 'tier1',
    pts: [[-146, 118], [-152, 42], [-152, -10], [-72, -10]],
  },
  {
    id: 'tier1_ring_east',
    kind: 'alley_stone',
    width: 9.0,
    tier: 'tier1',
    pts: [[154, 112], [158, 38], [154, -10], [78, -10]],
  },
  // Tier 1 Fountain east/west promenade links
  {
    id: 'tier1_fountain_ew',
    kind: 'road_main',
    width: 10.0,
    tier: 'tier1',
    pts: [[-48, -10], [0, -10], [48, -10]],
  },
  // Tier 2 main east-west cream avenue (13m)
  {
    id: 'tier2_avenue',
    kind: 'road_main',
    width: 13.0,
    tier: 'tier2',
    pts: [[-102, -52], [0, -52], [136, -52]],
  },
  // Tier 2 central grand axis from center stairs to Statue Plaza center stairs
  {
    id: 'tier2_center_axis',
    kind: 'road_main',
    width: 16.0,
    tier: 'tier2',
    pts: [[0, -32], [0, -104]],
  },
  // Tier 2 upper ring alley framing windmill / north terrace
  {
    id: 'tier2_ring',
    kind: 'alley_stone',
    width: 8.5,
    tier: 'tier2',
    pts: [[-104, -118], [0, -110], [104, -118]],
  },
  // Cathedral axial stone promenade
  {
    id: 'promontory_axis',
    kind: 'road_main',
    width: 16.0,
    tier: 'cathedral',
    pts: [[0, -226], [0, -256]],
  },
];
export const ROADS_LOCAL = ROADS;

// =========================================================================
// STAIRS[] — EXACT 6 STAIRCASES WITH SOLID MASONRY WEDGES & EXACT WALL GAPS
// =========================================================================
export const STAIRS = [
  // Tier 1 -> Tier 2 (pierce straight retaining wall at lz = -32!)
  { id: 'stair_t1_t2_center', lx: 0, zBottom: -17, zTop: -32, from: 'tier1', to: 'tier2', fromY: tier1Y, toY: tier2Y, width: 18.0, rotY: 0 },
  { id: 'stair_t1_t2_west', lx: -72, zBottom: -18, zTop: -32, from: 'tier1', to: 'tier2', fromY: tier1Y, toY: tier2Y, width: 10.0, rotY: 0 },
  { id: 'stair_t1_t2_east', lx: 78, zBottom: -18, zTop: -32, from: 'tier1', to: 'tier2', fromY: tier1Y, toY: tier2Y, width: 10.0, rotY: 0 },
  // Tier 2 -> Tier 3 circular Statue Plaza drum (open matching colonnade gaps!)
  { id: 'stair_t2_t3_center', lx: 0, zBottom: -101, zTop: -118, from: 'tier2', to: 'tier3', fromY: tier2Y, toY: tier3Y, width: 20.0, rotY: 0, drumAngle: 0 },
  { id: 'stair_t2_t3_west', lx: -31.5, zBottom: -112.5, zTop: -126.5, from: 'tier2', to: 'tier3', fromY: tier2Y, toY: tier3Y, width: 9.0, rotY: -0.54, drumAngle: -0.54 },
  { id: 'stair_t2_t3_east', lx: 31.5, zBottom: -112.5, zTop: -126.5, from: 'tier2', to: 'tier3', fromY: tier2Y, toY: tier3Y, width: 9.0, rotY: 0.54, drumAngle: 0.54 },
];
export const STAIRCASES_LOCAL = STAIRS;

// =========================================================================
// PARKS[] — EXACT 4 BOXED ARCHITECTURAL PARKS + 2 PROMONTORY LAWNS
// =========================================================================
export const PARKS = [
  { id: 'park_fountain_sw', lx: -56, lz: 18, w: 30, d: 24, rotY: 0, tier: 'tier1', y: tier1Y, feature: 'fountain', gateSide: 'east', flowers: 8 },
  { id: 'park_tier2_plaza', lx: 44, lz: -84, w: 32, d: 24, rotY: 0, tier: 'tier2', y: tier2Y, feature: 'planter', gateSide: 'south', flowers: 8 },
  { id: 'park_tier2_west', lx: -88, lz: -88, w: 22, d: 20, rotY: 0, tier: 'tier2', y: tier2Y, feature: 'pergola', gateSide: 'south', flowers: 6 },
  { id: 'park_tier2_east', lx: 82, lz: -90, w: 24, d: 20, rotY: 0, tier: 'tier2', y: tier2Y, feature: 'pergola', gateSide: 'south', flowers: 6 },
];
export const PARKS_LOCAL = PARKS;

export const PROMONTORY_LAWNS_LOCAL = [
  { lx: -39, lz: -304, w: 20, d: 112, rotY: 0 },
  { lx: 39, lz: -304, w: 20, d: 112, rotY: 0 },
];

// =========================================================================
// LANDMARKS[] — SINGLE SOURCE OF TRUTH
// =========================================================================
export const LANDMARKS = [
  { id: 'fountain_plaza', kind: 'fountain', lx: 0, lz: 0, tier: 'tier1', y: tier1Y, r: 19.0 },
  { id: 'blacksmith', kind: 'forge', lx: -52, lz: 132, tier: 'tier1', y: tier1Y, rotY: Math.PI, w: 20, d: 16 },
  { id: 'tavern', kind: 'tavern', lx: 106, lz: 76, tier: 'tier1', y: tier1Y, rotY: -Math.PI * 0.5, w: 20, d: 17 },
  { id: 'cooking_stall', kind: 'food', lx: 25, lz: 18, tier: 'tier1', y: tier1Y, rotY: -2.25, w: 8, d: 7 },
  { id: 'alchemy_stall', kind: 'alchemy', lx: -25, lz: 18, tier: 'tier1', y: tier1Y, rotY: 2.25, w: 7, d: 6 },
  { id: 'quest_board', kind: 'quest', lx: -18, lz: 32, tier: 'tier1', y: tier1Y, rotY: 2.75, w: 6, d: 4 },
  { id: 'flower_shop', kind: 'flower', lx: 30, lz: -40, tier: 'tier2', y: tier2Y, rotY: 0, w: 14, d: 12 },
  { id: 'knights_hq', kind: 'hq', lx: KNIGHTS_HQ_LOCAL.lx, lz: KNIGHTS_HQ_LOCAL.lz, tier: 'tier2', y: tier2Y, rotY: KNIGHTS_HQ_LOCAL.rotY, w: 64, d: 52 },
  { id: 'waypoint', kind: 'waypoint', lx: WAYPOINT_LOCAL.lx, lz: WAYPOINT_LOCAL.lz, tier: 'tier2', y: tier2Y, r: 5 },
  { id: 'angel_statue', kind: 'statue', lx: STATUE_PLAZA_LOCAL.lx, lz: STATUE_PLAZA_LOCAL.lz, tier: 'tier3', y: tier3Y, r: STATUE_PLAZA_LOCAL.r },
  { id: 'cathedral', kind: 'cathedral', lx: CATHEDRAL_LOCAL.lx, lz: CATHEDRAL_LOCAL.lz, tier: 'cathedral', y: cathedralY, w: 58, d: 96 },
];

// =========================================================================
// PURE GEOMETRY, SDF & 2D OBB COLLISION HELPERS
// =========================================================================
function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function pointInPolygonLocal(lx, lz, poly, pad = 0) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].lx;
    const zi = poly[i].lz;
    const xj = poly[j].lx;
    const zj = poly[j].lz;
    const intersect = (zi > lz) !== (zj > lz) && lx < ((xj - xi) * (lz - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  if (pad === 0) return inside;
  return signedDistPolygonLocal(lx, lz, poly) <= pad;
}

export function distToPolygonEdgeLocal(lx, lz, poly) {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = poly[j].lx;
    const az = poly[j].lz;
    const bx = poly[i].lx;
    const bz = poly[i].lz;
    const abx = bx - ax;
    const abz = bz - az;
    const lenSq = abx * abx + abz * abz + 1e-9;
    const t = clamp01(((lx - ax) * abx + (lz - az) * abz) / lenSq);
    const d = Math.hypot(lx - (ax + t * abx), lz - (az + t * abz));
    if (d < best) best = d;
  }
  return best;
}

export function signedDistPolygonLocal(lx, lz, poly) {
  const d = distToPolygonEdgeLocal(lx, lz, poly);
  return pointInPolygonLocal(lx, lz, poly) ? -d : d;
}

export function distToPolylineLocal(lx, lz, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const abx = bx - ax;
    const abz = bz - az;
    const lenSq = abx * abx + abz * abz + 1e-9;
    const t = clamp01(((lx - ax) * abx + (lz - az) * abz) / lenSq);
    const d = Math.hypot(lx - (ax + t * abx), lz - (az + t * abz));
    if (d < best) best = d;
  }
  return best;
}

/**
 * Exact 2D Oriented Bounding Box (OBB) overlap test using Separating Axis Theorem (SAT).
 */
export function obbOverlap2D(a, b, pad = 0) {
  const ca = Math.cos(a.rot || 0);
  const sa = Math.sin(a.rot || 0);
  const cb = Math.cos(b.rot || 0);
  const sb = Math.sin(b.rot || 0);
  const ahw = a.w * 0.5 + pad;
  const ahd = a.d * 0.5 + pad;
  const bhw = b.w * 0.5 + pad;
  const bhd = b.d * 0.5 + pad;

  const dx = b.lx - a.lx;
  const dz = b.lz - a.lz;

  const axes = [
    [ca, -sa],
    [sa, ca],
    [cb, -sb],
    [sb, cb],
  ];
  for (let i = 0; i < 4; i++) {
    const ax = axes[i][0];
    const az = axes[i][1];
    const dist = Math.abs(dx * ax + dz * az);
    const rA = Math.abs(ca * ax - sa * az) * ahw + Math.abs(sa * ax + ca * az) * ahd;
    const rB = Math.abs(cb * ax - sb * az) * bhw + Math.abs(sb * ax + cb * az) * bhd;
    if (dist >= rA + rB) return false;
  }
  return true;
}

export function getShipIslandSDF(lx, lz) {
  return signedDistPolygonLocal(lx, lz, ISLAND_POLYGON_LOCAL);
}

export function isInsideIslandLocal(lx, lz, pad = 0) {
  return getShipIslandSDF(lx, lz) <= pad;
}

export function isInsideMainWallLocal(lx, lz, pad = 0) {
  return pointInPolygonLocal(lx, lz, WALL_POLYGON_LOCAL, pad);
}

export function isInsideCathedralPromontoryLocal(lx, lz, pad = 0) {
  return pointInPolygonLocal(lx, lz, CATHEDRAL_PROMONTORY_LOCAL, pad);
}

export function isInsideStatuePlazaLocal(lx, lz, pad = 0) {
  return Math.hypot(lx - STATUE_PLAZA_LOCAL.lx, lz - STATUE_PLAZA_LOCAL.lz) <= STATUE_PLAZA_LOCAL.r + pad;
}

export function isOnSandyBeachLocal(lx, lz) {
  return lx >= BEACH_LOCAL.xMin && lx <= BEACH_LOCAL.xMax && lz >= BEACH_LOCAL.zMin && lz <= BEACH_LOCAL.zMax;
}

export function getCityTierHeightLocal(lx, lz) {
  if (isInsideCathedralPromontoryLocal(lx, lz, 2.0)) return cathedralY;
  if (Math.hypot(lx - STATUE_PLAZA_LOCAL.lx, lz - STATUE_PLAZA_LOCAL.lz) <= STATUE_PLAZA_LOCAL.r + 1.5) return tier3Y;
  if (pointInPolygonLocal(lx, lz, TIER2_POLYGON_LOCAL, 0)) return tier2Y;
  return tier1Y;
}

export function getTierYByName(tier) {
  if (tier === 'cathedral') return cathedralY;
  if (tier === 'tier3') return tier3Y;
  if (tier === 'tier2') return tier2Y;
  return tier1Y;
}

// =========================================================================
// DETERMINISTIC BUILDING LOTS[] & ROW-ALIGNED HOUSE PLACEMENT (ZERO RANDOM!)
// Covers all 4 quadrants of Tier 1 + both wings of Tier 2 -> ~92-104 houses
// =========================================================================
export const BUILDING_LOTS = [
  // --- TIER 1: SE/SW & E/W main boulevard frontages ---
  { id: 't1_blvd_w1', tier: 'tier1', x0: -18, z0: 158, x1: -18, z1: 118, facing: [1, 0], depthOffset: 0 },
  { id: 't1_blvd_e1', tier: 'tier1', x0: 18, z0: 158, x1: 18, z1: 118, facing: [-1, 0], depthOffset: 0 },
  { id: 't1_blvd_w2', tier: 'tier1', x0: -18, z0: 96, x1: -18, z1: 60, facing: [1, 0], depthOffset: 0 },
  { id: 't1_blvd_e2', tier: 'tier1', x0: 18, z0: 96, x1: 18, z1: 60, facing: [-1, 0], depthOffset: 0 },

  // --- TIER 1: South-West quarter (around Blacksmith & south wall) ---
  { id: 't1_sw_row1', tier: 'tier1', x0: -40, z0: 156, x1: -98, z1: 156, facing: [0, -1], depthOffset: 0 },
  { id: 't1_sw_row3', tier: 'tier1', x0: -78, z0: 120, x1: -136, z1: 120, facing: [0, -1], depthOffset: 0 },
  { id: 't1_sw_row4', tier: 'tier1', x0: -38, z0: 96, x1: -138, z1: 96, facing: [0, -1], depthOffset: 0 },
  { id: 't1_sw_row6', tier: 'tier1', x0: -38, z0: 62, x1: -138, z1: 62, facing: [0, -1], depthOffset: 0 },

  // --- TIER 1: North-West quarter (west of Fountain & Park SW) ---
  { id: 't1_nw_row1', tier: 'tier1', x0: -82, z0: 36, x1: -140, z1: 36, facing: [0, 1], depthOffset: 0 },
  { id: 't1_nw_row3', tier: 'tier1', x0: -82, z0: 2, x1: -140, z1: 2, facing: [0, 1], depthOffset: 0 },
  { id: 't1_nw_row4', tier: 'tier1', x0: -98, z0: -20, x1: -154, z1: -20, facing: [0, 1], depthOffset: 0 },

  // --- TIER 1: South-East quarter (dense sunlit Mondstadt roofs) ---
  { id: 't1_se_row1', tier: 'tier1', x0: 40, z0: 156, x1: 108, z1: 156, facing: [0, -1], depthOffset: 0 },
  { id: 't1_se_row3', tier: 'tier1', x0: 38, z0: 122, x1: 140, z1: 122, facing: [0, -1], depthOffset: 0 },
  { id: 't1_se_row4', tier: 'tier1', x0: 38, z0: 96, x1: 138, z1: 96, facing: [0, -1], depthOffset: 0 },
  { id: 't1_se_row6', tier: 'tier1', x0: 38, z0: 62, x1: 138, z1: 62, facing: [0, -1], depthOffset: 0 },

  // --- TIER 1: North-East quarter (around Tavern & NE beach wall) ---
  { id: 't1_ne_row1', tier: 'tier1', x0: 38, z0: 36, x1: 142, z1: 36, facing: [0, 1], depthOffset: 0 },
  { id: 't1_ne_row3', tier: 'tier1', x0: 38, z0: 2, x1: 144, z1: 2, facing: [0, 1], depthOffset: 0 },
  { id: 't1_ne_row4', tier: 'tier1', x0: 100, z0: -20, x1: 156, z1: -20, facing: [0, 1], depthOffset: 0 },

  // --- TIER 2: West residential blocks (south & north of avenue, clear of HQ & 2 windmills!) ---
  { id: 't2_w_south', tier: 'tier2', x0: -20, z0: -40, x1: -66, z1: -40, facing: [0, -1], depthOffset: 0 },
  { id: 't2_w_mid', tier: 'tier2', x0: -18, z0: -68, x1: -36, z1: -68, facing: [0, 1], depthOffset: 0 },
  { id: 't2_w_mid2', tier: 'tier2', x0: -18, z0: -86, x1: -36, z1: -86, facing: [0, 1], depthOffset: 0 },
  { id: 't2_w_north', tier: 'tier2', x0: -18, z0: -102, x1: -62, z1: -102, facing: [0, 1], depthOffset: 0 },
  { id: 't2_w_far', tier: 'tier2', x0: -84, z0: -124, x1: -116, z1: -124, facing: [0, 1], depthOffset: 0 },

  // --- TIER 2: East residential blocks (framing Park Tier 2 Plaza, East Park & NE Windmill!) ---
  { id: 't2_e_south1', tier: 'tier2', x0: 46, z0: -40, x1: 154, z1: -40, facing: [0, -1], depthOffset: 0 },
  { id: 't2_e_ave_n', tier: 'tier2', x0: 18, z0: -64, x1: 154, z1: -64, facing: [0, 1], depthOffset: 0 },
  { id: 't2_e_mid', tier: 'tier2', x0: 18, z0: -80, x1: 24, z1: -80, facing: [0, 1], depthOffset: 0 },
  { id: 't2_e_mid2', tier: 'tier2', x0: 66, z0: -72, x1: 90, z1: -72, facing: [0, 1], depthOffset: 0 },
  { id: 't2_e_north1', tier: 'tier2', x0: 18, z0: -102, x1: 146, z1: -102, facing: [0, 1], depthOffset: 0 },
  { id: 't2_e_north2', tier: 'tier2', x0: 68, z0: -118, x1: 132, z1: -118, facing: [0, 1], depthOffset: 0 },
  { id: 't2_e_edge', tier: 'tier2', x0: 138, z0: -82, x1: 146, z1: -82, facing: [-1, 0], depthOffset: 0 },
];

// Deterministic template footprint sizes (in world meters)
export const HOUSE_TEMPLATE_SIZES = {
  A: { w: 9.0, d: 7.4 },
  B: { w: 11.4, d: 8.6 },
  C: { w: 9.8, d: 8.6 },
  D: { w: 12.2, d: 9.6 },
  E: { w: 18.0, d: 14.5 },
  F: { w: 19.0, d: 15.5 },
  FLOWER: { w: 12.8, d: 10.6 },
};

export function seededHash(i) {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

const ROOF_PATTERN = [
  'terracotta', 'terracotta', 'terracotta', 'teal',
  'terracotta', 'terracotta', 'woodBrown', 'terracotta',
  'teal', 'terracotta', 'terracotta', 'teal',
  'terracotta', 'woodBrown', 'terracotta', 'terracotta',
  'terracotta', 'teal', 'terracotta', 'woodBrown',
  'terracotta', 'terracotta', 'teal',
]; // ~65% terracotta, ~22% teal, ~13% woodBrown

export function isBoxClearOfObstacles(box, placed, { pad = 0.7, windmillClearR = 20.5 } = {}) {
  const { lx, lz, w, d } = box;
  const maxR = Math.hypot(w, d) * 0.5;

  // Must remain strictly inside main fortress walls
  if (!isInsideMainWallLocal(lx, lz, -(maxR * 0.72 + 7.2))) return false;
  // Fountain Plaza open
  if (Math.hypot(lx - FOUNTAIN_LOCAL.lx, lz - FOUNTAIN_LOCAL.lz) < FOUNTAIN_LOCAL.r + maxR * 0.68 + 1.0) return false;
  // Statue Plaza & crescent green ring open
  if (Math.hypot(lx - STATUE_PLAZA_LOCAL.lx, lz - STATUE_PLAZA_LOCAL.lz) < STATUE_PLAZA_LOCAL.crescentOuterR + maxR * 0.55) return false;
  // Knights HQ courtyard & U-shaped complex clear
  const hqBox = { lx: KNIGHTS_HQ_LOCAL.lx, lz: KNIGHTS_HQ_LOCAL.lz + 2, w: 68, d: 52, rot: KNIGHTS_HQ_LOCAL.rotY };
  if (obbOverlap2D(box, hqBox, 1.5)) return false;
  // Waypoint crystal clear
  if (Math.hypot(lx - WAYPOINT_LOCAL.lx, lz - WAYPOINT_LOCAL.lz) < 8.0 + maxR * 0.5) return false;
  // Gate interior tunnel throat clear
  if (lz > GATE_LOCAL.lz - 24 && Math.abs(lx) < 22) return false;

  // Keep Tier 2 retaining wall ledge clean (lz = -32)
  if (Math.abs(lz - TIER2_RETAINING_Z) < d * 0.5 + 1.8) return false;

  // All 3 windmills strictly clear (>= 20.5m)
  for (const wm of WINDMILLS) {
    if (Math.hypot(lx - wm.lx, lz - wm.lz) < Math.max(windmillClearR, wm.clearR) + maxR * 0.35) return false;
  }

  // All roads & alleys strictly clear
  for (const r of ROADS) {
    const minDist = r.width * 0.5 + maxR * 0.54 + 0.5;
    if (distToPolylineLocal(lx, lz, r.pts) < minDist) return false;
  }

  // All 4 framed parks strictly clear
  for (const p of PARKS) {
    if (obbOverlap2D(box, { lx: p.lx, lz: p.lz, w: p.w, d: p.d, rot: p.rotY }, 1.2)) return false;
  }

  // All 6 staircases strictly clear
  for (const st of STAIRS) {
    const zMid = (st.zBottom + st.zTop) * 0.5;
    const zLen = Math.abs(st.zBottom - st.zTop) + 5.0;
    if (obbOverlap2D(box, { lx: st.lx, lz: zMid, w: st.width + 2.0, d: zLen, rot: st.rotY || 0 }, 0.6)) return false;
  }

  // Exact 2D OBB non-overlap against already placed buildings
  for (let i = 0; i < placed.length; i++) {
    if (obbOverlap2D(box, placed[i], pad)) return false;
  }
  return true;
}

/**
 * Deterministic row-aligned lot placer (ZERO Math.random()).
 */
export function placeRowAlongLot(lot, templateList, placed, startIdx = 0) {
  const dx = lot.x1 - lot.x0;
  const dz = lot.z1 - lot.z0;
  const segLen = Math.hypot(dx, dz);
  if (segLen < 4.0) return [];
  const dirX = dx / segLen;
  const dirZ = dz / segLen;
  const fx = lot.facing[0];
  const fz = lot.facing[1];
  const frontRot = Math.atan2(fx, fz); // local +Z front faces (fx, fz)

  const added = [];
  let cursor = 0;
  let k = 0;
  while (cursor <= segLen + 0.01 && k < 24) {
    const tmpl = templateList[(startIdx + k) % templateList.length];
    const base = HOUSE_TEMPLATE_SIZES[tmpl.type] || HOUSE_TEMPLATE_SIZES.A;
    const scale = tmpl.scale || 1.05;
    const w = base.w * scale;
    const d = base.d * scale;
    const h1 = seededHash(startIdx * 17 + k * 31 + 3);
    const h2 = seededHash(startIdx * 23 + k * 47 + 11);
    const h3 = seededHash(startIdx * 29 + k * 53 + 19);
    // Subtle facade setback 0.6–2.0m backward from street edge to break straight barracks lines
    const setback = 0.6 + h1 * 1.4;
    const px = lot.x0 + dirX * cursor - fx * setback;
    const pz = lot.z0 + dirZ * cursor - fz * setback;
    const scaleJitter = 0.96 + h2 * 0.14;
    const effScale = scale * scaleJitter;
    const effW = base.w * effScale;
    const effD = base.d * effScale;

    const roofRoll = h3;
    const roofPicked = tmpl.roof || (roofRoll < 0.65 ? 'terracotta' : roofRoll < 0.87 ? 'teal' : 'woodBrown');
    const wingRoofPicked = tmpl.wingRoof || ROOF_PATTERN[(startIdx + k + 3) % ROOF_PATTERN.length];

    const candidate = {
      lx: Number(px.toFixed(2)),
      lz: Number(pz.toFixed(2)),
      w: effW,
      d: effD,
      tier: lot.tier,
      rot: Number((frontRot + (h1 - 0.5) * 0.06).toFixed(3)),
      facingX: fx,
      facingZ: fz,
      type: tmpl.type,
      roof: roofPicked,
      wingRoof: wingRoofPicked,
      accentRoof: 'terracotta',
      scale: Number(effScale.toFixed(2)),
      ivy: h2 < 0.35,
      smoke: (startIdx + k) % 11 === 0,
      lotId: lot.id,
    };

    if (isBoxClearOfObstacles(candidate, placed, { pad: 0.55 })) {
      placed.push(candidate);
      added.push(candidate);
      cursor += effW + (lot.tier === 'tier1' ? 5.6 + h3 * 2.2 : 1.4 + h3 * 0.9);
    } else {
      cursor += 4.2;
    }
    k++;
  }
  return added;
}

function buildCityBuildings() {
  const placed = [];

  // Handcrafted hero landmarks strictly matching LANDMARKS[]
  const heroes = [
    { lx: -52, lz: 132, w: 18.0, d: 14.5, tier: 'tier1', rot: Math.PI, facingX: 0, facingZ: -1, type: 'E', scale: 1.15, id: 'forge', roof: 'woodBrown' },
    { lx: 106, lz: 76, w: 19.0, d: 15.5, tier: 'tier1', rot: -Math.PI * 0.5, facingX: -1, facingZ: 0, type: 'F', scale: 1.15, id: 'tavern', roof: 'terracotta' },
    { lx: 30, lz: -40, w: 12.8, d: 10.6, tier: 'tier2', rot: 0, facingX: 0, facingZ: 1, type: 'FLOWER', scale: 1.08, id: 'flower', roof: 'teal' },
  ];
  for (const h of heroes) placed.push(h);

  const tier1Templates = [
    { type: 'A', scale: 1.08 },
    { type: 'B', scale: 1.04 },
    { type: 'A', scale: 1.12 },
    { type: 'C', scale: 1.02 },
    { type: 'B', scale: 1.00 },
    { type: 'A', scale: 1.06 },
  ];
  const tier2Templates = [
    { type: 'A', scale: 1.06 },
    { type: 'B', scale: 1.00 },
    { type: 'D', scale: 0.94 },
    { type: 'C', scale: 1.02 },
    { type: 'A', scale: 1.04 },
  ];

  let idx = 0;
  for (const lot of BUILDING_LOTS) {
    const added = placeRowAlongLot(lot, lot.tier === 'tier2' ? tier2Templates : tier1Templates, placed, idx);
    idx += added.length + 1;
  }

  // Deterministic secondary infill pass along calm inner courtyard rows (ZERO overlap, ZERO random!)
  // Guarantees dense >= 92-104 cozy Mondstadt silhouette matching reference map!
  const infillSteps = [
    { tier: 'tier1', xMin: -148, xMax: 148, zMin: -22, zMax: 168 },
    { tier: 'tier2', xMin: -140, xMax: 148, zMin: -132, zMax: -38 },
  ];
  for (const zone of infillSteps) {
    for (let lz = zone.zMin; lz <= zone.zMax; lz += 11.2) {
      for (let lx = zone.xMin; lx <= zone.xMax; lx += 11.4) {
        if (placed.length >= 104) break;
        const actualTier = pointInPolygonLocal(lx, lz, TIER2_POLYGON_LOCAL, 0) ? 'tier2' : 'tier1';
        if (actualTier !== zone.tier) continue;
        const tmpl = (Math.abs(Math.round(lx + lz)) % 5 === 0) ? 'C' : 'A';
        const base = HOUSE_TEMPLATE_SIZES[tmpl];
        const scale = 0.98;
        const rot = Math.abs(lx) < 28 ? (lx < 0 ? Math.PI * 0.5 : -Math.PI * 0.5) : (lz < -32 ? 0 : Math.PI);
        const hi = seededHash(placed.length * 19 + Math.round(lx) * 7 + Math.round(lz) * 13);
        const hr = seededHash(placed.length * 37 + Math.round(lx) * 11);
        const roofChoice = hr < 0.65 ? 'terracotta' : hr < 0.87 ? 'teal' : 'woodBrown';
        const cand = {
          lx: Number((lx + (hi - 0.5) * 1.4).toFixed(1)),
          lz: Number((lz + (hr - 0.5) * 1.4).toFixed(1)),
          w: base.w * scale,
          d: base.d * scale,
          tier: zone.tier,
          rot: Number((rot + (hi - 0.5) * 0.06).toFixed(2)),
          facingX: Math.sin(rot),
          facingZ: Math.cos(rot),
          type: tmpl,
          roof: roofChoice,
          wingRoof: ROOF_PATTERN[(placed.length + 2) % ROOF_PATTERN.length],
          accentRoof: 'terracotta',
          scale: Number((scale * (0.95 + hi * 0.14)).toFixed(2)),
          ivy: hi < 0.35,
          smoke: placed.length % 12 === 0,
          lotId: 'infill',
        };
        if (isBoxClearOfObstacles(cand, placed, { pad: 0.45 })) {
          placed.push(cand);
        }
      }
    }
  }

  // Cap smoke chimneys to 10 evenly distributed roofs
  let smokeCount = 0;
  for (const b of placed) {
    if (b.type === 'E') {
      b.smoke = true;
      smokeCount++;
    } else if (b.smoke && smokeCount < 10) {
      smokeCount++;
    } else {
      b.smoke = false;
    }
  }

  return placed;
}

export const BUILDINGS_LOCAL = buildCityBuildings();

// =========================================================================
// MARKET STALLS, COOKING STALL, ALCHEMY STALL & QUEST BOARD (16 rich stalls)
// =========================================================================
export const MARKET_STALLS_LOCAL = [
  { lx: 25, lz: 18, rot: -2.25, colorIdx: 2, kind: 'food', id: 'food_stall' },
  { lx: -25, lz: 18, rot: 2.25, colorIdx: 1, kind: 'alchemy', id: 'alchemy_stall' },
  { lx: -18, lz: 32, rot: 2.75, colorIdx: 3, kind: 'quest', id: 'quest_board' },
  // Ring framing Fountain Square & main boulevard apron
  { lx: 25, lz: 2, rot: -1.57, colorIdx: 0, kind: 'market' },
  { lx: 22, lz: -13, rot: -0.95, colorIdx: 3, kind: 'market' },
  { lx: -25, lz: 2, rot: 1.57, colorIdx: 0, kind: 'market' },
  { lx: -22, lz: -13, rot: 0.95, colorIdx: 2, kind: 'market' },
  { lx: 11, lz: 32, rot: -2.8, colorIdx: 1, kind: 'market' },
  { lx: 12, lz: 64, rot: -1.57, colorIdx: 0, kind: 'market' },
  { lx: -12, lz: 64, rot: 1.57, colorIdx: 3, kind: 'market' },
  { lx: 12, lz: 82, rot: -1.57, colorIdx: 2, kind: 'market' },
  { lx: -12, lz: 82, rot: 1.57, colorIdx: 1, kind: 'market' },
  { lx: 12, lz: 124, rot: -1.57, colorIdx: 0, kind: 'market' },
  { lx: -12, lz: 124, rot: 1.57, colorIdx: 3, kind: 'market' },
  { lx: 12, lz: 144, rot: -1.57, colorIdx: 2, kind: 'market' },
  { lx: -12, lz: 144, rot: 1.57, colorIdx: 0, kind: 'market' },
];

// =========================================================================
// DETERMINISTIC TREES[] — STRICTLY INSIDE A PARK/LAWN OR A 3.2x3.2 PLANTER!
// Zero trees sitting directly on bare stone pavement!
// =========================================================================
function buildCityTrees() {
  const trees = [];

  // 1. Asymmetric, multi-species trees inside the 4 framed architectural parks (clear of cross-walks & fountain!)
  for (const p of PARKS) {
    let layout = [];
    if (p.feature === 'fountain') {
      // Central park around mini fountain: 2 broad mossy oaks + 1 golden amber offset + 1 soft white-blossom + 1 blossom accent
      layout = [
        [-p.w * 0.34, -p.d * 0.28, 1.28, 'oak', 0.35],
        [p.w * 0.31, -p.d * 0.24, 1.08, 'autumnGold', 2.15],
        [-p.w * 0.28, p.d * 0.30, 0.94, 'whiteBlossom', 4.10],
        [p.w * 0.36, p.d * 0.28, 1.22, 'oak', 1.42],
        [-p.w * 0.42, p.d * 0.08, 0.78, 'blossom', 5.10],
      ];
    } else if (p.feature === 'planter') {
      layout = [
        [-p.w * 0.33, -p.d * 0.26, 1.26, 'oak', 0.85],
        [p.w * 0.32, -p.d * 0.29, 1.12, 'jacaranda', 2.60],
        [-p.w * 0.30, p.d * 0.31, 0.96, 'autumnGold', 4.35],
        [p.w * 0.35, p.d * 0.25, 1.18, 'whiteBlossom', 1.75],
      ];
    } else {
      layout = [
        [-p.w * 0.35, -p.d * 0.29, 1.18, 'oak', 0.60],
        [p.w * 0.33, -p.d * 0.26, 1.02, 'blossom', 2.40],
        [-p.w * 0.33, p.d * 0.28, 0.94, 'whiteBlossom', 4.05],
        [p.w * 0.36, p.d * 0.31, 1.24, 'autumnGold', 5.20],
      ];
    }
    layout.forEach(([ox, oz, s, species, rot]) => {
      if (p.feature === 'pergola' && Math.hypot(ox, oz) < 6.5) return;
      trees.push({
        lx: Number((p.lx + ox).toFixed(1)),
        lz: Number((p.lz + oz).toFixed(1)),
        tier: p.tier,
        y: p.y,
        scale: s,
        rot: Number(rot.toFixed(2)),
        species,
        inPark: true,
        needsPlanter: false,
      });
    });
  }

  // 2. Varied trees on crescent green lawn encircling Statue Plaza drum
  const crescentAngles = [0.68, 1.15, 1.72, 2.38, -0.68, -1.15, -1.72, -2.38];
  const crescentSpecies = ['oak', 'autumnGold', 'oak', 'whiteBlossom', 'oak', 'blossom', 'oak', 'jacaranda'];
  crescentAngles.forEach((a, idx) => {
    trees.push({
      lx: Number((STATUE_PLAZA_LOCAL.lx + Math.sin(a) * (STATUE_PLAZA_LOCAL.r + 9.5)).toFixed(1)),
      lz: Number((STATUE_PLAZA_LOCAL.lz + Math.cos(a) * (STATUE_PLAZA_LOCAL.r + 9.5)).toFixed(1)),
      tier: 'tier2',
      y: tier2Y,
      scale: 1.18 + (idx % 3) * 0.12,
      rot: Number((idx * 1.13).toFixed(2)),
      species: crescentSpecies[idx % crescentSpecies.length],
      inPark: true,
      needsPlanter: false,
    });
  });

  // 3. Trees along both lush grass strips flanking Cathedral promontory
  for (const side of [-1, 1]) {
    [-254, -284, -314, -344, -360].forEach((pz, idx) => {
      trees.push({
        lx: side * 39,
        lz: pz,
        tier: 'cathedral',
        y: cathedralY,
        scale: 1.18 + (idx % 2) * 0.14,
        rot: Number(((idx + (side > 0 ? 2 : 0)) * 1.1).toFixed(2)),
        species: idx % 3 === 1 ? 'whiteBlossom' : idx === 4 ? 'autumnGold' : 'oak',
        inPark: true,
        needsPlanter: false,
      });
    });
  }

  // 4. Boulevard & Plaza street trees — ALWAYS paired with 3.2x3.2x0.48m stone planter boxes!
  const streetPlanters = [
    // Main SE Gate -> Fountain boulevard
    [-9.8, 168, 'tier1', 'oak'], [9.8, 168, 'tier1', 'oak'],
    [-9.8, 138, 'tier1', 'autumnGold'], [9.8, 138, 'tier1', 'oak'],
    [-9.8, 96, 'tier1', 'oak'], [9.8, 96, 'tier1', 'whiteBlossom'],
    [-9.8, 58, 'tier1', 'whiteBlossom'], [9.8, 58, 'tier1', 'oak'],
    [-22, 42, 'tier1', 'oak'], [22, 42, 'tier1', 'autumnGold'],
    // Fountain corner planters
    [-21, -22, 'tier1', 'blossom'], [21, -22, 'tier1', 'oak'],
    // Tier 2 central grand axis & avenue
    [-10.2, -46, 'tier2', 'oak'], [10.2, -46, 'tier2', 'whiteBlossom'],
    [-10.2, -88, 'tier2', 'autumnGold'], [10.2, -88, 'tier2', 'oak'],
    [-40, -60, 'tier2', 'oak'], [40, -60, 'tier2', 'blossom'],
    [72, -60, 'tier2', 'whiteBlossom'], [114, -60, 'tier2', 'oak'],
  ];
  streetPlanters.forEach(([lx, lz, tier, species], idx) => {
    trees.push({
      lx,
      lz,
      tier,
      y: getTierYByName(tier),
      scale: 0.96 + (idx % 3) * 0.10,
      rot: Number((idx * 1.18).toFixed(2)),
      species,
      inPark: false,
      needsPlanter: true,
    });
  });

  return trees;
}

export const TREES_LOCAL = buildCityTrees();

export function getCityGroundClassLocal(lx, lz) {
  if (isOnSandyBeachLocal(lx, lz) && !isInsideMainWallLocal(lx, lz, 0)) return 'beach';
  for (let i = 0; i < ROADS.length; i++) {
    const r = ROADS[i];
    if (distToPolylineLocal(lx, lz, r.pts) <= r.width * 0.5) return 'road';
  }
  for (let i = 0; i < PARKS.length; i++) {
    const p = PARKS[i];
    if (Math.abs(lx - p.lx) <= p.w * 0.5 && Math.abs(lz - p.lz) <= p.d * 0.5) return 'lawn';
  }
  const dStat = Math.hypot(lx - STATUE_PLAZA_LOCAL.lx, lz - STATUE_PLAZA_LOCAL.lz);
  if (dStat > STATUE_PLAZA_LOCAL.r && dStat <= STATUE_PLAZA_LOCAL.crescentOuterR) return 'lawn';
  if (isInsideMainWallLocal(lx, lz, 0) || isInsideCathedralPromontoryLocal(lx, lz, 0)) return 'sidewalk';
  if (isInsideIslandLocal(lx, lz, 0)) return 'lawn';
  return 'water';
}

export function getCityWorldIcons() {
  return [
    { id: 'cathedral', kind: 'cathedral', label: 'Đại Giáo Đường', ...cityLocalToWorld(CATHEDRAL_LOCAL.lx, CATHEDRAL_LOCAL.lz) },
    { id: 'statue', kind: 'statue', label: 'Tượng Phong Thần', ...cityLocalToWorld(STATUE_PLAZA_LOCAL.lx, STATUE_PLAZA_LOCAL.lz) },
    { id: 'hq', kind: 'hq', label: 'Trụ sở Hiệp sĩ', ...cityLocalToWorld(KNIGHTS_HQ_LOCAL.lx, KNIGHTS_HQ_LOCAL.lz) },
    { id: 'waypoint', kind: 'waypoint', label: 'Điểm Dịch Chuyển', ...cityLocalToWorld(WAYPOINT_LOCAL.lx, WAYPOINT_LOCAL.lz) },
    { id: 'fountain', kind: 'fountain', label: 'Đài Phun Nước', ...cityLocalToWorld(FOUNTAIN_LOCAL.lx, FOUNTAIN_LOCAL.lz) },
    { id: 'forge', kind: 'forge', label: 'Xưởng Rèn', ...cityLocalToWorld(-52, 132) },
    { id: 'tavern', kind: 'tavern', label: 'Quán Rượu', ...cityLocalToWorld(106, 76) },
    { id: 'food', kind: 'food', label: 'Quán Ăn', ...cityLocalToWorld(25, 18) },
    { id: 'alchemy', kind: 'alchemy', label: 'Giả Kim', ...cityLocalToWorld(-25, 18) },
    { id: 'quest', kind: 'quest', label: 'Bảng Nhiệm Vụ', ...cityLocalToWorld(-18, 32) },
    { id: 'gate', kind: 'gate', label: 'Cổng Chính', ...cityLocalToWorld(GATE_LOCAL.lx, GATE_LOCAL.lz) },
  ];
}

export function getCityBoundingRadius() {
  return 470;
}

export const CITY_CROSSROADS_WORLD = cityLocalToWorld(CROSSROADS_LOCAL.lx, CROSSROADS_LOCAL.lz);
export const CITY_GATE_WORLD = cityLocalToWorld(GATE_LOCAL.lx, GATE_LOCAL.lz);
export const CITY_CATHEDRAL_WORLD = cityLocalToWorld(CATHEDRAL_LOCAL.lx, CATHEDRAL_LOCAL.lz);
export const CITY_BRIDGE_START_WORLD = cityLocalToWorld(BRIDGE_LOCAL.lx, BRIDGE_LOCAL.zStart);
export const CITY_BRIDGE_END_WORLD = cityLocalToWorld(BRIDGE_LOCAL.lx, BRIDGE_LOCAL.zEnd);
export const CITY_BRIDGE_CENTER_WORLD = cityLocalToWorld(BRIDGE_LOCAL.lx, (BRIDGE_LOCAL.zStart + BRIDGE_LOCAL.zEnd) * 0.5);
export const CITY_BEACH_CENTER_WORLD = cityLocalToWorld(
  (BEACH_LOCAL.xMin + BEACH_LOCAL.xMax) * 0.5,
  (BEACH_LOCAL.zMin + BEACH_LOCAL.zMax) * 0.5
);
export const CITY_FOUNTAIN_WORLD = cityLocalToWorld(FOUNTAIN_LOCAL.lx, FOUNTAIN_LOCAL.lz);
export const CITY_STATUE_WORLD = cityLocalToWorld(STATUE_PLAZA_LOCAL.lx, STATUE_PLAZA_LOCAL.lz);
export const CITY_HQ_WORLD = cityLocalToWorld(KNIGHTS_HQ_LOCAL.lx, KNIGHTS_HQ_LOCAL.lz);
export const CITY_WAYPOINT_WORLD = cityLocalToWorld(WAYPOINT_LOCAL.lx, WAYPOINT_LOCAL.lz);
export const CITY_WALL_WORLD_VERTICES = WALL_POLYGON_LOCAL.map((v) => ({
  ...cityLocalToWorld(v.lx, v.lz),
  lx: v.lx,
  lz: v.lz,
}));
export const ISLAND_WORLD_POLYGON = ISLAND_POLYGON_LOCAL.map((v) => cityLocalToWorld(v.lx, v.lz));
export const CATHEDRAL_PROMONTORY_WORLD = CATHEDRAL_PROMONTORY_LOCAL.map((v) => cityLocalToWorld(v.lx, v.lz));
export const WALL_EAST_WORLD = WALL_EAST_CHAIN_LOCAL.map((v) => cityLocalToWorld(v.lx, v.lz));
export const WALL_WEST_WORLD = WALL_WEST_CHAIN_LOCAL.map((v) => cityLocalToWorld(v.lx, v.lz));
export const TIER2_WORLD_POLYGON = TIER2_POLYGON_LOCAL.map((v) => cityLocalToWorld(v.lx, v.lz));
export const smoothstepLocal = smoothstep;
