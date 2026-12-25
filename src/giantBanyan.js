import * as THREE from 'three';
import { WINDRISE_TREE } from './settlements.js';
import { getTerrainHeight } from './terrain.js';
import { PROP_LOD_RADIUS } from './worldConfig.js';

function seededHash(i) {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Creates a foliage material with gentle vertex wind sway + alphaTest crisp pixel edges.
 * Zero external assets, zero PointLights.
 */
function createBanyanFoliageMaterial(map, tintHex, phaseUniforms) {
  const mat = new THREE.MeshLambertMaterial({
    map,
    color: tintHex,
    alphaTest: 0.45,
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = phaseUniforms.uTime;
    shader.uniforms.uWind = phaseUniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uWind;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 iw = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        #else
          vec3 iw = vec3(0.0);
        #endif
        float gust = sin(uTime * 1.45 + iw.x * 0.09 + iw.z * 0.07 + position.y * 0.4) * 0.55;
        float flutter = cos(uTime * 2.6 + iw.z * 0.17 + position.x * 0.5) * 0.22;
        transformed.x += (gust + flutter) * (0.28 + 0.72 * uWind);
        transformed.z += (flutter * 0.9) * (0.28 + 0.72 * uWind);`
      );
  };
  return mat;
}

/**
 * Builds the Hero Giant Banyan Sanctuary at WINDRISE_TREE (365, 580):
 * - ~88m tall, ~132m canopy diameter, ~19m gnarled flared trunk
 * - 8 sweeping TubeGeometry buttress roots sunk 8m deep below ground
 * - 12 arching main boughs reaching 42–60m outward + secondary limbs
 * - 48 aerial prop roots (InstancedMesh: 18 planted columns + 30 swaying curtains)
 * - 216 instanced pixel foliage clusters arranged in 4 lush sunlit vertical tiers
 * - R = 62m baked contact_ao_disc beneath canopy
 * - Mossy octagonal Wind God Shrine w/ glowing jade crystal & 4 warm stone lanterns
 * - Red silk wish ribbons & glowing paper lanterns (InstancedMesh)
 * - Curving turquoise spring + arched wooden bridge + stone bench + mossy boulders
 * - Drifting fireflies & falling leaf petals (THREE.Points)
 *
 * ZERO Math.random(). ZERO PointLights. 60 FPS InstancedMesh batching.
 */
export function createGiantBanyan(textures, seed = 1337) {
  const root = new THREE.Group();
  root.name = 'hero_giant_banyan_sanctuary';

  const wx = WINDRISE_TREE.x;
  const wz = WINDRISE_TREE.z;
  const wy = getTerrainHeight(wx, wz, seed);
  root.position.set(wx, wy, wz);

  const microGroup = new THREE.Group();
  microGroup.name = 'banyan_micro_props';
  root.add(microGroup);

  const disposables = [];
  const trackGeo = (g) => { disposables.push(g); return g; };
  const trackMat = (m) => { disposables.push(m); return m; };

  const phaseUniforms = {
    uTime: { value: 0 },
    uWind: { value: 0.7 },
  };

  // Materials
  const matBark = trackMat(new THREE.MeshLambertMaterial({ map: textures.bark, color: 0x8f7154 }));
  const matBarkDark = trackMat(new THREE.MeshLambertMaterial({ map: textures.bark, color: 0x6d523a }));
  const matAerialRoot = trackMat(new THREE.MeshLambertMaterial({ map: textures.bark, color: 0x99795b }));
  const matStone = trackMat(new THREE.MeshLambertMaterial({ map: textures.city_wall_stone, color: 0xc2c8c2 }));
  const matStoneMoss = trackMat(new THREE.MeshLambertMaterial({ map: textures.city_wall_stone, color: 0x8ba182 }));
  const matStoneDark = trackMat(new THREE.MeshLambertMaterial({ map: textures.city_wall_stone, color: 0x707b73 }));
  const matWood = trackMat(new THREE.MeshLambertMaterial({ map: textures.bridgeWood, color: 0xb9966f }));
  const matSpring = trackMat(new THREE.MeshBasicMaterial({ color: 0x4cc4c7, transparent: true, opacity: 0.9 }));
  const matJade = trackMat(new THREE.MeshBasicMaterial({ color: 0x5df2c8 }));
  const matLanternGlow = trackMat(new THREE.MeshBasicMaterial({ color: 0xffe08a }));
  const matRibbonRed = trackMat(new THREE.MeshBasicMaterial({ color: 0xcf3834, side: THREE.DoubleSide }));
  const matPaperLantern = trackMat(new THREE.MeshBasicMaterial({ color: 0xffd275 }));
  const matLeaf = trackMat(createBanyanFoliageMaterial(textures.landmarkLeaf || textures.broadleaf, 0xffffff, phaseUniforms));
  const matAODisc = trackMat(new THREE.MeshBasicMaterial({
    map: textures.contact_ao_disc,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  }));

  // Broad canopy contact shadow disc (R = 62m)
  const aoDisc = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(124, 124)), matAODisc);
  aoDisc.rotation.x = -Math.PI * 0.5;
  aoDisc.position.y = 0.14;
  root.add(aoDisc);

  // =========================================================================
  // 1. MASSIVE GNARLED 19m TRUNK + 8 DEEP TUBEGEOMETRY BUTTRESS ROOTS
  // =========================================================================
  {
    // Main central column rising from -8m deep up to ~48m fork
    const mainTrunkGeo = trackGeo(new THREE.CylinderGeometry(6.8, 10.2, 56, 12, 6));
    const p = mainTrunkGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i);
      const vy = p.getY(i);
      const vz = p.getZ(i);
      const a = Math.atan2(vz, vx);
      const hNorm = (vy + 28) / 56;
      const flute = 1.0 + Math.sin(a * 7 + hNorm * 2.2) * 0.14 + Math.cos(a * 4 - hNorm * 3.0) * 0.08;
      const flare = hNorm < 0.25 ? 1.0 + Math.pow((0.25 - hNorm) / 0.25, 2) * 0.38 : 1.0;
      const twist = hNorm * 0.55;
      const rx = vx * Math.cos(twist) - vz * Math.sin(twist);
      const rz = vx * Math.sin(twist) + vz * Math.cos(twist);
      p.setX(i, rx * flute * flare);
      p.setZ(i, rz * flute * flare);
    }
    mainTrunkGeo.computeVertexNormals();
    const mainTrunk = new THREE.Mesh(mainTrunkGeo, matBark);
    mainTrunk.position.y = 20.0;
    root.add(mainTrunk);

    // 4 braided secondary trunk ribs hugging main column for rich ancient silhouette
    for (let r = 0; r < 4; r++) {
      const a = (r / 4) * Math.PI * 2 + 0.35;
      const ribPts = [
        new THREE.Vector3(Math.cos(a) * 11.2, -7.5, Math.sin(a) * 11.2),
        new THREE.Vector3(Math.cos(a + 0.12) * 9.0, 8.0, Math.sin(a + 0.12) * 9.0),
        new THREE.Vector3(Math.cos(a + 0.35) * 7.6, 26.0, Math.sin(a + 0.35) * 7.6),
        new THREE.Vector3(Math.cos(a + 0.55) * 6.0, 44.0, Math.sin(a + 0.55) * 6.0),
      ];
      const ribCurve = new THREE.CatmullRomCurve3(ribPts);
      const ribGeo = trackGeo(new THREE.TubeGeometry(ribCurve, 12, 2.35, 6, false));
      root.add(new THREE.Mesh(ribGeo, r % 2 === 0 ? matBarkDark : matBark));
    }

    // 8 sweeping buttress roots sunk 8m deep below ground level
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + (seededHash(i * 17 + 3) - 0.5) * 0.28;
      const reach = 19.0 + seededHash(i * 23 + 7) * 9.5;
      const hStart = 12.0 + seededHash(i * 31 + 11) * 9.0;
      const archLift = 1.6 + seededHash(i * 43 + 5) * 2.2;
      const bend = (seededHash(i * 59 + 1) - 0.5) * 0.35;
      const pts = [
        new THREE.Vector3(Math.cos(a) * 5.2, hStart, Math.sin(a) * 5.2),
        new THREE.Vector3(Math.cos(a + bend * 0.4) * (reach * 0.42), hStart * 0.36 + archLift, Math.sin(a + bend * 0.4) * (reach * 0.42)),
        new THREE.Vector3(Math.cos(a + bend * 0.8) * (reach * 0.78), 1.4, Math.sin(a + bend * 0.8) * (reach * 0.78)),
        new THREE.Vector3(Math.cos(a + bend) * reach, -8.0, Math.sin(a + bend) * reach),
      ];
      const curve = new THREE.CatmullRomCurve3(pts);
      const geo = trackGeo(new THREE.TubeGeometry(curve, 14, 1.9 + seededHash(i * 13) * 0.9, 6, false));
      root.add(new THREE.Mesh(geo, i % 2 === 0 ? matBarkDark : matBark));
    }
  }

  // =========================================================================
  // 2. 12 SWEEPING MAIN BOUGHS (42–60m) + 18 SECONDARY ARCHED LIMBS
  // =========================================================================
  const boughTips = [];
  const boughMidPoints = [];
  const hangingAnchors = [];
  {
    for (let i = 0; i < 12; i++) {
      const tier = i % 3; // 0: lower wide, 1: mid sweeping, 2: upper crown
      const a = (i / 12) * Math.PI * 2 + (seededHash(i * 41 + 9) - 0.5) * 0.22;
      const reach = tier === 0 ? 54 + seededHash(i * 19) * 8 : tier === 1 ? 46 + seededHash(i * 29) * 10 : 32 + seededHash(i * 37) * 10;
      const startY = tier === 0 ? 34 : tier === 1 ? 41 : 48;
      const peakY = tier === 0 ? 48 + seededHash(i * 11) * 5 : tier === 1 ? 61 + seededHash(i * 13) * 6 : 74 + seededHash(i * 17) * 7;
      const endY = tier === 0 ? 40 + seededHash(i * 7) * 6 : tier === 1 ? 54 + seededHash(i * 23) * 6 : 69 + seededHash(i * 31) * 6;
      const twist = (seededHash(i * 67) - 0.5) * 0.26;

      const p0 = new THREE.Vector3(Math.cos(a) * 3.5, startY, Math.sin(a) * 3.5);
      const p1 = new THREE.Vector3(Math.cos(a + twist * 0.35) * reach * 0.42, peakY, Math.sin(a + twist * 0.35) * reach * 0.42);
      const p2 = new THREE.Vector3(Math.cos(a + twist * 0.7) * reach * 0.78, (peakY + endY) * 0.52, Math.sin(a + twist * 0.7) * reach * 0.78);
      const p3 = new THREE.Vector3(Math.cos(a + twist) * reach, endY, Math.sin(a + twist) * reach);

      const curve = new THREE.CatmullRomCurve3([p0, p1, p2, p3]);
      const radius = tier === 0 ? 2.55 : tier === 1 ? 2.1 : 1.75;
      const geo = trackGeo(new THREE.TubeGeometry(curve, 14, radius, 6, false));
      root.add(new THREE.Mesh(geo, i % 2 === 0 ? matBark : matBarkDark));

      boughMidPoints.push(p1, p2);
      boughTips.push(p3);
      if (tier <= 1) {
        hangingAnchors.push(curve.getPoint(0.45), curve.getPoint(0.68), curve.getPoint(0.84));
      }

      // Secondary side fork on every bough for lush natural architecture
      const forkSide = i % 2 === 0 ? 1 : -1;
      const forkA = a + forkSide * (0.34 + seededHash(i * 71) * 0.24);
      const forkReach = reach * 0.88;
      const fp0 = curve.getPoint(0.5);
      const fp1 = new THREE.Vector3(Math.cos(forkA) * forkReach * 0.72, fp0.y + 5.5, Math.sin(forkA) * forkReach * 0.72);
      const fp2 = new THREE.Vector3(Math.cos(forkA) * forkReach, fp0.y + 2.5 + seededHash(i * 83) * 4, Math.sin(forkA) * forkReach);
      const fCurve = new THREE.CatmullRomCurve3([fp0, fp1, fp2]);
      const fGeo = trackGeo(new THREE.TubeGeometry(fCurve, 8, radius * 0.56, 5, false));
      root.add(new THREE.Mesh(fGeo, matBarkDark));
      boughTips.push(fp2);
      if (tier === 0) hangingAnchors.push(fCurve.getPoint(0.62));
    }
  }

  // =========================================================================
  // 3. 48 AERIAL PROP ROOTS (InstancedMesh: 18 grounded columns + 30 swaying curtains)
  // =========================================================================
  const dummy = new THREE.Object3D();
  const aerialRootMatrices = [];
  const swayingCurtainItems = [];
  const aerialGeo = trackGeo(new THREE.CylinderGeometry(0.42, 0.58, 1.0, 5));
  const curtainGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.08, 1.0, 4));
  let aerialRootCount = 0;

  // 18 thick structural prop roots reaching straight down into the earth (-2m to bough)
  for (let i = 0; i < 18; i++) {
    const src = hangingAnchors[i % hangingAnchors.length];
    const jitterX = (seededHash(i * 19 + 1) - 0.5) * 4.5;
    const jitterZ = (seededHash(i * 29 + 5) - 0.5) * 4.5;
    const rx = src.x + jitterX;
    const rz = src.z + jitterZ;
    // Keep shrine walkway on NW axis unobstructed
    if (Math.hypot(rx - (-16), rz - (-18)) < 11.0) continue;
    const topY = src.y - 1.2;
    const botY = -2.2;
    const h = Math.max(12, topY - botY);
    const thick = 0.72 + seededHash(i * 37) * 0.95;
    aerialRootMatrices.push({ x: rx, y: botY + h * 0.5, z: rz, sx: thick, sy: h, sz: thick, rotY: seededHash(i * 11) * 6.28 });
    aerialRootCount++;
  }
  const plantedIM = new THREE.InstancedMesh(aerialGeo, matAerialRoot, aerialRootMatrices.length);
  aerialRootMatrices.forEach((r, i) => {
    dummy.position.set(r.x, r.y, r.z);
    dummy.rotation.set(0, r.rotY, 0);
    dummy.scale.set(r.sx, r.sy, r.sz);
    dummy.updateMatrix();
    plantedIM.setMatrixAt(i, dummy.matrix);
  });
  plantedIM.instanceMatrix.needsUpdate = true;
  root.add(plantedIM);

  // 30 slender aerial curtain roots dangling & swaying gently under wind
  const curtainCount = 30;
  for (let i = 0; i < curtainCount; i++) {
    const src = hangingAnchors[(i * 2 + 1) % hangingAnchors.length];
    const jitterX = (seededHash(i * 53 + 7) - 0.5) * 10.0;
    const jitterZ = (seededHash(i * 61 + 3) - 0.5) * 10.0;
    const h = 11.0 + seededHash(i * 43 + 9) * 19.0;
    swayingCurtainItems.push({
      x: src.x + jitterX,
      topY: src.y - 0.8,
      z: src.z + jitterZ,
      h,
      thick: 0.9 + seededHash(i * 17) * 0.8,
      phase: seededHash(i * 23) * Math.PI * 2,
    });
    aerialRootCount++;
  }
  const curtainIM = new THREE.InstancedMesh(curtainGeo, matAerialRoot, curtainCount);
  curtainIM.instanceMatrix.needsUpdate = true;
  root.add(curtainIM);

  // =========================================================================
  // 4. 216 PIXEL FOLIAGE CLUSTERS (InstancedMesh, 4-tier sunlit Ghibli gradient!)
  // =========================================================================
  {
    const clusterGeo = trackGeo(new THREE.IcosahedronGeometry(1.0, 1));
    // Facet gentle organic puffs with slight flatten so silhouettes feel painterly
    const cp = clusterGeo.attributes.position;
    for (let i = 0; i < cp.count; i++) {
      const vx = cp.getX(i);
      const vy = cp.getY(i);
      const vz = cp.getZ(i);
      const puff = 0.88 + seededHash(i * 17 + 13) * 0.24;
      cp.setXYZ(i, vx * puff, vy * 0.68 * puff, vz * puff);
    }
    clusterGeo.computeVertexNormals();

    const tiersPalette = [
      new THREE.Color('#2d6b42'), // Tier 0 deep canopy underside shade
      new THREE.Color('#3f8e48'), // Tier 1 lush mid-lower emerald
      new THREE.Color('#5fb24f'), // Tier 2 bright sunlit Ghibli green
      new THREE.Color('#91cf5c'), // Tier 3 golden-kissed upper crown highlight
    ];

    const records = [];
    const pushCluster = (x, y, z, r, tIdx) => {
      records.push({ x, y, z, rx: r * (0.95 + seededHash(records.length * 7) * 0.25), ry: r * 0.72, rz: r * (0.95 + seededHash(records.length * 11) * 0.25), tIdx });
    };

    // Place dense clouds anchored directly over bough tips & mid points
    for (let i = 0; i < boughTips.length; i++) {
      const tip = boughTips[i];
      const baseTier = tip.y < 48 ? 0 : tip.y < 60 ? 1 : 2;
      pushCluster(tip.x, tip.y + 3.0, tip.z, 10.5 + seededHash(i * 23) * 4.5, baseTier);
      pushCluster(tip.x * 0.88 + (seededHash(i * 31) - 0.5) * 9, tip.y + 6.5, tip.z * 0.88 + (seededHash(i * 37) - 0.5) * 9, 9.5 + seededHash(i * 19) * 4.0, Math.min(3, baseTier + 1));
    }
    for (let i = 0; i < boughMidPoints.length; i++) {
      const mp = boughMidPoints[i];
      const tIdx = mp.y < 52 ? 1 : 2;
      pushCluster(mp.x + (seededHash(i * 17) - 0.5) * 10, mp.y + 4.5, mp.z + (seededHash(i * 41) - 0.5) * 10, 11.2 + seededHash(i * 13) * 4.2, tIdx);
    }

    // Fill out iconic umbrella silhouette to EXACT 216 rich overlapping clusters (max height ~88m, diameter ~132m!)
    const targetClusters = 216;
    let guard = 0;
    while (records.length < targetClusters && guard < 400) {
      const idx = guard++;
      const layer = idx % 4;
      const a = seededHash(idx * 17 + 5) * Math.PI * 2;
      const maxR = layer === 0 ? 64 : layer === 1 ? 58 : layer === 2 ? 44 : 26;
      const rad = Math.sqrt(seededHash(idx * 29 + 3)) * maxR;
      const yBase = layer === 0 ? 44 : layer === 1 ? 54 : layer === 2 ? 66 : 78;
      const cy = yBase + seededHash(idx * 43 + 7) * 9.5;
      const cr = (layer === 3 ? 10.5 : 9.2) + seededHash(idx * 53 + 11) * 5.0;
      pushCluster(Math.cos(a) * rad, cy, Math.sin(a) * rad, cr, layer);
    }

    const leafIM = new THREE.InstancedMesh(clusterGeo, matLeaf, records.length);
    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.set(seededHash(i * 7) * 0.4, seededHash(i * 13) * 6.28, seededHash(i * 19) * 0.4);
      dummy.scale.set(r.rx, r.ry, r.rz);
      dummy.updateMatrix();
      leafIM.setMatrixAt(i, dummy.matrix);
      const col = tiersPalette[r.tIdx].clone();
      const bright = 0.90 + seededHash(i * 31) * 0.22;
      col.multiplyScalar(bright);
      leafIM.setColorAt(i, col);
    }
    leafIM.instanceMatrix.needsUpdate = true;
    if (leafIM.instanceColor) leafIM.instanceColor.needsUpdate = true;
    root.add(leafIM);
  }

  // =========================================================================
  // 5. MOSSY OCTAGONAL WIND GOD SHRINE + JADE CRYSTAL + 4 STONE LANTERNS
  // =========================================================================
  const shrine = new THREE.Group();
  shrine.position.set(-18.5, 0, -21.0); // Northwest side facing Mondstadt across lake
  shrine.rotation.y = Math.atan2(-18.5, -21.0) + Math.PI;
  let crystalMesh = null;
  {
    const baseStep1 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(6.8, 7.6, 0.85, 8)), matStoneMoss);
    baseStep1.position.y = 0.42;
    shrine.add(baseStep1);
    const baseStep2 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(5.2, 5.6, 0.65, 8)), matStone);
    baseStep2.position.y = 1.15;
    shrine.add(baseStep2);

    // 4 short carved stone pillars framing shrine altar
    for (let p = 0; p < 4; p++) {
      const a = (p / 4) * Math.PI * 2 + Math.PI * 0.25;
      const pil = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.85, 3.8, 0.85)), matStoneMoss);
      pil.position.set(Math.cos(a) * 3.8, 3.3, Math.sin(a) * 3.8);
      shrine.add(pil);
      const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.18, 0.35, 1.18)), matStoneDark);
      cap.position.set(Math.cos(a) * 3.8, 5.25, Math.sin(a) * 3.8);
      shrine.add(cap);
    }

    // Central altar pedestal & Wind God silhouette statue + glowing Jade crystal
    const ped = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.6, 2.2, 2.6, 8)), matStoneDark);
    ped.position.y = 2.75;
    shrine.add(ped);
    const statueBody = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.05, 4.4, 6)), matStone);
    statueBody.position.y = 6.1;
    shrine.add(statueBody);
    const wingGeo = trackGeo(new THREE.BoxGeometry(2.6, 0.75, 0.28));
    for (const s of [-1, 1]) {
      const wing = new THREE.Mesh(wingGeo, matStoneMoss);
      wing.position.set(s * 1.45, 6.2, -0.35);
      wing.rotation.z = s * 0.55;
      shrine.add(wing);
    }
    crystalMesh = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.82, 0)), matJade);
    crystalMesh.position.set(0, 9.2, 0.2);
    shrine.add(crystalMesh);

    // 4 warm emissive mossy stone lanterns circling the shrine
    for (let l = 0; l < 4; l++) {
      const a = (l / 4) * Math.PI * 2;
      const lx = Math.cos(a) * 6.2;
      const lz = Math.sin(a) * 6.2;
      const post = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.24, 0.36, 1.85, 6)), matStoneMoss);
      post.position.set(lx, 0.92, lz);
      shrine.add(post);
      const bulb = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.62, 0.62, 0.62)), matLanternGlow);
      bulb.position.set(lx, 2.1, lz);
      shrine.add(bulb);
      const roof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.76, 0.52, 4)), matStoneDark);
      roof.rotation.y = Math.PI * 0.25;
      roof.position.set(lx, 2.62, lz);
      shrine.add(roof);
    }
    root.add(shrine);
  }

  // =========================================================================
  // 6. RED SILK WISH RIBBONS & WARM PAPER LANTERNS (InstancedMesh)
  // =========================================================================
  {
    const ribbonCount = 24;
    const ribbonGeo = trackGeo(new THREE.PlaneGeometry(0.36, 3.2));
    const ribbonIM = new THREE.InstancedMesh(ribbonGeo, matRibbonRed, ribbonCount);
    const lanternGeo = trackGeo(new THREE.CylinderGeometry(0.45, 0.38, 1.0, 6));
    const lanternIM = new THREE.InstancedMesh(lanternGeo, matPaperLantern, ribbonCount);
    for (let i = 0; i < ribbonCount; i++) {
      const src = hangingAnchors[i % hangingAnchors.length];
      const rx = src.x + (seededHash(i * 71 + 3) - 0.5) * 6.0;
      const rz = src.z + (seededHash(i * 79 + 9) - 0.5) * 6.0;
      const ry = Math.max(7.5, Math.min(22.0, src.y - 6.0 - seededHash(i * 19) * 10.0));
      dummy.position.set(rx, ry, rz);
      dummy.rotation.set(0, seededHash(i * 13) * Math.PI, (seededHash(i * 29) - 0.5) * 0.14);
      dummy.scale.set(1, 0.8 + seededHash(i * 31) * 0.55, 1);
      dummy.updateMatrix();
      ribbonIM.setMatrixAt(i, dummy.matrix);

      dummy.position.set(rx, ry - 2.0, rz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lanternIM.setMatrixAt(i, dummy.matrix);
    }
    ribbonIM.instanceMatrix.needsUpdate = true;
    lanternIM.instanceMatrix.needsUpdate = true;
    microGroup.add(ribbonIM, lanternIM);
  }

  // =========================================================================
  // 7. CURVING TURQUOISE SPRING, ARCHED WOOD BRIDGE, BENCH & MOSSY BOULDERS
  // =========================================================================
  {
    const springShape = new THREE.Shape();
    springShape.absellipse(0, 0, 14.5, 9.2, 0, Math.PI * 2, false, 0.28);
    const springGeo = trackGeo(new THREE.ShapeGeometry(springShape, 24));
    springGeo.rotateX(-Math.PI * 0.5);
    const springMesh = new THREE.Mesh(springGeo, matSpring);
    springMesh.position.set(19.5, 0.16, 15.0);
    root.add(springMesh);

    // Stone bank edging boulders around healing spring
    const rockGeo = trackGeo(new THREE.DodecahedronGeometry(1.0, 0));
    const rockCount = 18;
    const rockIM = new THREE.InstancedMesh(rockGeo, matStoneMoss, rockCount);
    for (let i = 0; i < rockCount; i++) {
      const a = (i / rockCount) * Math.PI * 2;
      const rr = i < 12 ? 12.2 + seededHash(i * 19) * 3.8 : 24.0 + seededHash(i * 37) * 18.0;
      const cx = i < 12 ? 19.5 + Math.cos(a) * rr * 1.1 : Math.cos(a * 1.7) * rr;
      const cz = i < 12 ? 15.0 + Math.sin(a) * rr * 0.78 : Math.sin(a * 1.7) * rr;
      const sc = i < 12 ? 1.1 + seededHash(i * 11) * 1.1 : 1.6 + seededHash(i * 23) * 1.8;
      dummy.position.set(cx, sc * 0.26, cz);
      dummy.rotation.set(seededHash(i * 7) * 0.5, seededHash(i * 13) * 6.28, seededHash(i * 17) * 0.5);
      dummy.scale.set(sc * 1.25, sc * 0.65, sc);
      dummy.updateMatrix();
      rockIM.setMatrixAt(i, dummy.matrix);
    }
    rockIM.instanceMatrix.needsUpdate = true;
    root.add(rockIM);

    // Low arched wooden footbridge spanning the turquoise spring pool
    const bridge = new THREE.Group();
    bridge.position.set(19.5, 0.15, 15.0);
    bridge.rotation.y = 0.55;
    for (let b = -4; b <= 4; b++) {
      const t = b / 4;
      const plank = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.15, 0.24, 3.6)), matWood);
      plank.position.set(b * 1.25, 0.35 + (1 - t * t) * 1.15, 0);
      plank.rotation.z = -t * 0.22;
      bridge.add(plank);
    }
    for (const side of [-1, 1]) {
      for (const px of [-4.6, 0, 4.6]) {
        const post = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14, 0.16, 1.5, 5)), matBarkDark);
        post.position.set(px, 0.95 + (px === 0 ? 1.0 : 0.0), side * 1.65);
        bridge.add(post);
      }
      const railCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-4.6, 1.55, side * 1.65),
        new THREE.Vector3(0, 2.58, side * 1.65),
        new THREE.Vector3(4.6, 1.55, side * 1.65),
      ]);
      bridge.add(new THREE.Mesh(trackGeo(new THREE.TubeGeometry(railCurve, 10, 0.09, 4, false)), matBarkDark));
    }
    root.add(bridge);

    // Curved mossy stone bench overlooking the healing spring & sanctuary trunk
    const bench = new THREE.Group();
    bench.position.set(-8.5, 0, 19.5);
    bench.rotation.y = 0.65;
    const benchSeat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.8, 0.32, 1.15)), matStoneMoss);
    benchSeat.position.set(0, 0.68, 0);
    bench.add(benchSeat);
    for (const lx of [-1.8, 1.8]) {
      const leg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.55, 0.68, 0.95)), matStoneDark);
      leg.position.set(lx, 0.34, 0);
      bench.add(leg);
    }
    microGroup.add(bench);
  }

  // =========================================================================
  // 8. THREE.POINTS — DRIFTING EMERALD-GOLD FIREFLIES & FALLING LEAVES
  // =========================================================================
  let fireflyPoints = null;
  let fireflyBasePos = null;
  let leafPoints = null;
  let leafVel = null;
  {
    const ffCount = 96;
    const ffPos = new Float32Array(ffCount * 3);
    fireflyBasePos = new Float32Array(ffCount * 3);
    for (let i = 0; i < ffCount; i++) {
      const a = seededHash(i * 19 + 1) * Math.PI * 2;
      const r = 10 + Math.sqrt(seededHash(i * 23 + 7)) * 46;
      const x = Math.cos(a) * r;
      const y = 2.5 + seededHash(i * 31 + 11) * 28.0;
      const z = Math.sin(a) * r;
      ffPos[i * 3] = x; ffPos[i * 3 + 1] = y; ffPos[i * 3 + 2] = z;
      fireflyBasePos[i * 3] = x; fireflyBasePos[i * 3 + 1] = y; fireflyBasePos[i * 3 + 2] = z;
    }
    const ffGeo = trackGeo(new THREE.BufferGeometry());
    ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
    const ffMat = trackMat(new THREE.PointsMaterial({ color: 0xe6ff99, size: 1.15, transparent: true, opacity: 0.85, depthWrite: false }));
    fireflyPoints = new THREE.Points(ffGeo, ffMat);
    microGroup.add(fireflyPoints);

    const lfCount = 68;
    const lfPos = new Float32Array(lfCount * 3);
    leafVel = new Float32Array(lfCount * 3);
    for (let i = 0; i < lfCount; i++) {
      const a = seededHash(i * 43 + 3) * Math.PI * 2;
      const r = 8 + Math.sqrt(seededHash(i * 53 + 9)) * 52;
      lfPos[i * 3] = Math.cos(a) * r;
      lfPos[i * 3 + 1] = 3.0 + seededHash(i * 61 + 5) * 48.0;
      lfPos[i * 3 + 2] = Math.sin(a) * r;
      leafVel[i * 3] = 1.2 + seededHash(i * 11) * 1.4;
      leafVel[i * 3 + 1] = 1.3 + seededHash(i * 13) * 1.2;
      leafVel[i * 3 + 2] = (seededHash(i * 17) - 0.5) * 1.1;
    }
    const lfGeo = trackGeo(new THREE.BufferGeometry());
    lfGeo.setAttribute('position', new THREE.BufferAttribute(lfPos, 3));
    const lfMat = trackMat(new THREE.PointsMaterial({ color: 0xa2e06b, size: 0.95, transparent: true, opacity: 0.88, depthWrite: false }));
    leafPoints = new THREE.Points(lfGeo, lfMat);
    microGroup.add(leafPoints);
  }

  function syncAtmosphere(preset, windStrength) {
    phaseUniforms.uWind.value = windStrength;
    if (preset.id === 'night') {
      matJade.color.set('#7affdd');
      matLanternGlow.color.set('#ffefa8');
      matPaperLantern.color.set('#ffca66');
      fireflyPoints.material.opacity = 1.0;
    } else if (preset.id === 'golden') {
      matJade.color.set('#66f5cd');
      matLanternGlow.color.set('#ffe499');
      matPaperLantern.color.set('#ffd275');
      fireflyPoints.material.opacity = 0.88;
    } else {
      matJade.color.set('#55e8c2');
      matLanternGlow.color.set('#ffd97d');
      matPaperLantern.color.set('#ffc966');
      fireflyPoints.material.opacity = 0.65;
    }
  }

  function update(elapsedTime, windStrength, camPos) {
    phaseUniforms.uTime.value = elapsedTime;
    phaseUniforms.uWind.value = windStrength;

    // Gentle sway for hanging aerial root curtains
    for (let i = 0; i < swayingCurtainItems.length; i++) {
      const c = swayingCurtainItems[i];
      const swayX = Math.sin(elapsedTime * 0.95 + c.phase) * 0.045 * (0.4 + 0.6 * windStrength);
      const swayZ = Math.cos(elapsedTime * 0.78 + c.phase) * 0.038 * (0.4 + 0.6 * windStrength);
      dummy.position.set(c.x + Math.sin(swayZ) * c.h * 0.5, c.topY - c.h * 0.5, c.z - Math.sin(swayX) * c.h * 0.5);
      dummy.rotation.set(swayX, 0, swayZ);
      dummy.scale.set(c.thick, c.h, c.thick);
      dummy.updateMatrix();
      curtainIM.setMatrixAt(i, dummy.matrix);
    }
    curtainIM.instanceMatrix.needsUpdate = true;

    // Float glowing Wind God jade crystal gently
    if (crystalMesh) {
      crystalMesh.rotation.y = elapsedTime * 0.85;
      crystalMesh.position.y = 9.2 + Math.sin(elapsedTime * 1.9) * 0.35;
    }

    // Distance LOD for micro particles/ribbons
    if (camPos) {
      const dist = Math.hypot(camPos.x - wx, camPos.z - wz);
      microGroup.visible = dist < PROP_LOD_RADIUS + 140;
    }

    if (microGroup.visible) {
      if (fireflyPoints && fireflyBasePos) {
        const attr = fireflyPoints.geometry.attributes.position;
        for (let i = 0; i < attr.count; i++) {
          const bx = fireflyBasePos[i * 3];
          const by = fireflyBasePos[i * 3 + 1];
          const bz = fireflyBasePos[i * 3 + 2];
          attr.setXYZ(
            i,
            bx + Math.sin(elapsedTime * 0.7 + i * 1.3) * 1.8,
            by + Math.cos(elapsedTime * 0.9 + i * 0.9) * 1.3,
            bz + Math.sin(elapsedTime * 0.6 + i * 1.7) * 1.8
          );
        }
        attr.needsUpdate = true;
      }
      if (leafPoints && leafVel) {
        const attr = leafPoints.geometry.attributes.position;
        for (let i = 0; i < attr.count; i++) {
          const idx = i * 3;
          const x = ((attr.getX(i) + 60 + leafVel[idx] * 0.06 * (0.5 + windStrength)) % 120) - 60;
          let y = attr.getY(i) - leafVel[idx + 1] * 0.04;
          if (y < 0.8) y = 46.0;
          const z = attr.getZ(i) + Math.sin(elapsedTime * 1.2 + i) * 0.045;
          attr.setXYZ(i, x, y, z);
        }
        attr.needsUpdate = true;
      }
    }
  }

  function dispose() {
    for (const d of disposables) d.dispose();
  }

  return {
    group: root,
    aerialRootCount,
    worldPos: { x: wx, y: wy, z: wz },
    syncAtmosphere,
    update,
    dispose,
  };
}
