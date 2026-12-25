import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  SEA_LEVEL,
  getTerrainHeight,
  getTerrainNormal,
  getPathDistance,
  getRiverInfo,
} from './terrain.js';
import {
  getCobbleRoadDistance,
  isInsideCityWallPolygon,
  getLakeDepthMask,
} from './settlements.js';
import { GLOBAL_SHADER_UNIFORMS, applyStylizedShader } from './shaders.js';

const GRASS_COUNT = 5000;
const FLOWER_COUNT = 800;
const CARPET_RADIUS = 38.0;
const FADE_START = 30.0;

function seededHash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function clusterNoise(x, z) {
  const a = Math.sin(x * 0.14 + z * 0.08) * Math.cos(z * 0.13 - x * 0.09);
  const b = Math.sin(x * 0.31 - z * 0.24) * 0.5;
  return a * 0.6 + b * 0.4;
}

/**
 * Pixel-art Canvas 2D grass tuft texture (3-5 vertical tapering pixel blades, NearestFilter).
 */
function createGrassTuftTexture() {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 32, 32);

  // 5 vertical tapering blades with rich pixel silhouette
  const blades = [
    { bx: 5, bw: 4, topX: 2, topY: 11 },
    { bx: 10, bw: 4, topX: 8, topY: 5 },
    { bx: 15, bw: 5, topX: 16, topY: 2 },
    { bx: 21, bw: 4, topX: 24, topY: 6 },
    { bx: 26, bw: 4, topX: 29, topY: 12 },
  ];

  for (let i = 0; i < blades.length; i++) {
    const b = blades[i];
    const h = 32 - b.topY;
    for (let y = b.topY; y < 32; y++) {
      const t = (y - b.topY) / Math.max(1, h); // 0 = tip, 1 = root
      const w = Math.max(1, Math.round(b.bw * (0.28 + 0.72 * t)));
      const cx = Math.round(b.topX + (b.bx - b.topX) * t);
      const shade = Math.round(180 + (1 - t) * 75);
      ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
      ctx.fillRect(cx - Math.floor(w / 2), y, w, 1);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Pixel-art Canvas 2D wildflower cluster texture (bright petals + dark green stem).
 */
function createFlowerTuftTexture() {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 32, 32);

  // Stems (dark so shader root AO reads naturally)
  ctx.fillStyle = '#33592c';
  ctx.fillRect(9, 14, 2, 18);
  ctx.fillRect(16, 10, 2, 22);
  ctx.fillRect(23, 15, 2, 17);
  // Small leaf flicks
  ctx.fillRect(6, 22, 4, 2);
  ctx.fillRect(18, 20, 4, 2);
  ctx.fillRect(21, 24, 4, 2);

  // White/tintable pixel blossom heads (colored per instance via instanceColor!)
  const blossoms = [
    { x: 10, y: 12, r: 4 },
    { x: 17, y: 8, r: 5 },
    { x: 24, y: 13, r: 4 },
  ];
  for (let i = 0; i < blossoms.length; i++) {
    const fl = blossoms[i];
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(fl.x - fl.r, fl.y - 2, fl.r * 2 + 1, 5);
    ctx.fillRect(fl.x - 2, fl.y - fl.r, 5, fl.r * 2 + 1);
    ctx.fillStyle = '#fff39e';
    ctx.fillRect(fl.x - 1, fl.y - 1, 3, 3);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Crossed 2-plane upright tuft geometry slightly bent forward for lush volume.
 */
function createCrossedTuftGeometry(width = 1.05, height = 0.92) {
  const p1 = new THREE.PlaneGeometry(width, height, 1, 2);
  p1.translate(0, height * 0.5, 0);
  // Gentle forward droop on top row
  const pos1 = p1.attributes.position;
  for (let i = 0; i < pos1.count; i++) {
    const y = pos1.getY(i);
    if (y > height * 0.7) pos1.setZ(i, pos1.getZ(i) + 0.14 * width);
  }
  p1.computeVertexNormals();

  const p2 = new THREE.PlaneGeometry(width, height, 1, 2);
  p2.translate(0, height * 0.5, 0);
  p2.rotateY(Math.PI * 0.5);
  const pos2 = p2.attributes.position;
  for (let i = 0; i < pos2.count; i++) {
    const y = pos2.getY(i);
    if (y > height * 0.7) pos2.setX(i, pos2.getX(i) + 0.12 * width);
  }
  p2.computeVertexNormals();

  const merged = mergeGeometries([p1, p2], false);
  p1.dispose();
  p2.dispose();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Foreground dense HD-2D pixel grass carpet (2 draw calls TOTAL: 5,000 grass tufts + 800 flowers).
 * - Repositions ONLY when focusCenter moves > 3.5m (zero per-frame CPU churn!)
 * - Skips water, SDF roads, city stone ground, and steep slopes (normal.y < 0.80)
 * - Uses MeshLambertMaterial + applyStylizedShader so it natively receives PCFShadowMap shadows
 *   AND keeps uCullDist safety, root-AO -> sunlit-tip gradient, wind wave, and backlight glow!
 */
export function createNearGrassSystem(seed = 4207) {
  const group = new THREE.Group();
  group.name = 'near_grass_carpet';

  const grassTex = createGrassTuftTexture();
  const flowerTex = createFlowerTuftTexture();

  const grassGeo = createCrossedTuftGeometry(1.12, 0.94);
  const flowerGeo = createCrossedTuftGeometry(0.95, 0.86);

  const grassMat = new THREE.MeshLambertMaterial({
    map: grassTex,
    color: 0xffffff,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    transparent: false,
    depthWrite: true,
  });

  // Base stylized shader first, then attach exact root-AO/tip-glow + distance fade safely inside ONE onBeforeCompile!
  grassMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = GLOBAL_SHADER_UNIFORMS.uTime;
    shader.uniforms.uWindDir = GLOBAL_SHADER_UNIFORMS.uWindDir;
    shader.uniforms.uWindStrength = GLOBAL_SHADER_UNIFORMS.uWindStrength;
    shader.uniforms.uSunDir = GLOBAL_SHADER_UNIFORMS.uSunDir;
    shader.uniforms.uFocusCenter = GLOBAL_SHADER_UNIFORMS.uFocusCenter;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uTime;
        uniform vec2 uWindDir;
        uniform float uWindStrength;
        uniform vec3 uFocusCenter;
        varying float vGrassUvY;
        varying vec3 vGrassWorldPos;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vGrassUvY = uv.y;
        #ifdef USE_INSTANCING
          vec4 _gCenter = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float _gDist = distance(_gCenter.xz, uFocusCenter.xz);
          float _gFade = 1.0 - smoothstep(${FADE_START.toFixed(1)}, ${CARPET_RADIUS.toFixed(1)}, _gDist);
          transformed *= _gFade;
          float _wAmt = uv.y * uv.y;
          float _wPhase = dot(_gCenter.xz, uWindDir) * 0.22;
          float _wWave = sin(uTime * 2.2 + _wPhase) * 0.22 * uWindStrength * _wAmt;
          transformed.x += uWindDir.x * _wWave;
          transformed.z += uWindDir.y * _wWave;
        #endif
        `
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        #include <project_vertex>
        #ifdef USE_INSTANCING
          vGrassWorldPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
          if (distance((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz, uFocusCenter.xz) > ${CARPET_RADIUS.toFixed(1)}) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          }
        #else
          vGrassWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform vec3 uSunDir;
        varying float vGrassUvY;
        varying vec3 vGrassWorldPos;
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        vec3 _gRootTip = mix(vec3(0.14, 0.25, 0.14), vec3(0.58, 0.82, 0.28), pow(clamp(vGrassUvY, 0.0, 1.0), 1.25));
        diffuseColor.rgb *= _gRootTip;
        `
      )
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        vec3 _gViewDir = normalize(cameraPosition - vGrassWorldPos);
        float _gBacklit = max(dot(_gViewDir, -normalize(uSunDir)), 0.0);
        outgoingLight += vec3(0.933, 0.961, 0.620) * _gBacklit * (vGrassUvY * vGrassUvY) * 0.42;
        #include <opaque_fragment>
        `
      );
  };
  grassMat.customProgramCacheKey = () => 'hd2d-near-grass-carpet-v1';
  applyStylizedShader(grassMat, {
    stylizedLight: true,
    subsurface: true,
    heightFog: true,
    cacheTag: 'neargrass',
  });

  const flowerMat = new THREE.MeshLambertMaterial({
    map: flowerTex,
    color: 0xffffff,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    transparent: false,
    depthWrite: true,
  });
  flowerMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = GLOBAL_SHADER_UNIFORMS.uTime;
    shader.uniforms.uWindDir = GLOBAL_SHADER_UNIFORMS.uWindDir;
    shader.uniforms.uWindStrength = GLOBAL_SHADER_UNIFORMS.uWindStrength;
    shader.uniforms.uFocusCenter = GLOBAL_SHADER_UNIFORMS.uFocusCenter;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uTime;
        uniform vec2 uWindDir;
        uniform float uWindStrength;
        uniform vec3 uFocusCenter;
        varying float vFlUvY;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vFlUvY = uv.y;
        #ifdef USE_INSTANCING
          vec4 _fCenter = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float _fDist = distance(_fCenter.xz, uFocusCenter.xz);
          float _fFade = 1.0 - smoothstep(${FADE_START.toFixed(1)}, ${CARPET_RADIUS.toFixed(1)}, _fDist);
          transformed *= _fFade;
          float _fw = sin(uTime * 2.4 + dot(_fCenter.xz, uWindDir) * 0.25) * 0.19 * uWindStrength * uv.y * uv.y;
          transformed.x += uWindDir.x * _fw;
          transformed.z += uWindDir.y * _fw;
        #endif
        `
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        #include <project_vertex>
        #ifdef USE_INSTANCING
          if (distance((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz, uFocusCenter.xz) > ${CARPET_RADIUS.toFixed(1)}) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          }
        #endif
        `
      );
  };
  flowerMat.customProgramCacheKey = () => 'hd2d-near-flowers-v1';
  applyStylizedShader(flowerMat, {
    stylizedLight: true,
    subsurface: true,
    heightFog: true,
    cacheTag: 'nearflowers',
  });

  const grassIM = new THREE.InstancedMesh(grassGeo, grassMat, GRASS_COUNT);
  grassIM.name = 'near_grass_instanced';
  grassIM.castShadow = false;
  grassIM.receiveShadow = true;
  grassIM.frustumCulled = false;

  const flowerIM = new THREE.InstancedMesh(flowerGeo, flowerMat, FLOWER_COUNT);
  flowerIM.name = 'near_flower_instanced';
  flowerIM.castShadow = false;
  flowerIM.receiveShadow = true;
  flowerIM.frustumCulled = false;

  group.add(grassIM);
  group.add(flowerIM);

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  const tmpNormal = new THREE.Vector3();
  const lastCenter = new THREE.Vector2(99999, 99999);

  let activeGrass = 0;
  let activeFlowers = 0;

  function canGrowAt(wx, wz) {
    const h = getTerrainHeight(wx, wz, seed);
    if (h < SEA_LEVEL + 0.65 || h > 42.0) return -999;

    const rInfo = getRiverInfo(wx, wz, seed);
    if (rInfo.inAny && rInfo.frac < 1.18) return -999;
    if (getLakeDepthMask(wx, wz) > 0.25) return -999;
    if (getPathDistance(wx, wz) < 5.5) return -999;

    if (isInsideCityWallPolygon(wx, wz, 1.5)) return -999;
    if (getCobbleRoadDistance(wx, wz) < 5.2) return -999;

    getTerrainNormal(wx, wz, tmpNormal, seed);
    if (tmpNormal.y < 0.80) return -999;

    return h;
  }

  function rebuildAround(cx, cz) {
    lastCenter.set(cx, cz);

    // Quantize origin to 2m grid so tufts feel anchored to the world as camera moves!
    const qx = Math.floor(cx / 2) * 2;
    const qz = Math.floor(cz / 2) * 2;

    let gIdx = 0;
    let attempts = 0;
    const maxAttempts = GRASS_COUNT * 2.2;
    while (gIdx < GRASS_COUNT && attempts < maxAttempts) {
      attempts++;
      const s1 = seededHash(attempts * 1.37 + qx * 0.13);
      const s2 = seededHash(attempts * 2.71 + qz * 0.17);
      const r = Math.sqrt(s1) * CARPET_RADIUS;
      const a = s2 * Math.PI * 2;
      const wx = qx + Math.cos(a) * r;
      const wz = qz + Math.sin(a) * r;

      const wy = canGrowAt(wx, wz);
      if (wy < -100) continue;

      const sc = 0.72 + seededHash(attempts * 5.3) * 0.82;
      dummy.position.set(wx, wy - 0.04, wz);
      dummy.rotation.set(0, seededHash(attempts * 7.1) * Math.PI * 2, 0);
      dummy.scale.set(sc, sc * (0.85 + seededHash(attempts * 3.9) * 0.45), sc);
      dummy.updateMatrix();
      grassIM.setMatrixAt(gIdx, dummy.matrix);

      // Subtle meadow hue modulation (fresh yellow-green vs rich emerald)
      const tint = seededHash(attempts * 11.7);
      tmpColor.setRGB(0.88 + tint * 0.24, 0.94 + tint * 0.12, 0.82 + (1 - tint) * 0.16);
      grassIM.setColorAt(gIdx, tmpColor);
      gIdx++;
    }
    grassIM.count = gIdx;
    grassIM.instanceMatrix.needsUpdate = true;
    if (grassIM.instanceColor) grassIM.instanceColor.needsUpdate = true;
    activeGrass = gIdx;

    // Clustered white & bright crimson wildflowers
    let fIdx = 0;
    attempts = 0;
    const maxFlAttempts = FLOWER_COUNT * 4;
    while (fIdx < FLOWER_COUNT && attempts < maxFlAttempts) {
      attempts++;
      const s1 = seededHash(attempts * 3.19 + qx * 0.19 + 41);
      const s2 = seededHash(attempts * 4.43 + qz * 0.23 + 73);
      const r = Math.sqrt(s1) * (CARPET_RADIUS - 1.5);
      const a = s2 * Math.PI * 2;
      const wx = qx + Math.cos(a) * r;
      const wz = qz + Math.sin(a) * r;

      if (clusterNoise(wx, wz) < 0.08) continue;
      const wy = canGrowAt(wx, wz);
      if (wy < -100) continue;

      const sc = 0.68 + seededHash(attempts * 6.7) * 0.56;
      dummy.position.set(wx, wy - 0.02, wz);
      dummy.rotation.set(0, seededHash(attempts * 9.3) * Math.PI * 2, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      flowerIM.setMatrixAt(fIdx, dummy.matrix);

      const pick = seededHash(attempts * 13.1 + Math.floor(wx * 0.2));
      if (pick < 0.55) {
        tmpColor.set('#fffdf2'); // bright sunlit white daisies
      } else if (pick < 0.86) {
        tmpColor.set('#f04a42'); // crisp red poppies
      } else {
        tmpColor.set('#ffe478'); // warm buttercups
      }
      flowerIM.setColorAt(fIdx, tmpColor);
      fIdx++;
    }
    flowerIM.count = fIdx;
    flowerIM.instanceMatrix.needsUpdate = true;
    if (flowerIM.instanceColor) flowerIM.instanceColor.needsUpdate = true;
    activeFlowers = fIdx;
  }

  function update(focusCenter) {
    if (!focusCenter) return;
    if (Math.hypot(focusCenter.x - lastCenter.x, focusCenter.z - lastCenter.y) > 3.5) {
      rebuildAround(focusCenter.x, focusCenter.z);
    }
  }

  function getStats() {
    return {
      grassCount: activeGrass,
      flowerCount: activeFlowers,
      drawCalls: (activeGrass > 0 ? 1 : 0) + (activeFlowers > 0 ? 1 : 0),
    };
  }

  function dispose() {
    grassGeo.dispose();
    flowerGeo.dispose();
    grassMat.dispose();
    flowerMat.dispose();
    grassTex.dispose();
    flowerTex.dispose();
  }

  return { group, update, getStats, dispose };
}
