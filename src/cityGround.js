import * as THREE from 'three';
import {
  tier1Y,
  tier2Y,
  tier3Y,
  cathedralY,
  WALL_POLYGON_LOCAL,
  TIER2_POLYGON_LOCAL,
  TIER2_RETAINING_Z,
  CATHEDRAL_PROMONTORY_LOCAL,
  FOUNTAIN_LOCAL,
  STATUE_PLAZA_LOCAL,
  ROADS,
  STAIRS,
  PARKS,
  PROMONTORY_LAWNS_LOCAL,
  getTierYByName,
} from './cityLayout.js';
import { applyWorldBoxUV } from './textures.js';
import { UV_TILE_COBBLESTONE, UV_TILE_WALL_STONE, UV_TILE_PARK_GRASS } from './worldConfig.js';

/**
 * Helper to create a horizontal extruded deck slab from a local `{lx, lz}` polygon
 * with exact world-meter UVs so stone flags & lawns remain crisp with zero stretching.
 */
function createDeckGeometry(poly, topY, bottomY, tileMeters = UV_TILE_COBBLESTONE) {
  const shape = new THREE.Shape();
  for (let i = 0; i < poly.length; i++) {
    const x = poly[i].lx;
    // After rotateX(-Math.PI/2), shape +Y maps to world -Z! So invert lz -> -lz.
    const y = -poly[i].lz;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const depth = Math.max(0.2, topY - bottomY);
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.rotateX(-Math.PI * 0.5);
  geo.translate(0, bottomY, 0);
  geo.computeVertexNormals();

  // Assign world-meter planar UVs on top & wall faces
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const inv = 1 / Math.max(0.2, tileMeters);
  for (let i = 0; i < pos.count; i++) {
    const ny = Math.abs(norm.getY(i));
    if (ny > 0.5) {
      uv.setXY(i, pos.getX(i) * inv, pos.getZ(i) * inv);
    } else {
      const nx = Math.abs(norm.getX(i));
      const horiz = nx > 0.5 ? pos.getZ(i) : pos.getX(i);
      uv.setXY(i, horiz / UV_TILE_WALL_STONE, pos.getY(i) / UV_TILE_WALL_STONE);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Helper to create a solid masonry wedge underneath a staircase (zero floating stairs!).
 */
function createStairWedgeGeometry(width, runLen, riseH, baseDepth = 1.5) {
  const shape = new THREE.Shape();
  // Cross section in (Z, Y) plane: bottom starts at -baseDepth, rises along Z from 0..runLen
  shape.moveTo(0, -baseDepth);
  shape.lineTo(runLen, -baseDepth);
  shape.lineTo(runLen, riseH);
  shape.lineTo(0, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  // Center along X, orient so bottom edge faces +Z (zBottom) and top meets -Z (zTop)
  geo.translate(0, 0, -width * 0.5);
  geo.rotateY(Math.PI * 0.5);
  geo.computeVertexNormals();
  applyWorldBoxUV(geo, width, riseH + baseDepth, runLen, UV_TILE_WALL_STONE);
  return geo;
}

/**
 * Create the complete multi-layer stone ground, roads, instanced curbs,
 * split retaining walls, 6 solid-wedge staircases, crescent lawns,
 * and 4 framed architectural parks for Mondstadt.
 *
 * ZERO Math.random(). ZERO PointLights. Heavy instancing for 60 FPS.
 */
export function createCityGround(textures) {
  const group = new THREE.Group();
  group.name = 'city_ground_system';

  const microGroup = new THREE.Group();
  microGroup.name = 'city_ground_micro';
  microGroup.userData._separateBatchZone = true;
  group.add(microGroup);

  const disposables = [];
  const trackGeo = (g) => { disposables.push(g); return g; };
  const trackMat = (m) => { disposables.push(m); return m; };

  const matPlaza = trackMat(new THREE.MeshLambertMaterial({
    map: textures.plaza_stone,
    color: 0xffffff,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  }));
  const matRoadMain = trackMat(new THREE.MeshLambertMaterial({
    map: textures.road_main,
    color: 0xffffff,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  }));
  const matAlleyStone = trackMat(new THREE.MeshLambertMaterial({
    map: textures.alley_stone,
    color: 0xffffff,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  }));
  const matCurb = trackMat(new THREE.MeshLambertMaterial({
    map: textures.curb_stone,
    color: 0xaeb3b8,
  }));
  const matWallStone = trackMat(new THREE.MeshLambertMaterial({
    map: textures.city_wall_stone,
    color: 0xd8dce0,
  }));
  const matStoneTrim = trackMat(new THREE.MeshLambertMaterial({
    map: textures.city_wall_stone,
    color: 0xc2c7cc,
  }));
  const matParkGrass = trackMat(new THREE.MeshLambertMaterial({
    map: textures.park_grass,
    color: 0xffffff,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  }));
  const matWoodDark = trackMat(new THREE.MeshLambertMaterial({
    map: textures.darkWoodPlank,
    color: 0x9c7b58,
  }));
  const matWoodWarm = trackMat(new THREE.MeshLambertMaterial({
    map: textures.bridgeWood,
    color: 0xc9a57d,
  }));
  const matWater = trackMat(new THREE.MeshBasicMaterial({ color: 0x52c4c7 }));
  const matVine = trackMat(new THREE.MeshLambertMaterial({
    map: textures.grapevine,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
  }));
  const matRock = trackMat(new THREE.MeshLambertMaterial({
    map: textures.rock,
    color: 0x8e968f,
  }));

  const dummy = new THREE.Object3D();
  const curbRecords = [];
  const stairLampPositions = [];
  const lampCurbCandidates = [];
  const flowerRecords = [];
  const bushRecords = [];
  const grassTuftRecords = [];
  const rockRecords = [];
  const benchRecords = [];
  const aoRectRecords = [];

  // =========================================================================
  // 1. MULTI-LAYER PAVED STONE DECKS (Tier 1, Tier 2, Cathedral Promontory)
  // =========================================================================
  const t1Deck = new THREE.Mesh(trackGeo(createDeckGeometry(WALL_POLYGON_LOCAL, tier1Y - 0.04, -4.0, UV_TILE_COBBLESTONE)), matPlaza);
  t1Deck.receiveShadow = true;
  group.add(t1Deck);

  const t2Deck = new THREE.Mesh(trackGeo(createDeckGeometry(TIER2_POLYGON_LOCAL, tier2Y - 0.04, tier1Y - 1.2, UV_TILE_COBBLESTONE)), matPlaza);
  t2Deck.receiveShadow = true;
  group.add(t2Deck);

  const catDeck = new THREE.Mesh(trackGeo(createDeckGeometry(CATHEDRAL_PROMONTORY_LOCAL, cathedralY - 0.04, -4.0, UV_TILE_COBBLESTONE)), matPlaza);
  catDeck.receiveShadow = true;
  group.add(catDeck);

  // Subtle paved apron linking Statue Plaza drum to NW Cathedral promontory
  const linkGeo = trackGeo(applyWorldBoxUV(new THREE.BoxGeometry(58, cathedralY - tier2Y + 3.0, 26), 58, cathedralY - tier2Y + 3.0, 26, UV_TILE_COBBLESTONE));
  const linkDeck = new THREE.Mesh(linkGeo, matPlaza);
  linkDeck.position.set(0, (cathedralY + tier2Y - 3.0) * 0.5 - 0.05, -228);
  linkDeck.receiveShadow = true;
  group.add(linkDeck);

  // =========================================================================
  // 2. ROADS[] + INSTANCED CURB STONES (0.55m wide x 0.28m high) + LAMP ANCHORS
  // =========================================================================
  for (let rIdx = 0; rIdx < ROADS.length; rIdx++) {
    const road = ROADS[rIdx];
    const baseY = getTierYByName(road.tier);
    const roadMat = road.kind === 'alley_stone' ? matAlleyStone : matRoadMain;
    const hw = road.width * 0.5;

    for (let i = 0; i < road.pts.length - 1; i++) {
      const [ax, az] = road.pts[i];
      const [bx, bz] = road.pts[i + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.5) continue;
      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;
      const ang = Math.atan2(dx, dz);
      const nx = dz / len;
      const nz = -dx / len;

      // Flush ribbon sitting neatly on base deck
      const segGeo = trackGeo(applyWorldBoxUV(new THREE.BoxGeometry(road.width, 0.08, len + 0.4), road.width, 0.08, len + 0.4, UV_TILE_COBBLESTONE));
      const segMesh = new THREE.Mesh(segGeo, roadMat);
      segMesh.position.set(mx, baseY + 0.01, mz);
      segMesh.rotation.y = ang;
      segMesh.receiveShadow = true;
      group.add(segMesh);

      // Curb stone pieces hugging both sides (stepped cleanly in 3.2m runs)
      const curbLen = 3.2;
      const count = Math.max(1, Math.round(len / curbLen));
      const step = len / count;
      for (const side of [-1, 1]) {
        for (let k = 0; k < count; k++) {
          const s = -len * 0.5 + (k + 0.5) * step;
          const cx = mx + (dx / len) * s + nx * side * (hw + 0.28);
          const cz = mz + (dz / len) * s + nz * side * (hw + 0.28);
          // Skip curbs cutting straight across Fountain open circle
          if (road.tier === 'tier1' && Math.hypot(cx - FOUNTAIN_LOCAL.lx, cz - FOUNTAIN_LOCAL.lz) < FOUNTAIN_LOCAL.r - 0.5) {
            continue;
          }
          curbRecords.push({ x: cx, y: baseY + 0.14, z: cz, rotY: ang, len: step + 0.04 });
        }

        // Lamp anchor snapped EXACTLY 0.55m outside curb every 20m!
        if (road.width >= 9.0 && len >= 18.0) {
          const lampStep = 20.0;
          const numL = Math.max(1, Math.floor((len - 6.0) / lampStep));
          for (let li = 0; li <= numL; li++) {
            const distAlong = numL === 0 ? len * 0.5 : 4.0 + (li / numL) * (len - 8.0);
            const tPos = distAlong - len * 0.5;
            const lx = mx + (dx / len) * tPos + nx * side * (hw + 0.55);
            const lz = mz + (dz / len) * tPos + nz * side * (hw + 0.55);
            if (road.tier === 'tier1' && Math.hypot(lx - FOUNTAIN_LOCAL.lx, lz - FOUNTAIN_LOCAL.lz) < FOUNTAIN_LOCAL.r + 1.0) continue;
            if (Math.hypot(lx - STATUE_PLAZA_LOCAL.lx, lz - STATUE_PLAZA_LOCAL.lz) < STATUE_PLAZA_LOCAL.r + 1.5) continue;
            // Avoid placing lamp inside central stair mouth
            if (Math.abs(lz - TIER2_RETAINING_Z) < 3.0) continue;
            lampCurbCandidates.push({ x: lx, y: baseY, z: lz, curbOffset: 0.55, roadId: road.id });
          }
        }
      }
    }
  }

  // Circular Fountain Square paving & stone curb ring
  const fRingGeo = trackGeo(new THREE.CylinderGeometry(FOUNTAIN_LOCAL.r, FOUNTAIN_LOCAL.r, 0.08, 32));
  const fPos = fRingGeo.attributes.position;
  const fUv = fRingGeo.attributes.uv;
  for (let i = 0; i < fPos.count; i++) {
    fUv.setXY(i, fPos.getX(i) / UV_TILE_COBBLESTONE, fPos.getZ(i) / UV_TILE_COBBLESTONE);
  }
  fUv.needsUpdate = true;
  const fDeck = new THREE.Mesh(fRingGeo, matRoadMain);
  fDeck.position.set(FOUNTAIN_LOCAL.lx, tier1Y + 0.02, FOUNTAIN_LOCAL.lz);
  fDeck.receiveShadow = true;
  group.add(fDeck);

  // Fountain Square curb ring (openings at SE boulevard & N stair)
  const fSegs = 28;
  for (let i = 0; i < fSegs; i++) {
    const ang = (i / fSegs) * Math.PI * 2;
    if (Math.abs(Math.sin(ang)) < 0.42) continue;
    curbRecords.push({
      x: FOUNTAIN_LOCAL.lx + Math.sin(ang) * (FOUNTAIN_LOCAL.r + 0.28),
      y: tier1Y + 0.14,
      z: FOUNTAIN_LOCAL.lz + Math.cos(ang) * (FOUNTAIN_LOCAL.r + 0.28),
      rotY: ang + Math.PI * 0.5,
      len: (2 * Math.PI * (FOUNTAIN_LOCAL.r + 0.28)) / fSegs + 0.15,
    });
  }

  // =========================================================================
  // 3. TIER 1 -> TIER 2 RETAINING WALL (AUTOMATICALLY SPLIT OPEN AT 3 STAIRS!)
  // =========================================================================
  {
    const t12Stairs = STAIRS.filter((s) => s.from === 'tier1' && s.to === 'tier2')
      .map((s) => ({ xMin: s.lx - s.width * 0.5 - 0.8, xMax: s.lx + s.width * 0.5 + 0.8, s }))
      .sort((a, b) => a.xMin - b.xMin);

    const wallStart = -168;
    const wallEnd = 168;
    const spans = [];
    let cur = wallStart;
    for (const gap of t12Stairs) {
      if (gap.xMin > cur + 0.5) spans.push([cur, gap.xMin]);
      cur = Math.max(cur, gap.xMax);
    }
    if (wallEnd > cur + 0.5) spans.push([cur, wallEnd]);

    const wallH = tier2Y - tier1Y;
    for (const [xa, xb] of spans) {
      const wLen = xb - xa;
      const mx = (xa + xb) * 0.5;
      // Masonry retaining face
      const faceGeo = trackGeo(applyWorldBoxUV(new THREE.BoxGeometry(wLen, wallH + 0.8, 2.2), wLen, wallH + 0.8, 2.2, UV_TILE_WALL_STONE));
      const face = new THREE.Mesh(faceGeo, matWallStone);
      face.position.set(mx, tier1Y + wallH * 0.5 - 0.2, TIER2_RETAINING_Z);
      group.add(face);
      // Clean cap cornice + safety balustrade ONLY along solid wall spans (NEVER across stairs!)
      const railGeo = trackGeo(applyWorldBoxUV(new THREE.BoxGeometry(wLen, 1.05, 0.9), wLen, 1.05, 0.9, UV_TILE_WALL_STONE));
      const rail = new THREE.Mesh(railGeo, matStoneTrim);
      rail.position.set(mx, tier2Y + 0.52, TIER2_RETAINING_Z + 0.6);
      group.add(rail);
      // Base contact AO along foot of retaining wall
      aoRectRecords.push({ x: mx, y: tier1Y + 0.04, z: TIER2_RETAINING_Z + 1.5, w: wLen + 1.0, d: 2.2, rotY: 0 });
    }

    // Flank every Tier 1->2 stair opening with sturdy stone corner piers + lanterns
    for (const gap of t12Stairs) {
      for (const px of [gap.xMin, gap.xMax]) {
        const pier = new THREE.Mesh(trackGeo(applyWorldBoxUV(new THREE.BoxGeometry(1.8, wallH + 1.8, 2.6), 1.8, wallH + 1.8, 2.6, UV_TILE_WALL_STONE)), matStoneTrim);
        pier.position.set(px, tier1Y + (wallH + 1.8) * 0.5 - 0.2, TIER2_RETAINING_Z + 0.2);
        group.add(pier);
        stairLampPositions.push({ x: px, y: tier2Y + 1.6, z: TIER2_RETAINING_Z + 0.2 });
        stairLampPositions.push({ x: px, y: tier1Y, z: gap.s.zBottom + 0.8 });
      }
    }
  }

  // =========================================================================
  // 4. EXACT 6 STAIRCASES WITH SOLID MASONRY WEDGES (ZERO FLOATING STAIRS!)
  // =========================================================================
  for (const st of STAIRS) {
    const rise = st.toY - st.fromY;
    const run = Math.abs(st.zBottom - st.zTop);
    const steps = Math.max(10, Math.round(rise / 0.42));
    const stepH = rise / steps;
    const stepD = run / steps;

    const sg = new THREE.Group();
    const zCenter = (st.zBottom + st.zTop) * 0.5;
    sg.position.set(st.lx, st.fromY, zCenter);
    sg.rotation.y = st.rotY || 0;

    // Solid masonry wedge extending 1.5m below lower tier
    const wedgeGeo = trackGeo(createStairWedgeGeometry(st.width + 0.6, run + 0.5, rise, 1.5));
    // After rotateY(Math.PI/2) inside helper, low end sits at z=0 and high end sits at z=-(run+0.5).
    // Translate +run*0.5 so low end aligns with +run/2 (zBottom) and high end reaches -run/2 (zTop).
    wedgeGeo.translate(0, 0, run * 0.5);
    sg.add(new THREE.Mesh(wedgeGeo, matWallStone));

    // Individual crisp stone treads
    const treadGeo = trackGeo(applyWorldBoxUV(new THREE.BoxGeometry(st.width, stepH * 0.96, stepD + 0.14), st.width, stepH, stepD + 0.14, UV_TILE_COBBLESTONE));
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const tr = new THREE.Mesh(treadGeo, matRoadMain);
      tr.position.set(0, t * rise - stepH * 0.02, run * 0.5 - t * run);
      sg.add(tr);
    }

    // Tilted side parapet stringers + top/bottom stone pedestals
    const slopeLen = Math.hypot(run, rise) + 0.8;
    const slopeAng = Math.atan2(rise, run);
    const stringerGeo = trackGeo(applyWorldBoxUV(new THREE.BoxGeometry(0.95, 1.35, slopeLen), 0.95, 1.35, slopeLen, UV_TILE_WALL_STONE));
    for (const side of [-1, 1]) {
      const str = new THREE.Mesh(stringerGeo, matStoneTrim);
      str.position.set(side * (st.width * 0.5 + 0.45), rise * 0.5 + 0.65, 0);
      str.rotation.x = slopeAng;
      sg.add(str);

      const postBot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.3, 1.7, 1.3)), matStoneTrim);
      postBot.position.set(side * (st.width * 0.5 + 0.45), 0.85, run * 0.5 + 0.25);
      sg.add(postBot);
      const postTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.3, 1.7, 1.3)), matStoneTrim);
      postTop.position.set(side * (st.width * 0.5 + 0.45), rise + 0.85, -run * 0.5 - 0.25);
      sg.add(postTop);
    }

    // Grounded contact AO at stair foot
    aoRectRecords.push({ x: st.lx, y: st.fromY + 0.04, z: st.zBottom + 0.6, w: st.width + 2.2, d: 2.0, rotY: st.rotY || 0 });
    group.add(sg);
  }

  // =========================================================================
  // 5. CRESCENT GREEN LAWNS (STATUE PLAZA RING) + CATHEDRAL PROMONTORY LAWNS
  // =========================================================================
  {
    const innerR = STATUE_PLAZA_LOCAL.r + 1.0;
    const outerR = STATUE_PLAZA_LOCAL.crescentOuterR;
    const ringGeo = trackGeo(new THREE.RingGeometry(innerR, outerR, 40, 1, 0, Math.PI * 2));
    ringGeo.rotateX(-Math.PI * 0.5);
    const rPos = ringGeo.attributes.position;
    const rUv = ringGeo.attributes.uv;
    for (let i = 0; i < rPos.count; i++) {
      rUv.setXY(i, rPos.getX(i) / UV_TILE_PARK_GRASS, rPos.getZ(i) / UV_TILE_PARK_GRASS);
    }
    rUv.needsUpdate = true;
    const crescent = new THREE.Mesh(ringGeo, matParkGrass);
    crescent.position.set(STATUE_PLAZA_LOCAL.lx, tier2Y + 0.04, STATUE_PLAZA_LOCAL.lz);
    group.add(crescent);

    // Deterministic wildflowers, lush round shrubs & grass tufts around crescent lawn
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      if (Math.abs(Math.sin(a)) < 0.44 && Math.cos(a) > 0) continue; // keep stair approaches open
      const rr = innerR + 4.0 + (i % 3) * 3.8;
      const fx = STATUE_PLAZA_LOCAL.lx + Math.sin(a) * rr;
      const fz = STATUE_PLAZA_LOCAL.lz + Math.cos(a) * rr;
      if (i % 3 === 0) bushRecords.push({ x: fx, y: tier2Y + 0.04, z: fz, scale: 0.95 + (i % 3) * 0.16, rot: a, variant: i % 6 === 0 ? 'shrubWhite' : 'shrubGreen' });
      else if (i % 5 === 0) rockRecords.push({ x: fx, y: tier2Y + 0.38, z: fz, s: 0.72 + (i % 2) * 0.25, rot: a });
      else {
        bushRecords.push({ x: fx, y: tier2Y + 0.04, z: fz, scale: 0.72 + (i % 2) * 0.18, rot: a, variant: i % 4 === 0 ? 'shrubCrimson' : 'shrubWhite' });
        grassTuftRecords.push({ x: fx + Math.cos(a) * 0.9, y: tier2Y + 0.04, z: fz + Math.sin(a) * 0.9, scale: 0.95, rot: a });
      }
    }
  }

  for (const pl of PROMONTORY_LAWNS_LOCAL) {
    const lGeo = trackGeo(applyWorldBoxUV(new THREE.BoxGeometry(pl.w, 0.24, pl.d), pl.w, 0.24, pl.d, UV_TILE_PARK_GRASS));
    const lawn = new THREE.Mesh(lGeo, matParkGrass);
    lawn.position.set(pl.lx, cathedralY + 0.10, pl.lz);
    group.add(lawn);
    // Low curb stone edge around promontory lawns
    for (const sx of [-1, 1]) {
      curbRecords.push({ x: pl.lx + sx * (pl.w * 0.5 + 0.25), y: cathedralY + 0.16, z: pl.lz, rotY: 0, len: pl.d });
    }
  }

  // =========================================================================
  // 6. EXACT 4 FRAMED ARCHITECTURAL PARKS (0.65m walls, 4.2m gates, walks, benches)
  // =========================================================================
  for (const p of PARKS) {
    const pg = new THREE.Group();
    pg.position.set(p.lx, p.y, p.lz);
    pg.rotation.y = p.rotY || 0;

    // Lush textured park_grass lawn bed
    const lawnGeo = trackGeo(applyWorldBoxUV(new THREE.BoxGeometry(p.w - 0.8, 0.14, p.d - 0.8), p.w, 0.14, p.d, UV_TILE_PARK_GRASS));
    const lawn = new THREE.Mesh(lawnGeo, matParkGrass);
    lawn.position.y = 0.06;
    pg.add(lawn);

    // Cross road_main gravel walks through center
    const wNS = new THREE.Mesh(trackGeo(applyWorldBoxUV(new THREE.BoxGeometry(3.4, 0.16, p.d - 1.0), 3.4, 0.16, p.d, UV_TILE_COBBLESTONE)), matRoadMain);
    wNS.position.y = 0.08;
    pg.add(wNS);
    const wEW = new THREE.Mesh(trackGeo(applyWorldBoxUV(new THREE.BoxGeometry(p.w - 1.0, 0.16, 3.4), p.w, 0.16, 3.4, UV_TILE_COBBLESTONE)), matRoadMain);
    wEW.position.y = 0.08;
    pg.add(wEW);

    // 0.65m low stone perimeter wall with 4.2m entrance gate opening!
    const gateW = 4.2;
    const hw = p.w * 0.5;
    const hd = p.d * 0.5;
    const addSplitWall = (sideAxis, posCoord, totalLen, hasGate) => {
      const makeWallRun = (offset, len) => {
        if (len < 0.8) return;
        const geo = sideAxis === 'x'
          ? trackGeo(applyWorldBoxUV(new THREE.BoxGeometry(len, 0.65, 0.62), len, 0.65, 0.62, UV_TILE_WALL_STONE))
          : trackGeo(applyWorldBoxUV(new THREE.BoxGeometry(0.62, 0.65, len), 0.62, 0.65, len, UV_TILE_WALL_STONE));
        const mesh = new THREE.Mesh(geo, matStoneTrim);
        if (sideAxis === 'x') mesh.position.set(offset, 0.325, posCoord);
        else mesh.position.set(posCoord, 0.325, offset);
        pg.add(mesh);
      };
      if (hasGate) {
        const segLen = (totalLen - gateW) * 0.5;
        makeWallRun(-(gateW + segLen) * 0.5, segLen);
        makeWallRun((gateW + segLen) * 0.5, segLen);
        // Gate pillar caps
        for (const s of [-1, 1]) {
          const gp = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.95, 1.05, 0.95)), matStoneTrim);
          if (sideAxis === 'x') gp.position.set(s * (gateW * 0.5 + 0.15), 0.525, posCoord);
          else gp.position.set(posCoord, 0.525, s * (gateW * 0.5 + 0.15));
          pg.add(gp);
        }
      } else {
        makeWallRun(0, totalLen);
      }
    };
    addSplitWall('x', -hd, p.w, p.gateSide === 'north');
    addSplitWall('x', hd, p.w, p.gateSide === 'south');
    addSplitWall('z', -hw, p.d, p.gateSide === 'west');
    addSplitWall('z', hw, p.d, p.gateSide === 'east');

    // 4 Corner stone pillars
    const pillarGeo = trackGeo(new THREE.BoxGeometry(1.05, 1.15, 1.05));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cp = new THREE.Mesh(pillarGeo, matStoneTrim);
        cp.position.set(sx * hw, 0.575, sz * hd);
        pg.add(cp);
      }
    }

    // Central park feature (mini-fountain / planter / pergola + bench)
    if (p.feature === 'fountain') {
      const fRim = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.4, 3.8, 0.85, 12)), matStoneTrim);
      fRim.position.y = 0.42;
      pg.add(fRim);
      const fWat = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.8, 2.8, 0.25, 12)), matWater);
      fWat.position.y = 0.78;
      pg.add(fWat);
      const fJet = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.42, 0.65, 1.9, 6)), matStoneTrim);
      fJet.position.y = 1.45;
      pg.add(fJet);
    } else if (p.feature === 'planter') {
      const rim = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.8, 4.1, 0.72, 12)), matStoneTrim);
      rim.position.y = 0.36;
      pg.add(rim);
      const soil = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.3, 3.3, 0.16, 12)), matParkGrass);
      soil.position.y = 0.72;
      pg.add(soil);
      for (let fi = 0; fi < 6; fi++) {
        const a = (fi / 6) * Math.PI * 2;
        flowerRecords.push({ x: p.lx + Math.sin(a) * 1.8, y: p.y + 0.92, z: p.lz + Math.cos(a) * 1.8, rot: a });
      }
    } else {
      // Timber pergola draped in ivy + sheltered bench
      for (const sx of [-2.4, 2.4]) {
        for (const sz of [-2.0, 2.0]) {
          const post = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 3.2, 0.32)), matWoodDark);
          post.position.set(sx, 1.6, sz);
          pg.add(post);
        }
      }
      for (let bz = -2.2; bz <= 2.21; bz += 1.1) {
        const beam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.6, 0.24, 0.24)), matWoodWarm);
        beam.position.set(0, 3.25, bz);
        pg.add(beam);
      }
      const vineTop = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(5.2, 4.4)), matVine);
      vineTop.rotation.x = -Math.PI * 0.5;
      vineTop.position.y = 3.4;
      pg.add(vineTop);
      benchRecords.push({ x: p.lx, y: p.y + 0.16, z: p.lz, rotY: 0 });
    }

    // Park benches facing cross walks
    benchRecords.push({ x: p.lx - 4.8, y: p.y + 0.16, z: p.lz + 2.5, rotY: Math.PI });
    benchRecords.push({ x: p.lx + 4.8, y: p.y + 0.16, z: p.lz - 2.5, rotY: 0 });

    // Lush round leaf-card flower/shrub clusters hugging the 4 park corners, planter rims, & bench flanks
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const qx = p.lx + sx * (p.w * 0.30);
        const qz = p.lz + sz * (p.d * 0.26);
        // Main rounded green shrub
        bushRecords.push({ x: qx, y: p.y + 0.08, z: qz, scale: 1.08 + ((sx + sz + 2) % 3) * 0.12, rot: sx * 1.1 + sz * 0.7, variant: 'shrubGreen' });
        // Paired blooming white or deep-crimson low shrub hugging corner
        bushRecords.push({
          x: p.lx + sx * (p.w * 0.22),
          y: p.y + 0.08,
          z: p.lz + sz * (p.d * 0.34),
          scale: 0.76 + ((sx > 0 ? 1 : 0) * 0.16),
          rot: sx * 2.2 - sz,
          variant: (sx * sz > 0) ? 'shrubWhite' : 'shrubCrimson',
        });
        // Low wall-skirt shrub near side wall
        bushRecords.push({
          x: p.lx + sx * (p.w * 0.42),
          y: p.y + 0.08,
          z: p.lz + sz * (p.d * 0.18),
          scale: 0.88,
          rot: sx + sz,
          variant: 'shrubGreen',
        });
        // Tall grass tufts encircling park beds & benches
        grassTuftRecords.push(
          { x: qx - sx * 1.2, y: p.y + 0.08, z: qz + sz * 0.9, scale: 0.96, rot: sx + sz * 1.7 },
          { x: p.lx + sx * (p.w * 0.38), y: p.y + 0.08, z: p.lz + sz * (p.d * 0.36), scale: 1.08, rot: sz * 2.1 },
          { x: p.lx + sx * 4.9, y: p.y + 0.08, z: p.lz + sz * 2.8, scale: 0.84, rot: sx * 0.9 }
        );
      }
    }

    aoRectRecords.push({ x: p.lx, y: p.y + 0.03, z: p.lz, w: p.w + 1.2, d: p.d + 1.2, rotY: p.rotY || 0 });
    group.add(pg);
  }

  // =========================================================================
  // 7. INSTANCED BATCHES (Curbs, Flowers, Bushes, Rocks, Benches)
  // =========================================================================
  if (curbRecords.length > 0) {
    const cGeo = trackGeo(new THREE.BoxGeometry(0.55, 0.28, 1.0));
    const cIM = new THREE.InstancedMesh(cGeo, matCurb, curbRecords.length);
    for (let i = 0; i < curbRecords.length; i++) {
      const c = curbRecords[i];
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(0, c.rotY, 0);
      dummy.scale.set(1, 1, c.len);
      dummy.updateMatrix();
      cIM.setMatrixAt(i, dummy.matrix);
    }
    cIM.instanceMatrix.needsUpdate = true;
    group.add(cIM);
  }

  // Bushes, flowers & grass tufts are now rendered by unified HD-2D leaf-card InstancedMesh in cityInterior.js!
  void flowerRecords;

  if (rockRecords.length > 0) {
    const rGeo = trackGeo(new THREE.DodecahedronGeometry(0.95, 0));
    const rIM = new THREE.InstancedMesh(rGeo, matRock, rockRecords.length);
    for (let i = 0; i < rockRecords.length; i++) {
      const r = rockRecords[i];
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.set(r.rot * 0.2, r.rot, 0);
      dummy.scale.set(r.s, r.s * 0.62, r.s * 0.9);
      dummy.updateMatrix();
      rIM.setMatrixAt(i, dummy.matrix);
    }
    rIM.instanceMatrix.needsUpdate = true;
    group.add(rIM);
  }

  if (benchRecords.length > 0) {
    const seatGeo = trackGeo(new THREE.BoxGeometry(2.4, 0.16, 0.65));
    seatGeo.translate(0, 0.52, 0);
    const backGeo = trackGeo(new THREE.BoxGeometry(2.4, 0.52, 0.14));
    backGeo.translate(0, 0.85, -0.26);
    const legGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.52, 0.55));
    const sIM = new THREE.InstancedMesh(seatGeo, matWoodWarm, benchRecords.length);
    const bIM = new THREE.InstancedMesh(backGeo, matWoodDark, benchRecords.length);
    const lIM = new THREE.InstancedMesh(legGeo, matWoodDark, benchRecords.length * 2);
    for (let i = 0; i < benchRecords.length; i++) {
      const b = benchRecords[i];
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      sIM.setMatrixAt(i, dummy.matrix);
      bIM.setMatrixAt(i, dummy.matrix);
      for (const [li, ox] of [[0, -0.95], [1, 0.95]]) {
        dummy.position.set(b.x + Math.cos(b.rotY) * ox, b.y + 0.26, b.z - Math.sin(b.rotY) * ox);
        dummy.rotation.set(0, b.rotY, 0);
        dummy.updateMatrix();
        lIM.setMatrixAt(i * 2 + li, dummy.matrix);
      }
    }
    sIM.instanceMatrix.needsUpdate = true;
    bIM.instanceMatrix.needsUpdate = true;
    lIM.instanceMatrix.needsUpdate = true;
    microGroup.add(sIM, bIM, lIM);
  }

  function dispose() {
    for (const d of disposables) d.dispose();
  }

  return {
    group,
    microGroup,
    stairLampPositions,
    lampCurbCandidates,
    aoRectRecords,
    bushRecords,
    grassTuftRecords,
    parkCount: PARKS.length,
    stairCount: STAIRS.length,
    dispose,
  };
}
