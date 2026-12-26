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
export const PLAZA_CENTER = FOUNTAIN_LOCAL;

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
// ORGANIC MEDIEVAL MONDSTADT CLUSTER MASTERPLAN (TRUE MONUMENTAL SCALE!)
// Houses scaled 1.85x-2.15x vs old shrunken toy size:
//   - Outer Gate curtain wall topY = 19.5m (north crown = 28.0m)
//   - mod_cottage ridge: 0.55x-0.68x wall (~10.8-13.2m)
//   - mod_jetty / mod_workshop / mod_balcony ridge: 0.75x-0.92x wall (~14.7-17.9m)
// Internal cluster spacing expanded 1.75x-1.90x to eliminate crushing!
// =========================================================================
export const OUTER_WALL_GATE_HEIGHT = 19.5;
export const OUTER_WALL_NORTH_HEIGHT = 28.0;

// Exact pre-scale dimensions matching 5 mega-compound archetypes in src/kitHouseBuilder.js
export const ARCH_RAW_SPECS = {
  estate_skybridge: { footW: 16.4, footD: 11.2, roofH: 14.2, subFacades: 3 },
  guild_l_wing: { footW: 12.6, footD: 10.8, roofH: 14.6, subFacades: 3 },
  inn_u_court: { footW: 14.2, footD: 11.6, roofH: 13.4, subFacades: 3 },
  keep_watchtower: { footW: 12.2, footD: 9.8, roofH: 18.6, subFacades: 2 },
  townhouse_row_stepped: { footW: 14.6, footD: 9.2, roofH: 13.8, subFacades: 3 },
};

export const HOUSE_TEMPLATE_SIZES = {
  A: { w: 14.6, d: 9.2 },   // townhouse_row_stepped
  B: { w: 12.6, d: 10.8 },  // guild_l_wing
  C: { w: 14.2, d: 11.6 },  // inn_u_court
  D: { w: 16.4, d: 11.2 },  // estate_skybridge
  E: { w: 12.2, d: 9.8 },   // keep_watchtower / Forge
  F: { w: 14.2, d: 11.6 },  // inn_u_court / Tavern
  FLOWER: { w: 12.6, d: 10.8 }, // guild_l_wing / Flower shop
};

// Muted Ghibli/Mondstadt roof palette (~78% crimson-brick terracotta, ~22% noble slate blue)
export const TERRACOTTA_ROOF_HEXES = ['#8f382e', '#9c4033', '#7d3129', '#873a30'];
export const NOBLE_ROOF_HEXES = ['#3a5266', '#3f596e', '#4a6780'];
export const DARK_WOOD_ROOF_HEX = '#573b26';

// Rear terrace slabs removed (flat paved Tier 2 districts keep compounds cleanly grounded!)
const RAW_TERRACE_PLATFORMS_LOCAL = [];

export function seededHash(i) {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

const DEG2RAD = Math.PI / 180;

function pickTerracottaHex(seedIdx) {
  return TERRACOTTA_ROOF_HEXES[Math.abs(Math.floor(seedIdx)) % TERRACOTTA_ROOF_HEXES.length];
}

export function inferCityArchId(type, _w, idx) {
  if (type === 'E') return 'keep_watchtower';
  if (type === 'F') return 'inn_u_court';
  if (type === 'FLOWER') return 'guild_l_wing';
  if (type === 'D') return 'estate_skybridge';
  if (type === 'C') return 'inn_u_court';
  if (type === 'B') return 'guild_l_wing';
  const cycle = ['townhouse_row_stepped', 'guild_l_wing', 'estate_skybridge', 'inn_u_court', 'keep_watchtower'];
  return cycle[Math.abs(idx) % cycle.length];
}

function getBuildingCornersLocal(b, pad = 0) {
  const c = Math.cos(b.rot || 0);
  const sn = Math.sin(b.rot || 0);
  const hw = (b.w || 0) * 0.5 + pad;
  const hd = (b.d || 0) * 0.5 + pad;
  return [
    [b.lx, b.lz],
    [b.lx + hw * c + hd * sn, b.lz - hw * sn + hd * c],
    [b.lx - hw * c + hd * sn, b.lz + hw * sn + hd * c],
    [b.lx + hw * c - hd * sn, b.lz - hw * sn - hd * c],
    [b.lx - hw * c - hd * sn, b.lz + hw * sn - hd * c],
  ];
}

export function isBoxClearOfObstacles(box, placed, { pad = 1.4, windmillClearR = 24.5, wallMinDist = 11.5 } = {}) {
  const { lx, lz, w, d } = box;
  const pts = getBuildingCornersLocal(box, 0.25);

  // All corners cleanly inside fortress curtain wall with walk margin
  for (let i = 0; i < pts.length; i++) {
    if (!isInsideMainWallLocal(pts[i][0], pts[i][1], -wallMinDist)) return false;
  }
  // Central World Tree / Fountain Plaza open
  const maxCornerR = Math.hypot(w, d) * 0.44;
  if (Math.hypot(lx - FOUNTAIN_LOCAL.lx, lz - FOUNTAIN_LOCAL.lz) < FOUNTAIN_LOCAL.r + maxCornerR + 2.0) return false;
  // Statue Plaza & crescent green ring open
  if (Math.hypot(lx - STATUE_PLAZA_LOCAL.lx, lz - STATUE_PLAZA_LOCAL.lz) < STATUE_PLAZA_LOCAL.crescentOuterR + Math.min(w, d) * 0.36) return false;
  // Knights HQ courtyard clear
  const hqBox = { lx: KNIGHTS_HQ_LOCAL.lx, lz: KNIGHTS_HQ_LOCAL.lz + 2, w: 66, d: 48, rot: KNIGHTS_HQ_LOCAL.rotY };
  if (obbOverlap2D(box, hqBox, 1.2)) return false;
  // Waypoint crystal clear
  if (Math.hypot(lx - WAYPOINT_LOCAL.lx, lz - WAYPOINT_LOCAL.lz) < 8.5 + Math.min(w, d) * 0.4) return false;
  // Gate interior tunnel throat clear
  if (lz > GATE_LOCAL.lz - 26 && Math.abs(lx) < 16.5 + Math.min(w, d) * 0.45) return false;
  // Tier 2 retaining wall ledge clear (lz = -32)
  for (let i = 0; i < pts.length; i++) {
    if (Math.abs(pts[i][1] - TIER2_RETAINING_Z) < 3.2) return false;
  }
  // Keep all 3 windmills strictly clear (>= 24.5m center distance!)
  for (let i = 0; i < WINDMILLS.length; i++) {
    const wm = WINDMILLS[i];
    if (Math.hypot(lx - wm.lx, lz - wm.lz) < Math.max(windmillClearR, wm.clearR + 4.5)) return false;
  }
  // Keep MAIN cream boulevards clear (never block road_main!)
  for (let i = 0; i < ROADS.length; i++) {
    const r = ROADS[i];
    if (r.kind !== 'road_main') continue;
    for (let pi = 0; pi < pts.length; pi++) {
      if (distToPolylineLocal(pts[pi][0], pts[pi][1], r.pts) < r.width * 0.5 + 0.6) return false;
    }
  }
  // Keep all 4 parks strictly clear
  for (let i = 0; i < PARKS.length; i++) {
    const p = PARKS[i];
    if (obbOverlap2D(box, { lx: p.lx, lz: p.lz, w: p.w, d: p.d, rot: p.rotY }, 1.0)) return false;
  }
  // Keep all 6 staircases strictly clear
  for (let i = 0; i < STAIRS.length; i++) {
    const st = STAIRS[i];
    const zMid = (st.zBottom + st.zTop) * 0.5;
    const zLen = Math.abs(st.zBottom - st.zTop) + 4.8;
    if (obbOverlap2D(box, { lx: st.lx, lz: zMid, w: st.width + 2.4, d: zLen, rot: st.rotY || 0 }, 0.8)) return false;
  }
  // STRICT zero-overlap between mega-compounds!
  for (let i = 0; i < placed.length; i++) {
    if (obbOverlap2D(box, placed[i], pad)) return false;
  }
  return true;
}

const _courtyardSlots = [];
const _alleyCornerSlots = [];
const _roofClusterAnchors = [];
const _clusterMeta = [];

// Curated hero & boulevard placements facing main avenues, World Tree plaza & corners
const CURATED_COMPOUND_SLOTS = [
  // Grand Gate -> World Tree Boulevard (East & West flanks facing street: +90 / -90!)
  { archId: 'estate_skybridge', lx: -24, lz: 150, rotDeg: 90, tier: 'tier1', district: 'fountain_plaza', roof: 'terracotta', scale: 1.06, clusterId: 'boulevard_w' },
  { archId: 'estate_skybridge', lx: 24, lz: 150, rotDeg: -90, tier: 'tier1', district: 'fountain_plaza', roof: 'terracotta', scale: 1.06, clusterId: 'boulevard_e' },
  { archId: 'keep_watchtower', lx: -28, lz: 122, rotDeg: 90, tier: 'tier1', district: 'fountain_plaza', roof: 'terracotta', scale: 1.08, clusterId: 'boulevard_w' },
  { archId: 'keep_watchtower', lx: 28, lz: 122, rotDeg: -90, tier: 'tier1', district: 'fountain_plaza', roof: 'terracotta', scale: 1.08, clusterId: 'boulevard_e' },
  { archId: 'inn_u_court', lx: -26, lz: 92, rotDeg: 90, tier: 'tier1', district: 'fountain_plaza', roof: 'terracotta', scale: 1.04, clusterId: 'boulevard_w' },
  { archId: 'inn_u_court', lx: 26, lz: 92, rotDeg: -90, tier: 'tier1', district: 'fountain_plaza', roof: 'terracotta', scale: 1.04, clusterId: 'boulevard_e' },
  { archId: 'guild_l_wing', lx: -24, lz: 66, rotDeg: 90, tier: 'tier1', district: 'fountain_plaza', roof: 'terracotta', scale: 1.06, clusterId: 'boulevard_w' },
  { archId: 'guild_l_wing', lx: 24, lz: 66, rotDeg: -90, tier: 'tier1', district: 'fountain_plaza', roof: 'terracotta', scale: 1.06, clusterId: 'boulevard_e' },
  { archId: 'townhouse_row_stepped', lx: -25, lz: 38, rotDeg: 90, tier: 'tier1', district: 'fountain_plaza', roof: 'terracotta', scale: 1.04, clusterId: 'plaza_ring' },
  { archId: 'townhouse_row_stepped', lx: 25, lz: 38, rotDeg: -90, tier: 'tier1', district: 'fountain_plaza', roof: 'terracotta', scale: 1.04, clusterId: 'plaza_ring' },

  // Hero Landmarks (Forge SW, Tavern NE, Flower Shop Tier 2)
  { archId: 'keep_watchtower', lx: -52, lz: 132, rotDeg: 180, tier: 'tier1', district: 'artisan_outer', roof: 'terracotta', scale: 1.12, type: 'E', id: 'forge', isHero: true, clusterId: 'hero_forge' },
  { archId: 'inn_u_court', lx: 106, lz: 76, rotDeg: -90, tier: 'tier1', district: 'fountain_plaza', roof: 'terracotta', scale: 1.10, type: 'F', id: 'tavern', isHero: true, clusterId: 'hero_tavern' },
  { archId: 'guild_l_wing', lx: 34, lz: -50, rotDeg: 0, tier: 'tier2', district: 'noble_cathedral', roof: 'teal', scale: 1.08, type: 'FLOWER', id: 'flower', isHero: true, clusterId: 'hero_flower' },

  // Fountain / World Tree Plaza framing ring
  { archId: 'estate_skybridge', lx: 46, lz: 14, rotDeg: -90, tier: 'tier1', district: 'fountain_plaza', roof: 'terracotta', scale: 1.04, clusterId: 'plaza_ring' },
  { archId: 'estate_skybridge', lx: 48, lz: -14, rotDeg: 0, tier: 'tier1', district: 'noble_cathedral', roof: 'teal', scale: 1.02, clusterId: 'plaza_ring' },
  { archId: 'guild_l_wing', lx: -48, lz: -14, rotDeg: 0, tier: 'tier1', district: 'noble_cathedral', roof: 'teal', scale: 1.02, clusterId: 'plaza_ring' },
];

function buildCityBuildings() {
  const placed = [];
  _courtyardSlots.length = 0;
  _alleyCornerSlots.length = 0;
  _roofClusterAnchors.length = 0;
  _clusterMeta.length = 0;

  // 1. Place curated boulevard, plaza & landmark mega-compounds first
  for (let i = 0; i < CURATED_COMPOUND_SLOTS.length; i++) {
    const slot = CURATED_COMPOUND_SLOTS[i];
    const raw = ARCH_RAW_SPECS[slot.archId];
    const s = slot.scale || 1.04;
    const rot = slot.rotDeg * DEG2RAD;
    const cand = {
      lx: slot.lx,
      lz: slot.lz,
      w: Number((raw.footW * s).toFixed(2)),
      d: Number((raw.footD * s).toFixed(2)),
      tier: slot.tier,
      district: slot.district,
      clusterId: slot.clusterId,
      clusterShape: 'CURATED',
      rot,
      facingX: Math.sin(rot),
      facingZ: Math.cos(rot),
      type: slot.type || (slot.archId === 'estate_skybridge' ? 'D' : slot.archId === 'inn_u_court' ? 'C' : slot.archId === 'guild_l_wing' ? 'B' : slot.archId === 'keep_watchtower' ? 'E' : 'A'),
      id: slot.id || '',
      archId: slot.archId,
      isHero: Boolean(slot.isHero),
      isAnnex: false,
      roof: slot.roof === 'teal' ? 'teal' : 'terracotta',
      roofHex: slot.roof === 'teal' ? NOBLE_ROOF_HEXES[i % NOBLE_ROOF_HEXES.length] : pickTerracottaHex(i),
      wingRoof: slot.roof,
      accentRoof: 'terracotta',
      totalScale: s,
      scale: s,
      targetRoofH: Number((raw.roofH * s).toFixed(2)),
      heightMul: 1.0,
      offsetY: 0,
      ivy: true,
      smoke: slot.type === 'E',
      lotId: slot.clusterId,
    };
    if (isBoxClearOfObstacles(cand, placed, { pad: 0.9, wallMinDist: 10.5 })) {
      placed.push(cand);
    }
  }

  // 2. Systematic non-overlapping street-aligned compound fill across West, East, SW, SE & Tier 2 blocks
  //    Produces ~58–74 grand multi-wing compounds (~170–200 equivalent sub-facades!), ZERO overlaps!
  const TARGET_COMPOUNDS = 74;
  const zones = [
    { id: 'east_mid', xMin: 46, xMax: 146, zMin: -12, zMax: 152, stepX: 22, stepZ: 20, tier: 'tier1', district: 'fountain_plaza', roofStyle: 'terracotta' },
    { id: 'west_mid', xMin: -146, xMax: -46, zMin: -12, zMax: 154, stepX: 22, stepZ: 20, tier: 'tier1', district: 'artisan_outer', roofStyle: 'terracotta' },
    { id: 'east_t2', xMin: 48, xMax: 144, zMin: -126, zMax: -48, stepX: 22, stepZ: 20, tier: 'tier2', district: 'noble_cathedral', roofStyle: 'noble' },
    { id: 'west_t2', xMin: -136, xMax: -34, zMin: -130, zMax: -48, stepX: 22, stepZ: 20, tier: 'tier2', district: 'noble_cathedral', roofStyle: 'noble' },
    // Second finer pass catching remaining open cobblestone pockets
    { id: 'east_infill', xMin: 38, xMax: 152, zMin: 6, zMax: 162, stepX: 17, stepZ: 17, tier: 'tier1', district: 'fountain_plaza', roofStyle: 'terracotta' },
    { id: 'west_infill', xMin: -152, xMax: -38, zMin: 6, zMax: 162, stepX: 17, stepZ: 17, tier: 'tier1', district: 'artisan_outer', roofStyle: 'terracotta' },
  ];

  const archCycle = [
    'townhouse_row_stepped',
    'guild_l_wing',
    'estate_skybridge',
    'inn_u_court',
    'guild_l_wing',
    'keep_watchtower',
    'townhouse_row_stepped',
    'estate_skybridge',
  ];
  const cardinalRots = [0, 90, 180, 270];

  let seq = 0;
  for (let zi = 0; zi < zones.length && placed.length < TARGET_COMPOUNDS; zi++) {
    const z = zones[zi];
    for (let lx = z.xMin; lx <= z.xMax && placed.length < TARGET_COMPOUNDS; lx += z.stepX) {
      for (let lz = z.zMin; lz <= z.zMax && placed.length < TARGET_COMPOUNDS; lz += z.stepZ) {
        seq++;
        const h1 = seededHash(seq * 17.3 + zi * 41);
        const h2 = seededHash(seq * 29.7 + zi * 13);
        const jx = Number((lx + (h1 - 0.5) * 6.0).toFixed(2));
        const jz = Number((lz + (h2 - 0.5) * 5.0).toFixed(2));

        // Prefer compact footprint on tight infill pass
        const rawArch = zi >= 4
          ? (seq % 2 === 0 ? 'guild_l_wing' : 'keep_watchtower')
          : archCycle[seq % archCycle.length];
        const raw = ARCH_RAW_SPECS[rawArch];
        const baseScale = rawArch === 'keep_watchtower'
          ? 1.0 + h1 * 0.14
          : 0.96 + h2 * 0.14;

        // Try cardinal street-aligned rotations (0°, 90°, 180°, 270°) to maximize fit cleanly
        let accepted = null;
        const startRotIdx = seq % 4;
        for (let ri = 0; ri < 4; ri++) {
          const deg = cardinalRots[(startRotIdx + ri) % 4];
          const rot = deg * DEG2RAD;
          const isNoble = z.roofStyle === 'noble' && h1 > 0.25;
          const cand = {
            lx: jx,
            lz: jz,
            w: Number((raw.footW * baseScale).toFixed(2)),
            d: Number((raw.footD * baseScale).toFixed(2)),
            tier: z.tier,
            district: z.district,
            clusterId: z.id,
            clusterShape: 'MEGA_BLOCK',
            rot,
            facingX: Math.sin(rot),
            facingZ: Math.cos(rot),
            type: rawArch === 'estate_skybridge' ? 'D' : rawArch === 'inn_u_court' ? 'C' : rawArch === 'guild_l_wing' ? 'B' : rawArch === 'keep_watchtower' ? 'E' : 'A',
            archId: rawArch,
            isAnnex: false,
            roof: isNoble ? 'teal' : 'terracotta',
            roofHex: isNoble ? NOBLE_ROOF_HEXES[seq % NOBLE_ROOF_HEXES.length] : pickTerracottaHex(seq),
            wingRoof: isNoble ? 'teal' : 'terracotta',
            accentRoof: 'terracotta',
            totalScale: Number(baseScale.toFixed(3)),
            scale: Number(baseScale.toFixed(3)),
            targetRoofH: Number((raw.roofH * baseScale).toFixed(2)),
            heightMul: 1.0,
            offsetY: 0,
            ivy: h2 < 0.72,
            smoke: rawArch === 'inn_u_court' && seq % 3 === 0,
            lotId: z.id,
          };
          if (isBoxClearOfObstacles(cand, placed, { pad: 1.5, wallMinDist: 11.5 })) {
            accepted = cand;
            break;
          }
        }
        if (accepted) {
          placed.push(accepted);
          if (placed.length % 4 === 0) {
            _courtyardSlots.push({
              lx: Number((accepted.lx + accepted.facingX * 9.0).toFixed(1)),
              lz: Number((accepted.lz + accepted.facingZ * 9.0).toFixed(1)),
              tier: accepted.tier,
              district: accepted.district,
              clusterId: accepted.clusterId,
              radius: 5.5,
            });
          }
          _roofClusterAnchors.push({
            lx: accepted.lx,
            lz: accepted.lz,
            y: getTierYByName(accepted.tier) + accepted.targetRoofH * 0.85,
            clusterId: accepted.clusterId,
            district: accepted.district,
            rot: accepted.rot,
          });
        } else if (isInsideMainWallLocal(jx, jz, -10.0) && _alleyCornerSlots.length < 36) {
          _alleyCornerSlots.push({ lx: jx, lz: jz, tier: z.tier, district: z.district });
        }
      }
    }
  }

  for (let i = 0; i < zones.length; i++) {
    const cnt = placed.filter((b) => b.clusterId === zones[i].id).length;
    if (cnt > 0) {
      _clusterMeta.push({ id: zones[i].id, shape: 'MEGA_BLOCK', count: cnt, tier: zones[i].tier, district: zones[i].district });
    }
  }

  return placed;
}

const _rawBuildings = buildCityBuildings();
export const BUILDINGS_LOCAL = _rawBuildings;
export const TERRACE_PLATFORMS_LOCAL = [];
export const CITY_LAYOUT_FILTER_AUDIT = {
  beforeCount: _rawBuildings.length,
  removedByWallBuffer: 0,
  removedByGreenTerraceRule: 0,
  removedByRoadOrLandmark: 0,
  removedCount: 0,
  remainingCount: _rawBuildings.length,
  orphanTerraceSlabsRemoved: 0,
  guardTriggered: false,
};
export const CLUSTER_META = _clusterMeta;
export const courtyardSlots = _courtyardSlots.filter((cs) =>
  distToPolygonEdgeLocal(cs.lx, cs.lz, WALL_POLYGON_LOCAL) >= 12.0
);
export const alleyCornerSlots = _alleyCornerSlots.filter((al) =>
  distToPolygonEdgeLocal(al.lx, al.lz, WALL_POLYGON_LOCAL) >= 12.0
);
export const roofClusterAnchors = _roofClusterAnchors;

/**
 * Pure geometric audit for verifying monumental scale, wall proportions, and non-grid Mondstadt layout.
 */
export function computeLayoutAntiGridMetrics(list = BUILDINGS_LOCAL) {
  const uniqueAngles = new Set();
  const angleBins15 = new Map();
  let closePairHouses = 0;
  let terracottaCount = 0;
  let nobleOrWoodCount = 0;
  let heightSum = 0;
  let maxHouseH = 0;
  let cottageRatioSum = 0;
  let cottageCount = 0;
  let largeRatioSum = 0;
  let largeCount = 0;
  let insideWallOrRoadFail = 0;
  let footprintAreaSum = 0;

  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    const degNorm = (((a.rot * 180) / Math.PI) % 360 + 360) % 360;
    const rounded1 = Math.round(degNorm);
    const bin15 = (Math.round(degNorm / 15) * 15) % 360;
    uniqueAngles.add(rounded1);
    angleBins15.set(bin15, (angleBins15.get(bin15) || 0) + 1);

    if (a.roof === 'terracotta') terracottaCount++;
    else nobleOrWoodCount++;

    const h = Number(a.targetRoofH || 0);
    heightSum += h;
    if (h > maxHouseH) maxHouseH = h;
    const ratio = h / OUTER_WALL_GATE_HEIGHT;
    if (a.archId === 'townhouse_row_stepped') {
      cottageRatioSum += ratio;
      cottageCount++;
    } else {
      largeRatioSum += ratio;
      largeCount++;
    }
    footprintAreaSum += Number(a.w || 0) * Number(a.d || 0);

    if (!isInsideMainWallLocal(a.lx, a.lz, 0)) insideWallOrRoadFail++;
    for (let ri = 0; ri < ROADS.length; ri++) {
      const r = ROADS[ri];
      if (r.kind === 'road_main' && distToPolylineLocal(a.lx, a.lz, r.pts) < r.width * 0.42) {
        insideWallOrRoadFail++;
      }
    }

    // Estimate wall-to-wall gap to nearest neighbor
    let minGap = Infinity;
    for (let j = 0; j < list.length; j++) {
      if (i === j) continue;
      const b = list[j];
      const dist = Math.hypot(a.lx - b.lx, a.lz - b.lz);
      const avgRa = Math.max(a.w, a.d) * 0.45;
      const avgRb = Math.max(b.w, b.d) * 0.45;
      const gap = dist - (avgRa + avgRb);
      if (gap < minGap) minGap = gap;
    }
    if (minGap <= 3.0) closePairHouses++;
  }

  let maxBinCount = 0;
  let maxBinDeg = 0;
  for (const [deg, cnt] of angleBins15.entries()) {
    if (cnt > maxBinCount) {
      maxBinCount = cnt;
      maxBinDeg = deg;
    }
  }

  return {
    placedHouseCount: list.length,
    avgHouseHeightMeters: list.length > 0 ? Number((heightSum / list.length).toFixed(2)) : 0,
    maxHouseHeightMeters: Number(maxHouseH.toFixed(2)),
    outerWallHeightMeters: OUTER_WALL_GATE_HEIGHT,
    cottageWallRatioAvg: cottageCount > 0 ? Number((cottageRatioSum / cottageCount).toFixed(3)) : 0,
    largeHouseWallRatioAvg: largeCount > 0 ? Number((largeRatioSum / largeCount).toFixed(3)) : 0,
    footprintAreaM2: Math.round(footprintAreaSum),
    insideWallOrRoadFail,
    uniqueRotationAnglesCount: uniqueAngles.size,
    maxAngleBinShare: list.length > 0 ? Number(((maxBinCount / list.length) * 100).toFixed(1)) : 0,
    maxAngleBinDeg: maxBinDeg,
    closePairShare: list.length > 0 ? Number(((closePairHouses / list.length) * 100).toFixed(1)) : 0,
    clusterCount: _clusterMeta.length,
    courtyardCount: _courtyardSlots.length,
    terracottaShare: list.length > 0 ? Number(((terracottaCount / list.length) * 100).toFixed(1)) : 0,
    nobleOrWoodShare: list.length > 0 ? Number(((nobleOrWoodCount / list.length) * 100).toFixed(1)) : 0,
  };
}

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
    { id: 'fountain', kind: 'fountain', label: 'Đại Thụ Trung Tâm', ...cityLocalToWorld(PLAZA_CENTER.lx, PLAZA_CENTER.lz) },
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
