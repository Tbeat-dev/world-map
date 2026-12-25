import * as THREE from 'three';

/**
 * Tile BoxGeometry UVs in real-world meters so brick, ashlar stone, and Tudor timber
 * squares remain uniform and unstretched across every compound mass.
 */
function scaleBoxUVsMeters(geo, width, height, depth, tileMeters = 3.8) {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(norm.getX(i));
    const ay = Math.abs(norm.getY(i));
    if (ax > 0.5) {
      uv.setXY(i, (pos.getZ(i) + depth * 0.5) / tileMeters, (pos.getY(i) + height * 0.5) / tileMeters);
    } else if (ay > 0.5) {
      uv.setXY(i, (pos.getX(i) + width * 0.5) / tileMeters, (pos.getZ(i) + depth * 0.5) / tileMeters);
    } else {
      uv.setXY(i, (pos.getX(i) + width * 0.5) / tileMeters, (pos.getY(i) + height * 0.5) / tileMeters);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Snap Tudor upper-story UVs so each ~3.8m bay aligns cleanly with framing beams & windows.
 */
function scaleTudorBoxUVs(geo, width, height, depth, bayW = 3.8, bayH = 3.6) {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const repX = Math.max(1, Math.round(width / bayW));
  const repZ = Math.max(1, Math.round(depth / bayW));
  const repY = Math.max(1, Math.round(height / bayH));
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(norm.getX(i));
    const ay = Math.abs(norm.getY(i));
    if (ax > 0.5) {
      uv.setXY(i, ((pos.getZ(i) + depth * 0.5) / depth) * repZ, ((pos.getY(i) + height * 0.5) / height) * repY);
    } else if (ay > 0.5) {
      uv.setXY(i, ((pos.getX(i) + width * 0.5) / width) * repX, ((pos.getZ(i) + depth * 0.5) / depth) * repZ);
    } else {
      uv.setXY(i, ((pos.getX(i) + width * 0.5) / width) * repX, ((pos.getY(i) + height * 0.5) / height) * repY);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Build a crisp pitched gabled roof geometry with overhanging eaves and meter-scaled shingle UVs.
 * Ridge runs along the local Z axis; slope falls along ±X.
 */
function createGabledRoofGeo(width, depth, ridgeHeight, overhang = 0.55) {
  const hw = width * 0.5 + overhang;
  const hd = depth * 0.5 + overhang;
  const positions = new Float32Array([
    // Left slope (-X)
    -hw, 0, hd, 0, ridgeHeight, hd, 0, ridgeHeight, -hd,
    -hw, 0, hd, 0, ridgeHeight, -hd, -hw, 0, -hd,
    // Right slope (+X)
    hw, 0, -hd, 0, ridgeHeight, -hd, 0, ridgeHeight, hd,
    hw, 0, -hd, 0, ridgeHeight, hd, hw, 0, hd,
    // Front gable triangle (+Z)
    -hw + 0.15, 0, hd - 0.12, hw - 0.15, 0, hd - 0.12, 0, ridgeHeight, hd - 0.12,
    // Back gable triangle (-Z)
    hw - 0.15, 0, -hd + 0.12, -hw + 0.15, 0, -hd + 0.12, 0, ridgeHeight, -hd + 0.12,
    // Bottom soffit
    -hw, 0, -hd, hw, 0, -hd, hw, 0, hd,
    -hw, 0, -hd, hw, 0, hd, -hw, 0, hd,
  ]);
  const uScale = Math.max(1, Math.round((hd * 2) / 2.2));
  const vScale = Math.max(1, Math.round(Math.hypot(hw, ridgeHeight) / 1.9));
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
 * Create a hipped/mansard-like roof geometry for noble villa accents.
 */
function createHipRoofGeo(width, depth, ridgeHeight, insetZ = 0.28, overhang = 0.55) {
  const hw = width * 0.5 + overhang;
  const hd = depth * 0.5 + overhang;
  const rd = Math.max(0.2, hd * (1 - insetZ * 2));
  const p = [
    // -X slope
    -hw, 0, hd, 0, ridgeHeight, rd, 0, ridgeHeight, -rd,
    -hw, 0, hd, 0, ridgeHeight, -rd, -hw, 0, -hd,
    // +X slope
    hw, 0, -hd, 0, ridgeHeight, -rd, 0, ridgeHeight, rd,
    hw, 0, -hd, 0, ridgeHeight, rd, hw, 0, hd,
    // +Z hip triangle
    -hw, 0, hd, hw, 0, hd, 0, ridgeHeight, rd,
    // -Z hip triangle
    hw, 0, -hd, -hw, 0, -hd, 0, ridgeHeight, -rd,
    // Soffit
    -hw, 0, -hd, hw, 0, -hd, hw, 0, hd,
    -hw, 0, -hd, hw, 0, hd, -hw, 0, hd,
  ];
  const uS = Math.max(1, Math.round((hd * 2) / 2.2));
  const vS = Math.max(1, Math.round(Math.hypot(hw, ridgeHeight) / 1.9));
  const uvs = [
    0, 0, 0, vS, uS, vS, 0, 0, uS, vS, uS, 0,
    0, 0, 0, vS, uS, vS, 0, 0, uS, vS, uS, 0,
    0, 0, uS * 0.7, 0, uS * 0.35, vS,
    0, 0, uS * 0.7, 0, uS * 0.35, vS,
    0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Reusable library producing 6 compound European building archetypes (10-19m tall)
 * plus Flower Shop Greenhouse, Rich Market Stalls, and Guild Quest Board.
 * ZERO PointLights; strictly NearestFilter pixel-art Canvas textures.
 */
export function createCityBuildingLibrary(textures) {
  const disposables = [];
  const trackGeo = (g) => { disposables.push(g); return g; };
  const trackMat = (m) => { disposables.push(m); return m; };

  // Materials palette (all crisp pixel-art, ZERO mipmaps, ZERO PointLights)
  const matStoneBase = trackMat(new THREE.MeshLambertMaterial({ map: textures.stoneBase, color: 0xffffff }));
  const matStoneTrim = trackMat(new THREE.MeshLambertMaterial({ map: textures.castleStone, color: 0xebe6d9 }));
  const matStoneDark = trackMat(new THREE.MeshLambertMaterial({ map: textures.castleStone, color: 0x99948b }));
  const matBrick = trackMat(new THREE.MeshLambertMaterial({ map: textures.brickChimney, color: 0xffffff }));
  const matWoodDark = trackMat(new THREE.MeshLambertMaterial({ map: textures.darkWoodPlank, color: 0xffffff }));
  const matWoodWarm = trackMat(new THREE.MeshLambertMaterial({ map: textures.bridgeWood, color: 0xcfa77e }));
  const matIron = trackMat(new THREE.MeshLambertMaterial({ color: 0x2f353b }));
  const matCoal = trackMat(new THREE.MeshLambertMaterial({ color: 0x1b1d20 }));
  const matSteel = trackMat(new THREE.MeshLambertMaterial({ color: 0xc4d0d9 }));
  const matGold = trackMat(new THREE.MeshLambertMaterial({ color: 0xebc96e }));
  const matLampGlow = trackMat(new THREE.MeshBasicMaterial({ color: 0xffdd80 }));
  const matEmberGlow = trackMat(new THREE.MeshBasicMaterial({ color: 0xff7024 }));
  const matEmberCore = trackMat(new THREE.MeshBasicMaterial({ color: 0xffc64b }));
  const matWater = trackMat(new THREE.MeshBasicMaterial({ color: 0x4bc3c9 }));
  const matGlass = trackMat(new THREE.MeshLambertMaterial({ color: 0x9cd6e8, transparent: true, opacity: 0.42, side: THREE.DoubleSide }));
  const matLeaf = trackMat(new THREE.MeshLambertMaterial({ color: 0x4f9442 }));
  const matFlowerRed = trackMat(new THREE.MeshLambertMaterial({ color: 0xeb5e68 }));
  const matFlowerGold = trackMat(new THREE.MeshLambertMaterial({ color: 0xffdc5e }));
  const matFlowerCream = trackMat(new THREE.MeshLambertMaterial({ color: 0xfff5e0 }));
  const matFlowerPurple = trackMat(new THREE.MeshLambertMaterial({ color: 0xb17de0 }));
  const matFlowerPink = trackMat(new THREE.MeshLambertMaterial({ color: 0xf799b7 }));
  const matBarrel = trackMat(new THREE.MeshLambertMaterial({ color: 0x704626 }));
  const matWineRed = trackMat(new THREE.MeshLambertMaterial({ color: 0x912c38 }));
  const matPotionCyan = trackMat(new THREE.MeshBasicMaterial({ color: 0x52f2df }));
  const matPotionPink = trackMat(new THREE.MeshBasicMaterial({ color: 0xff7ac8 }));
  const matPotionGold = trackMat(new THREE.MeshBasicMaterial({ color: 0xffe066 }));
  const matBread = trackMat(new THREE.MeshLambertMaterial({ color: 0xd99b4e }));
  const matVeggieGreen = trackMat(new THREE.MeshLambertMaterial({ color: 0x55a844 }));
  const matVeggieOrange = trackMat(new THREE.MeshLambertMaterial({ color: 0xeb7f31 }));
  const matCeramic = trackMat(new THREE.MeshLambertMaterial({ color: 0xd9c29e }));

  const matTudorPlain = trackMat(new THREE.MeshLambertMaterial({ map: textures.tudorWallPlain, color: 0xffffff }));
  const matTudorWin = trackMat(new THREE.MeshLambertMaterial({ map: textures.tudorWallWindow, color: 0xffffff }));
  const matTudorLit = trackMat(new THREE.MeshLambertMaterial({
    map: textures.tudorWallLit,
    color: 0xffffff,
    emissive: new THREE.Color('#ffba47'),
    emissiveMap: textures.tudorWallLitEmissive,
    emissiveIntensity: 0.22,
  }));

  // Transparent ivy decal (alphaTest: 0.5, asymmetric corner accent only!)
  const matIvyDecal = trackMat(new THREE.MeshLambertMaterial({
    map: textures.ivyDecal,
    alphaTest: 0.5,
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  }));

  const matRoofMap = {
    terracotta: trackMat(new THREE.MeshLambertMaterial({ map: textures.roofTerracotta, color: 0xffffff })),
    teal: trackMat(new THREE.MeshLambertMaterial({ map: textures.roofTeal, color: 0xffffff })),
    woodBrown: trackMat(new THREE.MeshLambertMaterial({ map: textures.roofWoodBrown, color: 0xffffff })),
    burgundy: trackMat(new THREE.MeshLambertMaterial({ map: textures.roofBurgundy, color: 0xffffff })),
  };

  const matAwnings = [
    trackMat(new THREE.MeshLambertMaterial({ map: textures.awningRed, side: THREE.DoubleSide })),
    trackMat(new THREE.MeshLambertMaterial({ map: textures.awningBlue, side: THREE.DoubleSide })),
    trackMat(new THREE.MeshLambertMaterial({ map: textures.awningGreen, side: THREE.DoubleSide })),
    trackMat(new THREE.MeshLambertMaterial({ map: textures.awningYellow, side: THREE.DoubleSide })),
    trackMat(new THREE.MeshLambertMaterial({ map: textures.awningTeal, side: THREE.DoubleSide })),
  ];
  const matAwningAlchemist = trackMat(new THREE.MeshLambertMaterial({ map: textures.awningAlchemist, side: THREE.DoubleSide }));

  const matSignBlacksmith = trackMat(new THREE.MeshLambertMaterial({ map: textures.signBlacksmith, alphaTest: 0.5, side: THREE.DoubleSide }));
  const matSignTavern = trackMat(new THREE.MeshLambertMaterial({ map: textures.signTavern, alphaTest: 0.5, side: THREE.DoubleSide }));
  const matSignFlower = trackMat(new THREE.MeshLambertMaterial({ map: textures.signFlower, alphaTest: 0.5, side: THREE.DoubleSide }));
  const matSignFood = trackMat(new THREE.MeshLambertMaterial({ map: textures.signFood, alphaTest: 0.5, side: THREE.DoubleSide }));
  const matWaypointGlow = trackMat(new THREE.MeshBasicMaterial({ color: 0x4ae8ff }));
  const matWaypointHalo = trackMat(new THREE.MeshBasicMaterial({ color: 0x9ef6ff, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide }));
  const matQuestBoard = trackMat(new THREE.MeshLambertMaterial({ map: textures.questBoardPaper, color: 0xffffff }));
  const matPergolaVine = trackMat(new THREE.MeshLambertMaterial({ map: textures.grapevine, alphaTest: 0.5, side: THREE.DoubleSide }));

  // Shared micro geometries (saves hundreds of allocations across 50+ buildings)
  const corbelGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.72, 0.68));
  const lanternArmGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.14, 0.85));
  const lanternCapGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.18, 0.46));
  const lanternCoreGeo = trackGeo(new THREE.BoxGeometry(0.34, 0.46, 0.34));
  const ivyPlaneGeo = trackGeo(new THREE.PlaneGeometry(4.2, 4.8));
  const fBoxWoodGeo = trackGeo(new THREE.BoxGeometry(2.2, 0.42, 0.58));
  const fBoxLeafGeo = trackGeo(new THREE.BoxGeometry(1.95, 0.34, 0.46));
  const fPetalGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.24, 0.28));
  const ridgeCapGeo = trackGeo(new THREE.BoxGeometry(0.45, 0.35, 1.0));
  const signPlaneGeo = trackGeo(new THREE.PlaneGeometry(1.9, 1.9));
  const signBracketGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.16, 2.2));
  const signChainGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.5, 0.08));
  const barrelBodyGeo = trackGeo(new THREE.CylinderGeometry(0.58, 0.54, 1.38, 8));
  const barrelHoopGeo = trackGeo(new THREE.CylinderGeometry(0.61, 0.61, 0.14, 8));
  const tankardGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.16, 0.28, 6));
  const mugFoamGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 6));
  const giantBarrelGeo = trackGeo(new THREE.CylinderGeometry(1.12, 1.04, 2.65, 10));
  const giantHoopGeo = trackGeo(new THREE.CylinderGeometry(1.16, 1.16, 0.18, 10));
  const flowerMats = [matFlowerRed, matFlowerGold, matFlowerCream, matFlowerPurple, matFlowerPink];

  const resolveRoofMat = (key) => matRoofMap[key] || matRoofMap.terracotta;
  const resolveWallMat = (lit) => (lit ? matTudorLit : matTudorWin);

  function addJettyCorbels(group, width, depth, y, spacing = 2.4) {
    const hw = width * 0.5;
    const hd = depth * 0.5;
    for (let x = -hw + 1.0; x <= hw - 1.0 + 0.01; x += spacing) {
      for (const sz of [-1, 1]) {
        const c = new THREE.Mesh(corbelGeo, matWoodDark);
        c.position.set(x, y - 0.34, sz * (hd + 0.22));
        group.add(c);
      }
    }
    for (let z = -hd + 1.2; z <= hd - 1.2 + 0.01; z += spacing) {
      for (const sx of [-1, 1]) {
        const c = new THREE.Mesh(corbelGeo, matWoodDark);
        c.rotation.y = Math.PI * 0.5;
        c.position.set(sx * (hw + 0.22), y - 0.34, z);
        group.add(c);
      }
    }
  }

  function addDormer(group, x, y, z, rotY, roofMat, width = 2.2) {
    const dg = new THREE.Group();
    dg.position.set(x, y, z);
    dg.rotation.y = rotY;
    const box = new THREE.Mesh(trackGeo(scaleTudorBoxUVs(new THREE.BoxGeometry(width, 2.2, 2.6), width, 2.2, 2.6, 2.2, 2.2)), matTudorWin);
    dg.add(box);
    const roof = new THREE.Mesh(trackGeo(createGabledRoofGeo(width + 0.35, 3.0, 1.35, 0.28)), roofMat);
    roof.position.y = 1.08;
    dg.add(roof);
    group.add(dg);
  }

  function addChimney(group, localX, yBase, localZ, height, useStone = false, smokeOut = null, worldRef = null) {
    const mat = useStone ? matStoneDark : matBrick;
    const shaft = new THREE.Mesh(trackGeo(scaleBoxUVsMeters(new THREE.BoxGeometry(1.35, height, 1.35), 1.35, height, 1.35, 2.6)), mat);
    shaft.position.set(localX, yBase + height * 0.5, localZ);
    group.add(shaft);
    const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.75, 0.45, 1.75)), matStoneTrim);
    cap.position.set(localX, yBase + height + 0.22, localZ);
    group.add(cap);
    const pot = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.28, 0.34, 0.65, 6)), matStoneDark);
    pot.position.set(localX, yBase + height + 0.72, localZ);
    group.add(pot);
    if (smokeOut && worldRef) {
      const wp = new THREE.Vector3(localX, yBase + height + 1.15, localZ);
      wp.applyAxisAngle(new THREE.Vector3(0, 1, 0), worldRef.rotY);
      wp.x += worldRef.x;
      wp.y += worldRef.y;
      wp.z += worldRef.z;
      smokeOut.push(wp);
    }
  }

  function addFrontDoor(group, x, z, rotY = 0, doubleDoor = false, lit = false) {
    const dg = new THREE.Group();
    dg.position.set(x, 0, z);
    dg.rotation.y = rotY;
    const w = doubleDoor ? 3.2 : 1.95;
    const h = doubleDoor ? 3.4 : 2.9;

    // Stone stoop steps
    const step1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 1.6, 0.38, 1.65)), matStoneTrim);
    step1.position.set(0, 0.19, 0.65);
    dg.add(step1);
    const step2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.9, 0.32, 0.95)), matStoneTrim);
    step2.position.set(0, 0.54, 0.36);
    dg.add(step2);

    // Timber doorway frame + door leaf
    const frame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.65, h + 0.45, 0.4)), matStoneDark);
    frame.position.set(0, h * 0.5 + 0.45, 0.12);
    dg.add(frame);
    const door = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, h, 0.48)), lit ? matLampGlow : matWoodDark);
    door.position.set(0, h * 0.5 + 0.35, 0.16);
    dg.add(door);

    // Small pitched timber door canopy
    const canopy = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 1.6, 0.24, 1.55)), matWoodWarm);
    canopy.position.set(0, h + 0.95, 0.72);
    canopy.rotation.x = 0.28;
    dg.add(canopy);
    for (const sx of [-1, 1]) {
      const br = new THREE.Mesh(corbelGeo, matWoodDark);
      br.scale.set(0.85, 0.85, 1.15);
      br.position.set(sx * (w * 0.5 + 0.45), h + 0.5, 0.55);
      dg.add(br);
    }
    group.add(dg);
  }

  function addWindowFlowerBox(group, x, y, z, rotY = 0, seedIdx = 0) {
    const fg = new THREE.Group();
    fg.position.set(x, y, z);
    fg.rotation.y = rotY;
    fg.add(new THREE.Mesh(fBoxWoodGeo, matWoodDark));
    const leaf = new THREE.Mesh(fBoxLeafGeo, matLeaf);
    leaf.position.y = 0.28;
    fg.add(leaf);
    for (let k = -1; k <= 1; k++) {
      const pet = new THREE.Mesh(fPetalGeo, flowerMats[(seedIdx + k + 5) % flowerMats.length]);
      pet.position.set(k * 0.55, 0.48, (k === 0 ? 0.08 : -0.06));
      fg.add(pet);
    }
    group.add(fg);
  }

  function addHangingLantern(group, x, y, z, rotY = 0) {
    const lg = new THREE.Group();
    lg.position.set(x, y, z);
    lg.rotation.y = rotY;
    const arm = new THREE.Mesh(lanternArmGeo, matIron);
    arm.position.set(0, 0.3, 0.35);
    lg.add(arm);
    const cap = new THREE.Mesh(lanternCapGeo, matIron);
    cap.position.set(0, 0.08, 0.65);
    lg.add(cap);
    const core = new THREE.Mesh(lanternCoreGeo, matLampGlow);
    core.position.set(0, -0.24, 0.65);
    lg.add(core);
    group.add(lg);
  }

  function addCornerIvyDecal(group, x, y, z, rotY = 0, scale = 1.0, flipX = false) {
    const ivy = new THREE.Mesh(ivyPlaneGeo, matIvyDecal);
    ivy.position.set(x, y, z);
    ivy.rotation.y = rotY;
    ivy.scale.set(flipX ? -scale : scale, scale, 1);
    group.add(ivy);
  }

  function addHangingSign(group, x, y, z, rotY, signMat) {
    const sg = new THREE.Group();
    sg.position.set(x, y, z);
    sg.rotation.y = rotY;
    const br = new THREE.Mesh(signBracketGeo, matIron);
    br.position.set(0, 0.85, 1.0);
    sg.add(br);
    const chL = new THREE.Mesh(signChainGeo, matIron);
    chL.position.set(0, 0.55, 0.68);
    sg.add(chL);
    const chR = new THREE.Mesh(signChainGeo, matIron);
    chR.position.set(0, 0.55, 1.56);
    sg.add(chR);
    const board = new THREE.Mesh(signPlaneGeo, signMat);
    board.rotation.y = Math.PI * 0.5;
    board.position.set(0, -0.42, 1.12);
    sg.add(board);
    group.add(sg);
  }

  /**
   * Build a timber + roofed Tudor block with stone ground story, jettied upper stories,
   * eaves, dormers, chimney, door, flower boxes, lantern & optional single-corner ivy decal.
   */
  function addCompoundMass(group, opts) {
    const w = opts.w;
    const d = opts.d;
    const h1 = opts.h1 ?? 4.2;
    const h2 = opts.h2 ?? 4.1;
    const h3 = opts.h3 ?? 0;
    const jetty = opts.jetty ?? 0.55;
    const ox = opts.ox ?? 0;
    const oz = opts.oz ?? 0;
    const roofMat = resolveRoofMat(opts.roof);
    const wallMat2 = resolveWallMat(opts.lit);
    const wallMat3 = opts.lit3 ? matTudorLit : opts.plainTop ? matTudorPlain : matTudorWin;

    // Ground story stone base (buried -1.6m to lock cleanly onto sloped terraces)
    const gBaseGeo = trackGeo(scaleBoxUVsMeters(new THREE.BoxGeometry(w, h1 + 1.6, d), w, h1 + 1.6, d, 4.4));
    const gBase = new THREE.Mesh(gBaseGeo, matStoneBase);
    gBase.position.set(ox, h1 * 0.5 - 0.8, oz);
    group.add(gBase);

    // Thin stone plinth belt trim separating stone base from timber frame
    const belt = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.35, 0.38, d + 0.35)), matStoneTrim);
    belt.position.set(ox, h1, oz);
    group.add(belt);

    // Jettied 2nd story (+0.55m overhang per side) with wood corbels underneath
    const w2 = w + jetty * 2;
    const d2 = d + jetty * 2;
    const f2Geo = trackGeo(scaleTudorBoxUVs(new THREE.BoxGeometry(w2, h2, d2), w2, h2, d2, 3.8, 3.8));
    const f2 = new THREE.Mesh(f2Geo, wallMat2);
    f2.position.set(ox, h1 + h2 * 0.5, oz);
    group.add(f2);
    addJettyCorbels(group, w, d, h1, Math.max(2.2, w * 0.32));

    let topY = h1 + h2;
    let roofW = w2;
    let roofD = d2;

    if (h3 > 0) {
      const w3 = w2 + jetty * 0.7;
      const d3 = d2 + jetty * 0.7;
      const f3Geo = trackGeo(scaleTudorBoxUVs(new THREE.BoxGeometry(w3, h3, d3), w3, h3, d3, 3.8, 3.6));
      const f3 = new THREE.Mesh(f3Geo, wallMat3);
      f3.position.set(ox, topY + h3 * 0.5, oz);
      group.add(f3);
      addJettyCorbels(group, w2, d2, topY, Math.max(2.4, w2 * 0.34));
      topY += h3;
      roofW = w3;
      roofD = d3;
    }

    const ridgeH = opts.ridgeH ?? Math.max(3.6, roofW * 0.52);
    const roofGeo = opts.hipped
      ? trackGeo(createHipRoofGeo(roofW, roofD, ridgeH, 0.24, 0.58))
      : trackGeo(createGabledRoofGeo(roofW, roofD, ridgeH, 0.58));
    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.position.set(ox, topY, oz);
    group.add(roof);

    // Ridge beam cap
    const rLen = opts.hipped ? Math.max(0.8, roofD * 0.52) : roofD + 1.1;
    const cap = new THREE.Mesh(ridgeCapGeo, matStoneDark);
    cap.scale.set(1, 1, rLen);
    cap.position.set(ox, topY + ridgeH + 0.08, oz);
    group.add(cap);

    // Dormer windows projecting off the pitched slopes
    if (opts.dormers !== false) {
      const dCount = opts.dormerCount ?? (roofD > 9.5 ? 2 : 1);
      for (let i = 0; i < dCount; i++) {
        const dz = dCount === 1 ? 0 : (i === 0 ? -roofD * 0.24 : roofD * 0.24);
        addDormer(group, ox - roofW * 0.28, topY + ridgeH * 0.42, oz + dz, -Math.PI * 0.5, roofMat, 2.1);
        addDormer(group, ox + roofW * 0.28, topY + ridgeH * 0.42, oz + dz, Math.PI * 0.5, roofMat, 2.1);
      }
    }

    return { topY, ridgeH, roofW, roofD };
  }

  // =========================================================================
  // MẪU A: Townhouse hẹp cao 3 tầng (7–8m wide, 14–16m tall) — street row house!
  // =========================================================================
  function buildTownhouseA(opts = {}) {
    const g = new THREE.Group();
    const w = opts.w ?? 7.6;
    const d = opts.d ?? 8.2;
    const h1 = 4.2;
    const h2 = 3.9;
    const h3 = 3.5;
    const { topY, ridgeH, roofW, roofD } = addCompoundMass(g, {
      w, d, h1, h2, h3, jetty: 0.5,
      roof: opts.roof ?? 'terracotta',
      lit: opts.lit ?? true,
      lit3: opts.lit3 ?? false,
      ridgeH: 4.1,
      dormerCount: 1,
    });
    addFrontDoor(g, 0, d * 0.5, 0, false, false);
    addWindowFlowerBox(g, -1.6, h1 + 0.9, d * 0.5 + 0.85, 0, opts.seed ?? 0);
    addWindowFlowerBox(g, 1.6, h1 + 0.9, d * 0.5 + 0.85, 0, (opts.seed ?? 0) + 2);
    addHangingLantern(g, w * 0.5 - 0.5, h1 - 0.35, d * 0.5, 0);
    addChimney(g, roofW * 0.24, topY + 0.8, -roofD * 0.22, ridgeH + 2.1, false, opts.smokeOut, opts.worldRef);
    if (opts.ivy) {
      addCornerIvyDecal(g, -w * 0.5 + 1.9, h1 * 0.68, d * 0.5 + 0.14, 0, 0.95, false);
    }
    return { group: g, footprint: { rx: w * 0.5 + 0.8, rz: d * 0.5 + 0.8 } };
  }

  // =========================================================================
  // MẪU B: Nhà chữ L có sân/hiên nhỏ (2.5 tầng chính + cánh phụ lệch mái)
  // =========================================================================
  function buildLHouseB(opts = {}) {
    const g = new THREE.Group();
    const mw = opts.w ?? 9.2;
    const md = opts.d ?? 10.6;
    const mainInfo = addCompoundMass(g, {
      w: mw, d: md, h1: 4.3, h2: 4.0, h3: 2.8, jetty: 0.52,
      roof: opts.roof ?? 'terracotta',
      lit: opts.lit ?? true,
      ridgeH: 4.5,
      dormerCount: 2,
    });
    // Perpendicular 2-story side wing with contrasting roof
    const wingGroup = new THREE.Group();
    wingGroup.position.set(mw * 0.5 + 2.9, 0, -md * 0.16);
    wingGroup.rotation.y = Math.PI * 0.5;
    addCompoundMass(wingGroup, {
      w: 6.4, d: 6.8, h1: 3.9, h2: 3.6, h3: 0, jetty: 0.45,
      roof: opts.wingRoof ?? (opts.roof === 'teal' ? 'terracotta' : 'teal'),
      lit: opts.wingLit ?? false,
      ridgeH: 3.3,
      dormers: false,
    });
    g.add(wingGroup);

    // Small wooden porch awning & stone courtyard planter tucked into the L corner
    const porchFloor = new THREE.Mesh(trackGeo(scaleBoxUVsMeters(new THREE.BoxGeometry(4.4, 0.4, 3.6), 4.4, 0.4, 3.6, 3.0)), matStoneTrim);
    porchFloor.position.set(mw * 0.5 + 2.1, 0.2, md * 0.26);
    g.add(porchFloor);
    const porchRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.8, 0.25, 3.8)), matWoodWarm);
    porchRoof.position.set(mw * 0.5 + 2.1, 3.6, md * 0.26);
    porchRoof.rotation.x = 0.2;
    g.add(porchRoof);
    for (const px of [mw * 0.5 + 4.1]) {
      for (const pz of [md * 0.26 - 1.5, md * 0.26 + 1.5]) {
        const post = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 3.4, 0.28)), matWoodDark);
        post.position.set(px, 1.8, pz);
        g.add(post);
      }
    }
    addFrontDoor(g, 0.8, md * 0.5, 0, false, false);
    addWindowFlowerBox(g, -2.1, 5.2, md * 0.5 + 0.85, 0, opts.seed ?? 1);
    addWindowFlowerBox(g, mw * 0.5 + 2.9, 4.9, -md * 0.16 + 3.65, 0, (opts.seed ?? 1) + 3);
    addHangingLantern(g, mw * 0.5 + 4.1, 3.1, md * 0.26 + 1.5, 0);
    addChimney(g, -mw * 0.24, mainInfo.topY + 0.7, -md * 0.24, mainInfo.ridgeH + 2.4, false, opts.smokeOut, opts.worldRef);
    if (opts.ivy !== false) {
      addCornerIvyDecal(g, -mw * 0.5 + 1.9, 3.2, md * 0.5 + 0.14, 0, 1.0, false);
    }
    return { group: g, footprint: { rx: mw * 0.5 + 4.8, rz: md * 0.5 + 1.0 } };
  }

  // =========================================================================
  // MẪU C: Nhà đôi kiểu thương gia / chữ T (có tháp góc bát giác mái chóp xanh + ban công gỗ)
  // =========================================================================
  function buildMerchantTowerC(opts = {}) {
    const g = new THREE.Group();
    const mw = opts.w ?? 10.6;
    const md = opts.d ?? 11.2;
    const mainInfo = addCompoundMass(g, {
      w: mw, d: md, h1: 4.5, h2: 4.2, h3: 3.4, jetty: 0.58,
      roof: opts.roof ?? 'terracotta',
      lit: true,
      ridgeH: 4.8,
      dormerCount: 2,
    });

    // Cross wing forming T silhouette
    const wing = new THREE.Group();
    wing.position.set(0, 0, -1.6);
    wing.rotation.y = Math.PI * 0.5;
    addCompoundMass(wing, {
      w: 6.8, d: mw + 4.4, h1: 4.2, h2: 3.9, h3: 0, jetty: 0.45,
      roof: opts.wingRoof ?? 'woodBrown',
      lit: false,
      ridgeH: 3.5,
      dormers: false,
    });
    g.add(wing);

    // Octagonal corner turret with teal-slate conical spire & gold finial
    const tx = -mw * 0.5 - 0.55;
    const tz = md * 0.5 - 0.65;
    const turBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.35, 2.55, 11.8, 8)), matStoneBase);
    turBase.position.set(tx, 5.2, tz);
    g.add(turBase);
    const turUpper = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.55, 2.45, 4.2, 8)), matTudorWin);
    turUpper.position.set(tx, 13.0, tz);
    g.add(turUpper);
    const turCap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(3.1, 6.2, 8)), matRoofMap.teal);
    turCap.position.set(tx, 18.0, tz);
    g.add(turCap);
    const turFin = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.45, 0)), matGold);
    turFin.position.set(tx, 21.3, tz);
    g.add(turFin);

    // 2nd-floor timber balcony with railings facing front (+Z)
    const bx = 1.6;
    const bz = md * 0.5 + 1.35;
    const balFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.8, 0.32, 1.8)), matWoodDark);
    balFloor.position.set(bx, 4.65, bz);
    g.add(balFloor);
    const balRail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.8, 0.16, 0.18)), matWoodWarm);
    balRail.position.set(bx, 5.65, bz + 0.8);
    g.add(balRail);
    for (const px of [-2.2, -1.1, 0, 1.1, 2.2]) {
      const post = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 1.0, 0.16)), matWoodDark);
      post.position.set(bx + px, 5.15, bz + 0.8);
      g.add(post);
    }

    addFrontDoor(g, 1.6, md * 0.5, 0, false, false);
    addWindowFlowerBox(g, bx, 5.65, bz + 0.9, 0, opts.seed ?? 2);
    addHangingLantern(g, mw * 0.5 - 0.6, 4.2, md * 0.5 + 0.25, 0);
    addChimney(g, mw * 0.26, mainInfo.topY + 0.8, -md * 0.26, mainInfo.ridgeH + 2.5, true, opts.smokeOut, opts.worldRef);
    if (opts.ivy !== false) {
      addCornerIvyDecal(g, mw * 0.5 - 1.9, 3.0, md * 0.5 + 0.14, 0, 1.0, true);
    }
    return { group: g, footprint: { rx: mw * 0.5 + 3.2, rz: md * 0.5 + 2.2 } };
  }

  // =========================================================================
  // MẪU D: Biệt thự quý tộc 3 tầng (13–15m wide, thềm đá rộng, 2 ống khói, mái kết hợp)
  // =========================================================================
  function buildNobleVillaD(opts = {}) {
    const g = new THREE.Group();
    const mw = opts.w ?? 14.2;
    const md = opts.d ?? 11.4;
    const mainInfo = addCompoundMass(g, {
      w: mw, d: md, h1: 4.8, h2: 4.4, h3: 3.8, jetty: 0.6,
      roof: opts.roof ?? 'teal',
      hipped: true,
      lit: true,
      ridgeH: 5.4,
      dormerCount: 2,
    });

    // Subtle symmetric front gabled portico bay with warm terracotta accent roof
    const port = new THREE.Group();
    port.position.set(0, 0, md * 0.5 + 1.2);
    addCompoundMass(port, {
      w: 6.2, d: 3.6, h1: 4.6, h2: 4.2, h3: 0, jetty: 0.35,
      roof: opts.accentRoof ?? 'terracotta',
      lit: true,
      ridgeH: 3.2,
      dormers: false,
    });
    g.add(port);

    // Grand wide stone terrace entrance stair apron
    const terr = new THREE.Mesh(trackGeo(scaleBoxUVsMeters(new THREE.BoxGeometry(8.8, 0.72, 2.8), 8.8, 0.72, 2.8, 4.0)), matStoneTrim);
    terr.position.set(0, 0.36, md * 0.5 + 3.4);
    g.add(terr);
    const terrStep = new THREE.Mesh(trackGeo(scaleBoxUVsMeters(new THREE.BoxGeometry(7.2, 0.38, 1.4), 7.2, 0.38, 1.4, 4.0)), matStoneTrim);
    terrStep.position.set(0, 0.19, md * 0.5 + 5.1);
    g.add(terrStep);

    addFrontDoor(g, 0, md * 0.5 + 3.0, 0, true, false);
    addWindowFlowerBox(g, -4.4, 5.6, md * 0.5 + 0.9, 0, 0);
    addWindowFlowerBox(g, 4.4, 5.6, md * 0.5 + 0.9, 0, 3);
    addWindowFlowerBox(g, -4.4, 10.0, md * 0.5 + 1.15, 0, 4);
    addWindowFlowerBox(g, 4.4, 10.0, md * 0.5 + 1.15, 0, 1);
    addHangingLantern(g, -2.5, 4.2, md * 0.5 + 3.1, 0);
    addHangingLantern(g, 2.5, 4.2, md * 0.5 + 3.1, 0);

    // Twin tall chimneys flanking the hipped roof
    addChimney(g, -mw * 0.34, mainInfo.topY + 0.8, -md * 0.14, mainInfo.ridgeH + 2.8, false, opts.smokeOut, opts.worldRef);
    addChimney(g, mw * 0.34, mainInfo.topY + 0.8, -md * 0.14, mainInfo.ridgeH + 2.6, false, null, null);
    addCornerIvyDecal(g, -mw * 0.5 + 2.1, 3.3, md * 0.5 + 0.14, 0, 1.1, false);
    return { group: g, footprint: { rx: mw * 0.5 + 1.2, rz: md * 0.5 + 3.6 } };
  }

  // =========================================================================
  // MẪU E: XƯỞNG RÈN CỔ (Blacksmith Forge — Hero Landmark!)
  // =========================================================================
  function buildBlacksmithForgeE(opts = {}) {
    const g = new THREE.Group();
    const emberMeshes = [];

    // 2-story stone workshop / smith residence wing
    const resInfo = addCompoundMass(g, {
      w: 10.2, d: 10.4, h1: 4.5, h2: 4.0, h3: 0, jetty: 0.45,
      ox: -4.2, oz: -0.6,
      roof: 'woodBrown',
      lit: true,
      ridgeH: 4.6,
      dormerCount: 1,
    });
    addFrontDoor(g, -4.2, 4.6, 0, false, false);
    addWindowFlowerBox(g, -6.2, 5.4, 5.45, 0, 2);

    // Stone floor platform for the open 3-sided forge pavilion
    const floor = new THREE.Mesh(trackGeo(scaleBoxUVsMeters(new THREE.BoxGeometry(10.8, 1.6, 10.8), 10.8, 1.6, 10.8, 4.0)), matStoneDark);
    floor.position.set(5.4, -0.5, -0.2);
    g.add(floor);

    // 4 heavy timber corner posts supporting wide open pitched forge shed roof
    const shedPostGeo = trackGeo(new THREE.BoxGeometry(0.65, 5.4, 0.65));
    for (const px of [1.2, 9.6]) {
      for (const pz of [-4.6, 4.4]) {
        const post = new THREE.Mesh(shedPostGeo, matWoodDark);
        post.position.set(px, 3.0, pz);
        g.add(post);
      }
    }
    const shedRoof = new THREE.Mesh(trackGeo(createGabledRoofGeo(10.8, 11.4, 3.6, 1.1)), matRoofMap.woodBrown);
    shedRoof.position.set(5.4, 5.6, -0.1);
    g.add(shedRoof);

    // Large brick furnace hearth with fake-glowing red-orange fire mouth!
    const hearth = new THREE.Mesh(trackGeo(scaleBoxUVsMeters(new THREE.BoxGeometry(4.2, 4.2, 3.6), 4.2, 4.2, 3.6, 2.4)), matBrick);
    hearth.position.set(5.2, 2.35, -3.2);
    g.add(hearth);
    const hearthHood = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.6, 1.1, 4.0)), matStoneDark);
    hearthHood.position.set(5.2, 4.65, -3.1);
    g.add(hearthHood);
    // Glowing fire pit recess facing front (+Z)
    const fireBack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.4, 1.7, 0.45)), matEmberGlow);
    fireBack.position.set(5.2, 1.85, -1.35);
    g.add(fireBack);
    const fireCore = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.5, 0.9, 0.55)), matEmberCore);
    fireCore.position.set(5.2, 1.55, -1.28);
    g.add(fireCore);
    emberMeshes.push(fireBack, fireCore);

    // Soaring stone forge chimney billowing thick smoke!
    addChimney(g, 5.2, 4.9, -3.4, 11.6, true, opts.smokeOut, opts.worldRef);
    addChimney(g, -6.2, resInfo.topY + 0.6, -2.6, 4.6, false, null, null);

    // Iron anvil resting on heavy oak stump
    const stump = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.68, 0.78, 1.05, 8)), matWoodDark);
    stump.position.set(4.9, 0.82, 0.9);
    g.add(stump);
    const anvilBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.15, 0.42, 0.7)), matIron);
    anvilBase.position.set(4.9, 1.52, 0.9);
    g.add(anvilBase);
    const anvilTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.85, 0.42, 0.76)), matSteel);
    anvilTop.position.set(5.05, 1.9, 0.9);
    g.add(anvilTop);

    // Wooden quenching tub filled with turquoise water
    const tub = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.05, 0.95, 1.05, 8)), matBarrel);
    tub.position.set(8.0, 0.8, 0.4);
    g.add(tub);
    const tubWater = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.88, 0.88, 0.14, 8)), matWater);
    tubWater.position.set(8.0, 1.3, 0.4);
    g.add(tubWater);

    // Rack of pixel swords & shields
    const rack = new THREE.Group();
    rack.position.set(2.2, 0.3, 2.8);
    rack.rotation.y = 0.25;
    const rFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.8, 2.0, 0.3)), matWoodDark);
    rFrame.position.y = 1.0;
    rack.add(rFrame);
    for (const sx of [-0.9, -0.3, 0.3]) {
      const blade = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 1.6, 0.1)), matSteel);
      blade.position.set(sx, 1.25, 0.22);
      rack.add(blade);
      const guard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.5, 0.14, 0.14)), matGold);
      guard.position.set(sx, 0.6, 0.22);
      rack.add(guard);
    }
    const shield = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.55, 0.42, 0.16, 6)), matWineRed);
    shield.rotation.x = Math.PI * 0.5;
    shield.position.set(0.95, 1.15, 0.22);
    rack.add(shield);
    g.add(rack);

    // Black coal pile + crates + anvil hanging sign
    for (const [cx, cz, s] of [[8.4, -2.5, 0.95], [7.6, -2.9, 0.72], [8.8, -1.7, 0.65]]) {
      const coal = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(s, 0)), matCoal);
      coal.scale.set(1.2, 0.75, 1.1);
      coal.position.set(cx, 0.6, cz);
      g.add(coal);
    }
    addHangingSign(g, 9.6, 4.4, 4.4, 0, matSignBlacksmith);
    addHangingLantern(g, 1.2, 4.4, 4.4, 0);

    return { group: g, emberMeshes, footprint: { rx: 11.2, rz: 6.4 } };
  }

  // =========================================================================
  // MẪU F: QUÁN RƯỢU LỚN (Angel's Share-style Grand Tavern — Hero Landmark!)
  // =========================================================================
  function buildTavernF(opts = {}) {
    const g = new THREE.Group();

    // Towering 3-story L-shaped stone-base tavern hall
    const mainInfo = addCompoundMass(g, {
      w: 12.6, d: 12.4, h1: 4.8, h2: 4.3, h3: 3.6, jetty: 0.62,
      ox: -2.0, oz: -1.4,
      roof: 'burgundy',
      lit: true,
      lit3: true,
      ridgeH: 5.2,
      dormerCount: 2,
    });
    const wing = new THREE.Group();
    wing.position.set(6.2, 0, -2.8);
    wing.rotation.y = Math.PI * 0.5;
    addCompoundMass(wing, {
      w: 8.2, d: 7.4, h1: 4.6, h2: 4.2, h3: 0, jetty: 0.5,
      roof: 'terracotta',
      lit: true,
      ridgeH: 3.8,
      dormers: true,
      dormerCount: 1,
    });
    g.add(wing);

    // Warm double-arch lit entrance + timber portico + beer-mug hanging sign
    addFrontDoor(g, -2.0, 4.8, 0, true, true);
    addHangingSign(g, 2.2, 4.6, 4.9, 0, matSignTavern);
    addHangingLantern(g, -5.2, 4.2, 4.8, 0);
    addHangingLantern(g, 1.2, 4.2, 4.8, 0);
    addWindowFlowerBox(g, -5.4, 5.7, 5.75, 0, 0);
    addWindowFlowerBox(g, 1.4, 5.7, 5.75, 0, 1);

    // 3 Giant Oak Wine/Ale Barrels beside front porch
    for (let i = 0; i < 3; i++) {
      const bx = 5.6 + (i === 2 ? 0.9 : i * 2.1);
      const bz = i === 2 ? 1.8 : 3.2;
      const by = i === 2 ? 0.1 : 1.05;
      const bar = new THREE.Mesh(giantBarrelGeo, matBarrel);
      bar.rotation.z = i === 2 ? 0 : Math.PI * 0.5;
      bar.rotation.y = i === 2 ? 0.3 : 0.0;
      bar.position.set(bx, by + (i === 2 ? 1.25 : 0.25), bz);
      g.add(bar);
      for (const ho of [-0.75, 0.75]) {
        const hoop = new THREE.Mesh(giantHoopGeo, matIron);
        hoop.rotation.z = bar.rotation.z;
        hoop.position.set(bx + (i === 2 ? 0 : ho), by + (i === 2 ? 1.25 + ho : 0.25), bz);
        g.add(hoop);
      }
    }

    // Outdoor stone patio terrace + vine pergola with glowing warm string-lights!
    const patio = new THREE.Mesh(trackGeo(scaleBoxUVsMeters(new THREE.BoxGeometry(10.8, 0.42, 6.2), 10.8, 0.42, 6.2, 3.6)), matStoneTrim);
    patio.position.set(5.2, 0.21, 5.6);
    g.add(patio);

    // Pergola beams & climbing vine canopies
    const pPostGeo = trackGeo(new THREE.BoxGeometry(0.32, 3.8, 0.32));
    for (const px of [1.0, 5.2, 9.4]) {
      for (const pz of [3.2, 8.0]) {
        const pp = new THREE.Mesh(pPostGeo, matWoodDark);
        pp.position.set(px, 2.2, pz);
        g.add(pp);
      }
    }
    for (let bz = 3.2; bz <= 8.01; bz += 1.6) {
      const beam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(9.2, 0.24, 0.24)), matWoodWarm);
      beam.position.set(5.2, 4.15, bz);
      g.add(beam);
    }
    const vineRoof = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(8.8, 5.0)), matPergolaVine);
    vineRoof.rotation.x = -Math.PI * 0.5;
    vineRoof.position.set(5.2, 4.32, 5.6);
    g.add(vineRoof);

    // Warm string-light bulbs draped along pergola edge
    for (let bx = 1.6; bx <= 8.8; bx += 1.4) {
      const bulb = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.24, 0.24)), matLampGlow);
      bulb.position.set(bx, 3.88 - Math.abs(bx - 5.2) * 0.04, 8.0);
      g.add(bulb);
    }

    // Patio wooden tables, benches & beer tankards
    for (const [tx, tz] of [[3.2, 5.8], [7.2, 5.8]]) {
      const tg = new THREE.Group();
      tg.position.set(tx, 0.42, tz);
      const tTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 0.2, 1.35)), matWoodWarm);
      tTop.position.y = 0.85;
      tg.add(tTop);
      for (const sx of [-0.9, 0.9]) {
        const leg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.85, 0.9)), matWoodDark);
        leg.position.set(sx, 0.42, 0);
        tg.add(leg);
      }
      for (const sz of [-1.02, 1.02]) {
        const ben = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.3, 0.16, 0.44)), matWoodWarm);
        ben.position.set(0, 0.48, sz);
        tg.add(ben);
      }
      // Foaming tankards on table
      for (const [mx, mz] of [[-0.5, 0.15], [0.45, -0.2]]) {
        const mug = new THREE.Mesh(tankardGeo, matBarrel);
        mug.position.set(mx, 1.08, mz);
        tg.add(mug);
        const foam = new THREE.Mesh(mugFoamGeo, matFlowerCream);
        foam.position.set(mx, 1.24, mz);
        tg.add(foam);
      }
      g.add(tg);
    }

    addChimney(g, -6.0, mainInfo.topY + 0.8, -3.6, mainInfo.ridgeH + 2.8, false, opts.smokeOut, opts.worldRef);
    addChimney(g, 2.0, mainInfo.topY + 0.8, -3.2, mainInfo.ridgeH + 1.8, false, null, null);
    addCornerIvyDecal(g, -8.3 + 2.0, 3.6, 4.95, 0, 1.15, false);

    return { group: g, footprint: { rx: 11.4, rz: 9.2 } };
  }

  // =========================================================================
  // HIỆU HOA & NHÀ KÍNH NHỎ (Flower Shop & Glass Conservatory)
  // =========================================================================
  function buildFlowerShopGreenhouse(opts = {}) {
    const g = new THREE.Group();
    const shopInfo = addCompoundMass(g, {
      w: 7.4, d: 7.6, h1: 3.8, h2: 3.4, h3: 0, jetty: 0.42,
      ox: -2.4, oz: 0,
      roof: 'teal',
      lit: true,
      ridgeH: 3.5,
      dormers: false,
    });
    // Timber & glass greenhouse wing overflowing with pixel flowers
    const ghFrame = new THREE.Mesh(trackGeo(scaleBoxUVsMeters(new THREE.BoxGeometry(5.6, 1.1, 6.2), 5.6, 1.1, 6.2, 3.5)), matStoneBase);
    ghFrame.position.set(3.8, 0.55, 0);
    g.add(ghFrame);
    const ghGlass = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.2, 3.1, 5.8)), matGlass);
    ghGlass.position.set(3.8, 2.6, 0);
    g.add(ghGlass);
    const ghRoof = new THREE.Mesh(trackGeo(createGabledRoofGeo(5.4, 6.0, 2.2, 0.25)), matGlass);
    ghRoof.position.set(3.8, 4.15, 0);
    g.add(ghRoof);
    for (const px of [1.2, 3.8, 6.4]) {
      for (const pz of [-2.9, 2.9]) {
        const post = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 3.3, 0.24)), matWoodWarm);
        post.position.set(px, 2.6, pz);
        g.add(post);
      }
    }
    // Exterior stepped flower shelves bursting with colors
    for (let s = 0; s < 3; s++) {
      const shelf = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.4, 0.35 + s * 0.25, 0.8)), matWoodWarm);
      shelf.position.set(3.8, 0.22 + s * 0.12, 3.6 - s * 0.45);
      g.add(shelf);
      for (let k = -1.6; k <= 1.61; k += 0.8) {
        const pot = new THREE.Mesh(fPetalGeo, flowerMats[Math.abs(Math.round(k * 2 + s)) % flowerMats.length]);
        pot.scale.set(1.4, 1.5, 1.4);
        pot.position.set(3.8 + k, 0.55 + s * 0.25, 3.6 - s * 0.45);
        g.add(pot);
      }
    }
    addFrontDoor(g, -2.4, 3.8, 0, false, false);
    addHangingSign(g, 0.8, 3.9, 3.8, 0, matSignFlower);
    addChimney(g, -4.4, shopInfo.topY + 0.5, -1.6, 3.4, false, null, null);
    addCornerIvyDecal(g, -6.0 + 1.8, 2.8, 3.92, 0, 0.9, false);
    return { group: g, footprint: { rx: 7.2, rz: 4.8 } };
  }

  // =========================================================================
  // SẠP CHỢ ĐA MÀU & SẠP GIẢ KIM (Market Stall with displayed goods!)
  // =========================================================================
  function buildMarketStallRich(colorIdx = 0, isAlchemist = false) {
    const g = new THREE.Group();
    const awningMat = isAlchemist ? matAwningAlchemist : matAwnings[colorIdx % matAwnings.length];
    const counter = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.6, 1.25, 2.1)), matWoodWarm);
    counter.position.y = 0.62;
    g.add(counter);

    const postGeo = trackGeo(new THREE.BoxGeometry(0.22, 3.3, 0.22));
    for (const sx of [-2.1, 2.1]) {
      for (const sz of [-0.9, 0.9]) {
        const p = new THREE.Mesh(postGeo, matWoodDark);
        p.position.set(sx, 1.65, sz);
        g.add(p);
      }
    }
    const awning = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.1, 0.18, 3.1)), awningMat);
    awning.position.set(0, 3.25, 0.12);
    awning.rotation.x = 0.22;
    g.add(awning);

    if (isAlchemist) {
      // Glowing cyan/pink/gold alchemy potion vials
      const potionMats = [matPotionCyan, matPotionPink, matPotionGold, matPotionCyan];
      for (let i = 0; i < 4; i++) {
        const vx = -1.4 + i * 0.92;
        const vial = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.22, 0.3, 0.68, 6)), potionMats[i]);
        vial.position.set(vx, 1.56, 0.2);
        g.add(vial);
        const cork = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.11, 0.12, 0.2, 5)), matWoodDark);
        cork.position.set(vx, 1.98, 0.2);
        g.add(cork);
      }
    } else if (colorIdx % 3 === 0) {
      // Fresh veggies crates
      for (const [ox, m] of [[-1.3, matVeggieOrange], [0, matVeggieGreen], [1.3, matFlowerRed]]) {
        const crate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 0.42, 1.1)), matWoodDark);
        crate.position.set(ox, 1.42, 0.1);
        g.add(crate);
        const pile = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(0.45, 0)), m);
        pile.scale.set(1.1, 0.72, 1.0);
        pile.position.set(ox, 1.66, 0.1);
        g.add(pile);
      }
    } else if (colorIdx % 3 === 1) {
      // Pottery / ceramic amphora jars
      for (const [ox, h] of [[-1.2, 0.78], [0, 1.02], [1.25, 0.7]]) {
        const jar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.22, 0.36, h, 7)), matCeramic);
        jar.position.set(ox, 1.25 + h * 0.5, 0.15);
        g.add(jar);
      }
    } else {
      // Bakery loaves + wine barrel
      for (const ox of [-1.2, -0.3, 0.6]) {
        const loaf = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.68, 0.36, 0.5)), matBread);
        loaf.position.set(ox, 1.44, 0.18);
        g.add(loaf);
      }
      const keg = new THREE.Mesh(barrelBodyGeo, matBarrel);
      keg.scale.set(0.68, 0.62, 0.68);
      keg.position.set(1.45, 1.68, 0);
      g.add(keg);
    }
    return g;
  }

  // =========================================================================
  // BẢNG NHIỆM VỤ HỘI MẠO HIỂM (Guild Quest Board)
  // =========================================================================
  function buildQuestBoard() {
    const g = new THREE.Group();
    for (const sx of [-2.2, 2.2]) {
      const post = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.36, 4.4, 0.36)), matWoodDark);
      post.position.set(sx, 2.2, 0);
      g.add(post);
    }
    const board = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.1, 2.5, 0.28)), matQuestBoard);
    board.position.set(0, 2.5, 0);
    g.add(board);
    const roof = new THREE.Mesh(trackGeo(createGabledRoofGeo(1.7, 5.4, 1.15, 0.35)), matRoofMap.terracotta);
    roof.rotation.y = Math.PI * 0.5;
    roof.position.set(0, 4.15, 0);
    g.add(roof);
    addHangingLantern(g, 2.2, 3.3, 0.35, 0);
    return g;
  }

  // =========================================================================
  // QUÁN ĂN / BẾP NẤU NGOÀI TRỜI (Good Hunter Cooking Stall)
  // =========================================================================
  function buildCookingStall() {
    const g = new THREE.Group();
    const emberMeshes = [];
    // Green-cream striped food stall pavilion
    const stall = buildMarketStallRich(2, false);
    g.add(stall);
    // Brick cooking hearth + cast-iron soup pot + fake-glowing flame
    const stove = new THREE.Mesh(trackGeo(scaleBoxUVsMeters(new THREE.BoxGeometry(1.7, 1.15, 1.4), 1.7, 1.15, 1.4, 2.0)), matBrick);
    stove.position.set(2.9, 0.58, 0.2);
    g.add(stove);
    const fire = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.9, 0.45, 0.9)), matEmberGlow);
    fire.position.set(2.9, 1.2, 0.2);
    g.add(fire);
    emberMeshes.push(fire);
    const pot = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.58, 0.48, 0.72, 8)), matIron);
    pot.position.set(2.9, 1.62, 0.2);
    g.add(pot);
    const broth = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.46, 0.46, 0.1, 8)), matEmberCore);
    broth.position.set(2.9, 1.96, 0.2);
    g.add(broth);
    // Hanging fork-and-knife sign
    addHangingSign(g, -2.1, 3.0, 0.95, 0, matSignFood);
    // Outdoor patron dining table
    const tGroup = new THREE.Group();
    tGroup.position.set(0.0, 0, 3.1);
    const top = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 0.2, 1.3)), matWoodWarm);
    top.position.y = 0.86;
    tGroup.add(top);
    for (const sx of [-0.9, 0.9]) {
      const leg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.22, 0.86, 0.85)), matWoodDark);
      leg.position.set(sx, 0.43, 0);
      tGroup.add(leg);
    }
    for (const sz of [-0.98, 0.98]) {
      const bench = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 0.16, 0.42)), matWoodWarm);
      bench.position.set(0, 0.48, sz);
      tGroup.add(bench);
    }
    g.add(tGroup);
    return { group: g, emberMeshes };
  }

  // =========================================================================
  // ĐIỂM DỊCH CHUYỂN (Teleport Waypoint — fake cyan glow, zero PointLight!)
  // =========================================================================
  function buildWaypoint() {
    const g = new THREE.Group();
    const base = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.15, 1.55, 0.8, 8)), matStoneTrim);
    base.position.y = 0.4;
    g.add(base);
    const pillar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.45, 0.72, 3.4, 6)), matStoneDark);
    pillar.position.y = 2.4;
    g.add(pillar);
    const rim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.92, 0.1, 6, 16)), matWaypointGlow);
    rim.rotation.x = Math.PI * 0.5;
    rim.position.y = 0.85;
    g.add(rim);
    const crystal = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.85, 0)), matWaypointGlow);
    crystal.scale.set(0.68, 1.65, 0.68);
    crystal.position.y = 5.4;
    g.add(crystal);
    const halo = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(3.2, 3.2)), matWaypointHalo);
    halo.rotation.x = -Math.PI * 0.5;
    halo.position.y = 0.92;
    g.add(halo);
    return { group: g, crystal, baseY: 5.4 };
  }

  function syncAtmosphere(preset) {
    if (preset.id === 'night') {
      matTudorLit.emissiveIntensity = 1.6;
      matLampGlow.color.set('#ffebaa');
      matEmberGlow.color.set('#ff9933');
      matEmberCore.color.set('#fff08a');
    } else if (preset.id === 'golden') {
      matTudorLit.emissiveIntensity = 0.92;
      matLampGlow.color.set('#ffe299');
      matEmberGlow.color.set('#ff8229');
      matEmberCore.color.set('#ffd966');
    } else if (preset.id === 'morning') {
      matTudorLit.emissiveIntensity = 0.34;
      matLampGlow.color.set('#ffdd85');
      matEmberGlow.color.set('#ff7024');
      matEmberCore.color.set('#ffc64b');
    } else {
      matTudorLit.emissiveIntensity = 0.18;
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
    materials: {
      matStoneBase,
      matStoneTrim,
      matStoneDark,
      matWoodDark,
      matWoodWarm,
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
