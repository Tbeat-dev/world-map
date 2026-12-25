import * as THREE from 'three';
import { applyWorldBoxUV } from './textures.js';
import { applyStylizedShader } from './shaders.js';

/**
 * Deterministic lightweight hash [0..1) — zero Math.random().
 */
function detHash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Tag a mesh cleanly for both `meshBatcher.js` (macro/detail boolean flags)
 * and external inspection (`userData.bucket`).
 */
function markMacro(mesh, name = '') {
  mesh.userData.bucket = 'macro';
  mesh.userData.macro = true;
  mesh.userData.detail = false;
  if (name) mesh.name = name;
  return mesh;
}

function markDetail(mesh, name = '') {
  mesh.userData.bucket = 'detail';
  mesh.userData.detail = true;
  mesh.userData.macro = false;
  if (name) mesh.name = name;
  return mesh;
}

/**
 * Guarantee strict geometry attribute alignment with its material's `vertexColors` flag
 * so `meshBatcher.js` never mixes mismatched geometries in a bucket.
 */
function syncGeoAttrs(geo, useVertexColors = false, bottomShade = 0.86, topShade = 1.0) {
  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  if (!geo.attributes.uv) {
    const count = geo.attributes.position.count;
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  if (useVertexColors) {
    const pos = geo.attributes.position;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const span = Math.max(0.001, maxY - minY);
    const cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const t = (pos.getY(i) - minY) / span;
      const s = bottomShade + (topShade - bottomShade) * t;
      cols[i * 3] = s;
      cols[i * 3 + 1] = s;
      cols[i * 3 + 2] = s;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  } else if (geo.attributes.color) {
    geo.deleteAttribute('color');
  }
  return geo;
}

/**
 * Build a BoxGeometry with crisp world-meter UVs via `applyWorldBoxUV`
 * and strict vertexColor synchronization.
 */
function makeBoxGeo(w, h, d, metersU = 2.4, metersV = 2.4, useVertexColors = false, bottomAO = 0.88, topAO = 1.0) {
  const geo = new THREE.BoxGeometry(w, h, d);
  applyWorldBoxUV(geo, metersU, metersV);
  return syncGeoAttrs(geo, useVertexColors, bottomAO, topAO);
}

/**
 * Build a solid triangular gable wall prism (base width `w`, height `h`, depth `d`),
 * centered on X & Z with base at `y = 0` and apex at `y = h`.
 * Uses world-meter UVs on front/back faces and edge sides so plaster aligns seamlessly.
 */
function createGableWallGeo(w, h, d, metersU = 2.6, metersV = 2.6, useVertexColors = false) {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const p = [
    // Front (+Z)
    -hw, 0, hd,   hw, 0, hd,   0, h, hd,
    // Back (-Z)
     hw, 0, -hd, -hw, 0, -hd,  0, h, -hd,
    // Left slope (-X/+Y)
    -hw, 0, -hd, -hw, 0, hd,   0, h, hd,
    -hw, 0, -hd,  0, h, hd,    0, h, -hd,
    // Right slope (+X/+Y)
     hw, 0, hd,   hw, 0, -hd,  0, h, -hd,
     hw, 0, hd,   0, h, -hd,   0, h, hd,
    // Bottom (-Y)
    -hw, 0, -hd,  hw, 0, -hd,  hw, 0, hd,
    -hw, 0, -hd,  hw, 0, hd,  -hw, 0, hd,
  ];
  const uW = w / metersU;
  const uD = d / metersU;
  const vH = h / metersV;
  const vS = Math.hypot(hw, h) / metersV;
  const uvs = [
    0, 0, uW, 0, uW * 0.5, vH,
    0, 0, uW, 0, uW * 0.5, vH,
    0, 0, uD, 0, uD, vS,
    0, 0, uD, vS, 0, vS,
    0, 0, uD, 0, uD, vS,
    0, 0, uD, vS, 0, vS,
    0, 0, uW, 0, uW, uD,
    0, 0, uW, uD, 0, uD,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return syncGeoAttrs(geo, useVertexColors, 0.90, 1.0);
}

/**
 * Build a TRUE THICK roof slab (`thickness = 0.18m`) with ridge running along Z
 * and slope running down along local +X from `x = 0` (ridge) to `x = slopeLen` (eave).
 * UV orientation is locked so:
 *   - U runs horizontally along the roof length (Z) at `metersPerRepeatU = 2.0`
 *   - V runs straight from eave (0) up to ridge (slopeLen / metersPerRepeatV)
 *     so rounded tile tips ALWAYS point downward!
 */
function createThickRoofSlabGeo(slopeLen, thickness, roofLen, metersU = 2.0, metersV = 2.8, useVertexColors = false) {
  const hz = roofLen * 0.5;
  const x0 = 0;
  const x1 = slopeLen;
  const yTop = 0;
  const yBot = -thickness;

  // Box corners oriented cleanly in slab space
  const p = [
    // Top face (+Y) — main tile face
    x0, yTop, hz,   x1, yTop, hz,   x1, yTop, -hz,
    x0, yTop, hz,   x1, yTop, -hz,  x0, yTop, -hz,
    // Bottom soffit (-Y)
    x0, yBot, -hz,  x1, yBot, -hz,  x1, yBot, hz,
    x0, yBot, -hz,  x1, yBot, hz,   x0, yBot, hz,
    // Outer eave edge (+X)
    x1, yBot, hz,   x1, yBot, -hz,  x1, yTop, -hz,
    x1, yBot, hz,   x1, yTop, -hz,  x1, yTop, hz,
    // Ridge inner edge (-X)
    x0, yBot, -hz,  x0, yBot, hz,   x0, yTop, hz,
    x0, yBot, -hz,  x0, yTop, hz,   x0, yTop, -hz,
    // Front edge (+Z)
    x0, yBot, hz,   x1, yBot, hz,   x1, yTop, hz,
    x0, yBot, hz,   x1, yTop, hz,   x0, yTop, hz,
    // Back edge (-Z)
    x1, yBot, -hz,  x0, yBot, -hz,  x0, yTop, -hz,
    x1, yBot, -hz,  x0, yTop, -hz,  x1, yTop, -hz,
  ];

  const uMax = roofLen / metersU;
  const vMax = slopeLen / metersV;
  const vT = thickness / metersV;
  const uvs = [
    // Top face: U along Z, V=0 at eave (x1), V=vMax at ridge (x0) -> tiles drip down toward x1!
    0, vMax,      0, 0,       uMax, 0,
    0, vMax,      uMax, 0,    uMax, vMax,
    // Bottom soffit
    uMax, vMax,   uMax, 0,    0, 0,
    uMax, vMax,   0, 0,       0, vMax,
    // Outer eave edge
    0, 0,         uMax, 0,    uMax, vT,
    0, 0,         uMax, vT,   0, vT,
    // Inner ridge edge
    uMax, 0,      0, 0,       0, vT,
    uMax, 0,      0, vT,      uMax, vT,
    // Front (+Z) thickness edge
    0, vMax,      0, 0,       vT, 0,
    0, vMax,      vT, 0,      vT, vMax,
    // Back (-Z) thickness edge
    0, 0,         0, vMax,    vT, vMax,
    0, 0,         vT, vMax,   vT, 0,
  ];

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return syncGeoAttrs(geo, useVertexColors, 0.88, 1.0);
}

/**
 * Build a slightly tapered rectangular stone chimney shaft (`botW x botD` -> `topW x topD`).
 */
function createTaperedChimneyGeo(botW, botD, topW, topD, height, metersU = 2.0, metersV = 2.0, useVertexColors = false) {
  const bx = botW * 0.5;
  const bz = botD * 0.5;
  const tx = topW * 0.5;
  const tz = topD * 0.5;
  const p = [
    // Front (+Z)
    -bx, 0, bz,   bx, 0, bz,   tx, height, tz,
    -bx, 0, bz,   tx, height, tz, -tx, height, tz,
    // Back (-Z)
     bx, 0, -bz, -bx, 0, -bz, -tx, height, -tz,
     bx, 0, -bz, -tx, height, -tz,  tx, height, -tz,
    // Right (+X)
     bx, 0, bz,   bx, 0, -bz,  tx, height, -tz,
     bx, 0, bz,   tx, height, -tz,  tx, height, tz,
    // Left (-X)
    -bx, 0, -bz, -bx, 0, bz,  -tx, height, tz,
    -bx, 0, -bz, -tx, height, tz, -tx, height, -tz,
    // Top (+Y)
    -tx, height, tz,  tx, height, tz,  tx, height, -tz,
    -tx, height, tz,  tx, height, -tz, -tx, height, -tz,
    // Bottom (-Y)
    -bx, 0, -bz,  bx, 0, -bz,  bx, 0, bz,
    -bx, 0, -bz,  bx, 0, bz,  -bx, 0, bz,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geo.computeVertexNormals();
  applyWorldBoxUV(geo, metersU, metersV);
  return syncGeoAttrs(geo, useVertexColors, 0.80, 1.0);
}

/**
 * Chamfered ridge cap beam running along Z (0.36m wide × 0.32m tall, beveled crest).
 */
function createRidgeCapGeo(len, width = 0.36, height = 0.32, useVertexColors = false) {
  const hw = width * 0.5;
  const tw = width * 0.24;
  const hz = len * 0.5;
  const hh = height * 0.5;
  const p = [
    // Left slope
    -hw, -hh, hz,  -tw, hh, hz,   -tw, hh, -hz,
    -hw, -hh, hz,  -tw, hh, -hz,  -hw, -hh, -hz,
    // Top flat crest
    -tw, hh, hz,    tw, hh, hz,    tw, hh, -hz,
    -tw, hh, hz,    tw, hh, -hz,  -tw, hh, -hz,
    // Right slope
     tw, hh, hz,    hw, -hh, hz,   hw, -hh, -hz,
     tw, hh, hz,    hw, -hh, -hz,  tw, hh, -hz,
    // Bottom
    -hw, -hh, -hz,  hw, -hh, -hz,  hw, -hh, hz,
    -hw, -hh, -hz,  hw, -hh, hz,  -hw, -hh, hz,
    // Front (+Z)
    -hw, -hh, hz,   hw, -hh, hz,   tw, hh, hz,
    -hw, -hh, hz,   tw, hh, hz,   -tw, hh, hz,
    // Back (-Z)
     hw, -hh, -hz, -hw, -hh, -hz, -tw, hh, -hz,
     hw, -hh, -hz, -tw, hh, -hz,   tw, hh, -hz,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geo.computeVertexNormals();
  applyWorldBoxUV(geo, 1.6, 1.6);
  return syncGeoAttrs(geo, useVertexColors, 0.90, 1.0);
}

/**
 * Create a hipped thick-skirt roof geometry for landmark noble accents.
 */
function createHipRoofGeo(width, depth, ridgeHeight, insetZ = 0.24, overhang = 0.42, useVertexColors = false) {
  const hw = width * 0.5 + overhang;
  const hd = depth * 0.5 + overhang;
  const rd = Math.max(0.25, hd * (1 - insetZ * 2));
  const p = [
    // -X slope
    -hw, 0, hd,   0, ridgeHeight, rd,   0, ridgeHeight, -rd,
    -hw, 0, hd,   0, ridgeHeight, -rd, -hw, 0, -hd,
    // +X slope
     hw, 0, -hd,  0, ridgeHeight, -rd,  0, ridgeHeight, rd,
     hw, 0, -hd,  0, ridgeHeight, rd,   hw, 0, hd,
    // +Z hip triangle
    -hw, 0, hd,   hw, 0, hd,            0, ridgeHeight, rd,
    // -Z hip triangle
     hw, 0, -hd, -hw, 0, -hd,           0, ridgeHeight, -rd,
    // Bottom soffit
    -hw, 0, -hd,  hw, 0, -hd,           hw, 0, hd,
    -hw, 0, -hd,  hw, 0, hd,           -hw, 0, hd,
  ];
  const uS = (hd * 2) / 2.0;
  const vS = Math.hypot(hw, ridgeHeight) / 2.8;
  const uH = (hw * 2) / 2.0;
  const vH = Math.hypot(hd - rd, ridgeHeight) / 2.8;
  const uvs = [
    0, 0,   0, vS,       uS, vS,
    0, 0,   uS, vS,      uS, 0,
    0, 0,   0, vS,       uS, vS,
    0, 0,   uS, vS,      uS, 0,
    0, 0,   uH, 0,       uH * 0.5, vH,
    0, 0,   uH, 0,       uH * 0.5, vH,
    0, 0,   1, 0,        1, 1,
    0, 0,   1, 1,        0, 1,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return syncGeoAttrs(geo, useVertexColors, 0.88, 1.0);
}

/**
 * Reusable library producing multi-layer 3D European Tudor houses & landmarks:
 * - Stone plinth (+0.12m overhang, 0.55m high, buried -0.35m)
 * - Steep pitched roofs (58°–62°), thick 0.18m overhanging slabs (0.38m side / 0.46m gable),
 *   chamfered 0.36×0.32m ridgeCap (+0.12m past gable), gable fascia boards (0.16×0.28m)
 * - World-meter roof UVs with U horizontal along ridge and V running downslope (2.0 × 2.8m)
 * - Asymmetric side wings (~65%) and timber side porches (~35%)
 * - Tall cold-stone chimneys (0.95×0.95m tapered, collar +0.10m, cap +0.12m, dark 0.30m flue)
 * - Raised 3D Tudor timber framing (+0.09m offset) + V/Y/X gable diagonal braces (+0.08m)
 * - Deep 3-layer recessed windows (+0.16m box surround, +0.22m sill, +0.18m lintel, +0.035m muntins)
 * - Deep recessed front door (+0.18m twin-post portal, narrow canopy, +0.30m stone step)
 * - Strict `macro` vs `detail` tagging & zero vertexColor mismatches for `meshBatcher.js`.
 */
export function createCityBuildingLibrary(textures) {
  const disposables = [];
  const trackGeo = (g) => { disposables.push(g); return g; };
  const trackMat = (m) => {
    applyStylizedShader(m, { isArch: true });
    disposables.push(m);
    return m;
  };
  const trackPlainMat = (m) => {
    disposables.push(m);
    return m;
  };

  // Resolve Height-Buffer-First architectural textures + matched bump maps
  const texStoneWall = textures.stoneWall || textures.stoneBase || textures.castleStone;
  const texStoneWallBump = textures.stoneWallBump || textures.bumps?.stoneWall || null;
  const texChimneyStone = textures.chimneyStone || textures.castleStone || texStoneWall;
  const texChimneyStoneBump = textures.chimneyStoneBump || textures.bumps?.chimneyStone || null;
  const texPlaster = textures.plasterWall || textures.tudorWallPlain || texStoneWall;
  const texPlasterBump = textures.plasterWallBump || textures.bumps?.plasterWall || null;
  const texTimber = textures.timberBeam || textures.darkWoodPlank || textures.bridgeWood;
  const texTimberBump = textures.timberBeamBump || textures.bumps?.timberBeam || null;
  const texDoor = textures.woodDoor || textures.gate_wood_door || texTimber;
  const texDoorBump = textures.woodDoorBump || textures.bumps?.woodDoor || null;
  const texWindow = textures.windowGlass || textures.tudorWallWindow || texPlaster;
  const texWindowEmissive = textures.windowGlassEmissive || textures.tudorWallLitEmissive || null;
  const texRoofAmber = textures.roofTile || textures.roofTerracotta;
  const texRoofAmberBump = textures.roofTileBump || textures.bumps?.roofTile || null;
  const texRoofRed = textures.roofTileRed || textures.roofBurgundy || texRoofAmber;
  const texRoofRedBump = textures.roofTileRedBump || textures.bumps?.roofTileRed || null;
  const texRoofSlate = textures.roofTileSlate || textures.roofTeal || texRoofAmber;
  const texRoofSlateBump = textures.roofTileSlateBump || textures.bumps?.roofTileSlate || null;
  const texRoofWood = textures.roofWoodBrown || textures.roof_wood_brown || texRoofAmber;
  const texRoofWoodBump = textures.bumps?.roofTileWood || texRoofAmberBump || null;
  const texBrick = textures.brickChimney || texChimneyStone;
  const texBrickBump = textures.brickChimneyBump || textures.bumps?.brickChimney || null;

  const makeArchMat = (map, bumpMap, bumpScale, color = 0xffffff, extra = {}) =>
    trackMat(new THREE.MeshLambertMaterial({
      map,
      color,
      ...(bumpMap ? { bumpMap, bumpScale } : {}),
      vertexColors: false,
      ...extra,
    }));

  // Consistent `vertexColors: false` across static architectural materials so buckets never mismatch!
  const matStoneBase = makeArchMat(texStoneWall, texStoneWallBump, 0.14, 0xffffff);
  const matStoneTrim = makeArchMat(texChimneyStone, texChimneyStoneBump, 0.10, 0xeae5da);
  const matStoneDark = makeArchMat(texChimneyStone, texChimneyStoneBump, 0.12, 0xb6bec8);
  const matChimneyStone = makeArchMat(texChimneyStone, texChimneyStoneBump, 0.13, 0xdce4ee);
  const matPlaster = makeArchMat(texPlaster, texPlasterBump, 0.08, 0xffffff);
  const matPlasterWarm = makeArchMat(texPlaster, texPlasterBump, 0.08, 0xf7eee0);
  const matBrick = makeArchMat(texBrick, texBrickBump, 0.12, 0xffffff);
  const matWoodDark = makeArchMat(texTimber, texTimberBump, 0.11, 0xffffff);
  const matWoodWarm = makeArchMat(texTimber, texTimberBump, 0.09, 0xd9b38a);
  const matWoodDoor = makeArchMat(texDoor, texDoorBump, 0.12, 0xffffff);

  const matWindowDay = makeArchMat(texWindow, null, 0, 0x223040);
  const matWindowLit = makeArchMat(texWindow, null, 0, 0x1b2633, {
    emissive: new THREE.Color('#c98a36'),
    ...(texWindowEmissive ? { emissiveMap: texWindowEmissive } : {}),
    emissiveIntensity: 0.04,
  });
  const matFlueDark = trackPlainMat(new THREE.MeshBasicMaterial({ color: 0x121418 }));

  const matRoofMap = {
    terracotta: makeArchMat(texRoofAmber, texRoofAmberBump, 0.14, 0xb84b30),
    terracottaLight: makeArchMat(texRoofAmber, texRoofAmberBump, 0.14, 0xc45c38),
    terracottaDeep: makeArchMat(texRoofAmber, texRoofAmberBump, 0.14, 0xa33f28),
    terracottaDark: makeArchMat(texRoofAmber, texRoofAmberBump, 0.14, 0x8f3825),
    red: makeArchMat(texRoofRed, texRoofRedBump, 0.14, 0xa33f28),
    burgundy: makeArchMat(texRoofRed, texRoofRedBump, 0.14, 0x8f3825),
    teal: makeArchMat(texRoofSlate, texRoofSlateBump, 0.14, 0x3c675b),
    slate: makeArchMat(texRoofSlate, texRoofSlateBump, 0.14, 0x4a786a),
    woodBrown: makeArchMat(texRoofWood, texRoofWoodBump, 0.13, 0x5e4332),
  };

  // Secondary prop materials (all vertexColors: false)
  const matIron = trackPlainMat(new THREE.MeshLambertMaterial({ color: 0x2a2f36 }));
  const matCoal = trackPlainMat(new THREE.MeshLambertMaterial({ color: 0x1b1d20 }));
  const matSteel = trackPlainMat(new THREE.MeshLambertMaterial({ color: 0xc4d0d9 }));
  const matGold = trackPlainMat(new THREE.MeshLambertMaterial({ color: 0xebc96e }));
  const matLampGlow = trackPlainMat(new THREE.MeshBasicMaterial({ color: 0xffdd80 }));
  const matEmberGlow = trackPlainMat(new THREE.MeshBasicMaterial({ color: 0xff7024 }));
  const matEmberCore = trackPlainMat(new THREE.MeshBasicMaterial({ color: 0xffc64b }));
  const matWater = trackPlainMat(new THREE.MeshBasicMaterial({ color: 0x4bc3c9 }));
  const matGlass = trackPlainMat(new THREE.MeshLambertMaterial({ color: 0x9cd6e8, transparent: true, opacity: 0.42, side: THREE.DoubleSide }));
  const matLeaf = trackPlainMat(new THREE.MeshLambertMaterial({ color: 0x4f9442 }));
  const matFlowerRed = trackPlainMat(new THREE.MeshLambertMaterial({ color: 0xeb5e68 }));
  const matFlowerGold = trackPlainMat(new THREE.MeshLambertMaterial({ color: 0xffdc5e }));
  const matFlowerCream = trackPlainMat(new THREE.MeshLambertMaterial({ color: 0xfff5e0 }));
  const matFlowerPurple = trackPlainMat(new THREE.MeshLambertMaterial({ color: 0xb17de0 }));
  const matFlowerPink = trackPlainMat(new THREE.MeshLambertMaterial({ color: 0xf799b7 }));
  const matBarrel = trackPlainMat(new THREE.MeshLambertMaterial({ color: 0x704626 }));
  const matWineRed = trackPlainMat(new THREE.MeshLambertMaterial({ color: 0x912c38 }));
  const matPotionCyan = trackPlainMat(new THREE.MeshBasicMaterial({ color: 0x52f2df }));
  const matPotionPink = trackPlainMat(new THREE.MeshBasicMaterial({ color: 0xff7ac8 }));
  const matPotionGold = trackPlainMat(new THREE.MeshBasicMaterial({ color: 0xffe066 }));
  const matBread = trackPlainMat(new THREE.MeshLambertMaterial({ color: 0xd99b4e }));
  const matVeggieGreen = trackPlainMat(new THREE.MeshLambertMaterial({ color: 0x55a844 }));
  const matVeggieOrange = trackPlainMat(new THREE.MeshLambertMaterial({ color: 0xeb7f31 }));
  const matCeramic = trackPlainMat(new THREE.MeshLambertMaterial({ color: 0xd9c29e }));

  const matIvyDecal = trackPlainMat(new THREE.MeshLambertMaterial({
    map: textures.ivyDecal,
    alphaTest: 0.5,
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  }));

  const matAwnings = [
    trackPlainMat(new THREE.MeshLambertMaterial({ map: textures.awningRed, side: THREE.DoubleSide })),
    trackPlainMat(new THREE.MeshLambertMaterial({ map: textures.awningBlue, side: THREE.DoubleSide })),
    trackPlainMat(new THREE.MeshLambertMaterial({ map: textures.awningGreen, side: THREE.DoubleSide })),
    trackPlainMat(new THREE.MeshLambertMaterial({ map: textures.awningYellow, side: THREE.DoubleSide })),
    trackPlainMat(new THREE.MeshLambertMaterial({ map: textures.awningTeal, side: THREE.DoubleSide })),
  ];
  const matAwningAlchemist = trackPlainMat(new THREE.MeshLambertMaterial({ map: textures.awningAlchemist, side: THREE.DoubleSide }));
  const matSignBlacksmith = trackPlainMat(new THREE.MeshLambertMaterial({ map: textures.signBlacksmith, alphaTest: 0.5, side: THREE.DoubleSide }));
  const matSignTavern = trackPlainMat(new THREE.MeshLambertMaterial({ map: textures.signTavern, alphaTest: 0.5, side: THREE.DoubleSide }));
  const matSignFlower = trackPlainMat(new THREE.MeshLambertMaterial({ map: textures.signFlower, alphaTest: 0.5, side: THREE.DoubleSide }));
  const matSignFood = trackPlainMat(new THREE.MeshLambertMaterial({ map: textures.signFood, alphaTest: 0.5, side: THREE.DoubleSide }));
  const matWaypointGlow = trackPlainMat(new THREE.MeshBasicMaterial({ color: 0x4ae8ff }));
  const matWaypointHalo = trackPlainMat(new THREE.MeshBasicMaterial({ color: 0x9ef6ff, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide }));
  const matQuestBoard = trackPlainMat(new THREE.MeshLambertMaterial({ map: textures.questBoardPaper, color: 0xffffff }));
  const matPergolaVine = trackPlainMat(new THREE.MeshLambertMaterial({ map: textures.grapevine, alphaTest: 0.5, side: THREE.DoubleSide }));

  // Shared unit/micro geometries (minimizes allocations across 100+ buildings)
  const unitBoxGeo = trackGeo(makeBoxGeo(1, 1, 1, 2.0, 2.0, false));
  const unitQuadGeo = trackGeo(syncGeoAttrs(new THREE.PlaneGeometry(1, 1), false));
  const corbelGeo = trackGeo(makeBoxGeo(0.24, 0.42, 0.42, 1.4, 1.4, false));
  const lanternArmGeo = trackGeo(makeBoxGeo(0.10, 0.10, 0.62, 1.0, 1.0, false));
  const lanternCapGeo = trackGeo(makeBoxGeo(0.32, 0.12, 0.32, 1.0, 1.0, false));
  const lanternCoreGeo = trackGeo(makeBoxGeo(0.22, 0.32, 0.22, 1.0, 1.0, false));
  const ivyPlaneGeo = trackGeo(syncGeoAttrs(new THREE.PlaneGeometry(3.2, 3.6), false));
  const fBoxWoodGeo = trackGeo(makeBoxGeo(1.32, 0.24, 0.32, 1.5, 1.5, false));
  const fBoxLeafGeo = trackGeo(makeBoxGeo(1.18, 0.18, 0.24, 1.2, 1.2, false));
  const fPetalGeo = trackGeo(makeBoxGeo(0.20, 0.16, 0.20, 1.0, 1.0, false));
  const signPlaneGeo = trackGeo(syncGeoAttrs(new THREE.PlaneGeometry(1.75, 1.75), false));
  const signBracketGeo = trackGeo(makeBoxGeo(0.14, 0.14, 2.0, 1.0, 1.0, false));
  const signChainGeo = trackGeo(makeBoxGeo(0.06, 0.44, 0.06, 1.0, 1.0, false));
  const barrelBodyGeo = trackGeo(syncGeoAttrs(new THREE.CylinderGeometry(0.56, 0.52, 1.32, 8), false));
  const barrelHoopGeo = trackGeo(syncGeoAttrs(new THREE.CylinderGeometry(0.59, 0.59, 0.12, 8), false));
  const tankardGeo = trackGeo(syncGeoAttrs(new THREE.CylinderGeometry(0.13, 0.15, 0.26, 6), false));
  const mugFoamGeo = trackGeo(syncGeoAttrs(new THREE.CylinderGeometry(0.13, 0.13, 0.07, 6), false));
  const giantBarrelGeo = trackGeo(syncGeoAttrs(new THREE.CylinderGeometry(1.06, 0.98, 2.5, 10), false));
  const giantHoopGeo = trackGeo(syncGeoAttrs(new THREE.CylinderGeometry(1.10, 1.10, 0.16, 10), false));
  const flowerMats = [matFlowerRed, matFlowerGold, matFlowerCream, matFlowerPurple, matFlowerPink];

  // Runtime stats for `runArchAudit()`
  const archStats = {
    housesBuilt: 0,
    chimneysBuilt: 0,
    gablesBuilt: 0,
    wingsBuilt: 0,
    porchesBuilt: 0,
    recessedWindowsBuilt: 0,
    worldUvBoxesBuilt: 0,
  };

  const resolveRoofMat = (key) => matRoofMap[key] || matRoofMap.terracotta;
  const resolvePlasterMat = (idx) => (idx % 2 === 0 ? matPlaster : matPlasterWarm);

  /**
   * Place a scaled beam using shared unitBoxGeo (world-oriented, zero coplanar z-fighting).
   */
  function addBeam(parent, x, y, z, sx, sy, sz, rotX = 0, rotY = 0, rotZ = 0, mat = matWoodDark) {
    const m = markDetail(new THREE.Mesh(unitBoxGeo, mat), 'tudor_beam_detail');
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    if (rotX || rotY || rotZ) m.rotation.set(rotX, rotY, rotZ);
    parent.add(m);
    return m;
  }

  /**
   * 3-LAYER DEEPLY RECESSED TUDOR WINDOW (`detail`, zero z-fighting):
   * - Glass sits at +0.015m from plaster wall surface
   * - 4-sided timber box frame protrudes +0.16m -> real 0.145m shadow recess!
   * - Sill protrudes +0.22m (thickness 0.11m), lintel protrudes +0.18m (thickness 0.13m)
   * - Raised cross muntins sit +0.035m in front of glass
   */
  function addRecessedWindow(group, x, y, z, rotY = 0, winW = 1.05, winH = 1.28, lit = false, flowerSeed = -1) {
    const wg = new THREE.Group();
    wg.position.set(x, y, z);
    wg.rotation.y = rotY;

    // 1. Glass pane (+0.015m off plaster wall to prevent z-fighting, 2-tri quad)
    const glassMat = lit ? matWindowLit : matWindowDay;
    const glass = markDetail(new THREE.Mesh(unitQuadGeo, glassMat), 'window_glass_detail');
    glass.position.set(0, 0, 0.015);
    glass.scale.set(winW, winH, 1);
    wg.add(glass);

    // 2. Protruding 4-sided timber recess surround (+0.16m deep)
    const fT = 0.11;
    const fD = 0.16;
    const zF = fD * 0.5;
    addBeam(wg, -(winW * 0.5 + fT * 0.5), 0, zF, fT, winH + fT * 0.6, fD);
    addBeam(wg,  (winW * 0.5 + fT * 0.5), 0, zF, fT, winH + fT * 0.6, fD);
    addBeam(wg, 0,  (winH * 0.5 + fT * 0.4), zF, winW + fT * 2, fT * 0.85, fD);
    addBeam(wg, 0, -(winH * 0.5 + fT * 0.4), zF, winW + fT * 2, fT * 0.85, fD);

    // 3. Raised cross muntins (+0.035m in front of glass)
    addBeam(wg, 0, 0, 0.052, 0.055, winH, 0.04, 0, 0, 0, matWoodDark);
    addBeam(wg, 0, 0.04, 0.052, winW, 0.055, 0.04, 0, 0, 0, matWoodDark);

    // 4. Projecting wooden sill (+0.22m, thickness 0.11m) & upper lintel (+0.18m)
    addBeam(wg, 0, -(winH * 0.5 + fT + 0.03), 0.11, winW + fT * 2 + 0.18, 0.11, 0.22, 0, 0, 0, matWoodDark);
    addBeam(wg, 0,  (winH * 0.5 + fT + 0.05), 0.09, winW + fT * 2 + 0.16, 0.13, 0.18, 0, 0, 0, matWoodDark);

    // Optional compact wooden flower box tucked under sill
    if (flowerSeed >= 0) {
      const fb = new THREE.Group();
      fb.position.set(0, -(winH * 0.5 + fT + 0.18), 0.24);
      fb.add(markDetail(new THREE.Mesh(fBoxWoodGeo, matWoodDark), 'flowerbox_wood_detail'));
      const leaf = markDetail(new THREE.Mesh(fBoxLeafGeo, matLeaf), 'flowerbox_leaf_detail');
      leaf.position.y = 0.14;
      fb.add(leaf);
      for (let k = -1; k <= 1; k++) {
        const pet = markDetail(new THREE.Mesh(fPetalGeo, flowerMats[(flowerSeed + k + 5) % flowerMats.length]), 'flowerbox_petal_detail');
        pet.position.set(k * 0.36, 0.28, (k === 0 ? 0.04 : -0.03));
        fb.add(pet);
      }
      wg.add(fb);
    }

    group.add(wg);
    archStats.recessedWindowsBuilt++;
  }

  /**
   * 3-LAYER DEEPLY RECESSED FRONT DOOR (`detail`):
   * - Standard door: 1.15m wide × 2.05m tall (double door: 1.90m × 2.35m for Tavern/Villa)
   * - Twin timber frame posts protruding +0.18m around door leaf
   * - Narrow pitched timber canopy + stone stoop step protruding +0.30m (buried -0.25m!)
   */
  function addRecessedDoor(group, x, z, rotY = 0, doubleDoor = false, lit = false, groundY = 0) {
    const dg = new THREE.Group();
    dg.position.set(x, groundY, z);
    dg.rotation.y = rotY;
    const w = doubleDoor ? 1.90 : 1.15;
    const h = doubleDoor ? 2.35 : 2.05;

    // Stone stoop step protruding +0.30m (extends deeper into ground so slopes never float)
    const step = markMacro(new THREE.Mesh(trackGeo(makeBoxGeo(w + 0.68, 0.48, 0.56, 2.0, 2.0)), matStoneTrim), 'door_step_macro');
    step.position.set(0, -0.02, 0.28);
    dg.add(step);
    const stepBase = markMacro(new THREE.Mesh(trackGeo(makeBoxGeo(w + 0.90, 0.36, 0.36, 2.0, 2.0)), matStoneDark), 'door_step_macro');
    stepBase.position.set(0, -0.08, 0.62);
    dg.add(stepBase);

    // Door leaf recessed inside twin-post frame (+0.02m off plaster wall)
    const doorGeo = trackGeo(makeBoxGeo(w, h, 0.08, w, h));
    const door = markDetail(new THREE.Mesh(doorGeo, lit ? matLampGlow : matWoodDoor), 'door_leaf_detail');
    door.position.set(0, 0.22 + h * 0.5, 0.04);
    dg.add(door);

    // Twin protruding timber frame posts (+0.18m deep) + lintel beam
    const pW = 0.20;
    const pD = 0.18;
    for (const sx of [-1, 1]) {
      addBeam(dg, sx * (w * 0.5 + pW * 0.5), 0.22 + h * 0.5, pD * 0.5, pW, h + 0.22, pD);
    }
    addBeam(dg, 0, 0.22 + h + 0.14, pD * 0.5 + 0.02, w + pW * 2 + 0.26, 0.22, pD + 0.06);

    // Narrow pitched timber door canopy + corner brackets
    const canopy = markDetail(new THREE.Mesh(unitBoxGeo, matWoodWarm), 'door_canopy_detail');
    canopy.position.set(0, 0.22 + h + 0.36, 0.44);
    canopy.scale.set(w + 0.88, 0.12, 0.86);
    canopy.rotation.x = 0.34;
    dg.add(canopy);
    for (const sx of [-1, 1]) {
      const br = markDetail(new THREE.Mesh(corbelGeo, matWoodDark), 'door_bracket_detail');
      br.scale.set(0.62, 0.72, 0.85);
      br.position.set(sx * (w * 0.5 + 0.18), 0.22 + h + 0.04, 0.34);
      dg.add(br);
    }

    group.add(dg);
  }

  /**
   * Add raised Tudor diagonal braces (`V`, `Y`, or `X` style) on a triangular gable face (`detail`).
   * Always offset `+0.08m` outward past plaster so zero coplanar z-fighting can occur.
   */
  function addGableTimberBracing(group, w, ridgeH, yEave, zFace, faceSign, style = 'V') {
    const zPos = zFace + faceSign * 0.08;
    const thick = 0.13;
    const depth = 0.11;
    const hw = w * 0.5;

    // Horizontal gable tie beam at eave line (+0.10m offset)
    addBeam(group, 0, yEave, zFace + faceSign * 0.10, w + 0.26, 0.24, 0.20);

    // Helper connecting (x0, y0) -> (x1, y1) inside gable plane
    const addDiag = (x0, y0, x1, y1, th = thick) => {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      if (len < 0.2) return;
      const ang = Math.atan2(dy, dx);
      addBeam(group, (x0 + x1) * 0.5, (y0 + y1) * 0.5, zPos, len, th, depth, 0, 0, ang, matWoodDark);
    };

    // Flanking vertical attic studs around centered attic window
    const winClear = 0.68;
    const studH = ridgeH * 0.58;
    addBeam(group, -winClear, yEave + studH * 0.5, zPos, 0.14, studH, depth);
    addBeam(group,  winClear, yEave + studH * 0.5, zPos, 0.14, studH, depth);

    // Horizontal collar tie above attic window
    const collarY = yEave + ridgeH * 0.56;
    const halfAtCollar = hw * (1 - 0.56);
    addBeam(group, 0, collarY, zPos, Math.max(0.6, halfAtCollar * 2 - 0.12), 0.15, depth);

    if (style === 'X') {
      // Crisscross X braces flanking attic window + upper peak V
      addDiag(-hw * 0.84, yEave + 0.12, -winClear, collarY - 0.06);
      addDiag(-hw * 0.50, yEave + 0.12, -winClear * 1.45, collarY - 0.35);
      addDiag( hw * 0.84, yEave + 0.12,  winClear, collarY - 0.06);
      addDiag( hw * 0.50, yEave + 0.12,  winClear * 1.45, collarY - 0.35);
      addDiag(-halfAtCollar * 0.62, collarY, 0, yEave + ridgeH * 0.90);
      addDiag( halfAtCollar * 0.62, collarY, 0, yEave + ridgeH * 0.90);
    } else if (style === 'Y') {
      // Y-kingpost struts branching outward to rafters
      addBeam(group, 0, collarY + (ridgeH * 0.44) * 0.5, zPos, 0.15, ridgeH * 0.42, depth);
      addDiag(-hw * 0.82, yEave + 0.12, -winClear, collarY - 0.05);
      addDiag( hw * 0.82, yEave + 0.12,  winClear, collarY - 0.05);
      addDiag(0, collarY + 0.25, -halfAtCollar * 0.68, yEave + ridgeH * 0.78);
      addDiag(0, collarY + 0.25,  halfAtCollar * 0.68, yEave + ridgeH * 0.78);
    } else {
      // Classic bold V-chevron struts framing attic window
      addDiag(-winClear, yEave + 0.12, -hw * 0.74, collarY - 0.28);
      addDiag( winClear, yEave + 0.12,  hw * 0.74, collarY - 0.28);
      addDiag(-halfAtCollar * 0.75, yEave + ridgeH * 0.82, 0, collarY + 0.05);
      addDiag( halfAtCollar * 0.75, yEave + ridgeH * 0.82, 0, collarY + 0.05);
    }
  }

  /**
   * Build the two thick overhanging tile roof slabs (0.18m thick), chamfered ridgeCap
   * (0.36 × 0.32m, +0.12m past gables), and angled A-frame gable fascia boards (0.16 × 0.28m).
   */
  function addSteepTiledRoof(group, w, d, yEave, ridgeH, roofMat, overX = 0.38, overZ = 0.46) {
    const hw = w * 0.5;
    const totalHalfX = hw + overX;
    const slopeAngle = Math.atan2(ridgeH, hw);
    const eaveDrop = Math.tan(slopeAngle) * overX;
    const slopeLen = Math.hypot(totalHalfX, ridgeH + eaveDrop);
    const roofLen = d + overZ * 2;
    const slabThick = 0.18;

    const slabGeo = trackGeo(createThickRoofSlabGeo(slopeLen, slabThick, roofLen, 2.0, 2.8, false));

    // Left slope (-X)
    const leftSlope = markMacro(new THREE.Mesh(slabGeo, roofMat), 'roof_slab_macro');
    leftSlope.position.set(0, yEave + ridgeH + 0.06, 0);
    leftSlope.rotation.z = -(Math.PI - slopeAngle);
    group.add(leftSlope);

    // Wait — double check rotation so top (+Y) faces UP & OUTWARD for both slopes!
    // For slab built along +X with top normal (0, 1, 0):
    // Rotating around Z by -slopeAngle tilts +X downward toward +X (right slope, normal faces (+sin, +cos, 0) UP-RIGHT!).
    // For left slope, rotating around Y by Math.PI flips +X to -X while keeping normal +Y (up), THEN rotate Z by +slopeAngle?
    // Wait: after rotateY(PI), local +X points to world -X, so tilting downward along world -X is rotateZ(+slopeAngle)!
    leftSlope.rotation.set(0, Math.PI, slopeAngle);

    // Right slope (+X)
    const rightSlope = markMacro(new THREE.Mesh(slabGeo, roofMat), 'roof_slab_macro');
    rightSlope.position.set(0, yEave + ridgeH + 0.06, 0);
    rightSlope.rotation.set(0, 0, -slopeAngle);
    group.add(rightSlope);

    // Chamfered ridgeCap beam (0.36m wide × 0.32m tall, extending +0.12m past gable ends!)
    const ridgeCapGeo = trackGeo(createRidgeCapGeo(roofLen + 0.24, 0.36, 0.32, false));
    const ridgeCap = markMacro(new THREE.Mesh(ridgeCapGeo, matStoneDark), 'roof_ridgecap_macro');
    ridgeCap.position.set(0, yEave + ridgeH + 0.16, 0);
    group.add(ridgeCap);

    // Timber gable fascia bargeboards (0.16m thick × 0.28m deep) hugging BOTH A-frame ends
    const fasciaThick = 0.16;
    const fasciaDepth = 0.28;
    const fasciaZ = d * 0.5 + overZ - 0.07;
    for (const sz of [-1, 1]) {
      const fLeft = markDetail(new THREE.Mesh(unitBoxGeo, matWoodDark), 'roof_fascia_detail');
      fLeft.scale.set(slopeLen + 0.08, fasciaDepth, fasciaThick);
      fLeft.position.set(
        -totalHalfX * 0.5,
        yEave + ridgeH * 0.5 - eaveDrop * 0.5 + 0.02,
        sz * fasciaZ
      );
      fLeft.rotation.z = slopeAngle;
      group.add(fLeft);

      const fRight = markDetail(new THREE.Mesh(unitBoxGeo, matWoodDark), 'roof_fascia_detail');
      fRight.scale.set(slopeLen + 0.08, fasciaDepth, fasciaThick);
      fRight.position.set(
        totalHalfX * 0.5,
        yEave + ridgeH * 0.5 - eaveDrop * 0.5 + 0.02,
        sz * fasciaZ
      );
      fRight.rotation.z = -slopeAngle;
      group.add(fRight);
    }

    archStats.gablesBuilt++;
    return { slopeLen, slopeAngle, roofLen };
  }

  /**
   * Build a tall cold-stone chimney (`macro`):
   * - 0.95 × 0.95m base, slightly tapered upward to 0.82 × 0.82m
   * - Rises 1.8–2.6m above secondary eave/ridge
   * - Collar band protruding +0.10m at 0.45m below top
   * - Thick hollow stone cap (+0.12m overhang) + dark recessed flue (#121418, 0.30m deep)
   */
  function addStoneChimney(group, localX, yBase, localZ, height, smokeOut = null, worldRef = null) {
    const chG = new THREE.Group();
    chG.position.set(localX, yBase, localZ);

    const botW = 0.95;
    const topW = 0.82;
    const shaftGeo = trackGeo(createTaperedChimneyGeo(botW, botW, topW, topW, height, 1.9, 1.9, false));
    chG.add(markMacro(new THREE.Mesh(shaftGeo, matChimneyStone), 'chimney_shaft_macro'));

    // Cold-stone collar band (+0.10m per side, 0.45m below top)
    const collarW = topW + 0.20;
    const collar = markMacro(new THREE.Mesh(trackGeo(makeBoxGeo(collarW, 0.18, collarW, 1.5, 1.5)), matStoneTrim), 'chimney_collar_macro');
    collar.position.y = height - 0.45;
    chG.add(collar);

    // Thick hollow 4-sided stone crown cap (+0.12m overhang) revealing 0.30m deep dark flue!
    const capOuter = topW + 0.24;
    const rimT = 0.16;
    const capH = 0.30;
    const capY = height + capH * 0.5 - 0.04;
    for (const sz of [-1, 1]) {
      const side = markMacro(new THREE.Mesh(unitBoxGeo, matStoneTrim), 'chimney_cap_macro');
      side.scale.set(capOuter, capH, rimT);
      side.position.set(0, capY, sz * (capOuter * 0.5 - rimT * 0.5));
      chG.add(side);
    }
    for (const sx of [-1, 1]) {
      const side = markMacro(new THREE.Mesh(unitBoxGeo, matStoneTrim), 'chimney_cap_macro');
      side.scale.set(rimT, capH, capOuter - rimT * 2);
      side.position.set(sx * (capOuter * 0.5 - rimT * 0.5), capY, 0);
      chG.add(side);
    }
    // Dark recessed flue floor 0.30m below rim (#121418)
    const flue = markDetail(new THREE.Mesh(unitBoxGeo, matFlueDark), 'chimney_flue_detail');
    flue.scale.set(capOuter - rimT * 2 - 0.02, 0.04, capOuter - rimT * 2 - 0.02);
    flue.position.set(0, height - 0.04, 0);
    chG.add(flue);

    group.add(chG);
    archStats.chimneysBuilt++;

    if (smokeOut && worldRef) {
      const wp = new THREE.Vector3(localX, yBase + height + 0.65, localZ);
      wp.applyAxisAngle(new THREE.Vector3(0, 1, 0), worldRef.rotY);
      wp.x += worldRef.x;
      wp.y += worldRef.y;
      wp.z += worldRef.z;
      smokeOut.push(wp);
    }
  }

  /**
   * Add a timber side porch (~35% of Tudor houses):
   * - 0.24m square corner posts
   * - Plank deck protruding +0.20m beyond wall line
   * - Evenly spaced vertical wood balusters & pitched canopy
   */
  function addSidePorch(group, sideSign, hostW, depth, yGround = 0.55) {
    const pW = 1.95;
    const pD = Math.min(depth * 0.64, 3.8);
    const px = sideSign * (hostW * 0.5 + pW * 0.5);
    const pz = depth * 0.08;
    const pg = new THREE.Group();
    pg.position.set(px, 0, pz);

    // Stone foundation under deck so slopes never expose gaps
    const base = markMacro(new THREE.Mesh(trackGeo(makeBoxGeo(pW + 0.2, 0.90, pD + 0.2, 2.0, 2.0)), matStoneBase), 'porch_base_macro');
    base.position.set(sideSign * 0.1, 0.10, 0);
    pg.add(base);

    // Wooden plank deck protruding +0.20m
    const deck = markMacro(new THREE.Mesh(trackGeo(makeBoxGeo(pW + 0.20, 0.16, pD + 0.20, 2.0, 2.0)), matWoodWarm), 'porch_deck_macro');
    deck.position.set(sideSign * 0.10, yGround + 0.02, 0);
    pg.add(deck);

    // 2 outer square timber posts (0.24m × 0.24m)
    const postH = 2.45;
    const outerX = sideSign * (pW * 0.5 - 0.12);
    for (const sz of [-1, 1]) {
      addBeam(pg, outerX, yGround + postH * 0.5, sz * (pD * 0.5 - 0.12), 0.24, postH, 0.24);
    }
    // Outer top beam
    addBeam(pg, outerX, yGround + postH - 0.08, 0, 0.20, 0.20, pD + 0.12);

    // Sloped porch roof canopy leaning down from host wall
    const porchRoof = markMacro(new THREE.Mesh(trackGeo(makeBoxGeo(pW + 0.58, 0.16, pD + 0.52, 2.0, 2.8)), matWoodDark), 'porch_roof_macro');
    porchRoof.position.set(sideSign * 0.10, yGround + postH + 0.28, 0);
    porchRoof.rotation.z = sideSign * -0.34;
    pg.add(porchRoof);

    // Handrail + rhythmic vertical balusters along outer & rear side
    const railY = yGround + 0.92;
    addBeam(pg, outerX, railY, 0, 0.14, 0.10, pD - 0.24);
    for (let zOff = -pD * 0.5 + 0.42; zOff <= pD * 0.5 - 0.42 + 0.01; zOff += 0.38) {
      addBeam(pg, outerX, yGround + 0.48, zOff, 0.09, 0.80, 0.09);
    }
    // Back rail connecting porch post to wall
    addBeam(pg, 0, railY, -pD * 0.5 + 0.12, pW - 0.16, 0.10, 0.14);
    for (let xOff = -pW * 0.5 + 0.38; xOff <= pW * 0.5 - 0.38 + 0.01; xOff += 0.38) {
      addBeam(pg, xOff, yGround + 0.48, -pD * 0.5 + 0.12, 0.09, 0.80, 0.09);
    }

    group.add(pg);
    archStats.porchesBuilt++;
  }

  function addHangingLantern(group, x, y, z, rotY = 0) {
    const lg = new THREE.Group();
    lg.position.set(x, y, z);
    lg.rotation.y = rotY;
    const arm = markDetail(new THREE.Mesh(lanternArmGeo, matIron), 'lantern_arm_detail');
    arm.position.set(0, 0.22, 0.26);
    lg.add(arm);
    const cap = markDetail(new THREE.Mesh(lanternCapGeo, matIron), 'lantern_cap_detail');
    cap.position.set(0, 0.06, 0.48);
    lg.add(cap);
    const core = markDetail(new THREE.Mesh(lanternCoreGeo, matLampGlow), 'lantern_glow_detail');
    core.position.set(0, -0.16, 0.48);
    lg.add(core);
    group.add(lg);
  }

  function addCornerIvyDecal(group, x, y, z, rotY = 0, scale = 1.0, flipX = false) {
    const ivy = markDetail(new THREE.Mesh(ivyPlaneGeo, matIvyDecal), 'ivy_decal_detail');
    ivy.position.set(x, y, z);
    ivy.rotation.y = rotY;
    ivy.scale.set(flipX ? -scale : scale, scale, 1);
    group.add(ivy);
  }

  function addHangingSign(group, x, y, z, rotY, signMat) {
    const sg = new THREE.Group();
    sg.position.set(x, y, z);
    sg.rotation.y = rotY;
    const br = markDetail(new THREE.Mesh(signBracketGeo, matIron), 'sign_bracket_detail');
    br.position.set(0, 0.78, 0.92);
    sg.add(br);
    const chL = markDetail(new THREE.Mesh(signChainGeo, matIron), 'sign_chain_detail');
    chL.position.set(0, 0.50, 0.62);
    sg.add(chL);
    const chR = markDetail(new THREE.Mesh(signChainGeo, matIron), 'sign_chain_detail');
    chR.position.set(0, 0.50, 1.42);
    sg.add(chR);
    const board = markDetail(new THREE.Mesh(signPlaneGeo, signMat), 'sign_board_detail');
    board.rotation.y = Math.PI * 0.5;
    board.position.set(0, -0.38, 1.02);
    sg.add(board);
    group.add(sg);
  }

  /**
   * CORE MULTI-LAYER 3D TUDOR MASS:
   * - Stone plinth (+0.12m overhang, 0.55m above grade, -0.35m below grade)
   * - Plaster main body + optional 2nd jettied story (+0.14m overhang)
   * - Solid triangular plaster gable wall with steep pitch (58°–62°)
   * - Raised corner timber posts (0.26m, +0.09–0.12m proud), horizontal sill & eave beams
   * - Gable diagonal braces (V / Y / X) + fascia + thick 0.18m overhanging tile roof + ridgeCap
   */
  function addTudorBlock(group, opts) {
    const w = opts.w;
    const d = opts.d;
    const h1 = opts.h1 ?? 3.0;
    const h2 = opts.h2 ?? 0;
    const ox = opts.ox ?? 0;
    const oz = opts.oz ?? 0;
    const roofMat = resolveRoofMat(opts.roof);
    const plasterMat = resolvePlasterMat(opts.plasterVariant ?? 0);
    const braceStyle = opts.braceStyle ?? 'V';
    const lit = Boolean(opts.lit);
    const litUpper = opts.litUpper !== undefined ? Boolean(opts.litUpper) : lit;

    const bg = new THREE.Group();
    bg.position.set(ox, 0, oz);

    // 1. Stone plinth (+0.12m per side, top at +0.55m, bottom buried at -0.35m)
    const plinthH = 0.90;
    const plinthTop = 0.55;
    const plinthGeo = trackGeo(makeBoxGeo(w + 0.24, plinthH, d + 0.24, 2.2, 2.2));
    const plinth = markMacro(new THREE.Mesh(plinthGeo, matStoneBase), 'house_plinth_macro');
    plinth.position.y = plinthTop - plinthH * 0.5;
    bg.add(plinth);
    archStats.worldUvBoxesBuilt++;

    // 2. Ground-story plaster body (macro)
    const bodyGeo = trackGeo(makeBoxGeo(w, h1, d, 2.8, 2.8));
    const body = markMacro(new THREE.Mesh(bodyGeo, plasterMat), 'house_body_macro');
    body.position.y = plinthTop + h1 * 0.5;
    bg.add(body);
    archStats.worldUvBoxesBuilt++;

    // Raised timber corner posts (0.26×0.26m, projecting +0.09..0.11m past plaster)
    const postHalfX = w * 0.5 + 0.01;
    const postHalfZ = d * 0.5 + 0.01;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addBeam(bg, sx * postHalfX, plinthTop + h1 * 0.5, sz * postHalfZ, 0.26, h1 + 0.06, 0.26);
      }
    }
    // Lower sill beam right atop plinth (+0.10m proud)
    addBeam(bg, 0, plinthTop + 0.11, d * 0.5 + 0.09, w + 0.28, 0.22, 0.18);
    addBeam(bg, 0, plinthTop + 0.11, -d * 0.5 - 0.09, w + 0.28, 0.22, 0.18);
    addBeam(bg, w * 0.5 + 0.09, plinthTop + 0.11, 0, 0.18, 0.22, d + 0.28);
    addBeam(bg, -w * 0.5 - 0.09, plinthTop + 0.11, 0, 0.18, 0.22, d + 0.28);

    // Waist / eave horizontal tie beam
    let eaveY = plinthTop + h1;
    let upperW = w;
    let upperD = d;

    if (h2 > 0) {
      const jetty = opts.jetty ?? 0.18;
      upperW = w + jetty * 2;
      upperD = d + jetty * 2;
      const body2Geo = trackGeo(makeBoxGeo(upperW, h2, upperD, 2.8, 2.8));
      const body2 = markMacro(new THREE.Mesh(body2Geo, plasterMat), 'house_upper_macro');
      body2.position.y = eaveY + h2 * 0.5;
      bg.add(body2);

      // Subtle wood corbels supporting jetty overhang
      for (const sz of [-1, 1]) {
        for (const bx of [-w * 0.34, 0, w * 0.34]) {
          const cb = markDetail(new THREE.Mesh(corbelGeo, matWoodDark), 'jetty_corbel_detail');
          cb.position.set(bx, eaveY - 0.18, sz * (d * 0.5 + 0.12));
          bg.add(cb);
        }
      }
      // Upper-story corner posts (0.26m)
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addBeam(bg, sx * (upperW * 0.5 + 0.01), eaveY + h2 * 0.5, sz * (upperD * 0.5 + 0.01), 0.26, h2 + 0.06, 0.26);
        }
      }
      // Upper horizontal timber divider beam
      addBeam(bg, 0, eaveY + 0.10, upperD * 0.5 + 0.09, upperW + 0.28, 0.22, 0.20);
      addBeam(bg, 0, eaveY + 0.10, -upperD * 0.5 - 0.09, upperW + 0.28, 0.22, 0.20);
      addBeam(bg, upperW * 0.5 + 0.09, eaveY + 0.10, 0, 0.20, 0.22, upperD + 0.28);
      addBeam(bg, -upperW * 0.5 - 0.09, eaveY + 0.10, 0, 0.20, 0.22, upperD + 0.28);

      eaveY += h2;
    } else {
      // Side horizontal eave plates (+0.09m proud)
      addBeam(bg, w * 0.5 + 0.09, eaveY - 0.06, 0, 0.18, 0.22, d + 0.26);
      addBeam(bg, -w * 0.5 - 0.09, eaveY - 0.06, 0, 0.18, 0.22, d + 0.26);
    }

    // 3. Steep triangular gable wall (58°–62° pitch) or hipped roof accent
    const pitchTan = opts.pitchTan ?? 1.66; // ~59° default!
    const ridgeH = opts.ridgeH ?? Math.min(4.85, Math.max(3.6, upperW * 0.5 * pitchTan));

    if (opts.hipped) {
      const hipGeo = trackGeo(createHipRoofGeo(upperW, upperD, ridgeH, 0.24, 0.44, false));
      const hip = markMacro(new THREE.Mesh(hipGeo, roofMat), 'roof_hip_macro');
      hip.position.y = eaveY;
      bg.add(hip);
      const rLen = Math.max(0.8, upperD * 0.52);
      const rc = markMacro(new THREE.Mesh(trackGeo(createRidgeCapGeo(rLen, 0.36, 0.32, false)), matStoneDark), 'roof_ridgecap_macro');
      rc.position.y = eaveY + ridgeH + 0.12;
      group.add(rc);
      archStats.gablesBuilt++;
    } else {
      const gableGeo = trackGeo(createGableWallGeo(upperW, ridgeH, upperD, 2.8, 2.8, false));
      const gable = markMacro(new THREE.Mesh(gableGeo, plasterMat), 'house_gable_macro');
      gable.position.y = eaveY;
      bg.add(gable);

      // Thick 0.18m overhanging roof slabs (0.38m side, 0.46m gable), ridgeCap & fascia
      addSteepTiledRoof(bg, upperW, upperD, eaveY, ridgeH, roofMat, 0.38, 0.46);

      // Signature diagonal V/Y/X gable braces on front (+Z) & back (-Z) gable faces
      if (opts.gableBraces !== false) {
        addGableTimberBracing(bg, upperW, ridgeH, eaveY, upperD * 0.5, 1, braceStyle);
        addGableTimberBracing(bg, upperW, ridgeH, eaveY, -upperD * 0.5, -1, braceStyle);
      }

      // Attic recessed windows centered inside front & back gable triangles
      if (opts.atticWindows !== false) {
        const awY = eaveY + ridgeH * 0.28;
        const winScale = Math.min(1.0, upperW / 5.4);
        addRecessedWindow(bg, 0, awY, upperD * 0.5, 0, 0.96 * winScale, 1.12 * winScale, litUpper);
        addRecessedWindow(bg, 0, awY, -upperD * 0.5, Math.PI, 0.96 * winScale, 1.12 * winScale, false);
      }
    }

    // 4. Side facade recessed windows + vertical bay posts
    if (opts.sideWindows !== false) {
      const sideCount = d >= 6.4 ? 2 : 1;
      for (const sx of [-1, 1]) {
        const skipSide = opts.skipWindowSide === sx;
        if (skipSide) continue;
        // Mid vertical framing timber between bays
        addBeam(bg, sx * (w * 0.5 + 0.08), plinthTop + h1 * 0.5, 0, 0.16, h1, 0.18);
        for (let i = 0; i < sideCount; i++) {
          const lz = sideCount === 1 ? 0 : (i === 0 ? -d * 0.24 : d * 0.24);
          addRecessedWindow(bg, sx * (w * 0.5), plinthTop + h1 * 0.56, lz, sx * Math.PI * 0.5, 0.96, 1.14, lit && i === 0);
        }
        if (h2 > 0) {
          addBeam(bg, sx * (upperW * 0.5 + 0.08), plinthTop + h1 + h2 * 0.5, 0, 0.16, h2, 0.18);
          addRecessedWindow(bg, sx * (upperW * 0.5), plinthTop + h1 + h2 * 0.52, 0, sx * Math.PI * 0.5, 1.02, 1.18, litUpper);
        }
      }
    }

    // Back ground-floor recessed window
    if (opts.backWindows !== false) {
      const bY = plinthTop + h1 * 0.56;
      addRecessedWindow(bg, -w * 0.22, bY, -d * 0.5, Math.PI, 0.98, 1.18, false);
      addRecessedWindow(bg,  w * 0.22, bY, -d * 0.5, Math.PI, 0.98, 1.18, false);
    }

    group.add(bg);
    return { eaveY, ridgeH, upperW, upperD, plinthTop, h1, h2 };
  }

  /**
   * Build an asymmetric side wing (`sideWing`, ~65% of Tudor houses):
   * - 0.48×W wide, 0.62×D deep
   * - Ridge lower than main ridge by 1.4–2.0m
   * - Separate stone plinth + plaster walls + thick tiled gable roof + recessed window
   */
  function addSideWing(group, mainW, mainD, mainRidgeTop, sideSign, roofMat, opts = {}) {
    const wingW = Math.max(2.6, mainW * 0.48);
    const wingD = Math.max(3.4, mainD * 0.62);
    const wingH = Math.max(2.5, (opts.h1 ?? 3.0) - 0.35);
    const wingRidgeH = Math.max(2.2, wingW * 0.5 * 1.55);
    // Keep wing ridge strictly 1.4–2.0m lower than main ridge peak!
    const targetPeak = Math.min(mainRidgeTop - 1.55, 0.55 + wingH + wingRidgeH);
    const clampedRidge = Math.max(1.85, targetPeak - (0.55 + wingH));
    const wx = sideSign * (mainW * 0.5 + wingW * 0.5 - 0.16);
    const wz = (opts.offsetZ ?? -mainD * 0.10);

    const wg = new THREE.Group();
    wg.position.set(wx, 0, wz);
    addTudorBlock(wg, {
      w: wingW,
      d: wingD,
      h1: wingH,
      h2: 0,
      ridgeH: clampedRidge,
      roof: opts.wingRoofKey || 'terracotta',
      plasterVariant: opts.plasterVariant ?? 1,
      braceStyle: 'V',
      lit: Boolean(opts.lit),
      atticWindows: false,
      sideWindows: false,
      backWindows: false,
    });
    // Front & outer side recessed windows on wing
    addRecessedWindow(wg, 0, 0.55 + wingH * 0.55, wingD * 0.5, 0, 0.88, 1.06, Boolean(opts.lit));
    addRecessedWindow(wg, sideSign * (wingW * 0.5), 0.55 + wingH * 0.55, 0, sideSign * Math.PI * 0.5, 0.88, 1.06, false);

    // Override roof material explicitly if supplied
    void roofMat;
    group.add(wg);
    archStats.wingsBuilt++;
    return { wx, wz, wingW, wingD, wingTop: 0.55 + wingH + clampedRidge, wingEave: 0.55 + wingH };
  }

  /**
   * Place flanking front ground-floor windows + centered recessed front door.
   */
  function addMainFrontFacade(group, w, d, h1, h2, plinthTop, lit, seedNum, doubleDoor = false) {
    const fz = d * 0.5;
    addRecessedDoor(group, 0, fz, 0, doubleDoor, false, plinthTop - 0.55);
    const winX = Math.max(1.58, w * 0.31);
    const winY = plinthTop + h1 * 0.58;
    if (w >= 4.9) {
      addRecessedWindow(group, -winX, winY, fz, 0, 0.92, 1.12, lit, seedNum);
      addRecessedWindow(group,  winX, winY, fz, 0, 0.92, 1.12, lit, seedNum + 2);
    }
    if (h2 > 0) {
      const upperZ = fz + 0.18;
      const uy = plinthTop + h1 + h2 * 0.52;
      addRecessedWindow(group, -w * 0.25, uy, upperZ, 0, 0.96, 1.14, lit, seedNum + 1);
      addRecessedWindow(group,  w * 0.25, uy, upperZ, 0, 0.96, 1.14, lit, seedNum + 3);
    }
    addHangingLantern(group, Math.min(w * 0.5 - 0.38, 1.12), plinthTop + 2.25, fz + 0.08, 0);
  }

  // =========================================================================
  // ARCHETYPE A: Steep-Gable Tudor Cottage / Townhouse (4.8–6.6m × 5.2–7.2m)
  //   65% get asymmetric sideWing, 35% get timber sidePorch!
  // =========================================================================
  function buildTownhouseA(opts = {}) {
    const g = new THREE.Group();
    const sIdx = (opts.seed ?? 0) + archStats.housesBuilt;
    const hA = detHash(sIdx * 3.17 + 1.3);
    const hB = detHash(sIdx * 7.41 + 4.7);
    const hC = detHash(sIdx * 11.23 + 9.1);

    const w = opts.w ?? (5.0 + hA * 1.5);       // 5.0–6.5m
    const d = opts.d ?? (5.6 + hB * 1.5);       // 5.6–7.1m
    const h1 = 2.85 + hC * 0.35;                // 2.85–3.20m
    const hasUpper = hB > 0.56;
    const h2 = hasUpper ? 2.2 : 0;
    const braceCycle = ['V', 'Y', 'X'];
    const braceStyle = braceCycle[Math.abs(sIdx) % 3];
    const roofKey = opts.roof ?? 'terracotta';
    const wingSide = hA > 0.5 ? 1 : -1;
    const hasWing = opts.sideWing !== undefined ? opts.sideWing : hC < 0.65; // ~65%
    const hasPorch = opts.sidePorch !== undefined ? opts.sidePorch : hB < 0.35; // ~35%
    const pitchTan = 1.60 + hA * 0.24;          // 58°–61.5° steep pitch!
    const ridgeH = Math.min(4.80, Math.max(3.65, w * 0.5 * pitchTan));

    const info = addTudorBlock(g, {
      w, d, h1, h2,
      jetty: 0.16,
      ridgeH,
      roof: roofKey,
      plasterVariant: sIdx % 2,
      braceStyle,
      lit: opts.lit ?? (sIdx % 3 === 0),
      skipWindowSide: hasWing ? wingSide : 0,
    });
    const mainPeak = info.eaveY + info.ridgeH;
    addMainFrontFacade(g, w, d, h1, h2, info.plinthTop, Boolean(opts.lit), sIdx);

    let chX = -wingSide * (w * 0.5 + 0.14);
    let chZ = -d * 0.16;
    let chY = info.plinthTop;
    let chH = info.eaveY + info.ridgeH * 0.72 + 1.85 - chY;

    if (hasWing) {
      const wingRoofKey = opts.wingRoof || (roofKey === 'teal' ? 'terracotta' : roofKey === 'red' ? 'woodBrown' : roofKey);
      const wingInfo = addSideWing(g, w, d, mainPeak, wingSide, resolveRoofMat(wingRoofKey), {
        h1,
        wingRoofKey,
        plasterVariant: (sIdx + 1) % 2,
        lit: opts.lit,
      });
      // Chimney right at the junction between main roof and side wing, rising clearly above wing ridge!
      chX = wingSide * (w * 0.5 - 0.18);
      chZ = wingInfo.wz + wingInfo.wingD * 0.34;
      chY = info.plinthTop;
      chH = Math.max(wingInfo.wingEave + 2.35, wingInfo.wingTop + 1.15) + hB * 0.55 - chY;
    }

    if (hasPorch) {
      addSidePorch(g, -wingSide, w, d, info.plinthTop);
    }

    addStoneChimney(g, chX, chY, chZ, Math.max(4.4, chH), opts.smokeOut, opts.worldRef);

    if (opts.ivy) {
      addCornerIvyDecal(g, -w * 0.5 + 1.1, info.plinthTop + 1.4, d * 0.5 + 0.18, 0, 0.78, false);
    }

    archStats.housesBuilt++;
    const fpX = w * 0.5 + (hasWing ? w * 0.48 : hasPorch ? 2.1 : 0.7);
    return { group: g, footprint: { rx: fpX, rz: d * 0.5 + 0.9 } };
  }

  // =========================================================================
  // ARCHETYPE B: Asymmetric L-Shaped Tudor House (main 2-story + side wing + porch)
  // =========================================================================
  function buildLHouseB(opts = {}) {
    const g = new THREE.Group();
    const sIdx = (opts.seed ?? 1) + archStats.housesBuilt;
    const hA = detHash(sIdx * 4.31 + 2.1);
    const mw = opts.w ?? 6.2;
    const md = opts.d ?? 6.9;
    const h1 = 3.05;
    const h2 = 2.35;
    const roofKey = opts.roof ?? 'terracotta';
    const wingSide = hA > 0.45 ? 1 : -1;

    const info = addTudorBlock(g, {
      w: mw, d: md, h1, h2,
      jetty: 0.18,
      ridgeH: 4.75,
      roof: roofKey,
      plasterVariant: 0,
      braceStyle: sIdx % 2 === 0 ? 'Y' : 'X',
      lit: opts.lit ?? true,
      skipWindowSide: wingSide,
    });
    const mainPeak = info.eaveY + info.ridgeH;
    addMainFrontFacade(g, mw, md, h1, h2, info.plinthTop, Boolean(opts.lit ?? true), sIdx);

    const wingRoofKey = opts.wingRoof ?? (roofKey === 'teal' ? 'terracotta' : 'teal');
    const wingInfo = addSideWing(g, mw, md, mainPeak, wingSide, resolveRoofMat(wingRoofKey), {
      h1: 2.95,
      wingRoofKey,
      plasterVariant: 1,
      lit: Boolean(opts.wingLit),
      offsetZ: -md * 0.08,
    });

    // Timber porch tucked beside opposite flank
    addSidePorch(g, -wingSide, mw, md, info.plinthTop);

    // Tall junction stone chimney soaring clearly above secondary roof ridge!
    addStoneChimney(
      g,
      wingSide * (mw * 0.5 - 0.15),
      info.plinthTop,
      wingInfo.wz + wingInfo.wingD * 0.38,
      Math.max(wingInfo.wingEave + 2.45, wingInfo.wingTop + 1.25) - info.plinthTop,
      opts.smokeOut,
      opts.worldRef
    );

    if (opts.ivy !== false) {
      addCornerIvyDecal(g, -wingSide * (mw * 0.5 - 1.05), info.plinthTop + 1.5, md * 0.5 + 0.18, 0, 0.85, wingSide < 0);
    }

    archStats.housesBuilt++;
    return { group: g, footprint: { rx: mw * 0.5 + wingInfo.wingW + 0.8, rz: md * 0.5 + 1.0 } };
  }

  // =========================================================================
  // ARCHETYPE C: Merchant Tudor Townhouse (octagonal slate turret + timber balcony)
  // =========================================================================
  function buildMerchantTowerC(opts = {}) {
    const g = new THREE.Group();
    const sIdx = (opts.seed ?? 2) + archStats.housesBuilt;
    const mw = opts.w ?? 6.4;
    const md = opts.d ?? 7.1;
    const h1 = 3.15;
    const h2 = 2.65;
    const roofKey = opts.roof ?? 'terracotta';

    const info = addTudorBlock(g, {
      w: mw, d: md, h1, h2,
      jetty: 0.20,
      ridgeH: 4.80,
      roof: roofKey,
      plasterVariant: 0,
      braceStyle: 'X',
      lit: true,
    });
    addMainFrontFacade(g, mw, md, h1, h2, info.plinthTop, true, sIdx);

    // Octagonal corner stair turret with slate conical spire & metal finial
    const tx = -mw * 0.5 - 0.35;
    const tz = md * 0.5 - 0.55;
    const turBaseGeo = trackGeo(syncGeoAttrs(new THREE.CylinderGeometry(1.55, 1.72, 6.2, 8), false));
    applyWorldBoxUV(turBaseGeo, 2.2, 2.2);
    const turBase = markMacro(new THREE.Mesh(turBaseGeo, matStoneBase), 'turret_base_macro');
    turBase.position.set(tx, 2.75, tz);
    g.add(turBase);

    const turUpperGeo = trackGeo(syncGeoAttrs(new THREE.CylinderGeometry(1.68, 1.62, 2.75, 8), false));
    applyWorldBoxUV(turUpperGeo, 2.2, 2.2);
    const turUpper = markMacro(new THREE.Mesh(turUpperGeo, matPlasterWarm), 'turret_upper_macro');
    turUpper.position.set(tx, 7.20, tz);
    g.add(turUpper);

    const turCollar = markDetail(new THREE.Mesh(trackGeo(syncGeoAttrs(new THREE.CylinderGeometry(1.88, 1.72, 0.28, 8), false)), matWoodDark), 'turret_collar_detail');
    turCollar.position.set(tx, 8.62, tz);
    g.add(turCollar);

    const turCapGeo = trackGeo(syncGeoAttrs(new THREE.ConeGeometry(2.12, 4.4, 8), false));
    applyWorldBoxUV(turCapGeo, 2.0, 2.8);
    const turCap = markMacro(new THREE.Mesh(turCapGeo, matRoofMap.teal), 'turret_roof_macro');
    turCap.position.set(tx, 10.95, tz);
    g.add(turCap);

    const turFin = markDetail(new THREE.Mesh(trackGeo(syncGeoAttrs(new THREE.OctahedronGeometry(0.28, 0), false)), matGold), 'turret_finial_detail');
    turFin.position.set(tx, 13.35, tz);
    g.add(turFin);

    // Upper-story wooden balcony with evenly spaced balusters
    const bx = 1.05;
    const bz = md * 0.5 + 0.85;
    const balY = info.plinthTop + h1 + 0.08;
    addBeam(g, bx, balY, bz, 3.2, 0.16, 1.12, 0, 0, 0, matWoodWarm);
    addBeam(g, bx, balY + 0.90, bz + 0.48, 3.2, 0.12, 0.14, 0, 0, 0, matWoodDark);
    for (let ox = -1.45; ox <= 1.46; ox += 0.36) {
      addBeam(g, bx + ox, balY + 0.46, bz + 0.48, 0.09, 0.82, 0.09);
    }

    // Tall side cold-stone chimney
    addStoneChimney(g, mw * 0.5 + 0.22, info.plinthTop, -md * 0.18, info.eaveY + 3.2 - info.plinthTop, opts.smokeOut, opts.worldRef);

    archStats.housesBuilt++;
    return { group: g, footprint: { rx: mw * 0.5 + 2.1, rz: md * 0.5 + 1.5 } };
  }

  // =========================================================================
  // ARCHETYPE D: Grand Noble Tudor Villa (wide facade, gabled portico, twin chimneys)
  // =========================================================================
  function buildNobleVillaD(opts = {}) {
    const g = new THREE.Group();
    const mw = opts.w ?? 6.6;
    const md = opts.d ?? 7.2;
    const h1 = 3.20;
    const h2 = 2.80;
    const roofKey = opts.roof ?? 'teal';

    const info = addTudorBlock(g, {
      w: mw, d: md, h1, h2,
      jetty: 0.22,
      ridgeH: 4.80,
      roof: roofKey,
      hipped: false,
      plasterVariant: 0,
      braceStyle: 'Y',
      lit: true,
    });
    const mainPeak = info.eaveY + info.ridgeH;

    // Symmetric side wing + opposite timber porch for majestic noble silhouette
    const rightWing = addSideWing(g, mw, md, mainPeak, 1, resolveRoofMat(opts.accentRoof ?? 'red'), {
      h1: 3.10,
      wingRoofKey: opts.accentRoof ?? 'red',
      plasterVariant: 1,
      lit: true,
    });
    addSidePorch(g, -1, mw, md, info.plinthTop);

    // Wide stepped stone entrance terrace + double recessed oak door
    const terr = markMacro(new THREE.Mesh(trackGeo(makeBoxGeo(4.8, 0.85, 1.5, 2.2, 2.2)), matStoneTrim), 'villa_terrace_macro');
    terr.position.set(0, 0.14, md * 0.5 + 0.72);
    g.add(terr);
    addMainFrontFacade(g, mw, md, h1, h2, info.plinthTop, true, 4, true);

    // Twin tall cold-stone chimneys framing the steep slate roof
    addStoneChimney(g, rightWing.wx - rightWing.wingW * 0.42, info.plinthTop, rightWing.wz + rightWing.wingD * 0.35, rightWing.wingEave + 2.5 - info.plinthTop, opts.smokeOut, opts.worldRef);
    addStoneChimney(g, -mw * 0.5 - 0.14, info.plinthTop, -md * 0.22, info.eaveY + 3.4 - info.plinthTop, null, null);

    archStats.housesBuilt++;
    return { group: g, footprint: { rx: mw * 0.5 + rightWing.wingW + 1.0, rz: md * 0.5 + 1.8 } };
  }

  // =========================================================================
  // ARCHETYPE E: Blacksmith Forge (full Tudor residence + open forge hearth)
  // =========================================================================
  function buildBlacksmithForgeE(opts = {}) {
    const g = new THREE.Group();
    const emberMeshes = [];

    const resInfo = addTudorBlock(g, {
      w: 6.2, d: 6.8, h1: 3.15, h2: 2.35,
      ox: -3.2, oz: -0.4,
      roof: 'woodBrown',
      braceStyle: 'V',
      lit: true,
      ridgeH: 4.65,
    });
    addRecessedDoor(g, -3.2, 3.0, 0, false, false, 0);
    addRecessedWindow(g, -4.8, 2.2, 3.0, 0, 0.92, 1.12, true);
    addRecessedWindow(g, -1.6, 2.2, 3.0, 0, 0.92, 1.12, true);

    // Open stone pavilion platform for the forge hearth
    const floor = markMacro(new THREE.Mesh(trackGeo(makeBoxGeo(8.2, 0.92, 7.6, 2.8, 2.8)), matStoneDark), 'forge_floor_macro');
    floor.position.set(4.1, 0.10, -0.2);
    g.add(floor);

    const postH = 3.8;
    for (const px of [0.6, 7.6]) {
      for (const pz of [-3.4, 3.0]) {
        addBeam(g, px, 0.55 + postH * 0.5, pz, 0.44, postH, 0.44);
      }
    }
    const shedG = new THREE.Group();
    shedG.position.set(4.1, 0, -0.2);
    addSteepTiledRoof(shedG, 7.2, 6.8, 0.55 + postH, 2.9, matRoofMap.woodBrown, 0.42, 0.46);
    g.add(shedG);

    // Brick furnace hearth + glowing fire mouth
    const hearth = markMacro(new THREE.Mesh(trackGeo(makeBoxGeo(3.4, 3.4, 2.8, 2.2, 2.2)), matBrick), 'forge_hearth_macro');
    hearth.position.set(4.0, 2.2, -2.2);
    g.add(hearth);
    const hood = markMacro(new THREE.Mesh(trackGeo(makeBoxGeo(3.8, 0.85, 3.2, 2.2, 2.2)), matStoneDark), 'forge_hood_macro');
    hood.position.set(4.0, 4.1, -2.1);
    g.add(hood);
    const fireBack = markDetail(new THREE.Mesh(unitBoxGeo, matEmberGlow), 'forge_fire_glow');
    fireBack.scale.set(2.0, 1.4, 0.35);
    fireBack.position.set(4.0, 1.65, -0.78);
    g.add(fireBack);
    const fireCore = markDetail(new THREE.Mesh(unitBoxGeo, matEmberCore), 'forge_fire_core');
    fireCore.scale.set(1.2, 0.72, 0.42);
    fireCore.position.set(4.0, 1.38, -0.72);
    g.add(fireCore);
    emberMeshes.push(fireBack, fireCore);

    // Soaring stone forge chimney + residence chimney
    addStoneChimney(g, 4.0, 4.2, -2.3, 6.2, opts.smokeOut, opts.worldRef);
    addStoneChimney(g, -6.3, resInfo.plinthTop, -1.8, resInfo.eaveY + 3.0 - resInfo.plinthTop, null, null);

    // Iron anvil on stump + quenching tub + weapon rack + coal pile
    const stump = markDetail(new THREE.Mesh(trackGeo(syncGeoAttrs(new THREE.CylinderGeometry(0.55, 0.65, 0.92, 8), false)), matWoodDark), 'forge_stump_detail');
    stump.position.set(3.8, 0.98, 0.9);
    g.add(stump);
    const anvilBase = markDetail(new THREE.Mesh(unitBoxGeo, matIron), 'forge_anvil_detail');
    anvilBase.scale.set(0.95, 0.34, 0.56);
    anvilBase.position.set(3.8, 1.56, 0.9);
    g.add(anvilBase);
    const anvilTop = markDetail(new THREE.Mesh(unitBoxGeo, matSteel), 'forge_anvil_detail');
    anvilTop.scale.set(1.48, 0.34, 0.62);
    anvilTop.position.set(3.92, 1.88, 0.9);
    g.add(anvilTop);

    const tub = markDetail(new THREE.Mesh(trackGeo(syncGeoAttrs(new THREE.CylinderGeometry(0.88, 0.78, 0.88, 8), false)), matBarrel), 'forge_tub_detail');
    tub.position.set(6.4, 0.96, 0.4);
    g.add(tub);
    const tubWater = markDetail(new THREE.Mesh(trackGeo(syncGeoAttrs(new THREE.CylinderGeometry(0.74, 0.74, 0.12, 8), false)), matWater), 'forge_water_detail');
    tubWater.position.set(6.4, 1.38, 0.4);
    g.add(tubWater);

    const rack = new THREE.Group();
    rack.position.set(1.5, 0.55, 2.2);
    rack.rotation.y = 0.25;
    addBeam(rack, 0, 0.92, 0, 2.3, 1.75, 0.22);
    for (const sx of [-0.72, -0.22, 0.28]) {
      const blade = markDetail(new THREE.Mesh(unitBoxGeo, matSteel), 'forge_sword_detail');
      blade.scale.set(0.14, 1.35, 0.08);
      blade.position.set(sx, 1.15, 0.18);
      rack.add(blade);
      const guard = markDetail(new THREE.Mesh(unitBoxGeo, matGold), 'forge_sword_detail');
      guard.scale.set(0.42, 0.12, 0.12);
      guard.position.set(sx, 0.56, 0.18);
      rack.add(guard);
    }
    const shield = markDetail(new THREE.Mesh(trackGeo(syncGeoAttrs(new THREE.CylinderGeometry(0.48, 0.36, 0.14, 6), false)), matWineRed), 'forge_shield_detail');
    shield.rotation.x = Math.PI * 0.5;
    shield.position.set(0.78, 1.05, 0.18);
    rack.add(shield);
    g.add(rack);

    for (const [cx, cz, s] of [[6.8, -1.8, 0.75], [6.1, -2.2, 0.58], [7.1, -1.2, 0.52]]) {
      const coal = markDetail(new THREE.Mesh(trackGeo(syncGeoAttrs(new THREE.DodecahedronGeometry(s, 0), false)), matCoal), 'forge_coal_detail');
      coal.scale.set(1.2, 0.75, 1.1);
      coal.position.set(cx, 0.78, cz);
      g.add(coal);
    }

    addHangingSign(g, 7.6, 3.6, 3.0, 0, matSignBlacksmith);
    addHangingLantern(g, 0.6, 3.5, 3.0, 0);

    archStats.housesBuilt++;
    return { group: g, emberMeshes, footprint: { rx: 8.6, rz: 4.8 } };
  }

  // =========================================================================
  // ARCHETYPE F: Grand Tavern (Angel's Share-style L-Tavern + pergola patio)
  // =========================================================================
  function buildTavernF(opts = {}) {
    const g = new THREE.Group();

    const mainInfo = addTudorBlock(g, {
      w: 6.8, d: 7.4, h1: 3.25, h2: 2.85,
      ox: -1.8, oz: -1.2,
      jetty: 0.22,
      roof: 'red',
      braceStyle: 'X',
      lit: true,
      ridgeH: 4.85,
    });
    const wing = new THREE.Group();
    wing.position.set(4.0, 0, -2.0);
    wing.rotation.y = Math.PI * 0.5;
    addTudorBlock(wing, {
      w: 5.4, d: 5.6, h1: 3.0, h2: 2.1,
      roof: 'terracotta',
      braceStyle: 'Y',
      lit: true,
      ridgeH: 4.0,
    });
    g.add(wing);

    addRecessedDoor(g, -1.8, 2.5, 0, true, true, 0);
    addRecessedWindow(g, -4.0, 2.2, 2.5, 0, 1.0, 1.2, true, 0);
    addRecessedWindow(g,  0.4, 2.2, 2.5, 0, 1.0, 1.2, true, 1);
    addHangingSign(g, 1.8, 3.9, 2.7, 0, matSignTavern);
    addHangingLantern(g, -4.2, 3.5, 2.6, 0);
    addHangingLantern(g,  0.6, 3.5, 2.6, 0);

    // 3 Giant Oak Wine Barrels
    for (let i = 0; i < 3; i++) {
      const bx = 4.2 + (i === 2 ? 0.8 : i * 1.9);
      const bz = i === 2 ? 1.4 : 2.5;
      const by = i === 2 ? 0.1 : 0.96;
      const bar = markDetail(new THREE.Mesh(giantBarrelGeo, matBarrel), 'tavern_barrel_detail');
      bar.rotation.z = i === 2 ? 0 : Math.PI * 0.5;
      bar.rotation.y = i === 2 ? 0.3 : 0.0;
      bar.position.set(bx, by + (i === 2 ? 1.18 : 0.25), bz);
      g.add(bar);
      for (const ho of [-0.70, 0.70]) {
        const hoop = markDetail(new THREE.Mesh(giantHoopGeo, matIron), 'tavern_hoop_detail');
        hoop.rotation.z = bar.rotation.z;
        hoop.position.set(bx + (i === 2 ? 0 : ho), by + (i === 2 ? 1.18 + ho : 0.25), bz);
        g.add(hoop);
      }
    }

    // Outdoor patio terrace + vine pergola
    const patio = markMacro(new THREE.Mesh(trackGeo(makeBoxGeo(8.8, 0.48, 5.2, 2.6, 2.6)), matStoneTrim), 'tavern_patio_macro');
    patio.position.set(3.8, 0.18, 4.8);
    g.add(patio);
    for (const px of [0.2, 3.8, 7.4]) {
      for (const pz of [2.8, 6.8]) {
        addBeam(g, px, 2.0, pz, 0.26, 3.4, 0.26);
      }
    }
    for (let bz = 2.8; bz <= 6.81; bz += 1.35) {
      addBeam(g, 3.8, 3.72, bz, 7.8, 0.20, 0.20, 0, 0, 0, matWoodWarm);
    }
    const vineRoof = markDetail(new THREE.Mesh(trackGeo(syncGeoAttrs(new THREE.PlaneGeometry(7.6, 4.4), false)), matPergolaVine), 'tavern_vine_detail');
    vineRoof.rotation.x = -Math.PI * 0.5;
    vineRoof.position.set(3.8, 3.86, 4.8);
    g.add(vineRoof);

    // Outdoor dining tables + foaming tankards
    for (const [tx, tz] of [[2.2, 4.8], [5.4, 4.8]]) {
      const tg = new THREE.Group();
      tg.position.set(tx, 0.42, tz);
      addBeam(tg, 0, 0.80, 0, 2.2, 0.16, 1.18, 0, 0, 0, matWoodWarm);
      for (const sx of [-0.78, 0.78]) {
        addBeam(tg, sx, 0.40, 0, 0.20, 0.80, 0.82);
      }
      for (const sz of [-0.88, 0.88]) {
        addBeam(tg, 0, 0.45, sz, 2.0, 0.14, 0.36, 0, 0, 0, matWoodWarm);
      }
      for (const [mx, mz] of [[-0.42, 0.12], [0.38, -0.18]]) {
        const mug = markDetail(new THREE.Mesh(tankardGeo, matBarrel), 'tavern_mug_detail');
        mug.position.set(mx, 1.02, mz);
        tg.add(mug);
        const foam = markDetail(new THREE.Mesh(mugFoamGeo, matFlowerCream), 'tavern_mug_detail');
        foam.position.set(mx, 1.16, mz);
        tg.add(foam);
      }
      g.add(tg);
    }

    addStoneChimney(g, -5.3, mainInfo.plinthTop, -2.5, mainInfo.eaveY + 3.4 - mainInfo.plinthTop, opts.smokeOut, opts.worldRef);
    addStoneChimney(g, 1.7, mainInfo.plinthTop, -2.2, mainInfo.eaveY + 2.8 - mainInfo.plinthTop, null, null);
    addCornerIvyDecal(g, -4.6, 2.3, 2.68, 0, 0.88, false);

    archStats.housesBuilt++;
    return { group: g, footprint: { rx: 9.2, rz: 7.8 } };
  }

  // =========================================================================
  // FLOWER SHOP & GLASS CONSERVATORY
  // =========================================================================
  function buildFlowerShopGreenhouse(opts = {}) {
    const g = new THREE.Group();
    const shopInfo = addTudorBlock(g, {
      w: 5.4, d: 6.2, h1: 3.0, h2: 0,
      ox: -2.0, oz: 0,
      roof: 'teal',
      braceStyle: 'V',
      lit: true,
      ridgeH: 4.35,
    });
    addRecessedDoor(g, -2.0, 3.1, 0, false, false, 0);
    addRecessedWindow(g, -3.6, 2.1, 3.1, 0, 0.88, 1.08, true, 3);

    const ghFrame = markMacro(new THREE.Mesh(trackGeo(makeBoxGeo(4.8, 0.96, 5.4, 2.2, 2.2)), matStoneBase), 'greenhouse_base_macro');
    ghFrame.position.set(3.0, 0.14, 0);
    g.add(ghFrame);
    const ghGlass = markDetail(new THREE.Mesh(unitBoxGeo, matGlass), 'greenhouse_glass_detail');
    ghGlass.scale.set(4.5, 2.7, 5.1);
    ghGlass.position.set(3.0, 1.95, 0);
    g.add(ghGlass);
    const ghRoofGeo = trackGeo(createGableWallGeo(4.7, 2.0, 5.3, 2.0, 2.0, false));
    const ghRoof = markDetail(new THREE.Mesh(ghRoofGeo, matGlass), 'greenhouse_roof_detail');
    ghRoof.position.set(3.0, 3.3, 0);
    g.add(ghRoof);
    for (const px of [0.75, 3.0, 5.25]) {
      for (const pz of [-2.55, 2.55]) {
        addBeam(g, px, 1.95, pz, 0.20, 2.9, 0.20, 0, 0, 0, matWoodWarm);
      }
    }
    for (let s = 0; s < 3; s++) {
      addBeam(g, 3.0, 0.22 + s * 0.12, 3.1 - s * 0.42, 3.9, 0.30 + s * 0.22, 0.72, 0, 0, 0, matWoodWarm);
      for (let k = -1.4; k <= 1.41; k += 0.7) {
        const pot = markDetail(new THREE.Mesh(fPetalGeo, flowerMats[Math.abs(Math.round(k * 2 + s)) % flowerMats.length]), 'greenhouse_flower_detail');
        pot.scale.set(1.3, 1.4, 1.3);
        pot.position.set(3.0 + k, 0.52 + s * 0.22, 3.1 - s * 0.42);
        g.add(pot);
      }
    }
    addHangingSign(g, 0.6, 3.2, 3.1, 0, matSignFlower);
    addStoneChimney(g, -4.8, shopInfo.plinthTop, -1.2, shopInfo.eaveY + 2.8 - shopInfo.plinthTop, null, null);
    addCornerIvyDecal(g, -4.3, 2.0, 3.26, 0, 0.78, false);
    archStats.housesBuilt++;
    return { group: g, footprint: { rx: 6.2, rz: 4.2 } };
  }

  // =========================================================================
  // MARKET STALL, QUEST BOARD, COOKING STALL & WAYPOINT
  // =========================================================================
  function buildMarketStallRich(colorIdx = 0, isAlchemist = false) {
    const g = new THREE.Group();
    const awningMat = isAlchemist ? matAwningAlchemist : matAwnings[colorIdx % matAwnings.length];
    const counter = markDetail(new THREE.Mesh(trackGeo(makeBoxGeo(4.4, 1.2, 2.0, 2.0, 2.0)), matWoodWarm), 'stall_counter_detail');
    counter.position.y = 0.60;
    g.add(counter);

    for (const sx of [-2.0, 2.0]) {
      for (const sz of [-0.85, 0.85]) {
        addBeam(g, sx, 1.6, sz, 0.20, 3.2, 0.20);
      }
    }
    const awning = markDetail(new THREE.Mesh(trackGeo(makeBoxGeo(4.9, 0.16, 2.9, 2.0, 2.0)), awningMat), 'stall_awning_detail');
    awning.position.set(0, 3.15, 0.12);
    awning.rotation.x = 0.22;
    g.add(awning);

    if (isAlchemist) {
      const potionMats = [matPotionCyan, matPotionPink, matPotionGold, matPotionCyan];
      for (let i = 0; i < 4; i++) {
        const vx = -1.3 + i * 0.88;
        const vial = markDetail(new THREE.Mesh(trackGeo(syncGeoAttrs(new THREE.CylinderGeometry(0.20, 0.28, 0.64, 6), false)), potionMats[i]), 'stall_vial_detail');
        vial.position.set(vx, 1.50, 0.18);
        g.add(vial);
        const cork = markDetail(new THREE.Mesh(trackGeo(syncGeoAttrs(new THREE.CylinderGeometry(0.10, 0.11, 0.18, 5), false)), matWoodDark), 'stall_vial_detail');
        cork.position.set(vx, 1.88, 0.18);
        g.add(cork);
      }
    } else if (colorIdx % 3 === 0) {
      for (const [ox, m] of [[-1.25, matVeggieOrange], [0, matVeggieGreen], [1.25, matFlowerRed]]) {
        addBeam(g, ox, 1.38, 0.1, 1.05, 0.38, 1.05);
        const pile = markDetail(new THREE.Mesh(trackGeo(syncGeoAttrs(new THREE.DodecahedronGeometry(0.42, 0), false)), m), 'stall_goods_detail');
        pile.scale.set(1.1, 0.72, 1.0);
        pile.position.set(ox, 1.62, 0.1);
        g.add(pile);
      }
    } else if (colorIdx % 3 === 1) {
      for (const [ox, h] of [[-1.15, 0.74], [0, 0.96], [1.2, 0.66]]) {
        const jar = markDetail(new THREE.Mesh(trackGeo(syncGeoAttrs(new THREE.CylinderGeometry(0.20, 0.34, h, 7), false)), matCeramic), 'stall_jar_detail');
        jar.position.set(ox, 1.20 + h * 0.5, 0.15);
        g.add(jar);
      }
    } else {
      for (const ox of [-1.15, -0.28, 0.58]) {
        const loaf = markDetail(new THREE.Mesh(unitBoxGeo, matBread), 'stall_bread_detail');
        loaf.scale.set(0.64, 0.34, 0.46);
        loaf.position.set(ox, 1.38, 0.18);
        g.add(loaf);
      }
      const keg = markDetail(new THREE.Mesh(barrelBodyGeo, matBarrel), 'stall_keg_detail');
      keg.scale.set(0.65, 0.60, 0.65);
      keg.position.set(1.4, 1.60, 0);
      g.add(keg);
    }
    return g;
  }

  function buildQuestBoard() {
    const g = new THREE.Group();
    for (const sx of [-2.1, 2.1]) {
      addBeam(g, sx, 2.1, 0, 0.34, 4.2, 0.34);
    }
    const board = markDetail(new THREE.Mesh(trackGeo(makeBoxGeo(3.9, 2.4, 0.24, 3.9, 2.4)), matQuestBoard), 'quest_board_detail');
    board.position.set(0, 2.4, 0);
    g.add(board);
    const rG = new THREE.Group();
    rG.position.set(0, 0, 0);
    rG.rotation.y = Math.PI * 0.5;
    addSteepTiledRoof(rG, 1.6, 4.8, 3.9, 1.05, matRoofMap.terracotta, 0.28, 0.32);
    g.add(rG);
    addHangingLantern(g, 2.1, 3.2, 0.32, 0);
    return g;
  }

  function buildCookingStall() {
    const g = new THREE.Group();
    const emberMeshes = [];
    g.add(buildMarketStallRich(2, false));
    const stove = markDetail(new THREE.Mesh(trackGeo(makeBoxGeo(1.6, 1.1, 1.3, 1.8, 1.8)), matBrick), 'cook_stove_detail');
    stove.position.set(2.8, 0.55, 0.2);
    g.add(stove);
    const fire = markDetail(new THREE.Mesh(unitBoxGeo, matEmberGlow), 'cook_fire_glow');
    fire.scale.set(0.85, 0.42, 0.85);
    fire.position.set(2.8, 1.15, 0.2);
    g.add(fire);
    emberMeshes.push(fire);
    const pot = markDetail(new THREE.Mesh(trackGeo(syncGeoAttrs(new THREE.CylinderGeometry(0.54, 0.45, 0.68, 8), false)), matIron), 'cook_pot_detail');
    pot.position.set(2.8, 1.56, 0.2);
    g.add(pot);
    const broth = markDetail(new THREE.Mesh(trackGeo(syncGeoAttrs(new THREE.CylinderGeometry(0.42, 0.42, 0.1, 8), false)), matEmberCore), 'cook_broth_detail');
    broth.position.set(2.8, 1.88, 0.2);
    g.add(broth);
    addHangingSign(g, -2.0, 2.9, 0.9, 0, matSignFood);
    const tGroup = new THREE.Group();
    tGroup.position.set(0.0, 0, 3.0);
    addBeam(tGroup, 0, 0.82, 0, 2.4, 0.18, 1.2, 0, 0, 0, matWoodWarm);
    for (const sx of [-0.85, 0.85]) addBeam(tGroup, sx, 0.41, 0, 0.20, 0.82, 0.80);
    for (const sz of [-0.92, 0.92]) addBeam(tGroup, 0, 0.46, sz, 2.1, 0.15, 0.38, 0, 0, 0, matWoodWarm);
    g.add(tGroup);
    return { group: g, emberMeshes };
  }

  function buildWaypoint() {
    const g = new THREE.Group();
    const base = markMacro(new THREE.Mesh(trackGeo(syncGeoAttrs(new THREE.CylinderGeometry(1.15, 1.55, 0.8, 8), false)), matStoneTrim), 'waypoint_base_macro');
    base.position.y = 0.4;
    g.add(base);
    const pillar = markMacro(new THREE.Mesh(trackGeo(syncGeoAttrs(new THREE.CylinderGeometry(0.45, 0.72, 3.4, 6), false)), matStoneDark), 'waypoint_pillar_macro');
    pillar.position.y = 2.4;
    g.add(pillar);
    const rim = markDetail(new THREE.Mesh(trackGeo(syncGeoAttrs(new THREE.TorusGeometry(0.92, 0.1, 6, 16), false)), matWaypointGlow), 'waypoint_glow_detail');
    rim.rotation.x = Math.PI * 0.5;
    rim.position.y = 0.85;
    g.add(rim);
    const crystal = markDetail(new THREE.Mesh(trackGeo(syncGeoAttrs(new THREE.OctahedronGeometry(0.85, 0), false)), matWaypointGlow), 'waypoint_crystal_detail');
    crystal.scale.set(0.68, 1.65, 0.68);
    crystal.position.y = 5.4;
    crystal.userData.dynamic = true;
    g.add(crystal);
    const halo = markDetail(new THREE.Mesh(trackGeo(syncGeoAttrs(new THREE.PlaneGeometry(3.2, 3.2), false)), matWaypointHalo), 'waypoint_halo_detail');
    halo.rotation.x = -Math.PI * 0.5;
    halo.position.y = 0.92;
    g.add(halo);
    return { group: g, crystal, baseY: 5.4 };
  }

  function syncAtmosphere(preset) {
    if (preset.id === 'night') {
      matWindowLit.emissiveIntensity = 0.45;
      matLampGlow.color.set('#ffebaa');
      matEmberGlow.color.set('#ff9933');
      matEmberCore.color.set('#fff08a');
    } else if (preset.id === 'golden') {
      matWindowLit.emissiveIntensity = 0.24;
      matLampGlow.color.set('#ffe299');
      matEmberGlow.color.set('#ff8229');
      matEmberCore.color.set('#ffd966');
    } else if (preset.id === 'morning') {
      matWindowLit.emissiveIntensity = 0.05;
      matLampGlow.color.set('#ffdd85');
      matEmberGlow.color.set('#ff7024');
      matEmberCore.color.set('#ffc64b');
    } else {
      matWindowLit.emissiveIntensity = 0.04;
      matLampGlow.color.set('#ffd270');
      matEmberGlow.color.set('#ff6b21');
      matEmberCore.color.set('#ffbd45');
    }
  }

  function dispose() {
    for (const d of disposables) d.dispose();
  }

  return {
    buildTownhouseA,
    buildLHouseB,
    buildMerchantTowerC,
    buildNobleVillaD,
    buildBlacksmithForgeE,
    buildTavernF,
    buildFlowerShopGreenhouse,
    buildMarketStallRich,
    buildQuestBoard,
    buildCookingStall,
    buildWaypoint,
    getArchStats: () => ({ ...archStats }),
    materials: {
      matStoneBase,
      matStoneTrim,
      matStoneDark,
      matChimneyStone,
      matPlaster,
      matWoodDark,
      matWoodWarm,
      matWoodDoor,
      matWindowDay,
      matWindowLit,
      matIron,
      matLampGlow,
      matWater,
      matPergolaVine,
      matBarrel,
    },
    syncAtmosphere,
    dispose,
  };
}

export {
  KIT_ARCHETYPES,
  CITY_ROOF_TINTS,
  KIT_SCALE_RULES,
  createKitShowroomSystem,
  upgradeWindmillsWithKitCap,
} from './kitHouseBuilder.js';

