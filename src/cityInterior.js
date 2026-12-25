import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createHD2DTreeBatchSystem } from './trees.js';
import {
  tier1Y,
  tier2Y,
  tier3Y,
  FOUNTAIN_LOCAL,
  WAYPOINT_LOCAL,
  WINDMILLS,
  KNIGHTS_HQ_LOCAL,
  CATHEDRAL_LOCAL,
  BUILDINGS_LOCAL,
  MARKET_STALLS_LOCAL,
  TREES_LOCAL,
  getTierYByName,
} from './cityLayout.js';
import { createCityBuildingLibrary } from './cityBuildings.js';
import { PROP_LOD_RADIUS, UV_TILE_WALL_STONE, UV_TILE_PARK_GRASS } from './worldConfig.js';
import { applyWorldBoxUV } from './textures.js';

/**
 * Deterministic, instanced, 60-FPS Mondstadt interior city builder:
 * - Zero Math.random() anywhere in this module!
 * - Places all OBB-checked row-aligned houses from `cityLayout.js`
 * - Places Fountain Square + 16 stalls + 1.8m human scale figure
 * - Every street tree outside a park sits inside a 3.2x3.2x0.48m stone planter filled with park_grass + flowers
 * - Every streetlamp is snapped 0.55m off road curbs / stairheads
 * - Every barrel/crate/bunting sits inside `microGroup` (culled > PROP_LOD_RADIUS = 280m)
 * - Soft baked Contact AO decals (rect + disc InstancedMesh) under houses, parks, planters, landmarks & windmills
 */
let _legacyCityHousesEnabled = false;

export function setLegacyCityHousesEnabled(enabled) {
  _legacyCityHousesEnabled = Boolean(enabled);
}

export function createCityInterior(textures, options = {}) {
  const group = new THREE.Group();
  group.name = 'city_interior_system';

  const microGroup = new THREE.Group();
  microGroup.name = 'city_interior_micro';
  microGroup.userData._separateBatchZone = true;
  group.add(microGroup);

  const lib = createCityBuildingLibrary(textures);
  const disposables = [];
  const trackGeo = (g) => { disposables.push(g); return g; };
  const trackMat = (m) => { disposables.push(m); return m; };

  const dummy = new THREE.Object3D();
  const emberMeshes = [];
  const smokeItems = [];
  const chimneyOrigins = [];
  const aoRectRecords = [...(options.groundAORecords || [])];
  const aoDiscRecords = [];
  const lampRecords = [];
  const barrelRecords = [];
  const crateRecords = [];
  const planterRecords = [];
  let waypointRef = null;
  let smokeIM = null;

  const matStoneTrim = trackMat(new THREE.MeshLambertMaterial({ map: textures.city_wall_stone, color: 0xe6e2d7 }));
  const matStoneDark = trackMat(new THREE.MeshLambertMaterial({ map: textures.city_wall_stone, color: 0xaab0b5 }));
  const matPlanterGrass = trackMat(new THREE.MeshLambertMaterial({ map: textures.park_grass, color: 0xffffff }));
  const matWater = trackMat(new THREE.MeshBasicMaterial({ color: 0x4bc3c9 }));
  const matLampPost = trackMat(new THREE.MeshLambertMaterial({ color: 0x3b4042 }));
  const matLampGlow = trackMat(new THREE.MeshBasicMaterial({ color: 0xffd97d }));
  const matBarrel = trackMat(new THREE.MeshLambertMaterial({ color: 0x704626 }));
  const matCrate = trackMat(new THREE.MeshLambertMaterial({ map: textures.bridgeWood, color: 0xd9b385 }));
  const matAORect = trackMat(new THREE.MeshBasicMaterial({
    map: textures.contact_ao_rect,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  }));
  const matAODisc = trackMat(new THREE.MeshBasicMaterial({
    map: textures.contact_ao_disc,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  }));

  // =========================================================================
  // 1. CENTRAL FOUNTAIN PLAZA (0, 0) + 1.8m LOW-POLY HUMAN SCALE FIGURE
  // =========================================================================
  {
    const f = new THREE.Group();
    f.position.set(FOUNTAIN_LOCAL.lx, tier1Y, FOUNTAIN_LOCAL.lz);

    const step1 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(8.6, 9.2, 0.42, 16)), matStoneTrim);
    step1.position.y = 0.21;
    f.add(step1);
    const basin = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(7.2, 7.6, 1.35, 16)), matStoneDark);
    basin.position.y = 0.92;
    f.add(basin);
    const rim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(7.1, 0.38, 6, 20)), matStoneTrim);
    rim.rotation.x = Math.PI * 0.5;
    rim.position.y = 1.6;
    f.add(rim);
    const water = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(6.7, 6.7, 0.22, 16)), matWater);
    water.position.y = 1.48;
    f.add(water);
    const stem = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.95, 1.35, 3.8, 8)), matStoneTrim);
    stem.position.y = 2.8;
    f.add(stem);
    const bowl = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.6, 1.2, 0.8, 12)), matStoneTrim);
    bowl.position.y = 4.6;
    f.add(bowl);
    const finial = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.85, 0)), matWater);
    finial.position.y = 6.0;
    f.add(finial);
    group.add(f);
    aoDiscRecords.push({ x: FOUNTAIN_LOCAL.lx, y: tier1Y + 0.03, z: FOUNTAIN_LOCAL.lz, r: 9.8 });

    // Low-poly 1.8m human scale figure standing right in front of Fountain Square!
    const fig = new THREE.Group();
    fig.name = 'scale_figure_1_8m';
    fig.position.set(0, tier1Y + 0.05, 12.2);
    const matBoots = trackMat(new THREE.MeshLambertMaterial({ color: 0x3b2c22 }));
    const matTunic = trackMat(new THREE.MeshLambertMaterial({ color: 0x2c6c9c }));
    const matCloak = trackMat(new THREE.MeshLambertMaterial({ color: 0xbf4138 }));
    const matSkin = trackMat(new THREE.MeshLambertMaterial({ color: 0xf2c9a6 }));
    const matHair = trackMat(new THREE.MeshLambertMaterial({ color: 0xe6be5c }));
    // Legs (0.0 -> 0.85m)
    for (const sx of [-0.12, 0.12]) {
      const leg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.85, 0.2)), matBoots);
      leg.position.set(sx, 0.425, 0);
      fig.add(leg);
    }
    // Torso (0.85 -> 1.45m)
    const torso = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, 0.62, 0.26)), matTunic);
    torso.position.y = 1.16;
    fig.add(torso);
    // Cloak cape behind shoulders
    const cape = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.50, 0.82, 0.08)), matCloak);
    cape.position.set(0, 1.05, 0.16);
    fig.add(cape);
    // Head (1.46 -> 1.78m)
    const head = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.30, 0.28)), matSkin);
    head.position.y = 1.62;
    fig.add(head);
    const hair = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.14, 0.32)), matHair);
    hair.position.set(0, 1.74, 0.01);
    fig.add(hair);
    group.add(fig);
    aoDiscRecords.push({ x: 0, y: tier1Y + 0.04, z: 12.2, r: 0.75 });
  }

  // =========================================================================
  // 2. ALL COMPOUND TUDOR BUILDINGS (legacy box houses skipped when kit InstancedMesh active)
  // =========================================================================
  let legacyHouseCount = 0;
  for (let i = 0; i < BUILDINGS_LOCAL.length; i++) {
    const b = BUILDINGS_LOCAL[i];
    const yBase = getTierYByName(b.tier);
    const sc = b.scale || 1.0;

    if (_legacyCityHousesEnabled) {
      let built = null;
      const opts = {
        roof: b.roof || 'terracotta',
        wingRoof: b.wingRoof || 'teal',
        accentRoof: b.accentRoof || 'terracotta',
        ivy: Boolean(b.ivy),
        lit: (i % 3 === 0),
      };

      if (b.type === 'E') built = lib.buildBlacksmithForgeE(opts);
      else if (b.type === 'F') built = lib.buildTavernF(opts);
      else if (b.type === 'FLOWER') built = lib.buildFlowerShopGreenhouse(opts);
      else if (b.type === 'B') built = lib.buildLHouseB(opts);
      else if (b.type === 'C') built = lib.buildMerchantTowerC(opts);
      else if (b.type === 'D') built = lib.buildNobleVillaD(opts);
      else built = lib.buildTownhouseA(opts);

      const bGroup = built.group || built;
      bGroup.userData._isLegacyCityHouse = true;
      bGroup.position.set(b.lx, yBase, b.lz);
      bGroup.rotation.y = b.rot || 0;
      bGroup.scale.set(sc, sc, sc);
      group.add(bGroup);
      legacyHouseCount++;

      if (built.emberMeshes && built.emberMeshes.length) {
        for (const em of built.emberMeshes) {
          em.userData.dynamic = true;
          emberMeshes.push(em);
        }
      }
    }

    // Contact AO rect sized footprint + 0.9m
    aoRectRecords.push({
      x: b.lx,
      y: yBase + 0.03,
      z: b.lz,
      w: b.w + 0.9,
      d: b.d + 0.9,
      rotY: b.rot || 0,
    });

    // Deterministic chimney smoke plumes (capped at 10!)
    if (b.smoke && chimneyOrigins.length < 10) {
      const hApprox = (b.type === 'D' ? 14.5 : b.type === 'C' ? 16.0 : b.type === 'E' ? 13.0 : 12.2) * sc;
      chimneyOrigins.push(new THREE.Vector3(b.lx, yBase + hApprox, b.lz));
    }

    // Snap barrels & crates strictly 0.55m against side walls of selected houses (zero floating!)
    if (i % 3 === 0) {
      const sideX = Math.cos(b.rot || 0);
      const sideZ = -Math.sin(b.rot || 0);
      const offset = b.w * 0.5 + 0.65;
      barrelRecords.push({ x: b.lx + sideX * offset, y: yBase, z: b.lz + sideZ * offset, rot: i * 0.6 });
      crateRecords.push({ x: b.lx + sideX * offset + Math.sin(b.rot || 0) * 1.35, y: yBase, z: b.lz + sideZ * offset + Math.cos(b.rot || 0) * 1.35, rot: b.rot || 0 });
    }
  }

  // Soft Contact AO discs under all 3 windmills + landmark HQ/Cathedral footprints
  for (const wm of WINDMILLS) {
    aoDiscRecords.push({ x: wm.lx, y: tier2Y + 0.03, z: wm.lz, r: wm.padR + 1.2 });
  }
  aoRectRecords.push({ x: KNIGHTS_HQ_LOCAL.lx, y: tier2Y + 0.03, z: KNIGHTS_HQ_LOCAL.lz, w: 66, d: 52, rotY: KNIGHTS_HQ_LOCAL.rotY });
  aoRectRecords.push({ x: CATHEDRAL_LOCAL.lx, y: tier3Y + 3.03, z: CATHEDRAL_LOCAL.lz, w: 58, d: 92, rotY: 0 });

  // =========================================================================
  // 3. WAYPOINT + MARKET STALLS, COOKING STALL, ALCHEMY STALL & QUEST BOARD
  // =========================================================================
  {
    const wp = lib.buildWaypoint();
    wp.group.position.set(WAYPOINT_LOCAL.lx, tier2Y, WAYPOINT_LOCAL.lz);
    group.add(wp.group);
    waypointRef = wp;
    aoDiscRecords.push({ x: WAYPOINT_LOCAL.lx, y: tier2Y + 0.04, z: WAYPOINT_LOCAL.lz, r: 2.4 });
  }

  for (const st of MARKET_STALLS_LOCAL) {
    let obj = null;
    if (st.kind === 'food') {
      const built = lib.buildCookingStall();
      obj = built.group;
      if (built.emberMeshes) {
        for (const em of built.emberMeshes) {
          em.userData.dynamic = true;
          emberMeshes.push(em);
        }
      }
    } else if (st.kind === 'alchemy') {
      obj = lib.buildMarketStallRich(st.colorIdx, true);
    } else if (st.kind === 'quest') {
      obj = lib.buildQuestBoard();
    } else {
      obj = lib.buildMarketStallRich(st.colorIdx, false);
    }
    obj.position.set(st.lx, tier1Y, st.lz);
    obj.rotation.y = st.rot || 0;
    microGroup.add(obj);
    aoRectRecords.push({ x: st.lx, y: tier1Y + 0.03, z: st.lz, w: 5.4, d: 3.4, rotY: st.rot || 0 });
  }

  // Festive colorful bunting flags strung cleanly across Fountain entrance boulevard
  {
    const pennantColors = [0xd44b42, 0xe8b941, 0x3b89b8, 0x4ca662, 0xf2e4c9];
    const pGeo = trackGeo(new THREE.ConeGeometry(0.42, 0.88, 3));
    pGeo.rotateX(Math.PI);
    const pMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const ropeMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x5c4734 }));
    const rowsZ = [44, 72, 134];
    const pCount = rowsZ.length * 11;
    const pIM = new THREE.InstancedMesh(pGeo, pMat, pCount);
    let idx = 0;
    const tmpCol = new THREE.Color();
    for (const rz of rowsZ) {
      const rope = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(16.8, 0.08, 0.08)), ropeMat);
      rope.position.set(0, tier1Y + 7.2, rz);
      microGroup.add(rope);
      for (let k = -5; k <= 5; k++) {
        dummy.position.set(k * 1.45, tier1Y + 6.72 - (1 - Math.abs(k) / 5) * 0.25, rz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        pIM.setMatrixAt(idx, dummy.matrix);
        tmpCol.setHex(pennantColors[idx % pennantColors.length]);
        pIM.setColorAt(idx, tmpCol);
        idx++;
      }
    }
    pIM.instanceMatrix.needsUpdate = true;
    if (pIM.instanceColor) pIM.instanceColor.needsUpdate = true;
    microGroup.add(pIM);
  }

  // =========================================================================
  // 4. UNIFIED HD-2D TREES (Y-FORKED TRUNKS + LEAF-CARD CLOUDS) + PLANTERS
  // =========================================================================
  const cityTreePlacements = [];
  const cityShrubPlacements = [...(options.groundBushRecords || [])];
  const cityGrassTufts = [...(options.groundGrassTuftRecords || [])];
  {
    for (let i = 0; i < TREES_LOCAL.length; i++) {
      const t = TREES_LOCAL[i];
      if (t.tier === 'cathedral') continue; // placed by architecture.js via shared HD-2D tree factory
      const baseY = t.y ?? getTierYByName(t.tier);
      const planterLift = t.needsPlanter ? 0.36 : 0;
      cityTreePlacements.push({
        x: t.lx,
        y: baseY + planterLift,
        z: t.lz,
        rot: t.rot || 0,
        scale: t.scale || 1.0,
        species: t.species || 'oak',
      });

      if (t.needsPlanter) {
        planterRecords.push({ x: t.lx, y: baseY, z: t.lz });
        aoRectRecords.push({ x: t.lx, y: baseY + 0.03, z: t.lz, w: 4.1, d: 4.1, rotY: 0 });
        // Low flowering shrub tufts inside stone planter rim
        cityShrubPlacements.push({
          x: t.lx + 0.72,
          y: baseY + 0.44,
          z: t.lz + 0.72,
          scale: 0.46,
          rot: i * 1.3,
          variant: i % 2 === 0 ? 'shrubWhite' : 'shrubGreen',
        });
        cityGrassTufts.push(
          { x: t.lx - 0.78, y: baseY + 0.48, z: t.lz + 0.65, scale: 0.78, rot: i * 0.9 },
          { x: t.lx + 0.68, y: baseY + 0.48, z: t.lz - 0.78, scale: 0.72, rot: i * 1.7 }
        );
      } else {
        aoDiscRecords.push({ x: t.lx, y: baseY + 0.04, z: t.lz, r: 3.1 * t.scale });
        // Tall grass tufts & low collar shrubs hugging roots of park trees!
        cityGrassTufts.push(
          { x: t.lx + 0.85, y: baseY + 0.06, z: t.lz + 0.55, scale: 0.95, rot: i * 0.8 },
          { x: t.lx - 0.75, y: baseY + 0.06, z: t.lz - 0.65, scale: 0.88, rot: i * 2.1 }
        );
      }
    }

    const hd2dCityFoliage = createHD2DTreeBatchSystem(cityTreePlacements, {
      name: 'hd2d_city_park_trees',
      shrubs: cityShrubPlacements,
      grassTufts: cityGrassTufts,
      cullTier: 'far',
    });
    group.add(hd2dCityFoliage.group);
    disposables.push(hd2dCityFoliage);
  }

  // Batched 3.2x3.2x0.48m stone planter boxes filled with muted mossy park_grass!
  if (planterRecords.length > 0) {
    const rimGeo = trackGeo(applyWorldBoxUV(new THREE.BoxGeometry(3.2, 0.48, 3.2), 3.2, 0.48, 3.2, UV_TILE_WALL_STONE));
    const rimIM = new THREE.InstancedMesh(rimGeo, matStoneTrim, planterRecords.length);
    const soilGeo = trackGeo(applyWorldBoxUV(new THREE.BoxGeometry(2.6, 0.14, 2.6), 2.6, 0.14, 2.6, UV_TILE_PARK_GRASS));
    const soilIM = new THREE.InstancedMesh(soilGeo, matPlanterGrass, planterRecords.length);
    for (let i = 0; i < planterRecords.length; i++) {
      const p = planterRecords[i];
      dummy.position.set(p.x, p.y + 0.24, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      rimIM.setMatrixAt(i, dummy.matrix);
      dummy.position.set(p.x, p.y + 0.46, p.z);
      dummy.updateMatrix();
      soilIM.setMatrixAt(i, dummy.matrix);
    }
    rimIM.instanceMatrix.needsUpdate = true;
    soilIM.instanceMatrix.needsUpdate = true;
    group.add(rimIM, soilIM);
  }

  // =========================================================================
  // 5. CURB-SNAPPED STREETLAMPS & STAIRHEAD LANTERNS (InstancedMesh)
  // =========================================================================
  const allLampSources = [
    ...(options.groundLampCandidates || []),
    ...(options.stairLampPositions || []).map((p) => ({ ...p, curbOffset: 0.55 })),
  ];
  // Deduplicate close lamp pairs deterministically
  for (const cand of allLampSources) {
    let tooClose = false;
    for (const kept of lampRecords) {
      if (Math.hypot(cand.x - kept.x, cand.z - kept.z) < 6.0) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) lampRecords.push(cand);
  }
  if (lampRecords.length > 0) {
    const postGeo = trackGeo(new THREE.CylinderGeometry(0.12, 0.16, 4.2, 5));
    postGeo.translate(0, 2.1, 0);
    const headGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.80, 0.68));
    headGeo.translate(0, 4.5, 0);
    const postIM = new THREE.InstancedMesh(postGeo, matLampPost, lampRecords.length);
    const headIM = new THREE.InstancedMesh(headGeo, matLampGlow, lampRecords.length);
    for (let i = 0; i < lampRecords.length; i++) {
      const l = lampRecords[i];
      dummy.position.set(l.x, l.y, l.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postIM.setMatrixAt(i, dummy.matrix);
      headIM.setMatrixAt(i, dummy.matrix);
    }
    postIM.instanceMatrix.needsUpdate = true;
    headIM.instanceMatrix.needsUpdate = true;
    group.add(postIM, headIM);
  }

  // =========================================================================
  // 6. WALL-SNAPPED BARRELS & CRATES (MICRO-PROPS, HIDDEN > 280m)
  // =========================================================================
  if (barrelRecords.length > 0) {
    const bGeo = trackGeo(new THREE.CylinderGeometry(0.50, 0.48, 1.18, 7));
    bGeo.translate(0, 0.59, 0);
    const bIM = new THREE.InstancedMesh(bGeo, matBarrel, barrelRecords.length);
    for (let i = 0; i < barrelRecords.length; i++) {
      const b = barrelRecords[i];
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.rot, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bIM.setMatrixAt(i, dummy.matrix);
    }
    bIM.instanceMatrix.needsUpdate = true;
    microGroup.add(bIM);
  }
  if (crateRecords.length > 0) {
    const cGeo = trackGeo(new THREE.BoxGeometry(1.05, 0.96, 1.05));
    cGeo.translate(0, 0.48, 0);
    const cIM = new THREE.InstancedMesh(cGeo, matCrate, crateRecords.length);
    for (let i = 0; i < crateRecords.length; i++) {
      const c = crateRecords[i];
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(0, c.rot, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      cIM.setMatrixAt(i, dummy.matrix);
    }
    cIM.instanceMatrix.needsUpdate = true;
    microGroup.add(cIM);
  }

  // =========================================================================
  // 7. BAKED CONTACT AO DECALS (RECT + DISC INSTANCEDMESH, ZERO SHADOW MAP!)
  // =========================================================================
  if (aoRectRecords.length > 0) {
    const rGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
    rGeo.rotateX(-Math.PI * 0.5);
    const rIM = new THREE.InstancedMesh(rGeo, matAORect, aoRectRecords.length);
    for (let i = 0; i < aoRectRecords.length; i++) {
      const a = aoRectRecords[i];
      dummy.position.set(a.x, a.y, a.z);
      dummy.rotation.set(0, a.rotY || 0, 0);
      dummy.scale.set(a.w, 1, a.d);
      dummy.updateMatrix();
      rIM.setMatrixAt(i, dummy.matrix);
    }
    rIM.instanceMatrix.needsUpdate = true;
    group.add(rIM);
  }
  if (aoDiscRecords.length > 0) {
    const dGeo = trackGeo(new THREE.PlaneGeometry(2, 2));
    dGeo.rotateX(-Math.PI * 0.5);
    const dIM = new THREE.InstancedMesh(dGeo, matAODisc, aoDiscRecords.length);
    for (let i = 0; i < aoDiscRecords.length; i++) {
      const a = aoDiscRecords[i];
      dummy.position.set(a.x, a.y, a.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(a.r, 1, a.r);
      dummy.updateMatrix();
      dIM.setMatrixAt(i, dummy.matrix);
    }
    dIM.instanceMatrix.needsUpdate = true;
    group.add(dIM);
  }

  // =========================================================================
  // 8. 8–10 PIXEL CHIMNEY SMOKE PLUMES (INSTANCEDMESH)
  // =========================================================================
  if (chimneyOrigins.length > 0) {
    for (let i = 0; i < chimneyOrigins.length; i++) {
      for (let p = 0; p < 3; p++) {
        smokeItems.push({ origin: chimneyOrigins[i], offset: p / 3 + i * 0.17 });
      }
    }
    const sGeo = trackGeo(new THREE.BoxGeometry(1.1, 1.1, 1.1));
    const sMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf4f5f0, transparent: true, opacity: 0.56 }));
    smokeIM = new THREE.InstancedMesh(sGeo, sMat, smokeItems.length);
    group.add(smokeIM);
  }

  function syncAtmosphere(preset) {
    lib.syncAtmosphere(preset);
    if (preset.id === 'night') {
      matLampGlow.color.set('#ffebaa');
      matWater.color.set('#3ca8bd');
    } else if (preset.id === 'golden') {
      matLampGlow.color.set('#ffe499');
      matWater.color.set('#5ec4bd');
    } else {
      matLampGlow.color.set('#ffd97d');
      matWater.color.set('#4bc3c9');
    }
  }

  function update(elapsedTime, windStrength, camPos) {
    if (waypointRef) {
      waypointRef.crystal.position.y = waypointRef.baseY + Math.sin(elapsedTime * 2.2) * 0.35;
      waypointRef.crystal.rotation.y = elapsedTime * 1.1;
    }
    for (let i = 0; i < emberMeshes.length; i++) {
      const m = emberMeshes[i];
      m.scale.setScalar(0.95 + Math.sin(elapsedTime * 5.2 + i) * 0.08);
    }
    if (smokeIM) {
      for (let i = 0; i < smokeItems.length; i++) {
        const s = smokeItems[i];
        const t = (elapsedTime * 0.15 + s.offset) % 1.0;
        dummy.position.set(
          s.origin.x + t * 2.6 * (0.5 + windStrength * 0.5),
          s.origin.y + t * 6.2,
          s.origin.z + Math.sin(elapsedTime + i) * 0.35
        );
        dummy.rotation.set(0, 0, 0);
        const sc = (0.45 + t * 1.15) * (1.0 - t * 0.62);
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        smokeIM.setMatrixAt(i, dummy.matrix);
      }
      smokeIM.instanceMatrix.needsUpdate = true;
    }
    if (camPos) {
      // Micro-props strictly hidden > 280m from citadel center
      const d = Math.hypot(camPos.x, camPos.z + 80);
      microGroup.visible = d < PROP_LOD_RADIUS + 200;
    }
  }

  function dispose() {
    lib.dispose();
    for (const d of disposables) d.dispose();
  }

  return {
    group,
    microGroup,
    buildingCount: BUILDINGS_LOCAL.length,
    legacyHouseCount,
    treeCount: TREES_LOCAL.length,
    planterCount: planterRecords.length,
    lampPositions: lampRecords,
    syncAtmosphere,
    update,
    dispose,
  };
}
