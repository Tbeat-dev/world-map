import * as THREE from 'three';
import { WORLD_POIS, POI_TYPES } from './worldData.js';
import { getTerrainHeight, SEA_LEVEL } from './terrain.js';
import { PROP_LOD_RADIUS } from './worldConfig.js';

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
      // Wooden watch platform (visible at medium-far distance)
      const legGeo = trackGeo(new THREE.BoxGeometry(0.45, 7.6, 0.45));
      for (const sx of [-1.8, 1.8]) {
        for (const sz of [-1.8, 1.8]) {
          const leg = new THREE.Mesh(legGeo, matWoodDark);
          leg.position.set(8.5 + sx, 3.0, -5 + sz);
          lGroup.add(leg);
        }
      }
      const deck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.0, 0.4, 5.0)), matWood);
      deck.position.set(8.5, 6.4, -5);
      lGroup.add(deck);
      const tRoof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(3.8, 2.8, 4)), matTentRed);
      tRoof.rotation.y = Math.PI * 0.25;
      tRoof.position.set(8.5, 9.6, -5);
      lGroup.add(tRoof);

      // 2 Cloth tents (landmarks)
      for (let t = 0; t < 2; t++) {
        const tx = t === 0 ? -7.5 : -2.5;
        const tz = t === 0 ? -4.5 : 8.5;
        const tent = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(4.2, 4.4, 4)), t === 0 ? matTentRed : matTentCream);
        tent.rotation.y = Math.PI * 0.25 + t * 0.5;
        tent.position.set(tx, 1.9, tz);
        lGroup.add(tent);
      }

      // Micro: sharpened wooden palisade ring with entrance gap
      const stakeGeo = trackGeo(new THREE.ConeGeometry(0.55, 4.2, 5));
      const stakeCount = 18;
      const stakeIM = new THREE.InstancedMesh(stakeGeo, matWoodDark, stakeCount);
      const dummy = new THREE.Object3D();
      let si = 0;
      for (let i = 0; i < 20 && si < stakeCount; i++) {
        const a = (i / 20) * Math.PI * 2;
        if (Math.abs(a - Math.PI * 0.5) < 0.45) continue; // open camp entrance
        dummy.position.set(Math.cos(a) * 15.5, 1.6, Math.sin(a) * 15.5);
        dummy.rotation.set(0, a, 0.08 * ((i % 2) * 2 - 1));
        dummy.scale.set(1, 0.9 + (i % 3) * 0.12, 1);
        dummy.updateMatrix();
        stakeIM.setMatrixAt(si++, dummy.matrix);
      }
      stakeIM.count = si;
      stakeIM.instanceMatrix.needsUpdate = true;
      mGroup.add(stakeIM);

      // Central campfire + treasure chest
      const logRing = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.1, 2.3, 0.5, 8)), matStoneDark);
      logRing.position.y = 0.2;
      mGroup.add(logRing);
      const fire = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(1.15, 0)), matFireGlow);
      fire.position.y = 1.2;
      mGroup.add(fire);
      flameItems.push({ mesh: fire, baseY: 1.2, speed: 5.5, amp: 0.25 });

      const chest = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 1.3, 1.4)), matWoodDark);
      chest.position.set(-5.0, 0.65, 2.5);
      chest.rotation.y = 0.5;
      mGroup.add(chest);
      const trim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.3, 0.25, 1.5)), matGold);
      trim.position.set(-5.0, 0.95, 2.5);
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
      // Iconic Tall Red-and-Cream Striped Lighthouse!
      const lhBaseY = Math.max(0.5, yBase);
      const lh = new THREE.Group();
      lh.position.set(-8, lhBaseY - yBase, -2);
      const bands = 6;
      for (let b = 0; b < bands; b++) {
        const rBot = 6.2 - b * 0.58;
        const rTop = 6.2 - (b + 1) * 0.58;
        const seg = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(rTop, rBot, 5.2, 10)),
          b % 2 === 0 ? matStripeCream : matStripeRed
        );
        seg.position.y = b * 5.2 + 1.8;
        lh.add(seg);
      }
      const lanternRing = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.5, 3.2, 1.2, 10)), matStoneDark);
      lanternRing.position.y = bands * 5.2 + 0.0;
      lh.add(lanternRing);
      const beacon = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.2, 2.2, 3.4, 8)), matBeaconGlow);
      beacon.position.y = bands * 5.2 + 2.2;
      lh.add(beacon);
      flameItems.push({ mesh: beacon, baseY: bands * 5.2 + 2.2, speed: 2.8, amp: 0.06 });
      const lhRoof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(3.8, 4.6, 10)), matStripeRed);
      lhRoof.position.y = bands * 5.2 + 6.0;
      lh.add(lhRoof);
      lGroup.add(lh);

      // Harbor keeper cottage next to lighthouse
      const house = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(9, 5.5, 7)), matStripeCream);
      house.position.set(12, 2.2, -8);
      lGroup.add(house);
      const hRoof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(6.8, 4.2, 4)), matStripeRed);
      hRoof.rotation.y = Math.PI * 0.25;
      hRoof.position.set(12, 6.8, -8);
      lGroup.add(hRoof);

      // Long Wooden Fishing Pier extending south into the bay!
      const pierY = SEA_LEVEL + 1.25 - yBase;
      const deck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.2, 0.55, 38)), matWood);
      deck.position.set(4, pierY, 26);
      lGroup.add(deck);
      for (const sx of [-3.0, 3.0]) {
        for (const sz of [10, 22, 34, 42]) {
          const post = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.32, 0.36, 7.2, 6)), matWoodDark);
          post.position.set(4 + sx, pierY - 2.6, sz);
          lGroup.add(post);
        }
      }

      // 2 Cute Low-Poly Sailboats bobbing beside the pier
      for (let s = 0; s < 2; s++) {
        const boat = new THREE.Group();
        boat.position.set(s === 0 ? -7.5 : 15.5, SEA_LEVEL + 0.5 - yBase, 34 + s * 10);
        boat.rotation.y = s === 0 ? 0.35 : -0.45;
        const hull = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.8, 1.4, 9.2)), matWood);
        boat.add(hull);
        const mast = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 8.8, 5)), matWoodDark);
        mast.position.set(0, 4.4, -0.4);
        boat.add(mast);
        const sail = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(4.6, 6.2)), matSail);
        sail.position.set(0, 4.8, 0.3);
        sail.rotation.y = 0.25;
        boat.add(sail);
        lGroup.add(boat);
        flameItems.push({ mesh: boat, baseY: SEA_LEVEL + 0.5 - yBase, speed: 1.6 + s * 0.3, amp: 0.22 });
      }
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
    for (const d of disposables) d.dispose();
  }

  return {
    group: root,
    syncAtmosphere,
    update,
    dispose,
    getCounts: () => ({ pois: WORLD_POIS.length }),
  };
}
