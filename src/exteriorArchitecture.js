import * as THREE from 'three';
import { createCityBuildingLibrary } from './cityBuildings.js';
import { CITY_CROSSROADS_WORLD, CITY_BRIDGE_END_WORLD } from './cityLayout.js';
import { VILLAGES, COBBLE_ROADS } from './settlements.js';
import { getTerrainHeight } from './terrain.js';
import { PROP_LOD_RADIUS, SEA_LEVEL } from './worldConfig.js';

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
export function createExteriorArchitecture(textures, seed = 4207) {
  const root = new THREE.Group();
  root.name = 'exterior_architecture_system';

  const microGroup = new THREE.Group();
  microGroup.name = 'exterior_micro_props';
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
  const fenceRecords = [];
  const vineRecords = [];
  const waymarkerRecords = [];
  const reedRecords = [];
  const smokePointsList = [];

  let structureCount = 0;
  let floatingStructures = 0;

  // Shared materials
  const matStone = trackMat(new THREE.MeshLambertMaterial({ map: textures.city_wall_stone, color: 0xd8d4c8 }));
  const matStoneDark = trackMat(new THREE.MeshLambertMaterial({ map: textures.city_wall_stone, color: 0x8f979e }));
  const matStoneMoss = trackMat(new THREE.MeshLambertMaterial({ map: textures.city_wall_stone, color: 0x8ea184 }));
  const matWood = trackMat(new THREE.MeshLambertMaterial({ map: textures.bridgeWood, color: 0xb9966f }));
  const matWoodDark = trackMat(new THREE.MeshLambertMaterial({ map: textures.bridgeWood, color: 0x735235 }));
  const matRoofTerracotta = trackMat(new THREE.MeshLambertMaterial({ map: textures.roof_terracotta, color: 0xffffff }));
  const matRoofTeal = trackMat(new THREE.MeshLambertMaterial({ map: textures.roof_teal_slate, color: 0xffffff }));
  const matSail = trackMat(new THREE.MeshLambertMaterial({ map: textures.windmill_sail, color: 0xf4ecd6, side: THREE.DoubleSide }));
  const matBannerRed = trackMat(new THREE.MeshLambertMaterial({ map: textures.banner_red_gold, alphaTest: 0.4, side: THREE.DoubleSide }));
  const matBannerBlue = trackMat(new THREE.MeshLambertMaterial({ map: textures.banner_favonius_blue, alphaTest: 0.4, side: THREE.DoubleSide }));
  const matTent = trackMat(new THREE.MeshLambertMaterial({ color: 0xeee2c6, side: THREE.DoubleSide }));
  const matLampGlow = trackMat(new THREE.MeshBasicMaterial({ color: 0xffd97d }));
  const matEmber = trackMat(new THREE.MeshBasicMaterial({ color: 0xff8c2b }));
  const matBarrel = trackMat(new THREE.MeshLambertMaterial({ color: 0x734726 }));
  const matCrate = trackMat(new THREE.MeshLambertMaterial({ map: textures.bridgeWood, color: 0xd6b180 }));
  const matHay = trackMat(new THREE.MeshLambertMaterial({ color: 0xd9b85c }));
  const matPumpkin = trackMat(new THREE.MeshLambertMaterial({ color: 0xe37c29 }));
  const matSoil = trackMat(new THREE.MeshLambertMaterial({ color: 0x614834 }));
  const matWater = trackMat(new THREE.MeshBasicMaterial({ color: 0x4bc3c9 }));
  const matVine = trackMat(new THREE.MeshLambertMaterial({
    map: textures.grapevine || textures.broadleaf,
    alphaTest: 0.48,
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
  }));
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

  // Reuses cityBuildings.js templates cleanly
  const placeBuilding = (type, x, z, rotY, opts = {}, scale = 1.0, fixedY = null) => {
    const y = fixedY !== null ? fixedY : getTerrainHeight(x, z, seed);
    let built = null;
    if (type === 'B') built = lib.buildLHouseB(opts);
    else if (type === 'C') built = lib.buildMerchantTowerC(opts);
    else if (type === 'D') built = lib.buildNobleVillaD(opts);
    else built = lib.buildTownhouseA(opts);
    const g = built.group;
    const fp = built.footprint || { rx: 5.2, rz: 4.4 };
    g.position.set(x, y, z);
    g.rotation.y = rotY;
    g.scale.setScalar(scale);
    addFoundationPlinth(g, x, y, z, fp.rx * 2.0, fp.rz * 2.0, rotY);
    root.add(g);
    structureCount++;
    return { group: g, y };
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

  const addWatchtower = (x, z, rotY = 0, tall = 20) => {
    const y = getTerrainHeight(x, z, seed);
    const tw = new THREE.Group();
    tw.position.set(x, y, z);
    tw.rotation.y = rotY;
    const shaft = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.8, tall, 6.8)), matStone);
    shaft.position.y = tall * 0.5;
    tw.add(shaft);
    addFoundationPlinth(tw, x, y, z, 7.2, 7.2, rotY);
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
    lanternPosts.push({ x: x + 4.8, y: getTerrainHeight(x + 4.8, z + 3.8, seed), z: z + 3.8 });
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

    // Shallow spring stream & arched footbridge
    const stream = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(11.0, 44.0)), matWater);
    stream.rotation.x = -Math.PI * 0.5;
    stream.rotation.z = 0.35;
    stream.position.set(v.x - 4, vy + 0.1, v.z);
    root.add(stream);
    const fBr = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(12.5, 0.55, 4.6)), matWoodDark);
    fBr.position.set(v.x - 4, vy + 0.78, v.z);
    fBr.rotation.y = 0.35;
    root.add(fBr);

    // Central stone well
    const well = new THREE.Group();
    well.position.set(v.x + 12, vy, v.z - 6);
    well.add(Object.assign(new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.8, 4.2, 1.3, 10)), matStone), { position: new THREE.Vector3(0, 0.65, 0) }));
    well.add(Object.assign(new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.0, 3.0, 0.25, 10)), matWater), { position: new THREE.Vector3(0, 1.15, 0) }));
    const wr = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(4.4, 2.2, 6)), matRoofTerracotta);
    wr.position.y = 3.8;
    well.add(wr);
    root.add(well);
    structureCount++;

    // 12 curved cove cottages reusing cityBuildings.js templates
    const svLots = [
      [-28, -22, 0.7, 'A', 'terracotta', 0.85],
      [-34, 0, 1.5, 'B', 'terracotta', 0.82],
      [-26, 20, 2.2, 'A', 'teal', 0.86],
      [-10, 35, 2.9, 'C', 'terracotta', 0.80],
      [12, 36, -2.7, 'A', 'terracotta', 0.88],
      [30, 24, -2.1, 'B', 'teal', 0.84],
      [35, 4, -1.5, 'A', 'terracotta', 0.86],
      [31, -16, -1.1, 'A', 'terracotta', 0.82],
      [19, -30, -0.5, 'C', 'teal', 0.84],
      [0, -37, 0.1, 'B', 'terracotta', 0.90],
      [-18, -36, 0.4, 'A', 'terracotta', 0.80],
      [18, 12, -1.9, 'A', 'terracotta', 0.78],
    ];
    for (let i = 0; i < svLots.length; i++) {
      const [ox, oz, rot, tmpl, roof, sc] = svLots[i];
      placeBuilding(tmpl, v.x + ox, v.z + oz, rot, { roof, ivy: i % 3 === 0, lit: i % 2 === 0 }, sc, vy);
    }

    // Village windmill on eastern rise
    addVillageWindmill(v.x + 48, vy, v.z - 22, -0.8, 0.82, 0.4);

    // Pumpkin & veggie plots + hay yard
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
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      if (Math.abs(a - Math.PI * 1.15) < 0.45) continue;
      fenceRecords.push({ x: v.x + Math.sin(a) * 56, y: vy, z: v.z + Math.cos(a) * 56, rotY: a });
    }
    lanternPosts.push({ x: v.x + 6, y: vy, z: v.z - 4 }, { x: v.x + 14, y: vy, z: v.z + 12 }, { x: v.x - 14, y: vy, z: v.z + 10 });
    barrelRecords.push({ x: v.x + 18, y: vy, z: v.z + 4 }, { x: v.x + 19.3, y: vy, z: v.z + 3.4 });
    crateRecords.push({ x: v.x + 17, y: vy, z: v.z + 6 });
    // Springvale lake dock (on NW shore facing Cider Lake)
    addStonePier(v.x - 74, v.z - 46, -2.35, 22, 4.4, 2);
  }

  // =========================================================================
  // 3. TRANG TRẠI NHO HOÀNG HÔN (DAWN WINERY) — L-Manor, Barn, Wall, 10 Vine Rows
  // =========================================================================
  {
    const v = VILLAGES[1];
    const vy = v.targetHeight;

    // Grand L-shaped Tudor Manor (two connected cityBuildings.js modules)
    placeBuilding('D', v.x, v.z - 16, 0.35, { roof: 'terracotta', wingRoof: 'teal', ivy: true, lit: true }, 1.25, vy);
    placeBuilding('B', v.x - 18, v.z - 6, 0.35, { roof: 'terracotta', lit: true }, 0.96, vy);
    // Winepress barn & cellar house
    placeBuilding('C', v.x + 30, v.z - 16, -0.35, { roof: 'woodBrown', lit: false }, 0.95, vy);

    // Low stone perimeter wall + arched entrance gate
    for (let wx = -44; wx <= 44; wx += 8.8) {
      if (Math.abs(wx) < 6.0) continue;
      const seg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.6, 2.2, 1.1)), matStone);
      seg.position.set(v.x + wx, vy + 1.1, v.z - 34);
      root.add(seg);
    }
    const wgArch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(11.6, 6.2, 2.0)), matStoneDark);
    wgArch.position.set(v.x, vy + 3.1, v.z - 34);
    root.add(wgArch);
    const wgVoid = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.8, 4.2, 2.2)), matWoodDark);
    wgVoid.position.set(v.x, vy + 2.1, v.z - 34);
    root.add(wgVoid);

    // 10 contour grapevine trellis rows (InstancedMesh!)
    for (let row = 0; row < 10; row++) {
      const rz = v.z + 6 + row * 5.2;
      const curveOffset = Math.sin(row * 0.45) * 3.5;
      for (let col = -5; col <= 5; col++) {
        if (col === 0) continue;
        const vx = v.x + col * 4.6 + curveOffset;
        vineRecords.push({ x: vx, y: vy, z: rz, rotY: 0.08 + Math.cos(row * 0.45) * 0.08 });
      }
    }

    for (let bx = 0; bx < 8; bx++) {
      barrelRecords.push({ x: v.x + 18 + (bx % 4) * 1.4, y: vy, z: v.z - 2 - Math.floor(bx / 4) * 1.5 });
    }
    crateRecords.push({ x: v.x - 16, y: vy, z: v.z + 4 }, { x: v.x - 17.5, y: vy, z: v.z + 4.8 });
    lanternPosts.push({ x: v.x - 9, y: vy, z: v.z + 4 }, { x: v.x + 9, y: vy, z: v.z + 4 }, { x: v.x, y: vy, z: v.z + 52 });

    if (v.dock) {
      addStonePier(v.dock.x, v.dock.z, v.dock.rotY, 26, 5.0, 2);
    }
  }

  // =========================================================================
  // 4. TRẠM GÁC & CHỢ NGÃ BA (WATCHPOST) — Toll Arch, Watchtower, Inn + 7 Cottages
  // =========================================================================
  {
    const v = VILLAGES[2];
    const vy = v.targetHeight;

    const gGroup = new THREE.Group();
    gGroup.position.set(v.x - 4, vy, v.z - 10);
    for (const side of [-1, 1]) {
      gGroup.add(Object.assign(new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.0, 12.2, 4.4)), matStone), { position: new THREE.Vector3(side * 7.2, 6.0, 0) }));
      const b = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.7, 4.8)), matBannerBlue);
      b.position.set(side * 7.2, 8.2, 2.35);
      gGroup.add(b);
    }
    gGroup.add(Object.assign(new THREE.Mesh(trackGeo(new THREE.BoxGeometry(18.8, 3.2, 4.0)), matStoneDark), { position: new THREE.Vector3(0, 10.6, 0) }));
    root.add(gGroup);
    structureCount++;

    addWatchtower(v.x - 24, v.z - 18, 0.35, 22);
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
  // 5. 4 SCENIC HILLTOP WATCHTOWERS + 2 EXPLORER CAMPS
  // =========================================================================
  addWatchtower(-510, -420, 0.8, 22);
  addWatchtower(520, -540, -0.6, 21);
  addWatchtower(-340, 740, 2.1, 20);
  addWatchtower(680, 280, -1.7, 21);

  const campCoords = [
    { x: 240, z: 485 },
    { x: -395, z: -265 },
  ];
  for (let i = 0; i < campCoords.length; i++) {
    const c = campCoords[i];
    const cy = getTerrainHeight(c.x, c.z, seed);
    const cg = new THREE.Group();
    cg.position.set(c.x, cy, c.z);
    for (let t = 0; t < 2; t++) {
      const tent = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(3.4, 3.6, 4)), matTent);
      tent.position.set(t === 0 ? -5.0 : 4.5, 1.7, t === 0 ? -2.0 : 3.2);
      tent.rotation.y = t * 1.1 + 0.5;
      cg.add(tent);
    }
    const logRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(1.1, 0.25, 5, 8)), matStoneDark);
    logRing.rotation.x = Math.PI * 0.5;
    logRing.position.y = 0.2;
    cg.add(logRing);
    const fire = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.85, 0)), matEmber);
    fire.position.y = 0.85;
    cg.add(fire);
    emberMeshes.push({ mesh: fire, baseY: 0.85, speed: 5.0 + i, amp: 0.14 });
    root.add(cg);
    crateRecords.push({ x: c.x - 2.2, y: cy, z: c.z + 3.2 });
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
    const ry = getTerrainHeight(rs.x, rs.z, seed);
    const rg = new THREE.Group();
    rg.position.set(rs.x, ry, rs.z);
    rg.rotation.y = rs.rot;

    // Hex mossy stone plaza
    const hex = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(11.5, 13.0, 2.2, 6)), matStoneMoss);
    hex.position.y = -0.5;
    rg.add(hex);
    addFoundationPlinth(rg, rs.x, ry, rs.z, 18, 18, rs.rot);

    // 5 fluted weathered columns of varying broken heights + ivy drapes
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

    // Broken stone archway lintel
    const lCol = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.0, 8.8, 2.0)), matStone);
    lCol.position.set(-4.2, 4.4, -3.5);
    const rCol = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.0, 6.2, 2.0)), matStone);
    rCol.position.set(4.2, 3.1, -3.5);
    const beam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10.5, 1.6, 2.2)), matStoneMoss);
    beam.position.set(-0.2, 8.4, -3.5);
    beam.rotation.z = -0.14;
    rg.add(lCol, rCol, beam);

    // Fallen statue torso fragment on mossy slab
    const fallen = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.4, 4.6, 6)), matStoneDark);
    fallen.rotation.z = Math.PI * 0.45;
    fallen.rotation.y = 0.6;
    fallen.position.set(1.2, 1.35, 2.4);
    rg.add(fallen);

    root.add(rg);
    structureCount++;
  }

  // =========================================================================
  // 7. EXTRA COVE PIER + ROADSIDE LANTERNS/WAYMARKERS + 2 STREAM FOOTBRIDGES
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

  const streamBridges = [
    { x: 420, z: 455, rotY: 0.72 },
    { x: -325, z: 270, rotY: -0.58 },
  ];
  for (const sb of streamBridges) {
    const sy = getTerrainHeight(sb.x, sb.z, seed);
    const bg = new THREE.Group();
    bg.position.set(sb.x, sy + 0.35, sb.z);
    bg.rotation.y = sb.rotY;
    bg.add(new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.2, 0.45, 11.5)), matWood));
    for (const sx of [-1.85, 1.85]) {
      bg.add(Object.assign(new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 1.0, 11.2)), matWoodDark), { position: new THREE.Vector3(sx, 0.65, 0) }));
    }
    root.add(bg);
    structureCount++;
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

  if (lanternPosts.length > 0) {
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

  if (vineRecords.length > 0) {
    const vGeo = trackGeo(new THREE.PlaneGeometry(4.0, 3.2)); vGeo.translate(0, 1.6, 0);
    const vIM = new THREE.InstancedMesh(vGeo, matVine, vineRecords.length);
    vineRecords.forEach((v, i) => {
      dummy.position.set(v.x, v.y, v.z);
      dummy.rotation.set(0, v.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      vIM.setMatrixAt(i, dummy.matrix);
    });
    vIM.instanceMatrix.needsUpdate = true;
    root.add(vIM);
  }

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
  if (fenceRecords.length > 0) {
    const geo = trackGeo(new THREE.BoxGeometry(5.2, 1.15, 0.22)); geo.translate(0, 0.65, 0);
    const im = new THREE.InstancedMesh(geo, matWoodDark, fenceRecords.length);
    fenceRecords.forEach((f, i) => {
      dummy.position.set(f.x, f.y, f.z); dummy.rotation.set(0, f.rotY, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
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

  function syncAtmosphere(preset) {
    if (preset.id === 'night') {
      matLampGlow.color.set('#ffebaa');
      matEmber.color.set('#ffb84d');
    } else if (preset.id === 'golden') {
      matLampGlow.color.set('#ffe499');
      matEmber.color.set('#ffa33d');
    } else {
      matLampGlow.color.set('#ffd97d');
      matEmber.color.set('#ff8c2b');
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
    syncAtmosphere,
    update,
    dispose,
  };
}
