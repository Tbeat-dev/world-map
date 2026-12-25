import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createSeededRng } from './layout.js';
import { getTerrainHeight, getTerrainNormal } from './terrain.js';

/**
 * Create a curved low-poly tapered limb/trunk tube with radial segments.
 * Anchored in local space; vertex color softly tints mossy green only near root base.
 */
function buildTaperedBranch(points, radii, radialSegs = 6, vScale = 0.55, baseY = 0) {
  const rings = points.length;
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  const up = new THREE.Vector3(0, 1, 0);
  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const pVec = new THREE.Vector3();
  const woodCol = new THREE.Color('#ffffff');
  const mossCol = new THREE.Color('#7ca367');
  const tmpCol = new THREE.Color();

  let accumLen = 0;

  for (let i = 0; i < rings; i++) {
    const p = points[i];
    if (i > 0) accumLen += p.distanceTo(points[i - 1]);

    if (i === 0) tangent.subVectors(points[1], points[0]).normalize();
    else if (i === rings - 1) tangent.subVectors(points[rings - 1], points[rings - 2]).normalize();
    else tangent.subVectors(points[i + 1], points[i - 1]).normalize();

    const ref = Math.abs(tangent.dot(up)) > 0.92 ? new THREE.Vector3(1, 0, 0) : up;
    side.crossVectors(tangent, ref).normalize();
    forward.crossVectors(side, tangent).normalize();

    const rad = radii[i];
    for (let s = 0; s <= radialSegs; s++) {
      const theta = (s / radialSegs) * Math.PI * 2;
      const cs = Math.cos(theta);
      const sn = Math.sin(theta);

      pVec
        .copy(p)
        .addScaledVector(side, cs * rad)
        .addScaledVector(forward, sn * rad);

      positions.push(pVec.x, pVec.y, pVec.z);
      uvs.push(s / radialSegs, accumLen * vScale);

      // Gentle mossy green tint only near the bottom ~1.1m of each trunk/root
      const hAboveGround = pVec.y - baseY;
      const mossT = Math.max(0, Math.min(1, 1 - (hAboveGround + 0.1) / 1.25));
      tmpCol.copy(woodCol).lerp(mossCol, mossT * mossT * 0.78);
      colors.push(tmpCol.r, tmpCol.g, tmpCol.b);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < rings - 1; i++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = i * stride + s;
      const b = a + 1;
      const c = (i + 1) * stride + s;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Custom ShaderMaterial for pixel alpha-cutout tree foliage.
 * Uses SPHERICAL NORMALS radiating from each canopy/lobe center so flat leaf cards
 * blend into luminous, billowing Studio Ghibli volumes instead of noisy flat cards!
 */
export function createFoliageMaterial(map, variant = 'oak') {
  const isPine = variant === 'pine' || variant === 'pineSnow';
  const isLandmark = variant === 'landmark';
  const isSnow = variant === 'pineSnow';
  const isAutumnGold = variant === 'autumnGold';
  const isAutumnRed = variant === 'autumnRed';
  const isMidBanyan = variant === 'midBanyan';
  const isBlossom = variant === 'blossom';

  const shade = isSnow
    ? '#1f494f'
    : isPine
      ? '#14443e'
      : isAutumnRed
        ? '#591e1a'
        : isAutumnGold
          ? '#753915'
          : isBlossom
            ? '#8f4a62'
            : isMidBanyan
              ? '#174036'
              : isLandmark
                ? '#24603f'
                : '#174b41';
  const mid = isSnow
    ? '#3d786b'
    : isPine
      ? '#2b7749'
      : isAutumnRed
        ? '#bf4220'
        : isAutumnGold
          ? '#d68922'
          : isBlossom
            ? '#df8fa6'
            : isMidBanyan
              ? '#2e7d47'
              : isLandmark
                ? '#6eb539'
                : '#409442';
  const sun = isSnow
    ? '#eff6fc'
    : isPine
      ? '#6fb852'
      : isAutumnRed
        ? '#f28738'
        : isAutumnGold
          ? '#f8d852'
          : isBlossom
            ? '#ffebf0'
            : isMidBanyan
              ? '#7bc257'
              : isLandmark
                ? '#e3e050'
                : '#aad445';

  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uTime: { value: 0 },
      uWindStrength: { value: 1.0 },
      uSunDir: { value: new THREE.Vector3(0.55, 0.68, 0.48).normalize() },
      uSunColor: { value: new THREE.Color('#fff2d2') },
      uSunIntensity: { value: 2.35 },
      uHemiSky: { value: new THREE.Color('#a4d4ff') },
      uHemiGround: { value: new THREE.Color('#446e48') },
      uHemiIntensity: { value: 1.45 },
      uFogColor: { value: new THREE.Color('#cde6f0') },
      uFogDensity: { value: 0.0031 },
      uShadeTint: { value: new THREE.Color(shade) },
      uMidTint: { value: new THREE.Color(mid) },
      uSunTint: { value: new THREE.Color(sun) },
      uIsPine: { value: isPine ? 1.0 : 0.0 },
      uPreserveBright: { value: isSnow || isLandmark || isBlossom ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aCanopyCenter;
      attribute vec3 aCrownInfo; // x: heightT (0..1), y: lobeAO (0.3..1), z: phase
      attribute vec3 aLeafTint;

      uniform float uTime;
      uniform float uWindStrength;
      uniform vec3 uSunDir;

      varying vec2 vUv;
      varying vec3 vSphereNormal;
      varying vec3 vCrownInfo;
      varying vec3 vLeafTint;
      varying vec3 vWorldPos;
      varying float vFogDepth;

      void main() {
        vUv = uv;
        vCrownInfo = aCrownInfo;
        vLeafTint = aLeafTint;

        vec4 worldCardCenter = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);

        float phase = aCrownInfo.z * 6.28318;
        float sway = sin(uTime * 1.15 + phase + worldCardCenter.x * 0.12) * 0.085 * uWindStrength * (0.35 + aCrownInfo.x * 0.65);
        float flutter = sin(uTime * 3.2 + phase * 1.7 + worldPos.x * 1.2 + worldPos.z * 1.0) * 0.038 * uWindStrength * (uv.y - 0.15);

        worldPos.x += sway + flutter;
        worldPos.z += sway * 0.55 - flutter * 0.6;
        worldPos.y += cos(uTime * 1.4 + phase) * 0.025 * uWindStrength;

        vec3 n = worldCardCenter.xyz - aCanopyCenter;
        n.y += 0.35 * max(0.4, length(n));
        vSphereNormal = normalize(n);

        vWorldPos = worldPos.xyz;
        vec4 mvPosition = viewMatrix * worldPos;
        vFogDepth = -mvPosition.z;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunIntensity;
      uniform vec3 uHemiSky;
      uniform vec3 uHemiGround;
      uniform float uHemiIntensity;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uShadeTint;
      uniform vec3 uMidTint;
      uniform vec3 uSunTint;
      uniform float uIsPine;
      uniform float uPreserveBright;

      varying vec2 vUv;
      varying vec3 vSphereNormal;
      varying vec3 vCrownInfo;
      varying vec3 vLeafTint;
      varying vec3 vWorldPos;
      varying float vFogDepth;

      const float RECIPROCAL_PI = 0.31830988618;

      void main() {
        vec4 texel = texture2D(uMap, vUv);
        if (texel.a < 0.5) discard;

        vec3 sunDir = normalize(uSunDir);
        float nDotL = dot(normalize(vSphereNormal), sunDir);
        float wrap = clamp(nDotL * 0.55 + 0.52, 0.0, 1.0);

        float heightFactor = vCrownInfo.x;
        float ao = vCrownInfo.y;
        float lightBand = wrap * 0.58 + heightFactor * 0.32 + (ao - 0.5) * 0.28;

        float cel = mix(
          lightBand,
          smoothstep(0.18, 0.44, lightBand) * 0.48 + smoothstep(0.56, 0.86, lightBand) * 0.52,
          0.45
        );

        vec3 rampColor = mix(uShadeTint, uMidTint, smoothstep(0.08, 0.56, cel));
        rampColor = mix(rampColor, uSunTint, smoothstep(0.58, 0.98, cel));

        // Preserve blossom cream/peach highlights on Landmark & crisp white snow caps on Alpine Pines
        float lum = dot(texel.rgb, vec3(0.299, 0.587, 0.114));
        float isBrightCap = step(0.76, lum) * uPreserveBright;
        vec3 foliageDetail = mix(rampColor * (0.72 + 0.36 * lum), texel.rgb * 1.02, isBrightCap * 0.78);
        foliageDetail *= vLeafTint;

        vec3 sunIrrad = uSunColor * (uSunIntensity * RECIPROCAL_PI) * (0.28 + 0.58 * max(nDotL * 0.5 + 0.5, 0.0));
        vec3 hemiIrrad = mix(uHemiGround, uHemiSky, 0.5 + 0.5 * vSphereNormal.y) * (uHemiIntensity * RECIPROCAL_PI * 0.88);

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float rim = pow(clamp(1.0 - max(dot(viewDir, normalize(vSphereNormal)), 0.0), 0.0, 1.0), 2.6);
        float sunAlign = clamp(dot(-viewDir, sunDir) * 0.5 + 0.5, 0.0, 1.0);
        vec3 rimGlow = uSunColor * rim * sunAlign * 0.16 * (0.35 + 0.65 * heightFactor);

        vec3 lit = foliageDetail * (sunIrrad + hemiIrrad) + foliageDetail * rimGlow;

        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        fogFactor = clamp(fogFactor, 0.0, 1.0);
        vec3 finalColor = mix(lit, uFogColor, fogFactor);

        gl_FragColor = vec4(finalColor, 1.0);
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
 * Create crossed 2-card cluster geometry (1.0 x 1.0) so each leaf card reads voluminous from any orbit angle.
 */
export function createLeafCardGeometry(size = 1.0, droop = 0.0) {
  const half = size * 0.5;
  const positions = new Float32Array([
    -half, -half + droop, 0,
     half, -half + droop, 0,
     half,  half, 0,
    -half,  half, 0,
    0, -half + droop, -half * 0.92,
    0, -half + droop,  half * 0.92,
    0,  half,  half * 0.92,
    0,  half, -half * 0.92,
  ]);
  const uvs = new Float32Array([
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
  ]);
  const indices = [
    0, 1, 2, 0, 2, 3,
    4, 5, 6, 4, 6, 7,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Single angled drooping pine bough card geometry.
 */
export function createPineCardGeometry() {
  const geo = new THREE.PlaneGeometry(1.0, 1.0, 1, 1);
  geo.translate(0, -0.45, 0);
  return geo;
}

/**
 * Build a charming composite low-poly Ghibli wooden arched footbridge spanning a river.
 */
export function createBridgeMesh(spec, woodTexture) {
  const group = new THREE.Group();
  group.name = spec.id;

  const { length, width, deckY } = spec;
  const segs = 12;
  const deckParts = [];
  const timberParts = [];

  const pushPart = (list, geo, colorHex = null) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (colorHex !== null) {
      const c = new THREE.Color(colorHex);
      const count = g.attributes.position.count;
      const cols = new Float32Array(count * 3);
      for (let k = 0; k < count; k++) {
        cols[k * 3] = c.r;
        cols[k * 3 + 1] = c.g;
        cols[k * 3 + 2] = c.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    }
    list.push(g);
  };

  // Gently arched plank deck segments + side rails
  for (let i = 0; i < segs; i++) {
    const t = (i + 0.5) / segs;
    const x = (t - 0.5) * length;
    const arch = Math.sin(t * Math.PI) * 1.15;
    const slope = Math.cos(t * Math.PI) * (Math.PI / length) * 1.15;
    const rotZ = Math.atan(slope);
    const segLen = length / segs + 0.08;

    const plank = new THREE.BoxGeometry(segLen, 0.28, width);
    plank.rotateZ(rotZ);
    plank.translate(x, deckY + arch, 0);
    pushPart(deckParts, plank);

    // Side structural stringer beams & handrails
    for (const side of [-1, 1]) {
      const beam = new THREE.BoxGeometry(segLen, 0.36, 0.34);
      beam.rotateZ(rotZ);
      beam.translate(x, deckY + arch - 0.16, side * (width * 0.48));
      pushPart(timberParts, beam, 0x5c3e26);

      const rail = new THREE.BoxGeometry(segLen, 0.16, 0.22);
      rail.rotateZ(rotZ);
      rail.translate(x, deckY + arch + 1.05, side * (width * 0.46));
      pushPart(timberParts, rail, 0x7a5434);
    }
  }

  // Vertical railing posts, end caps & support pilings sunk deep into riverbed
  const postCount = 6;
  for (let i = 0; i < postCount; i++) {
    const t = i / (postCount - 1);
    const x = (t - 0.5) * length * 0.94;
    const arch = Math.sin(t * Math.PI) * 1.15;
    const topY = deckY + arch + 1.32;

    for (const side of [-1, 1]) {
      const z = side * (width * 0.46);
      const post = new THREE.BoxGeometry(0.32, 1.45, 0.32);
      post.translate(x, deckY + arch + 0.65, z);
      pushPart(timberParts, post, 0x734f31);

      if (i === 0 || i === postCount - 1) {
        const cap = new THREE.BoxGeometry(0.46, 0.24, 0.46);
        cap.translate(x, topY + 0.14, z);
        pushPart(timberParts, cap, 0xebd38f);
      }

      if (i === 1 || i === 2 || i === 3 || i === 4) {
        const piling = new THREE.CylinderGeometry(0.24, 0.28, deckY + arch + 3.6, 6);
        piling.translate(x, (deckY + arch - 3.6) * 0.5, z * 0.92);
        pushPart(timberParts, piling, 0x4f3520);
      }
    }
  }

  const deckGeo = mergeGeometries(deckParts, false);
  const deckMat = new THREE.MeshLambertMaterial({ map: woodTexture, color: 0xffffff });
  group.add(new THREE.Mesh(deckGeo, deckMat));

  const timberGeo = mergeGeometries(timberParts, false);
  const timberMat = new THREE.MeshLambertMaterial({ vertexColors: true, color: 0xffffff });
  group.add(new THREE.Mesh(timberGeo, timberMat));

  deckParts.forEach((g) => g.dispose());
  timberParts.forEach((g) => g.dispose());

  group.position.set(spec.x, 0, spec.z);
  group.rotation.y = spec.rotY;
  return group;
}

/**
 * Append wood geometry for an Oak, Autumn Oak, or Landmark Great Tree.
 * Returns asymmetric canopy lobe centers (in world space) to dress with leaf cards.
 */
export function buildBroadleafSkeleton(tree, woodParts, isLandmark) {
  const rng = createSeededRng(tree.seed);
  const s = tree.scale;
  const rot = tree.rotation;
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);

  const toWorld = (lx, ly, lz) =>
    new THREE.Vector3(
      tree.x + lx * cosR - lz * sinR,
      tree.y + ly,
      tree.z + lx * sinR + lz * cosR
    );

  // Sink trunk base ~0.35m below terrain surface so roots NEVER float on hillsides
  const buryY = isLandmark ? -0.55 : -0.35 * s;
  const trunkH = isLandmark ? 5.6 : 3.55 * s;
  const rBase = isLandmark ? 1.15 : 0.48 * s;
  const rTop = isLandmark ? 0.62 : 0.27 * s;

  // Gently curving 6-sided trunk
  const leanX = (rng() - 0.5) * (isLandmark ? 0.85 : 0.6 * s);
  const leanZ = (rng() - 0.5) * (isLandmark ? 0.85 : 0.6 * s);
  const twistMidX = (rng() - 0.5) * (isLandmark ? 0.9 : 0.45 * s);
  const twistMidZ = (rng() - 0.5) * (isLandmark ? 0.9 : 0.45 * s);

  const trunkPts = [
    toWorld(0, buryY, 0),
    toWorld(twistMidX * 0.4, trunkH * 0.34, twistMidZ * 0.4),
    toWorld(twistMidX, trunkH * 0.68, twistMidZ),
    toWorld(leanX, trunkH, leanZ),
  ];
  const trunkRads = [rBase * 1.18, rBase * 0.84, rBase * 0.72, rTop];
  woodParts.push(buildTaperedBranch(trunkPts, trunkRads, isLandmark ? 7 : 6, 0.38, tree.y));

  // 3-4 flared buttress roots gripping down into slope
  const rootCount = isLandmark ? 4 : 3;
  for (let i = 0; i < rootCount; i++) {
    const a = (i / rootCount) * Math.PI * 2 + rng() * 0.55;
    const reach = (isLandmark ? 2.8 : 1.25 * s) * (0.85 + rng() * 0.3);
    const localStartX = Math.cos(a) * rBase * 0.42;
    const localStartZ = Math.sin(a) * rBase * 0.42;
    const localMidX = Math.cos(a) * reach * 0.58;
    const localMidZ = Math.sin(a) * reach * 0.58;
    const localEndX = Math.cos(a) * reach;
    const localEndZ = Math.sin(a) * reach;

    const endWorld = toWorld(localEndX, 0, localEndZ);
    endWorld.y = getTerrainHeight(endWorld.x, endWorld.z) - 0.3;

    const rootPts = [
      toWorld(localStartX, trunkH * (isLandmark ? 0.28 : 0.24), localStartZ),
      toWorld(localMidX, 0.18 * s, localMidZ),
      endWorld,
    ];
    woodParts.push(
      buildTaperedBranch(
        rootPts,
        [rBase * 0.5, rBase * 0.32, rBase * 0.12],
        5,
        0.48,
        tree.y
      )
    );
  }

  // Splitting upper branches reaching directly into asymmetric canopy lobes
  const branchCount = isLandmark ? 4 : 2 + Math.floor(rng() * 2);
  const lobes = [];
  const crownBase = trunkPts[trunkPts.length - 1];

  for (let i = 0; i < branchCount; i++) {
    const a = (i / branchCount) * Math.PI * 2 + rng() * 0.7;
    const spread = (isLandmark ? 3.5 : 1.75 * s) * (0.82 + rng() * 0.36);
    const rise = (isLandmark ? 2.3 : 1.45 * s) * (0.8 + rng() * 0.35);

    const endPt = toWorld(
      leanX + Math.cos(a) * spread,
      trunkH + rise,
      leanZ + Math.sin(a) * spread
    );
    const midPt = new THREE.Vector3()
      .addVectors(crownBase, endPt)
      .multiplyScalar(0.5);
    midPt.y += (rng() - 0.3) * 0.45 * s;

    woodParts.push(
      buildTaperedBranch(
        [crownBase.clone().add(new THREE.Vector3(0, -0.35 * s, 0)), midPt, endPt],
        [rTop * 0.76, rTop * 0.48, rTop * 0.24],
        5,
        0.45,
        tree.y
      )
    );

    lobes.push({
      center: endPt.clone().add(new THREE.Vector3(0, isLandmark ? 0.55 : 0.45 * s, 0)),
      radius: (isLandmark ? 3.05 : tree.type === 'midBanyan' ? 2.25 * s : 1.78 * s) * (0.9 + rng() * 0.25),
    });

    // Mid-size banyan trees drop 4–6 slender aerial prop roots from wide horizontal limbs
    if (tree.type === 'midBanyan') {
      const aRootX = endPt.x * 0.72 + tree.x * 0.28;
      const aRootZ = endPt.z * 0.72 + tree.z * 0.28;
      const gY = getTerrainHeight(aRootX, aRootZ);
      const aStart = new THREE.Vector3(aRootX, endPt.y - 0.15 * s, aRootZ);
      const aEnd = new THREE.Vector3(aRootX + (rng() - 0.5) * 0.35 * s, gY - 0.4, aRootZ + (rng() - 0.5) * 0.35 * s);
      woodParts.push(buildTaperedBranch([aStart, aEnd], [0.11 * s, 0.09 * s], 4, 0.5, tree.y));
    }
  }

  const apexCenter = crownBase.clone().add(
    new THREE.Vector3((rng() - 0.5) * 0.8 * s, isLandmark ? 4.4 : 2.85 * s, (rng() - 0.5) * 0.8 * s)
  );
  lobes.push({
    center: apexCenter,
    radius: isLandmark ? 3.65 : 2.05 * s,
  });

  const extraLobes = isLandmark ? 5 : 2 + Math.floor(rng() * 2);
  for (let i = 0; i < extraLobes; i++) {
    const a = rng() * Math.PI * 2;
    const d = (isLandmark ? 2.2 : 1.1 * s) + rng() * (isLandmark ? 2.6 : 1.1 * s);
    const dy = (isLandmark ? 1.9 : 1.4 * s) + rng() * (isLandmark ? 2.7 : 1.4 * s);
    lobes.push({
      center: crownBase.clone().add(new THREE.Vector3(Math.cos(a) * d, dy, Math.sin(a) * d)),
      radius: (isLandmark ? 2.6 : 1.48 * s) * (0.85 + rng() * 0.35),
    });
  }

  const globalCenter = new THREE.Vector3();
  for (const l of lobes) globalCenter.add(l.center);
  globalCenter.divideScalar(lobes.length);
  globalCenter.y -= isLandmark ? 0.5 : 0.25 * s;

  return { lobes, globalCenter, rng };
}

/**
 * Append wood geometry and populate drooping serrated needle tiers for a Pine/Snow-Pine tree.
 */
export function buildPineTree(tree, woodParts, pineCards) {
  const rng = createSeededRng(tree.seed);
  const s = tree.scale;
  const totalH = (8.8 + rng() * 2.4) * s;
  const rBase = 0.36 * s;

  const trunkPts = [
    new THREE.Vector3(tree.x, tree.y - 0.38, tree.z),
    new THREE.Vector3(tree.x + (rng() - 0.5) * 0.16, tree.y + totalH * 0.45, tree.z + (rng() - 0.5) * 0.16),
    new THREE.Vector3(tree.x + (rng() - 0.5) * 0.24, tree.y + totalH * 0.92, tree.z + (rng() - 0.5) * 0.24),
  ];
  woodParts.push(buildTaperedBranch(trunkPts, [rBase, rBase * 0.56, 0.08 * s], 6, 0.42, tree.y));

  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + rng() * 0.6;
    const ex = tree.x + Math.cos(a) * 0.85 * s;
    const ez = tree.z + Math.sin(a) * 0.85 * s;
    woodParts.push(
      buildTaperedBranch(
        [
          new THREE.Vector3(tree.x, tree.y + 0.55 * s, tree.z),
          new THREE.Vector3(ex, getTerrainHeight(ex, ez) - 0.22, ez),
        ],
        [rBase * 0.42, rBase * 0.14],
        5,
        0.5,
        tree.y
      )
    );
  }

  const tiers = 5;
  const canopyBottomY = tree.y + totalH * 0.28;
  const canopyTopY = tree.y + totalH * 0.98;
  const globalCenter = new THREE.Vector3(tree.x, tree.y + totalH * 0.56, tree.z);
  const treePhase = rng();

  const tintR = 0.93 + rng() * 0.14;
  const tintG = 0.95 + rng() * 0.12;
  const tintB = 0.91 + rng() * 0.14;

  for (let t = 0; t < tiers; t++) {
    const ht = t / (tiers - 1);
    const tierY = canopyBottomY + ht * (canopyTopY - canopyBottomY);
    const tierRadius = (3.1 * Math.pow(1 - ht * 0.78, 1.08) + 0.35) * s;
    const cardCount = Math.max(4, Math.round(7 - ht * 2.5));
    const cardWidth = (3.05 * (1 - ht * 0.56) + 0.85) * s;
    const cardHeight = (2.85 * (1 - ht * 0.48) + 0.98) * s;

    for (let c = 0; c < cardCount; c++) {
      const a = (c / cardCount) * Math.PI * 2 + t * 0.52 + (rng() - 0.5) * 0.22;
      const dist = tierRadius * (0.14 + rng() * 0.12);
      pineCards.push({
        x: tree.x + Math.cos(a) * dist,
        y: tierY + (rng() - 0.5) * 0.16 * s,
        z: tree.z + Math.sin(a) * dist,
        rotY: -a + Math.PI * 0.5,
        tiltX: 0.92 - ht * 0.32 + (rng() - 0.5) * 0.12,
        scaleX: cardWidth * (0.94 + rng() * 0.18),
        scaleY: cardHeight * (0.95 + rng() * 0.18),
        cx: globalCenter.x,
        cy: globalCenter.y,
        cz: globalCenter.z,
        heightT: ht,
        ao: 0.42 + ht * 0.5 + rng() * 0.12,
        phase: treePhase,
        tr: tintR,
        tg: tintG,
        tb: tintB,
      });
    }
  }

  for (let k = 0; k < 2; k++) {
    pineCards.push({
      x: tree.x,
      y: canopyTopY + 0.7 * s,
      z: tree.z,
      rotY: k * Math.PI * 0.5 + rng() * 0.25,
      tiltX: 0.16,
      scaleX: 1.35 * s,
      scaleY: 1.75 * s,
      cx: globalCenter.x,
      cy: globalCenter.y,
      cz: globalCenter.z,
      heightT: 1.0,
      ao: 1.0,
      phase: treePhase,
      tr: tintR,
      tg: tintG,
      tb: tintB,
    });
  }
}

/**
 * Assemble all trees (oak groves, pine spires, landmark great tree) + merged wood geometry + blob shadows.
 */
export function createTreeSystem(layout, textures) {
  const woodParts = [];
  const oakCards = [];
  const landmarkCards = [];
  const pineCards = [];
  const shadowRecords = [];

  for (const tree of layout.trees) {
    // Ground-hugging blob shadow sized proportionally to canopy radius
    shadowRecords.push({
      x: tree.x,
      y: tree.y,
      z: tree.z,
      radius: tree.canopyRadius * (tree.type === 'pine' ? 1.12 : 1.08),
    });

    if (tree.type === 'pine') {
      buildPineTree(tree, woodParts, pineCards);
      continue;
    }

    const isLandmark = tree.type === 'landmark';
    const { lobes, globalCenter, rng } = buildBroadleafSkeleton(tree, woodParts, isLandmark);
    const targetList = isLandmark ? landmarkCards : oakCards;
    const treePhase = rng();

    // Subtle per-tree hue/warmth drift for painted forest richness
    const tr = isLandmark ? 1.0 : 0.90 + rng() * 0.22;
    const tg = isLandmark ? 1.0 : 0.93 + rng() * 0.16;
    const tb = isLandmark ? 1.0 : 0.86 + rng() * 0.22;

    // Compute canopy vertical bounds for clean gradient ramp
    let minY = Infinity;
    let maxY = -Infinity;
    for (const l of lobes) {
      minY = Math.min(minY, l.center.y - l.radius);
      maxY = Math.max(maxY, l.center.y + l.radius);
    }
    const spanY = Math.max(1, maxY - minY);

    for (const lobe of lobes) {
      const cardsInLobe = isLandmark ? 11 : 7;
      for (let i = 0; i < cardsInLobe; i++) {
        // Distribute points around lobe shell with slight organic offset
        const u = rng() * 2 - 1;
        const theta = rng() * Math.PI * 2;
        const radScale = i < 2 ? 0.25 + rng() * 0.25 : 0.52 + rng() * 0.44;
        const sr = Math.sqrt(Math.max(0, 1 - u * u));
        const ox = sr * Math.cos(theta) * lobe.radius * radScale;
        const oy = u * lobe.radius * radScale * 0.78;
        const oz = sr * Math.sin(theta) * lobe.radius * radScale;

        const px = lobe.center.x + ox;
        const py = lobe.center.y + oy;
        const pz = lobe.center.z + oz;

        const heightT = Math.max(0, Math.min(1, (py - minY) / spanY));
        const ao = Math.max(0.32, Math.min(1.0, 0.35 + radScale * 0.65));
        const cardSize = lobe.radius * (isLandmark ? 0.88 + rng() * 0.34 : 0.96 + rng() * 0.36);

        // Blend spherical normal anchor between lobe center and whole canopy center
        const nCenterX = globalCenter.x * 0.68 + lobe.center.x * 0.32;
        const nCenterY = globalCenter.y * 0.68 + lobe.center.y * 0.32;
        const nCenterZ = globalCenter.z * 0.68 + lobe.center.z * 0.32;

        targetList.push({
          x: px,
          y: py,
          z: pz,
          rotX: (rng() - 0.5) * 0.65,
          rotY: rng() * Math.PI * 2,
          rotZ: (rng() - 0.5) * 0.65,
          scale: cardSize,
          cx: nCenterX,
          cy: nCenterY,
          cz: nCenterZ,
          heightT,
          ao,
          phase: treePhase,
          tr,
          tg,
          tb,
        });
      }
    }
  }

  const group = new THREE.Group();
  group.name = 'valley_trees';

  // 1. Single merged draw call for all trunks, roots, and branches
  const mergedWoodGeo = mergeGeometries(woodParts, false);
  for (const part of woodParts) part.dispose();

  const barkMat = new THREE.MeshLambertMaterial({
    map: textures.bark,
    vertexColors: true,
    color: 0xffffff,
  });
  const woodMesh = new THREE.Mesh(mergedWoodGeo, barkMat);
  woodMesh.name = 'tree_trunks';
  group.add(woodMesh);

  const foliageMaterials = [];
  const geometries = [mergedWoodGeo];
  const dummy = new THREE.Object3D();

  function buildLeafInstancedMesh(name, cards, baseGeo, texture, isPine, isLandmark) {
    if (cards.length === 0) return;
    const geo = baseGeo.clone();
    geometries.push(geo);

    const mat = createFoliageMaterial(texture, isPine, isLandmark);
    foliageMaterials.push(mat);

    const mesh = new THREE.InstancedMesh(geo, mat, cards.length);
    mesh.name = name;
    mesh.frustumCulled = false;

    const canopyCenters = new Float32Array(cards.length * 3);
    const crownInfos = new Float32Array(cards.length * 3);
    const leafTints = new Float32Array(cards.length * 3);

    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      dummy.position.set(c.x, c.y, c.z);
      if (isPine) {
        dummy.rotation.order = 'YXZ';
        dummy.rotation.set(c.tiltX, c.rotY, 0);
        dummy.scale.set(c.scaleX, c.scaleY, 1);
      } else {
        dummy.rotation.order = 'XYZ';
        dummy.rotation.set(c.rotX, c.rotY, c.rotZ);
        dummy.scale.setScalar(c.scale);
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      canopyCenters[i * 3] = c.cx;
      canopyCenters[i * 3 + 1] = c.cy;
      canopyCenters[i * 3 + 2] = c.cz;

      crownInfos[i * 3] = c.heightT;
      crownInfos[i * 3 + 1] = c.ao;
      crownInfos[i * 3 + 2] = c.phase;

      leafTints[i * 3] = c.tr;
      leafTints[i * 3 + 1] = c.tg;
      leafTints[i * 3 + 2] = c.tb;
    }

    geo.setAttribute('aCanopyCenter', new THREE.InstancedBufferAttribute(canopyCenters, 3));
    geo.setAttribute('aCrownInfo', new THREE.InstancedBufferAttribute(crownInfos, 3));
    geo.setAttribute('aLeafTint', new THREE.InstancedBufferAttribute(leafTints, 3));
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
  }

  const leafClusterGeo = createLeafCardGeometry(1.0, 0.0);
  const pineCardGeo = createPineCardGeometry();
  geometries.push(leafClusterGeo, pineCardGeo);

  buildLeafInstancedMesh('oak_canopies', oakCards, leafClusterGeo, textures.broadleaf, false, false);
  buildLeafInstancedMesh('landmark_canopy', landmarkCards, leafClusterGeo, textures.landmarkLeaf, false, true);
  buildLeafInstancedMesh('pine_canopies', pineCards, pineCardGeo, textures.pineBough, true, false);

  // Also include rock blob shadows in the single shared shadow InstancedMesh
  for (const rock of layout.rocks) {
    shadowRecords.push({
      x: rock.x,
      y: rock.y,
      z: rock.z,
      radius: Math.max(rock.scaleX, rock.scaleZ) * 1.45,
    });
  }

  const shadowGeo = new THREE.PlaneGeometry(2, 2);
  shadowGeo.rotateX(-Math.PI / 2);
  geometries.push(shadowGeo);

  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.blobShadow,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const shadowMesh = new THREE.InstancedMesh(shadowGeo, shadowMat, shadowRecords.length);
  shadowMesh.name = 'blob_shadows';
  shadowMesh.renderOrder = 1;
  const upVec = new THREE.Vector3(0, 1, 0);
  const terrainN = new THREE.Vector3();
  const quat = new THREE.Quaternion();

  for (let i = 0; i < shadowRecords.length; i++) {
    const sr = shadowRecords[i];
    getTerrainNormal(sr.x, sr.z, terrainN);
    quat.setFromUnitVectors(upVec, terrainN);
    dummy.position.set(sr.x, sr.y + 0.06, sr.z);
    dummy.quaternion.copy(quat);
    dummy.scale.set(sr.radius, 1, sr.radius);
    dummy.updateMatrix();
    shadowMesh.setMatrixAt(i, dummy.matrix);
  }
  shadowMesh.instanceMatrix.needsUpdate = true;
  group.add(shadowMesh);

  function syncAtmosphere(preset, windStrength) {
    for (let i = 0; i < foliageMaterials.length; i++) {
      const mat = foliageMaterials[i];
      mat.uniforms.uWindStrength.value = windStrength;
      mat.uniforms.uSunDir.value.copy(preset.sunDir);
      mat.uniforms.uSunColor.value.copy(preset.sunColor);
      mat.uniforms.uSunIntensity.value = preset.sunIntensity;
      mat.uniforms.uHemiSky.value.copy(preset.hemiSky);
      mat.uniforms.uHemiGround.value.copy(preset.hemiGround);
      mat.uniforms.uHemiIntensity.value = preset.hemiIntensity;
      mat.uniforms.uFogColor.value.copy(preset.fogColor);
      mat.uniforms.uFogDensity.value = preset.fogDensity;

      // Update per-type foliage palette tint for Morning / Noon / Golden warmth
      const isPine = mat.uniforms.uIsPine.value > 0.5;
      const isLandmark = mat.uniforms.uMap.value === textures.landmarkLeaf;
      if (isPine) {
        mat.uniforms.uShadeTint.value.copy(preset.pineShade);
        mat.uniforms.uMidTint.value.copy(preset.pineMid);
        mat.uniforms.uSunTint.value.copy(preset.pineSun);
      } else if (isLandmark) {
        mat.uniforms.uShadeTint.value.copy(preset.landmarkShade);
        mat.uniforms.uMidTint.value.copy(preset.landmarkMid);
        mat.uniforms.uSunTint.value.copy(preset.landmarkSun);
      } else {
        mat.uniforms.uShadeTint.value.copy(preset.oakShade);
        mat.uniforms.uMidTint.value.copy(preset.oakMid);
        mat.uniforms.uSunTint.value.copy(preset.oakSun);
      }
    }
  }

  function update(elapsedTime, windStrength) {
    for (const mat of foliageMaterials) {
      mat.uniforms.uTime.value = elapsedTime;
      mat.uniforms.uWindStrength.value = windStrength;
    }
  }

  function dispose() {
    for (const g of geometries) g.dispose();
    for (const m of foliageMaterials) m.dispose();
    barkMat.dispose();
    shadowMat.dispose();
  }

  return {
    group,
    treeCount: layout.trees.length,
    leafCardCount: oakCards.length + landmarkCards.length + pineCards.length,
    syncAtmosphere,
    update,
    dispose,
  };
}
