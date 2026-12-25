import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  CITY_CENTER,
  CITY_WALL_RADIUS,
  CITY_GATE_HALF_SPAN,
  CITY_GATE_CENTER,
  CITY_WALL_VERTICES,
  CITY_TIER_Y,
  CITY_BRIDGE,
  CITY_EAST_PIER,
  WINDRISE_TREE,
  VILLAGES,
  getCityTierHeight,
} from './settlements.js';
import { getTerrainHeight } from './terrain.js';
import { PROP_LOD_RADIUS } from './worldConfig.js';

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
function applyVerticalAO(geo, bottomShade = 0.65, topShade = 1.0) {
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
 * Build a battered (sloped outward at bottom) trapezoidal wall prism centered on local X,
 * local Y in [0, height], local +Z pointing outward away from the city center.
 */
function createBatteredPrismGeometry(len, bottomBack, bottomFront, topBack, topFront, height, tileU = 9.0, tileV = 9.0, bottomAO = 0.56, topAO = 0.90) {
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
function scaleBoxUVs(geo, width, height, depth, tileSize = 9.0) {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(norm.getX(i));
    const ay = Math.abs(norm.getY(i));
    if (ax > 0.5) {
      uv.setXY(i, (pos.getZ(i) + depth * 0.5) / tileSize, (pos.getY(i) + height * 0.5) / tileSize);
    } else if (ay > 0.5) {
      uv.setXY(i, (pos.getX(i) + width * 0.5) / tileSize, (pos.getZ(i) + depth * 0.5) / tileSize);
    } else {
      uv.setXY(i, (pos.getX(i) + width * 0.5) / tileSize, (pos.getY(i) + height * 0.5) / tileSize);
    }
  }
  uv.needsUpdate = true;
  return geo;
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
export function createArchitectureSystem(textures, seed = 4207) {
  const root = new THREE.Group();
  root.name = 'architecture_world';

  const silhouetteGroup = new THREE.Group();
  silhouetteGroup.name = 'architecture_silhouette';
  root.add(silhouetteGroup);

  // Per-zone micro-prop LOD groups toggled cleanly within PROP_LOD_RADIUS (260m)
  const makeMicroZone = (name, x, z, radius = 0) => {
    const g = new THREE.Group();
    g.name = name;
    root.add(g);
    const zone = { name, x, z, radius, group: g, lamps: [], barrels: [], crates: [], fences: [], vines: [], flowers: [], pumpkins: [] };
    return zone;
  };
  const zoneCity = makeMicroZone('micro_city', CITY_CENTER.x, CITY_CENTER.z, CITY_WALL_RADIUS);
  const zoneBridge = makeMicroZone('micro_bridge', 0, (CITY_BRIDGE.zStart + CITY_BRIDGE.zEnd) * 0.5, 65);
  const zoneWindrise = makeMicroZone('micro_windrise', WINDRISE_TREE.x, WINDRISE_TREE.z, 25);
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
  const battlementRecords = [];
  const parapetRecords = [];

  // InstancedMesh batching arrays for the 4-tier Mondstadt fortress walls & outer foliage
  const wallButtressRecords = [];
  const wallArrowSlitRecords = [];
  const wallCorbelRecords = [];
  const wallMachSlotRecords = [];
  const wallMerlonRecords = [];
  const wallCapstoneRecords = [];
  const scaffoldPoleRecords = [];
  const scaffoldDeckRecords = [];
  const colonnadePillarRecords = [];
  const outerTreeRecords = [];
  const outerBushRecords = [];
  const outerBoulderRecords = [];

  const disposables = [];
  const trackGeo = (g) => { disposables.push(g); return g; };
  const trackMat = (m) => { disposables.push(m); return m; };

  // Shared materials (ZERO external assets, ZERO PointLights!)
  const matStone = trackMat(new THREE.MeshLambertMaterial({ map: textures.castleStone, color: 0xffffff }));
  const matStoneDark = trackMat(new THREE.MeshLambertMaterial({ map: textures.castleStone, color: 0xb0aba0 }));
  const matWallStoneAO = trackMat(new THREE.MeshLambertMaterial({ map: textures.castleStone, color: 0xffffff, vertexColors: true }));
  const matPlinthAO = trackMat(new THREE.MeshLambertMaterial({ map: textures.castlePlinthStone, color: 0xffffff, vertexColors: true }));
  const matStoneTrim = trackMat(new THREE.MeshLambertMaterial({ map: textures.castleStone, color: 0xe6e1d5 }));
  const matDarkRecess = trackMat(new THREE.MeshBasicMaterial({ color: 0x20221f }));
  const matTunnelDark = trackMat(new THREE.MeshBasicMaterial({ color: 0x161816 }));
  const matCobble = trackMat(new THREE.MeshLambertMaterial({ map: textures.cobblestone, color: 0xffffff }));
  const matTudorWin = trackMat(new THREE.MeshLambertMaterial({ map: textures.tudorWindow, color: 0xffffff }));
  const matTudorIvy = trackMat(new THREE.MeshLambertMaterial({ map: textures.tudorWindowIvy, color: 0xffffff }));
  const matTudorLit = trackMat(new THREE.MeshLambertMaterial({
    map: textures.tudorWindowLit,
    color: 0xffffff,
    emissive: new THREE.Color('#ffbe4f'),
    emissiveMap: textures.tudorWindowLitEmissive,
    emissiveIntensity: 0.14,
  }));
  const matRoofTerracotta = trackMat(new THREE.MeshLambertMaterial({ map: textures.roofTerracotta, color: 0xffffff }));
  const matRoofTeal = trackMat(new THREE.MeshLambertMaterial({ map: textures.roofTeal, color: 0xffffff }));
  const matRoofCathedralSlate = trackMat(new THREE.MeshLambertMaterial({ map: textures.roofCathedralSlate, color: 0xffffff }));
  const matRoofBurgundy = trackMat(new THREE.MeshLambertMaterial({ map: textures.roofBurgundy, color: 0xffffff }));
  // Tiled repeating cobblestone materials so 320m courtyards show crisp pixel flagstones!
  const cobblePlazaTex = textures.cobblestone.clone();
  cobblePlazaTex.needsUpdate = true;
  cobblePlazaTex.repeat.set(42, 42);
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
  cobbleT2Tex.repeat.set(30, 12);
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
    color: 0xfffcf2,
    emissive: new THREE.Color('#fff5dc'),
    emissiveMap: textures.windmillSail,
    emissiveIntensity: 0.42,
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
  const matOuterLeaf = trackMat(new THREE.MeshLambertMaterial({
    map: textures.broadleaf,
    alphaTest: 0.5,
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
  }));
  const matOuterTrunk = trackMat(new THREE.MeshLambertMaterial({ map: textures.bark, color: 0x9b8066 }));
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
  function addWindmill(x, z, rotY, scale = 1.0, phase = 0, yBaseOverride = null, bladeCount = 5) {
    const yBase = yBaseOverride ?? getTerrainHeight(x, z, seed);
    const group = new THREE.Group();
    group.position.set(x, yBase, z);
    group.rotation.y = rotY;

    const baseH = 11.2 * scale;
    const base = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.5 * scale, 4.9 * scale, baseH + 4.0, 10)), matStone);
    base.position.y = baseH * 0.5 - 1.5;
    group.add(base);

    const collar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(4.4 * scale, 4.1 * scale, 0.9 * scale, 10)), matWoodDark);
    collar.position.y = baseH;
    group.add(collar);

    const upperH = 13.8 * scale;
    const upper = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.7 * scale, 3.6 * scale, upperH, 10)), matTudorWin);
    upper.position.y = baseH + upperH * 0.5;
    group.add(upper);

    // Conical teal-slate roof cap
    const capH = 7.4 * scale;
    const cap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(3.85 * scale, capH, 10)), matRoofTeal);
    cap.position.y = baseH + upperH + capH * 0.48;
    group.add(cap);
    const finial = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14 * scale, 0.24 * scale, 3.2 * scale, 5)), matGoldTrim);
    finial.position.y = baseH + upperH + capH + 1.1 * scale;
    group.add(finial);

    const hub = new THREE.Group();
    hub.position.set(0, baseH + upperH - 1.2 * scale, 3.35 * scale);
    const hubAxle = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.65 * scale, 0.65 * scale, 1.8 * scale, 6)), matWoodDark);
    hubAxle.rotation.x = Math.PI * 0.5;
    hub.add(hubAxle);

    // Broad solid trapezoidal cream linen canvas sail geometry!
    const sailLen = 13.4 * scale;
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
    const sparGeo = trackGeo(new THREE.BoxGeometry(0.32 * scale, sailLen + 0.5 * scale, 0.28 * scale));

    for (let i = 0; i < bladeCount; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI * 2) / bladeCount;
      const spar = new THREE.Mesh(sparGeo, matWoodDark);
      spar.position.y = sailLen * 0.5;
      arm.add(spar);

      const sail = new THREE.Mesh(sailGeo, matSail);
      sail.position.z = 0.14 * scale;
      arm.add(sail);
      hub.add(arm);
    }

    hub.rotation.z = phase;
    group.add(hub);
    silhouetteGroup.add(group);
    animatedWindmills.push({ hub, speed: 0.28 + (phase % 0.14), phase });
    addShadow(x, yBase, z, 6.2 * scale, 6.2 * scale);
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

  function addBanner(x, y, z, rotY, scale = 1.0, useCrimson = false) {
    const h = (useCrimson ? 6.2 : 5.2) * scale;
    const w = 2.4 * scale;
    const geo = trackGeo(new THREE.PlaneGeometry(w, h, 2, 6));
    geo.translate(0, -h * 0.5, 0);
    const mesh = new THREE.Mesh(geo, useCrimson ? matBannerCrimson : matBanner);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    silhouetteGroup.add(mesh);
  }

  function addStoneStaircase(x, zBottom, yBottom, zTop, yTop, width) {
    const steps = 12;
    const dz = (zTop - zBottom) / steps;
    const dy = (yTop - yBottom) / steps;
    const stepGeos = [];
    for (let i = 0; i < steps; i++) {
      const sg = new THREE.BoxGeometry(width, Math.abs(dy) + 0.9, Math.abs(dz) + 0.4);
      sg.translate(x, yBottom + dy * (i + 0.5) - 0.25, zBottom + dz * (i + 0.5));
      stepGeos.push(sg);
    }
    const merged = trackGeo(mergeGeometries(stepGeos, false));
    stepGeos.forEach((g) => g.dispose());
    silhouetteGroup.add(new THREE.Mesh(merged, matCobble));

    const slopeLen = Math.hypot(zTop - zBottom, yTop - yBottom);
    const angle = Math.atan2(yTop - yBottom, zBottom - zTop);
    const railGeo = trackGeo(new THREE.BoxGeometry(1.3, 2.2, slopeLen));
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(railGeo, matStoneDark);
      rail.position.set(x + side * (width * 0.5 + 0.55), (yBottom + yTop) * 0.5 + 0.65, (zBottom + zTop) * 0.5);
      rail.rotation.x = angle;
      silhouetteGroup.add(rail);
    }
  }

  // =========================================================================
  // 1. GRAND ~115m × 14m MULTI-ARCH SOUTH STONE BRIDGE + GATEHOUSES BOTH ENDS
  // =========================================================================
  {
    const bLen = CITY_BRIDGE.zEnd - CITY_BRIDGE.zStart;
    const segs = 16;
    const segLen = bLen / segs;
    const deckGeos = [];
    const underGeos = [];

    for (let i = 0; i < segs; i++) {
      const t = (i + 0.5) / segs;
      const z = CITY_BRIDGE.zStart + t * bLen;
      const arch = Math.sin(t * Math.PI) * CITY_BRIDGE.archHeight;
      const slope = Math.cos(t * Math.PI) * (Math.PI / bLen) * CITY_BRIDGE.archHeight;
      const tilt = -Math.atan(slope);

      const dGeo = new THREE.BoxGeometry(CITY_BRIDGE.width, 1.1, segLen + 0.35);
      dGeo.rotateX(tilt);
      dGeo.translate(CITY_BRIDGE.x, CITY_BRIDGE.deckY + arch - 0.55, z);
      deckGeos.push(dGeo);

      const uGeo = new THREE.BoxGeometry(CITY_BRIDGE.width + 0.5, 1.6, segLen + 0.4);
      uGeo.rotateX(tilt);
      uGeo.translate(CITY_BRIDGE.x, CITY_BRIDGE.deckY + arch - 1.55, z);
      underGeos.push(uGeo);

      for (const side of [-1, 1]) {
        parapetRecords.push({
          x: CITY_BRIDGE.x + side * (CITY_BRIDGE.width * 0.5 - 0.55),
          y: CITY_BRIDGE.deckY + arch + 0.72,
          z,
          sx: 1.0,
          sy: 1.4,
          sz: segLen * 0.96,
        });
      }
    }

    const mergedDeck = trackGeo(mergeGeometries(deckGeos, false));
    const mergedUnder = trackGeo(mergeGeometries(underGeos, false));
    deckGeos.forEach((g) => g.dispose());
    underGeos.forEach((g) => g.dispose());
    silhouetteGroup.add(new THREE.Mesh(mergedDeck, matCobble));
    silhouetteGroup.add(new THREE.Mesh(mergedUnder, matStone));

    const pierGeo = trackGeo(new THREE.BoxGeometry(CITY_BRIDGE.width + 1.4, 13.5, 4.6));
    const capGeo = trackGeo(new THREE.BoxGeometry(CITY_BRIDGE.width + 2.6, 1.2, 5.4));
    for (const pz of CITY_BRIDGE.piersZ) {
      const t = (pz - CITY_BRIDGE.zStart) / bLen;
      const arch = Math.sin(t * Math.PI) * CITY_BRIDGE.archHeight;
      const pier = new THREE.Mesh(pierGeo, matStoneDark);
      pier.position.set(CITY_BRIDGE.x, CITY_BRIDGE.deckY + arch - 7.1, pz);
      silhouetteGroup.add(pier);

      const cap = new THREE.Mesh(capGeo, matStone);
      cap.position.set(CITY_BRIDGE.x, CITY_BRIDGE.deckY + arch - 1.6, pz);
      silhouetteGroup.add(cap);

      for (const side of [-1, 1]) {
        zoneBridge.lamps.push({
          x: CITY_BRIDGE.x + side * (CITY_BRIDGE.width * 0.5 - 0.45),
          y: CITY_BRIDGE.deckY + arch + 1.2,
          z: pz,
        });
      }
    }

    // South Lakeside Gatehouse & stone approach cheeks feeding cleanly onto offset bridge
    const bx = CITY_BRIDGE.x;
    const bhGroup = new THREE.Group();
    bhGroup.position.set(bx, 4.3, CITY_BRIDGE.zEnd);
    const pillarGeo = trackGeo(new THREE.BoxGeometry(4.0, 12.6, 4.6));
    for (const side of [-1, 1]) {
      const pl = new THREE.Mesh(pillarGeo, matStone);
      pl.position.set(side * 8.4, 5.6, 0);
      bhGroup.add(pl);
      const pBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.8, 3.4, 5.4)), matPlinthAO);
      pBase.position.set(side * 8.4, 0.5, 0);
      bhGroup.add(pBase);
      const pCrown = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.0, 1.4, 5.6)), matStoneTrim);
      pCrown.position.set(side * 8.4, 12.2, 0);
      bhGroup.add(pCrown);
      const pCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.4, 0.5, 6.0)), matStoneDark);
      pCap.position.set(side * 8.4, 13.1, 0);
      bhGroup.add(pCap);
    }
    const lintel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(20.6, 2.8, 3.8)), matStone);
    lintel.position.set(0, 10.9, 0);
    bhGroup.add(lintel);
    const archTrim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(13.2, 1.0, 4.2)), matStoneDark);
    archTrim.position.set(0, 9.2, 0);
    bhGroup.add(archTrim);
    const crenGeo = trackGeo(new THREE.BoxGeometry(2.0, 1.5, 1.4));
    for (let cx = -6.0; cx <= 6.0; cx += 3.0) {
      const c = new THREE.Mesh(crenGeo, matStoneDark);
      c.position.set(cx, 13.0, 1.15);
      bhGroup.add(c);
    }
    silhouetteGroup.add(bhGroup);
    addBanner(bx - 8.4, 10.0, CITY_BRIDGE.zEnd + 2.6, 0, 1.05, true);
    addBanner(bx + 8.4, 10.0, CITY_BRIDGE.zEnd + 2.6, 0, 1.05, true);

    // Bridge-to-Gate apron cheek walls + low lanterns & stone flower boxes at gate foot!
    for (const side of [-1, 1]) {
      const cheek = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.4, 2.1, 11.0)), matStone);
      cheek.position.set(bx + side * 7.8, CITY_TIER_Y.tier1 + 0.9, CITY_GATE_CENTER.z + 7.0);
      silhouetteGroup.add(cheek);
      const cheekCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.75, 0.35, 11.4)), matStoneTrim);
      cheekCap.position.set(bx + side * 7.8, CITY_TIER_Y.tier1 + 2.05, CITY_GATE_CENTER.z + 7.0);
      silhouetteGroup.add(cheekCap);

      zoneBridge.lamps.push({ x: bx + side * 8.2, y: CITY_TIER_Y.tier1 + 0.15, z: CITY_GATE_CENTER.z + 10.0 });
      zoneBridge.flowers.push({ x: bx + side * 11.2, y: CITY_TIER_Y.tier1 + 0.14, z: CITY_GATE_CENTER.z + 9.2 });
    }
  }

  // Secondary East Wooden Harbor Causeway / Pier (~100m exit out of citadel!)
  {
    const eLen = CITY_EAST_PIER.xEnd - CITY_EAST_PIER.xStart;
    const deck = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(eLen, 0.75, CITY_EAST_PIER.width)),
      matWoodDark
    );
    deck.position.set((CITY_EAST_PIER.xStart + CITY_EAST_PIER.xEnd) * 0.5, CITY_EAST_PIER.deckY, CITY_EAST_PIER.z);
    silhouetteGroup.add(deck);

    const pileGeo = trackGeo(new THREE.CylinderGeometry(0.45, 0.52, 11.0, 6));
    for (const px of CITY_EAST_PIER.piersX) {
      for (const sz of [-2.8, 2.8]) {
        const pile = new THREE.Mesh(pileGeo, matBarrel);
        pile.position.set(px, CITY_EAST_PIER.deckY - 4.8, CITY_EAST_PIER.z + sz);
        silhouetteGroup.add(pile);
      }
      zoneBridge.lamps.push({ x: px, y: CITY_EAST_PIER.deckY + 0.35, z: CITY_EAST_PIER.z + 3.1 });
    }
    // Low timber side rails running cleanly along the East Pier causeway
    const railGeo = trackGeo(new THREE.BoxGeometry(eLen - 2.0, 0.48, 0.36));
    for (const sz of [-CITY_EAST_PIER.width * 0.5 + 0.25, CITY_EAST_PIER.width * 0.5 - 0.25]) {
      const rail = new THREE.Mesh(railGeo, matBarrel);
      rail.position.set((CITY_EAST_PIER.xStart + CITY_EAST_PIER.xEnd) * 0.5, CITY_EAST_PIER.deckY + 0.62, CITY_EAST_PIER.z + sz);
      silhouetteGroup.add(rail);
    }
  }

  // =========================================================================
  // 2. CLOSED 15-VERTEX MONDSTADT FORTRESS WALL — 4-TIER DETAIL, SQUARE GATE
  //    TOWERS, RECESSED DOUBLE-ARCH GATEHOUSE & OCTAGONAL BASTION TOWERS!
  // =========================================================================
  {
    const verts = CITY_WALL_VERTICES;
    const N = verts.length;

    const getWallTopAtZ = (z) => {
      const t = Math.max(0, Math.min(1, (-z - 60) / 160));
      return 19.2 + t * t * (3 - 2 * t) * 7.8; // 19.2m south -> 27.0m north crown
    };

    const getWallBaseAt = (x, z) => {
      return Math.max(CITY_TIER_Y.tier1, getCityTierHeight(x, z) * 0.62);
    };

    // Build EVERY wall segment [i] -> [(i+1)%N] around the closed polygon!
    // Segment N-1 -> 0 is the South Great Gate (spanned solidly by the Gatehouse block).
    for (let i = 0; i < N; i++) {
      const v0 = verts[i];
      const v1 = verts[(i + 1) % N];
      if (i === N - 1) continue; // Gatehouse fills the exact span between gate_west (14) and gate_east (0)!

      const dx = v1.x - v0.x;
      const dz = v1.z - v0.z;
      const segLen = Math.hypot(dx, dz);
      const mx = (v0.x + v1.x) * 0.5;
      const mz = (v0.z + v1.z) * 0.5;

      // Guarantee outward unit normal points cleanly away from CITY_CENTER!
      let nx = -dz / segLen;
      let nz = dx / segLen;
      if (nx * (mx - CITY_CENTER.x) + nz * (mz - CITY_CENTER.z) < 0) {
        nx = -nx;
        nz = -nz;
      }
      const rotY = Math.atan2(nx, nz); // local +Z points along outward normal (nx, nz)
      const tx = nz;  // local +X tangent unit vector along edge
      const tz = -nx;

      const baseY = getWallBaseAt(mx, mz);
      const topY = getWallTopAtZ(mz);
      const deepFloor = Math.min(baseY - 8.5, -6.5); // sunk deep below lakebed / slope!
      const plinthTop = baseY + 3.6;
      const plinthH = plinthTop - deepFloor;
      const bodyTop = topY - 2.6;
      const bodyH = Math.max(6.0, bodyTop - plinthTop);
      const segOver = segLen + 2.4; // extend slightly into flanking towers -> ZERO corner cracks!

      const isEastPierSeg = mx > CITY_CENTER.x + 125 && Math.abs(mz - CITY_CENTER.z) < 28;

      const segGroup = new THREE.Group();
      segGroup.position.set(mx, 0, mz);
      segGroup.rotation.y = rotY;

      // Tier 1: Battered dark mossy stone plinth (flares +1.5m outward at base)
      const plinthGeo = trackGeo(
        createBatteredPrismGeometry(segOver, 2.8, 3.8, 2.2, 2.2, plinthH, 10.0, 8.0, 0.56, 0.88)
      );
      const plinthMesh = new THREE.Mesh(plinthGeo, matPlinthAO);
      plinthMesh.position.y = deepFloor;
      segGroup.add(plinthMesh);

      // Tier 2: Main dressed ashlar curtain wall with vertical AO (darkened under cornice overhang)
      const bodyGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(segOver, bodyH, 4.4), segOver, bodyH, 4.4, 9.0));
      applyVerticalAO(bodyGeo, 0.72, 0.64); // dark shadow tuck near base & right under overhanging cornice!
      const bodyMesh = new THREE.Mesh(bodyGeo, matWallStoneAO);
      bodyMesh.position.y = plinthTop + bodyH * 0.5;
      segGroup.add(bodyMesh);

      // Tier 3: Projecting horizontal cornice ledge (0.95m outward overhang)
      const corniceGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(segOver, 0.95, 5.5), segOver, 0.95, 5.5, 8.0));
      const corniceMesh = new THREE.Mesh(corniceGeo, matStoneTrim);
      corniceMesh.position.set(0, topY - 2.1, 0.45);
      segGroup.add(corniceMesh);

      // Tier 4a: Wall-walk cobblestone deck (~2.8m wide inside parapet) + inner low safety curb
      const walkGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(segOver, 0.85, 5.8), segOver, 0.85, 5.8, 7.0));
      const walkMesh = new THREE.Mesh(walkGeo, matCobble);
      walkMesh.position.set(0, topY - 1.2, 0.4);
      segGroup.add(walkMesh);

      const outerParapetGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(segOver, 1.4, 1.35), segOver, 1.4, 1.35, 7.5));
      applyVerticalAO(outerParapetGeo, 0.82, 1.0);
      const outerParapet = new THREE.Mesh(outerParapetGeo, matWallStoneAO);
      outerParapet.position.set(0, topY - 0.1, 2.55);
      segGroup.add(outerParapet);

      const innerCurbGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(segOver, 1.1, 0.85), segOver, 1.1, 0.85, 7.5));
      const innerCurb = new THREE.Mesh(innerCurbGeo, matStoneDark);
      innerCurb.position.set(0, topY - 0.25, -2.05);
      segGroup.add(innerCurb);

      // East Pier arched postern portal seated flush on pier deck level!
      if (isEastPierSeg) {
        const pFloor = CITY_EAST_PIER.deckY - 0.05;
        const jambGeo = trackGeo(new THREE.BoxGeometry(1.6, 8.2, 5.8));
        for (const sx of [-4.2, 4.2]) {
          const j = new THREE.Mesh(jambGeo, matStoneTrim);
          j.position.set(sx, pFloor + 3.8, 0.65);
          segGroup.add(j);
        }
        const pHead = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10.0, 1.7, 6.0)), matStoneTrim);
        pHead.position.set(0, pFloor + 8.35, 0.65);
        segGroup.add(pHead);
        const pApron = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.8, 0.7, 7.2)), matCobble);
        pApron.position.set(0, pFloor, 2.2);
        segGroup.add(pApron);
        const pVoid = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.8, 7.2, 5.4)), matTunnelDark);
        pVoid.position.set(0, pFloor + 3.7, 0.15);
        segGroup.add(pVoid);
      }

      silhouetteGroup.add(segGroup);

      // Populate InstancedMesh records along the outward face (keep clear of corner tower radii)
      const usableHalf = Math.max(0, segLen * 0.5 - 6.8);

      // Buttresses every ~16m
      const butSpacing = 16.0;
      const numBut = Math.floor((usableHalf * 2) / butSpacing);
      for (let b = 0; b <= numBut; b++) {
        const s = numBut === 0 ? 0 : -usableHalf + (b / numBut) * usableHalf * 2;
        if (isEastPierSeg && Math.abs(s) < 7.0) continue;
        const bx = mx + tx * s + nx * 2.55;
        const bz = mz + tz * s + nz * 2.55;
        wallButtressRecords.push({
          x: bx,
          y: plinthTop + bodyH * 0.46,
          z: bz,
          rotY,
          sy: bodyH * 0.92,
        });
        // Arrow slit halfway between consecutive buttresses
        if (b < numBut) {
          const sMid = s + (usableHalf * 2) / (numBut * 2);
          if (!(isEastPierSeg && Math.abs(sMid) < 7.5)) {
            wallArrowSlitRecords.push({
              x: mx + tx * sMid + nx * 2.26,
              y: plinthTop + bodyH * 0.56,
              z: mz + tz * sMid + nz * 2.26,
              rotY,
            });
          }
        }
      }

      // Machicolation corbel brackets & dark shadow slots every ~1.35m under cornice!
      const corbelStep = 1.35;
      const cCount = Math.floor((usableHalf * 2) / corbelStep);
      for (let c = 0; c <= cCount; c++) {
        const s = -usableHalf + c * corbelStep;
        if (s > usableHalf + 0.05) break;
        wallCorbelRecords.push({
          x: mx + tx * s + nx * 2.58,
          y: topY - 2.95,
          z: mz + tz * s + nz * 2.58,
          rotY,
        });
        if (c < cCount) {
          const sSlot = s + corbelStep * 0.5;
          wallMachSlotRecords.push({
            x: mx + tx * sSlot + nx * 2.38,
            y: topY - 2.82,
            z: mz + tz * sSlot + nz * 2.38,
            rotY,
          });
        }
      }

      // Battlement merlons & projecting stone capstones every ~3.4m
      const merlonStep = 3.4;
      const mCount = Math.floor((usableHalf * 2) / merlonStep);
      for (let m = 0; m <= mCount; m++) {
        const s = mCount === 0 ? 0 : -usableHalf + (m / mCount) * usableHalf * 2;
        wallMerlonRecords.push({
          x: mx + tx * s + nx * 2.55,
          y: topY + 1.48,
          z: mz + tz * s + nz * 2.55,
          rotY,
        });
        wallCapstoneRecords.push({
          x: mx + tx * s + nx * 2.55,
          y: topY + 2.48,
          z: mz + tz * s + nz * 2.55,
          rotY,
        });
      }

      // Scatter lush outer-wall trees, dense bushes & mossy boulders (thickest front-left & beside gate; clear golden beach!)
      const stepG = 7.2;
      const gCount = Math.max(5, Math.floor((segLen - 6.0) / stepG));
      for (let k = 0; k <= gCount; k++) {
        const u = gCount === 0 ? 0.5 : k / gCount;
        const sPos = -segLen * 0.5 + 4.5 + u * (segLen - 9.0) + Math.sin(i * 17.3 + k * 7.1) * 2.0;
        const baseOut = 4.6 + Math.abs(Math.sin(i * 5.7 + k * 13.1)) * 6.4;
        let ox = mx + tx * sPos + nx * baseOut;
        let oz = mz + tz * sPos + nz * baseOut;

        // Keep offset South Bridge roadway, scaffolding zone, East Pier, and front-right sandy beach clear!
        if (oz > 78 && oz < 205 && Math.abs(ox - CITY_BRIDGE.x) < 16.5) continue;
        if (ox > 60 && ox < 84 && oz > 74 && oz < 94) continue; // right-of-gate scaffolding zone
        if (ox > 140 && ox < 262 && Math.abs(oz - CITY_EAST_PIER.z) < 7.5) continue;
        if (ox > 130 && ox < 186 && oz > 4 && oz < 76) continue; // pale golden sandy beach strip!

        let oy = getTerrainHeight(ox, oz, seed);
        if (oy < 0.25) {
          ox = mx + tx * sPos + nx * 3.8;
          oz = mz + tz * sPos + nz * 3.8;
          oy = getTerrainHeight(ox, oz, seed);
          if (oy < 0.2) continue;
        }

        // Extra thick lush canopy clusters on front-left (-X, +Z) and flanking gate!
        const isFrontLush = oz > -20 && ox < 120;
        const roll = Math.abs(Math.sin(i * 31.7 + k * 19.3));
        if (roll < (isFrontLush ? 0.58 : 0.44)) {
          outerTreeRecords.push({ x: ox, y: oy - 0.35, z: oz, s: (isFrontLush ? 1.35 : 1.05) + roll * 0.95, rot: roll * 6.28 });
        } else if (roll < 0.84) {
          outerBushRecords.push({ x: ox, y: oy + 0.72, z: oz, s: 1.05 + (roll - 0.4) * 1.6, rot: roll * 6.28 });
        } else {
          outerBoulderRecords.push({ x: ox, y: oy + 0.35, z: oz, s: 1.0 + (roll - 0.75) * 3.8, rot: roll * 6.28 });
        }
      }
    }

    // -----------------------------------------------------------------------
    // 13 FLAT-TOPPED OCTAGONAL BASTION TOWERS at vertices 1..13 (NO cones!)
    // -----------------------------------------------------------------------
    for (let i = 1; i < N - 1; i++) {
      const v = verts[i];
      const baseY = getWallBaseAt(v.x, v.z);
      const topY = getWallTopAtZ(v.z) + (v.windVane ? 7.8 : 5.6);
      const deepFloor = Math.min(baseY - 8.5, -6.5);
      const plinthTop = baseY + 4.2;
      const r = 7.2;

      const tg = new THREE.Group();
      tg.position.set(v.x, 0, v.z);
      const outA = Math.atan2(v.x - CITY_CENTER.x, v.z - CITY_CENTER.z);
      tg.rotation.y = outA;

      // Battered dark mossy octagonal plinth
      const pH = plinthTop - deepFloor;
      const plinthGeo = trackGeo(new THREE.CylinderGeometry(r * 1.02, r * 1.24, pH, 8));
      applyVerticalAO(plinthGeo, 0.56, 0.86);
      const plinthMesh = new THREE.Mesh(plinthGeo, matPlinthAO);
      plinthMesh.position.y = deepFloor + pH * 0.5;
      tg.add(plinthMesh);

      // Octagonal ashlar shaft with AO darkening under crown
      const sH = topY - 2.6 - plinthTop;
      const shaftGeo = trackGeo(new THREE.CylinderGeometry(r, r * 1.02, sH, 8));
      applyVerticalAO(shaftGeo, 0.72, 0.66);
      const shaftMesh = new THREE.Mesh(shaftGeo, matWallStoneAO);
      shaftMesh.position.y = plinthTop + sH * 0.5;
      tg.add(shaftMesh);

      // Mid-shaft horizontal stone string course ring
      const midRing = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(r * 1.06, r * 1.06, 0.8, 8)), matStoneTrim);
      midRing.position.y = plinthTop + sH * 0.52;
      tg.add(midRing);

      // Flared overhanging machicolation stone crown!
      const crownGeo = trackGeo(new THREE.CylinderGeometry(r * 1.16, r * 1.02, 2.2, 8));
      const crown = new THREE.Mesh(crownGeo, matStoneTrim);
      crown.position.y = topY - 1.5;
      tg.add(crown);

      const deck = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(r * 1.12, r * 1.12, 0.5, 8)), matCobble);
      deck.position.y = topY - 0.3;
      tg.add(deck);

      // Arrow slits + corbels + flat battlements around all 8 octagonal faces
      for (let f = 0; f < 8; f++) {
        const fa = (f + 0.5) * (Math.PI / 4);
        const fnx = Math.sin(fa);
        const fnz = Math.cos(fa);
        const wf = outA + fa;
        const apothem = r * Math.cos(Math.PI / 8);

        // Arrow slits on outward-facing half of tower
        if (f <= 2 || f >= 6) {
          wallArrowSlitRecords.push({
            x: v.x + Math.sin(wf) * (apothem + 0.14),
            y: plinthTop + sH * 0.74,
            z: v.z + Math.cos(wf) * (apothem + 0.14),
            rotY: wf,
          });
        }

        // Corbels & shadow slots around entire octagonal crown (2 per face)
        const cAp = (r * 1.04) * Math.cos(Math.PI / 8);
        const txF = Math.cos(wf);
        const tzF = -Math.sin(wf);
        for (const off of [-1.4, 0, 1.4]) {
          wallCorbelRecords.push({
            x: v.x + Math.sin(wf) * cAp + txF * off,
            y: topY - 2.95,
            z: v.z + Math.cos(wf) * cAp + tzF * off,
            rotY: wf,
          });
        }
        for (const off of [-0.7, 0.7]) {
          wallMachSlotRecords.push({
            x: v.x + Math.sin(wf) * (cAp - 0.2) + txF * off,
            y: topY - 2.82,
            z: v.z + Math.cos(wf) * (cAp - 0.2) + tzF * off,
            rotY: wf,
          });
        }

        // Flat stone merlon + capstone crowning each octagonal face
        const mAp = (r * 1.12) * Math.cos(Math.PI / 8) - 0.45;
        wallMerlonRecords.push({
          x: v.x + Math.sin(wf) * mAp,
          y: topY + 0.9,
          z: v.z + Math.cos(wf) * mAp,
          rotY: wf,
        });
        wallCapstoneRecords.push({
          x: v.x + Math.sin(wf) * mAp,
          y: topY + 1.9,
          z: v.z + Math.cos(wf) * mAp,
          rotY: wf,
        });
        void fnx;
        void fnz;
      }

      // Optional spinning cream wind-vane sail crowning 4 scenic bastion towers!
      if (v.windVane) {
        const mast = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.28, 0.36, 8.2, 6)), matWoodDark);
        mast.position.y = topY + 4.1;
        tg.add(mast);

        const vaneHub = new THREE.Group();
        vaneHub.position.y = topY + 7.6;
        const armA = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.24, 7.2)), matWoodDark);
        vaneHub.add(armA);
        const sailGeo = trackGeo(new THREE.PlaneGeometry(2.6, 5.2));
        for (const dir of [-1, 1]) {
          const sMesh = new THREE.Mesh(sailGeo, matSail);
          sMesh.position.set(dir * 0.2, -0.4, dir * 2.2);
          sMesh.rotation.y = Math.PI * 0.5;
          vaneHub.add(sMesh);
        }
        tg.add(vaneHub);
        animatedWindVanes.push({ hub: vaneHub, speed: 0.42 + (i % 3) * 0.08, phase: i * 1.1 });
      }

      silhouetteGroup.add(tg);
      addShadow(v.x, Math.max(0.2, baseY), v.z, r * 1.45, r * 1.45);
    }

    // -----------------------------------------------------------------------
    // OFFSET FRONT-RIGHT MAIN GATEHOUSE — 2 SQUARE TOWERS + SCAFFOLDING!
    // -----------------------------------------------------------------------
    {
      const gx = CITY_GATE_CENTER.x;
      const gateZ = CITY_GATE_CENTER.z;
      const t1Y = CITY_TIER_Y.tier1;
      const gateTowerTopY = getWallTopAtZ(gateZ) + 8.8; // ~28m commanding flat Mondstadt towers!
      const deepFloor = -7.5;

      for (const side of [-1, 1]) {
        const tx = gx + side * CITY_GATE_HALF_SPAN;
        const tw = 12.6;
        const td = 12.6;
        const tg = new THREE.Group();
        tg.position.set(tx, 0, gateZ);

        const pH = t1Y + 4.2 - deepFloor;
        const pGeo = trackGeo(createBatteredPrismGeometry(tw, td * 0.5 + 1.1, td * 0.5 + 1.5, td * 0.5, td * 0.5, pH, 9.0, 8.0, 0.55, 0.86));
        const pMesh = new THREE.Mesh(pGeo, matPlinthAO);
        pMesh.position.y = deepFloor;
        tg.add(pMesh);

        const sH = gateTowerTopY - 3.0 - (t1Y + 4.2);
        const sGeo = trackGeo(scaleBoxUVs(new THREE.BoxGeometry(tw, sH, td), tw, sH, td, 8.5));
        applyVerticalAO(sGeo, 0.70, 0.62);
        const sMesh = new THREE.Mesh(sGeo, matWallStoneAO);
        sMesh.position.y = t1Y + 4.2 + sH * 0.5;
        tg.add(sMesh);

        const sc1 = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(tw + 0.9, 0.9, td + 0.9), tw, 0.9, td, 8.0)), matStoneTrim);
        sc1.position.y = t1Y + 4.2 + sH * 0.45;
        tg.add(sc1);

        const crown = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(tw + 2.3, 2.2, td + 2.3), tw + 2.3, 2.2, td + 2.3, 8.0)), matStoneTrim);
        crown.position.y = gateTowerTopY - 1.9;
        tg.add(crown);

        const capDeck = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(tw + 1.8, 0.6, td + 1.8), tw + 1.8, 0.6, td + 1.8, 7.0)), matCobble);
        capDeck.position.y = gateTowerTopY - 0.5;
        tg.add(capDeck);

        for (const ox of [-2.9, 2.9]) {
          wallArrowSlitRecords.push({ x: tx + ox, y: t1Y + 4.2 + sH * 0.73, z: gateZ + td * 0.5 + 0.14, rotY: 0 });
        }

        const halfC = tw * 0.5 + 0.35;
        const halfM = tw * 0.5 + 0.55;
        const sidesDir = [
          { nx: 0, nz: 1, tx: 1, tz: 0, ry: 0 },
          { nx: 0, nz: -1, tx: -1, tz: 0, ry: Math.PI },
          { nx: 1, nz: 0, tx: 0, tz: -1, ry: Math.PI * 0.5 },
          { nx: -1, nz: 0, tx: 0, tz: 1, ry: -Math.PI * 0.5 },
        ];
        for (const sd of sidesDir) {
          for (let s = -5.0; s <= 5.05; s += 1.66) {
            wallCorbelRecords.push({ x: tx + sd.nx * halfC + sd.tx * s, y: gateTowerTopY - 3.35, z: gateZ + sd.nz * halfC + sd.tz * s, rotY: sd.ry });
            if (s < 4.5) {
              wallMachSlotRecords.push({ x: tx + sd.nx * (halfC - 0.18) + sd.tx * (s + 0.83), y: gateTowerTopY - 3.22, z: gateZ + sd.nz * (halfC - 0.18) + sd.tz * (s + 0.83), rotY: sd.ry });
            }
          }
          for (const sm of [-4.9, -1.65, 1.65, 4.9]) {
            wallMerlonRecords.push({ x: tx + sd.nx * halfM + sd.tx * sm, y: gateTowerTopY + 0.65, z: gateZ + sd.nz * halfM + sd.tz * sm, rotY: sd.ry });
            wallCapstoneRecords.push({ x: tx + sd.nx * halfM + sd.tx * sm, y: gateTowerTopY + 1.65, z: gateZ + sd.nz * halfM + sd.tz * sm, rotY: sd.ry });
          }
        }

        // Royal crimson & gold vertical banner hanging down front face (+0.42m offset)
        addBanner(tx, gateTowerTopY - 4.2, gateZ + td * 0.5 + 0.42, 0, 2.08, true);

        silhouetteGroup.add(tg);
        addShadow(tx, t1Y, gateZ, 8.8, 8.8);
      }

      // Central Recessed Double-Arch Gatehouse Bridging Between Both Square Towers!
      const archBlock = new THREE.Group();
      archBlock.position.set(gx, 0, gateZ);
      const spanW = CITY_GATE_HALF_SPAN * 2 - 12.6 + 0.6;
      const wallTopY = getWallTopAtZ(gateZ);
      const archClearH = 10.6;

      const upperH = wallTopY - 1.5 - (t1Y + archClearH - 1.0);
      const upperBlock = new THREE.Mesh(
        trackGeo(scaleBoxUVs(new THREE.BoxGeometry(spanW, upperH + 1.5, 9.6), spanW, upperH, 9.6, 8.5)),
        matWallStoneAO
      );
      applyVerticalAO(upperBlock.geometry, 0.72, 0.88);
      upperBlock.position.set(0, t1Y + archClearH + upperH * 0.5 - 0.5, 0);
      archBlock.add(upperBlock);

      const gCornice = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(spanW + 0.4, 1.0, 10.8), spanW, 1.0, 10.8, 8.0)), matStoneTrim);
      gCornice.position.set(0, wallTopY - 1.9, 0.45);
      archBlock.add(gCornice);

      const gWalk = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(spanW + 0.4, 0.8, 10.4), spanW, 0.8, 10.4, 7.0)), matCobble);
      gWalk.position.set(0, wallTopY - 1.05, 0.25);
      archBlock.add(gWalk);

      const archR = 5.4;
      const archCenterY = t1Y + 5.2;
      const voussoirCount = 9;
      for (const [layerR, layerZ, layerMat] of [[archR + 1.25, 4.45, matStoneTrim], [archR + 0.5, 3.65, matStoneDark]]) {
        const vGeo = trackGeo(new THREE.BoxGeometry(2.15, 1.55, 1.8));
        for (let k = 0; k < voussoirCount; k++) {
          const a = (k / (voussoirCount - 1)) * Math.PI;
          const vm = new THREE.Mesh(vGeo, layerMat);
          vm.position.set(Math.cos(a) * layerR, archCenterY + Math.sin(a) * layerR, layerZ);
          vm.rotation.z = a - Math.PI * 0.5;
          archBlock.add(vm);
        }
      }
      for (const sx of [-1, 1]) {
        const outerJamb = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.8, 6.2, 9.8)), matStoneTrim);
        outerJamb.position.set(sx * (archR + 1.15), t1Y + 2.8, 0.0);
        archBlock.add(outerJamb);
      }
      const archRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(spanW - 0.6, 1.4, 9.2)), matTunnelDark);
      archRoof.position.set(0, t1Y + archClearH - 0.2, -0.2);
      archBlock.add(archRoof);

      const barGeo = trackGeo(new THREE.BoxGeometry(0.28, 3.2, 0.28));
      for (let bx = -4.2; bx <= 4.21; bx += 1.4) {
        const bar = new THREE.Mesh(barGeo, matIron);
        bar.position.set(bx, t1Y + 8.6, 3.55);
        archBlock.add(bar);
      }
      for (const by of [7.5, 8.8]) {
        const cross = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(9.6, 0.26, 0.3)), matIron);
        cross.position.set(0, t1Y + by, 3.55);
        archBlock.add(cross);
      }

      const doorGeo = trackGeo(new THREE.BoxGeometry(4.6, 8.4, 0.65));
      for (const side of [-1, 1]) {
        const dPivot = new THREE.Group();
        dPivot.position.set(side * (archR - 0.25), t1Y + 4.1, 1.8);
        dPivot.rotation.y = side * -1.18;
        const dMesh = new THREE.Mesh(doorGeo, matWoodDark);
        dMesh.position.set(-side * 2.25, 0, 0);
        dPivot.add(dMesh);
        for (const hy of [-2.2, 0.0, 2.2]) {
          const strap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.2, 0.32, 0.78)), matIron);
          strap.position.set(-side * 2.25, hy, 0);
          dPivot.add(strap);
        }
        archBlock.add(dPivot);
      }

      const emblemBack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.8, 3.1, 0.45)), matStoneDark);
      emblemBack.position.set(0, wallTopY - 0.85, 5.78);
      archBlock.add(emblemBack);
      const shield = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(1.55, 0)), matGoldTrim);
      shield.scale.set(0.92, 1.18, 0.34);
      shield.position.set(0, wallTopY - 0.85, 6.12);
      archBlock.add(shield);
      const shieldInner = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(1.02, 0)), matStoneTrim);
      shieldInner.scale.set(0.92, 1.18, 0.42);
      shieldInner.position.set(0, wallTopY - 0.85, 6.32);
      archBlock.add(shieldInner);

      for (let s = -5.6; s <= 5.65; s += 1.4) {
        wallCorbelRecords.push({ x: gx + s, y: wallTopY - 2.75, z: gateZ + 5.1, rotY: 0 });
        if (s < 5.0) wallMachSlotRecords.push({ x: gx + s + 0.7, y: wallTopY - 2.62, z: gateZ + 4.92, rotY: 0 });
      }
      for (const sm of [-4.6, -1.55, 1.55, 4.6]) {
        wallMerlonRecords.push({ x: gx + sm, y: wallTopY + 0.55, z: gateZ + 4.85, rotY: 0 });
        wallCapstoneRecords.push({ x: gx + sm, y: wallTopY + 1.55, z: gateZ + 4.85, rotY: 0 });
      }
      silhouetteGroup.add(archBlock);

      // Multi-story Medieval Wooden Scaffolding grounded flush on lush grass right of Main Gate!
      const scAnchorX = gx + 15.2;
      const scAnchorZ = gateZ - 0.8;
      const scAng = Math.atan2(72 - 86, 116 - 58.6);
      const scDirX = Math.cos(scAng);
      const scDirZ = Math.sin(scAng);
      const scOutX = -scDirZ;
      const scOutZ = scDirX;
      for (let col = 0; col <= 3; col++) {
        const bx = scAnchorX + scDirX * (col * 4.2);
        const bz = scAnchorZ + scDirZ * (col * 4.2);
        const gY = Math.max(2.6, getTerrainHeight(bx + scOutX * 2.2, bz + scOutZ * 2.2, seed));
        for (const out of [0.5, 3.6]) {
          scaffoldPoleRecords.push({
            x: bx + scOutX * out,
            y: gY + 5.2,
            z: bz + scOutZ * out,
            h: 12.6,
          });
        }
        if (col < 3) {
          for (const tierH of [3.6, 7.4, 10.6]) {
            scaffoldDeckRecords.push({
              x: bx + scDirX * 2.1 + scOutX * 2.05,
              y: gY + tierH,
              z: bz + scDirZ * 2.1 + scOutZ * 2.05,
              rotY: -scAng,
              sx: 4.5,
              sz: 3.5,
            });
          }
        }
      }
    }
    void CITY_WALL_RADIUS;
  }

  // =========================================================================
  // 3. TIER 1 — DENSE ASYMMETRIC LOWER TOWN, CHAPEL & RETAINING WALL (y = 4.5m)
  // =========================================================================
  {
    const t1Y = CITY_TIER_Y.tier1;

    // Clipped cobblestone floor strictly inside CITY_WALL_VERTICES (zero overflow onto grass!)
    const plazaShape = new THREE.Shape();
    CITY_WALL_VERTICES.forEach((v, idx) => {
      const lx = v.x * 0.992;
      const lz = CITY_CENTER.z + (v.z - CITY_CENTER.z) * 0.992;
      if (idx === 0) plazaShape.moveTo(lx, -lz);
      else plazaShape.lineTo(lx, -lz);
    });
    plazaShape.closePath();

    const plazaGeo = trackGeo(new THREE.ShapeGeometry(plazaShape));
    plazaGeo.rotateX(-Math.PI * 0.5);
    const pPos = plazaGeo.attributes.position;
    const pUv = plazaGeo.attributes.uv;
    for (let i = 0; i < pPos.count; i++) {
      pUv.setXY(i, pPos.getX(i) / 310.0 + 0.5, pPos.getZ(i) / 310.0 + 0.5);
    }
    pUv.needsUpdate = true;
    const plaza = new THREE.Mesh(plazaGeo, matCobblePlaza);
    plaza.position.y = t1Y + 0.14;
    silhouetteGroup.add(plaza);

    // Fountain & Market Square inside Main Gate axis (x=36, z=44)
    const fx = 36;
    const fz = 44;
    const fGroup = new THREE.Group();
    fGroup.position.set(fx, t1Y, fz);
    const rim = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(8.6, 9.2, 1.6, 12)), matStone);
    rim.position.y = 0.8;
    fGroup.add(rim);
    const water = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(7.3, 7.3, 0.35, 12)), matFountainWater);
    water.position.y = 1.45;
    fGroup.add(water);
    const spire = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.4, 2.2, 5.8, 8)), matStoneDark);
    spire.position.y = 3.2;
    fGroup.add(spire);
    const orb = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.95, 0)), matGoldTrim);
    orb.position.y = 6.8;
    fGroup.add(orb);
    silhouetteGroup.add(fGroup);
    addShadow(fx, t1Y, fz, 10.5, 10.5);

    // Front-Left Twin-Gable Stone Chapel / Annex Cluster (-102, 22) with teal-slate roofs!
    {
      const ch = new THREE.Group();
      ch.position.set(-100, t1Y, 22);
      ch.rotation.y = 0.25;
      for (const ox of [-9.0, 4.5]) {
        const hall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(11.5, 11.2, 17.5)), matStone);
        hall.position.set(ox, 5.4, 0);
        ch.add(hall);
        const roof = new THREE.Mesh(trackGeo(createGabledRoofGeometry(12.2, 18.2, 6.2, 0.8)), matRoofTeal);
        roof.position.set(ox, 11.0, 0);
        ch.add(roof);
      }
      const cSpire = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.6, 18.0, 4.6)), matStoneDark);
      cSpire.position.set(-14.2, 9.0, -7.0);
      ch.add(cSpire);
      const cCap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(3.4, 8.8, 4)), matRoofTeal);
      cCap.rotation.y = Math.PI * 0.25;
      cCap.position.set(-14.2, 22.0, -7.0);
      ch.add(cCap);
      silhouetteGroup.add(ch);
      addShadow(-100, t1Y, 22, 18, 14);
    }

    // Tavern (Quán Rượu "Gió Đêm") on West Market Alley
    addTudorHouse(12, 34, 0.8, { w: 14.0, d: 9.8, h: 6.2, roof: 'terracotta', twoStory: true, dormer: true, lit: true, smoke: true, yBase: t1Y });
    addOutdoorTable(zoneCity, 24, t1Y, 40, 0.2);
    addOutdoorTable(zoneCity, 22, t1Y, 47, -0.3);

    // 28 Tightly-Clustered Tudor Houses along curving lower-town alleys (ivy + dormers + red/teal roofs!)
    const tier1Houses = [
      // Dense front-center cluster visible straight over the sweeping south curtain wall
      { x: -64, z: 62, rot: 0.18, w: 9.8, d: 7.4, roof: 'terracotta', twoStory: true, dormer: true, ivy: true, lit: true, smoke: true },
      { x: -48, z: 66, rot: -0.05, w: 9.2, d: 7.2, roof: 'terracotta', twoStory: true, dormer: true, lit: true },
      { x: -34, z: 64, rot: 0.12, w: 8.8, d: 6.8, roof: 'terracotta', dormer: true, ivy: true, lit: false },
      { x: -16, z: 70, rot: -0.18, w: 9.4, d: 7.2, roof: 'terracotta', twoStory: true, dormer: true, lit: true },
      { x: -2, z: 68, rot: 0.08, w: 9.0, d: 7.0, roof: 'terracotta', dormer: true, ivy: true, lit: true, smoke: true },
      { x: 10, z: 54, rot: -0.22, w: 8.6, d: 6.8, roof: 'terracotta', twoStory: true, lit: true },
      // Mid-left lower alley cluster hugging chapel & staircase
      { x: -68, z: 42, rot: 1.4, w: 9.0, d: 7.0, roof: 'terracotta', twoStory: true, ivy: true, dormer: true, lit: true },
      { x: -50, z: 42, rot: 0.25, w: 9.2, d: 7.0, roof: 'terracotta', dormer: true, lit: true },
      { x: -30, z: 46, rot: -0.3, w: 8.8, d: 6.8, roof: 'terracotta', ivy: true, twoStory: true, lit: false },
      { x: -12, z: 48, rot: 0.45, w: 8.6, d: 6.8, roof: 'teal', dormer: true, lit: true },
      { x: -46, z: 22, rot: 0.05, w: 10.2, d: 7.4, roof: 'terracotta', twoStory: true, dormer: true, ivy: true, lit: true, smoke: true },
      { x: -28, z: 24, rot: 1.15, w: 9.2, d: 7.0, roof: 'terracotta', dormer: true, lit: true },
      { x: -10, z: 22, rot: -0.2, w: 9.0, d: 6.8, roof: 'terracotta', twoStory: true, ivy: true, lit: true },
      // Front-right dense cluster right inside the Main Gatehouse
      { x: 74, z: 58, rot: -0.38, w: 9.6, d: 7.2, roof: 'terracotta', twoStory: true, dormer: true, lit: true, smoke: true },
      { x: 94, z: 52, rot: -0.62, w: 9.2, d: 7.0, roof: 'terracotta', dormer: true, ivy: true, lit: true },
      { x: 112, z: 36, rot: -1.1, w: 9.0, d: 6.8, roof: 'teal', twoStory: true, lit: false },
      { x: 64, z: 38, rot: -0.15, w: 9.4, d: 7.2, roof: 'terracotta', twoStory: true, dormer: true, lit: true },
      { x: 84, z: 34, rot: 0.2, w: 9.2, d: 7.0, roof: 'terracotta', dormer: true, ivy: true, lit: true },
      { x: 104, z: 16, rot: -0.95, w: 8.8, d: 6.8, roof: 'terracotta', twoStory: true, lit: true },
      { x: 62, z: 16, rot: 0.35, w: 9.2, d: 7.2, roof: 'terracotta', twoStory: true, dormer: true, ivy: true, lit: true },
      { x: 82, z: 10, rot: -0.3, w: 9.6, d: 7.4, roof: 'terracotta', twoStory: true, dormer: true, lit: true, smoke: true },
      { x: 118, z: -2, rot: -1.35, w: 8.8, d: 6.8, roof: 'teal', lit: true },
      { x: 98, z: -8, rot: -0.45, w: 9.4, d: 7.2, roof: 'terracotta', twoStory: true, dormer: true, lit: true },
      { x: 74, z: -8, rot: 0.1, w: 9.8, d: 7.4, roof: 'terracotta', twoStory: true, dormer: true, ivy: true, lit: true },
      { x: 46, z: 4, rot: -0.12, w: 9.2, d: 7.0, roof: 'terracotta', twoStory: true, dormer: true, lit: true },
      { x: 24, z: 4, rot: 0.25, w: 8.8, d: 6.8, roof: 'terracotta', dormer: true, lit: true },
      { x: 4, z: -2, rot: -0.1, w: 9.0, d: 7.0, roof: 'teal', twoStory: true, lit: false },
      { x: 124, z: -28, rot: -1.4, w: 8.6, d: 6.8, roof: 'terracotta', dormer: true, lit: true },
    ];
    for (const h of tier1Houses) {
      addTudorHouse(h.x, h.z, h.rot, { ...h, yBase: t1Y });
    }

    // Inner stone retaining wall with vertical buttresses cleanly separating Tier 1 from Tier 2!
    const retAng = Math.atan2(-22 - (-40), 130 - (-125));
    const retWall = new THREE.Mesh(
      trackGeo(scaleBoxUVs(new THREE.BoxGeometry(292, 10.6, 5.2), 292, 10.6, 5.2, 10.0)),
      matWallStoneAO
    );
    applyVerticalAO(retWall.geometry, 0.62, 0.94);
    retWall.position.set(2, t1Y + 4.8, -32);
    retWall.rotation.y = -retAng;
    silhouetteGroup.add(retWall);
    for (let bx = -126; bx <= 126; bx += 21) {
      const bz = -32 + bx * Math.sin(retAng) + 2.8;
      wallButtressRecords.push({ x: bx + 2, y: t1Y + 4.4, z: bz, rotY: -retAng, sy: 9.2 });
    }
    // Stone staircase climbing from Tier 1 right up onto Tier 2 Golden Boulevard!
    addStoneStaircase(26, -12, t1Y, -44, CITY_TIER_Y.tier2, 13.5);
    addStoneStaircase(-68, -14, t1Y, -44, CITY_TIER_Y.tier2, 11.5);

    // Market Stalls & micro props in Tier 1 square
    const stalls = [
      [48, 56, -0.8, 0], [52, 46, -1.4, 1], [22, 54, 1.1, 2], [28, 30, 0.4, 0],
      [44, 28, -0.5, 1], [6, 20, 0.9, 2], [-18, 36, 0.3, 0],
    ];
    for (const [sx, sz, rot, ci] of stalls) {
      addMarketStall(zoneCity, sx, t1Y, sz, rot, ci);
    }
    for (const lx of [30, 42, 56, 18, -4, -36]) {
      zoneCity.lamps.push({ x: lx, y: t1Y, z: 54 });
    }
    zoneCity.flowers.push({ x: 46, y: t1Y, z: 68 }, { x: 26, y: t1Y, z: 68 }, { x: 36, y: t1Y, z: 32 });
    zoneCity.barrels.push({ x: 18, y: t1Y, z: 42 }, { x: 19.2, y: t1Y, z: 41 }, { x: 56, y: t1Y, z: 34 });
  }

  // =========================================================================
  // 4. TIER 2 — GOLDEN OCHRE BOULEVARD, 3 GIANT WINDMILLS & KNIGHTS HQ (y = 14.0m)
  // =========================================================================
  {
    const t2Y = CITY_TIER_Y.tier2;

    // Clipped Tier 2 limestone terrace polygon fitting STRICTLY inside the tapered fortress walls!
    const t2PolyPts = [
      [146, -22],
      [150, -36],
      [144, -86],
      [108, -148],
      [60, -204],
      [-54, -206],
      [-116, -145],
      [-144, -66],
      [-138, -42],
    ];
    const t2Shape = new THREE.Shape();
    t2PolyPts.forEach(([px, pz], idx) => {
      const lx = px * 0.985;
      const lz = CITY_CENTER.z + (pz - CITY_CENTER.z) * 0.985;
      if (idx === 0) t2Shape.moveTo(lx, -lz);
      else t2Shape.lineTo(lx, -lz);
    });
    t2Shape.closePath();
    const t2TopGeo = trackGeo(new THREE.ExtrudeGeometry(t2Shape, { depth: 10.8, bevelEnabled: false }));
    t2TopGeo.rotateX(-Math.PI * 0.5);
    const t2Uv = t2TopGeo.attributes.uv;
    const t2Pos = t2TopGeo.attributes.position;
    for (let i = 0; i < t2Pos.count; i++) {
      t2Uv.setXY(i, t2Pos.getX(i) / 36.0, t2Pos.getZ(i) / 36.0);
    }
    t2Uv.needsUpdate = true;
    const t2Top = new THREE.Mesh(t2TopGeo, matCobbleT2);
    t2Top.position.y = t2Y - 10.8;
    silhouetteGroup.add(t2Top);

    // Hero curving 13m Golden Boulevard strip overlooking Tier 1 rooftops
    const blvd = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(204, 0.32, 14.5)), matCobbleOchre);
    blvd.position.set(-2, t2Y + 0.16, -50);
    blvd.rotation.y = -0.068;
    silhouetteGroup.add(blvd);
    const blvdRail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(204, 1.35, 0.9)), matStoneTrim);
    blvdRail.position.set(-2, t2Y + 0.72, -42.4);
    blvdRail.rotation.y = -0.068;
    silhouetteGroup.add(blvdRail);

    // Rich dense elevated Tudor cluster filling the Golden Boulevard & flanks (matching Mondstadt silhouette!)
    addTudorHouse(14, -72, 0.08, { w: 12.6, d: 9.2, h: 7.0, roof: 'terracotta', twoStory: true, dormer: true, ivy: true, lit: true, smoke: true, yBase: t2Y });
    addTudorHouse(36, -68, -0.14, { w: 11.4, d: 8.6, h: 6.6, roof: 'terracotta', twoStory: true, dormer: true, lit: true, yBase: t2Y });
    addTudorHouse(56, -58, -0.25, { w: 10.8, d: 8.2, h: 6.2, roof: 'terracotta', twoStory: true, dormer: true, ivy: true, lit: true, yBase: t2Y });
    addTudorHouse(84, -66, -0.35, { w: 11.6, d: 8.4, h: 6.4, roof: 'terracotta', twoStory: true, dormer: true, ivy: true, lit: true, smoke: true, yBase: t2Y });
    addTudorHouse(106, -58, -0.82, { w: 10.8, d: 8.0, h: 6.2, roof: 'teal', twoStory: true, lit: true, yBase: t2Y });
    addTudorHouse(86, -102, -0.45, { w: 11.4, d: 8.4, h: 6.6, roof: 'teal', twoStory: true, dormer: true, lit: true, yBase: t2Y });
    addTudorHouse(108, -96, -0.78, { w: 10.8, d: 8.0, h: 6.4, roof: 'terracotta', twoStory: true, lit: true, yBase: t2Y });
    addTudorHouse(76, -128, -0.5, { w: 11.2, d: 8.2, h: 6.8, roof: 'terracotta', twoStory: true, dormer: true, lit: true, yBase: t2Y });
    addTudorHouse(-18, -98, 0.08, { w: 11.6, d: 8.4, h: 6.8, roof: 'terracotta', twoStory: true, dormer: true, lit: true, yBase: t2Y });
    addTudorHouse(-62, -74, 0.22, { w: 11.8, d: 8.6, h: 6.6, roof: 'terracotta', twoStory: true, dormer: true, ivy: true, lit: true, smoke: true, yBase: t2Y });
    addTudorHouse(-92, -66, 0.35, { w: 10.8, d: 8.0, h: 6.2, roof: 'terracotta', twoStory: true, lit: true, yBase: t2Y });

    // 3 GIANT WINDMILLS IN AN ICONIC ASYMMETRIC TRIANGLE (5 solid trapezoidal cream sails each!)
    addWindmill(-106, -90, 0.35, 1.42, 0.0, t2Y, 5);   // 1. Far-left windmill (near Knights HQ)
    addWindmill(-28, -56, 0.25, 1.48, 1.1, t2Y, 5);    // 2. Hero front-center-left windmill
    addWindmill(62, -92, -0.18, 1.38, 2.3, t2Y, 5);    // 3. Mid-right windmill behind red roofs

    // KNIGHTS OF FAVONIUS HQ (Mid-Back-Left Fortress Block: -X, -Z)
    {
      const hq = new THREE.Group();
      hq.position.set(-68, t2Y, -118);
      hq.rotation.y = 0.2;

      // Huge 3-story cool slate-grey flat-topped keep body
      const keep = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(38, 22, 24), 38, 22, 24, 9.0)), matWallStoneAO);
      applyVerticalAO(keep.geometry, 0.65, 0.92);
      keep.position.y = 11.0;
      hq.add(keep);
      const keepParapet = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(39.4, 2.0, 25.4)), matStoneTrim);
      keepParapet.position.y = 22.8;
      hq.add(keepParapet);

      // 2 Massive Square Projecting Front Towers framing arched courtyard gate
      for (const side of [-1, 1]) {
        const tx = side * 13.5;
        const ft = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(11.5, 29.0, 11.5), 11.5, 29.0, 11.5, 9.0)), matWallStoneAO);
        applyVerticalAO(ft.geometry, 0.62, 0.94);
        ft.position.set(tx, 14.5, 13.5);
        hq.add(ft);
        const ftCrown = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(13.2, 2.4, 13.2)), matStoneTrim);
        ftCrown.position.set(tx, 29.2, 13.5);
        hq.add(ftCrown);
        // Dark arched windows across front keep & towers
        for (const wy of [11.5, 19.5]) {
          const win = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 3.6, 0.4)), matDarkRecess);
          win.position.set(tx, wy, 19.35);
          hq.add(win);
        }
        // Flat crenellations along top rim
        for (const cm of [-4.2, -1.4, 1.4, 4.2]) {
          const m = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.7, 1.8, 1.3)), matStone);
          m.position.set(tx + cm, 31.2, 19.3);
          hq.add(m);
        }
      }
      // Tall dark arched main courtyard portal + front keep mullioned windows
      const hqGate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.5, 9.2, 0.8)), matTunnelDark);
      hqGate.position.set(0, 4.6, 12.1);
      hq.add(hqGate);
      for (const wx of [-4.2, 4.2]) {
        const kw = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.0, 3.8, 0.4)), matDarkRecess);
        kw.position.set(wx, 15.8, 12.15);
        hq.add(kw);
      }

      // Tall Slender Teal-Spired Belltower at back-right corner of Knights HQ!
      const btx = 18.0;
      const btz = -10.5;
      const bTower = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(9.6, 40.0, 9.6), 9.6, 40.0, 9.6, 8.5)), matWallStoneAO);
      applyVerticalAO(bTower.geometry, 0.62, 0.94);
      bTower.position.set(btx, 20.0, btz);
      hq.add(bTower);
      for (const wy of [26.0, 34.5]) {
        const bwF = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.1, 4.2, 0.4)), matDarkRecess);
        bwF.position.set(btx, wy, btz + 4.9);
        hq.add(bwF);
        const bwS = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.4, 4.2, 2.1)), matDarkRecess);
        bwS.position.set(btx + 4.9, wy, btz);
        hq.add(bwS);
      }
      const bTrim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10.8, 1.8, 10.8)), matStoneTrim);
      bTrim.position.set(btx, 40.5, btz);
      hq.add(bTrim);
      const bSpire = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(6.8, 22.0, 4)), matRoofTeal);
      bSpire.rotation.y = Math.PI * 0.25;
      bSpire.position.set(btx, 52.0, btz);
      hq.add(bSpire);
      const bFinial = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.9, 0)), matGoldTrim);
      bFinial.position.set(btx, 63.6, btz);
      hq.add(bFinial);

      silhouetteGroup.add(hq);
      addBanner(-68, t2Y + 19.5, -104.0, 0.2, 1.65, true);
      addShadow(-68, t2Y, -118, 26, 20);
    }

    // Boulevard streetlamps & flower planters
    for (const lx of [-66, -34, -4, 26, 56]) {
      zoneCity.lamps.push({ x: lx, y: t2Y, z: -48 });
      zoneCity.flowers.push({ x: lx, y: t2Y, z: -55 });
    }

    // Grand staircase ascending from Tier 2 up onto Tier 3 Circular Cathedral Plaza!
    addStoneStaircase(0, -104, t2Y, -124, CITY_TIER_Y.tier3, 19.0);
  }

  // =========================================================================
  // 5. TIER 3 — CIRCULAR PLAZA, COLONNADE, WINGED STATUE & GOTHIC CATHEDRAL (y = 27.5m)
  // =========================================================================
  {
    const t3Y = CITY_TIER_Y.tier3;
    const drumX = 0;
    const drumZ = -164;
    const drumR = 45.0;

    // Towering Vertical Circular Stone Drum Base rising +13.5m dramatically above Tier 2!
    const t3Drum = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(drumR, drumR + 1.6, 17.0, 28)), matWallStoneAO);
    applyVerticalAO(t3Drum.geometry, 0.56, 0.94);
    t3Drum.position.set(drumX, t3Y - 8.5, drumZ);
    silhouetteGroup.add(t3Drum);
    const t3Cornice = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(drumR + 1.0, drumR + 0.6, 1.1, 28)), matStoneTrim);
    t3Cornice.position.set(drumX, t3Y - 0.55, drumZ);
    silhouetteGroup.add(t3Cornice);

    const t3Top = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(drumR + 0.6, drumR + 0.6, 0.6, 28)), matCobbleT2);
    t3Top.position.set(drumX, t3Y - 0.1, drumZ);
    silhouetteGroup.add(t3Top);

    // 6 Vertical Crimson-and-Gold Banners hanging cleanly outside the vertical stone drum wall!
    const bannerAngles = [-1.05, -0.62, -0.25, 0.25, 0.62, 1.05];
    for (const ang of bannerAngles) {
      const bx = drumX + Math.sin(ang) * (drumR + 2.35);
      const bz = drumZ + Math.cos(ang) * (drumR + 2.35);
      addBanner(bx, t3Y - 0.4, bz, ang, 1.9, true);
    }

    // Ringing Curved Stone Colonnade Arcade (gap cleanly opens toward +Z front staircase!)
    const colCount = 26;
    for (let i = 0; i < colCount; i++) {
      const ang = (i / colCount) * Math.PI * 2;
      if (Math.abs(Math.sin(ang)) < 0.26 && Math.cos(ang) > 0) continue; // open front staircase landing!
      const cx = drumX + Math.sin(ang) * (drumR - 2.2);
      const cz = drumZ + Math.cos(ang) * (drumR - 2.2);
      colonnadePillarRecords.push({ x: cx, y: t3Y + 3.8, z: cz, rotY: ang });
    }
    const ringGeo = trackGeo(new THREE.TorusGeometry(drumR - 2.2, 0.95, 6, 32, Math.PI * 1.78));
    ringGeo.rotateX(Math.PI * 0.5);
    ringGeo.rotateY(-Math.PI * 0.61); // centers the open arc gap squarely toward +Z above the front stairs!
    const colRing = new THREE.Mesh(ringGeo, matStoneTrim);
    colRing.position.set(drumX, t3Y + 7.6, drumZ);
    silhouetteGroup.add(colRing);

    // Shallow Circular Reflecting Pool & Graceful Winged Wind God Statue!
    const poolX = 0;
    const poolZ = -146;
    const poolRim = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(16.2, 17.0, 1.1, 20)), matStoneTrim);
    poolRim.position.set(poolX, t3Y + 0.5, poolZ);
    silhouetteGroup.add(poolRim);
    const poolWater = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(14.6, 14.6, 0.35, 20)), matFountainWater);
    poolWater.position.set(poolX, t3Y + 0.95, poolZ);
    silhouetteGroup.add(poolWater);

    const st = new THREE.Group();
    st.position.set(poolX, t3Y + 1.0, poolZ);
    const ped1 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(4.4, 5.4, 2.2, 8)), matStone);
    ped1.position.y = 1.1;
    st.add(ped1);
    const ped2 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.6, 3.6, 5.4, 8)), matStoneDark);
    ped2.position.y = 4.6;
    st.add(ped2);
    // Slender draped figure + hood + raised hands holding wind orb
    const robe = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(2.2, 10.6, 7)), matStatue);
    robe.position.y = 11.4;
    st.add(robe);
    const torso = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.05, 1.45, 5.2, 6)), matStatue);
    torso.position.y = 16.5;
    st.add(torso);
    const head = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(1.3, 1)), matStatue);
    head.position.y = 20.2;
    st.add(head);
    const halo = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(2.4, 0.22, 5, 16)), matStoneTrim);
    halo.position.set(0, 20.3, -0.8);
    st.add(halo);
    // Sweeping layered angelic feather fan (5 tapered angled blades per side!)
    const wingDefs = [
      [3.8, 17.6, -0.8, 0.28, 7.6, 2.2],
      [6.4, 19.3, -1.0, 0.56, 10.8, 2.3],
      [8.8, 21.8, -1.2, 0.80, 12.2, 2.0],
      [11.0, 24.4, -1.4, 1.02, 10.6, 1.5],
      [12.4, 26.8, -1.6, 1.18, 7.8, 1.0],
    ];
    for (const side of [-1, 1]) {
      for (const [wx, wy, wz, rz, len, wid] of wingDefs) {
        const feather = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(wid * 0.55, len, 4)), matStatue);
        feather.scale.set(1.0, 1.0, 0.28);
        feather.position.set(side * wx, wy, wz);
        feather.rotation.z = side * -(Math.PI * 0.5 - rz);
        feather.rotation.y = side * -0.18;
        st.add(feather);
      }
    }
    silhouetteGroup.add(st);
    addShadow(poolX, t3Y, poolZ, 8.2, 8.2);

    // MONUMENTAL GOTHIC CATHEDRAL — Charcoal-Slate Roofs, Twin Razor Spires & 6 Pinnacles!
    const cat = new THREE.Group();
    cat.position.set(0, t3Y, -188);

    const nave = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(25.0, 32.0, 38.0), 25, 32, 38, 10.0)), matWallStoneAO);
    applyVerticalAO(nave.geometry, 0.62, 0.96);
    nave.position.y = 16.0;
    cat.add(nave);

    const naveRoof = new THREE.Mesh(trackGeo(createGabledRoofGeometry(26.0, 39.2, 18.0, 1.4)), matRoofCathedralSlate);
    naveRoof.position.y = 31.8;
    cat.add(naveRoof);

    // Flying buttresses & stained-glass lancets on both flanks
    const buttGeo = trackGeo(new THREE.BoxGeometry(4.0, 23.0, 2.4));
    for (const side of [-1, 1]) {
      for (let i = -2; i <= 2; i++) {
        const b = new THREE.Mesh(buttGeo, matStoneDark);
        b.position.set(side * 14.4, 11.4, i * 7.6);
        b.rotation.z = side * 0.16;
        cat.add(b);
      }
      for (let i = -1; i <= 1; i++) {
        const lg = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(3.8, 12.2)), matLancetGlass);
        lg.position.set(side * 12.75, 18.0, i * 9.0);
        lg.rotation.y = side * Math.PI * 0.5;
        cat.add(lg);
      }
    }

    // Pointed portal & glowing rose window
    const portal = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10.0, 13.0, 4.2)), matStoneDark);
    portal.position.set(0, 6.5, 19.6);
    cat.add(portal);
    const door = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.8, 9.5, 4.5)), matTunnelDark);
    door.position.set(0, 4.8, 19.7);
    cat.add(door);
    const rose = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(11.6, 11.6)), matRoseWindow);
    rose.position.set(0, 23.5, 19.25);
    cat.add(rose);

    // 2 Soaring Twin Belltowers tapering to razor spires!
    for (const side of [-1, 1]) {
      const tx = side * 14.4;
      const tz = 14.2;
      const tower = new THREE.Mesh(trackGeo(scaleBoxUVs(new THREE.BoxGeometry(10.8, 52.0, 10.8), 10.8, 52, 10.8, 9.0)), matWallStoneAO);
      applyVerticalAO(tower.geometry, 0.62, 0.96);
      tower.position.set(tx, 26.0, tz);
      cat.add(tower);

      const trim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(12.2, 2.2, 12.2)), matStoneTrim);
      trim.position.set(tx, 52.4, tz);
      cat.add(trim);

      const spire = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(7.2, 34.0, 8)), matRoofCathedralSlate);
      spire.position.set(tx, 70.0, tz);
      cat.add(spire);

      const needle = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.15, 0.65, 10.0, 5)), matGoldTrim);
      needle.position.set(tx, 89.0, tz);
      cat.add(needle);

      const bellWin = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(3.4, 11.5)), matLancetGlass);
      bellWin.position.set(tx, 43.0, tz + 5.52);
      cat.add(bellWin);

      // 4 flanking slender Gothic pinnacles around nave corners!
      for (const pz of [-6, 4, -15]) {
        const pin = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.1, 1.8, 12.0, 6)), matStoneTrim);
        pin.position.set(side * 12.8, 36.0, pz);
        cat.add(pin);
        const pTip = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.6, 12.5, 6)), matRoofCathedralSlate);
        pTip.position.set(side * 12.8, 48.0, pz);
        cat.add(pTip);
      }
    }

    const apseSpire = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(3.8, 22.0, 6)), matRoofCathedralSlate);
    apseSpire.position.set(0, 59.0, -9.0);
    cat.add(apseSpire);

    silhouetteGroup.add(cat);
    addShadow(0, t3Y, -188, 28, 30);

    // -----------------------------------------------------------------------
    // DRAMATIC FLAT-TOPPED SLATE-GREY ROCK CLIFFS FRAMING CIDER LAKE (-X, -Z)
    // -----------------------------------------------------------------------
    const matCliffRock = trackMat(new THREE.MeshLambertMaterial({
      map: textures.rock,
      color: '#9aa8b2',
      vertexColors: true,
      flatShading: true,
    }));
    const matCliffCap = trackMat(new THREE.MeshLambertMaterial({ color: '#69b066', flatShading: true }));
    const cliffMesas = [
      // Left-side sheer cliffs framing the western turquoise strait
      [-318, -58, 52, 42, 34, 0.2],
      [-332, -138, 60, 50, 44, -0.15],
      [-298, -225, 58, 54, 48, 0.3],
      // Towering back cliffs behind Cathedral & lake bay
      [-215, -312, 72, 58, 42, 0.08],
      [-92, -338, 76, 62, 46, -0.1],
      [48, -336, 70, 50, 44, 0.14],
      // Dramatic eastern bay cliffs right of Cathedral
      [182, -322, 68, 46, 40, -0.22],
      [278, -286, 64, 42, 38, 0.35],
    ];
    for (const [cx, cz, rx, h, rz, rot] of cliffMesas) {
      const mGroup = new THREE.Group();
      mGroup.position.set(cx, -5.0, cz);
      mGroup.rotation.y = rot;
      const bodyGeo = trackGeo(new THREE.CylinderGeometry(rx * 0.86, rx * 1.12, h, 8));
      bodyGeo.scale(1.0, 1.0, rz / rx);
      applyVerticalAO(bodyGeo, 0.56, 0.96);
      const body = new THREE.Mesh(bodyGeo, matCliffRock);
      body.position.y = h * 0.5;
      mGroup.add(body);
      const capGeo = trackGeo(new THREE.CylinderGeometry(rx * 0.88, rx * 0.90, 3.6, 8));
      capGeo.scale(1.0, 1.0, rz / rx);
      const cap = new THREE.Mesh(capGeo, matCliffCap);
      cap.position.y = h + 1.2;
      mGroup.add(cap);
      silhouetteGroup.add(mGroup);
    }
  }

  // =========================================================================
  // 6. WINDRISE GREAT TREE — ADVENTURER CAMP & STONE STATUE (168, 355)
  // =========================================================================
  {
    const wy = getTerrainHeight(WINDRISE_TREE.x, WINDRISE_TREE.z, seed);
    // Stone Wind statue beside Great Tree
    const ws = new THREE.Group();
    ws.position.set(WINDRISE_TREE.x + 14, wy, WINDRISE_TREE.z + 8);
    ws.rotation.y = -0.6;
    const wPed = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.0, 2.6, 2.2, 8)), matStoneDark);
    wPed.position.y = 1.0;
    ws.add(wPed);
    const wFig = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.2, 4.6, 6)), matStatue);
    wFig.position.y = 4.2;
    ws.add(wFig);
    const wOrb = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.65, 0)), matFountainWater);
    wOrb.position.set(0, 7.2, 0.5);
    ws.add(wOrb);
    silhouetteGroup.add(ws);

    // Small adventurer camp tent + glowing campfire
    const tent = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(3.8, 3.8, 4)), matTentCream);
    tent.rotation.y = 0.8;
    tent.position.set(WINDRISE_TREE.x - 13, wy + 1.8, WINDRISE_TREE.z + 10);
    zoneWindrise.group.add(tent);
    const fire = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.9, 0)), matEmberGlow);
    fire.position.set(WINDRISE_TREE.x - 8, wy + 0.9, WINDRISE_TREE.z + 14);
    zoneWindrise.group.add(fire);
    pulsingGlows.push({ mesh: fire, baseY: wy + 0.9, speed: 5.5, amp: 0.16 });
    zoneWindrise.crates.push({ x: WINDRISE_TREE.x - 16, y: wy, z: WINDRISE_TREE.z + 7 });
    zoneWindrise.lamps.push({ x: WINDRISE_TREE.x + 8, y: wy, z: WINDRISE_TREE.z + 16 });
  }

  // =========================================================================
  // 7. SATELLITE VILLAGE 1: LÀNG THANH TUYỀN (SPRINGVALE) — 15 HOUSES + STREAM + PUMPKINS
  // =========================================================================
  {
    const v = VILLAGES[0];
    const vy = v.targetHeight;

    // Small shallow blue spring stream channel + arched wooden footbridge across it
    const springPool = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(10.5, 42)), matFountainWater);
    springPool.rotation.x = -Math.PI * 0.5;
    springPool.rotation.z = 0.35;
    springPool.position.set(v.x - 4, vy + 0.08, v.z);
    silhouetteGroup.add(springPool);

    const fBridge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(12.0, 0.5, 4.4)), matWoodDark);
    fBridge.position.set(v.x - 4, vy + 0.8, v.z);
    fBridge.rotation.y = 0.35;
    silhouetteGroup.add(fBridge);

    // Central stone well
    const well = new THREE.Group();
    well.position.set(v.x + 12, vy, v.z - 6);
    const wRing = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.8, 4.2, 1.2, 10)), matStone);
    wRing.position.y = 0.55;
    well.add(wRing);
    const wPool = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.1, 3.1, 0.25, 10)), matFountainWater);
    wPool.position.y = 1.05;
    well.add(wPool);
    const wRoof = new THREE.Mesh(trackGeo(createGabledRoofGeometry(6.8, 3.4, 2.2, 0.45)), matRoofTerracotta);
    wRoof.position.y = 3.6;
    well.add(wRoof);
    silhouetteGroup.add(well);

    // 15 Cozy Tudor cottages encircling the spring & lane
    const svHouses = [
      [-26, -24, 0.7, 8.0, 6.4, 'terracotta', true, true],
      [-34, -4, 1.5, 7.6, 6.2, 'terracotta', false, false],
      [-28, 18, 2.2, 8.2, 6.5, 'teal', true, false],
      [-14, 34, 2.9, 7.8, 6.2, 'terracotta', true, true],
      [8, 36, -2.8, 8.6, 6.8, 'terracotta', false, false],
      [26, 28, -2.2, 8.0, 6.4, 'teal', true, false],
      [34, 10, -1.6, 8.4, 6.6, 'terracotta', true, true],
      [32, -12, -1.2, 7.6, 6.0, 'terracotta', false, false],
      [22, -28, -0.6, 8.2, 6.6, 'teal', true, false],
      [4, -36, 0.1, 9.0, 7.0, 'terracotta', true, true, true],
      [-16, -40, 0.4, 7.8, 6.4, 'terracotta', false, false],
      [18, 12, -1.8, 7.2, 5.8, 'terracotta', true, false],
      [-16, -12, 0.9, 7.4, 6.0, 'teal', true, false],
      [4, -18, 0.2, 7.4, 5.8, 'terracotta', false, false],
      [-44, 10, 1.6, 7.6, 6.0, 'terracotta', true, false],
    ];
    for (const [ox, oz, rot, w, d, roof, lit, smoke, twoStory] of svHouses) {
      addTudorHouse(v.x + ox, v.z + oz, rot, { w, d, h: 4.8, roof, lit, smoke, twoStory, yBase: vy });
    }

    // Small spinning village windmill on eastern rise
    addWindmill(v.x + 44, v.z - 22, -0.8, 0.72, 0.6, vy);

    // Vegetable & Pumpkin Patch
    const patchBed = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(16, 0.35, 10)), matSoil);
    patchBed.position.set(v.x + 22, vy + 0.12, v.z + 40);
    zoneSpringvale.group.add(patchBed);
    for (let px = -6; px <= 6; px += 3) {
      for (let pz = -3; pz <= 3; pz += 3) {
        zoneSpringvale.pumpkins.push({ x: v.x + 22 + px, y: vy + 0.65, z: v.z + 40 + pz });
      }
    }

    addMarketStall(zoneSpringvale, v.x + 6, vy, v.z + 16, 0.4, 2);
    addMarketStall(zoneSpringvale, v.x + 22, vy, v.z - 2, -1.1, 0);
    zoneSpringvale.lamps.push({ x: v.x + 6, y: vy, z: v.z - 4 }, { x: v.x + 14, y: vy, z: v.z + 10 }, { x: v.x - 12, y: vy, z: v.z + 10 });
    zoneSpringvale.barrels.push({ x: v.x + 16, y: vy, z: v.z + 4 }, { x: v.x + 17, y: vy, z: v.z + 3 });

    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      if (Math.abs(a - Math.PI * 1.15) < 0.45) continue;
      zoneSpringvale.fences.push({ x: v.x + Math.sin(a) * 54, y: vy, z: v.z + Math.cos(a) * 54, rotY: a });
    }
  }

  // =========================================================================
  // 8. SATELLITE VILLAGE 2: TRANG TRẠI NHO HOÀNG HÔN (DAWN WINERY) — 18 VINEYARD ROWS
  // =========================================================================
  {
    const v = VILLAGES[1];
    const vy = v.targetHeight;

    addTudorHouse(v.x, v.z - 14, 0.35, { w: 20.0, d: 13.0, h: 8.5, roof: 'burgundy', twoStory: true, lit: true, smoke: true, yBase: vy });
    addTudorHouse(v.x - 28, v.z - 6, 0.55, { w: 11.5, d: 8.4, h: 6.0, roof: 'terracotta', lit: true, yBase: vy });
    addTudorHouse(v.x + 28, v.z - 18, -0.35, { w: 11.2, d: 8.2, h: 6.0, roof: 'burgundy', lit: false, yBase: vy });

    // 18 neat parallel rows of InstancedMesh Grapevine Trellises (`alphaTest: 0.5`)!
    for (let row = 0; row < 9; row++) {
      const rz = v.z + 6 + row * 5.8;
      for (let col = -5; col <= 5; col++) {
        if (col === 0) continue; // Sunny central vineyard avenue
        zoneWinery.vines.push({ x: v.x + col * 4.4, y: vy, z: rz, rotY: 0.05 });
      }
    }

    for (let bx = 0; bx < 6; bx++) {
      zoneWinery.barrels.push({ x: v.x + 16 + bx * 1.4, y: vy, z: v.z - 2 });
      zoneWinery.barrels.push({ x: v.x + 16 + bx * 1.4, y: vy, z: v.z - 0.3 });
    }
    zoneWinery.crates.push({ x: v.x - 16, y: vy, z: v.z + 2 }, { x: v.x - 17.5, y: vy, z: v.z + 2.8 });
    zoneWinery.lamps.push({ x: v.x - 9, y: vy, z: v.z + 4 }, { x: v.x + 9, y: vy, z: v.z + 4 }, { x: v.x, y: vy, z: v.z + 52 });
    zoneWinery.flowers.push({ x: v.x - 7, y: vy, z: v.z - 2 }, { x: v.x + 7, y: vy, z: v.z - 2 });

    // Wooden lakeside dock extending into Cider Lake
    if (v.dock) {
      const dock = new THREE.Group();
      dock.position.set(v.dock.x, 1.1, v.dock.z);
      dock.rotation.y = v.dock.rotY;
      dock.add(new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.2, 0.45, 22.0)), matWoodDark));
      const pileGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.38, 8.5, 6));
      for (const sx of [-2.0, 2.0]) {
        for (const sz of [-9, 0, 9]) {
          const p = new THREE.Mesh(pileGeo, matBarrel);
          p.position.set(sx, -3.5, sz);
          dock.add(p);
        }
      }
      silhouetteGroup.add(dock);
      zoneWinery.lamps.push({ x: v.dock.x, y: 1.4, z: v.dock.z });
    }
  }

  // =========================================================================
  // 9. SATELLITE VILLAGE 3: THỊ TRẤN TRẠM GÁC & CHỢ NGÃ BA — 7 COTTAGES + INN
  // =========================================================================
  {
    const v = VILLAGES[2];
    const vy = v.targetHeight;

    // Arched stone crossroads toll gate + watchtower
    const gGroup = new THREE.Group();
    gGroup.position.set(v.x - 4, vy, v.z - 10);
    for (const side of [-1, 1]) {
      const pier = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.0, 12.2, 4.4)), matStone);
      pier.position.set(side * 7.2, 5.5, 0);
      gGroup.add(pier);
    }
    const archTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(18.6, 3.2, 4.0)), matStoneDark);
    archTop.position.set(0, 10.6, 0);
    gGroup.add(archTop);
    silhouetteGroup.add(gGroup);
    addBanner(v.x - 11.2, vy + 9.2, v.z - 7.6, 0, 1.15);
    addBanner(v.x + 3.2, vy + 9.2, v.z - 7.6, 0, 1.15);

    addWatchtower(v.x - 24, vy, v.z - 18, 5.2, 18.5, 9.5);

    // Large roadside Inn + 7 cottages
    addTudorHouse(v.x + 22, v.z + 8, -1.25, { w: 13.5, d: 9.2, h: 6.4, roof: 'terracotta', twoStory: true, lit: true, smoke: true, yBase: vy });
    const wpHouses = [
      [-20, 14, 0.9, 'teal', true],
      [20, -18, -0.8, 'terracotta', false],
      [-6, 26, 2.8, 'terracotta', true],
      [12, 32, -2.5, 'teal', true],
      [-32, -2, 1.4, 'terracotta', false],
      [34, -8, -1.3, 'terracotta', true],
      [30, 26, -2.0, 'burgundy', true],
    ];
    for (const [ox, oz, rot, roof, lit] of wpHouses) {
      addTudorHouse(v.x + ox, v.z + oz, rot, { w: 8.2, d: 6.6, h: 4.9, roof, lit, yBase: vy });
    }

    addMarketStall(zoneWatchpost, v.x + 10, vy, v.z + 2, -1.4, 1);
    addMarketStall(zoneWatchpost, v.x - 10, vy, v.z + 2, 1.4, 0);
    addMarketStall(zoneWatchpost, v.x + 8, vy, v.z + 16, -0.8, 2);
    zoneWatchpost.lamps.push({ x: v.x - 7, y: vy, z: v.z + 8 }, { x: v.x + 7, y: vy, z: v.z + 8 });
    zoneWatchpost.barrels.push({ x: v.x + 14, y: vy, z: v.z - 2 });
    zoneWatchpost.crates.push({ x: v.x + 14.5, y: vy, z: v.z - 4.2 });
  }

  // =========================================================================
  // 10. INSTANCED BATCHING (Global Silhouettes + Per-Zone Micro-Prop LOD!)
  // =========================================================================
  const dummy = new THREE.Object3D();

  // -------------------------------------------------------------------------
  // InstancedMesh batching for ALL 4-tier fortress wall details & outer foliage!
  // -------------------------------------------------------------------------
  if (wallButtressRecords.length > 0) {
    const geo = trackGeo(new THREE.BoxGeometry(2.1, 1.0, 1.65));
    applyVerticalAO(geo, 0.62, 0.90);
    const im = new THREE.InstancedMesh(geo, matWallStoneAO, wallButtressRecords.length);
    for (let i = 0; i < wallButtressRecords.length; i++) {
      const b = wallButtressRecords[i];
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.rotY, 0);
      dummy.scale.set(1, b.sy, 1);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    silhouetteGroup.add(im);
  }

  if (wallArrowSlitRecords.length > 0) {
    const geo = trackGeo(new THREE.BoxGeometry(0.55, 2.8, 0.25));
    const im = new THREE.InstancedMesh(geo, matDarkRecess, wallArrowSlitRecords.length);
    for (let i = 0; i < wallArrowSlitRecords.length; i++) {
      const a = wallArrowSlitRecords[i];
      dummy.position.set(a.x, a.y, a.z);
      dummy.rotation.set(0, a.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    silhouetteGroup.add(im);
  }

  if (wallCorbelRecords.length > 0) {
    const geo = trackGeo(new THREE.BoxGeometry(0.52, 0.85, 0.92));
    applyVerticalAO(geo, 0.56, 0.92);
    const im = new THREE.InstancedMesh(geo, matWallStoneAO, wallCorbelRecords.length);
    for (let i = 0; i < wallCorbelRecords.length; i++) {
      const c = wallCorbelRecords[i];
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(0, c.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    silhouetteGroup.add(im);
  }

  if (wallMachSlotRecords.length > 0) {
    const geo = trackGeo(new THREE.BoxGeometry(0.68, 0.62, 0.45));
    const im = new THREE.InstancedMesh(geo, matDarkRecess, wallMachSlotRecords.length);
    for (let i = 0; i < wallMachSlotRecords.length; i++) {
      const m = wallMachSlotRecords[i];
      dummy.position.set(m.x, m.y, m.z);
      dummy.rotation.set(0, m.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    silhouetteGroup.add(im);
  }

  if (wallMerlonRecords.length > 0) {
    const geo = trackGeo(new THREE.BoxGeometry(1.95, 1.8, 1.38));
    applyVerticalAO(geo, 0.78, 1.0);
    const im = new THREE.InstancedMesh(geo, matWallStoneAO, wallMerlonRecords.length);
    for (let i = 0; i < wallMerlonRecords.length; i++) {
      const m = wallMerlonRecords[i];
      dummy.position.set(m.x, m.y, m.z);
      dummy.rotation.set(0, m.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    silhouetteGroup.add(im);
  }

  // InstancedMesh Multi-Story Wooden Scaffolding (poles + plank decks)
  if (scaffoldPoleRecords.length > 0) {
    const pGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 1.0, 5));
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
    silhouetteGroup.add(pIM);
  }
  if (scaffoldDeckRecords.length > 0) {
    const dGeo = trackGeo(new THREE.BoxGeometry(1.0, 0.28, 1.0));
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
    silhouetteGroup.add(dIM);
  }

  // InstancedMesh Curved Stone Colonnade Pillars around Tier 3 Cathedral Plaza
  if (colonnadePillarRecords.length > 0) {
    const cGeo = trackGeo(new THREE.CylinderGeometry(0.75, 0.9, 7.6, 8));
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
    silhouetteGroup.add(cIM);
  }

  if (wallCapstoneRecords.length > 0) {
    const geo = trackGeo(new THREE.BoxGeometry(2.28, 0.34, 1.62));
    const im = new THREE.InstancedMesh(geo, matStoneTrim, wallCapstoneRecords.length);
    for (let i = 0; i < wallCapstoneRecords.length; i++) {
      const c = wallCapstoneRecords[i];
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(0, c.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    silhouetteGroup.add(im);
  }

  // Outer-wall lush green trees (trunk + star pixel leaf cluster), bushes & mossy boulders
  if (outerTreeRecords.length > 0) {
    const tGeo = trackGeo(new THREE.CylinderGeometry(0.45, 0.72, 4.8, 5));
    tGeo.translate(0, 2.4, 0);
    const tIM = new THREE.InstancedMesh(tGeo, matOuterTrunk, outerTreeRecords.length);

    const cardParts = [];
    for (let a = 0; a < 3; a++) {
      const pg = new THREE.PlaneGeometry(5.6, 5.2);
      pg.rotateY((a * Math.PI) / 3);
      pg.translate(0, 5.6, 0);
      cardParts.push(pg);
    }
    const cGeo = trackGeo(mergeGeometries(cardParts, false));
    cardParts.forEach((g) => g.dispose());
    const cIM = new THREE.InstancedMesh(cGeo, matOuterLeaf, outerTreeRecords.length);

    for (let i = 0; i < outerTreeRecords.length; i++) {
      const t = outerTreeRecords[i];
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rot, 0);
      dummy.scale.set(t.s, t.s, t.s);
      dummy.updateMatrix();
      tIM.setMatrixAt(i, dummy.matrix);
      cIM.setMatrixAt(i, dummy.matrix);
    }
    tIM.instanceMatrix.needsUpdate = true;
    cIM.instanceMatrix.needsUpdate = true;
    silhouetteGroup.add(tIM, cIM);
  }

  if (outerBushRecords.length > 0) {
    const bParts = [];
    for (let a = 0; a < 2; a++) {
      const pg = new THREE.PlaneGeometry(3.4, 2.4);
      pg.rotateY(a * Math.PI * 0.5);
      bParts.push(pg);
    }
    const bGeo = trackGeo(mergeGeometries(bParts, false));
    bParts.forEach((g) => g.dispose());
    const bIM = new THREE.InstancedMesh(bGeo, matOuterLeaf, outerBushRecords.length);
    for (let i = 0; i < outerBushRecords.length; i++) {
      const b = outerBushRecords[i];
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.rot, 0);
      dummy.scale.set(b.s, b.s * 0.85, b.s);
      dummy.updateMatrix();
      bIM.setMatrixAt(i, dummy.matrix);
    }
    bIM.instanceMatrix.needsUpdate = true;
    silhouetteGroup.add(bIM);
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
    silhouetteGroup.add(rIM);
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
    silhouetteGroup.add(im);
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

  for (const z of microZones) {
    if (z.lamps.length > 0) {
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

    // Per-zone micro-prop LOD toggle (PROP_LOD_RADIUS = 260m from zone rim!)
    if (camPos) {
      for (let i = 0; i < microZones.length; i++) {
        const z = microZones[i];
        const d = Math.hypot(camPos.x - z.x, camPos.z - z.z);
        z.group.visible = d < PROP_LOD_RADIUS + z.radius;
      }
    }
  }

  function dispose() {
    for (const d of disposables) d.dispose();
  }

  return {
    group: root,
    syncAtmosphere,
    update,
    dispose,
    getCounts: () => ({
      windmills: animatedWindmills.length,
      battlements: wallMerlonRecords.length,
    }),
  };
}
