import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  CITY_CENTER,
  CITY_WALL_RADIUS,
  CITY_TIER_Y,
  WINDRISE_TREE,
  VILLAGES,
} from './settlements.js';
import {
  CITY_WORLD_CENTER,
  CITY_ROTATION_Y,
  CITY_TIERS,
  GATE_LOCAL,
  BRIDGE_LOCAL,
  BEACH_LOCAL,
  WALL_EAST_CHAIN_LOCAL,
  WALL_WEST_CHAIN_LOCAL,
  CATHEDRAL_PROMONTORY_LOCAL,
  WINDMILLS_LOCAL,
  KNIGHTS_HQ_LOCAL,
  STATUE_PLAZA_LOCAL,
  CATHEDRAL_LOCAL,
  STAIRS,
  getCityTierHeightLocal,
  cityLocalToWorld,
} from './cityLayout.js';
import { getTerrainHeight } from './terrain.js';
import {
  PROP_LOD_RADIUS,
  UV_TILE_WALL_STONE,
  UV_TILE_COBBLESTONE,
} from './worldConfig.js';
import { createCityGround } from './cityGround.js';
import { createCityInterior } from './cityInterior.js';
import { createHD2DTreeBatchSystem } from './trees.js';
import { applyWorldBoxUV } from './textures.js';
import { applyStylizedShader } from './shaders.js';

function markArchMacro(obj, name = '') {
  obj.userData.bucket = 'macro';
  obj.userData.macro = true;
  obj.userData.detail = false;
  if (name) obj.name = name;
  return obj;
}

function markArchDetail(obj, name = '') {
  obj.userData.bucket = 'detail';
  obj.userData.detail = true;
  obj.userData.macro = false;
  if (name) obj.name = name;
  return obj;
}

/**
 * Create a chamfered/beveled stone capstone overhanging +0.10m beyond merlon sides.
 */
function createBeveledCapGeo(w, h, d, bevel = 0.08, tileSize = UV_TILE_WALL_STONE) {
  const bx = w * 0.5;
  const bz = d * 0.5;
  const tx = Math.max(0.1, bx - bevel);
  const tz = Math.max(0.1, bz - bevel);
  const y0 = 0;
  const y1 = h * 0.55;
  const y2 = h;
  const p = [
    // Lower skirt (+Z, -Z, +X, -X)
    -bx, y0, bz,  bx, y0, bz,  bx, y1, bz,  -bx, y0, bz,  bx, y1, bz, -bx, y1, bz,
     bx, y0, -bz, -bx, y0, -bz, -bx, y1, -bz,  bx, y0, -bz, -bx, y1, -bz,  bx, y1, -bz,
     bx, y0, bz,  bx, y0, -bz,  bx, y1, -bz,  bx, y0, bz,  bx, y1, -bz,  bx, y1, bz,
    -bx, y0, -bz, -bx, y0, bz, -bx, y1, bz,  -bx, y0, -bz, -bx, y1, bz, -bx, y1, -bz,
    // Beveled crown slopes
    -bx, y1, bz,  bx, y1, bz,  tx, y2, tz,  -bx, y1, bz,  tx, y2, tz, -tx, y2, tz,
     bx, y1, -bz, -bx, y1, -bz, -tx, y2, -tz,  bx, y1, -bz, -tx, y2, -tz,  tx, y2, -tz,
     bx, y1, bz,  bx, y1, -bz,  tx, y2, -tz,  bx, y1, bz,  tx, y2, -tz,  tx, y2, tz,
    -bx, y1, -bz, -bx, y1, bz, -tx, y2, tz,  -bx, y1, -bz, -tx, y2, tz, -tx, y2, -tz,
    // Top flat
    -tx, y2, tz,  tx, y2, tz,  tx, y2, -tz,  -tx, y2, tz,  tx, y2, -tz, -tx, y2, -tz,
    // Bottom flat
    -bx, y0, -bz, bx, y0, -bz, bx, y0, bz,  -bx, y0, -bz, bx, y0, bz, -bx, y0, bz,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geo.computeVertexNormals();
  applyWorldBoxUV(geo, tileSize, tileSize);
  return geo;
}

/**
 * Create a clean battered vertical stone buttress (unit height 1.0, scaled by wall height).
 */
function createButtressGeo(width = 1.1, baseDepth = 1.1, topDepth = 0.58) {
  const hw = width * 0.5;
  const p = [
    // Front battered face (+Z outward)
    -hw, -0.5, baseDepth * 0.5,  hw, -0.5, baseDepth * 0.5,  hw, 0.5, topDepth * 0.5,
    -hw, -0.5, baseDepth * 0.5,  hw, 0.5, topDepth * 0.5,   -hw, 0.5, topDepth * 0.5,
    // Back flush against wall (-Z)
     hw, -0.5, -baseDepth * 0.5, -hw, -0.5, -baseDepth * 0.5, -hw, 0.5, -baseDepth * 0.5,
     hw, -0.5, -baseDepth * 0.5, -hw, 0.5, -baseDepth * 0.5,   hw, 0.5, -baseDepth * 0.5,
    // Right (+X)
     hw, -0.5, baseDepth * 0.5,  hw, -0.5, -baseDepth * 0.5,  hw, 0.5, -baseDepth * 0.5,
     hw, -0.5, baseDepth * 0.5,  hw, 0.5, -baseDepth * 0.5,   hw, 0.5, topDepth * 0.5,
    // Left (-X)
    -hw, -0.5, -baseDepth * 0.5, -hw, -0.5, baseDepth * 0.5, -hw, 0.5, topDepth * 0.5,
    -hw, -0.5, -baseDepth * 0.5, -hw, 0.5, topDepth * 0.5,   -hw, 0.5, -baseDepth * 0.5,
    // Top sloped cap
    -hw, 0.5, topDepth * 0.5,   hw, 0.5, topDepth * 0.5,   hw, 0.5, -baseDepth * 0.5,
    -hw, 0.5, topDepth * 0.5,   hw, 0.5, -baseDepth * 0.5, -hw, 0.5, -baseDepth * 0.5,
    // Bottom
    -hw, -0.5, -baseDepth * 0.5, hw, -0.5, -baseDepth * 0.5, hw, -0.5, baseDepth * 0.5,
    -hw, -0.5, -baseDepth * 0.5, hw, -0.5, baseDepth * 0.5, -hw, -0.5, baseDepth * 0.5,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geo.computeVertexNormals();
  applyWorldBoxUV(geo, UV_TILE_WALL_STONE, UV_TILE_WALL_STONE);
  return geo;
}

/**
 * Audit helper exported for console inspection & verification.
 */
let _lastArchAuditFn = null;
export function runArchAudit() {
  if (_lastArchAuditFn) return _lastArchAuditFn();
  return null;
}

/**
 * Defensive material sanitizer: auto-disables vertexColors when geometry lacks a color attribute,
 * replaces missing textures cleanly, and ensures outward normals exist.
 */
export function sanitizeSceneMaterials(root, fallbackTex = null) {
  let invalidVertexColorMeshes = 0;
  let missingTextureMaterials = 0;
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    const geo = obj.geometry;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat) continue;
      if (mat.vertexColors && (!geo || !geo.attributes || !geo.attributes.color)) {
        mat.vertexColors = false;
        mat.needsUpdate = true;
        invalidVertexColorMeshes++;
      }
      if ('map' in mat && mat.map === undefined) {
        if (fallbackTex) mat.map = fallbackTex;
        missingTextureMaterials++;
      }
    }
    if (geo && !geo.attributes.normal) {
      geo.computeVertexNormals();
    }
  });
  return { invalidVertexColorMeshes, missingTextureMaterials };
}

/**
 * Build a crisp pitched A-frame gabled roof geometry with overhanging eaves and tight pixel tile UVs.
 */
function createGabledRoofGeometry(width, depth, ridgeHeight, overhang = 0.55) {
  const hw = width * 0.5 + overhang;
  const hd = depth * 0.5 + overhang;
  const positions = new Float32Array([
    -hw, 0,  hd,   0, ridgeHeight,  hd,   0, ridgeHeight, -hd,
    -hw, 0,  hd,   0, ridgeHeight, -hd,  -hw, 0, -hd,
     hw, 0, -hd,   0, ridgeHeight, -hd,   0, ridgeHeight,  hd,
     hw, 0, -hd,   0, ridgeHeight,  hd,   hw, 0,  hd,
    -hw, 0,  hd,   hw, 0,  hd,   0, ridgeHeight,  hd,
     hw, 0, -hd,  -hw, 0, -hd,   0, ridgeHeight, -hd,
    -hw, 0, -hd,   hw, 0, -hd,   hw, 0,  hd,
    -hw, 0, -hd,   hw, 0,  hd,  -hw, 0,  hd,
  ]);

  const uScale = Math.max(1, Math.round(depth / 2.2));
  const vScale = Math.max(1, Math.round(Math.hypot(hw, ridgeHeight) / 1.8));
  const uvs = new Float32Array([
    0, 0, 0, vScale, uScale, vScale,
    0, 0, uScale, vScale, uScale, 0,
    0, 0, 0, vScale, uScale, vScale,
    0, 0, uScale, vScale, uScale, 0,
    0, 0, 1, 0, 0.5, 1,
    0, 0, 1, 0, 0.5, 1,
    0, 0, 1, 0, 1, 1,
    0, 0, 1, 1, 0, 1,
  ]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Apply vertical Ambient Occlusion (AO) tint via vertex colors so overhangs,
 * machicolation soffits, and ground contacts pop sharply with ZERO shadow-map cost.
 */
function applyVerticalAO(geo, bottomShade = 0.78, topShade = 1.0) {
  const pos = geo.attributes.position;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const span = Math.max(0.001, maxY - minY);
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - minY) / span;
    const s = bottomShade + (topShade - bottomShade) * t;
    colors[i * 3] = s;
    colors[i * 3 + 1] = s;
    colors[i * 3 + 2] = s;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * Defensive AO helper guaranteeing a valid `color` attribute on any geometry
 * using a `vertexColors: true` material so it can never render solid black (0,0,0).
 */
function ensureWallAO(geo, bottomShade = 0.80, topShade = 1.0) {
  if (!geo.attributes.color) {
    applyVerticalAO(geo, bottomShade, topShade);
  }
  return geo;
}

/**
 * Tile a CylinderGeometry's UVs in real-world meters around circumference & height.
 */
function applyCylinderMeterUVs(geo, radius, height, tileSize = UV_TILE_WALL_STONE) {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const uReps = Math.max(1, Math.round((Math.PI * 2 * radius) / tileSize));
  const vReps = Math.max(1, height / tileSize);
  for (let i = 0; i < pos.count; i++) {
    const ny = Math.abs(norm.getY(i));
    if (ny > 0.5) {
      uv.setXY(i, (pos.getX(i) + radius) / tileSize, (pos.getZ(i) + radius) / tileSize);
    } else {
      const ang = Math.atan2(pos.getX(i), pos.getZ(i));
      const u = (ang / (Math.PI * 2) + 0.5) * uReps;
      const v = (pos.getY(i) + height * 0.5) / tileSize;
      uv.setXY(i, u, v);
    }
  }
  uv.needsUpdate = true;
  void vReps;
  return geo;
}

/**
 * Build a battered (sloped outward at bottom) trapezoidal wall prism centered on local X,
 * local Y in [0, height], local +Z pointing outward away from the city center.
 */
function createBatteredPrismGeometry(len, bottomBack, bottomFront, topBack, topFront, height, tileU = UV_TILE_WALL_STONE, tileV = UV_TILE_WALL_STONE, bottomAO = 0.78, topAO = 0.96) {
  const hx = len * 0.5;
  const uL = len / tileU;
  const vH = height / tileV;

  const p = [
    // Front (+Z outward)
    -hx, 0, bottomFront,  hx, 0, bottomFront,  hx, height, topFront,
    -hx, 0, bottomFront,  hx, height, topFront, -hx, height, topFront,
    // Back (-Z inward)
    hx, 0, -bottomBack,  -hx, 0, -bottomBack, -hx, height, -topBack,
    hx, 0, -bottomBack,  -hx, height, -topBack,  hx, height, -topBack,
    // Top (+Y)
    -hx, height, topFront,  hx, height, topFront,  hx, height, -topBack,
    -hx, height, topFront,  hx, height, -topBack, -hx, height, -topBack,
    // Bottom (-Y)
    -hx, 0, -bottomBack,  hx, 0, -bottomBack,  hx, 0, bottomFront,
    -hx, 0, -bottomBack,  hx, 0, bottomFront, -hx, 0, bottomFront,
    // Left (-X)
    -hx, 0, -bottomBack, -hx, 0, bottomFront, -hx, height, topFront,
    -hx, 0, -bottomBack, -hx, height, topFront, -hx, height, -topBack,
    // Right (+X)
    hx, 0, bottomFront,  hx, 0, -bottomBack,  hx, height, -topBack,
    hx, 0, bottomFront,  hx, height, -topBack,  hx, height, topFront,
  ];
  const uvs = [
    0, 0, uL, 0, uL, vH,   0, 0, uL, vH, 0, vH,
    0, 0, uL, 0, uL, vH,   0, 0, uL, vH, 0, vH,
    0, 0, uL, 0, uL, 1,    0, 0, uL, 1, 0, 1,
    0, 0, uL, 0, uL, 1,    0, 0, uL, 1, 0, 1,
    0, 0, 1, 0, 1, vH,     0, 0, 1, vH, 0, vH,
    0, 0, 1, 0, 1, vH,     0, 0, 1, vH, 0, vH,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return applyVerticalAO(geo, bottomAO, topAO);
}

/**
 * Tile a BoxGeometry's UVs in real-world meters so ashlar stones stay uniform across wall lengths.
 */
function scaleBoxUVs(geo, width, height, depth, tileSize = UV_TILE_WALL_STONE) {
  void width;
  void height;
  void depth;
  return applyWorldBoxUV(geo, tileSize, tileSize);
}

/**
 * Lightweight billowing banner ShaderMaterial (no transparency, alphaTest: 0.5, manual fog).
 */
function createBannerMaterial(bannerTex) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: bannerTex },
      uTime: { value: 0 },
      uWindStrength: { value: 1.0 },
      uTint: { value: new THREE.Color('#ffffff') },
      uFogColor: { value: new THREE.Color('#cde6f0') },
      uFogDensity: { value: 0.00088 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uWindStrength;
      varying vec2 vUv;
      varying float vFogDepth;
      void main() {
        vUv = uv;
        vec3 p = position;
        float hang = 1.0 - uv.y;
        float wave = sin(uTime * 2.8 - hang * 3.6 + modelMatrix[3].x * 0.12) * 0.35 * hang * hang * (0.4 + 0.6 * uWindStrength);
        float flap = cos(uTime * 4.1 - hang * 5.0 + modelMatrix[3].z * 0.14) * 0.12 * hang * (0.4 + 0.6 * uWindStrength);
        p.z += wave;
        p.x += flap;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vFogDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uTint;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec2 vUv;
      varying float vFogDepth;
      void main() {
        vec4 texel = texture2D(uMap, vUv);
        if (texel.a < 0.5) discard;
        vec3 col = texel.rgb * uTint;
        float fogFactor = clamp(1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth), 0.0, 1.0);
        gl_FragColor = vec4(mix(col, uFogColor, fogFactor), 1.0);
        #include <colorspace_fragment>
      }
    `,
    alphaTest: 0.5,
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
  });
}

/**
 * Create the Quest-scale (~320m diameter) Mondstadt-inspired architectural world:
 * - ~115m x 14m South Multi-Arch Stone Bridge (gatehouses at both ends)
 * - ~100m x 7.2m East Wooden Causeway/Pier (2nd city exit)
 * - 12-sided Fortress Wall (~320m diameter): ONLY 2 South Gate towers (25m apart) + evenly spaced perimeter towers
 * - Spacious 3-tier Citadel: Quest Board, Tavern, Forge, 30 Tudor houses, Knights HQ, Noble Villa, 6 safe-radius Windmills, ~1.8x Cathedral & Wind God Statue
 * - Windrise camp & statue, 15-house Springvale, Dawn Winery (18 grapevine rows), Crossroads Watchpost (7 cottages + toll gate)
 * - Zero PointLights, InstancedMesh batching, per-zone micro-prop LOD (< 260m).
 */
export function createArchitectureSystem(textures, seed = 4207, options = {}) {
  const deferLanterns = Boolean(options?.deferLanterns);
  const parapetPierLamps = [];
  let legacyArchLampsRemoved = 0;
  const root = new THREE.Group();
  root.name = 'architecture_world';

  const silhouetteGroup = new THREE.Group();
  silhouetteGroup.name = 'architecture_silhouette';
  root.add(silhouetteGroup);

  // Entire Mondstadt-style ship island + bridge rotated +45° around Y!
  const cityRoot = new THREE.Group();
  cityRoot.name = 'city_citadel_root';
  cityRoot.position.set(CITY_WORLD_CENTER.x, 0, CITY_WORLD_CENTER.z);
  cityRoot.rotation.y = CITY_ROTATION_Y;
  root.add(cityRoot);

  // Per-zone micro-prop LOD groups toggled cleanly within PROP_LOD_RADIUS (260m)
  const makeMicroZone = (name, x, z, radius = 0, parent = root) => {
    const g = new THREE.Group();
    g.name = name;
    parent.add(g);
    return { name, x, z, radius, group: g, lamps: [], barrels: [], crates: [], fences: [], vines: [], flowers: [], pumpkins: [] };
  };
  const bridgeMidW = cityLocalToWorld(BRIDGE_LOCAL.lx, (BRIDGE_LOCAL.zStart + BRIDGE_LOCAL.zEnd) * 0.5);
  const zoneCity = makeMicroZone('micro_city', CITY_WORLD_CENTER.x, CITY_WORLD_CENTER.z, CITY_WALL_RADIUS, cityRoot);
  const zoneBridge = makeMicroZone('micro_bridge', bridgeMidW.x, bridgeMidW.z, 135, cityRoot);
  const zoneWindrise = makeMicroZone('micro_windrise', WINDRISE_TREE.x, WINDRISE_TREE.z, 40);
  const zoneSpringvale = makeMicroZone('micro_springvale', VILLAGES[0].x, VILLAGES[0].z, VILLAGES[0].radius);
  const zoneWinery = makeMicroZone('micro_winery', VILLAGES[1].x, VILLAGES[1].z, VILLAGES[1].radius);
  const zoneWatchpost = makeMicroZone('micro_watchpost', VILLAGES[2].x, VILLAGES[2].z, VILLAGES[2].radius);
  const microZones = [zoneCity, zoneBridge, zoneWindrise, zoneSpringvale, zoneWinery, zoneWatchpost];

  const animatedWindmills = [];
  const animatedWindVanes = [];
  const smokeItems = [];
  const pulsingGlows = [];
  let smokeIM = null;
  const chimneyOrigins = [];
  const blobShadowRecords = [];
  const cityBlobShadowRecords = [];
  const battlementRecords = [];
  const parapetRecords = [];

  // InstancedMesh batching arrays for the 4-tier Mondstadt fortress walls & outer foliage
  const wallButtressRecords = [];
  const wallArrowSlitRecords = [];
  const wallCorbelRecords = [];
  const wallStringcourseRecords = [];
  const wallMachSlotRecords = [];
  const wallMerlonRecords = [];
  const wallCapstoneRecords = [];
  const scaffoldPoleRecords = [];
  const scaffoldDeckRecords = [];
  const colonnadePillarRecords = [];
  const outerTreeRecords = [];
  const outerBushRecords = [];
  const outerBoulderRecords = [];
  let totalTowerCount = 0;
  let crownedTowerCount = 0;

  const disposables = [];
  const trackGeo = (g) => { disposables.push(g); return g; };
  const trackMat = (m) => { disposables.push(m); return m; };

  const trackArchMat = (m) => {
    applyStylizedShader(m, { isArch: true });
    disposables.push(m);
    return m;
  };
  const texStoneWall = textures.stoneWall || textures.castleStone;
  const texStoneWallBump = textures.stoneWallBump || textures.bumps?.stoneWall || null;
  const texPlinthStone = textures.castlePlinthStone || texStoneWall;
  const texPlinthBump = textures.bumps?.castlePlinthStone || texStoneWallBump;
  const texRoofSlate = textures.roofTileSlate || textures.roofTeal;
  const texRoofSlateBump = textures.roofTileSlateBump || textures.bumps?.roofTileSlate || null;
  const texRoofAmber = textures.roofTile || textures.roofTerracotta;
  const texRoofAmberBump = textures.roofTileBump || textures.bumps?.roofTile || null;
  const texRoofRed = textures.roofTileRed || textures.roofBurgundy;
  const texRoofRedBump = textures.roofTileRedBump || textures.bumps?.roofTileRed || null;

  // Shared materials (ZERO external assets, ZERO PointLights, strict vertexColors isolation!)
  const matStone = trackArchMat(new THREE.MeshLambertMaterial({ map: texStoneWall, ...(texStoneWallBump ? { bumpMap: texStoneWallBump, bumpScale: 0.14 } : {}), color: 0xffffff, vertexColors: false }));
  const matStoneDark = trackArchMat(new THREE.MeshLambertMaterial({ map: texStoneWall, ...(texStoneWallBump ? { bumpMap: texStoneWallBump, bumpScale: 0.14 } : {}), color: 0xc2c6cc, vertexColors: false }));
  const matWallStoneAO = trackArchMat(new THREE.MeshLambertMaterial({ map: texStoneWall, ...(texStoneWallBump ? { bumpMap: texStoneWallBump, bumpScale: 0.14 } : {}), color: 0xffffff, vertexColors: true }));
  const matPlinthAO = trackArchMat(new THREE.MeshLambertMaterial({ map: texPlinthStone, ...(texPlinthBump ? { bumpMap: texPlinthBump, bumpScale: 0.16 } : {}), color: 0xffffff, vertexColors: true }));
  const matStoneTrim = trackArchMat(new THREE.MeshLambertMaterial({ map: texStoneWall, ...(texStoneWallBump ? { bumpMap: texStoneWallBump, bumpScale: 0.11 } : {}), color: 0xeae6dc, vertexColors: false }));
  const matMetalFinial = trackMat(new THREE.MeshLambertMaterial({ color: 0x3b4854, vertexColors: false }));
  const matDarkRecess = trackMat(new THREE.MeshBasicMaterial({ color: 0x26292d }));
  const matWindowDark = trackMat(new THREE.MeshBasicMaterial({ color: 0x202a33 }));
  const matTunnelDark = trackMat(new THREE.MeshBasicMaterial({ color: 0x232426 }));
  const matGateDoor = trackArchMat(new THREE.MeshLambertMaterial({ map: textures.woodDoor || textures.gate_wood_door, ...(textures.woodDoorBump ? { bumpMap: textures.woodDoorBump, bumpScale: 0.12 } : {}), color: 0xffffff, side: THREE.DoubleSide, vertexColors: false }));
  const matPortcullis = trackMat(new THREE.MeshLambertMaterial({ map: textures.portcullis_iron, alphaTest: 0.5, side: THREE.DoubleSide }));
  const matRoadMain = trackMat(new THREE.MeshLambertMaterial({ map: textures.road_main, color: 0xffffff }));
  const matCobble = trackMat(new THREE.MeshLambertMaterial({ map: textures.cobblestone, color: 0xffffff }));
  const matTudorWin = trackArchMat(new THREE.MeshLambertMaterial({ map: textures.tudorWindow, color: 0xffffff, vertexColors: false }));
  const matTudorIvy = trackArchMat(new THREE.MeshLambertMaterial({ map: textures.tudorWindowIvy, color: 0xffffff, vertexColors: false }));
  const matTudorLit = trackArchMat(new THREE.MeshLambertMaterial({
    map: textures.tudorWindowLit,
    color: 0xffffff,
    emissive: new THREE.Color('#ffbe4f'),
    emissiveMap: textures.tudorWindowLitEmissive,
    emissiveIntensity: 0.14,
    vertexColors: false,
  }));
  const matRoofTerracotta = trackArchMat(new THREE.MeshLambertMaterial({ map: texRoofAmber, ...(texRoofAmberBump ? { bumpMap: texRoofAmberBump, bumpScale: 0.14 } : {}), color: 0xffffff, side: THREE.DoubleSide, vertexColors: false }));
  const matRoofTeal = trackArchMat(new THREE.MeshLambertMaterial({ map: texRoofSlate, ...(texRoofSlateBump ? { bumpMap: texRoofSlateBump, bumpScale: 0.14 } : {}), color: 0xffffff, side: THREE.DoubleSide, vertexColors: false }));
  const matRoofCathedralSlate = trackArchMat(new THREE.MeshLambertMaterial({ map: texRoofSlate, ...(texRoofSlateBump ? { bumpMap: texRoofSlateBump, bumpScale: 0.14 } : {}), color: 0xffffff, side: THREE.DoubleSide, vertexColors: false }));
  const matRoofBurgundy = trackArchMat(new THREE.MeshLambertMaterial({ map: texRoofRed, ...(texRoofRedBump ? { bumpMap: texRoofRedBump, bumpScale: 0.14 } : {}), color: 0xffffff, side: THREE.DoubleSide, vertexColors: false }));
  // World-meter tiled cobblestone materials (5m x 5m pavers -> zero Lego stretching!)
  const cobblePlazaTex = textures.cobblestone.clone();
  cobblePlazaTex.needsUpdate = true;
  cobblePlazaTex.wrapS = THREE.RepeatWrapping;
  cobblePlazaTex.wrapT = THREE.RepeatWrapping;
  cobblePlazaTex.repeat.set(22, 22);
  disposables.push(cobblePlazaTex);
  const matCobblePlaza = trackMat(new THREE.MeshLambertMaterial({
    map: cobblePlazaTex,
    color: 0xffffff,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  }));

  const cobbleT2Tex = textures.cobblestoneOchre.clone();
  cobbleT2Tex.needsUpdate = true;
  cobbleT2Tex.wrapS = THREE.RepeatWrapping;
  cobbleT2Tex.wrapT = THREE.RepeatWrapping;
  cobbleT2Tex.repeat.set(22, 22);
  disposables.push(cobbleT2Tex);
  const matCobbleT2 = trackMat(new THREE.MeshLambertMaterial({
    map: cobbleT2Tex,
    color: 0xffffff,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  }));
  const matCobbleOchre = trackMat(new THREE.MeshLambertMaterial({
    map: cobbleT2Tex,
    color: 0xfff5dc,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  }));

  const matWoodDark = trackMat(new THREE.MeshLambertMaterial({ map: textures.bridgeWood, color: 0xc2a685 }));
  const matScaffoldWood = trackMat(new THREE.MeshLambertMaterial({ map: textures.bridgeWood, color: 0xa6835c }));
  const matSail = trackMat(new THREE.MeshLambertMaterial({
    map: textures.windmillSail,
    color: 0xfffdf5,
    emissive: new THREE.Color('#fff6e0'),
    emissiveMap: textures.windmillSail,
    emissiveIntensity: 0.45,
    transparent: false,
    alphaTest: 0,
    depthWrite: true,
    side: THREE.DoubleSide,
  }));
  const matStatue = trackMat(new THREE.MeshLambertMaterial({ color: 0xd9e0e3 }));
  const matGoldTrim = trackMat(new THREE.MeshLambertMaterial({ color: 0xebd07f }));
  const matFountainWater = trackMat(new THREE.MeshBasicMaterial({ color: 0x52c4c7 }));
  const matLampGlow = trackMat(new THREE.MeshBasicMaterial({ color: 0xffd97d }));
  const matEmberGlow = trackMat(new THREE.MeshBasicMaterial({ color: 0xff8c2b }));
  const matLanternPost = trackMat(new THREE.MeshLambertMaterial({ color: 0x3b4042 }));
  const matBarrel = trackMat(new THREE.MeshLambertMaterial({ color: 0x7a4e2d }));
  const matCrate = trackMat(new THREE.MeshLambertMaterial({ map: textures.bridgeWood, color: 0xdfb98a }));
  const matFence = trackMat(new THREE.MeshLambertMaterial({ color: 0x825e3e }));
  const matIron = trackMat(new THREE.MeshLambertMaterial({ color: 0x3d4347 }));
  const matPumpkin = trackMat(new THREE.MeshLambertMaterial({ color: 0xe07a24 }));
  const matSoil = trackMat(new THREE.MeshLambertMaterial({ color: 0x6b4b32 }));
  const matTentCream = trackMat(new THREE.MeshLambertMaterial({ color: 0xf2e7cd, side: THREE.DoubleSide }));
  const matAwningRed = trackMat(new THREE.MeshLambertMaterial({ map: textures.awningRed, side: THREE.DoubleSide }));
  const matAwningBlue = trackMat(new THREE.MeshLambertMaterial({ map: textures.awningBlue, side: THREE.DoubleSide }));
  const matAwningGreen = trackMat(new THREE.MeshLambertMaterial({ map: textures.awningGreen, side: THREE.DoubleSide }));
  const matRoseWindow = trackMat(new THREE.MeshBasicMaterial({
    map: textures.roseWindow,
    transparent: false,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
  }));
  const matLancetGlass = trackMat(new THREE.MeshBasicMaterial({
    map: textures.stainedGlass,
    transparent: false,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
  }));
  const matGrapevine = trackMat(new THREE.MeshLambertMaterial({
    map: textures.grapevine,
    alphaTest: 0.5,
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
  }));
  const matBanner = trackMat(createBannerMaterial(textures.bannerTeal));
  const matBannerCrimson = trackMat(createBannerMaterial(textures.bannerCrimson));
  const matOuterBoulder = trackMat(new THREE.MeshLambertMaterial({ map: textures.rock, color: 0x8d9486 }));
  const matBlobShadow = trackMat(new THREE.MeshBasicMaterial({
    map: textures.blobShadow,
    transparent: true,
    depthWrite: false,
    opacity: 0.58,
  }));

  const addShadow = (x, y, z, rx, rz = rx) => {
    blobShadowRecords.push({ x, y: y + 0.08, z, rx, rz });
  };
  const addCityShadow = (lx, y, lz, rx, rz = rx) => {
    cityBlobShadowRecords.push({ x: lx, y: y + 0.08, z: lz, rx, rz });
  };

  // Detailed European Tudor house builder (ivy variant, dormer windows, brick chimney!)
  function addTudorHouse(x, z, rotY, opts = {}) {
    const w = opts.w ?? 8.2;
    const d = opts.d ?? 6.8;
    const h = opts.h ?? 5.6;
    const twoStory = opts.twoStory ?? false;
    const totalH = twoStory ? h * 1.48 : h;
    const roofMat =
      opts.roof === 'teal'
        ? matRoofTeal
        : opts.roof === 'burgundy'
          ? matRoofBurgundy
          : matRoofTerracotta;
    const yBase = opts.yBase ?? getTerrainHeight(x, z, seed);
    const group = new THREE.Group();
    group.position.set(x, yBase, z);
    group.rotation.y = rotY;

    const plinth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.4, 2.6, d + 0.4)), matStoneDark);
    plinth.position.y = -0.6;
    group.add(plinth);

    const wallMat = opts.ivy ? matTudorIvy : opts.lit ? matTudorLit : matTudorWin;
    const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, totalH, d)), wallMat);
    body.position.y = totalH * 0.5 + 0.4;
    group.add(body);

    if (twoStory) {
      const upper = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.65, totalH * 0.48, d + 0.65)), wallMat);
      upper.position.y = totalH * 0.78 + 0.4;
      group.add(upper);
    }

    const ridgeH = Math.max(3.2, w * 0.52);
    const roof = new THREE.Mesh(trackGeo(createGabledRoofGeometry(w + (twoStory ? 0.6 : 0), d + (twoStory ? 0.6 : 0), ridgeH, 0.78)), roofMat);
    roof.position.y = totalH + 0.35;
    group.add(roof);

    // Classic pitched dormer windows protruding cleanly on both roof slopes!
    if (opts.dormer) {
      const dormW = Math.min(2.2, d * 0.34);
      const dormBoxGeo = trackGeo(new THREE.BoxGeometry(2.6, 1.9, dormW));
      const dormRoofGeo = trackGeo(createGabledRoofGeometry(dormW + 0.25, 2.9, 1.25, 0.22));
      dormRoofGeo.rotateY(Math.PI * 0.5);
      for (const sx of [-1, 1]) {
        const db = new THREE.Mesh(dormBoxGeo, matTudorWin);
        db.position.set(sx * (w * 0.24), totalH + ridgeH * 0.42, 0);
        group.add(db);
        const dr = new THREE.Mesh(dormRoofGeo, roofMat);
        dr.position.set(sx * (w * 0.24), totalH + ridgeH * 0.42 + 0.95, 0);
        group.add(dr);
      }
    }

    if (opts.chimney !== false) {
      const ch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.05, 3.6, 1.05)), matStoneDark);
      ch.position.set(w * 0.26, totalH + ridgeH * 0.62, -d * 0.18);
      group.add(ch);
      const chCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.35, 0.35, 1.35)), matStoneTrim);
      chCap.position.set(w * 0.26, totalH + ridgeH * 0.62 + 1.85, -d * 0.18);
      group.add(chCap);
      if (opts.smoke) {
        const wp = new THREE.Vector3(w * 0.26, totalH + ridgeH * 0.62 + 2.2, -d * 0.18);
        wp.applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
        wp.x += x; wp.y += yBase; wp.z += z;
        chimneyOrigins.push(wp);
      }
    }

    silhouetteGroup.add(group);
    addShadow(x, yBase, z, w * 0.78, d * 0.78);
  }

  // Hero Mondstadt Windmill with 5-6 broad solid trapezoidal cream-white cloth sails!
  function addWindmill(x, z, rotY, scale = 1.0, phase = 0, yBaseOverride = null, bladeCount = 5, parent = silhouetteGroup) {
    const yBase = yBaseOverride ?? getTerrainHeight(x, z, seed);
    const group = new THREE.Group();
    group.position.set(x, yBase, z);
    group.rotation.y = rotY;

    const baseH = 10.6 * scale;
    const baseGeo = trackGeo(applyCylinderMeterUVs(new THREE.CylinderGeometry(3.4 * scale, 4.7 * scale, baseH + 4.0, 10), 4.0 * scale, baseH + 4.0, UV_TILE_WALL_STONE));
    const base = new THREE.Mesh(baseGeo, matStone);
    base.position.y = baseH * 0.5 - 1.5;
    group.add(base);

    const collar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(4.2 * scale, 3.9 * scale, 0.9 * scale, 10)), matWoodDark);
    collar.position.y = baseH;
    group.add(collar);

    const upperH = 12.6 * scale;
    const upper = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.6 * scale, 3.5 * scale, upperH, 10)), matTudorWin);
    upper.position.y = baseH + upperH * 0.5;
    group.add(upper);

    // Conical teal-slate roof cap
    const capH = 7.0 * scale;
    const cap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(3.75 * scale, capH, 10)), matRoofTeal);
    cap.position.y = baseH + upperH + capH * 0.48;
    group.add(cap);
    const finial = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14 * scale, 0.24 * scale, 3.0 * scale, 5)), matGoldTrim);
    finial.position.y = baseH + upperH + capH + 1.0 * scale;
    group.add(finial);

    const hub = new THREE.Group();
    hub.name = 'windmill_blade_hub';
    hub.userData.dynamic = true;
    hub.position.set(0, baseH + upperH - 1.2 * scale, 3.25 * scale);
    const hubAxle = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.62 * scale, 0.62 * scale, 1.8 * scale, 6)), matWoodDark);
    hubAxle.rotation.x = Math.PI * 0.5;
    hub.add(hubAxle);

    // Broad solid trapezoidal cream linen canvas sail geometry!
    const sailLen = 12.4 * scale;
    const sailShape = new THREE.Shape();
    sailShape.moveTo(0.2 * scale, 1.6 * scale);
    sailShape.lineTo(1.55 * scale, 1.6 * scale);
    sailShape.lineTo(3.45 * scale, sailLen);
    sailShape.lineTo(0.2 * scale, sailLen);
    sailShape.closePath();
    const sailGeo = trackGeo(new THREE.ShapeGeometry(sailShape));
    // Normalize UVs [0..1] across trapezoid so woven canvas & timber ribs align crisply
    const sPos = sailGeo.attributes.position;
    const sUv = sailGeo.attributes.uv;
    for (let k = 0; k < sPos.count; k++) {
      sUv.setXY(k, sPos.getX(k) / (3.45 * scale), (sPos.getY(k) - 1.6 * scale) / ((sailLen - 1.6 * scale)));
    }
    sUv.needsUpdate = true;
    const sparGeo = trackGeo(new THREE.BoxGeometry(0.24 * scale, sailLen + 0.35 * scale, 0.22 * scale));

    for (let i = 0; i < bladeCount; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI * 2) / bladeCount;
      // Place slender wood frame spar cleanly along the leading inner edge (no center bar splitting cloth)
      const spar = new THREE.Mesh(sparGeo, matWoodDark);
      spar.position.set(0.12 * scale, sailLen * 0.5, 0.04 * scale);
      arm.add(spar);

      const sail = new THREE.Mesh(sailGeo, matSail);
      sail.position.z = 0.14 * scale;
      arm.add(sail);
      hub.add(arm);
    }

    hub.rotation.z = phase;
    group.add(hub);
    parent.add(group);
    animatedWindmills.push({ hub, speed: 0.28 + (phase % 0.14), phase });
    if (parent === cityRoot) addCityShadow(x, yBase, z, 6.2 * scale, 6.2 * scale);
    else addShadow(x, yBase, z, 6.2 * scale, 6.2 * scale);
  }

  function addWatchtower(x, yBase, z, radius = 6.2, height = 22.0, roofH = 11.5) {
    const group = new THREE.Group();
    group.position.set(x, yBase, z);

    const shaft = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(radius, radius * 1.08, height + 5.5, 8)), matStone);
    shaft.position.y = height * 0.5 - 2.5;
    group.add(shaft);

    const ring = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(radius * 1.18, radius * 1.05, 1.8, 8)), matStoneDark);
    ring.position.y = height + 0.1;
    group.add(ring);

    const roof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(radius * 1.38, roofH, 8)), matRoofTeal);
    roof.position.y = height + 0.9 + roofH * 0.5;
    group.add(roof);

    const finial = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.65, 0)), matGoldTrim);
    finial.position.y = height + 0.9 + roofH + 0.55;
    group.add(finial);

    silhouetteGroup.add(group);
    addShadow(x, Math.max(0.2, yBase), z, radius * 1.35, radius * 1.35);
  }

  function addMarketStall(zone, x, y, z, rotY, colorIdx = 0) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = rotY;
    const awningMat = colorIdx % 3 === 0 ? matAwningRed : colorIdx % 3 === 1 ? matAwningBlue : matAwningGreen;

    const counter = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.2, 1.15, 1.8)), matCrate);
    counter.position.y = 0.58;
    g.add(counter);

    const postGeo = trackGeo(new THREE.BoxGeometry(0.22, 3.0, 0.22));
    for (const sx of [-1.9, 1.9]) {
      for (const sz of [-0.8, 0.8]) {
        const p = new THREE.Mesh(postGeo, matWoodDark);
        p.position.set(sx, 1.5, sz);
        g.add(p);
      }
    }

    const awning = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.6, 0.2, 2.7)), awningMat);
    awning.position.set(0, 3.0, 0.1);
    awning.rotation.x = 0.22;
    g.add(awning);

    zone.group.add(g);
    addShadow(x, y, z, 2.8, 1.8);
  }

  function addOutdoorTable(zone, x, y, z, rotY = 0) {
    const g = new THREE.Group();
    g.position.set(x, y + 0.14, z);
    g.rotation.y = rotY;
    const top = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.8, 0.22, 1.5)), matCrate);
    top.position.y = 0.92;
    g.add(top);
    const legGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.92, 0.95));
    for (const sx of [-0.95, 0.95]) {
      const leg = new THREE.Mesh(legGeo, matWoodDark);
      leg.position.set(sx, 0.46, 0);
      g.add(leg);
    }
    const bLegGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.5, 0.34));
    for (const sz of [-1.15, 1.15]) {
      const bench = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 0.18, 0.48)), matCrate);
      bench.position.set(0, 0.54, sz);
      g.add(bench);
      for (const sx of [-0.85, 0.85]) {
        const bl = new THREE.Mesh(bLegGeo, matWoodDark);
        bl.position.set(sx, 0.25, sz);
        g.add(bl);
      }
    }
    zone.group.add(g);
  }

  function addBanner(x, y, z, rotY, scale = 1.0, useCrimson = false, parent = silhouetteGroup) {
    const h = (useCrimson ? 6.2 : 5.2) * scale;
    const w = 2.4 * scale;
    const geo = trackGeo(new THREE.PlaneGeometry(w, h, 2, 6));
    geo.translate(0, -h * 0.5, 0);
    const mesh = new THREE.Mesh(geo, useCrimson ? matBannerCrimson : matBanner);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    parent.add(mesh);
  }

  // =========================================================================
  // 1. STRAIGHT SE 214m x 17m MULTI-ARCH STONE BRIDGE -> MAINLAND CROSSROADS
  // =========================================================================
  {
    const bLen = BRIDGE_LOCAL.zEnd - BRIDGE_LOCAL.zStart;
    const segs = 28;
    const segLen = bLen / segs;
    const deckGeos = [];
    const underGeos = [];
    const archRibGeos = [];

    for (let i = 0; i < segs; i++) {
      const t = (i + 0.5) / segs;
      const z = BRIDGE_LOCAL.zStart + t * bLen;
      const arch = Math.sin(t * Math.PI) * BRIDGE_LOCAL.archHeight;
      const slope = Math.cos(t * Math.PI) * (Math.PI / bLen) * BRIDGE_LOCAL.archHeight;
      const tilt = -Math.atan(slope);

      const dGeo = scaleBoxUVs(new THREE.BoxGeometry(BRIDGE_LOCAL.width, 1.1, segLen + 0.35), BRIDGE_LOCAL.width, 1.1, segLen + 0.35, UV_TILE_COBBLESTONE);
      dGeo.rotateX(tilt);
      dGeo.translate(BRIDGE_LOCAL.lx, BRIDGE_LOCAL.deckY + arch - 0.55, z);
      deckGeos.push(dGeo);

      const uGeo = scaleBoxUVs(new THREE.BoxGeometry(BRIDGE_LOCAL.width + 0.7, 1.9, segLen + 0.4), BRIDGE_LOCAL.width + 0.7, 1.9, segLen + 0.4, UV_TILE_WALL_STONE);
      uGeo.rotateX(tilt);
      uGeo.translate(BRIDGE_LOCAL.lx, BRIDGE_LOCAL.deckY + arch - 1.7, z);
      underGeos.push(uGeo);

      for (const side of [-1, 1]) {
        parapetRecords.push({
          x: BRIDGE_LOCAL.lx + side * (BRIDGE_LOCAL.width * 0.5 - 0.6),
          y: BRIDGE_LOCAL.deckY + arch + 0.75,
          z,
          sx: 1.05,
          sy: 1.48,
          sz: segLen * 0.96,
        });
      }
    }

    // Airy recessed stone arch rings spanning cleanly between each pair of piers
    const pierStops = [BRIDGE_LOCAL.zStart, ...BRIDGE_LOCAL.piersZ, BRIDGE_LOCAL.zEnd];
    for (let p = 0; p < pierStops.length - 1; p++) {
      const zA = pierStops[p];
      const zB = pierStops[p + 1];
      const span = zB - zA;
      const zMid = (zA + zB) * 0.5;
      const tMid = (zMid - BRIDGE_LOCAL.zStart) / bLen;
      const archMid = Math.sin(tMid * Math.PI) * BRIDGE_LOCAL.archHeight;
      const ribGeo = scaleBoxUVs(new THREE.BoxGeometry(BRIDGE_LOCAL.width + 1.0, 1.6, span * 0.72), BRIDGE_LOCAL.width + 1.0, 1.6, span * 0.72, UV_TILE_WALL_STONE);
      ribGeo.translate(BRIDGE_LOCAL.lx, BRIDGE_LOCAL.deckY + archMid - 2.9, zMid);
      archRibGeos.push(ribGeo);
    }

    const mergedDeck = trackGeo(mergeGeometries(deckGeos, false));
    const mergedUnder = trackGeo(mergeGeometries(underGeos, false));
    const mergedRibs = trackGeo(mergeGeometries(archRibGeos, false));
    deckGeos.forEach((g) => g.dispose());
    underGeos.forEach((g) => g.dispose());
    archRibGeos.forEach((g) => g.dispose());
    cityRoot.add(new THREE.Mesh(mergedDeck, matCobble));
    cityRoot.add(new THREE.Mesh(mergedUnder, matStone));
    cityRoot.add(new THREE.Mesh(mergedRibs, matStoneDark));

    const pierGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(BRIDGE_LOCAL.width + 2.0, 17.5, 5.2), BRIDGE_LOCAL.width + 2.0, 17.5, 5.2, UV_TILE_WALL_STONE));
    const capGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(BRIDGE_LOCAL.width + 3.2, 1.35, 6.2), BRIDGE_LOCAL.width + 3.2, 1.35, 6.2, UV_TILE_WALL_STONE));
    for (const pz of BRIDGE_LOCAL.piersZ) {
      const t = (pz - BRIDGE_LOCAL.zStart) / bLen;
      const arch = Math.sin(t * Math.PI) * BRIDGE_LOCAL.archHeight;
      const pier = new THREE.Mesh(pierGeo, matStoneDark);
      pier.position.set(BRIDGE_LOCAL.lx, BRIDGE_LOCAL.deckY + arch - 9.2, pz);
      cityRoot.add(pier);

      const cap = new THREE.Mesh(capGeo, matStoneTrim);
      cap.position.set(BRIDGE_LOCAL.lx, BRIDGE_LOCAL.deckY + arch - 1.9, pz);
      cityRoot.add(cap);

      for (const side of [-1, 1]) {
        zoneBridge.lamps.push({
          x: BRIDGE_LOCAL.lx + side * (BRIDGE_LOCAL.width * 0.5 - 0.55),
          y: BRIDGE_LOCAL.deckY + arch + 1.3,
          z: pz,
        });
      }
    }

    // Bridge-to-gate cheek walls & welcoming lanterns
    for (const side of [-1, 1]) {
      const cheek = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(1.5, 2.2, 12.0), 1.5, 2.2, 12.0, UV_TILE_WALL_STONE)), matStone);
      cheek.position.set(GATE_LOCAL.lx + side * (BRIDGE_LOCAL.width * 0.5 + 0.35), CITY_TIERS.tier1 + 1.0, GATE_LOCAL.lz + 6.5);
      cityRoot.add(cheek);
      zoneBridge.lamps.push({ x: GATE_LOCAL.lx + side * (BRIDGE_LOCAL.width * 0.5 + 0.2), y: CITY_TIERS.tier1 + 0.15, z: GATE_LOCAL.lz + 10.2 });
    }
  }

  // =========================================================================
  // 2. MAIN-CITY-ONLY FORTRESS WALLS (6m ASHLLAR UV, 2.4x SCALE PERIMETER)
  //    NO curtain wall encloses the NW Cathedral promontory!
  // =========================================================================
  {
    const getWallTopAtZ = (lz) => {
      const t = Math.max(0, Math.min(1, (GATE_LOCAL.lz - lz) / 340));
      return 19.5 + t * t * (3 - 2 * t) * 8.5; // 19.5m gate -> 28.0m north crown
    };
    const getWallBaseAt = (lx, lz) => Math.max(CITY_TIERS.tier1, getCityTierHeightLocal(lx, lz) * 0.72);

    const buildWallChain = (chain) => {
      for (let i = 0; i < chain.length - 1; i++) {
        const v0 = chain[i];
        const v1 = chain[i + 1];
        const dx = v1.lx - v0.lx;
        const dz = v1.lz - v0.lz;
        const segLen = Math.hypot(dx, dz);
        const mx = (v0.lx + v1.lx) * 0.5;
        const mz = (v0.lz + v1.lz) * 0.5;

        // Outward normal away from city hub (0, 28)
        let nx = -dz / segLen;
        let nz = dx / segLen;
        if (nx * mx + nz * (mz - 28) < 0) {
          nx = -nx;
          nz = -nz;
        }
        const rotY = Math.atan2(nx, nz);
        const tx = nz;
        const tz = -nx;

        const baseY = getWallBaseAt(mx, mz);
        const topY = getWallTopAtZ(mz);
        const deepFloor = Math.min(baseY - 10.5, -8.5);
        const plinthTop = baseY + 4.2;
        const plinthH = plinthTop - deepFloor;
        const bodyTop = topY - 2.6;
        const bodyH = Math.max(6.5, bodyTop - plinthTop);
        const segOver = segLen + 3.2;

        const segGroup = new THREE.Group();
        segGroup.position.set(mx, 0, mz);
        segGroup.rotation.y = rotY;

        const plinthGeo = trackGeo(createBatteredPrismGeometry(segOver, 3.4, 4.6, 3.0, 3.0, plinthH, UV_TILE_WALL_STONE, UV_TILE_WALL_STONE, 0.74, 0.94));
        const plinthMesh = markArchMacro(new THREE.Mesh(plinthGeo, matPlinthAO), 'wall_plinth_macro');
        plinthMesh.position.y = deepFloor;
        segGroup.add(plinthMesh);

        // Crisp battered ground-contact collar (+0.45m wider than wall body, 1.6m tall)
        const baseBandGeo = trackGeo(createBatteredPrismGeometry(segOver, 3.1, 3.55, 3.1, 3.1, 1.6, UV_TILE_WALL_STONE, UV_TILE_WALL_STONE, 0.76, 0.94));
        const baseBand = markArchMacro(new THREE.Mesh(baseBandGeo, matPlinthAO), 'wall_battered_plinth_macro');
        baseBand.position.y = plinthTop - 0.1;
        segGroup.add(baseBand);

        const bodyGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(segOver, bodyH, 6.2), segOver, bodyH, 6.2, UV_TILE_WALL_STONE));
        applyVerticalAO(bodyGeo, 0.80, 0.96);
        const bodyMesh = markArchMacro(new THREE.Mesh(bodyGeo, matWallStoneAO), 'wall_body_macro');
        bodyMesh.position.y = plinthTop + bodyH * 0.5;
        segGroup.add(bodyMesh);

        const corniceGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(segOver, 1.0, 7.4), segOver, 1.0, 7.4, UV_TILE_WALL_STONE));
        const corniceMesh = markArchDetail(new THREE.Mesh(corniceGeo, matStoneTrim), 'wall_cornice_detail');
        corniceMesh.position.set(0, topY - 2.0, 0.5);
        segGroup.add(corniceMesh);

        // Horizontal stringcourse belt molding protruding +0.22m beneath corbel line
        wallStringcourseRecords.push({
          x: mx + nx * 3.10,
          y: topY - 3.55,
          z: mz + nz * 3.10,
          rotY,
          len: segOver,
        });

        const walkGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(segOver, 0.85, 7.6), segOver, 0.85, 7.6, UV_TILE_COBBLESTONE));
        const walkMesh = markArchMacro(new THREE.Mesh(walkGeo, matCobble), 'wall_walk_macro');
        walkMesh.position.set(0, topY - 1.15, 0.45);
        segGroup.add(walkMesh);

        const outerParapetGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(segOver, 1.5, 1.4), segOver, 1.5, 1.4, UV_TILE_WALL_STONE));
        applyVerticalAO(outerParapetGeo, 0.86, 1.0);
        const outerParapet = markArchMacro(new THREE.Mesh(outerParapetGeo, matWallStoneAO), 'wall_parapet_macro');
        outerParapet.position.set(0, topY - 0.1, 3.4);
        segGroup.add(outerParapet);

        const innerCurbGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(segOver, 1.1, 0.95), segOver, 1.1, 0.95, UV_TILE_WALL_STONE));
        const innerCurb = markArchMacro(new THREE.Mesh(innerCurbGeo, matStoneDark), 'wall_curb_macro');
        innerCurb.position.set(0, topY - 0.2, -2.9);
        segGroup.add(innerCurb);

        cityRoot.add(segGroup);

        // Vertical wall buttresses (+0.55m protrusion, 1.1m wide, repeated every 12m!)
        const usableHalf = Math.max(0, segLen * 0.5 - 9.5);
        const numBut = Math.floor((usableHalf * 2) / 12.0);
        for (let b = 0; b <= numBut; b++) {
          const s = numBut === 0 ? 0 : -usableHalf + (b / numBut) * usableHalf * 2;
          wallButtressRecords.push({ x: mx + tx * s + nx * 3.12, y: plinthTop + bodyH * 0.48, z: mz + tz * s + nz * 3.12, rotY, sy: bodyH * 0.95 });
          if (b < numBut) {
            const sMid = s + (usableHalf * 2) / (numBut * 2);
            wallArrowSlitRecords.push({ x: mx + tx * sMid + nx * 3.16, y: plinthTop + bodyH * 0.56, z: mz + tz * sMid + nz * 3.16, rotY });
          }
        }
        // Corbel brackets every 1.6m directly below battlements
        const corbelStep = 1.6;
        const cCount = Math.floor((usableHalf * 2) / corbelStep);
        for (let c = 0; c <= cCount; c++) {
          const s = -usableHalf + c * corbelStep;
          if (s > usableHalf + 0.05) break;
          wallCorbelRecords.push({ x: mx + tx * s + nx * 3.45, y: topY - 2.9, z: mz + tz * s + nz * 3.45, rotY });
          if (c < cCount) {
            wallMachSlotRecords.push({ x: mx + tx * (s + corbelStep * 0.5) + nx * 3.22, y: topY - 2.75, z: mz + tz * (s + corbelStep * 0.5) + nz * 3.22, rotY });
          }
        }
        const merlonStep = 4.6;
        const mCount = Math.floor((usableHalf * 2) / merlonStep);
        for (let m = 0; m <= mCount; m++) {
          const s = mCount === 0 ? 0 : -usableHalf + (m / mCount) * usableHalf * 2;
          wallMerlonRecords.push({ x: mx + tx * s + nx * 3.4, y: topY + 1.55, z: mz + tz * s + nz * 3.4, rotY });
          wallCapstoneRecords.push({ x: mx + tx * s + nx * 3.4, y: topY + 2.52, z: mz + tz * s + nz * 3.4, rotY });
        }

        // Lush outer-wall foliage (keep SE bridge roadway, gate scaffolding & NE sandy beach clear!)
        const gCount = Math.max(5, Math.floor((segLen - 6.0) / 14.0));
        for (let k = 0; k <= gCount; k++) {
          const u = gCount === 0 ? 0.5 : k / gCount;
          const sPos = -segLen * 0.5 + 6.0 + u * (segLen - 12.0);
          const ox = mx + tx * sPos + nx * (6.8 + (k % 2) * 3.4);
          const oz = mz + tz * sPos + nz * (6.8 + (k % 2) * 3.4);
          if (oz > GATE_LOCAL.lz - 12 && Math.abs(ox) < 28) continue;
          if (ox > BEACH_LOCAL.xMin - 8 && oz > BEACH_LOCAL.zMin - 8 && oz < BEACH_LOCAL.zMax + 8) continue;
          const wpt = cityLocalToWorld(ox, oz);
          const oy = getTerrainHeight(wpt.x, wpt.z, seed);
          if (oy < 0.3) continue;
          const roll = Math.abs(Math.sin(i * 31.7 + k * 19.3));
          if (roll < 0.52) outerTreeRecords.push({ x: ox, y: oy - 0.3, z: oz, s: 1.05 + roll * 0.78, rot: roll * 6.28 });
          else if (roll < 0.85) outerBushRecords.push({ x: ox, y: oy + 0.65, z: oz, s: 1.0 + roll * 0.85, rot: roll * 6.28 });
          else outerBoulderRecords.push({ x: ox, y: oy + 0.3, z: oz, s: 1.0 + roll * 1.6, rot: roll * 6.28 });
        }
      }

      // Build crenellated octagonal bastion towers on all interior vertices (skip gate towers)
      for (const v of chain) {
        if (v.gate) continue;
        totalTowerCount++;
        const baseY = getWallBaseAt(v.lx, v.lz);
        const topY = getWallTopAtZ(v.lz) + (v.windVane ? 8.2 : 5.4);
        const deepFloor = Math.min(baseY - 10.5, -8.5);
        const plinthTop = baseY + 4.4;
        const r = v.tieToDrum ? 9.2 : 10.0;
        const outerR = r + 0.85;
        const deckY = topY - 1.25;
        const parapetH = 1.65;
        const parapetT = 0.85;
        const sideCount = 8;

        const tg = new THREE.Group();
        tg.position.set(v.lx, 0, v.lz);
        const outA = Math.atan2(v.lx, v.lz - 28);
        tg.rotation.y = outA;

        // 1. Battered foundation plinth
        const pH = plinthTop - deepFloor;
        const plinthGeo = trackGeo(applyCylinderMeterUVs(new THREE.CylinderGeometry(r * 1.02, r * 1.2, pH, sideCount), r * 1.1, pH, UV_TILE_WALL_STONE));
        applyVerticalAO(plinthGeo, 0.74, 0.94);
        const pMesh = new THREE.Mesh(plinthGeo, matPlinthAO);
        pMesh.position.y = deepFloor + pH * 0.5;
        tg.add(pMesh);

        // 2. Main octagonal masonry shaft
        const sH = topY - 2.6 - plinthTop;
        const shaftGeo = trackGeo(applyCylinderMeterUVs(new THREE.CylinderGeometry(r, r * 1.02, sH, sideCount), r, sH, UV_TILE_WALL_STONE));
        applyVerticalAO(shaftGeo, 0.80, 0.96);
        const sMesh = new THREE.Mesh(shaftGeo, matWallStoneAO);
        sMesh.position.y = plinthTop + sH * 0.5;
        tg.add(sMesh);

        // 3. Flared stone collar (+0.85m overhang) + recessed machicolation ring
        const collarGeo = trackGeo(applyCylinderMeterUVs(new THREE.CylinderGeometry(outerR, r * 0.99, 1.45, sideCount), outerR, 1.45, UV_TILE_WALL_STONE));
        const collar = new THREE.Mesh(collarGeo, matStoneTrim);
        collar.position.y = topY - 1.9;
        tg.add(collar);

        // 4. Instanced-look corbel brackets around all 8 faces (16 stone corbels per tower)
        const corbelGeo = trackGeo(new THREE.BoxGeometry(0.62, 1.35, 0.95));
        const corbelIM = new THREE.InstancedMesh(corbelGeo, matStoneDark, sideCount * 2);
        const cDummy = new THREE.Object3D();
        const apothem = r * Math.cos(Math.PI / sideCount);
        let ci = 0;
        for (let s = 0; s < sideCount; s++) {
          const faceA = (s + 0.5) * ((Math.PI * 2) / sideCount);
          const fx = Math.sin(faceA);
          const fz = Math.cos(faceA);
          const tx = Math.cos(faceA);
          const tz = -Math.sin(faceA);
          for (const off of [-0.26, 0.26]) {
            const sideLen = 2 * r * Math.sin(Math.PI / sideCount);
            cDummy.position.set(fx * (apothem + 0.36) + tx * off * sideLen, topY - 2.95, fz * (apothem + 0.36) + tz * off * sideLen);
            cDummy.rotation.set(0, faceA, 0);
            cDummy.scale.set(1, 1, 1);
            cDummy.updateMatrix();
            corbelIM.setMatrixAt(ci++, cDummy.matrix);
          }
        }
        corbelIM.instanceMatrix.needsUpdate = true;
        tg.add(corbelIM);

        // 5. Recessed plaza_stone walkway deck (-1.25m below parapet rim)
        const deckGeo = trackGeo(applyCylinderMeterUVs(new THREE.CylinderGeometry(outerR - parapetT * 0.45, outerR - parapetT * 0.45, 0.45, sideCount), outerR, 0.45, UV_TILE_COBBLESTONE));
        const deck = new THREE.Mesh(deckGeo, matCobble);
        deck.position.y = deckY;
        tg.add(deck);

        // 6. Closed 360° octagonal parapet wall + crisp stone merlons (1.5m tall with caps)
        const faceOuterApothem = outerR * Math.cos(Math.PI / sideCount);
        const faceOuterWidth = 2 * outerR * Math.sin(Math.PI / sideCount) + 0.35;
        const parapetSegGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(faceOuterWidth, parapetH, parapetT), faceOuterWidth, parapetH, parapetT, UV_TILE_WALL_STONE));
        const merlonGeo = trackGeo(new THREE.BoxGeometry(1.78, 1.48, parapetT + 0.08));
        const merlonCapGeo = trackGeo(createBeveledCapGeo(1.78 + 0.20, 0.34, parapetT + 0.28, 0.07));

        const pIM = markArchMacro(new THREE.InstancedMesh(parapetSegGeo, matStoneTrim, sideCount), 'tower_parapet_macro');
        const mIM = markArchMacro(new THREE.InstancedMesh(merlonGeo, matStoneTrim, sideCount * 2), 'tower_merlon_macro');
        const mcIM = markArchDetail(new THREE.InstancedMesh(merlonCapGeo, matStone, sideCount * 2), 'tower_merlon_cap_detail');
        let mi = 0;
        for (let s = 0; s < sideCount; s++) {
          const faceA = (s + 0.5) * ((Math.PI * 2) / sideCount);
          const fx = Math.sin(faceA);
          const fz = Math.cos(faceA);
          const tx = Math.cos(faceA);
          const tz = -Math.sin(faceA);
          const pr = faceOuterApothem - parapetT * 0.4;

          cDummy.position.set(fx * pr, deckY + 0.2 + parapetH * 0.5, fz * pr);
          cDummy.rotation.set(0, faceA, 0);
          cDummy.scale.set(1, 1, 1);
          cDummy.updateMatrix();
          pIM.setMatrixAt(s, cDummy.matrix);

          for (const sideOff of [-0.25, 0.25]) {
            const ox = tx * sideOff * (faceOuterWidth - 0.9);
            const oz = tz * sideOff * (faceOuterWidth - 0.9);
            cDummy.position.set(fx * pr + ox, deckY + 0.2 + parapetH + 0.74, fz * pr + oz);
            cDummy.rotation.set(0, faceA, 0);
            cDummy.scale.set(1, 1, 1);
            cDummy.updateMatrix();
            mIM.setMatrixAt(mi, cDummy.matrix);

            cDummy.position.set(fx * pr + ox, deckY + 0.2 + parapetH + 1.48, fz * pr + oz);
            cDummy.updateMatrix();
            mcIM.setMatrixAt(mi, cDummy.matrix);
            mi++;
          }
        }
        pIM.instanceMatrix.needsUpdate = true;
        mIM.instanceMatrix.needsUpdate = true;
        mcIM.instanceMatrix.needsUpdate = true;
        tg.add(pIM, mIM, mcIM);
        crownedTowerCount++;

        // 7. Roof access stone hatch housing & slate pyramid roof w/ metal finial
        const hatch = markArchMacro(new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(2.6, 2.3, 2.6), 2.6, 2.3, 2.6, UV_TILE_WALL_STONE)), matStoneDark), 'tower_hatch_macro');
        hatch.position.set(v.windVane ? -2.8 : 0, deckY + 1.35, v.windVane ? -2.4 : 0);
        tg.add(hatch);
        const hatchRoofGeo = trackGeo(new THREE.ConeGeometry(2.15, 1.85, 4));
        applyWorldBoxUV(hatchRoofGeo, 2.0, 2.8);
        const hatchRoof = markArchMacro(new THREE.Mesh(hatchRoofGeo, matRoofTeal), 'tower_hatch_roof_macro');
        hatchRoof.rotation.y = Math.PI * 0.25;
        hatchRoof.position.set(hatch.position.x, deckY + 3.35, hatch.position.z);
        tg.add(hatchRoof);
        const hatchFinial = markArchDetail(new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.14, 1.25, 5)), matMetalFinial), 'tower_finial_detail');
        hatchFinial.position.set(hatch.position.x, deckY + 4.82, hatch.position.z);
        tg.add(hatchFinial);
        const hatchDoor = markArchDetail(new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.05, 1.75, 0.22)), matGateDoor), 'tower_hatch_door_detail');
        hatchDoor.position.set(hatch.position.x, deckY + 1.05, hatch.position.z + 1.32);
        tg.add(hatchDoor);

        if (v.windVane) {
          const mast = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.32, 0.44, 10.6, 6)), matWoodDark);
          mast.position.y = deckY + 5.3;
          tg.add(mast);
          const vaneHub = new THREE.Group();
          vaneHub.name = 'wall_windvane_hub';
          vaneHub.userData.dynamic = true;
          vaneHub.position.y = deckY + 9.9;
          vaneHub.add(new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.28, 8.6)), matWoodDark));
          const sailGeo = trackGeo(new THREE.PlaneGeometry(3.2, 6.4));
          for (const dir of [-1, 1]) {
            const sMesh2 = new THREE.Mesh(sailGeo, matSail);
            sMesh2.position.set(dir * 0.22, -0.45, dir * 2.5);
            sMesh2.rotation.y = Math.PI * 0.5;
            vaneHub.add(sMesh2);
          }
          tg.add(vaneHub);
          animatedWindVanes.push({ hub: vaneHub, speed: 0.44, phase: v.lx * 0.1 });
        }

        // Tall vertical blue Favonius banner on outer bastion face
        addBanner(v.lx + Math.sin(outA) * (r + 0.55), topY - 4.8, v.lz + Math.cos(outA) * (r + 0.55), outA, 1.35, false, cityRoot);

        cityRoot.add(tg);
        addCityShadow(v.lx, Math.max(0.2, baseY), v.lz, r * 1.4, r * 1.4);
      }
    };

    buildWallChain(WALL_EAST_CHAIN_LOCAL);
    buildWallChain(WALL_WEST_CHAIN_LOCAL);

    // -----------------------------------------------------------------------
    // MAIN SE GATEHOUSE — Twin Square Towers, Lit Arch Portal, Crimson Banners & Scaffolding
    // -----------------------------------------------------------------------
    {
      const gx = GATE_LOCAL.lx;
      const gz = GATE_LOCAL.lz;
      const t1Y = CITY_TIERS.tier1;
      const wallTopY = getWallTopAtZ(gz);
      const towerTopY = wallTopY + 9.2;
      const deepFloor = -8.5;

      for (const side of [-1, 1]) {
        totalTowerCount++;
        const tx = gx + side * GATE_LOCAL.halfSpan;
        const tw = 14.2;
        const td = 14.2;
        const outerW = tw + 1.8;
        const outerD = td + 1.8;
        const deckY = towerTopY - 1.3;
        const parapetH = 1.65;
        const parapetT = 0.9;
        const tg = new THREE.Group();
        tg.position.set(tx, 0, gz);

        const pH = t1Y + 4.4 - deepFloor;
        const pGeo = trackGeo(createBatteredPrismGeometry(tw, td * 0.5 + 1.2, td * 0.5 + 1.6, td * 0.5, td * 0.5, pH, UV_TILE_WALL_STONE, UV_TILE_WALL_STONE, 0.76, 0.94));
        const pMesh = new THREE.Mesh(pGeo, matPlinthAO);
        pMesh.position.y = deepFloor;
        tg.add(pMesh);

        const sH = towerTopY - 2.6 - (t1Y + 4.4);
        const sGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(tw, sH, td), tw, sH, td, UV_TILE_WALL_STONE));
        applyVerticalAO(sGeo, 0.80, 0.96);
        const sMesh = new THREE.Mesh(sGeo, matWallStoneAO);
        sMesh.position.y = t1Y + 4.4 + sH * 0.5;
        tg.add(sMesh);

        // Flared stone collar (+0.9m overhang)
        const crown = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(outerW, 1.45, outerD), outerW, 1.45, outerD, UV_TILE_WALL_STONE)), matStoneTrim);
        crown.position.y = towerTopY - 1.9;
        markArchDetail(crown, 'gate_tower_crown_detail');
        tg.add(crown);

        // Horizontal stringcourse belt (+0.22m overhang) below corbels on gate towers
        const gString = markArchDetail(
          new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(tw + 0.44, 0.42, td + 0.44), tw + 0.44, 0.42, td + 0.44, UV_TILE_WALL_STONE)), matStoneTrim),
          'gate_tower_stringcourse_detail'
        );
        gString.position.y = towerTopY - 3.65;
        tg.add(gString);

        // Corbel brackets on all 4 faces spaced every 1.6m (4 × 8 = 32 corbels)
        const gCorbOffsets = [-5.6, -4.0, -2.4, -0.8, 0.8, 2.4, 4.0, 5.6];
        const gCorbGeo = trackGeo(new THREE.BoxGeometry(0.62, 1.25, 0.96));
        const gCorbIM = markArchDetail(new THREE.InstancedMesh(gCorbGeo, matStoneDark, 4 * gCorbOffsets.length), 'gate_tower_corbels_detail');
        const gd = new THREE.Object3D();
        let gci = 0;
        for (let f = 0; f < 4; f++) {
          const rot = f * Math.PI * 0.5;
          const fx = Math.sin(rot);
          const fz = Math.cos(rot);
          const txDir = Math.cos(rot);
          const tzDir = -Math.sin(rot);
          for (const off of gCorbOffsets) {
            gd.position.set(fx * (tw * 0.5 + 0.42) + txDir * off, towerTopY - 2.95, fz * (td * 0.5 + 0.42) + tzDir * off);
            gd.rotation.set(0, rot, 0);
            gd.scale.set(1, 1, 1);
            gd.updateMatrix();
            gCorbIM.setMatrixAt(gci++, gd.matrix);
          }
        }
        gCorbIM.instanceMatrix.needsUpdate = true;
        tg.add(gCorbIM);

        // Recessed plaza_stone walkway deck (-1.3m)
        const capDeck = markArchMacro(new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(outerW - parapetT, 0.45, outerD - parapetT), outerW, 0.45, outerD, UV_TILE_COBBLESTONE)), matCobble), 'gate_tower_deck_macro');
        capDeck.position.y = deckY;
        tg.add(capDeck);

        // Closed 4-wall parapet & crenellated merlons w/ beveled +0.10m capstones
        const pWallGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(outerW, parapetH, parapetT), outerW, parapetH, parapetT, UV_TILE_WALL_STONE));
        const mGeo = trackGeo(new THREE.BoxGeometry(1.95, 1.5, parapetT + 0.1));
        const mcGeo = trackGeo(createBeveledCapGeo(1.95 + 0.20, 0.34, parapetT + 0.30, 0.07));
        const gMerlonIM = markArchMacro(new THREE.InstancedMesh(mGeo, matStoneTrim, 16), 'gate_tower_merlon_macro');
        const gCapIM = markArchDetail(new THREE.InstancedMesh(mcGeo, matStone, 16), 'gate_tower_merlon_cap_detail');
        let gmi = 0;
        for (let f = 0; f < 4; f++) {
          const rot = f * Math.PI * 0.5;
          const fx = Math.sin(rot);
          const fz = Math.cos(rot);
          const txDir = Math.cos(rot);
          const tzDir = -Math.sin(rot);
          const dist = outerW * 0.5 - parapetT * 0.5;

          const pw = markArchMacro(new THREE.Mesh(pWallGeo, matStoneTrim), 'gate_tower_parapet_macro');
          pw.position.set(fx * dist, deckY + 0.2 + parapetH * 0.5, fz * dist);
          pw.rotation.y = rot;
          tg.add(pw);

          for (const off of [-5.8, -1.95, 1.95, 5.8]) {
            gd.position.set(fx * dist + txDir * off, deckY + 0.2 + parapetH + 0.75, fz * dist + tzDir * off);
            gd.rotation.set(0, rot, 0);
            gd.scale.set(1, 1, 1);
            gd.updateMatrix();
            gMerlonIM.setMatrixAt(gmi, gd.matrix);

            gd.position.set(fx * dist + txDir * off, deckY + 0.2 + parapetH + 1.50, fz * dist + tzDir * off);
            gd.updateMatrix();
            gCapIM.setMatrixAt(gmi, gd.matrix);
            gmi++;
          }
        }
        gMerlonIM.instanceMatrix.needsUpdate = true;
        gCapIM.instanceMatrix.needsUpdate = true;
        tg.add(gMerlonIM, gCapIM);
        crownedTowerCount++;

        // Stairwell hatch housing on gate tower top + slate roof & metal finial
        const gHatch = markArchMacro(new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(3.2, 2.5, 3.2), 3.2, 2.5, 3.2, UV_TILE_WALL_STONE)), matStoneDark), 'gate_hatch_macro');
        gHatch.position.set(-side * 2.2, deckY + 1.45, -2.2);
        tg.add(gHatch);
        const gHatchRoofGeo = trackGeo(new THREE.ConeGeometry(2.65, 2.2, 4));
        applyWorldBoxUV(gHatchRoofGeo, 2.0, 2.8);
        const gHatchRoof = markArchMacro(new THREE.Mesh(gHatchRoofGeo, matRoofTeal), 'gate_hatch_roof_macro');
        gHatchRoof.rotation.y = Math.PI * 0.25;
        gHatchRoof.position.set(-side * 2.2, deckY + 3.7, -2.2);
        tg.add(gHatchRoof);
        const gFinial = markArchDetail(new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.16, 1.5, 5)), matMetalFinial), 'gate_hatch_finial_detail');
        gFinial.position.set(-side * 2.2, deckY + 5.45, -2.2);
        tg.add(gFinial);

        // High-contrast crimson-gold vertical gate banners
        addBanner(tx, towerTopY - 3.9, gz + td * 0.5 + 0.65, 0, 2.25, true, cityRoot);
        cityRoot.add(tg);
        addCityShadow(tx, t1Y, gz, 9.8, 9.8);
      }

      // Gate arch span bridging both square towers (TRUE OPEN-THROUGH VAULTED TUNNEL!)
      const spanW = GATE_LOCAL.halfSpan * 2 - 6.6; // embeds 3.5m deep into both flanking towers!
      const archBlock = new THREE.Group();
      archBlock.position.set(gx, 0, gz);
      const tunnelW = 8.6;
      const tunnelH = 8.6;
      const tunnelD = 11.4;
      const upperH = Math.max(4.0, wallTopY - 0.8 - (t1Y + tunnelH));
      const upperGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(spanW, upperH + 2.0, tunnelD), spanW, upperH + 2.0, tunnelD, UV_TILE_WALL_STONE));
      ensureWallAO(upperGeo, 0.82, 0.98);
      const upperBlock = new THREE.Mesh(upperGeo, matWallStoneAO);
      upperBlock.position.set(0, t1Y + tunnelH + 1.0 + upperH * 0.5, 0);
      archBlock.add(upperBlock);

      // Solid masonry side piers flanking the open tunnel (embedded deep into flanking towers -> ZERO side gaps!)
      const pierW = (spanW - tunnelW) * 0.5;
      for (const side of [-1, 1]) {
        const pierGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(pierW, tunnelH + 1.0, tunnelD), pierW, tunnelH + 1.0, tunnelD, UV_TILE_WALL_STONE));
        ensureWallAO(pierGeo, 0.78, 0.96);
        const pier = new THREE.Mesh(pierGeo, matWallStoneAO);
        pier.position.set(side * (tunnelW * 0.5 + pierW * 0.5), t1Y + (tunnelH + 1.0) * 0.5, 0);
        archBlock.add(pier);

        // Inner carved stone jamb molding
        const jamb = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(1.4, tunnelH, tunnelD + 0.8), 1.4, tunnelH, tunnelD + 0.8, UV_TILE_WALL_STONE)), matStoneTrim);
        jamb.position.set(side * (tunnelW * 0.5 + 0.5), t1Y + tunnelH * 0.5, 0);
        archBlock.add(jamb);
      }

      // Vaulted stone lintel crown + flush road_main tunnel pavement (ZERO blocking wall slab!)
      const lintel = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(tunnelW + 4.4, 2.0, tunnelD + 1.0), tunnelW + 4.4, 2.0, tunnelD + 1.0, UV_TILE_WALL_STONE)), matStoneTrim);
      lintel.position.set(0, t1Y + tunnelH + 0.6, 0);
      archBlock.add(lintel);

      const tunnelFloor = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(tunnelW + 0.4, 0.16, tunnelD + 2.4), tunnelW + 0.4, 0.16, tunnelD + 2.4, UV_TILE_COBBLESTONE)), matRoadMain);
      tunnelFloor.position.set(0, t1Y + 0.02, 0);
      archBlock.add(tunnelFloor);

      // Raised alphaTest iron portcullis grate hanging under top lintel (leaves lower 6.2m wide open!)
      const portcullis = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(tunnelW + 0.2, 3.0)), matPortcullis);
      portcullis.position.set(0, t1Y + tunnelH - 1.45, tunnelD * 0.5 - 0.8);
      archBlock.add(portcullis);

      // Two heavy oak doors swung OPEN flat against the inner tunnel side walls!
      const doorLeafGeo = trackGeo(new THREE.BoxGeometry(0.45, tunnelH - 0.6, 4.4));
      for (const side of [-1, 1]) {
        const leaf = new THREE.Mesh(doorLeafGeo, matGateDoor);
        leaf.position.set(side * (tunnelW * 0.5 - 0.28), t1Y + (tunnelH - 0.6) * 0.5, 1.4);
        archBlock.add(leaf);
      }

      const crest = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(1.75, 0)), matGoldTrim);
      crest.scale.set(0.9, 1.15, 0.35);
      crest.position.set(0, wallTopY - 0.6, tunnelD * 0.5 + 0.45);
      archBlock.add(crest);
      cityRoot.add(archBlock);

      // Multi-story wooden scaffolding flanking right side of Main Gate
      for (let col = 0; col <= 3; col++) {
        const bx = gx + 20.5 + col * 4.2;
        const bz = gz + 6.2 - col * 1.1;
        const wpt = cityLocalToWorld(bx, bz);
        const gY = Math.max(2.4, getTerrainHeight(wpt.x, wpt.z, seed));
        for (const out of [0.6, 3.8]) {
          scaffoldPoleRecords.push({ x: bx, y: gY + 5.6, z: bz + out, h: 13.6 });
        }
        if (col < 3) {
          for (const th of [3.6, 7.2, 10.8]) {
            scaffoldDeckRecords.push({ x: bx + 2.1, y: gY + th, z: bz + 2.2, rotY: 0.22, sx: 4.6, sz: 3.6 });
          }
        }
      }
    }
    void CITY_WALL_RADIUS;
    void CITY_CENTER;
    void CITY_TIER_Y;
  }

  // =========================================================================
  // 3. CITY GROUND & INTERIOR (MULTI-LAYER DECKS, 4 PARKS, 6 STAIRS, PLANTERS, AO)
  // =========================================================================
  const cityGround = createCityGround(textures);
  cityGround.group.userData._separateBatchZone = true;
  cityRoot.add(cityGround.group);

  const cityInterior = createCityInterior(textures, {
    deferLanterns,
    groundLampCandidates: cityGround.lampCurbCandidates,
    stairLampPositions: cityGround.stairLampPositions,
    groundAORecords: cityGround.aoRectRecords,
    groundBushRecords: cityGround.bushRecords,
    groundGrassTuftRecords: cityGround.grassTuftRecords,
  });
  cityInterior.group.userData._separateBatchZone = true;
  cityRoot.add(cityInterior.group);

  // =========================================================================
  // 4. TIER 2 LANDMARKS — 3 WINDMILLS ON 0.45m STONE PADS & U-SHAPED KNIGHTS HQ
  // =========================================================================
  {
    const t2Y = CITY_TIERS.tier2;

    for (const wm of WINDMILLS_LOCAL) {
      const padR = wm.padR || 12.5;
      const padGeo = trackGeo(applyCylinderMeterUVs(new THREE.CylinderGeometry(padR, padR + 0.4, 0.45, 20), padR, 0.45, UV_TILE_WALL_STONE));
      const pad = new THREE.Mesh(padGeo, matStoneTrim);
      pad.position.set(wm.lx, t2Y + 0.225, wm.lz);
      cityRoot.add(pad);
      addWindmill(wm.lx, wm.lz, wm.rotY, wm.scale, wm.phase, t2Y + 0.45, wm.blades || 6, cityRoot);
    }

    // GRAND U-SHAPED KNIGHTS OF FAVONIUS HQ COMPLEX (Keep ~30m + sealed wings + recessed arched windows + ~46m belltower)
    const hq = new THREE.Group();
    hq.position.set(KNIGHTS_HQ_LOCAL.lx, t2Y, KNIGHTS_HQ_LOCAL.lz);
    hq.rotation.y = KNIGHTS_HQ_LOCAL.rotY;

    const kW = KNIGHTS_HQ_LOCAL.keepW;
    const kD = KNIGHTS_HQ_LOCAL.keepD;
    const kH = 30.0;
    const keepGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(kW, kH + 2.0, kD), kW, kH + 2.0, kD, UV_TILE_WALL_STONE));
    ensureWallAO(keepGeo, 0.80, 0.98);
    const keep = new THREE.Mesh(keepGeo, matWallStoneAO);
    keep.position.set(0, kH * 0.5 - 1.0, -8.0);
    hq.add(keep);

    // Subtle recessed dark-slate hipped roof atop Keep inside crenellations
    const keepRoof = new THREE.Mesh(trackGeo(createGabledRoofGeometry(kW - 1.2, kD - 1.2, 5.2, 0.45)), matRoofTeal);
    keepRoof.position.set(0, kH + 0.8, -8.0);
    hq.add(keepRoof);

    // Keep pilasters, horizontal string courses & crenellations
    const pilGeo = trackGeo(new THREE.BoxGeometry(1.5, kH + 0.5, 1.5));
    for (const px of [-kW * 0.5 + 0.65, -8.8, 8.8, kW * 0.5 - 0.65]) {
      const pil = new THREE.Mesh(pilGeo, matStoneTrim);
      pil.position.set(px, kH * 0.5, -8.0 + kD * 0.5 + 0.32);
      hq.add(pil);
      const pilBack = new THREE.Mesh(pilGeo, matStoneTrim);
      pilBack.position.set(px, kH * 0.5, -8.0 - kD * 0.5 - 0.32);
      hq.add(pilBack);
    }
    for (const sy of [9.5, 18.2, 26.8]) {
      const belt = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(kW + 1.0, 0.65, kD + 1.0)), matStoneTrim);
      belt.position.set(0, sy, -8.0);
      hq.add(belt);
    }
    const keepCornice = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(kW + 2.0, 1.4, kD + 2.0), kW + 2.0, 1.4, kD + 2.0, UV_TILE_WALL_STONE)), matStoneTrim);
    keepCornice.position.set(0, kH + 0.7, -8.0);
    hq.add(keepCornice);
    const merGeo = trackGeo(new THREE.BoxGeometry(2.0, 1.6, 1.1));
    for (let mx = -kW * 0.5 + 1.5; mx <= kW * 0.5 - 1.5; mx += 4.2) {
      for (const sz of [-1, 1]) {
        const m = new THREE.Mesh(merGeo, matStoneTrim);
        m.position.set(mx, kH + 2.0, -8.0 + sz * (kD * 0.5 + 0.35));
        hq.add(m);
      }
    }
    for (let mz = -8.0 - kD * 0.5 + 1.8; mz <= -8.0 + kD * 0.5 - 1.8; mz += 4.1) {
      for (const sx of [-1, 1]) {
        const ms = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 1.6, 2.0)), matStoneTrim);
        ms.position.set(sx * (kW * 0.5 + 0.35), kH + 2.0, mz);
        hq.add(ms);
      }
    }

    // 2 Forward U-Shaped Wings embedded 3.5m into keep front (ZERO corner seams!)
    const wW = KNIGHTS_HQ_LOCAL.wingW;
    const wD = KNIGHTS_HQ_LOCAL.wingD + 4.0;
    const wH = 19.0;
    for (const side of [-1, 1]) {
      const wx = side * (kW * 0.5 - wW * 0.5 + 0.15);
      const wz = 9.0;
      const wingGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(wW, wH + 1.5, wD), wW, wH + 1.5, wD, UV_TILE_WALL_STONE));
      ensureWallAO(wingGeo, 0.82, 0.98);
      const wing = new THREE.Mesh(wingGeo, matWallStoneAO);
      wing.position.set(wx, wH * 0.5 - 0.75, wz);
      hq.add(wing);

      const wingCornice = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(wW + 0.8, 0.85, wD + 0.8), wW + 0.8, 0.85, wD + 0.8, UV_TILE_WALL_STONE)), matStoneTrim);
      wingCornice.position.set(wx, wH + 0.15, wz);
      hq.add(wingCornice);

      const wingRoof = new THREE.Mesh(trackGeo(createGabledRoofGeometry(wW + 0.9, wD + 0.9, 6.8, 0.75)), matRoofTeal);
      wingRoof.position.set(wx, wH + 0.35, wz);
      hq.add(wingRoof);
      // Side dormer & arched window facing courtyard
      for (const dz of [-4.2, 4.2]) {
        const dormBox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.3, 2.4, 2.5)), matStoneTrim);
        dormBox.position.set(wx - side * (wW * 0.36), wH + 2.35, wz + dz);
        hq.add(dormBox);
        const dormCap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.9, 1.4, 4)), matRoofTeal);
        dormCap.rotation.y = Math.PI * 0.25;
        dormCap.position.set(wx - side * (wW * 0.36), wH + 4.1, wz + dz);
        hq.add(dormCap);
        const cWin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.45, 3.6, 2.1)), matWindowDark);
        cWin.position.set(wx - side * (wW * 0.5 + 0.08), 11.2, wz + dz);
        hq.add(cWin);
      }
      // Front wing windows
      for (const wy of [6.5, 13.5]) {
        const fFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.2, 4.4, 0.6)), matStoneTrim);
        fFrame.position.set(wx, wy, wz + wD * 0.5 + 0.12);
        hq.add(fFrame);
        const fGlass = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 3.5, 0.7)), matWindowDark);
        fGlass.position.set(wx, wy, wz + wD * 0.5 + 0.18);
        hq.add(fGlass);
      }
      addBanner(wx, wH - 3.6, wz + wD * 0.5 + 0.7, 0, 1.45, false, hq);
    }

    // Grand recessed arched portal with carved surround & 2 rows of recessed arched windows across keep facade
    const archSurround = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(10.6, 10.6, 1.8), 10.6, 10.6, 1.8, UV_TILE_WALL_STONE)), matStoneTrim);
    archSurround.position.set(0, 5.3, -8.0 + kD * 0.5 + 0.3);
    hq.add(archSurround);
    const hqDoor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.2, 8.6, 1.45)), matGateDoor);
    hqDoor.position.set(0, 4.3, -8.0 + kD * 0.5 + 0.52);
    hq.add(hqDoor);
    const archCrest = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(1.15, 0)), matGoldTrim);
    archCrest.scale.set(0.95, 1.2, 0.4);
    archCrest.position.set(0, 10.6, -8.0 + kD * 0.5 + 1.25);
    hq.add(archCrest);

    for (const wy of [13.8, 22.4]) {
      for (const wx of [-12.0, -4.6, 4.6, 12.0]) {
        const frame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.2, 4.8, 0.65)), matStoneTrim);
        frame.position.set(wx, wy, -8.0 + kD * 0.5 + 0.15);
        hq.add(frame);
        const sill = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.7, 0.55, 1.0)), matStoneTrim);
        sill.position.set(wx, wy - 2.35, -8.0 + kD * 0.5 + 0.35);
        hq.add(sill);
        const win = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 3.8, 0.72)), matWindowDark);
        win.position.set(wx, wy, -8.0 + kD * 0.5 + 0.22);
        hq.add(win);
        const archTop = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.1, 1.1, 0.72, 8, 1, false, 0, Math.PI)), matWindowDark);
        archTop.rotation.x = Math.PI * 0.5;
        archTop.rotation.y = Math.PI * 0.5;
        archTop.position.set(wx, wy + 1.85, -8.0 + kD * 0.5 + 0.22);
        hq.add(archTop);
      }
    }

    // Enclosed U-shaped courtyard floor + sealed stone front wall + arched gate + banners
    const court = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(kW + 2.0, 0.35, 22.4), kW + 2.0, 0.35, 22.4, UV_TILE_COBBLESTONE)), matRoadMain);
    court.position.set(0, 0.17, 11.2);
    hq.add(court);
    for (const sx of [-1, 1]) {
      const fWall = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(10.8, 3.8, 1.6), 10.8, 3.8, 1.6, UV_TILE_WALL_STONE)), matStoneTrim);
      fWall.position.set(sx * 10.0, 1.9, 21.8);
      hq.add(fWall);
      const gPost = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 6.8, 2.2)), matStoneTrim);
      gPost.position.set(sx * 4.8, 3.4, 21.8);
      hq.add(gPost);
    }
    const gateLintel = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(11.8, 1.6, 2.4), 11.8, 1.6, 2.4, UV_TILE_WALL_STONE)), matStoneTrim);
    gateLintel.position.set(0, 6.8, 21.8);
    hq.add(gateLintel);
    addBanner(-13.0, 25.0, -8.0 + kD * 0.5 + 1.0, 0, 1.75, false, hq);
    addBanner(13.0, 25.0, -8.0 + kD * 0.5 + 1.0, 0, 1.75, false, hq);
    addBanner(0, 27.0, -8.0 + kD * 0.5 + 1.0, 0, 1.95, true, hq);

    // Slender ~46m corner Belltower with clean teal-slate spire
    const bTowerGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(9.2, 32.0, 9.2), 9.2, 32.0, 9.2, UV_TILE_WALL_STONE));
    ensureWallAO(bTowerGeo, 0.82, 0.99);
    const bTower = new THREE.Mesh(bTowerGeo, matWallStoneAO);
    bTower.position.set(kW * 0.5 - 3.6, 16.0, -14.5);
    hq.add(bTower);
    const bTrim = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(10.6, 1.4, 10.6), 10.6, 1.4, 10.6, UV_TILE_WALL_STONE)), matStoneTrim);
    bTrim.position.set(kW * 0.5 - 3.6, 32.2, -14.5);
    hq.add(bTrim);
    const bSpireGeo = trackGeo(new THREE.ConeGeometry(6.8, 14.0, 8));
    bSpireGeo.computeVertexNormals();
    const bSpire = new THREE.Mesh(bSpireGeo, matRoofTeal);
    bSpire.position.set(kW * 0.5 - 3.6, 39.6, -14.5);
    hq.add(bSpire);
    const bFin = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.95, 0)), matGoldTrim);
    bFin.position.set(kW * 0.5 - 3.6, 47.0, -14.5);
    hq.add(bFin);

    cityRoot.add(hq);
  }

  // =========================================================================
  // 5. TIER 3 — 110m CIRCULAR STATUE PLAZA, WINGED STATUE & CRUCIFORM CATHEDRAL
  // =========================================================================
  {
    const t3Y = CITY_TIERS.tier3;
    const cathY = CITY_TIERS.cathedral;
    const drumX = STATUE_PLAZA_LOCAL.lx;
    const drumZ = STATUE_PLAZA_LOCAL.lz;
    const drumR = STATUE_PLAZA_LOCAL.r;
    const drumH = t3Y - CITY_TIERS.tier2 + 2.0;

    const drumGeo = trackGeo(applyCylinderMeterUVs(new THREE.CylinderGeometry(drumR, drumR + 2.0, drumH, 40), drumR + 1.0, drumH, UV_TILE_WALL_STONE));
    ensureWallAO(drumGeo, 0.78, 0.96);
    const t3Drum = new THREE.Mesh(drumGeo, matWallStoneAO);
    t3Drum.position.set(drumX, t3Y - drumH * 0.5, drumZ);
    cityRoot.add(t3Drum);
    const t3Cornice = new THREE.Mesh(trackGeo(applyCylinderMeterUVs(new THREE.CylinderGeometry(drumR + 1.2, drumR + 0.6, 1.2, 40), drumR + 1.0, 1.2, UV_TILE_WALL_STONE)), matStoneTrim);
    t3Cornice.position.set(drumX, t3Y - 0.6, drumZ);
    cityRoot.add(t3Cornice);
    const t3Top = new THREE.Mesh(trackGeo(applyCylinderMeterUVs(new THREE.CylinderGeometry(drumR + 0.6, drumR + 0.6, 0.55, 40), drumR + 0.6, 0.55, UV_TILE_COBBLESTONE)), matCobbleT2);
    t3Top.position.set(drumX, t3Y - 0.08, drumZ);
    cityRoot.add(t3Top);

    // 6 High-contrast crimson-and-gold banners ringing curved drum wall facing SE (+lz)
    for (const ang of [-1.08, -0.78, -0.28, 0.28, 0.78, 1.08]) {
      addBanner(drumX + Math.sin(ang) * (drumR + 2.4), t3Y - 0.2, drumZ + Math.cos(ang) * (drumR + 2.4), ang, 2.0, true, cityRoot);
    }

    // Ringing curved stone colonnade arcade — EXACT OPEN GAPS matching ALL 3 Tier 2->3 STAIRS[]!
    const stairGaps = STAIRS.filter((s) => s.from === 'tier2' && s.to === 'tier3').map((s) => ({
      ang: s.drumAngle || 0,
      halfArc: Math.asin(Math.min(0.9, (s.width * 0.5 + 1.6) / drumR)),
    }));
    const isBlockedByStairGap = (ang) => {
      for (const g of stairGaps) {
        let diff = Math.abs(ang - g.ang);
        if (diff > Math.PI) diff = Math.PI * 2 - diff;
        if (diff < g.halfArc) return true;
      }
      // Also keep NW axial exit toward Cathedral wide open!
      let diffNW = Math.abs(Math.abs(ang) - Math.PI);
      if (diffNW < 0.36) return true;
      return false;
    };
    const colCount = 36;
    for (let i = 0; i < colCount; i++) {
      const ang = ((i / colCount) * Math.PI * 2) - Math.PI;
      if (isBlockedByStairGap(ang)) continue;
      colonnadePillarRecords.push({
        x: drumX + Math.sin(ang) * (drumR - 2.6),
        y: t3Y + 4.4,
        z: drumZ + Math.cos(ang) * (drumR - 2.6),
        rotY: ang,
      });
    }
    for (const arcRot of [Math.PI * 0.28, -Math.PI * 0.72]) {
      const arcGeo = trackGeo(new THREE.TorusGeometry(drumR - 2.6, 1.05, 6, 24, Math.PI * 0.48));
      arcGeo.rotateX(Math.PI * 0.5);
      arcGeo.rotateY(arcRot);
      const arcMesh = new THREE.Mesh(arcGeo, matStoneTrim);
      arcMesh.position.set(drumX, t3Y + 8.8, drumZ);
      cityRoot.add(arcMesh);
    }

    // Circular Reflecting Pool + 8-Petal Star Pedestal + ~42m Winged Wind God Statue facing SE (+lz)
    const poolRim = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(STATUE_PLAZA_LOCAL.poolR, STATUE_PLAZA_LOCAL.poolR + 1.0, 1.15, 28)), matStoneTrim);
    poolRim.position.set(drumX, t3Y + 0.58, drumZ);
    cityRoot.add(poolRim);
    const poolWater = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(STATUE_PLAZA_LOCAL.poolR - 1.5, STATUE_PLAZA_LOCAL.poolR - 1.5, 0.35, 28)), matFountainWater);
    poolWater.position.set(drumX, t3Y + 1.05, drumZ);
    cityRoot.add(poolWater);

    // 8-petal decorative stone star island inside reflecting pool
    const starIsland = new THREE.Group();
    starIsland.position.set(drumX, t3Y + 1.18, drumZ);
    const petalGeo = trackGeo(new THREE.ConeGeometry(4.4, 14.5, 4));
    petalGeo.rotateX(Math.PI * 0.5);
    petalGeo.scale(1.0, 0.16, 1.0);
    for (let k = 0; k < 8; k++) {
      const pm = new THREE.Mesh(petalGeo, k % 2 === 0 ? matStoneTrim : matRoofTeal);
      const a = (k / 8) * Math.PI * 2;
      pm.position.set(Math.sin(a) * 9.0, 0.14, Math.cos(a) * 9.0);
      pm.rotation.y = a;
      starIsland.add(pm);
    }
    cityRoot.add(starIsland);

    const st = new THREE.Group();
    st.position.set(drumX, t3Y + 1.25, drumZ);
    const sScale = 1.68;
    const ped1 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.4 * sScale, 4.2 * sScale, 1.8 * sScale, 8)), matStone);
    ped1.position.y = 0.9 * sScale;
    st.add(ped1);
    const ped2 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.0 * sScale, 2.8 * sScale, 4.2 * sScale, 8)), matStoneDark);
    ped2.position.y = 3.7 * sScale;
    st.add(ped2);
    const robe = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.8 * sScale, 8.6 * sScale, 7)), matStatue);
    robe.position.y = 9.2 * sScale;
    st.add(robe);
    const torso = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.9 * sScale, 1.25 * sScale, 4.4 * sScale, 6)), matStatue);
    torso.position.y = 13.4 * sScale;
    st.add(torso);
    const head = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(1.05 * sScale, 1)), matStatue);
    head.position.y = 16.4 * sScale;
    st.add(head);
    const halo = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(2.0 * sScale, 0.18 * sScale, 5, 16)), matStoneTrim);
    halo.position.set(0, 16.5 * sScale, -0.65 * sScale);
    st.add(halo);
    const wingDefs = [
      [3.1, 14.2, -0.7, 0.28, 6.2, 1.8],
      [5.2, 15.6, -0.85, 0.56, 8.8, 1.9],
      [7.1, 17.6, -1.0, 0.80, 10.0, 1.7],
      [8.9, 19.6, -1.15, 1.02, 8.6, 1.2],
      [10.0, 21.6, -1.3, 1.18, 6.4, 0.9],
    ];
    for (const side of [-1, 1]) {
      for (const [wx, wy, wz, rz, len, wid] of wingDefs) {
        const feather = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(wid * 0.55 * sScale, len * sScale, 4)), matStatue);
        feather.scale.set(1.0, 1.0, 0.26);
        feather.position.set(side * wx * sScale, wy * sScale, wz * sScale);
        feather.rotation.z = side * -(Math.PI * 0.5 - rz);
        feather.rotation.y = side * -0.18;
        st.add(feather);
      }
    }
    cityRoot.add(st);
    addCityShadow(drumX, t3Y, drumZ, 12.0, 12.0);

    // -----------------------------------------------------------------------
    // CRUCIFORM GOTHIC CATHEDRAL (~88m TWIN SPIRES + 4 PINNACLES + 6 FLYING BUTTRESSES!)
    // -----------------------------------------------------------------------
    const cat = new THREE.Group();
    cat.position.set(CATHEDRAL_LOCAL.lx, cathY, CATHEDRAL_LOCAL.lz);

    // Wide stepped approach from Statue Plaza (tier3Y) up to Cathedral (cathY)
    const cRise = cathY - t3Y;
    for (let si = 0; si < 8; si++) {
      const stepY = t3Y + (si + 0.5) * (cRise / 8);
      const stepZ = -227 - si * 1.4;
      const step = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(20.0, cRise / 8 + 0.1, 1.6), 20.0, 0.5, 1.6, UV_TILE_COBBLESTONE)), matRoadMain);
      step.position.set(0, stepY, stepZ);
      cityRoot.add(step);
    }

    // Main axial nave
    const naveGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(CATHEDRAL_LOCAL.naveW, 30.0, CATHEDRAL_LOCAL.naveL), CATHEDRAL_LOCAL.naveW, 30, CATHEDRAL_LOCAL.naveL, UV_TILE_WALL_STONE));
    ensureWallAO(naveGeo, 0.82, 0.98);
    const nave = new THREE.Mesh(naveGeo, matWallStoneAO);
    nave.position.y = 15.0;
    cat.add(nave);
    const naveRoof = new THREE.Mesh(trackGeo(createGabledRoofGeometry(CATHEDRAL_LOCAL.naveW + 0.8, CATHEDRAL_LOCAL.naveL + 1.0, 13.5, 1.1)), matRoofTeal);
    naveRoof.position.y = 29.8;
    cat.add(naveRoof);

    // Cruciform Transept crossing wings (FIXED: applyVerticalAO so transept never renders black!)
    const tranGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(CATHEDRAL_LOCAL.transeptW, 27.5, CATHEDRAL_LOCAL.transeptL), CATHEDRAL_LOCAL.transeptW, 27.5, CATHEDRAL_LOCAL.transeptL, UV_TILE_WALL_STONE));
    ensureWallAO(tranGeo, 0.82, 0.98);
    const tran = new THREE.Mesh(tranGeo, matWallStoneAO);
    tran.position.set(0, 13.75, -5.0);
    cat.add(tran);
    const tranRoofGeo = trackGeo(createGabledRoofGeometry(CATHEDRAL_LOCAL.transeptL + 0.8, CATHEDRAL_LOCAL.transeptW + 1.0, 12.6, 1.05));
    tranRoofGeo.rotateY(Math.PI * 0.5);
    const tranRoof = new THREE.Mesh(tranRoofGeo, matRoofTeal);
    tranRoof.position.set(0, 27.2, -5.0);
    cat.add(tranRoof);

    // EXACT 6 FLYING BUTTRESSES (3 per flank, clearly projecting out!)
    const buttLegGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(3.6, 22.5, 2.8), 3.6, 22.5, 2.8, UV_TILE_WALL_STONE));
    const buttArmGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(8.6, 2.6, 2.0), 8.6, 2.6, 2.0, UV_TILE_WALL_STONE));
    for (const side of [-1, 1]) {
      for (const bz of CATHEDRAL_LOCAL.buttressOffsetsZ) {
        const outerPier = new THREE.Mesh(buttLegGeo, matStoneDark);
        outerPier.position.set(side * CATHEDRAL_LOCAL.buttressHalfSpan, 11.25, bz);
        cat.add(outerPier);
        const pierCap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(2.1, 6.0, 4)), matRoofTeal);
        pierCap.rotation.y = Math.PI * 0.25;
        pierCap.position.set(side * CATHEDRAL_LOCAL.buttressHalfSpan, 25.2, bz);
        cat.add(pierCap);
        const archArm = new THREE.Mesh(buttArmGeo, matStoneTrim);
        archArm.position.set(side * (CATHEDRAL_LOCAL.buttressHalfSpan - 4.2), 21.0, bz);
        archArm.rotation.z = side * -0.45;
        cat.add(archArm);
      }
      for (const lzOff of [-16.0, 6.0, 22.0]) {
        const lg = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(3.8, 13.5)), matLancetGlass);
        lg.position.set(side * (CATHEDRAL_LOCAL.naveW * 0.5 + 0.18), 18.0, lzOff);
        lg.rotation.y = side * Math.PI * 0.5;
        cat.add(lg);
      }
    }

    // SE-facing facade (+lz): grand portal, rose window & 2 slender ~88m belltowers/spires
    const portal = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(11.4, 13.6, 4.6), 11.4, 13.6, 4.6, UV_TILE_WALL_STONE)), matStoneDark);
    portal.position.set(0, 6.8, CATHEDRAL_LOCAL.naveL * 0.5 + 1.0);
    cat.add(portal);
    const door = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.4, 10.2, 5.2)), matTunnelDark);
    door.position.set(0, 5.1, CATHEDRAL_LOCAL.naveL * 0.5 + 1.1);
    cat.add(door);
    const rose = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(11.2, 11.2)), matRoseWindow);
    rose.position.set(0, 22.5, CATHEDRAL_LOCAL.naveL * 0.5 + 0.28);
    cat.add(rose);

    for (const side of [-1, 1]) {
      const tx = side * 13.4;
      const tz = CATHEDRAL_LOCAL.naveL * 0.5 - 5.2;
      const towerGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(9.6, 52.0, 9.6), 9.6, 52, 9.6, UV_TILE_WALL_STONE));
      ensureWallAO(towerGeo, 0.82, 0.99);
      const tower = new THREE.Mesh(towerGeo, matWallStoneAO);
      tower.position.set(tx, 26.0, tz);
      cat.add(tower);
      const trim = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(10.8, 1.9, 10.8), 10.8, 1.9, 10.8, UV_TILE_WALL_STONE)), matStoneTrim);
      trim.position.set(tx, 52.5, tz);
      cat.add(trim);
      const spire = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(6.2, 30.0, 8)), matRoofTeal);
      spire.position.set(tx, 68.0, tz);
      cat.add(spire);
      const needle = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.16, 0.52, 9.0, 5)), matGoldTrim);
      needle.position.set(tx, 84.5, tz);
      cat.add(needle);
      const bellWin = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(3.0, 12.2)), matLancetGlass);
      bellWin.position.set(tx, 42.5, tz + 4.92);
      cat.add(bellWin);

      // 2 slender corner pinnacles per facade tower (total 4 pinnacles!)
      for (const pxOff of [-4.6, 4.6]) {
        const pin = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.1, 9.5, 4)), matStoneTrim);
        pin.position.set(tx + pxOff, 57.5, tz + 4.4);
        cat.add(pin);
      }
    }

    // NW semicircular apse overlooking deep Cider Lake — WITH stained-glass lancets, cornice rings & vertical pilasters!
    const apseCenterZ = -CATHEDRAL_LOCAL.naveL * 0.5 - 2.0;
    const apseR = 11.5;
    const apseGeo = trackGeo(applyCylinderMeterUVs(new THREE.CylinderGeometry(apseR, apseR, 25.0, 20), apseR, 25.0, UV_TILE_WALL_STONE));
    ensureWallAO(apseGeo, 0.82, 0.98);
    const apse = new THREE.Mesh(apseGeo, matWallStoneAO);
    apse.position.set(0, 12.5, apseCenterZ);
    cat.add(apse);

    // Horizontal stone cornice bands framing apse elevation
    for (const cy of [4.2, 13.4, 24.4]) {
      const band = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(apseR + 0.55, apseR + 0.55, 0.95, 20)), matStoneTrim);
      band.position.set(0, cy, apseCenterZ);
      cat.add(band);
    }
    // Vertical engaged pilasters & tall arched stained-glass lancet windows wrapping the curved NW apse
    for (let k = -3; k <= 3; k++) {
      const ang = Math.PI + k * 0.38;
      const sinA = Math.sin(ang);
      const cosA = Math.cos(ang);
      const pilaster = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.15, 24.5, 1.15)), matStoneDark);
      pilaster.position.set(sinA * (apseR + 0.15), 12.25, apseCenterZ + cosA * (apseR + 0.15));
      pilaster.rotation.y = ang;
      cat.add(pilaster);
      if (k < 3) {
        const wAng = Math.PI + (k + 0.5) * 0.38;
        const winR = apseR + 0.24;
        const win = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(2.6, 10.6)), matLancetGlass);
        win.position.set(Math.sin(wAng) * winR, 14.4, apseCenterZ + Math.cos(wAng) * winR);
        win.rotation.y = wAng;
        cat.add(win);
        const wFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.1, 11.2, 0.35)), matStoneTrim);
        wFrame.position.set(Math.sin(wAng) * (apseR + 0.04), 14.4, apseCenterZ + Math.cos(wAng) * (apseR + 0.04));
        wFrame.rotation.y = wAng;
        cat.add(wFrame);
      }
    }

    const apseCap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(12.2, 13.0, 20)), matRoofTeal);
    apseCap.position.set(0, 31.2, apseCenterZ);
    cat.add(apseCap);
    const apseSpire = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(3.6, 22.0, 6)), matRoofCathedralSlate);
    apseSpire.position.set(0, 51.0, -5.0);
    cat.add(apseSpire);

    // Continuous Curved Stone Parapet/Balustrade (height 1.3m) with coping cap & lantern piers every ~9.5m!
    const promFrontZ = CATHEDRAL_PROMONTORY_LOCAL[2].lz; // -365
    const promHalfW = Math.abs(CATHEDRAL_PROMONTORY_LOCAL[0].lx); // 55
    const matLanternGlow = trackMat(new THREE.MeshBasicMaterial({ color: 0xffe49e }));
    const curvePts = [];
    const segs = 16;
    for (let i = 0; i <= segs; i++) {
      const ang = -Math.PI * 0.5 + (i / segs) * Math.PI;
      curvePts.push({
        x: Math.sin(ang) * (promHalfW - 1.2),
        z: promFrontZ - 6.0 - Math.cos(ang) * 44.0,
      });
    }
    for (let i = 0; i < segs; i++) {
      const a = curvePts[i];
      const b = curvePts[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      const yaw = Math.atan2(dx, dz);
      const wall = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(1.35, 1.3, len + 0.35), 1.35, 1.3, len, UV_TILE_WALL_STONE)), matStoneTrim);
      wall.position.set((a.x + b.x) * 0.5, cathY + 0.65, (a.z + b.z) * 0.5);
      wall.rotation.y = yaw;
      cityRoot.add(wall);
      const coping = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.68, 0.28, len + 0.45)), matStoneDark);
      coping.position.set((a.x + b.x) * 0.5, cathY + 1.38, (a.z + b.z) * 0.5);
      coping.rotation.y = yaw;
      cityRoot.add(coping);
    }
    // Square stone piers with warm emissive lanterns every ~9-10m
    for (let i = 0; i <= segs; i += 2) {
      const p = curvePts[i];
      const pier = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.85, 2.35, 1.85)), matStoneDark);
      pier.position.set(p.x, cathY + 1.18, p.z);
      cityRoot.add(pier);
      const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.15, 0.3, 2.15)), matStoneTrim);
      cap.position.set(p.x, cathY + 2.45, p.z);
      cityRoot.add(cap);
      if (i % 4 === 0 || i === segs) {
        if (deferLanterns) {
          parapetPierLamps.push({ x: p.x, y: cathY + 2.60, z: p.z, mount: 'pier' });
          legacyArchLampsRemoved++;
        } else {
          const post = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 1.5, 0.28)), matStoneDark);
          post.position.set(p.x, cathY + 3.3, p.z);
          cityRoot.add(post);
          const lamp = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.66, 0.78, 0.66)), matLanternGlow);
          lamp.position.set(p.x, cathY + 4.2, p.z);
          cityRoot.add(lamp);
        }
      }
    }
    // Side balustrades connecting seamlessly from promontory front corners to curved parapet
    const sideRailLen = Math.abs(CATHEDRAL_PROMONTORY_LOCAL[0].lz - promFrontZ) + 6.0;
    const sideRailMidZ = (CATHEDRAL_PROMONTORY_LOCAL[0].lz + (promFrontZ - 6.0)) * 0.5;
    for (const side of [-1, 1]) {
      const sideRail = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(1.35, 1.3, sideRailLen), 1.35, 1.3, sideRailLen, UV_TILE_WALL_STONE)), matStoneTrim);
      sideRail.position.set(side * (promHalfW - 1.2), cathY + 0.65, sideRailMidZ);
      cityRoot.add(sideRail);
      const sideCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.68, 0.28, sideRailLen + 0.3)), matStoneDark);
      sideCap.position.set(side * (promHalfW - 1.2), cathY + 1.38, sideRailMidZ);
      cityRoot.add(sideCap);
      for (let pz = CATHEDRAL_PROMONTORY_LOCAL[0].lz - 12; pz >= promFrontZ - 6; pz -= 28) {
        const sp = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.85, 2.35, 1.85)), matStoneDark);
        sp.position.set(side * (promHalfW - 1.2), cathY + 1.18, pz);
        cityRoot.add(sp);
        if (deferLanterns) {
          parapetPierLamps.push({ x: side * (promHalfW - 1.2), y: cathY + 2.36, z: pz, mount: 'pier' });
          legacyArchLampsRemoved++;
        } else {
          const lp = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.62, 0.72, 0.62)), matLanternGlow);
          lp.position.set(side * (promHalfW - 1.2), cathY + 2.75, pz);
          cityRoot.add(lp);
        }
      }
    }

    // Rear Cathedral Courtyard Plaza: concentric flagstone rings, central memorial fountain, benches, 6 flowerbeds!
    const courtZ = -372;
    const outerRing = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(28.0, 28.0, 0.22, 24)), matStoneTrim);
    outerRing.position.set(0, cathY + 0.08, courtZ);
    cityRoot.add(outerRing);
    const midRing = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(19.5, 19.5, 0.28, 24)), matRoadMain);
    midRing.position.set(0, cathY + 0.11, courtZ);
    cityRoot.add(midRing);
    const innerRing = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(10.5, 10.5, 0.34, 20)), matStoneDark);
    innerRing.position.set(0, cathY + 0.14, courtZ);
    cityRoot.add(innerRing);

    // Central small round memorial fountain
    const fBasin = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(5.2, 5.8, 1.2, 16)), matStoneTrim);
    fBasin.position.set(0, cathY + 0.6, courtZ);
    const fWater = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(4.4, 4.4, 0.25, 16)), trackMat(new THREE.MeshBasicMaterial({ color: 0x54a6b8 })));
    fWater.position.set(0, cathY + 1.08, courtZ);
    const fCol = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.95, 1.25, 3.6, 10)), matStoneDark);
    fCol.position.set(0, cathY + 2.3, courtZ);
    const fUrn = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.75, 0.85, 0.9, 10)), matStoneTrim);
    fUrn.position.set(0, cathY + 4.3, courtZ);
    const fFinial = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.65, 0)), matGoldTrim);
    fFinial.position.set(0, cathY + 5.25, courtZ);
    cityRoot.add(fBasin, fWater, fCol, fUrn, fFinial);

    // Curved stone benches flanking the fountain courtyard
    for (let b = 0; b < 4; b++) {
      const ba = (b * Math.PI) / 2 + Math.PI / 4;
      const bench = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.6, 0.72, 1.35)), matStoneTrim);
      bench.position.set(Math.sin(ba) * 14.2, cathY + 0.42, courtZ + Math.cos(ba) * 14.2);
      bench.rotation.y = ba;
      cityRoot.add(bench);
    }

    // 6 stone-rimmed flowerbeds filled with lush HD-2D leaf-card flower shrubs
    const matBedSoil = trackMat(new THREE.MeshLambertMaterial({ color: 0x415232 }));
    const cathShrubPlacements = [];
    const cathGrassTufts = [];
    const bedSpots = [
      [-34, -342], [34, -342], [-32, -370], [32, -370], [-20, -396], [20, -396],
    ];
    bedSpots.forEach(([bx, bz], bi) => {
      const rim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.2, 0.75, 4.4)), matStoneDark);
      rim.position.set(bx, cathY + 0.35, bz);
      const soil = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.2, 0.65, 3.4)), matBedSoil);
      soil.position.set(bx, cathY + 0.45, bz);
      cityRoot.add(rim, soil);
      for (let f = 0; f < 4; f++) {
        cathShrubPlacements.push({
          x: bx - 2.3 + f * 1.55,
          y: cathY + 0.72,
          z: bz + (f % 2 === 0 ? -0.55 : 0.55),
          scale: 0.62 + ((bi + f) % 3) * 0.12,
          rot: (bi + f) * 1.3,
          variant: (bi + f) % 3 === 0 ? 'shrubWhite' : (bi + f) % 3 === 1 ? 'shrubCrimson' : 'shrubGreen',
        });
      }
    });

    // Cathedral courtyard varied-species HD-2D leaf-card trees + rounded hedge rows (ZERO lollipops/boxes!)
    const cathTreeSpecs = [
      { x: -42, z: -268, scale: 1.38, species: 'oak', rot: 0.4 },
      { x: -39, z: -316, scale: 1.16, species: 'whiteBlossom', rot: 2.1 },
      { x: -44, z: -358, scale: 1.46, species: 'oak', rot: 3.8 },
      { x: 43, z: -282, scale: 1.22, species: 'autumnGold', rot: 1.4 },
      { x: 38, z: -332, scale: 1.48, species: 'oak', rot: 4.5 },
      { x: 42, z: -378, scale: 1.04, species: 'blossom', rot: 5.2 },
      { x: -16, z: -408, scale: 0.98, species: 'jacaranda', rot: 2.9 },
    ];
    for (const ct of cathTreeSpecs) {
      cathGrassTufts.push(
        { x: ct.x + 0.85, y: cathY + 0.04, z: ct.z + 0.55, scale: 1.05, rot: ct.rot },
        { x: ct.x - 0.80, y: cathY + 0.04, z: ct.z - 0.60, scale: 0.92, rot: ct.rot + 1.8 }
      );
    }
    // Rounded leaf-card hedge rows hugging cathedral flanking walls
    for (const side of [-1, 1]) {
      for (let hz = -312; hz <= -280; hz += 2.6) {
        cathShrubPlacements.push({
          x: side * 34.0,
          y: cathY + 0.04,
          z: hz,
          scale: 1.26,
          rot: hz * 0.4,
          variant: 'shrubGreen',
        });
      }
    }
    const hd2dCathFoliage = createHD2DTreeBatchSystem(
      cathTreeSpecs.map((ct) => ({ x: ct.x, y: cathY, z: ct.z, scale: ct.scale, species: ct.species, rot: ct.rot })),
      {
        name: 'hd2d_cathedral_trees',
        shrubs: cathShrubPlacements,
        grassTufts: cathGrassTufts,
        cullTier: 'far',
      }
    );
    cityRoot.add(hd2dCathFoliage.group);
    disposables.push(hd2dCathFoliage);

    cityRoot.add(cat);
  }

  // Sections 6–9 (Windrise Great Banyan, Springvale, Dawn Winery, Watchpost Checkpoint)
  // are now owned exclusively by `src/giantBanyan.js` and `src/exteriorArchitecture.js`
  // to eliminate duplicate overlapping geometry.
  void zoneWindrise;
  void zoneSpringvale;
  void zoneWinery;
  void zoneWatchpost;
  void VILLAGES;
  void WINDRISE_TREE;
  void addTudorHouse;
  void addMarketStall;
  void addWatchtower;

  // =========================================================================
  // 10. INSTANCED BATCHING (Global Silhouettes + Per-Zone Micro-Prop LOD!)
  // =========================================================================
  const dummy = new THREE.Object3D();

  // -------------------------------------------------------------------------
  // InstancedMesh batching for ALL 4-tier fortress wall details & outer foliage!
  // -------------------------------------------------------------------------
  if (wallButtressRecords.length > 0) {
    // Battered vertical buttress: 1.1m wide, projecting +0.55m outward from curtain wall face
    const geo = trackGeo(createButtressGeo(1.1, 1.1, 0.62));
    applyVerticalAO(geo, 0.76, 0.96);
    const im = markArchMacro(new THREE.InstancedMesh(geo, matWallStoneAO, wallButtressRecords.length), 'wall_buttresses_macro');
    for (let i = 0; i < wallButtressRecords.length; i++) {
      const b = wallButtressRecords[i];
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.rotY, 0);
      dummy.scale.set(1, b.sy, 1);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    cityRoot.add(im);
  }

  if (wallStringcourseRecords.length > 0) {
    // Horizontal stone stringcourse molding (+0.22m overhang) below corbel line
    const geo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(1.0, 0.44, 0.44), 6.0, 0.44, 0.44, UV_TILE_WALL_STONE));
    const im = markArchDetail(new THREE.InstancedMesh(geo, matStoneTrim, wallStringcourseRecords.length), 'wall_stringcourse_detail');
    for (let i = 0; i < wallStringcourseRecords.length; i++) {
      const sc = wallStringcourseRecords[i];
      dummy.position.set(sc.x, sc.y, sc.z);
      dummy.rotation.set(0, sc.rotY, 0);
      dummy.scale.set(sc.len, 1, 1);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    cityRoot.add(im);
  }

  if (wallArrowSlitRecords.length > 0) {
    const geo = trackGeo(new THREE.BoxGeometry(0.75, 3.6, 0.3));
    const im = markArchDetail(new THREE.InstancedMesh(geo, matDarkRecess, wallArrowSlitRecords.length), 'wall_arrowslit_detail');
    for (let i = 0; i < wallArrowSlitRecords.length; i++) {
      const a = wallArrowSlitRecords[i];
      dummy.position.set(a.x, a.y, a.z);
      dummy.rotation.set(0, a.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    cityRoot.add(im);
  }

  if (wallCorbelRecords.length > 0) {
    const geo = trackGeo(new THREE.BoxGeometry(0.58, 1.15, 1.05));
    applyVerticalAO(geo, 0.76, 0.96);
    const im = markArchDetail(new THREE.InstancedMesh(geo, matWallStoneAO, wallCorbelRecords.length), 'wall_corbels_detail');
    for (let i = 0; i < wallCorbelRecords.length; i++) {
      const c = wallCorbelRecords[i];
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(0, c.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    cityRoot.add(im);
  }

  if (wallMachSlotRecords.length > 0) {
    const geo = trackGeo(new THREE.BoxGeometry(0.82, 0.85, 0.55));
    const im = markArchDetail(new THREE.InstancedMesh(geo, matDarkRecess, wallMachSlotRecords.length), 'wall_machicolation_detail');
    for (let i = 0; i < wallMachSlotRecords.length; i++) {
      const m = wallMachSlotRecords[i];
      dummy.position.set(m.x, m.y, m.z);
      dummy.rotation.set(0, m.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    cityRoot.add(im);
  }

  if (wallMerlonRecords.length > 0) {
    const geo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(2.6, 2.2, 1.75), 2.6, 2.2, 1.75, UV_TILE_WALL_STONE));
    applyVerticalAO(geo, 0.84, 1.0);
    const im = markArchMacro(new THREE.InstancedMesh(geo, matWallStoneAO, wallMerlonRecords.length), 'wall_merlons_macro');
    for (let i = 0; i < wallMerlonRecords.length; i++) {
      const m = wallMerlonRecords[i];
      dummy.position.set(m.x, m.y, m.z);
      dummy.rotation.set(0, m.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    cityRoot.add(im);
  }

  // InstancedMesh Multi-Story Wooden Scaffolding (poles + plank decks)
  if (scaffoldPoleRecords.length > 0) {
    const pGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.28, 1.0, 5));
    const pIM = new THREE.InstancedMesh(pGeo, matScaffoldWood, scaffoldPoleRecords.length);
    for (let i = 0; i < scaffoldPoleRecords.length; i++) {
      const p = scaffoldPoleRecords[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, p.h, 1);
      dummy.updateMatrix();
      pIM.setMatrixAt(i, dummy.matrix);
    }
    pIM.instanceMatrix.needsUpdate = true;
    cityRoot.add(pIM);
  }
  if (scaffoldDeckRecords.length > 0) {
    const dGeo = trackGeo(new THREE.BoxGeometry(1.0, 0.34, 1.0));
    const dIM = new THREE.InstancedMesh(dGeo, matWoodDark, scaffoldDeckRecords.length);
    for (let i = 0; i < scaffoldDeckRecords.length; i++) {
      const d = scaffoldDeckRecords[i];
      dummy.position.set(d.x, d.y, d.z);
      dummy.rotation.set(0, d.rotY, 0);
      dummy.scale.set(d.sx, 1, d.sz);
      dummy.updateMatrix();
      dIM.setMatrixAt(i, dummy.matrix);
    }
    dIM.instanceMatrix.needsUpdate = true;
    cityRoot.add(dIM);
  }

  // InstancedMesh Curved Stone Colonnade Pillars around Tier 3 Cathedral Plaza
  if (colonnadePillarRecords.length > 0) {
    const cGeo = trackGeo(applyCylinderMeterUVs(new THREE.CylinderGeometry(1.05, 1.25, 8.8, 8), 1.15, 8.8, UV_TILE_WALL_STONE));
    const cIM = new THREE.InstancedMesh(cGeo, matStone, colonnadePillarRecords.length);
    for (let i = 0; i < colonnadePillarRecords.length; i++) {
      const c = colonnadePillarRecords[i];
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(0, c.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      cIM.setMatrixAt(i, dummy.matrix);
    }
    cIM.instanceMatrix.needsUpdate = true;
    cityRoot.add(cIM);
  }

  if (wallCapstoneRecords.length > 0) {
    // Beveled stone merlon cap overhanging +0.10m on each side of 2.6×1.75m merlons
    const geo = trackGeo(createBeveledCapGeo(2.80, 0.44, 1.95, 0.08));
    const im = markArchDetail(new THREE.InstancedMesh(geo, matStoneTrim, wallCapstoneRecords.length), 'wall_merlon_caps_detail');
    for (let i = 0; i < wallCapstoneRecords.length; i++) {
      const c = wallCapstoneRecords[i];
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(0, c.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    cityRoot.add(im);
  }

  // Outer-wall lush green HD-2D leaf-card trees & thick round shrubs (unified factory!)
  if (outerTreeRecords.length > 0 || outerBushRecords.length > 0) {
    const outerSpeciesCycle = ['oak', 'oak', 'autumnGold', 'oak', 'whiteBlossom', 'pine'];
    const hd2dOuterFoliage = createHD2DTreeBatchSystem(
      outerTreeRecords.map((t, i) => ({
        x: t.x,
        y: t.y,
        z: t.z,
        scale: (t.s || 1.1) * 0.96,
        rot: t.rot || 0,
        species: outerSpeciesCycle[i % outerSpeciesCycle.length],
      })),
      {
        name: 'hd2d_outer_wall_trees',
        shrubs: outerBushRecords.map((b, i) => ({
          x: b.x,
          y: b.y - 0.55,
          z: b.z,
          scale: Math.max(0.85, Math.min(1.55, b.s || 1.1)),
          rot: b.rot || 0,
          variant: i % 5 === 0 ? 'shrubWhite' : 'shrubGreen',
        })),
        cullTier: 'far',
      }
    );
    cityRoot.add(hd2dOuterFoliage.group);
    disposables.push(hd2dOuterFoliage);
  }

  if (outerBoulderRecords.length > 0) {
    const rGeo = trackGeo(new THREE.DodecahedronGeometry(1.1, 0));
    const rIM = new THREE.InstancedMesh(rGeo, matOuterBoulder, outerBoulderRecords.length);
    for (let i = 0; i < outerBoulderRecords.length; i++) {
      const r = outerBoulderRecords[i];
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.set(r.rot * 0.3, r.rot, r.rot * 0.2);
      dummy.scale.set(r.s, r.s * 0.65, r.s * 0.9);
      dummy.updateMatrix();
      rIM.setMatrixAt(i, dummy.matrix);
    }
    rIM.instanceMatrix.needsUpdate = true;
    cityRoot.add(rIM);
  }

  if (parapetRecords.length > 0) {
    const geo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const im = new THREE.InstancedMesh(geo, matStone, parapetRecords.length);
    for (let i = 0; i < parapetRecords.length; i++) {
      const p = parapetRecords[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(p.sx, p.sy, p.sz);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    cityRoot.add(im);
  }
  void battlementRecords;

  // Shared merged picket fence geometry
  const fenceGeo = (() => {
    const parts = [];
    const postL = new THREE.BoxGeometry(0.28, 1.5, 0.28); postL.translate(-2.4, 0.65, 0); parts.push(postL);
    const postR = new THREE.BoxGeometry(0.28, 1.5, 0.28); postR.translate(2.4, 0.65, 0); parts.push(postR);
    const railT = new THREE.BoxGeometry(5.1, 0.16, 0.14); railT.translate(0, 1.08, 0); parts.push(railT);
    const railB = new THREE.BoxGeometry(5.1, 0.16, 0.14); railB.translate(0, 0.42, 0); parts.push(railB);
    for (const px of [-1.2, 0, 1.2]) {
      const pk = new THREE.BoxGeometry(0.18, 1.25, 0.12); pk.translate(px, 0.65, 0); parts.push(pk);
    }
    const mg = trackGeo(mergeGeometries(parts, false));
    parts.forEach((g) => g.dispose());
    return mg;
  })();

  const postGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.18, 4.4, 5)); postGeo.translate(0, 2.2, 0);
  const headGeo = trackGeo(new THREE.BoxGeometry(0.72, 0.85, 0.72)); headGeo.translate(0, 4.7, 0);
  const barrelGeo = trackGeo(new THREE.CylinderGeometry(0.55, 0.52, 1.28, 7)); barrelGeo.translate(0, 0.64, 0);
  const crateGeo = trackGeo(new THREE.BoxGeometry(1.15, 1.05, 1.15)); crateGeo.translate(0, 0.52, 0);
  const vineGeo = trackGeo(new THREE.PlaneGeometry(3.8, 3.2)); vineGeo.translate(0, 1.6, 0);
  const flowerBoxGeo = trackGeo(new THREE.BoxGeometry(3.2, 0.78, 1.35)); flowerBoxGeo.translate(0, 0.39, 0);
  const flowerBushGeo = trackGeo(new THREE.BoxGeometry(2.8, 0.52, 1.05)); flowerBushGeo.translate(0, 0.88, 0);
  const bushMat = trackMat(new THREE.MeshLambertMaterial({ color: 0x5ea34b }));
  const pumpkinGeo = trackGeo(new THREE.DodecahedronGeometry(0.68, 0));

  const zoneLampPositions = [];
  for (const z of microZones) {
    if (z.lamps.length > 0) {
      for (let i = 0; i < z.lamps.length; i++) zoneLampPositions.push(z.lamps[i]);
      if (deferLanterns) {
        legacyArchLampsRemoved += z.lamps.length;
      } else {
        const pIM = new THREE.InstancedMesh(postGeo, matLanternPost, z.lamps.length);
        const hIM = new THREE.InstancedMesh(headGeo, matLampGlow, z.lamps.length);
        for (let i = 0; i < z.lamps.length; i++) {
          const l = z.lamps[i];
          dummy.position.set(l.x, l.y, l.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
          pIM.setMatrixAt(i, dummy.matrix); hIM.setMatrixAt(i, dummy.matrix);
        }
        pIM.instanceMatrix.needsUpdate = true; hIM.instanceMatrix.needsUpdate = true;
        z.group.add(pIM, hIM);
      }
    }
    if (z.barrels.length > 0) {
      const im = new THREE.InstancedMesh(barrelGeo, matBarrel, z.barrels.length);
      z.barrels.forEach((b, i) => { dummy.position.set(b.x, b.y, b.z); dummy.rotation.set(0, i * 0.7, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); });
      im.instanceMatrix.needsUpdate = true; z.group.add(im);
    }
    if (z.crates.length > 0) {
      const im = new THREE.InstancedMesh(crateGeo, matCrate, z.crates.length);
      z.crates.forEach((c, i) => { dummy.position.set(c.x, c.y, c.z); dummy.rotation.set(0, i * 0.5, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); });
      im.instanceMatrix.needsUpdate = true; z.group.add(im);
    }
    if (z.fences.length > 0) {
      const im = new THREE.InstancedMesh(fenceGeo, matFence, z.fences.length);
      z.fences.forEach((f, i) => { dummy.position.set(f.x, f.y, f.z); dummy.rotation.set(0, f.rotY, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); });
      im.instanceMatrix.needsUpdate = true; z.group.add(im);
    }
    if (z.vines.length > 0) {
      const im = new THREE.InstancedMesh(vineGeo, matGrapevine, z.vines.length);
      z.vines.forEach((v, i) => { dummy.position.set(v.x, v.y, v.z); dummy.rotation.set(0, v.rotY, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); });
      im.instanceMatrix.needsUpdate = true; z.group.add(im);
    }
    if (z.flowers.length > 0) {
      const im1 = new THREE.InstancedMesh(flowerBoxGeo, matStoneDark, z.flowers.length);
      const im2 = new THREE.InstancedMesh(flowerBushGeo, bushMat, z.flowers.length);
      const petalGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.24, 0.32));
      const petalMat = trackMat(new THREE.MeshLambertMaterial({ color: 0xffffff }));
      const imPetals = new THREE.InstancedMesh(petalGeo, petalMat, z.flowers.length * 4);
      const pCols = [new THREE.Color(0xffe169), new THREE.Color(0xfff8e6), new THREE.Color(0xf26d6d), new THREE.Color(0x93d4ff)];
      z.flowers.forEach((f, i) => {
        dummy.position.set(f.x, f.y, f.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
        im1.setMatrixAt(i, dummy.matrix);
        im2.setMatrixAt(i, dummy.matrix);
        for (let k = 0; k < 4; k++) {
          const ox = -0.95 + k * 0.63 + ((i + k) % 2 ? 0.08 : -0.08);
          const oz = (k % 2 === 0 ? -0.22 : 0.24);
          dummy.position.set(f.x + ox, f.y + 1.22, f.z + oz);
          dummy.rotation.set(0, (i + k) * 0.7, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          imPetals.setMatrixAt(i * 4 + k, dummy.matrix);
          imPetals.setColorAt(i * 4 + k, pCols[(i + k) % pCols.length]);
        }
      });
      im1.instanceMatrix.needsUpdate = true;
      im2.instanceMatrix.needsUpdate = true;
      imPetals.instanceMatrix.needsUpdate = true;
      if (imPetals.instanceColor) imPetals.instanceColor.needsUpdate = true;
      z.group.add(im1, im2, imPetals);
    }
    if (z.pumpkins.length > 0) {
      const im = new THREE.InstancedMesh(pumpkinGeo, matPumpkin, z.pumpkins.length);
      z.pumpkins.forEach((p, i) => { dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(0, i * 1.1, 0); dummy.scale.set(1.1, 0.85, 1.1); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); });
      im.instanceMatrix.needsUpdate = true; z.group.add(im);
    }
  }

  // Grounded soft blob shadows under all structures (1 InstancedMesh)
  if (blobShadowRecords.length > 0) {
    const geo = trackGeo(new THREE.PlaneGeometry(2, 2));
    geo.rotateX(-Math.PI * 0.5);
    const im = new THREE.InstancedMesh(geo, matBlobShadow, blobShadowRecords.length);
    for (let i = 0; i < blobShadowRecords.length; i++) {
      const s = blobShadowRecords[i];
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(s.rx, 1, s.rz);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    silhouetteGroup.add(im);
  }
  if (cityBlobShadowRecords.length > 0) {
    const geo = trackGeo(new THREE.PlaneGeometry(2, 2));
    geo.rotateX(-Math.PI * 0.5);
    const im = new THREE.InstancedMesh(geo, matBlobShadow, cityBlobShadowRecords.length);
    for (let i = 0; i < cityBlobShadowRecords.length; i++) {
      const s = cityBlobShadowRecords[i];
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(s.rx, 1, s.rz);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    cityRoot.add(im);
  }

  // Rising white pixel chimney smoke cubes (1 InstancedMesh!)
  if (chimneyOrigins.length > 0) {
    for (let i = 0; i < chimneyOrigins.length; i++) {
      const o = chimneyOrigins[i];
      for (let p = 0; p < 3; p++) {
        smokeItems.push({ origin: o, offset: p / 3 + i * 0.17 });
      }
    }
    const smokeGeo = trackGeo(new THREE.BoxGeometry(1.15, 1.15, 1.15));
    const smokeMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf4f5f0, transparent: true, opacity: 0.6 }));
    smokeIM = new THREE.InstancedMesh(smokeGeo, smokeMat, smokeItems.length);
    silhouetteGroup.add(smokeIM);
  }

  function syncAtmosphere(preset, windStrength) {
    cityInterior.syncAtmosphere(preset, windStrength);
    matBanner.uniforms.uWindStrength.value = windStrength;
    matBanner.uniforms.uFogColor.value.copy(preset.fogColor);
    matBanner.uniforms.uFogDensity.value = preset.fogDensity;
    matBannerCrimson.uniforms.uWindStrength.value = windStrength;
    matBannerCrimson.uniforms.uFogColor.value.copy(preset.fogColor);
    matBannerCrimson.uniforms.uFogDensity.value = preset.fogDensity;

    if (preset.id === 'night') {
      matTudorLit.emissiveIntensity = 1.45;
      matLampGlow.color.set('#ffebaa');
      matEmberGlow.color.set('#ffb84d');
      matFountainWater.color.set('#3ca8bd');
    } else if (preset.id === 'golden') {
      matTudorLit.emissiveIntensity = 0.85;
      matLampGlow.color.set('#ffe499');
      matEmberGlow.color.set('#ffa33d');
      matFountainWater.color.set('#5ec4bd');
    } else if (preset.id === 'morning') {
      matTudorLit.emissiveIntensity = 0.28;
      matLampGlow.color.set('#ffd97d');
      matEmberGlow.color.set('#ff9933');
      matFountainWater.color.set('#52c4c7');
    } else {
      matTudorLit.emissiveIntensity = 0.14;
      matLampGlow.color.set('#ffcf6b');
      matEmberGlow.color.set('#ff8c2b');
      matFountainWater.color.set('#52c4c7');
    }
  }

  function update(elapsedTime, windStrength, camPos) {
    cityInterior.update(elapsedTime, windStrength, camPos);
    for (let i = 0; i < animatedWindmills.length; i++) {
      const wm = animatedWindmills[i];
      wm.hub.rotation.z = wm.phase + elapsedTime * wm.speed * (0.45 + 0.55 * windStrength);
    }
    for (let i = 0; i < animatedWindVanes.length; i++) {
      const wv = animatedWindVanes[i];
      wv.hub.rotation.y = wv.phase + elapsedTime * wv.speed * (0.35 + 0.65 * windStrength);
    }

    matBanner.uniforms.uTime.value = elapsedTime;
    matBanner.uniforms.uWindStrength.value = windStrength;
    matBannerCrimson.uniforms.uTime.value = elapsedTime;
    matBannerCrimson.uniforms.uWindStrength.value = windStrength;

    for (let i = 0; i < pulsingGlows.length; i++) {
      const g = pulsingGlows[i];
      g.mesh.position.y = g.baseY + Math.sin(elapsedTime * g.speed + i) * g.amp;
    }

    if (smokeIM) {
      for (let i = 0; i < smokeItems.length; i++) {
        const s = smokeItems[i];
        const t = (elapsedTime * 0.16 + s.offset) % 1.0;
        dummy.position.set(
          s.origin.x + t * 2.8 * (0.5 + windStrength * 0.5),
          s.origin.y + t * 6.5,
          s.origin.z + Math.sin(elapsedTime + i) * 0.35
        );
        dummy.rotation.set(0, 0, 0);
        const sc = (0.45 + t * 1.2) * (1.0 - t * 0.65);
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        smokeIM.setMatrixAt(i, dummy.matrix);
      }
      smokeIM.instanceMatrix.needsUpdate = true;
    }

    // Per-zone micro-prop LOD toggle (PROP_LOD_RADIUS = 280m from zone rim!)
    if (camPos) {
      for (let i = 0; i < microZones.length; i++) {
        const z = microZones[i];
        const d = Math.hypot(camPos.x - z.x, camPos.z - z.z);
        z.group.visible = d < PROP_LOD_RADIUS + z.radius;
      }
      const dCity = Math.hypot(camPos.x - CITY_WORLD_CENTER.x, camPos.z - CITY_WORLD_CENTER.z);
      cityGround.microGroup.visible = dCity < PROP_LOD_RADIUS + 200;
    }
  }

  function dispose() {
    cityGround.dispose();
    cityInterior.dispose();
    for (const d of disposables) d.dispose();
  }

  function computeArchAudit() {
    let vertexColorAttributeMatched = true;
    let worldSpaceUvApplied = false;
    let macroCount = 0;
    let detailCount = 0;
    let checkedMeshes = 0;

    root.traverse((obj) => {
      if (!obj || !obj.isMesh) return;
      const geo = obj.geometry;
      const mat = obj.material;
      if (!geo || !mat || Array.isArray(mat)) return;
      checkedMeshes++;
      if (obj.userData?.bucket === 'macro' || obj.userData?.macro === true) macroCount++;
      if (obj.userData?.bucket === 'detail' || obj.userData?.detail === true) detailCount++;

      const matHasVC = Boolean(mat.vertexColors);
      const geoHasVC = Boolean(geo.attributes?.color);
      if (matHasVC && !geoHasVC) {
        vertexColorAttributeMatched = false;
      }

      const uv = geo.attributes?.uv;
      if (uv && !worldSpaceUvApplied) {
        for (let i = 0; i < Math.min(uv.count, 32); i++) {
          if (Math.abs(uv.getX(i)) > 1.05 || Math.abs(uv.getY(i)) > 1.05) {
            worldSpaceUvApplied = true;
            break;
          }
        }
      }
    });

    const drawAudit = typeof window !== 'undefined' && window.runDrawCallAudit ? window.runDrawCallAudit() : (typeof window !== 'undefined' ? window.__drawCallAudit : null);
    const shaderAudit = typeof window !== 'undefined' ? window.__shaderAudit : null;
    const valleyState = typeof window !== 'undefined' ? window.__valleyState : null;
    const libStats = typeof cityInterior.getArchStats === 'function' ? cityInterior.getArchStats() : null;

    const audit = {
      drawCallsSceneMain: drawAudit?.drawCallsSceneMain ?? 0,
      failedMergesCount: drawAudit?.failedMergesCount ?? 0,
      vertexColorAttributeMatched,
      worldSpaceUvApplied,
      chimneyAndGableActive: libStats
        ? libStats.chimneysBuilt > 0 && libStats.gablesBuilt > 0
        : (cityInterior.buildingCount > 0 && wallButtressRecords.length > 0 && wallStringcourseRecords.length > 0),
      shaderCompileErrors: shaderAudit?.shaderCompileErrors ?? 0,
      fps: Math.round(valleyState?.fps ?? drawAudit?.fps ?? 0),
      wallButtresses: wallButtressRecords.length,
      wallCorbels: wallCorbelRecords.length,
      wallStringcourses: wallStringcourseRecords.length,
      macroMeshes: macroCount,
      detailMeshes: detailCount,
      checkedMeshes,
    };

    if (typeof window !== 'undefined') {
      window.__archAudit = audit;
    }
    if (typeof console !== 'undefined' && console.table) {
      console.table([audit]);
    }
    return audit;
  }

  _lastArchAuditFn = computeArchAudit;
  if (typeof window !== 'undefined') {
    window.runArchAudit = computeArchAudit;
  }

  return {
    group: root,
    cityRoot,
    silhouetteGroup,
    cityGround,
    cityInterior,
    lampPositions: [
      ...(cityInterior.lampPositions || []),
      ...zoneLampPositions,
      ...parapetPierLamps,
    ],
    legacyLampsRemoved: legacyArchLampsRemoved + (cityInterior.legacyLampsRemoved || 0),
    syncAtmosphere,
    update,
    dispose,
    runArchAudit: computeArchAudit,
    getValidationData: () => ({
      totalHouses: cityInterior.buildingCount,
      cityTrees: cityInterior.treeCount,
      planters: cityInterior.planterCount,
      lampPositions: cityInterior.lampPositions,
      parks: cityGround.parkCount,
      stairs: cityGround.stairCount,
      totalTowers: totalTowerCount,
      crownedTowers: crownedTowerCount,
      flatTopTowers: totalTowerCount - crownedTowerCount,
    }),
    getCounts: () => ({
      windmills: animatedWindmills.length,
      battlements: wallMerlonRecords.length,
      cityBuildings: cityInterior.buildingCount,
      flatTopTowers: totalTowerCount - crownedTowerCount,
    }),
  };
}
