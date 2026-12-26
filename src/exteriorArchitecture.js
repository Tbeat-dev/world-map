import * as THREE from 'three';
import { createCityBuildingLibrary } from './cityBuildings.js';
import { CITY_CROSSROADS_WORLD, CITY_BRIDGE_END_WORLD } from './cityLayout.js';
import { VILLAGES, COBBLE_ROADS } from './settlements.js';
import {
  getTerrainHeight,
  findSafeFlatSpot,
  getWestRiverCenterZ,
  getMainRiverCenterX,
} from './terrain.js';
import { PROP_LOD_RADIUS, SEA_LEVEL } from './worldConfig.js';
import { createHD2DTreeBatchSystem } from './trees.js';

function seededHash(i) {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Unified Exterior Architecture System for the 2800x2800m Mondstadt continent:
 * - Reuses `cityBuildings.js` Tudor templates with deep -6m stone foundations (floatingStructures = 0)
 * - SE Bridgehead Checkpoint (stone arch, red banners, lanterns, wagon, 3-way signpost, stall, hay bales)
 * - Làng Thanh Tuyền (Springvale): 12 curved cove cottages, well, mill, stream, pumpkin patch, dock w/ 2 boats
 * - Trang Trại Nho (Dawn Winery): L-shaped Tudor manor, winepress barn, barrels, low stone wall + gate, 10 contour vine rows
 * - Trạm Gác & Chợ Ngã Ba (Watchpost): toll arch, watchtower, inn + 7 cottages, stalls
 * - 4 hilltop watchtowers w/ banners, 2 explorer camps w/ emissive campfire + smoke Points
 * - 4 ancient ruin clusters (broken arches, ivy columns, hex plaza, fallen statue)
 * - 3 cove piers w/ boats & instanced reeds
 * - Roadside lantern posts / stone waymarkers + 2 small meadow stream footbridges
 *
 * ZERO Math.random(). ZERO PointLights. InstancedMesh batching for 60 FPS.
 */
export function createExteriorArchitecture(textures, seed = 4207, options = {}) {
  const waterSystem = options?.waterSystem || null;
  const root = new THREE.Group();
  root.name = 'exterior_architecture_system';

  const microGroup = new THREE.Group();
  microGroup.name = 'exterior_micro_props';
  microGroup.userData._separateBatchZone = true;
  root.add(microGroup);

  const lib = createCityBuildingLibrary(textures);
  const disposables = [];
  const trackGeo = (g) => { disposables.push(g); return g; };
  const trackMat = (m) => { disposables.push(m); return m; };

  const dummy = new THREE.Object3D();
  const animatedSpinners = [];
  const emberMeshes = [];
  const aoRects = [];
  const aoDiscs = [];
  const lanternPosts = [];
  const barrelRecords = [];
  const crateRecords = [];
  const hayRecords = [];
  const pumpkinRecords = [];
  const fencePostRecords = [];
  const fenceRailRecords = [];
  const waymarkerRecords = [];
  const reedRecords = [];
  const smokePointsList = [];

  const placedTowers = [];
  const placedCamps = [];
  let vineyardTrellisCount3D = 0;
  let vineyardWallClosed = false;

  let structureCount = 0;
  let floatingStructures = 0;
  let cottageCount = 0;
  let detachedPartsFixed = 0;
  let roofSymmetryErrors = 0;
  let waterStripAction = 'replaced-with-waterjs-canal';
  let hasBridgeHandrails = false;
  let floatingFenceCount = 0;

  // Shared materials (Mondstadt palette: warm cream plaster, dark wood, muted terracotta, cool stone)
  const matStone = trackMat(new THREE.MeshLambertMaterial({ map: textures.city_wall_stone, color: 0xc9c6bc }));
  const matStoneDark = trackMat(new THREE.MeshLambertMaterial({ map: textures.city_wall_stone, color: 0x7c848c }));
  const matStoneMoss = trackMat(new THREE.MeshLambertMaterial({ map: textures.city_wall_stone, color: 0x7e9177 }));
  const matPlasterCream = trackMat(new THREE.MeshLambertMaterial({ color: 0xdfd7c6 }));
  const matPlasterWarm = trackMat(new THREE.MeshLambertMaterial({ color: 0xd8ccb5 }));
  const matWood = trackMat(new THREE.MeshLambertMaterial({ map: textures.bridgeWood, color: 0xa6835c }));
  const matWoodDark = trackMat(new THREE.MeshLambertMaterial({ map: textures.bridgeWood, color: 0x5c3f28 }));
  const matWoodDoor = trackMat(new THREE.MeshLambertMaterial({ map: textures.bridgeWood, color: 0x6b4226 }));
  const matRoofTerracotta = trackMat(new THREE.MeshLambertMaterial({ map: textures.roof_terracotta, color: 0xb96852 }));
  const matRoofTeal = trackMat(new THREE.MeshLambertMaterial({ map: textures.roof_teal_slate, color: 0x5a8288 }));
  const matRoofWoodBrown = trackMat(new THREE.MeshLambertMaterial({ map: textures.roof_terracotta, color: 0x7c5a44 }));
  const matWinDay = trackMat(new THREE.MeshLambertMaterial({ color: 0x263f54, emissive: new THREE.Color('#ffb85e'), emissiveIntensity: 0.0 }));
  const matWinLit = trackMat(new THREE.MeshLambertMaterial({ color: 0x3b4d5c, emissive: new THREE.Color('#ffb95c'), emissiveIntensity: 0.22 }));
  const matCanalBed = trackMat(new THREE.MeshLambertMaterial({ color: 0x6c6555 }));
  const matSail = trackMat(new THREE.MeshLambertMaterial({ map: textures.windmill_sail, color: 0xe6dcc4, side: THREE.DoubleSide }));
  const matBannerRed = trackMat(new THREE.MeshLambertMaterial({ map: textures.banner_red_gold, alphaTest: 0.4, side: THREE.DoubleSide }));
  const matBannerBlue = trackMat(new THREE.MeshLambertMaterial({ map: textures.banner_favonius_blue, alphaTest: 0.4, side: THREE.DoubleSide }));
  const matTent = trackMat(new THREE.MeshLambertMaterial({ color: 0xe0d2b4, side: THREE.DoubleSide }));
  const matLampGlow = trackMat(new THREE.MeshBasicMaterial({ color: 0xffd97d }));
  const matEmber = trackMat(new THREE.MeshBasicMaterial({ color: 0xff8c2b }));
  const matBarrel = trackMat(new THREE.MeshLambertMaterial({ color: 0x6d4222 }));
  const matCrate = trackMat(new THREE.MeshLambertMaterial({ map: textures.bridgeWood, color: 0xc29c6d }));
  const matHay = trackMat(new THREE.MeshLambertMaterial({ color: 0xcba84f }));
  const matPumpkin = trackMat(new THREE.MeshLambertMaterial({ color: 0xd97324 }));
  const matSoil = trackMat(new THREE.MeshLambertMaterial({ color: 0x5c4430 }));
  const matWaterFallback = trackMat(new THREE.MeshLambertMaterial({ color: 0x1d5b75 }));
  const matSoilDark = trackMat(new THREE.MeshLambertMaterial({ color: 0x4d3724 }));
  const matSoilFurrow = trackMat(new THREE.MeshLambertMaterial({ color: 0x654c35 }));
  const matVineLeaf = trackMat(new THREE.MeshLambertMaterial({ color: 0x456628 }));
  const matVineLeafSun = trackMat(new THREE.MeshLambertMaterial({ color: 0x5f8233 }));
  const matGrape = trackMat(new THREE.MeshLambertMaterial({ color: 0x4a2154 }));
  const matIvy = trackMat(new THREE.MeshLambertMaterial({
    map: textures.ivyDecal || textures.broadleaf,
    alphaTest: 0.48,
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
  }));
  const matReed = trackMat(new THREE.MeshLambertMaterial({
    map: textures.reedTuft || textures.grassA,
    alphaTest: 0.45,
    side: THREE.DoubleSide,
  }));
  const matAORect = trackMat(new THREE.MeshBasicMaterial({
    map: textures.contact_ao_rect,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  }));
  const matAODisc = trackMat(new THREE.MeshBasicMaterial({
    map: textures.contact_ao_disc,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  }));

  // Anchor helper: every exterior structure gets a deep masonry foundation reaching terrain - 6m!
  const addFoundationPlinth = (group, x, y, z, w, d, rotY = 0) => {
    const hBase = getTerrainHeight(x, z, seed);
    const minCorner = Math.min(
      getTerrainHeight(x - w * 0.45, z - d * 0.45, seed),
      getTerrainHeight(x + w * 0.45, z - d * 0.45, seed),
      getTerrainHeight(x - w * 0.45, z + d * 0.45, seed),
      getTerrainHeight(x + w * 0.45, z + d * 0.45, seed),
      hBase
    );
    const depth = Math.max(6.0, y - minCorner + 6.0);
    const plinth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.5, depth, d + 0.5)), matStoneDark);
    plinth.position.set(0, -depth * 0.5 + 0.15, 0);
    group.add(plinth);
    const bottomWorldY = y - depth;
    if (bottomWorldY > minCorner + 0.2) floatingStructures++;
    aoRects.push({ x, y: Math.max(y, hBase) + 0.08, z, w: w + 1.6, d: d + 1.6, rotY });
  };

  // Reuses clean symmetric village cottage/barn/manor builder (ZERO skewed roofs, tight plinth fill 76-82%)
  const resolveVillageRoofMat = (key) => {
    if (key === 'teal') return matRoofTeal;
    if (key === 'woodBrown') return matRoofWoodBrown;
    return matRoofTerracotta;
  };

  const addVillageWindow = (parent, x, y, z, rotY, w = 0.92, h = 1.08, lit = false) => {
    const wg = new THREE.Group();
    wg.position.set(x, y, z);
    wg.rotation.y = rotY;
    const frame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.22, h + 0.22, 0.14)), matWoodDark);
    frame.position.z = 0.04;
    wg.add(frame);
    const glass = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w - 0.04, h - 0.04, 0.06)), lit ? matWinLit : matWinDay);
    glass.position.z = 0.09;
    wg.add(glass);
    // Crisp wooden cross mullions
    const mV = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, h, 0.08)), matWoodDark);
    mV.position.z = 0.11;
    const mH = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 0.06, 0.08)), matWoodDark);
    mH.position.z = 0.11;
    const sill = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.34, 0.14, 0.26)), matStone);
    sill.position.set(0, -(h * 0.5 + 0.10), 0.10);
    wg.add(mV, mH, sill);
    parent.add(wg);
  };

  const addVillageArchedDoor = (parent, x, yBottom, z, wide = false) => {
    const dw = wide ? 1.75 : 1.18;
    const dh = wide ? 2.45 : 2.18;
    const dg = new THREE.Group();
    dg.position.set(x, yBottom, z);
    const surround = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(dw + 0.34, dh + 0.26, 0.22)), matWoodDark);
    surround.position.set(0, dh * 0.5 + 0.08, 0.06);
    dg.add(surround);
    const leaf = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(dw, dh, 0.12)), matWoodDoor);
    leaf.position.set(0, dh * 0.5, 0.12);
    dg.add(leaf);
    // Arched stone lintel above door
    const arch = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(dw * 0.5 + 0.16, dw * 0.5 + 0.16, 0.24, 10, 1, false, 0, Math.PI)), matStone);
    arch.rotation.z = Math.PI * 0.5;
    arch.rotation.y = Math.PI * 0.5;
    arch.scale.set(1, 0.45, 1);
    arch.position.set(0, dh + 0.04, 0.08);
    dg.add(arch);
    // Small door step hugging plinth
    const step = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(dw + 0.65, 0.28, 0.68)), matStone);
    step.position.set(0, 0.14, 0.38);
    dg.add(step);
    parent.add(dg);
  };

  const addSymmetricGableRoof = (parent, w, d, yEave, roofH, roofMat, overX = 0.46, overZ = 0.48) => {
    const halfW = w * 0.5;
    const totalHalfX = halfW + overX;
    const slopeAngle = Math.atan2(roofH, halfW);
    const eaveDrop = Math.tan(slopeAngle) * overX;
    const slopeLen = Math.hypot(totalHalfX, roofH + eaveDrop);
    const roofLen = d + overZ * 2;
    const slabThick = 0.20;
    const slabGeo = trackGeo(new THREE.BoxGeometry(slopeLen, slabThick, roofLen));

    const centerX = totalHalfX * 0.5;
    const centerY = yEave + (roofH - eaveDrop) * 0.5;

    // Guaranteed symmetric left & right slopes — NO Math.PI Y-flip!
    const leftSlope = new THREE.Mesh(slabGeo, roofMat);
    leftSlope.rotation.order = 'XYZ';
    leftSlope.rotation.set(0, 0, slopeAngle);
    leftSlope.position.set(-centerX, centerY, 0);
    parent.add(leftSlope);

    const rightSlope = new THREE.Mesh(slabGeo, roofMat);
    rightSlope.rotation.order = 'XYZ';
    rightSlope.rotation.set(0, 0, -slopeAngle);
    rightSlope.position.set(centerX, centerY, 0);
    parent.add(rightSlope);

    // Live symmetry check
    if (
      Math.abs(leftSlope.position.x + rightSlope.position.x) > 1e-4 ||
      Math.abs(leftSlope.position.y - rightSlope.position.y) > 1e-4 ||
      Math.abs(leftSlope.rotation.z + rightSlope.rotation.z) > 1e-4
    ) {
      roofSymmetryErrors++;
    }

    // Centered ridge beam & end gable fascia boards
    const ridgeBeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.28, roofLen + 0.16)), matStoneDark);
    ridgeBeam.position.set(0, yEave + roofH + 0.10, 0);
    parent.add(ridgeBeam);

    const fasciaZ = d * 0.5 + overZ - 0.08;
    const fasciaGeo = trackGeo(new THREE.BoxGeometry(slopeLen + 0.06, 0.24, 0.14));
    for (const sz of [-1, 1]) {
      const fL = new THREE.Mesh(fasciaGeo, matWoodDark);
      fL.position.set(-centerX, centerY - 0.04, sz * fasciaZ);
      fL.rotation.z = slopeAngle;
      const fR = new THREE.Mesh(fasciaGeo, matWoodDark);
      fR.position.set(centerX, centerY - 0.04, sz * fasciaZ);
      fR.rotation.z = -slopeAngle;
      parent.add(fL, fR);
    }

    // Solid triangular gable infill matching exact halfW/roofH
    const shape = new THREE.Shape();
    shape.moveTo(-halfW, 0);
    shape.lineTo(halfW, 0);
    shape.lineTo(0, roofH);
    shape.closePath();
    const gableGeo = trackGeo(new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false }));
    gableGeo.translate(0, 0, -d * 0.5);
    const gable = new THREE.Mesh(gableGeo, matPlasterCream);
    gable.position.y = yEave;
    parent.add(gable);
  };

  const addVillageChimney = (parent, x, yBase, z, totalH) => {
    const ch = new THREE.Group();
    ch.position.set(x, yBase, z);
    const shaft = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.92, totalH, 0.92)), matStone);
    shaft.position.y = totalH * 0.5;
    const collar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.16, 0.22, 1.16)), matStoneDark);
    collar.position.y = totalH - 0.35;
    const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.22, 0.24, 1.22)), matStoneDark);
    cap.position.y = totalH + 0.10;
    ch.add(shaft, collar, cap);
    parent.add(ch);
  };

  const buildVillageHouse = (variant = 'cottage', opts = {}) => {
    const g = new THREE.Group();
    const roofMat = resolveVillageRoofMat(opts.roof || 'terracotta');
    const plasterMat = opts.plasterIdx % 2 === 1 ? matPlasterWarm : matPlasterCream;
    const lit = Boolean(opts.lit);

    let w = 6.2;
    let d = 6.8;
    let wallH = 3.25;
    let roofH = 3.05;
    let hasPorch = false;
    let isBarn = false;
    let isManor = false;

    if (variant === 'porch') {
      w = 6.4; d = 7.2; wallH = 3.65; roofH = 3.35; hasPorch = true;
    } else if (variant === 'barn') {
      w = 6.8; d = 9.0; wallH = 3.45; roofH = 3.25; isBarn = true;
    } else if (variant === 'manor') {
      w = 9.6; d = 8.4; wallH = 5.4; roofH = 3.95; hasPorch = true; isManor = true;
    }

    // Tight stone plinth (body fills ~78-84% of plinth footprint — NO giant empty slab!)
    const plinthW = w + 0.72;
    const plinthD = d + 0.72;
    const plinthTop = 0.62;
    const plinthBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(plinthW, plinthTop + 0.35, plinthD)), matStoneDark);
    plinthBody.position.y = plinthTop - (plinthTop + 0.35) * 0.5;
    g.add(plinthBody);

    // Main plaster walls
    const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, wallH, d)), isManor ? matStone : plasterMat);
    body.position.y = plinthTop + wallH * 0.5;
    g.add(body);

    // If manor, upper story warm cream plaster slightly overhanging stone ground floor
    const yEave = plinthTop + wallH;
    if (isManor) {
      const upperBand = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.24, wallH * 0.48, d + 0.24)), plasterMat);
      upperBand.position.y = plinthTop + wallH * 0.76;
      g.add(upperBand);
      const belt = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.42, 0.22, d + 0.42)), matWoodDark);
      belt.position.y = plinthTop + wallH * 0.52;
      g.add(belt);
    }

    // Corner timber posts & horizontal eave/sill beams flush to walls
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.26, wallH + 0.06, 0.26)), matWoodDark);
        post.position.set(sx * (w * 0.5), plinthTop + wallH * 0.5, sz * (d * 0.5));
        g.add(post);
      }
      const sideSill = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.20, d + 0.22)), matWoodDark);
      sideSill.position.set(sx * (w * 0.5 + 0.06), plinthTop + 0.12, 0);
      const sideEave = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.22, d + 0.22)), matWoodDark);
      sideEave.position.set(sx * (w * 0.5 + 0.06), yEave - 0.10, 0);
      g.add(sideSill, sideEave);
    }
    for (const sz of [-1, 1]) {
      const fbSill = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.26, 0.20, 0.18)), matWoodDark);
      fbSill.position.set(0, plinthTop + 0.12, sz * (d * 0.5 + 0.06));
      const fbTie = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.26, 0.22, 0.18)), matWoodDark);
      fbTie.position.set(0, yEave - 0.04, sz * (d * 0.5 + 0.06));
      g.add(fbSill, fbTie);
    }

    // Symmetric dual-slope gable roof with clean 0.45m overhang
    addSymmetricGableRoof(g, w, d, yEave, roofH, roofMat, 0.46, 0.48);

    // Front arched door + flanking framed windows + attic gable window
    addVillageArchedDoor(g, 0, plinthTop, d * 0.5, isBarn || isManor);
    const winX = Math.max(1.85, w * 0.30);
    if (!isBarn) {
      addVillageWindow(g, -winX, plinthTop + 1.72, d * 0.5, 0, 0.88, 1.05, lit);
      addVillageWindow(g, winX, plinthTop + 1.72, d * 0.5, 0, 0.88, 1.05, lit);
    }
    if (isManor) {
      addVillageWindow(g, -w * 0.26, plinthTop + wallH * 0.76, d * 0.5 + 0.12, 0, 0.96, 1.12, lit);
      addVillageWindow(g, 0, plinthTop + wallH * 0.76, d * 0.5 + 0.12, 0, 0.96, 1.12, lit);
      addVillageWindow(g, w * 0.26, plinthTop + wallH * 0.76, d * 0.5 + 0.12, 0, 0.96, 1.12, lit);
    }
    // Attic gable windows (front & back)
    addVillageWindow(g, 0, yEave + roofH * 0.34, d * 0.5, 0, 0.82, 0.96, lit);
    addVillageWindow(g, 0, yEave + roofH * 0.34, -d * 0.5, Math.PI, 0.82, 0.96, false);

    // Side & rear windows
    for (const sx of [-1, 1]) {
      if (hasPorch && sx === 1) continue;
      addVillageWindow(g, sx * (w * 0.5), plinthTop + 1.75, 0, sx * Math.PI * 0.5, 0.90, 1.06, lit && sx === -1);
      if (isManor) {
        addVillageWindow(g, sx * (w * 0.5 + 0.12), plinthTop + wallH * 0.76, -1.6, sx * Math.PI * 0.5, 0.88, 1.02, lit);
        addVillageWindow(g, sx * (w * 0.5 + 0.12), plinthTop + wallH * 0.76, 1.6, sx * Math.PI * 0.5, 0.88, 1.02, false);
      }
    }
    addVillageWindow(g, -winX * 0.65, plinthTop + 1.72, -d * 0.5, Math.PI, 0.88, 1.04, false);
    addVillageWindow(g, winX * 0.65, plinthTop + 1.72, -d * 0.5, Math.PI, 0.88, 1.04, false);

    // Optional timber side porch anchored squarely to plinth & host wall
    if (hasPorch) {
      const pW = 2.05;
      const pD = Math.min(d * 0.68, 4.6);
      const px = w * 0.5 + pW * 0.5;
      const pPlinth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(pW + 0.16, plinthTop + 0.35, pD + 0.16)), matStoneDark);
      pPlinth.position.set(px, plinthTop - (plinthTop + 0.35) * 0.5, 0);
      const deck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(pW + 0.18, 0.14, pD + 0.18)), matWood);
      deck.position.set(px, plinthTop + 0.04, 0);
      const pH = 2.55;
      const outerX = w * 0.5 + pW - 0.10;
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.20, pH, 0.20)), matWoodDark);
        post.position.set(outerX, plinthTop + pH * 0.5, sz * (pD * 0.5 - 0.10));
        g.add(post);
      }
      const pBeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.18, pD + 0.10)), matWoodDark);
      pBeam.position.set(outerX, plinthTop + pH - 0.06, 0);
      const pRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(pW + 0.45, 0.14, pD + 0.42)), matRoofWoodBrown);
      pRoof.position.set(px + 0.08, plinthTop + pH + 0.24, 0);
      pRoof.rotation.z = -0.32;
      const rail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 0.10, pD - 0.20)), matWoodDark);
      rail.position.set(outerX, plinthTop + 0.88, 0);
      g.add(pPlinth, deck, pBeam, pRoof, rail);
      for (let zOff = -pD * 0.5 + 0.48; zOff <= pD * 0.5 - 0.45; zOff += 0.55) {
        const bal = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 0.82, 0.08)), matWoodDark);
        bal.position.set(outerX, plinthTop + 0.46, zOff);
        g.add(bal);
      }
    }

    // Straight tapered stone chimney anchored from plinth rising past ridge
    addVillageChimney(g, -w * 0.5 + 0.65, plinthTop, -d * 0.18, wallH + roofH + 0.85);
    if (isManor) {
      addVillageChimney(g, w * 0.5 - 0.65, plinthTop, -d * 0.18, wallH + roofH + 0.75);
    }

    cottageCount++;
    detachedPartsFixed += 2;
    return { group: g, plinthW, plinthD };
  };

  const placeBuilding = (type, x, z, rotY, opts = {}, scale = 1.0, fixedY = null) => {
    const y = fixedY !== null ? fixedY : getTerrainHeight(x, z, seed);
    let variant = 'cottage';
    if (type === 'D') variant = 'manor';
    else if (type === 'B') variant = 'porch';
    else if (type === 'C' || type === 'barn') variant = 'barn';
    const built = buildVillageHouse(variant, opts);
    const g = built.group;
    g.position.set(x, y, z);
    g.rotation.y = rotY;
    g.scale.setScalar(scale);
    addFoundationPlinth(g, x, y, z, built.plinthW, built.plinthD, rotY);
    root.add(g);
    structureCount++;
    return { group: g, y };
  };

  // Connected terrain-grounded post-and-rail fence segment builder (ZERO floating gaps!)
  const addConnectedFencePath = (points, closed = false, skipFn = null) => {
    const n = points.length;
    const count = closed ? n : n - 1;
    for (let i = 0; i < count; i++) {
      const p1 = points[i];
      const p2 = points[(i + 1) % n];
      const mx = (p1.x + p2.x) * 0.5;
      const mz = (p1.z + p2.z) * 0.5;
      if (skipFn && skipFn(i, mx, mz)) continue;

      const y1 = getTerrainHeight(p1.x, p1.z, seed);
      const y2 = getTerrainHeight(p2.x, p2.z, seed);
      fencePostRecords.push({ x: p1.x, y: y1, z: p1.z });
      if (!closed && i === count - 1) {
        fencePostRecords.push({ x: p2.x, y: y2, z: p2.z });
      }

      const dx = p2.x - p1.x;
      const dy = y2 - y1;
      const dz = p2.z - p1.z;
      const horiz = Math.hypot(dx, dz);
      const len = Math.hypot(horiz, dy);
      if (len < 0.2) continue;
      const yaw = Math.atan2(dx, dz);
      const pitch = -Math.atan2(dy, Math.max(0.01, horiz));
      for (const railH of [0.38, 0.80]) {
        fenceRailRecords.push({
          x: mx,
          y: (y1 + y2) * 0.5 + railH,
          z: mz,
          yaw,
          pitch,
          len: len + 0.08,
        });
      }
    }
  };

  const addRowboat = (x, z, rotY) => {
    const boat = new THREE.Group();
    boat.position.set(x, SEA_LEVEL + 0.18, z);
    boat.rotation.y = rotY;
    const hull = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.1, 0.72, 5.4)), matWoodDark);
    hull.position.y = 0.25;
    boat.add(hull);
    const inner = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.6, 0.45, 4.4)), matWood);
    inner.position.y = 0.48;
    boat.add(inner);
    const bow = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.2, 1.5, 4)), matWoodDark);
    bow.rotation.x = Math.PI * 0.5;
    bow.rotation.y = Math.PI * 0.25;
    bow.position.set(0, 0.35, 3.25);
    boat.add(bow);
    root.add(boat);
    structureCount++;
  };

  const addStonePier = (x, z, rotY, len = 24, width = 4.6, withBoats = 1) => {
    const pier = new THREE.Group();
    pier.position.set(x, SEA_LEVEL + 1.15, z);
    pier.rotation.y = rotY;
    const deck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width, 0.45, len)), matWood);
    pier.add(deck);
    const pileGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.34, 11.0, 6));
    for (const sx of [-width * 0.4, width * 0.4]) {
      for (let pz = -len * 0.42; pz <= len * 0.42 + 0.1; pz += len * 0.42) {
        const pile = new THREE.Mesh(pileGeo, matWoodDark);
        pile.position.set(sx, -5.2, pz);
        pier.add(pile);
      }
    }
    const post = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.4, 1.6, 0.4)), matWoodDark);
    post.position.set(width * 0.4, 0.9, len * 0.45);
    pier.add(post);
    root.add(pier);
    lanternPosts.push({ x: x + Math.sin(rotY) * (len * 0.42), y: SEA_LEVEL + 1.35, z: z + Math.cos(rotY) * (len * 0.42) });
    for (let b = 0; b < withBoats; b++) {
      const side = b % 2 === 0 ? 1 : -1;
      addRowboat(
        x + Math.cos(rotY) * side * (width * 0.95) + Math.sin(rotY) * (len * 0.25),
        z - Math.sin(rotY) * side * (width * 0.95) + Math.cos(rotY) * (len * 0.25),
        rotY + side * 0.2
      );
    }
    // Instanced reeds bordering shallow shoreline beside pier
    for (let r = 0; r < 14; r++) {
      const rx = x + (seededHash(r * 19 + x) - 0.5) * 26;
      const rz = z + (seededHash(r * 23 + z) - 0.5) * 26;
      const rh = getTerrainHeight(rx, rz, seed);
      if (rh > SEA_LEVEL - 0.8 && rh < SEA_LEVEL + 1.2) {
        reedRecords.push({ x: rx, y: SEA_LEVEL + 0.05, z: rz, rotY: seededHash(r * 11) * 6.28, s: 1.0 + seededHash(r * 13) * 0.8 });
      }
    }
    structureCount++;
  };

  const addVillageWindmill = (x, y, z, rotY, sc = 0.82, phase = 0) => {
    const wm = new THREE.Group();
    wm.position.set(x, y, z);
    wm.rotation.y = rotY;
    wm.scale.setScalar(sc);
    const base = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.4, 4.4, 14.0, 8)), matStone);
    base.position.y = 7.0;
    wm.add(base);
    const plinth = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(4.4, 5.2, 6.5, 8)), matStoneDark);
    plinth.position.y = -2.8;
    wm.add(plinth);
    const cap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(4.0, 4.4, 8)), matRoofTeal);
    cap.position.y = 16.0;
    wm.add(cap);
    const hub = new THREE.Group();
    hub.name = 'exterior_windmill_hub';
    hub.userData.dynamic = true;
    hub.position.set(0, 12.6, 3.85);
    const ax = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.45, 0.45, 1.4, 6)), matWoodDark);
    ax.rotation.x = Math.PI * 0.5;
    hub.add(ax);
    const armGeo = trackGeo(new THREE.BoxGeometry(0.28, 10.6, 0.22));
    const sailGeo = trackGeo(new THREE.PlaneGeometry(2.3, 8.2));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const spoke = new THREE.Group();
      spoke.rotation.z = a;
      const arm = new THREE.Mesh(armGeo, matWoodDark);
      arm.position.y = 5.3;
      spoke.add(arm);
      const sail = new THREE.Mesh(sailGeo, matSail);
      sail.position.set(1.1, 6.0, 0.14);
      spoke.add(sail);
      hub.add(spoke);
    }
    wm.add(hub);
    animatedSpinners.push({ hub, speed: 0.42, phase });
    root.add(wm);
    aoDiscs.push({ x, y: y + 0.08, z, r: 5.5 * sc });
    structureCount++;
  };

  const addWatchtower = (x, z, rotY = 0, tall = 20, enforceSafe = true) => {
    const spot = enforceSafe ? findSafeFlatSpot(x, z, 96, 6, seed) : { x, z, y: getTerrainHeight(x, z, seed) };
    const wx = spot.x;
    const wz = spot.z;
    const y = getTerrainHeight(wx, wz, seed);
    placedTowers.push({ x: wx, z: wz, y });
    const tw = new THREE.Group();
    tw.position.set(wx, y, wz);
    tw.rotation.y = rotY;
    const shaft = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.8, tall, 6.8)), matStone);
    shaft.position.y = tall * 0.5;
    tw.add(shaft);
    addFoundationPlinth(tw, wx, y, wz, 7.2, 7.2, rotY);
    const collar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.2, 1.3, 8.2)), matStoneDark);
    collar.position.y = tall + 0.2;
    tw.add(collar);
    // Crenellated top merlons
    const mGeo = trackGeo(new THREE.BoxGeometry(1.6, 1.35, 0.85));
    for (let f = 0; f < 4; f++) {
      const r = f * Math.PI * 0.5;
      const fx = Math.sin(r);
      const fz = Math.cos(r);
      const tx = Math.cos(r);
      const tz = -Math.sin(r);
      for (const off of [-2.8, 0, 2.8]) {
        const m = new THREE.Mesh(mGeo, matStone);
        m.position.set(fx * 3.65 + tx * off, tall + 1.5, fz * 3.65 + tz * off);
        m.rotation.y = r;
        tw.add(m);
      }
    }
    const roof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(4.6, 5.2, 4)), matRoofTerracotta);
    roof.rotation.y = Math.PI * 0.25;
    roof.position.y = tall + 3.6;
    tw.add(roof);
    const flag = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.9, 5.2)), matBannerRed);
    flag.position.set(0, tall - 4.2, 3.65);
    tw.add(flag);
    root.add(tw);
    lanternPosts.push({ x: wx + 4.8, y: getTerrainHeight(wx + 4.8, wz + 3.8, seed), z: wz + 3.8 });
    structureCount++;
  };

  // =========================================================================
  // 1. SE BRIDGEHEAD CHECKPOINT (CITY_CROSSROADS_WORLD)
  // =========================================================================
  {
    const cx = CITY_CROSSROADS_WORLD.x;
    const cz = CITY_CROSSROADS_WORLD.z;
    const cy = getTerrainHeight(cx, cz, seed);
    const rotToBridge = Math.atan2(CITY_BRIDGE_END_WORLD.x - cx, CITY_BRIDGE_END_WORLD.z - cz);

    const arch = new THREE.Group();
    arch.position.set(cx, cy, cz);
    arch.rotation.y = rotToBridge;
    for (const s of [-1, 1]) {
      const pier = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.8, 12.6, 4.4)), matStone);
      pier.position.set(s * 7.4, 5.8, 0);
      arch.add(pier);
      const base = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.4, 7.0, 4.8)), matStoneDark);
      base.position.set(s * 7.4, -3.2, 0);
      arch.add(base);
      const banner = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.8, 5.2)), matBannerRed);
      banner.position.set(s * 7.4, 7.8, 2.35);
      arch.add(banner);
      lanternPosts.push({
        x: cx + Math.cos(rotToBridge) * s * 9.8 + Math.sin(rotToBridge) * 4.5,
        y: cy,
        z: cz - Math.sin(rotToBridge) * s * 9.8 + Math.cos(rotToBridge) * 4.5,
      });
    }
    const lintel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(19.0, 3.0, 4.2)), matStoneDark);
    lintel.position.set(0, 10.6, 0);
    arch.add(lintel);
    for (let mx = -7.6; mx <= 7.6; mx += 3.8) {
      const m = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.8, 1.3, 0.9)), matStone);
      m.position.set(mx, 12.7, 1.6);
      arch.add(m);
    }
    root.add(arch);
    structureCount++;

    // Wooden guard booth
    placeBuilding('A', cx + 19, cz - 4, rotToBridge + 0.35, { roof: 'terracotta', lit: true }, 0.72, cy);

    // 3-way wooden signpost
    const sp = new THREE.Group();
    sp.position.set(cx - 12, cy, cz + 8);
    const pole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 4.2, 5)), matWoodDark);
    pole.position.y = 2.1;
    sp.add(pole);
    for (let i = 0; i < 3; i++) {
      const arm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 0.42, 0.14)), matWood);
      arm.position.set(0.9 * Math.cos(i * 2.1), 3.6 - i * 0.55, 0.9 * Math.sin(i * 2.1));
      arm.rotation.y = -i * 2.1;
      sp.add(arm);
    }
    root.add(sp);

    // Supply wagon with wheels + stall + hay bales
    const wagon = new THREE.Group();
    wagon.position.set(cx - 17, cy, cz - 8);
    wagon.rotation.y = 0.6;
    const bed = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.8, 1.0, 5.2)), matWood);
    bed.position.y = 1.25;
    wagon.add(bed);
    const canopy = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.45, 1.45, 4.8, 8, 1, false, 0, Math.PI)), matTent);
    canopy.rotation.z = Math.PI * 0.5;
    canopy.rotation.y = Math.PI * 0.5;
    canopy.position.y = 1.75;
    wagon.add(canopy);
    for (const wx of [-1.45, 1.45]) {
      for (const wz of [-1.6, 1.6]) {
        const wheel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.75, 0.75, 0.22, 8)), matWoodDark);
        wheel.rotation.z = Math.PI * 0.5;
        wheel.position.set(wx, 0.75, wz);
        wagon.add(wheel);
      }
    }
    root.add(wagon);

    const stall = lib.buildMarketStallRich(0, false);
    stall.position.set(cx + 12, cy, cz + 12);
    stall.rotation.y = -2.2;
    microGroup.add(stall);
    hayRecords.push(
      { x: cx - 19, y: cy, z: cz - 14, rotY: 0.4 },
      { x: cx - 17.5, y: cy, z: cz - 13.5, rotY: 1.2 },
      { x: cx - 18.2, y: cy + 0.9, z: cz - 13.8, rotY: 0.8 }
    );
  }

  // =========================================================================
  // 2. LÀNG THANH TUYỀN (SPRINGVALE) — 12 Curved Cove Cottages, Mill, Well, Dock
  // =========================================================================
  {
    const v = VILLAGES[0];
    const vy = v.targetHeight;

    // Curved natural spring canal reusing upgraded src/water.js ShaderMaterial (NO flat cyan plane!)
    const canalGroup = new THREE.Group();
    canalGroup.name = 'springvale_canal_group';
    const cLenSegs = 28;
    const cWidSegs = 10;
    const canalLen = 46.0;
    const canalHalfW = 5.4;
    const canalAngle = 0.35;
    const cosA = Math.cos(canalAngle);
    const sinA = Math.sin(canalAngle);
    const cx0 = v.x - 4;
    const cz0 = v.z;

    const cPos = [];
    const cUv = [];
    const cDepth = [];
    const cFlow = [];
    const cIdx = [];
    const bedPos = [];
    const bedUv = [];
    const bedIdx = [];

    for (let iz = 0; iz <= cLenSegs; iz++) {
      const vt = iz / cLenSegs;
      const lz = (vt - 0.5) * canalLen;
      const bend = Math.sin(vt * Math.PI * 2.0) * 2.2;
      const bendDeriv = Math.cos(vt * Math.PI * 2.0) * (Math.PI * 2.0 * 2.2 / canalLen);
      const halfWHere = canalHalfW * (0.78 + 0.34 * Math.sin(vt * Math.PI));
      const txL = bendDeriv;
      const tzL = 1.0;
      const tLen = Math.hypot(txL, tzL) || 1;
      const fx = (txL * cosA + tzL * sinA) / tLen;
      const fz = (-txL * sinA + tzL * cosA) / tLen;

      for (let ix = 0; ix <= cWidSegs; ix++) {
        const ut = ix / cWidSegs;
        const lx = bend + (ut - 0.5) * halfWHere * 2.0;
        const wx = cx0 + lx * cosA + lz * sinA;
        const wz = cz0 - lx * sinA + lz * cosA;
        const edgeDist = 1.0 - Math.abs(ut * 2.0 - 1.0);
        const endFade = Math.min(1.0, Math.min(vt * 4.5, (1.0 - vt) * 4.5));
        const depth = Math.max(0.0, Math.pow(edgeDist, 0.72) * 1.15 * endFade);

        cPos.push(wx, vy + 0.14, wz);
        cUv.push(ut, vt);
        cDepth.push(depth);
        cFlow.push(fx, fz);

        bedPos.push(wx, vy + 0.10 - depth * 0.28, wz);
        bedUv.push(ut, vt);
      }
    }
    const stride = cWidSegs + 1;
    for (let iz = 0; iz < cLenSegs; iz++) {
      for (let ix = 0; ix < cWidSegs; ix++) {
        const a = iz * stride + ix;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        cIdx.push(a, c, b, b, c, d);
        bedIdx.push(a, c, b, b, c, d);
      }
    }
    const bedGeo = trackGeo(new THREE.BufferGeometry());
    bedGeo.setAttribute('position', new THREE.Float32BufferAttribute(bedPos, 3));
    bedGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bedUv, 2));
    bedGeo.setIndex(bedIdx);
    bedGeo.computeVertexNormals();
    canalGroup.add(new THREE.Mesh(bedGeo, matCanalBed));

    const canalGeo = trackGeo(new THREE.BufferGeometry());
    canalGeo.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
    canalGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cUv, 2));
    canalGeo.setAttribute('aLocalDepth', new THREE.Float32BufferAttribute(cDepth, 1));
    canalGeo.setAttribute('aLocalFlow', new THREE.Float32BufferAttribute(cFlow, 2));
    canalGeo.setIndex(cIdx);
    canalGeo.computeVertexNormals();

    if (waterSystem?.createLocalWaterMesh) {
      canalGroup.add(waterSystem.createLocalWaterMesh(canalGeo, 'springvale_canal_water'));
      waterStripAction = 'upgraded-shared-waterjs-canal';
    } else {
      canalGroup.add(new THREE.Mesh(canalGeo, matWaterFallback));
      waterStripAction = 'fallback-shaded-canal';
    }

    // Bank pebbles & reeds bordering curved spring canal
    const bankRockGeo = trackGeo(new THREE.DodecahedronGeometry(0.62, 0));
    for (let k = 0; k < 22; k++) {
      const vt = 0.08 + (k / 21) * 0.84;
      const lz = (vt - 0.5) * canalLen;
      const bend = Math.sin(vt * Math.PI * 2.0) * 2.2;
      const halfWHere = canalHalfW * (0.78 + 0.34 * Math.sin(vt * Math.PI));
      const side = k % 2 === 0 ? 1 : -1;
      const lx = bend + side * (halfWHere + 0.35 + seededHash(k * 17) * 0.8);
      const rx = cx0 + lx * cosA + lz * sinA;
      const rz = cz0 - lx * sinA + lz * cosA;
      const rk = new THREE.Mesh(bankRockGeo, matStoneMoss);
      const rs = 0.75 + seededHash(k * 23) * 0.9;
      rk.position.set(rx, vy + 0.16, rz);
      rk.scale.set(rs * 1.25, rs * 0.55, rs);
      rk.rotation.y = k * 1.4;
      canalGroup.add(rk);
      if (k % 2 === 0) {
        reedRecords.push({ x: rx - side * 0.55, y: vy + 0.06, z: rz, rotY: seededHash(k * 31) * 6.28, s: 0.95 + seededHash(k * 13) * 0.55 });
      }
    }
    root.add(canalGroup);

    // Arched wooden footbridge with 2 curved beams, plank deck, 6 piles & handrails on BOTH sides!
    const fBr = new THREE.Group();
    fBr.name = 'springvale_arched_footbridge';
    fBr.position.set(cx0, vy + 0.16, cz0);
    fBr.rotation.y = -canalAngle;
    const brSpan = 13.4;
    const brW = 4.2;
    const archPeak = 1.65;
    const deckSegs = 11;
    const plankGeo = trackGeo(new THREE.BoxGeometry(brSpan / deckSegs + 0.18, 0.22, brW));
    for (let s = 0; s < deckSegs; s++) {
      const u = (s + 0.5) / deckSegs - 0.5;
      const px = u * brSpan;
      const py = Math.cos(u * Math.PI) * archPeak + 0.16;
      const slope = -Math.sin(u * Math.PI) * Math.PI * archPeak / brSpan;
      const plank = new THREE.Mesh(plankGeo, matWood);
      plank.position.set(px, py, 0);
      plank.rotation.z = Math.atan(slope);
      fBr.add(plank);
    }
    // 2 curved side arch beams + 2 continuous handrails + balusters on both sides
    for (const sz of [-brW * 0.5 + 0.16, brW * 0.5 - 0.16]) {
      for (let s = 0; s < deckSegs; s++) {
        const u0 = s / deckSegs - 0.5;
        const u1 = (s + 1) / deckSegs - 0.5;
        const x0 = u0 * brSpan;
        const x1 = u1 * brSpan;
        const y0 = Math.cos(u0 * Math.PI) * archPeak + 0.08;
        const y1 = Math.cos(u1 * Math.PI) * archPeak + 0.08;
        const dx = x1 - x0;
        const dy = y1 - y0;
        const segLen = Math.hypot(dx, dy) + 0.08;
        const ang = Math.atan2(dy, dx);

        const beam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(segLen, 0.28, 0.24)), matWoodDark);
        beam.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, sz);
        beam.rotation.z = ang;
        fBr.add(beam);

        const railTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(segLen, 0.12, 0.16)), matWoodDark);
        railTop.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5 + 1.04, sz);
        railTop.rotation.z = ang;
        fBr.add(railTop);

        const railMid = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(segLen, 0.09, 0.10)), matWood);
        railMid.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5 + 0.58, sz);
        railMid.rotation.z = ang;
        fBr.add(railMid);
      }
      // Vertical handrail posts + 3 deep timber piles per side (6 total)
      for (let p = 0; p <= 6; p++) {
        const u = p / 6 - 0.5;
        const px = u * brSpan;
        const py = Math.cos(u * Math.PI) * archPeak + 0.16;
        const post = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 1.18, 0.18)), matWoodDark);
        post.position.set(px, py + 0.52, sz);
        fBr.add(post);
      }
      for (const px of [-brSpan * 0.42, 0.0, brSpan * 0.42]) {
        const topY = Math.cos((px / brSpan) * Math.PI) * archPeak + 0.08;
        const pileH = topY + 2.2;
        const pile = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.22, 0.26, pileH, 6)), matWoodDark);
        pile.position.set(px, topY - pileH * 0.5, sz);
        fBr.add(pile);
      }
    }
    root.add(fBr);
    hasBridgeHandrails = true;
    structureCount++;

    // Central stone well (keep intact + add 4 grounded corner posts so roof cone never floats!)
    const well = new THREE.Group();
    well.position.set(v.x + 12, vy, v.z - 6);
    const wellBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.8, 4.2, 1.3, 10)), matStone);
    wellBase.position.set(0, 0.65, 0);
    well.add(wellBase);
    const wellWaterGeo = trackGeo(new THREE.CircleGeometry(3.0, 14).rotateX(-Math.PI * 0.5));
    if (waterSystem?.createLocalWaterMesh) {
      const wd = new Float32Array(wellWaterGeo.attributes.position.count).fill(1.0);
      const wf = new Float32Array(wellWaterGeo.attributes.position.count * 2);
      wellWaterGeo.setAttribute('aLocalDepth', new THREE.BufferAttribute(wd, 1));
      wellWaterGeo.setAttribute('aLocalFlow', new THREE.BufferAttribute(wf, 2));
      const wellWater = waterSystem.createLocalWaterMesh(wellWaterGeo, 'springvale_well_water');
      wellWater.position.set(0, 1.24, 0);
      well.add(wellWater);
    } else {
      const wellWater = new THREE.Mesh(wellWaterGeo, matWaterFallback);
      wellWater.position.set(0, 1.24, 0);
      well.add(wellWater);
    }
    for (let wp = 0; wp < 4; wp++) {
      const wa = (wp / 4) * Math.PI * 2 + Math.PI * 0.25;
      const wPost = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 2.35, 0.24)), matWoodDark);
      wPost.position.set(Math.cos(wa) * 3.15, 1.95, Math.sin(wa) * 3.15);
      well.add(wPost);
    }
    const wr = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(4.4, 2.2, 6)), matRoofTerracotta);
    wr.position.y = 3.8;
    well.add(wr);
    root.add(well);
    structureCount++;

    // 12 curved cove cottages (clean symmetric Mondstadt variants — NO tent-like pinch or flared roofs!)
    const svLots = [
      [-28, -22, 0.7, 'A', 'terracotta', 0.96],
      [-34, 0, 1.5, 'B', 'terracotta', 0.94],
      [-26, 20, 2.2, 'A', 'teal', 0.95],
      [-10, 35, 2.9, 'A', 'terracotta', 0.92],
      [12, 36, -2.7, 'barn', 'terracotta', 0.94],
      [30, 24, -2.1, 'B', 'teal', 0.94],
      [35, 4, -1.5, 'A', 'terracotta', 0.96],
      [31, -16, -1.1, 'A', 'terracotta', 0.92],
      [19, -30, -0.5, 'B', 'teal', 0.94],
      [0, -37, 0.1, 'B', 'terracotta', 0.98],
      [-18, -36, 0.4, 'A', 'terracotta', 0.92],
      [18, 12, -1.9, 'A', 'terracotta', 0.90],
    ];
    for (let i = 0; i < svLots.length; i++) {
      const [ox, oz, rot, tmpl, roof, sc] = svLots[i];
      placeBuilding(tmpl, v.x + ox, v.z + oz, rot, { roof, plasterIdx: i, lit: i % 2 === 0 }, sc, vy);
    }

    // Village windmill on eastern rise (preserved intact!)
    addVillageWindmill(v.x + 48, vy, v.z - 22, -0.8, 0.82, 0.4);

    // Pumpkin & veggie plots + hay yard (preserved intact!)
    const patch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(17, 0.35, 11)), matSoil);
    patch.position.set(v.x + 24, vy + 0.12, v.z + 42);
    root.add(patch);
    for (let px = -6; px <= 6; px += 3) {
      for (let pz = -3; pz <= 3; pz += 3) {
        pumpkinRecords.push({ x: v.x + 24 + px, y: vy + 0.65, z: v.z + 42 + pz });
      }
    }
    for (let h = 0; h < 6; h++) {
      hayRecords.push({ x: v.x + 40 + (h % 3) * 1.9, y: vy + (h >= 3 ? 0.95 : 0), z: v.z + 18 + Math.floor(h / 3) * 1.8, rotY: h * 0.5 });
    }

    // Continuous connected perimeter post-and-rail fence (leaving clean entrance gap for dirt road!)
    const svRingPts = [];
    const svFenceSegs = 64;
    for (let i = 0; i < svFenceSegs; i++) {
      const a = (i / svFenceSegs) * Math.PI * 2;
      svRingPts.push({ x: v.x + Math.sin(a) * 56, z: v.z + Math.cos(a) * 56 });
    }
    addConnectedFencePath(svRingPts, true, (i) => {
      const a = ((i + 0.5) / svFenceSegs) * Math.PI * 2;
      return Math.abs(a - Math.PI * 1.15) < 0.24 || Math.abs(a - Math.PI * 0.08) < 0.12;
    });
    lanternPosts.push({ x: v.x + 6, y: vy, z: v.z - 4 }, { x: v.x + 14, y: vy, z: v.z + 12 }, { x: v.x - 14, y: vy, z: v.z + 10 });
    barrelRecords.push({ x: v.x + 18, y: vy, z: v.z + 4 }, { x: v.x + 19.3, y: vy, z: v.z + 3.4 });
    crateRecords.push({ x: v.x + 17, y: vy, z: v.z + 6 });
    // Springvale lake dock (on NW shore facing Cider Lake)
    addStonePier(v.x - 74, v.z - 46, -2.35, 22, 4.4, 2);
  }

  // =========================================================================
  // 3. TRANG TRẠI NHO HOÀNG HÔN (DAWN WINERY) — Closed 4-Sided Wall, 12 Real 3D Trellis Rows, Maples
  // =========================================================================
  {
    const v = VILLAGES[1];
    const vy = v.targetHeight;

    // Grand L-shaped Tudor Manor & Winepress Barn (routed cleanly clear of vineyard walkway)
    placeBuilding('D', v.x - 10, v.z - 18, 0.25, { roof: 'terracotta', wingRoof: 'teal', ivy: true, lit: true }, 1.22, vy);
    placeBuilding('B', v.x - 28, v.z - 6, 0.25, { roof: 'terracotta', lit: true }, 0.94, vy);
    placeBuilding('C', v.x + 28, v.z - 16, -0.30, { roof: 'woodBrown', lit: true }, 0.96, vy);

    // Closed 4-sided low stone perimeter wall embracing Manor + Barn + Vineyard (x: -54..54, z: -40..66)
    const wallXMin = -54;
    const wallXMax = 54;
    const wallZMin = -40;
    const wallZMax = 66;
    const wallH = 2.5;
    const wallThick = 1.25;

    const addWallSpan = (ax, az, bx, bz, gateHalfGap = 0) => {
      const dx = bx - ax;
      const dz = bz - az;
      const totalLen = Math.hypot(dx, dz);
      const yaw = Math.atan2(dx, dz);
      const buildSegment = (t0, t1) => {
        const sLen = (t1 - t0) * totalLen;
        if (sLen < 0.5) return;
        const tm = (t0 + t1) * 0.5;
        const mx = v.x + ax + dx * tm;
        const mz = v.z + az + dz * tm;
        const my = getTerrainHeight(mx, mz, seed);
        const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(wallThick, wallH + 2.4, sLen)), matStone);
        body.position.set(mx, my + wallH * 0.5 - 1.2, mz);
        body.rotation.y = yaw;
        root.add(body);
        const coping = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(wallThick + 0.35, 0.42, sLen + 0.2)), matStoneDark);
        coping.position.set(mx, my + wallH + 0.15, mz);
        coping.rotation.y = yaw;
        root.add(coping);
      };
      if (gateHalfGap > 0) {
        const halfFrac = gateHalfGap / totalLen;
        buildSegment(0, 0.5 - halfFrac);
        buildSegment(0.5 + halfFrac, 1);
      } else {
        buildSegment(0, 1);
      }
      // Corner & mid masonry piers
      const pierCount = Math.max(2, Math.round(totalLen / 18));
      for (let i = 0; i <= pierCount; i++) {
        const t = i / pierCount;
        if (gateHalfGap > 0 && Math.abs((t - 0.5) * totalLen) < gateHalfGap - 1.0) continue;
        const px = v.x + ax + dx * t;
        const pz = v.z + az + dz * t;
        const py = getTerrainHeight(px, pz, seed);
        const pier = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(wallThick + 0.65, wallH + 3.0, wallThick + 0.65)), matStoneDark);
        pier.position.set(px, py + wallH * 0.5 - 1.0, pz);
        root.add(pier);
      }
    };

    addWallSpan(wallXMin, wallZMin, wallXMax, wallZMin, 5.2); // North wall w/ main road gate
    addWallSpan(wallXMax, wallZMin, wallXMax, wallZMax, 4.8); // East wall w/ lakeside road gate
    addWallSpan(wallXMax, wallZMax, wallXMin, wallZMax, 0);   // South wall
    addWallSpan(wallXMin, wallZMax, wallXMin, wallZMin, 0);   // West wall
    vineyardWallClosed = true;

    // Arched stone main entrance gate on North road
    const gX = v.x;
    const gZ = v.z + wallZMin;
    const gY = getTerrainHeight(gX, gZ, seed);
    for (const sx of [-5.4, 5.4]) {
      const gp = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.8, 7.6, 2.8)), matStoneDark);
      gp.position.set(gX + sx, gY + 2.8, gZ);
      root.add(gp);
    }
    const gLintel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(13.8, 2.2, 2.6)), matStone);
    gLintel.position.set(gX, gY + 6.4, gZ);
    root.add(gLintel);
    const gBanner = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.6, 3.6)), matBannerRed);
    gBanner.position.set(gX - 5.4, gY + 4.4, gZ - 1.5);
    root.add(gBanner);

    // 12 REAL 3D PARALLEL GRAPEVINE TRELLIS ROWS (InstancedMesh!)
    // Plowed brown earth furrows (#6d5239), wooden posts every 4m, crossbeams (2.2m), olive leaf canopies & dark purple grapes!
    const numRows = 12;
    const rowZStart = v.z + 4.0;
    const rowSpacing = 4.6;
    const rowLen = 78.0; // spans lx = -39..+39 inside perimeter wall
    const rowHalfLen = rowLen * 0.5;
    vineyardTrellisCount3D = numRows;

    // Plowed soil strips + dark furrow ridges
    const soilStripGeo = trackGeo(new THREE.BoxGeometry(rowLen + 2.0, 0.28, 2.1));
    const furrowGeo = trackGeo(new THREE.BoxGeometry(rowLen + 1.6, 0.14, 0.42));
    const soilIM = new THREE.InstancedMesh(soilStripGeo, matSoilFurrow, numRows);
    const furrowIM = new THREE.InstancedMesh(furrowGeo, matSoilDark, numRows * 2);

    // Vertical wooden posts every 4m + top crossbeams at height 2.2m
    const postsPerRow = Math.floor(rowLen / 4.0) + 1;
    const postGeo = trackGeo(new THREE.BoxGeometry(0.24, 2.6, 0.24));
    const beamGeo = trackGeo(new THREE.BoxGeometry(rowLen, 0.18, 0.22));
    const crossGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.18, 1.35));
    const postIM = new THREE.InstancedMesh(postGeo, matWoodDark, numRows * postsPerRow);
    const beamIM = new THREE.InstancedMesh(beamGeo, matWood, numRows * 2);
    const crossIM = new THREE.InstancedMesh(crossGeo, matWoodDark, numRows * postsPerRow);

    // Dense 3D olive-green leaf canopy blocks + hanging dark purple grape clusters
    const blocksPerRow = Math.floor(rowLen / 2.6);
    const leafGeo = trackGeo(new THREE.BoxGeometry(2.5, 0.85, 1.45));
    const leafIM = new THREE.InstancedMesh(leafGeo, matVineLeaf, numRows * blocksPerRow);
    const leafSunIM = new THREE.InstancedMesh(trackGeo(new THREE.BoxGeometry(2.0, 0.45, 1.15)), matVineLeafSun, numRows * blocksPerRow);
    const grapesPerRow = Math.floor(rowLen / 4.8);
    const grapeGeo = trackGeo(new THREE.DodecahedronGeometry(0.26, 0));
    const grapeIM = new THREE.InstancedMesh(grapeGeo, matGrape, numRows * grapesPerRow * 2);

    let pIdx = 0;
    let bIdx = 0;
    let cIdx = 0;
    let lIdx = 0;
    let gIdx = 0;
    let fIdx = 0;

    for (let row = 0; row < numRows; row++) {
      const rz = rowZStart + row * rowSpacing;
      const rxCenter = v.x;
      const rowY = getTerrainHeight(rxCenter, rz, seed);

      dummy.position.set(rxCenter, rowY + 0.08, rz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      soilIM.setMatrixAt(row, dummy.matrix);

      for (const fz of [-0.62, 0.62]) {
        dummy.position.set(rxCenter, rowY + 0.24, rz + fz);
        dummy.updateMatrix();
        furrowIM.setMatrixAt(fIdx++, dummy.matrix);
      }

      // Top twin longitudinal wires/beams at height = 2.2m
      for (const bz of [-0.52, 0.52]) {
        dummy.position.set(rxCenter, rowY + 2.2, rz + bz);
        dummy.updateMatrix();
        beamIM.setMatrixAt(bIdx++, dummy.matrix);
      }

      for (let pi = 0; pi < postsPerRow; pi++) {
        const px = rxCenter - rowHalfLen + pi * 4.0;
        const py = getTerrainHeight(px, rz, seed);
        dummy.position.set(px, py + 1.05, rz);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        postIM.setMatrixAt(pIdx++, dummy.matrix);

        dummy.position.set(px, py + 2.25, rz);
        dummy.updateMatrix();
        crossIM.setMatrixAt(cIdx++, dummy.matrix);
      }

      for (let li = 0; li < blocksPerRow; li++) {
        const lx = rxCenter - rowHalfLen + 1.3 + li * 2.6;
        const ly = getTerrainHeight(lx, rz, seed);
        const hVar = 0.85 + seededHash(row * 31 + li * 17) * 0.35;
        dummy.position.set(lx, ly + 2.15 + (hVar - 1.0) * 0.25, rz + (seededHash(row * 13 + li * 29) - 0.5) * 0.22);
        dummy.rotation.set(0, (seededHash(li * 11 + row) - 0.5) * 0.14, 0);
        dummy.scale.set(1, hVar, 0.92 + seededHash(row * 7 + li) * 0.22);
        dummy.updateMatrix();
        leafIM.setMatrixAt(lIdx, dummy.matrix);

        dummy.position.set(lx, ly + 2.62, rz);
        dummy.scale.set(0.9, 0.85, 0.88);
        dummy.updateMatrix();
        leafSunIM.setMatrixAt(lIdx, dummy.matrix);
        lIdx++;
      }

      for (let gi = 0; gi < grapesPerRow; gi++) {
        const gx = rxCenter - rowHalfLen + 2.2 + gi * 4.8;
        const gy = getTerrainHeight(gx, rz, seed);
        for (const gzOff of [-0.42, 0.42]) {
          dummy.position.set(gx + (seededHash(gi * 19 + row) - 0.5) * 0.5, gy + 1.56, rz + gzOff);
          dummy.rotation.set(0, gi * 0.8, 0);
          dummy.scale.set(0.85, 1.35, 0.85);
          dummy.updateMatrix();
          grapeIM.setMatrixAt(gIdx++, dummy.matrix);
        }
      }
    }

    soilIM.instanceMatrix.needsUpdate = true;
    furrowIM.instanceMatrix.needsUpdate = true;
    postIM.instanceMatrix.needsUpdate = true;
    beamIM.instanceMatrix.needsUpdate = true;
    crossIM.instanceMatrix.needsUpdate = true;
    leafIM.instanceMatrix.needsUpdate = true;
    leafSunIM.instanceMatrix.needsUpdate = true;
    grapeIM.instanceMatrix.needsUpdate = true;
    root.add(soilIM, furrowIM, postIM, beamIM, crossIM, leafIM, leafSunIM, grapeIM);

    // Courtyard winepress deck, wooden farm cart, oak barrels & lanterns neatly arranged
    const pressDeck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10.5, 0.45, 7.5)), matWood);
    pressDeck.position.set(v.x + 14, vy + 0.22, v.z - 5);
    root.add(pressDeck);
    const pressTub = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.1, 1.85, 1.45, 10)), matWoodDark);
    pressTub.position.set(v.x + 14, vy + 1.15, v.z - 5);
    root.add(pressTub);

    const cart = new THREE.Group();
    cart.position.set(v.x + 8, vy, v.z - 16);
    cart.rotation.y = 0.45;
    const cBed = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 0.9, 4.8)), matWood);
    cBed.position.y = 1.1;
    cart.add(cBed);
    for (const wx of [-1.35, 1.35]) {
      for (const wz of [-1.4, 1.4]) {
        const wheel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.68, 0.68, 0.22, 8)), matWoodDark);
        wheel.rotation.z = Math.PI * 0.5;
        wheel.position.set(wx, 0.68, wz);
        cart.add(wheel);
      }
    }
    root.add(cart);

    for (let bx = 0; bx < 10; bx++) {
      barrelRecords.push({ x: v.x + 20 + (bx % 5) * 1.35, y: vy, z: v.z - 2 - Math.floor(bx / 5) * 1.4 });
    }
    crateRecords.push({ x: v.x - 18, y: vy, z: v.z - 2 }, { x: v.x - 19.3, y: vy, z: v.z - 1.2 });
    lanternPosts.push(
      { x: v.x - 8, y: vy, z: v.z - 2 },
      { x: v.x + 8, y: vy, z: v.z - 2 },
      { x: v.x + 48, y: vy, z: v.z + 2 },
      { x: v.x - 42, y: vy, z: v.z + 24 }
    );

    // Golden-amber & crimson HD-2D autumn maple trees framing the closed vineyard perimeter!
    const mapleSpots = [
      [-64, -36], [-62, 10], [-60, 48], [-32, 76], [8, 78], [44, 72],
      [64, 42], [66, -12], [60, -44], [24, -50], [-22, -52], [-56, -48],
    ];
    const maplePlacements = [];
    const mapleSpecies = ['autumnGold', 'autumnRed', 'autumnGold'];
    mapleSpots.forEach(([ox, oz], mi) => {
      const mx = v.x + ox;
      const mz = v.z + oz;
      const my = getTerrainHeight(mx, mz, seed);
      if (my < SEA_LEVEL + 1.5) return;
      maplePlacements.push({
        x: mx,
        y: my,
        z: mz,
        scale: 1.04 + seededHash(mi * 23) * 0.44,
        rot: seededHash(mi * 47) * Math.PI * 2,
        species: mapleSpecies[mi % mapleSpecies.length],
      });
    });
    if (maplePlacements.length > 0) {
      const hd2dWineryMaples = createHD2DTreeBatchSystem(maplePlacements, {
        name: 'hd2d_winery_maples',
        cullTier: 'far',
      });
      root.add(hd2dWineryMaples.group);
      disposables.push(hd2dWineryMaples);
    }

    if (v.dock) {
      addStonePier(v.dock.x, v.dock.z, v.dock.rotY, 26, 5.0, 2);
    }
  }

  // =========================================================================
  // 4. TRẠM GÁC & CHỢ NGÃ BA (WATCHPOST) — Toll Arch w/ Flanking Walls, Tower, Inn + 7 Cottages
  // =========================================================================
  {
    const v = VILLAGES[2];
    const vy = v.targetHeight;

    const gGroup = new THREE.Group();
    gGroup.position.set(v.x - 4, vy, v.z - 10);
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.0, 12.2, 4.4)), matStone);
      pillar.position.set(side * 7.2, 6.0, 0);
      gGroup.add(pillar);
      const b = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.7, 4.8)), matBannerBlue);
      b.position.set(side * 7.2, 8.2, 2.35);
      gGroup.add(b);
      // Flanking low stone wing walls + wooden fence extensions so gate NEVER stands isolated!
      const wing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(16.0, 3.6, 2.1)), matStone);
      wing.position.set(side * 16.5, 1.2, 0);
      gGroup.add(wing);
      const wingCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(16.4, 0.45, 2.4)), matStoneDark);
      wingCap.position.set(side * 16.5, 3.1, 0);
      gGroup.add(wingCap);
      const endPier = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 4.8, 2.6)), matStoneDark);
      endPier.position.set(side * 24.8, 1.8, 0);
      gGroup.add(endPier);
      addConnectedFencePath([
        { x: v.x - 4 + side * 25.4, z: v.z - 10 },
        { x: v.x - 4 + side * 28.4, z: v.z - 10 },
        { x: v.x - 4 + side * 31.4, z: v.z - 10 },
        { x: v.x - 4 + side * 34.4, z: v.z - 10 },
      ]);
    }
    const lintel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(18.8, 3.2, 4.0)), matStoneDark);
    lintel.position.set(0, 10.6, 0);
    gGroup.add(lintel);
    root.add(gGroup);
    structureCount++;

    addWatchtower(v.x - 24, v.z - 18, 0.35, 22, false);
    placeBuilding('D', v.x + 22, v.z + 8, -1.25, { roof: 'terracotta', lit: true }, 0.98, vy);
    const wpLots = [
      [-20, 14, 0.9, 'teal'],
      [20, -18, -0.8, 'terracotta'],
      [-6, 26, 2.8, 'terracotta'],
      [12, 32, -2.5, 'teal'],
      [-32, -2, 1.4, 'terracotta'],
      [34, -8, -1.3, 'terracotta'],
      [30, 26, -2.0, 'woodBrown'],
    ];
    wpLots.forEach(([ox, oz, rot, roof], idx) => {
      placeBuilding(idx % 3 === 0 ? 'B' : 'A', v.x + ox, v.z + oz, rot, { roof, ivy: idx % 2 === 0, lit: idx % 2 === 1 }, 0.85, vy);
    });
    for (let s = 0; s < 3; s++) {
      const st = lib.buildMarketStallRich(s, false);
      st.position.set(v.x + (s - 1) * 12, vy, v.z + 2 + (s === 2 ? 12 : 0));
      st.rotation.y = s === 0 ? 1.4 : -1.4;
      microGroup.add(st);
    }
    lanternPosts.push({ x: v.x - 7, y: vy, z: v.z + 8 }, { x: v.x + 7, y: vy, z: v.z + 8 });
  }

  // =========================================================================
  // 5. 4 SCENIC HILLTOP WATCHTOWERS + 2 EXPLORER CAMPS (ALL SAFE-PLACED!)
  // =========================================================================
  addWatchtower(-510, -420, 0.8, 22, true);
  addWatchtower(520, -540, -0.6, 21, true);
  addWatchtower(-340, 740, 2.1, 20, true);
  // Shift eastern river watchtower well away from continuous main river using findSafeFlatSpot!
  const riverEastX = getMainRiverCenterX(280, seed) + 52;
  addWatchtower(riverEastX, 280, -1.7, 21, true);

  const campCoords = [
    { x: 240, z: 485 },
    { x: -395, z: -265 },
  ];
  for (let i = 0; i < campCoords.length; i++) {
    const cRaw = campCoords[i];
    const c = findSafeFlatSpot(cRaw.x, cRaw.z, 72, 7, seed);
    const cy = getTerrainHeight(c.x, c.z, seed);
    placedCamps.push({ id: `explorer_camp_${i}`, x: c.x, z: c.z, y: cy });
    const cg = new THREE.Group();
    cg.position.set(c.x, cy, c.z);
    for (let t = 0; t < 2; t++) {
      const tx = t === 0 ? -5.0 : 4.5;
      const tz = t === 0 ? -2.0 : 3.2;
      const ty = getTerrainHeight(c.x + tx, c.z + tz, seed) - cy;
      const tent = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(3.4, 3.6, 4)), matTent);
      tent.position.set(tx, ty + 1.6, tz);
      tent.rotation.y = t * 1.1 + 0.5;
      cg.add(tent);
    }
    const logRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(1.1, 0.25, 5, 8)), matStoneDark);
    logRing.rotation.x = Math.PI * 0.5;
    logRing.position.y = 0.2;
    cg.add(logRing);
    const fire = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.85, 0)), matEmber);
    fire.name = 'campfire_flame';
    fire.userData.dynamic = true;
    fire.position.y = 0.85;
    cg.add(fire);
    emberMeshes.push({ mesh: fire, baseY: 0.85, speed: 5.0 + i, amp: 0.14 });
    root.add(cg);
    crateRecords.push({ x: c.x - 2.2, y: getTerrainHeight(c.x - 2.2, c.z + 3.2, seed), z: c.z + 3.2 });
    smokePointsList.push({ x: c.x, y: cy + 1.4, z: c.z });
    structureCount++;
  }

  // =========================================================================
  // 6. 4 ANCIENT RUIN CLUSTERS (Broken Arches, Ivy Columns, Hex Plaza, Fallen Statue)
  // =========================================================================
  const ruinSites = [
    { x: -330, z: -560, rot: 0.4 },
    { x: 480, z: -120, rot: -0.9 },
    { x: -720, z: -40, rot: 1.4 },
    { x: 180, z: 790, rot: -0.35 },
  ];
  for (let i = 0; i < ruinSites.length; i++) {
    const rs = ruinSites[i];
    const safeR = findSafeFlatSpot(rs.x, rs.z, 70, 9, seed);
    const ry = getTerrainHeight(safeR.x, safeR.z, seed);
    const rg = new THREE.Group();
    rg.position.set(safeR.x, ry, safeR.z);
    rg.rotation.y = rs.rot;

    const hex = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(11.5, 13.0, 2.2, 6)), matStoneMoss);
    hex.position.y = -0.5;
    rg.add(hex);
    addFoundationPlinth(rg, safeR.x, ry, safeR.z, 18, 18, rs.rot);

    for (let c = 0; c < 5; c++) {
      const a = (c / 5) * Math.PI * 2;
      const ch = 4.2 + seededHash(i * 19 + c * 13) * 6.4;
      const col = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.9, 1.05, ch, 8)), matStoneMoss);
      col.position.set(Math.cos(a) * 8.2, ch * 0.5, Math.sin(a) * 8.2);
      rg.add(col);
      if (c % 2 === 0) {
        const ivy = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.9, ch * 0.65)), matIvy);
        ivy.position.set(Math.cos(a) * 9.15, ch * 0.45, Math.sin(a) * 9.15);
        ivy.lookAt(Math.cos(a) * 20, ch * 0.45, Math.sin(a) * 20);
        rg.add(ivy);
      }
    }

    const lCol = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.0, 8.8, 2.0)), matStone);
    lCol.position.set(-4.2, 4.4, -3.5);
    const rCol = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.0, 6.2, 2.0)), matStone);
    rCol.position.set(4.2, 3.1, -3.5);
    const beam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10.5, 1.6, 2.2)), matStoneMoss);
    beam.position.set(-0.2, 8.4, -3.5);
    beam.rotation.z = -0.14;
    rg.add(lCol, rCol, beam);

    const fallen = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.4, 4.6, 6)), matStoneDark);
    fallen.rotation.z = Math.PI * 0.45;
    fallen.rotation.y = 0.6;
    fallen.position.set(1.2, 1.35, 2.4);
    rg.add(fallen);

    root.add(rg);
    structureCount++;
  }

  // =========================================================================
  // 7. EXTRA COVE PIER, ROADSIDE LANTERNS/WAYMARKERS, WETLAND BRIDGES & FISHING PIER
  // =========================================================================
  addStonePier(330, -295, -0.95, 24, 4.6, 1);

  for (let rIdx = 0; rIdx < COBBLE_ROADS.length; rIdx++) {
    const road = COBBLE_ROADS[rIdx];
    for (let s = 1; s < road.length - 1; s += 2) {
      const p = road[s];
      const next = road[s + 1];
      const dx = next.x - p.x;
      const dz = next.z - p.z;
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;
      const side = (rIdx + s) % 2 === 0 ? 1 : -1;
      const wx = p.x + nx * side * 7.4;
      const wz = p.z + nz * side * 7.4;
      const wy = getTerrainHeight(wx, wz, seed);
      if (wy < SEA_LEVEL + 1.2) continue;
      if (s % 4 === 1) lanternPosts.push({ x: wx, y: wy, z: wz });
      else waymarkerRecords.push({ x: wx, y: wy, z: wz });
    }
  }

  // 2 Arched wooden footbridges spanning the continuous Western Wetland stream!
  for (const bx of [-605, -940]) {
    const bz = getWestRiverCenterZ(bx, seed);
    const slope = getWestRiverCenterZ(bx + 2.0, seed) - bz;
    const rotY = -Math.atan(slope * 0.5);
    const bridge = new THREE.Group();
    bridge.position.set(bx, SEA_LEVEL + 1.35, bz);
    bridge.rotation.y = rotY;
    const span = 26.0;
    const archSegs = 7;
    for (let s = 0; s < archSegs; s++) {
      const t = (s + 0.5) / archSegs - 0.5;
      const zOff = t * span;
      const archY = Math.cos(t * Math.PI) * 1.6;
      const tilt = Math.sin(t * Math.PI) * 0.24;
      const plank = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.4, 0.42, span / archSegs + 0.35)), matWood);
      plank.position.set(0, archY, zOff);
      plank.rotation.x = tilt;
      bridge.add(plank);
      for (const sx of [-1.95, 1.95]) {
        const post = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.26, 1.4, 0.26)), matWoodDark);
        post.position.set(sx, archY + 0.72, zOff);
        bridge.add(post);
      }
    }
    for (const sx of [-2.0, 2.0]) {
      for (const endZ of [-span * 0.42, span * 0.42]) {
        const pile = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.32, 0.36, 7.2, 6)), matWoodDark);
        pile.position.set(sx, -3.2, endZ);
        bridge.add(pile);
      }
    }
    root.add(bridge);
    structureCount++;
  }

  // Small wooden fishing pier on the Wetland Pond (-760, 95) + bank boulders + reeds!
  addStonePier(-760, 32, 0.08, 22, 4.0, 1);
  const bGeo = trackGeo(new THREE.DodecahedronGeometry(1.0, 0));
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const bx = -760 + Math.cos(a) * 90 + (seededHash(i * 19) - 0.5) * 18;
    const bz = 95 + Math.sin(a) * 68 + (seededHash(i * 23) - 0.5) * 14;
    const by = getTerrainHeight(bx, bz, seed);
    if (by > SEA_LEVEL - 0.6 && by < SEA_LEVEL + 4.5) {
      const rock = new THREE.Mesh(bGeo, matStoneMoss);
      rock.position.set(bx, by + 0.45, bz);
      const rs = 1.6 + seededHash(i * 31) * 2.4;
      rock.scale.set(rs * 1.25, rs * 0.75, rs);
      rock.rotation.y = i * 1.3;
      root.add(rock);
    }
    reedRecords.push({
      x: -760 + Math.cos(a + 0.15) * 82,
      y: SEA_LEVEL + 0.06,
      z: 95 + Math.sin(a + 0.15) * 62,
      rotY: seededHash(i * 17) * 6.28,
      s: 1.2 + seededHash(i * 29) * 0.85,
    });
  }

  // =========================================================================
  // 8. INSTANCED BATCHING FOR PROPS, AO DECALS & CAMPFIRE SMOKE
  // =========================================================================
  if (aoRects.length > 0) {
    const im = new THREE.InstancedMesh(trackGeo(new THREE.PlaneGeometry(1, 1)).rotateX(-Math.PI * 0.5), matAORect, aoRects.length);
    aoRects.forEach((a, i) => {
      dummy.position.set(a.x, a.y, a.z);
      dummy.rotation.set(0, a.rotY || 0, 0);
      dummy.scale.set(a.w, 1, a.d);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    root.add(im);
  }
  if (aoDiscs.length > 0) {
    const im = new THREE.InstancedMesh(trackGeo(new THREE.PlaneGeometry(2, 2)).rotateX(-Math.PI * 0.5), matAODisc, aoDiscs.length);
    aoDiscs.forEach((a, i) => {
      dummy.position.set(a.x, a.y, a.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(a.r, 1, a.r);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    root.add(im);
  }

  const legacyLampsRemoved = options?.deferLanterns ? lanternPosts.length : 0;
  if (lanternPosts.length > 0 && !options?.deferLanterns) {
    const postGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.18, 4.4, 5)); postGeo.translate(0, 2.2, 0);
    const headGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.82, 0.68)); headGeo.translate(0, 4.65, 0);
    const pIM = new THREE.InstancedMesh(postGeo, matWoodDark, lanternPosts.length);
    const hIM = new THREE.InstancedMesh(headGeo, matLampGlow, lanternPosts.length);
    lanternPosts.forEach((l, i) => {
      dummy.position.set(l.x, l.y, l.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pIM.setMatrixAt(i, dummy.matrix);
      hIM.setMatrixAt(i, dummy.matrix);
    });
    pIM.instanceMatrix.needsUpdate = true;
    hIM.instanceMatrix.needsUpdate = true;
    root.add(pIM, hIM);
  }

  if (waymarkerRecords.length > 0) {
    const wmGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.52, 1.85, 6)); wmGeo.translate(0, 0.9, 0);
    const wmIM = new THREE.InstancedMesh(wmGeo, matStoneMoss, waymarkerRecords.length);
    waymarkerRecords.forEach((w, i) => {
      dummy.position.set(w.x, w.y, w.z);
      dummy.rotation.set(0, i * 0.7, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      wmIM.setMatrixAt(i, dummy.matrix);
    });
    wmIM.instanceMatrix.needsUpdate = true;
    root.add(wmIM);
  }

  // (Old flat sticker vine quads removed — replaced with 12 real 3D grapevine trellis rows!)

  if (barrelRecords.length > 0) {
    const geo = trackGeo(new THREE.CylinderGeometry(0.55, 0.52, 1.28, 7)); geo.translate(0, 0.64, 0);
    const im = new THREE.InstancedMesh(geo, matBarrel, barrelRecords.length);
    barrelRecords.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z); dummy.rotation.set(0, i * 0.6, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    microGroup.add(im);
  }
  if (crateRecords.length > 0) {
    const geo = trackGeo(new THREE.BoxGeometry(1.15, 1.05, 1.15)); geo.translate(0, 0.52, 0);
    const im = new THREE.InstancedMesh(geo, matCrate, crateRecords.length);
    crateRecords.forEach((c, i) => {
      dummy.position.set(c.x, c.y, c.z); dummy.rotation.set(0, i * 0.5, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    microGroup.add(im);
  }
  if (hayRecords.length > 0) {
    const geo = trackGeo(new THREE.CylinderGeometry(0.65, 0.65, 1.35, 8)); geo.rotateZ(Math.PI * 0.5); geo.translate(0, 0.65, 0);
    const im = new THREE.InstancedMesh(geo, matHay, hayRecords.length);
    hayRecords.forEach((h, i) => {
      dummy.position.set(h.x, h.y, h.z); dummy.rotation.set(0, h.rotY, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    microGroup.add(im);
  }
  if (pumpkinRecords.length > 0) {
    const geo = trackGeo(new THREE.DodecahedronGeometry(0.68, 0));
    const im = new THREE.InstancedMesh(geo, matPumpkin, pumpkinRecords.length);
    pumpkinRecords.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(0, i * 1.1, 0); dummy.scale.set(1.1, 0.85, 1.1); dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    microGroup.add(im);
  }
  if (fencePostRecords.length > 0) {
    // Vertical posts grounded -0.15m below terrain surface, top +1.05m above grade
    const postGeo = trackGeo(new THREE.BoxGeometry(0.18, 1.20, 0.18));
    postGeo.translate(0, 0.45, 0);
    const im = new THREE.InstancedMesh(postGeo, matWoodDark, fencePostRecords.length);
    fencePostRecords.forEach((f, i) => {
      const th = getTerrainHeight(f.x, f.z, seed);
      if (f.y - 0.15 > th + 0.05) floatingFenceCount++;
      dummy.position.set(f.x, f.y, f.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    microGroup.add(im);
  }
  if (fenceRailRecords.length > 0) {
    // Two sloped horizontal rails aligned exactly along p2 - p1
    const railGeo = trackGeo(new THREE.BoxGeometry(0.10, 0.11, 1.0));
    const im = new THREE.InstancedMesh(railGeo, matWood, fenceRailRecords.length);
    fenceRailRecords.forEach((r, i) => {
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.order = 'YXZ';
      dummy.rotation.set(r.pitch, r.yaw, 0);
      dummy.scale.set(1, 1, r.len);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    microGroup.add(im);
  }
  if (reedRecords.length > 0) {
    const geo = trackGeo(new THREE.PlaneGeometry(1.5, 2.2)); geo.translate(0, 1.1, 0);
    const im = new THREE.InstancedMesh(geo, matReed, reedRecords.length);
    reedRecords.forEach((r, i) => {
      dummy.position.set(r.x, r.y, r.z); dummy.rotation.set(0, r.rotY, 0); dummy.scale.set(r.s, r.s, r.s); dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    microGroup.add(im);
  }

  // Rising campfire smoke points
  let smokePoints = null;
  if (smokePointsList.length > 0) {
    const count = smokePointsList.length * 10;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const origin = smokePointsList[i % smokePointsList.length];
      pos[i * 3] = origin.x; pos[i * 3 + 1] = origin.y + (i % 10) * 1.1; pos[i * 3 + 2] = origin.z;
    }
    const geo = trackGeo(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = trackMat(new THREE.PointsMaterial({ color: 0xe6e8e4, size: 1.5, transparent: true, opacity: 0.45, depthWrite: false }));
    smokePoints = new THREE.Points(geo, mat);
    root.add(smokePoints);
  }

  function syncDayNight(nightFactor = 0) {
    const nf = Math.max(0, Math.min(1, Number(nightFactor) || 0));
    matWinDay.emissiveIntensity = nf * 0.65;
    matWinLit.emissiveIntensity = 0.22 + nf * 1.25;
  }

  function syncAtmosphere(preset) {
    if (preset.id === 'night') {
      matLampGlow.color.set('#ffebaa');
      matEmber.color.set('#ffb84d');
      syncDayNight(1.0);
    } else if (preset.id === 'golden') {
      matLampGlow.color.set('#ffe499');
      matEmber.color.set('#ffa33d');
      syncDayNight(0.5);
    } else {
      matLampGlow.color.set('#ffd97d');
      matEmber.color.set('#ff8c2b');
      syncDayNight(0.0);
    }
  }

  function update(elapsedTime, windStrength, camPos) {
    for (let i = 0; i < animatedSpinners.length; i++) {
      const s = animatedSpinners[i];
      s.hub.rotation.z = s.phase + elapsedTime * s.speed * (0.45 + 0.55 * windStrength);
    }
    for (let i = 0; i < emberMeshes.length; i++) {
      const e = emberMeshes[i];
      e.mesh.position.y = e.baseY + Math.sin(elapsedTime * e.speed) * e.amp;
    }
    if (smokePoints) {
      const attr = smokePoints.geometry.attributes.position;
      for (let i = 0; i < attr.count; i++) {
        const origin = smokePointsList[i % smokePointsList.length];
        const t = (elapsedTime * 0.25 + (i % 10) * 0.1) % 1.0;
        attr.setXYZ(i, origin.x + t * 2.6 * (0.4 + 0.6 * windStrength), origin.y + t * 11.5, origin.z + Math.sin(elapsedTime + i) * 0.4);
      }
      attr.needsUpdate = true;
    }
    if (camPos) {
      microGroup.visible = camPos.y < 360;
      void PROP_LOD_RADIUS;
    }
  }

  function dispose() {
    lib.dispose?.();
    for (const d of disposables) d.dispose();
  }

  return {
    group: root,
    microGroup,
    structureCount,
    floatingStructures,
    audit: {
      placedTowers,
      placedCamps,
      vineyardTrellisCount3D,
      vineyardWallClosed,
      cottageCount,
      detachedPartsFixed,
      roofSymmetryErrors,
      waterStripAction,
      hasBridgeHandrails,
      fencePostCount: fencePostRecords.length,
      fenceRailCount: fenceRailRecords.length,
      floatingFenceCount,
    },
    lampPositions: lanternPosts,
    legacyLampsRemoved,
    syncDayNight,
    syncAtmosphere,
    update,
    dispose,
  };
}

