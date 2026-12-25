import * as THREE from 'three';
import { WORLD_POIS, POI_TYPES } from './worldData.js';
import { getTerrainHeight, findSafeFlatSpot, SEA_LEVEL } from './terrain.js';
import { PROP_LOD_RADIUS } from './worldConfig.js';
import { createCityBuildingLibrary } from './cityBuildings.js';

/**
 * Build all 10 Quest Points of Interest across the 1920x1920m continent:
 * - 3 Bandit Camps (sharpened palisade fences, cloth tents, wooden watchtower, glowing campfire, treasure chest)
 * - 2 Ancient Temple Ruins (broken column rings + glowing jade altar)
 * - 2 Dungeon / Cave Entrances (carved stone cliff portal, steps, 2 glowing torch braziers)
 * - 1 Coastal Harbor & Striped Lighthouse (red-cream striped tower, wooden pier, 2 sailboats)
 * - 1 Abandoned Stone Watchtower
 * - 1 Sacred Snow Peak Altar (ice-stone pillars + glowing turquoise Wind/Frost altar)
 *
 * ZERO external assets, ZERO PointLights — uses emissive / MeshBasicMaterial glows.
 * Large silhouettes (Lighthouse, Dungeon gates, Watchtower, Snow Altar) stay visible
 * to camera.far = 2800m; small micro-props (chests, fences, campfires, barrels) toggle
 * cleanly by distance (< PROP_LOD_RADIUS = 260m).
 */
export function createPOISystem(textures, seed = 4207) {
  const root = new THREE.Group();
  root.name = 'quest_pois_root';

  const landmarkGroup = new THREE.Group();
  landmarkGroup.name = 'pois_landmarks';
  root.add(landmarkGroup);

  const poiMicroGroups = []; // { x, z, group }
  const disposables = [];
  const trackGeo = (g) => { disposables.push(g); return g; };
  const trackMat = (m) => { disposables.push(m); return m; };
  const lib = createCityBuildingLibrary(textures);

  const placedCamps = [];
  let lighthouseKeeperCottageDetailed = false;
  let pierConnectedToShore = false;

  // Shared materials
  const matStone = trackMat(new THREE.MeshLambertMaterial({ map: textures.castleStone, color: 0xe6e0d2 }));
  const matStoneMoss = trackMat(new THREE.MeshLambertMaterial({ map: textures.castleStone, color: 0x9aa68f }));
  const matStoneDark = trackMat(new THREE.MeshLambertMaterial({ map: textures.castleStone, color: 0x6b6f6c }));
  const matWood = trackMat(new THREE.MeshLambertMaterial({ map: textures.bridgeWood, color: 0xc29e7a }));
  const matWoodDark = trackMat(new THREE.MeshLambertMaterial({ color: 0x5c3e26 }));
  const matTentRed = trackMat(new THREE.MeshLambertMaterial({ color: 0xb8493b, side: THREE.DoubleSide }));
  const matTentCream = trackMat(new THREE.MeshLambertMaterial({ color: 0xe8dcc2, side: THREE.DoubleSide }));
  const matSail = trackMat(new THREE.MeshLambertMaterial({
    map: textures.windmillSail,
    emissive: new THREE.Color('#fff3d4'),
    emissiveMap: textures.windmillSail,
    emissiveIntensity: 0.34,
    side: THREE.DoubleSide,
  }));
  const matStripeRed = trackMat(new THREE.MeshLambertMaterial({ color: 0xc94238 }));
  const matStripeCream = trackMat(new THREE.MeshLambertMaterial({ color: 0xf4ecda }));
  const matGold = trackMat(new THREE.MeshLambertMaterial({ color: 0xebd07f }));
  const matCaveDark = trackMat(new THREE.MeshBasicMaterial({ color: 0x10141a }));
  const matFireGlow = trackMat(new THREE.MeshBasicMaterial({ color: 0xffa63d }));
  const matJadeGlow = trackMat(new THREE.MeshBasicMaterial({ color: 0x45e8bf }));
  const matFrostGlow = trackMat(new THREE.MeshBasicMaterial({ color: 0x7ce6ff }));
  const matBeaconGlow = trackMat(new THREE.MeshBasicMaterial({ color: 0xfff0aa }));
  const matIceStone = trackMat(new THREE.MeshLambertMaterial({ color: 0xc8e0f0 }));

  const flameItems = []; // Animated pulsing glow meshes (campfires, altars, beacons)

  for (const poi of WORLD_POIS) {
    const yBase = getTerrainHeight(poi.x, poi.z, seed);
    const lGroup = new THREE.Group();
    lGroup.position.set(poi.x, yBase, poi.z);
    lGroup.name = `poi_${poi.id}`;
    landmarkGroup.add(lGroup);

    const mGroup = new THREE.Group();
    mGroup.position.set(poi.x, yBase, poi.z);
    mGroup.name = `poi_micro_${poi.id}`;
    root.add(mGroup);
    poiMicroGroups.push({ x: poi.x, z: poi.z, group: mGroup });

    if (poi.type === POI_TYPES.CAMP) {
      // Sample exact terrain height independently for every sub-object so nothing floats or sinks!
      const isSnowCamp = poi.biome === 'highland';
      const safeOrigin = findSafeFlatSpot(poi.x, poi.z, 64, 8, seed);
      const cx = safeOrigin.x;
      const cz = safeOrigin.z;
      const cBaseY = getTerrainHeight(cx, cz, seed);
      lGroup.position.set(cx, cBaseY, cz);
      mGroup.position.set(cx, cBaseY, cz);
      poiMicroGroups[poiMicroGroups.length - 1].x = cx;
      poiMicroGroups[poiMicroGroups.length - 1].z = cz;
      placedCamps.push({ id: poi.id, x: cx, z: cz, y: cBaseY });

      const localH = (ox, oz) => getTerrainHeight(cx + ox, cz + oz, seed) - cBaseY;

      // Wooden watch platform anchored per-leg into local terrain height
      const twX = 8.5;
      const twZ = -5.0;
      const twFloor = localH(twX, twZ);
      const deckY = twFloor + 6.4;
      for (const sx of [-1.8, 1.8]) {
        for (const sz of [-1.8, 1.8]) {
          const footY = localH(twX + sx, twZ + sz) - 1.2;
          const legH = Math.max(2.0, deckY - footY);
          const leg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.48, legH, 0.48)), matWoodDark);
          leg.position.set(twX + sx, footY + legH * 0.5, twZ + sz);
          lGroup.add(leg);
        }
      }
      const deck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.2, 0.45, 5.2)), matWood);
      deck.position.set(twX, deckY, twZ);
      lGroup.add(deck);
      for (const side of [-2.35, 2.35]) {
        const railA = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.0, 0.28, 0.24)), matWoodDark);
        railA.position.set(twX, deckY + 1.0, twZ + side);
        const railB = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.28, 5.0)), matWoodDark);
        railB.position.set(twX + side, deckY + 1.0, twZ);
        lGroup.add(railA, railB);
      }
      const postGeo = trackGeo(new THREE.BoxGeometry(0.32, 3.0, 0.32));
      for (const sx of [-2.2, 2.2]) {
        for (const sz of [-2.2, 2.2]) {
          const p = new THREE.Mesh(postGeo, matWoodDark);
          p.position.set(twX + sx, deckY + 1.5, twZ + sz);
          lGroup.add(p);
        }
      }
      const tRoof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(4.0, 2.8, 4)), matTentRed);
      tRoof.rotation.y = Math.PI * 0.25;
      tRoof.position.set(twX, deckY + 4.1, twZ);
      lGroup.add(tRoof);

      // 2 Grounded cloth tents (each sampled individually at its own terrain height!)
      const tentCoords = [
        { ox: -7.5, oz: -4.5, mat: matTentRed, rot: Math.PI * 0.25 },
        { ox: -2.8, oz: 8.2, mat: matTentCream, rot: Math.PI * 0.25 + 0.5 },
      ];
      for (const tc of tentCoords) {
        const ty = localH(tc.ox, tc.oz);
        const plinth = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.5, 4.1, 1.4, 4)), matWoodDark);
        plinth.rotation.y = tc.rot;
        plinth.position.set(tc.ox, ty - 0.55, tc.oz);
        lGroup.add(plinth);
        const tent = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(4.2, 4.4, 4)), tc.mat);
        tent.rotation.y = tc.rot;
        tent.position.set(tc.ox, ty + 2.0, tc.oz);
        lGroup.add(tent);
      }

      // Micro: tight grounded wooden fence with dual rails (NO sunken loose cone stakes!)
      const fenceR = 14.5;
      const segCount = 20;
      const fencePts = [];
      for (let i = 0; i < segCount; i++) {
        const a = (i / segCount) * Math.PI * 2;
        if (Math.abs(a - Math.PI * 0.5) < 0.36) {
          fencePts.push(null); // open camp entrance
          continue;
        }
        const fx = Math.cos(a) * fenceR;
        const fz = Math.sin(a) * fenceR;
        const fy = localH(fx, fz);
        fencePts.push({ x: fx, y: fy, z: fz });

        const post = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.24, 0.28, 3.6, 6)), matWoodDark);
        post.position.set(fx, fy + 0.65, fz); // extends 1.15m below ground!
        mGroup.add(post);
      }
      for (let i = 0; i < segCount; i++) {
        const p1 = fencePts[i];
        const p2 = fencePts[(i + 1) % segCount];
        if (!p1 || !p2) continue;
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const dz = p2.z - p1.z;
        const len = Math.hypot(dx, dz);
        const yaw = Math.atan2(dx, dz);
        const pitch = -Math.atan2(dy, len);
        for (const rh of [0.85, 1.65]) {
          const rail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.22, len + 0.2)), matWood);
          rail.position.set((p1.x + p2.x) * 0.5, (p1.y + p2.y) * 0.5 + rh, (p1.z + p2.z) * 0.5);
          rail.rotation.order = 'YXZ';
          rail.rotation.y = yaw;
          rail.rotation.x = pitch;
          mGroup.add(rail);
        }
      }

      // Grounded central campfire with cobblestone ring + clean melted snow disc on highland camp
      if (isSnowCamp) {
        const meltedMat = trackMat(new THREE.MeshLambertMaterial({ color: 0x5c5347 }));
        const meltDisc = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(3.8, 12)), meltedMat);
        meltDisc.rotation.x = -Math.PI * 0.5;
        meltDisc.position.set(0, 0.12, 0);
        mGroup.add(meltDisc);
      }
      for (let k = 0; k < 8; k++) {
        const ka = (k / 8) * Math.PI * 2;
        const sx = Math.cos(ka) * 1.85;
        const sz = Math.sin(ka) * 1.85;
        const stone = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(0.45, 0)), matStoneDark);
        stone.scale.set(1.1, 0.72, 1.0);
        stone.position.set(sx, localH(sx, sz) + 0.18, sz);
        mGroup.add(stone);
      }
      const fire = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(1.05, 0)), matFireGlow);
      fire.position.y = 1.05;
      mGroup.add(fire);
      flameItems.push({ mesh: fire, baseY: 1.05, speed: 5.5, amp: 0.22 });

      // Grounded treasure chest individually sampled
      const chX = -5.0;
      const chZ = 2.5;
      const chY = localH(chX, chZ);
      const chest = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 1.3, 1.4)), matWoodDark);
      chest.position.set(chX, chY + 0.6, chZ);
      chest.rotation.y = 0.5;
      mGroup.add(chest);
      const trim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.3, 0.25, 1.5)), matGold);
      trim.position.set(chX, chY + 0.9, chZ);
      trim.rotation.y = 0.5;
      mGroup.add(trim);
    } else if (poi.type === POI_TYPES.RUIN) {
      // Stepped stone ruin plinth
      const base = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(16, 17.5, 2.0, 10)), matStoneMoss);
      base.position.y = -0.3;
      lGroup.add(base);

      // Ring of 8 weathered / broken temple columns
      const colCount = 8;
      for (let i = 0; i < colCount; i++) {
        const a = (i / colCount) * Math.PI * 2;
        const broken = i % 3 === 1;
        const h = broken ? 4.2 + (i % 2) * 2.0 : 9.8;
        const col = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.95, 1.15, h, 7)), matStoneMoss);
        col.position.set(Math.cos(a) * 12.2, h * 0.5 + 0.2, Math.sin(a) * 12.2);
        if (broken) col.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.14;
        lGroup.add(col);

        if (!broken) {
          const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.5, 0.8, 2.5)), matStone);
          cap.position.set(Math.cos(a) * 12.2, h + 0.4, Math.sin(a) * 12.2);
          lGroup.add(cap);
        }
      }

      // Glowing jade ancient altar crystal floating above pedestal
      const ped = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.4, 3.0, 2.4, 6)), matStone);
      ped.position.y = 1.6;
      lGroup.add(ped);
      const crystal = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(1.5, 0)), matJadeGlow);
      crystal.position.y = 4.9;
      lGroup.add(crystal);
      flameItems.push({ mesh: crystal, baseY: 4.9, speed: 2.1, amp: 0.45, spin: true });
    } else if (poi.type === POI_TYPES.DUNGEON) {
      // Deeply anchored stone cliff portal facing South/Valley!
      const isSnowCave = poi.biome === 'highland';
      const rotY = poi.x < 0 ? 1.15 : -0.22;
      lGroup.rotation.y = rotY;
      mGroup.rotation.y = rotY;

      const caveWallMat = isSnowCave
        ? trackMat(new THREE.MeshLambertMaterial({ map: textures.castleStone, color: 0x768594 }))
        : matStoneMoss;
      const caveTrimMat = isSnowCave
        ? trackMat(new THREE.MeshLambertMaterial({ map: textures.castleStone, color: 0x9aa8b5 }))
        : matStone;
      const snowCapMat = trackMat(new THREE.MeshLambertMaterial({ color: 0xe6eff7 }));

      // Rear rock vault extending ~10m deep into mountainside & 8m downward (ZERO floating!)
      const backVault = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(24, 24, 18)), caveWallMat);
      backVault.position.set(0, 4.5, -8.8);
      lGroup.add(backVault);

      if (isSnowCave) {
        // Thick snow mantle crowning cave roof & flanking boulder shoulders
        const roofSnow = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(22.5, 2.2, 16.5)), snowCapMat);
        roofSnow.position.set(0, 15.8, -6.5);
        roofSnow.rotation.x = 0.08;
        lGroup.add(roofSnow);
      }

      // Flanking sculpted boulders burying side seams smoothly into cliff slope
      const boulderGeo = trackGeo(new THREE.DodecahedronGeometry(1.0, 0));
      const boulderSpecs = [
        [-11.8, 3.2, -1.8, 6.2, 7.8, 5.8],
        [11.8, 3.0, -2.0, 6.0, 7.4, 5.6],
        [-9.2, 1.4, 2.6, 4.2, 3.6, 3.8],
        [9.4, 1.6, 2.4, 4.4, 3.8, 4.0],
      ];
      for (const [bx, by, bz, sx, sy, sz] of boulderSpecs) {
        const b = new THREE.Mesh(boulderGeo, caveWallMat);
        b.position.set(bx, by, bz);
        b.scale.set(sx, sy, sz);
        b.rotation.set(0.18, bx * 0.11, -0.14);
        lGroup.add(b);
        if (isSnowCave) {
          const cap = new THREE.Mesh(boulderGeo, snowCapMat);
          cap.position.set(bx, by + sy * 0.72, bz);
          cap.scale.set(sx * 0.85, sy * 0.28, sz * 0.82);
          lGroup.add(cap);
        }
      }

      // Massive flanking carved pillars sunk deeply below threshold
      for (const sx of [-6.8, 6.8]) {
        const pillar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.0, 18.5, 4.8)), caveTrimMat);
        pillar.position.set(sx, 3.4, 0.5);
        lGroup.add(pillar);
        const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.8, 1.6, 5.4)), isSnowCave ? snowCapMat : matStoneMoss);
        cap.position.set(sx, 12.8, 0.5);
        lGroup.add(cap);
      }

      // Heavy lintel pediment + arched keystone
      const lintel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(19.2, 4.0, 5.2)), caveTrimMat);
      lintel.position.set(0, 12.4, 0.5);
      lGroup.add(lintel);
      if (isSnowCave) {
        const lSnow = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(19.4, 1.1, 5.0)), snowCapMat);
        lSnow.position.set(0, 14.8, 0.5);
        lGroup.add(lSnow);
      }
      const crest = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(1.4, 0)), matFrostGlow);
      crest.position.set(0, 14.5, 2.5);
      lGroup.add(crest);

      // Deep shaded cave portal void (cool charcoal-slate instead of harsh void black)
      const portalMat = trackMat(new THREE.MeshBasicMaterial({ color: isSnowCave ? 0x162230 : 0x181c18 }));
      const portalVoid = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(9.6, 10.6, 1.8)), portalMat);
      portalVoid.position.set(0, 4.4, 0.35);
      lGroup.add(portalVoid);

      // Broad stone entrance stairs reaching smoothly down into SDF dirt trail
      for (let s = 0; s < 5; s++) {
        const st = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(13.6, 1.4, 2.6)), caveTrimMat);
        st.position.set(0, -0.15 - s * 0.42, 2.8 + s * 2.1);
        lGroup.add(st);
      }

      // 2 Warm glowing emissive torches flanking dungeon gate (ZERO PointLights!)
      for (const sx of [-7.8, 7.8]) {
        const brazier = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.95, 0.62, 3.6, 6)), caveWallMat);
        brazier.position.set(sx, 1.2, 5.6);
        mGroup.add(brazier);
        const flame = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.92, 0)), matFireGlow);
        flame.position.set(sx, 3.45, 5.6);
        mGroup.add(flame);
        flameItems.push({ mesh: flame, baseY: 3.45, speed: 6.0, amp: 0.22 });
      }
    } else if (poi.type === POI_TYPES.HARBOR) {
      // Iconic Upgraded Red-and-Cream Striped Lighthouse with octagonal plinth, door, spiral windows, balcony & framed lantern!
      const lhBaseY = Math.max(0.8, yBase);
      const lhLocalY = lhBaseY - yBase;
      const lh = new THREE.Group();
      lh.position.set(-10, lhLocalY, -4);

      // Octagonal masonry plinth sunk 4.5m deep into coastal rock
      const plinth = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(7.2, 8.2, 6.2, 8)), matStoneDark);
      plinth.position.y = -1.8;
      lh.add(plinth);
      const plinthTrim = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(7.4, 7.4, 0.7, 8)), matStone);
      plinthTrim.position.y = 1.4;
      lh.add(plinthTrim);

      // Arched wooden entry door with mini pitched roof porch facing courtyard
      const doorFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 3.8, 1.8)), matStone);
      doorFrame.position.set(0, 3.0, 6.3);
      lh.add(doorFrame);
      const doorLeaf = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.7, 3.0, 0.5)), matWoodDark);
      doorLeaf.position.set(0, 2.6, 7.1);
      lh.add(doorLeaf);
      const porchRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.4, 0.4, 2.4)), matStripeRed);
      porchRoof.rotation.x = 0.28;
      porchRoof.position.set(0, 5.0, 6.7);
      lh.add(porchRoof);
      const step = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.6, 0.7, 1.8)), matStone);
      step.position.set(0, 1.2, 7.6);
      lh.add(step);

      // 6 tapered striped segments + spiral ascending recessed windows
      const bands = 6;
      const matWinFrame = matStoneDark;
      const matWinGlow = trackMat(new THREE.MeshBasicMaterial({ color: 0xffe49e }));
      for (let b = 0; b < bands; b++) {
        const rBot = 6.2 - b * 0.56;
        const rTop = 6.2 - (b + 1) * 0.56;
        const seg = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(rTop, rBot, 5.0, 12)),
          b % 2 === 0 ? matStripeCream : matStripeRed
        );
        seg.position.y = b * 5.0 + 3.9;
        lh.add(seg);

        // Spiral ascending window on each band
        const wAng = b * 0.92 + 0.35;
        const wR = (rBot + rTop) * 0.5 - 0.05;
        const wy = b * 5.0 + 4.1;
        const winGroup = new THREE.Group();
        winGroup.position.set(Math.sin(wAng) * wR, wy, Math.cos(wAng) * wR);
        winGroup.rotation.y = wAng;
        const wf = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 1.8, 0.4)), matWinFrame);
        const wp = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.75, 1.35, 0.46)), matWinGlow);
        winGroup.add(wf, wp);
        lh.add(winGroup);
      }

      // Stone observation balcony with octagonal railing & mullions
      const balY = bands * 5.0 + 1.4;
      const balcony = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(4.4, 3.3, 1.2, 8)), matStoneDark);
      balcony.position.y = balY;
      lh.add(balcony);
      const railGeo = trackGeo(new THREE.BoxGeometry(0.24, 1.3, 0.24));
      for (let r = 0; r < 8; r++) {
        const ra = (r / 8) * Math.PI * 2;
        const nextA = ((r + 1) / 8) * Math.PI * 2;
        const rx = Math.sin(ra) * 4.05;
        const rz = Math.cos(ra) * 4.05;
        const post = new THREE.Mesh(railGeo, matStoneDark);
        post.position.set(rx, balY + 1.15, rz);
        lh.add(post);
        const nx = Math.sin(nextA) * 4.05;
        const nz = Math.cos(nextA) * 4.05;
        const rLen = Math.hypot(nx - rx, nz - rz);
        const bar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(rLen + 0.12, 0.22, 0.24)), matStone);
        bar.position.set((rx + nx) * 0.5, balY + 1.75, (rz + nz) * 0.5);
        bar.rotation.y = -Math.atan2(nz - rz, nx - rx);
        lh.add(bar);
      }

      // Glazed lantern room with 8 dark iron mullions surrounding warm emissive glow (ZERO PointLight!)
      const beacon = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.15, 2.15, 3.6, 8)), matBeaconGlow);
      beacon.position.y = balY + 2.45;
      lh.add(beacon);
      flameItems.push({ mesh: beacon, baseY: balY + 2.45, speed: 2.2, amp: 0.05 });
      for (let m = 0; m < 8; m++) {
        const ma = (m / 8) * Math.PI * 2 + Math.PI / 8;
        const mullion = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 3.85, 0.24)), matStoneDark);
        mullion.position.set(Math.sin(ma) * 2.38, balY + 2.45, Math.cos(ma) * 2.38);
        lh.add(mullion);
      }
      const lanternCap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.9, 2.9, 0.55, 8)), matStoneDark);
      lanternCap.position.y = balY + 4.45;
      lh.add(lanternCap);
      const lhRoof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(3.4, 4.4, 10)), matStripeRed);
      lhRoof.position.y = balY + 6.8;
      lh.add(lhRoof);
      const finial = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.38, 6, 6)), matGold);
      finial.position.y = balY + 9.2;
      lh.add(finial);
      lGroup.add(lh);

      // Detailed Tudor/Stone Keeper Cottage reusing cityBuildings.js (door, lit windows, chimney, timber framing, terracotta roof!)
      const keeperBuilt = lib.buildLHouseB({ roof: 'terracotta', ivy: true, lit: true });
      const kGroup = keeperBuilt.group;
      const kOx = 13.5;
      const kOz = -10.0;
      const kY = getTerrainHeight(poi.x + kOx, poi.z + kOz, seed) - yBase;
      kGroup.position.set(kOx, kY, kOz);
      kGroup.rotation.y = -0.35;
      kGroup.scale.setScalar(0.92);
      const kPlinth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(11.6, 6.2, 10.2)), matStoneDark);
      kPlinth.position.set(0, -3.0, 0);
      kGroup.add(kPlinth);
      // Stone chimney & front porch awning
      const chimney = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.4, 8.6, 1.4)), matStone);
      chimney.position.set(-3.6, 4.8, -2.6);
      kGroup.add(chimney);
      const cPorch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.2, 0.35, 2.2)), matWoodDark);
      cPorch.position.set(0.8, 3.1, 4.8);
      cPorch.rotation.x = 0.25;
      kGroup.add(cPorch);
      lGroup.add(kGroup);
      lighthouseKeeperCottageDetailed = true;

      // Courtyard stone path apron & keeper cottage barrels/crates/lantern
      const courtPad = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(28, 0.45, 18)), matStone);
      courtPad.position.set(2, -0.08, -2);
      lGroup.add(courtPad);
      const barrelGeo = trackGeo(new THREE.CylinderGeometry(0.55, 0.52, 1.25, 7));
      for (const [bx, bz] of [[7.2, -2.2], [8.5, -2.6], [7.9, -1.3], [16.5, -3.5]]) {
        const bar = new THREE.Mesh(barrelGeo, matWoodDark);
        bar.position.set(bx, 0.65, bz);
        mGroup.add(bar);
      }
      const crateGeo = trackGeo(new THREE.BoxGeometry(1.15, 1.05, 1.15));
      for (const [cx, cz] of [[15.2, -2.6], [16.4, -2.0]]) {
        const cr = new THREE.Mesh(crateGeo, matWood);
        cr.position.set(cx, 0.52, cz);
        mGroup.add(cr);
      }

      // Seamless Shore-Connected Wooden Pier + Approach Ramp + Deep Pilings (-5.0m below SEA_LEVEL!)
      const pierY = SEA_LEVEL + 1.35 - yBase;
      const pierX = 4.0;
      // Approach ramp sloping smoothly from stone courtyard (z=4, y=0.1) straight onto pier deck (z=12)
      const rampLen = 10.5;
      const rampDy = pierY - 0.12;
      const ramp = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.0, 0.55, rampLen)), matWood);
      ramp.position.set(pierX, (0.12 + pierY) * 0.5, 7.2);
      ramp.rotation.x = -Math.atan2(rampDy, rampLen);
      lGroup.add(ramp);
      // Stone abutment anchoring pier head into dry shoreline
      const abutment = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.2, 5.5, 4.4)), matStoneDark);
      abutment.position.set(pierX, -2.2, 4.2);
      lGroup.add(abutment);

      // Main timber pier extending south into deep harbor water
      const deckLen = 36.0;
      const deck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.4, 0.55, deckLen)), matWood);
      deck.position.set(pierX, pierY, 29.0);
      lGroup.add(deck);
      pierConnectedToShore = true;

      // Pilings sunk strictly to SEA_LEVEL - 5.0m
      const pileTopY = pierY + 0.9;
      const pileBotY = SEA_LEVEL - 5.0 - yBase;
      const pileH = Math.max(5.5, pileTopY - pileBotY);
      const pileGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.36, pileH, 6));
      for (const sx of [-3.2, 3.2]) {
        for (const sz of [14, 22, 30, 38, 45]) {
          const post = new THREE.Mesh(pileGeo, matWoodDark);
          post.position.set(pierX + sx, pileBotY + pileH * 0.5, sz);
          lGroup.add(post);
        }
      }
      // Harbor bollards, coiled mooring ropes, crates, barrels & glowing dock lanterns (ZERO PointLights!)
      const bollardGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.32, 0.95, 6));
      const ropeGeo = trackGeo(new THREE.TorusGeometry(0.38, 0.11, 5, 8));
      for (const [bx, bz] of [[pierX - 3.1, 20], [pierX + 3.1, 26], [pierX - 3.1, 34], [pierX + 3.1, 42]]) {
        const bol = new THREE.Mesh(bollardGeo, matStoneDark);
        bol.position.set(bx, pierY + 0.55, bz);
        lGroup.add(bol);
        const rope = new THREE.Mesh(ropeGeo, matTentCream);
        rope.rotation.x = Math.PI * 0.5;
        rope.position.set(bx, pierY + 0.38, bz);
        mGroup.add(rope);
      }
      for (const [lx, lz] of [[pierX - 3.2, 14], [pierX + 3.2, 38]]) {
        const lPost = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14, 0.18, 3.8, 5)), matWoodDark);
        lPost.position.set(lx, pierY + 1.9, lz);
        lGroup.add(lPost);
        const lHead = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.58, 0.72, 0.58)), matBeaconGlow);
        lHead.position.set(lx, pierY + 4.0, lz);
        lGroup.add(lHead);
      }
      const pierCrate = new THREE.Mesh(crateGeo, matWood);
      pierCrate.position.set(pierX - 1.9, pierY + 0.78, 18.5);
      const pierBarrel = new THREE.Mesh(barrelGeo, matWoodDark);
      pierBarrel.position.set(pierX + 1.9, pierY + 0.9, 24.0);
      mGroup.add(pierCrate, pierBarrel);

      // 2 Sailboats moored snugly beside the pier (NO floating far away, NO sail clipping tower!)
      const boatSpecs = [
        { x: pierX - 6.8, z: 28.0, rot: 0.08 },
        { x: pierX + 6.8, z: 36.0, rot: -0.06 },
      ];
      boatSpecs.forEach((bs, s) => {
        const boat = new THREE.Group();
        boat.position.set(bs.x, SEA_LEVEL + 0.45 - yBase, bs.z);
        boat.rotation.y = bs.rot;
        const hull = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.4, 1.35, 8.6)), matWoodDark);
        boat.add(hull);
        const deckIn = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.8, 0.4, 7.6)), matWood);
        deckIn.position.y = 0.55;
        boat.add(deckIn);
        const bow = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.9, 2.2, 4)), matWoodDark);
        bow.rotation.x = Math.PI * 0.5;
        bow.rotation.y = Math.PI * 0.25;
        bow.position.set(0, 0.15, 5.1);
        boat.add(bow);
        const mast = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.16, 0.2, 8.4, 5)), matWoodDark);
        mast.position.set(0, 4.4, -0.3);
        boat.add(mast);
        const sail = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(4.2, 5.8)), matSail);
        sail.position.set(0, 4.8, 0.3);
        sail.rotation.y = s === 0 ? 0.28 : -0.24;
        boat.add(sail);
        lGroup.add(boat);
        flameItems.push({ mesh: boat, baseY: SEA_LEVEL + 0.45 - yBase, speed: 1.5 + s * 0.25, amp: 0.16 });
      });

      // Coastal granite boulders hugging headland cliff edge
      const rockGeo = trackGeo(new THREE.DodecahedronGeometry(1.0, 0));
      const rockCoords = [
        [-22, 8, 5.2, 3.8, 4.6], [-26, 2, 4.4, 3.2, 3.9], [-18, -18, 4.8, 3.5, 4.2],
        [24, 6, 4.6, 3.4, 4.1], [28, -4, 5.4, 4.0, 4.8], [-11, 14, 3.4, 2.6, 3.2],
        [15, 11, 3.8, 2.9, 3.5], [20, 16, 3.2, 2.4, 3.0],
      ];
      rockCoords.forEach(([rx, rz, sx, sy, sz], ri) => {
        const rock = new THREE.Mesh(rockGeo, matStoneDark);
        const ry = getTerrainHeight(poi.x + rx, poi.z + rz, seed) - yBase;
        rock.position.set(rx, ry + sy * 0.15, rz);
        rock.scale.set(sx, sy, sz);
        rock.rotation.set(ri * 0.2, ri * 0.9, -ri * 0.15);
        lGroup.add(rock);
      });
    } else if (poi.type === POI_TYPES.TOWER) {
      // Abandoned leaning stone watchtower overlooking western highland
      const shaft = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(4.8, 5.8, 22, 8)), matStoneMoss);
      shaft.position.y = 9.5;
      shaft.rotation.z = 0.06;
      lGroup.add(shaft);
      const crown = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(5.6, 5.0, 2.2, 8)), matStoneDark);
      crown.position.set(-0.6, 20.6, 0);
      crown.rotation.z = 0.06;
      lGroup.add(crown);
      // Partial broken wooden roof rafters
      const ruinCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.2, 0.5, 4.4)), matWoodDark);
      ruinCap.position.set(-1.4, 21.8, 1.1);
      ruinCap.rotation.set(0.22, 0.3, -0.18);
      lGroup.add(ruinCap);
    } else if (poi.type === POI_TYPES.ALTAR) {
      // Sacred Snow Peak Altar crowning the highest ~96m Northern Peak!
      const dais = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(14, 17, 3.2, 10)), matIceStone);
      dais.position.y = -0.5;
      lGroup.add(dais);
      const inner = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(8.5, 10.5, 2.2, 8)), matStone);
      inner.position.y = 1.6;
      lGroup.add(inner);

      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const spire = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.6, 10.5 + (i % 2) * 3.5, 5)), matIceStone);
        spire.position.set(Math.cos(a) * 11.2, 5.5, Math.sin(a) * 11.2);
        spire.rotation.z = -Math.cos(a) * 0.12;
        spire.rotation.x = Math.sin(a) * 0.12;
        lGroup.add(spire);
      }

      const orb = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(2.6, 0)), matFrostGlow);
      orb.position.y = 7.2;
      lGroup.add(orb);
      flameItems.push({ mesh: orb, baseY: 7.2, speed: 1.8, amp: 0.65, spin: true });
    }
  }

  function syncAtmosphere(preset) {
    if (preset.id === 'night') {
      matFireGlow.color.set('#ffcf66');
      matJadeGlow.color.set('#59ffcf');
      matFrostGlow.color.set('#9ef0ff');
      matBeaconGlow.color.set('#fff5bd');
    } else if (preset.id === 'golden') {
      matFireGlow.color.set('#ffbe52');
      matJadeGlow.color.set('#4debc2');
      matFrostGlow.color.set('#8ae8ff');
      matBeaconGlow.color.set('#ffea99');
    } else {
      matFireGlow.color.set('#ffa63d');
      matJadeGlow.color.set('#45e8bf');
      matFrostGlow.color.set('#7ce6ff');
      matBeaconGlow.color.set('#fff0aa');
    }
  }

  function update(elapsedTime, camPos) {
    // Animate bobbing/pulsing altar crystals, campfires & harbor sailboats
    for (let i = 0; i < flameItems.length; i++) {
      const f = flameItems[i];
      f.mesh.position.y = f.baseY + Math.sin(elapsedTime * f.speed + i * 1.3) * f.amp;
      if (f.spin) f.mesh.rotation.y = elapsedTime * 0.8 + i;
    }

    // Distance LOD for micro-props inside each POI (< PROP_LOD_RADIUS = 260m)
    if (camPos) {
      for (let i = 0; i < poiMicroGroups.length; i++) {
        const entry = poiMicroGroups[i];
        const d = Math.hypot(camPos.x - entry.x, camPos.z - entry.z);
        entry.group.visible = d < PROP_LOD_RADIUS;
      }
    }
  }

  function dispose() {
    lib.dispose?.();
    for (const d of disposables) d.dispose();
  }

  return {
    group: root,
    syncAtmosphere,
    update,
    dispose,
    audit: {
      lighthouseKeeperCottageDetailed,
      pierConnectedToShore,
      placedCamps,
    },
    getCounts: () => ({ pois: WORLD_POIS.length }),
  };
}
