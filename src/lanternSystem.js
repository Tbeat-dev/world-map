import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getTerrainHeight } from './terrain.js';

const LANTERN_GLB_URLS = [
  // Optimized 2.0MB copy of Tbeat-dev/kho-assets@DanhNhap/lantern.glb (4K PNGs resized to 512px JPEGs; cdn.jsdelivr returns 403 >20MB)
  '/models/lantern.glb',
  'https://raw.githubusercontent.com/Tbeat-dev/kho-assets/DanhNhap/lantern.glb',
  'https://cdn.jsdelivr.net/gh/Tbeat-dev/kho-assets@DanhNhap/lantern.glb',
  '/lantern.glb',
];

const EMISSIVE_NAME_RE = /light|glow|glass|bulb|flame|core|lantern|lamp/i;
const POOLED_POINT_LIGHT_COUNT = 6;
const POINT_LIGHT_MAX_RANGE = 48.0;

function seededHash(i) {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function normalizeGeoForMerge(srcGeo, matrixWorld, keepIndexed = false) {
  let g = srcGeo.clone();
  if (matrixWorld) g.applyMatrix4(matrixWorld);
  if (!keepIndexed && g.index) {
    const ni = g.toNonIndexed();
    g.dispose();
    g = ni;
  }
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  if (!g.getAttribute('uv')) {
    const count = g.getAttribute('position').count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  // Keep only position, normal, uv so mergeGeometries never rejects mismatched attrs
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      g.deleteAttribute(key);
    }
  }
  return g;
}

function sampleTerrainNormal(x, z, seed, out = new THREE.Vector3()) {
  const eps = 1.2;
  const hL = getTerrainHeight(x - eps, z, seed);
  const hR = getTerrainHeight(x + eps, z, seed);
  const hD = getTerrainHeight(x, z - eps, seed);
  const hU = getTerrainHeight(x, z + eps, seed);
  out.set(hL - hR, eps * 2.0, hD - hU).normalize();
  // Clamp max tilt to ~22 degrees so flat city plazas / bridges never tilt pools weirdly
  if (out.y < 0.927) {
    const horiz = Math.hypot(out.x, out.z) || 1;
    const maxH = Math.sqrt(Math.max(0, 1 - 0.927 * 0.927));
    out.x = (out.x / horiz) * maxH;
    out.z = (out.z / horiz) * maxH;
    out.y = 0.927;
    out.normalize();
  }
  return out;
}

/**
 * Unified Lantern System powered by real `lantern.glb` + 3-layer nighttime illumination:
 * 1) Ground light pools (InstancedMesh, 1 draw call, physical falloff + terrain slope fit)
 * 2) Soft downward volumetric light cones (InstancedMesh, 1 draw call, soft grazing fade)
 * 3) Fixed pool of 6 dynamic THREE.PointLights (castShadow = false, nearest 48m to camera)
 * 4) Compact honey-amber bulb halo (InstancedMesh, 1 draw call)
 */
export function createLanternSystem(scene, options = {}) {
  const seed = options.seed ?? 4207;
  const renderer = options.renderer || null;
  const camera = options.camera || null;

  const group = new THREE.Group();
  group.name = 'unified_lantern_system';
  group.userData._skipBatch = true;
  scene.add(group);

  const disposables = [];
  const trackGeo = (g) => { disposables.push(g); return g; };
  const trackMat = (m) => { disposables.push(m); return m; };

  const config = {
    groundPoolOpacity: 0.56,
    groundPoolRadius: 5.8,
    coneOpacity: 0.085,
    pointLightIntensity: 18.0,
    pointLightDistance: 16.0,
    emissiveIntensity: 2.15,
    color: '#ffbe5c',
    flickerStrength: 1.0,
  };

  // Fixed pool of 6 PointLights created ONCE on init -> zero shader recompiles!
  const pointLightPool = [];
  const poolTargets = [];
  const poolCurIntensity = new Float32Array(POOLED_POINT_LIGHT_COUNT);
  for (let i = 0; i < POOLED_POINT_LIGHT_COUNT; i++) {
    const pl = new THREE.PointLight(0xffb454, 0, config.pointLightDistance, 1.8);
    pl.castShadow = false;
    pl.name = `lantern_pool_light_${i}`;
    pl.position.set(0, -1000, 0);
    scene.add(pl);
    pointLightPool.push(pl);
    poolTargets.push(-1);
  }

  // Raw deduplicated lantern placements (world space)
  const entries = [];
  const bulbCoords = []; // { x, surfaceY, bulbY, z, ry, scale, mount, height, seed, normal }
  let legacyLampsRemoved = 0;

  let loadedUrl = null;
  let loadError = null;
  let modelLoaded = false;
  let cachedGltfScene = null;
  let isFullPole = false;
  let modelBBoxSize = { x: 0, y: 0, z: 0 };
  let emissiveMeshNames = [];
  let lanternDrawCalls = 0;

  let modelInstGroup = new THREE.Group();
  modelInstGroup.name = 'lantern_glb_instances';
  group.add(modelInstGroup);

  const emissiveMats = [];
  const bodyBounceMats = [];
  let groundPoolIM = null;
  let coneIM = null;
  let haloIM = null;
  let lastLightReassignTime = -999;
  let currentNightFactor = 0.0;
  let nearestLanternDist = Infinity;
  let activePointLightsLit = 0;
  let meshesBuilt = false;

  const uTime = { value: 0.0 };
  const uNightFactor = { value: 0.0 };
  const uFlickerStrength = { value: config.flickerStrength };
  const uPoolOpacity = { value: config.groundPoolOpacity };
  const uConeOpacity = { value: config.coneOpacity };
  const uCoreColor = { value: new THREE.Color('#ffc266') };
  const uRimColor = { value: new THREE.Color('#d96e1c') };
  const uHaloColor = { value: new THREE.Color('#ffb84d') };

  const dummy = new THREE.Object3D();
  const _up = new THREE.Vector3(0, 1, 0);
  const _norm = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _col = new THREE.Color();

  function addLegacyRemovedCount(n) {
    legacyLampsRemoved += Math.max(0, Number(n) || 0);
  }

  function registerLanterns(list, opts = {}) {
    if (!Array.isArray(list) || list.length === 0) return 0;
    const minDist = opts.dedupeRadius ?? 1.85;
    let added = 0;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
      const y = Number.isFinite(p.y) ? p.y : getTerrainHeight(p.x, p.z, seed);
      let dup = false;
      for (let j = 0; j < entries.length; j++) {
        const e = entries[j];
        if (Math.abs(e.y - y) < 3.0 && Math.hypot(e.x - p.x, e.z - p.z) < minDist) {
          dup = true;
          break;
        }
      }
      if (dup) continue;
      entries.push({
        x: p.x,
        y,
        z: p.z,
        ry: Number.isFinite(p.ry) ? p.ry : (seededHash(entries.length * 13.7) * Math.PI * 2),
        scale: Number.isFinite(p.scale) ? p.scale : (0.94 + seededHash(entries.length * 7.3) * 0.12),
        mount: p.mount === 'pier' ? 'pier' : 'pole',
        height: Number.isFinite(p.height) ? p.height : null,
        seedVal: seededHash(entries.length * 19.3 + 5.1),
      });
      added++;
    }
    if (added > 0 && modelLoaded && cachedGltfScene && !opts.deferRebuild) {
      buildInstancedFromGltf(cachedGltfScene);
      lastLightReassignTime = -999;
    }
    return added;
  }

  function clearBuiltGroup() {
    while (modelInstGroup.children.length > 0) {
      const ch = modelInstGroup.children[0];
      modelInstGroup.remove(ch);
      if (ch.geometry && ch.geometry.dispose) ch.geometry.dispose();
      if (ch.material && ch.material.dispose) ch.material.dispose();
    }
    emissiveMats.length = 0;
    bodyBounceMats.length = 0;
    groundPoolIM = null;
    coneIM = null;
    haloIM = null;
    lanternDrawCalls = 0;
    meshesBuilt = false;
  }

  function buildLightLayers() {
    const count = bulbCoords.length;
    if (count === 0) return;

    // 1. GROUND LIGHT POOLS (1 draw call for entire map)
    const poolGeo = new THREE.PlaneGeometry(2, 2);
    poolGeo.rotateX(-Math.PI * 0.5);
    const seedArr = new Float32Array(count);
    for (let i = 0; i < count; i++) seedArr[i] = bulbCoords[i].seed;
    poolGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seedArr, 1));

    const poolMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime,
        uNightFactor,
        uPoolOpacity,
        uFlickerStrength,
        uCoreColor,
        uRimColor,
      },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          vUv = uv;
          vSeed = aSeed;
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uNightFactor;
        uniform float uPoolOpacity;
        uniform float uFlickerStrength;
        uniform vec3 uCoreColor;
        uniform vec3 uRimColor;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          float d = length(vUv * 2.0 - 1.0);
          if (d >= 1.0) discard;
          float falloff = pow(max(0.0, 1.0 - d), 2.2) / (1.0 + d * d * 2.5);
          float flicker = mix(1.0, 0.93 + 0.07 * sin(uTime * 3.1 + vSeed * 17.0), uFlickerStrength);
          float alpha = falloff * uPoolOpacity * uNightFactor * flicker;
          if (alpha < 0.004) discard;
          vec3 col = mix(uCoreColor, uRimColor, smoothstep(0.0, 0.78, d));
          gl_FragColor = vec4(col * alpha, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    groundPoolIM = new THREE.InstancedMesh(poolGeo, poolMat, count);
    groundPoolIM.name = 'lantern_ground_pools';
    groundPoolIM.frustumCulled = false;
    groundPoolIM.renderOrder = 4;

    // 2. SOFT DOWNWARD LIGHT CONE (1 draw call for entire map)
    const coneGeo = new THREE.CylinderGeometry(0.18, 2.7, 1.0, 14, 1, true);
    coneGeo.translate(0, -0.5, 0); // top at y = 0 (bulbY), bottom at y = -1 (surfaceY)
    const coneSeedAttr = new THREE.InstancedBufferAttribute(seedArr, 1);
    coneGeo.setAttribute('aSeed', coneSeedAttr);

    const coneMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime,
        uNightFactor,
        uConeOpacity,
        uFlickerStrength,
        uCoreColor,
        uRimColor,
      },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        varying vec2 vUv;
        varying vec3 vNormalW;
        varying vec3 vWorldPos;
        varying float vSeed;
        void main() {
          vUv = uv;
          vSeed = aSeed;
          mat4 m = modelMatrix * instanceMatrix;
          vec4 wp = m * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormalW = normalize(mat3(m) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uNightFactor;
        uniform float uConeOpacity;
        uniform float uFlickerStrength;
        uniform vec3 uCoreColor;
        uniform vec3 uRimColor;
        varying vec2 vUv;
        varying vec3 vNormalW;
        varying vec3 vWorldPos;
        varying float vSeed;
        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float edgeFade = pow(abs(dot(normalize(vNormalW), viewDir)), 1.6);
          float vertFade = smoothstep(1.0, 0.25, vUv.y) * smoothstep(0.0, 0.2, vUv.y);
          float flicker = mix(1.0, 0.94 + 0.06 * sin(uTime * 3.1 + vSeed * 17.0), uFlickerStrength);
          float alpha = edgeFade * vertFade * uConeOpacity * uNightFactor * flicker;
          if (alpha < 0.002) discard;
          vec3 col = mix(uRimColor, uCoreColor, smoothstep(0.0, 0.85, vUv.y));
          gl_FragColor = vec4(col * alpha, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    coneIM = new THREE.InstancedMesh(coneGeo, coneMat, count);
    coneIM.name = 'lantern_light_cones';
    coneIM.frustumCulled = false;
    coneIM.renderOrder = 5;

    // 3. COMPACT BULB HALO (1 draw call for entire map)
    const haloGeo = new THREE.PlaneGeometry(1.18, 1.18);
    haloGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seedArr, 1));
    const haloMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime,
        uNightFactor,
        uFlickerStrength,
        uHaloColor,
      },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          vUv = uv;
          vSeed = aSeed;
          vec4 mvCenter = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          mvCenter.xy += position.xy;
          gl_Position = projectionMatrix * mvCenter;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uNightFactor;
        uniform float uFlickerStrength;
        uniform vec3 uHaloColor;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          float d = length(vUv * 2.0 - 1.0);
          if (d >= 1.0) discard;
          float g = pow(max(0.0, 1.0 - d), 2.8);
          float flicker = mix(1.0, 0.93 + 0.07 * sin(uTime * 3.1 + vSeed * 17.0), uFlickerStrength);
          float alpha = g * 0.42 * uNightFactor * flicker;
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(uHaloColor * alpha, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    haloIM = new THREE.InstancedMesh(haloGeo, haloMat, count);
    haloIM.name = 'lantern_bulb_halos';
    haloIM.frustumCulled = false;
    haloIM.renderOrder = 6;

    updateLightLayerMatrices();
    modelInstGroup.add(groundPoolIM, coneIM, haloIM);
  }

  function updateLightLayerMatrices() {
    if (!groundPoolIM || !coneIM || !haloIM) return;
    const baseR = Math.max(2.0, config.groundPoolRadius);
    for (let i = 0; i < bulbCoords.length; i++) {
      const b = bulbCoords[i];
      const hScale = Math.max(0.75, Math.min(1.25, (b.bulbY - b.surfaceY) / 3.2));
      const poolR = baseR * (0.85 + 0.15 * hScale);

      // Ground pool hugging slope normal
      _quat.setFromUnitVectors(_up, b.normal);
      dummy.position.set(b.x, b.surfaceY + 0.05, b.z);
      dummy.quaternion.copy(_quat);
      dummy.scale.set(poolR, 1.0, poolR);
      dummy.updateMatrix();
      groundPoolIM.setMatrixAt(i, dummy.matrix);

      // Inverted light cone from bulbY down to surfaceY
      const coneH = Math.max(1.2, b.bulbY - b.surfaceY);
      const coneRadScale = (0.88 + 0.14 * hScale);
      dummy.position.set(b.x, b.bulbY, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(coneRadScale, coneH, coneRadScale);
      dummy.updateMatrix();
      coneIM.setMatrixAt(i, dummy.matrix);

      // Compact halo centered at bulb
      dummy.position.set(b.x, b.bulbY, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1.0, 1.0, 1.0);
      dummy.updateMatrix();
      haloIM.setMatrixAt(i, dummy.matrix);
    }
    groundPoolIM.instanceMatrix.needsUpdate = true;
    coneIM.instanceMatrix.needsUpdate = true;
    haloIM.instanceMatrix.needsUpdate = true;
  }

  function buildSlimPoleGeo(poleH = 2.8) {
    const parts = [];
    const base = new THREE.CylinderGeometry(0.18, 0.24, 0.28, 6);
    base.translate(0, 0.10, 0);
    parts.push(normalizeGeoForMerge(base));
    base.dispose();

    const shaft = new THREE.CylinderGeometry(0.06, 0.085, poleH, 6);
    shaft.translate(0, poleH * 0.5, 0);
    parts.push(normalizeGeoForMerge(shaft));
    shaft.dispose();

    const collar = new THREE.CylinderGeometry(0.11, 0.10, 0.12, 6);
    collar.translate(0, poleH, 0);
    parts.push(normalizeGeoForMerge(collar));
    collar.dispose();

    const merged = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    return merged;
  }

  function buildInstancedFromGltf(gltfScene) {
    clearBuiltGroup();
    if (entries.length === 0) return;

    gltfScene.updateMatrixWorld(true);
    const bbox = new THREE.Box3().setFromObject(gltfScene);
    const size = bbox.getSize(new THREE.Vector3());
    const center = bbox.getCenter(new THREE.Vector3());
    modelBBoxSize = {
      x: Number(size.x.toFixed(3)),
      y: Number(size.y.toFixed(3)),
      z: Number(size.z.toFixed(3)),
    };
    const maxXZ = Math.max(size.x, size.z, 0.001);
    isFullPole = size.y / maxXZ > 2.0;

    // Partition meshes into body (non-emissive) and glowing core/glass sub-meshes
    const rawMeshes = [];
    let brightestLum = -1;
    let brightestIdx = -1;
    gltfScene.traverse((obj) => {
      if (!obj.isMesh || !obj.geometry) return;
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      const nameStr = `${obj.name || ''} ${mat?.name || ''}`;
      const nameHit = EMISSIVE_NAME_RE.test(nameStr);
      const hasEmissive = mat?.emissive && (mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.08);
      const col = mat?.color || new THREE.Color(0x555555);
      const lum = col.r * 0.299 + col.g * 0.587 + col.b * 0.114;
      const idx = rawMeshes.length;
      if (lum > brightestLum) {
        brightestLum = lum;
        brightestIdx = idx;
      }
      rawMeshes.push({ obj, mat, nameHit, hasEmissive, lum });
    });

    const bodyGeos = [];
    const glowGeos = [];
    let bodyMatRef = null;
    let glowMatRef = null;
    const detectedNames = [];
    const glowBBox = new THREE.Box3();

    const keepSingleIndexed = rawMeshes.length === 1;
    for (let i = 0; i < rawMeshes.length; i++) {
      const rm = rawMeshes[i];
      const isGlow =
        rm.hasEmissive ||
        (rm.nameHit && rawMeshes.length > 1) ||
        (i === brightestIdx && rawMeshes.length > 1 && rm.lum > 0.35);

      const gNorm = normalizeGeoForMerge(rm.obj.geometry, rm.obj.matrixWorld, keepSingleIndexed);
      if (isGlow) {
        glowGeos.push(gNorm);
        glowMatRef = glowMatRef || rm.mat;
        detectedNames.push(rm.obj.name || rm.mat?.name || `glow_mesh_${i}`);
        gNorm.computeBoundingBox();
        if (gNorm.boundingBox) glowBBox.union(gNorm.boundingBox);
      } else {
        bodyGeos.push(gNorm);
        bodyMatRef = bodyMatRef || rm.mat;
      }
    }

    // Single-mesh GLB (no split glass sub-mesh): synthesize compact glowing inner core inside the cage
    const needsInnerCore = glowGeos.length === 0;
    if (needsInnerCore && rawMeshes.length >= 1) {
      detectedNames.push(`${rawMeshes[0].obj.name || 'lantern_head'}_inner_core`);
    }
    emissiveMeshNames = detectedNames;

    // Normalize scale & pivot so base min.y = 0 and X/Z centered
    const targetH = isFullPole ? 3.65 : 0.95;
    const normScale = targetH / Math.max(size.y, 0.01);
    const poleH = 2.75;
    const mountOffsetY = isFullPole ? 0.0 : poleH;

    const shiftGeo = (g) => {
      g.translate(-center.x, -bbox.min.y, -center.z);
      g.scale(normScale, normScale, normScale);
      return g;
    };

    const mergeOrKeep = (arr) => {
      if (arr.length === 0) return null;
      if (arr.length === 1) return shiftGeo(arr[0]);
      const merged = shiftGeo(mergeGeometries(arr, false));
      arr.forEach((g) => g.dispose());
      return merged;
    };

    const finalBodyGeo = mergeOrKeep(bodyGeos);
    let finalGlowGeo = mergeOrKeep(glowGeos);

    // Local bulb height in normalized coordinates
    let localBulbY = isFullPole ? targetH * 0.86 : targetH * 0.48;
    if (!glowBBox.isEmpty()) {
      const gc = glowBBox.getCenter(new THREE.Vector3());
      localBulbY = (gc.y - bbox.min.y) * normScale;
    }

    if (!finalGlowGeo && needsInnerCore) {
      const coreR = Math.max(0.11, Math.min(size.x, size.z) * normScale * 0.24);
      const coreH = targetH * 0.42;
      finalGlowGeo = new THREE.CylinderGeometry(coreR * 1.05, coreR * 0.85, coreH, 8);
      finalGlowGeo.translate(0, localBulbY, 0);
    }

    // Preserve SRGBColorSpace on albedo and PBR maps so the lantern never turns pitch-black
    const prepareMat = (srcMat, isGlowMat) => {
      const baseMap = srcMat?.map || null;
      if (baseMap) baseMap.colorSpace = THREE.SRGBColorSpace;
      if (isGlowMat) {
        const m = new THREE.MeshStandardMaterial({
          color: baseMap ? 0xffe4a8 : 0xffd27a,
          map: baseMap,
          emissive: new THREE.Color(config.color),
          emissiveIntensity: config.emissiveIntensity * Math.max(0.18, currentNightFactor),
          roughness: 0.28,
          metalness: 0.0,
          transparent: !baseMap,
          opacity: baseMap ? 1.0 : 0.92,
        });
        emissiveMats.push(m);
        return m;
      }
      const mrMap = srcMat?.metalnessMap || null;
      const rMap = srcMat?.roughnessMap || null;
      const nMap = srcMat?.normalMap || null;
      if (mrMap) mrMap.colorSpace = THREE.NoColorSpace;
      if (rMap) rMap.colorSpace = THREE.NoColorSpace;
      if (nMap) nMap.colorSpace = THREE.NoColorSpace;
      const bodyMat = new THREE.MeshStandardMaterial({
        color: srcMat?.color ? srcMat.color.clone() : new THREE.Color(0x9ea5ad),
        map: baseMap,
        metalnessMap: mrMap,
        roughnessMap: rMap,
        normalMap: nMap,
        // Without a metalnessMap, metallic=1.0 turns dark/black under low envMapIntensity
        metalness: mrMap ? (srcMat.metalness ?? 1.0) : Math.min(0.35, srcMat?.metalness ?? 0.22),
        roughness: rMap ? (srcMat.roughness ?? 1.0) : (typeof srcMat?.roughness === 'number' ? srcMat.roughness : 0.65),
        envMapIntensity: 0.9,
        emissive: new THREE.Color('#ffae42'),
        emissiveMap: baseMap,
        emissiveIntensity: needsInnerCore ? (0.04 + 0.52 * currentNightFactor) : 0.0,
        side: srcMat?.side ?? THREE.FrontSide,
      });
      if (needsInnerCore) bodyBounceMats.push(bodyMat);
      return bodyMat;
    };

    const count = entries.length;
    const bodyIM = finalBodyGeo ? new THREE.InstancedMesh(finalBodyGeo, prepareMat(bodyMatRef, false), count) : null;
    const glowIM = finalGlowGeo ? new THREE.InstancedMesh(finalGlowGeo, prepareMat(glowMatRef, true), count) : null;
    if (bodyIM) {
      bodyIM.name = 'lantern_glb_body';
      bodyIM.castShadow = false;
      bodyIM.receiveShadow = false;
      bodyIM.frustumCulled = false;
      modelInstGroup.add(bodyIM);
      lanternDrawCalls++;
    }
    if (glowIM) {
      glowIM.name = 'lantern_glb_glow_core';
      glowIM.castShadow = false;
      glowIM.receiveShadow = false;
      glowIM.frustumCulled = false;
      modelInstGroup.add(glowIM);
      lanternDrawCalls++;
    }

    // If model is only a lantern head, add slim wrought-iron pole for street mounts
    let poleIM = null;
    if (!isFullPole) {
      const poleGeo = buildSlimPoleGeo(poleH);
      const poleMat = new THREE.MeshStandardMaterial({
        color: 0x4b4440,
        roughness: 0.68,
        metalness: 0.35,
      });
      poleIM = new THREE.InstancedMesh(poleGeo, poleMat, count);
      poleIM.name = 'lantern_slim_poles';
      poleIM.castShadow = false;
      poleIM.receiveShadow = true;
      poleIM.frustumCulled = false;
      modelInstGroup.add(poleIM);
      lanternDrawCalls++;
    }

    bulbCoords.length = 0;
    for (let i = 0; i < count; i++) {
      const e = entries[i];
      const sc = e.mount === 'pier' ? e.scale * 0.82 : e.scale;
      const isPier = e.mount === 'pier';
      const headOffsetY = isPier ? 0.0 : mountOffsetY;
      // Plant pole straight into ground (-0.08m), pier heads flush on cap
      const baseY = isPier ? e.y : e.y - 0.08;

      dummy.position.set(e.x, baseY + headOffsetY * sc, e.z);
      dummy.rotation.set(0, e.ry, 0);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      if (bodyIM) bodyIM.setMatrixAt(i, dummy.matrix);
      if (glowIM) glowIM.setMatrixAt(i, dummy.matrix);

      if (poleIM) {
        if (isPier) {
          dummy.scale.setScalar(0.0001);
        } else {
          dummy.position.set(e.x, baseY, e.z);
          dummy.rotation.set(0, e.ry, 0);
          dummy.scale.setScalar(sc);
        }
        dummy.updateMatrix();
        poleIM.setMatrixAt(i, dummy.matrix);
      }

      const norm = sampleTerrainNormal(e.x, e.z, seed, new THREE.Vector3());
      const bulbY = baseY + (headOffsetY + localBulbY) * sc;
      bulbCoords.push({
        x: e.x,
        surfaceY: e.y,
        bulbY,
        z: e.z,
        seed: e.seedVal,
        normal: norm,
      });
    }

    if (bodyIM) bodyIM.instanceMatrix.needsUpdate = true;
    if (glowIM) glowIM.instanceMatrix.needsUpdate = true;
    if (poleIM) poleIM.instanceMatrix.needsUpdate = true;

    buildLightLayers();
    meshesBuilt = true;

    if (renderer && camera && typeof renderer.compile === 'function') {
      try {
        renderer.compile(scene, camera);
      } catch {
        // Ignore headless compile errors
      }
    }
  }

  async function load() {
    const loader = new GLTFLoader();
    loader.setCrossOrigin('anonymous');
    let lastErr = null;

    for (let i = 0; i < LANTERN_GLB_URLS.length; i++) {
      const url = LANTERN_GLB_URLS[i];
      try {
        const gltf = await loader.loadAsync(url);
        if (!gltf || !gltf.scene) throw new Error('Empty GLTF scene');
        loadedUrl = url;
        modelLoaded = true;
        cachedGltfScene = gltf.scene;
        loadError = null;
        console.log(`[LANTERN] Loaded lantern.glb successfully from: ${url}`);
        buildInstancedFromGltf(gltf.scene);
        lastLightReassignTime = -999;
        return getAuditInfo();
      } catch (err) {
        lastErr = err;
        console.warn(`[LANTERN] Fallback failed for ${url}:`, err?.message || err);
      }
    }

    modelLoaded = false;
    loadError = String(lastErr?.message || lastErr || 'All lantern.glb URLs failed');
    console.error(`[LANTERN] CRITICAL: Could not load lantern.glb from any fallback URL. ${loadError}`);
    return getAuditInfo();
  }

  const _bestIdx = new Int32Array(POOLED_POINT_LIGHT_COUNT);
  const _bestD2 = new Float32Array(POOLED_POINT_LIGHT_COUNT);

  function reassignPointLightPool(camPos) {
    const n = bulbCoords.length;
    if (n === 0 || !camPos) {
      nearestLanternDist = Infinity;
      poolTargets.fill(-1);
      return;
    }

    // Track top 6 nearest lanterns within POINT_LIGHT_MAX_RANGE (zero allocations!)
    _bestIdx.fill(-1);
    _bestD2.fill(POINT_LIGHT_MAX_RANGE * POINT_LIGHT_MAX_RANGE);
    let minD2 = Infinity;

    for (let i = 0; i < n; i++) {
      const b = bulbCoords[i];
      const dx = b.x - camPos.x;
      const dy = b.bulbY - camPos.y;
      const dz = b.z - camPos.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < minD2) minD2 = d2;
      if (d2 >= _bestD2[POOLED_POINT_LIGHT_COUNT - 1]) continue;

      let slot = POOLED_POINT_LIGHT_COUNT - 1;
      while (slot > 0 && d2 < _bestD2[slot - 1]) {
        _bestD2[slot] = _bestD2[slot - 1];
        _bestIdx[slot] = _bestIdx[slot - 1];
        slot--;
      }
      _bestD2[slot] = d2;
      _bestIdx[slot] = i;
    }

    nearestLanternDist = Number.isFinite(minD2) ? Math.sqrt(minD2) : Infinity;
    for (let k = 0; k < POOLED_POINT_LIGHT_COUNT; k++) {
      poolTargets[k] = _bestIdx[k];
      const idx = _bestIdx[k];
      if (idx >= 0) {
        const b = bulbCoords[idx];
        pointLightPool[k].position.set(b.x, b.bulbY - 0.15, b.z);
      } else {
        pointLightPool[k].position.set(0, -1000, 0);
      }
    }
  }

  function update(elapsedTime, camPos, nightFactor = 0.0) {
    uTime.value = elapsedTime;
    const nf = clamp01(nightFactor);
    currentNightFactor = nf;
    uNightFactor.value = nf;

    // Sync emissive core intensity (day <= 0.15, dusk/night 1.6..2.6)
    const targetEmissive = nf < 0.05 ? Math.min(0.14, config.emissiveIntensity * 0.08) : config.emissiveIntensity * (0.28 + 0.72 * nf);
    for (let i = 0; i < emissiveMats.length; i++) {
      emissiveMats[i].emissiveIntensity = targetEmissive;
    }
    const bounceVal = nf < 0.05 ? 0.04 : 0.06 + 0.56 * nf;
    for (let i = 0; i < bodyBounceMats.length; i++) {
      bodyBounceMats[i].emissiveIntensity = bounceVal;
    }

    // Reassign nearest 6 PointLights every ~0.15s (zero shader recompile, zero GC churn)
    if (elapsedTime - lastLightReassignTime >= 0.15) {
      lastLightReassignTime = elapsedTime;
      reassignPointLightPool(camPos);
    }

    // Smooth intensity + subtle flicker so pooled lights never pop
    let litCount = 0;
    for (let k = 0; k < POOLED_POINT_LIGHT_COUNT; k++) {
      const idx = poolTargets[k];
      const pl = pointLightPool[k];
      let target = 0.0;
      if (idx >= 0 && camPos && nf > 0.02) {
        const b = bulbCoords[idx];
        const dist = Math.hypot(b.x - camPos.x, b.bulbY - camPos.y, b.z - camPos.z);
        const distFade = 1.0 - clamp01((dist - 24.0) / (POINT_LIGHT_MAX_RANGE - 24.0));
        const flicker = 1.0 + (Math.sin(elapsedTime * 3.1 + b.seed * 17.0) * 0.06 + Math.sin(elapsedTime * 6.7 + b.seed * 9.0) * 0.03) * config.flickerStrength;
        target = config.pointLightIntensity * nf * distFade * flicker;
      }
      poolCurIntensity[k] += (target - poolCurIntensity[k]) * 0.22;
      pl.intensity = poolCurIntensity[k];
      if (pl.intensity > 0.25) litCount++;
    }
    activePointLightsLit = litCount;
  }

  function setConfig(opts = {}) {
    if (!opts || typeof opts !== 'object') return { ...config };
    if (opts.groundPoolOpacity !== undefined) {
      config.groundPoolOpacity = Math.max(0, Math.min(1.5, Number(opts.groundPoolOpacity) || 0));
      uPoolOpacity.value = config.groundPoolOpacity;
    }
    if (opts.groundPoolRadius !== undefined) {
      config.groundPoolRadius = Math.max(2.0, Math.min(12.0, Number(opts.groundPoolRadius) || 5.8));
      updateLightLayerMatrices();
    }
    if (opts.coneOpacity !== undefined) {
      config.coneOpacity = Math.max(0, Math.min(0.5, Number(opts.coneOpacity) || 0));
      uConeOpacity.value = config.coneOpacity;
    }
    if (opts.pointLightIntensity !== undefined) {
      config.pointLightIntensity = Math.max(0, Math.min(60, Number(opts.pointLightIntensity) || 0));
    }
    if (opts.pointLightDistance !== undefined) {
      config.pointLightDistance = Math.max(4, Math.min(36, Number(opts.pointLightDistance) || 16));
      for (const pl of pointLightPool) pl.distance = config.pointLightDistance;
    }
    if (opts.emissiveIntensity !== undefined) {
      config.emissiveIntensity = Math.max(0, Math.min(5, Number(opts.emissiveIntensity) || 0));
    }
    if (opts.flickerStrength !== undefined) {
      config.flickerStrength = Math.max(0, Math.min(2, Number(opts.flickerStrength) || 0));
      uFlickerStrength.value = config.flickerStrength;
    }
    if (opts.color !== undefined) {
      config.color = String(opts.color);
      _col.set(config.color);
      uCoreColor.value.copy(_col);
      uHaloColor.value.copy(_col);
      for (const m of emissiveMats) m.emissive.copy(_col);
      for (const m of bodyBounceMats) m.emissive.copy(_col);
      for (const pl of pointLightPool) pl.color.copy(_col);
    }
    return { ...config };
  }

  function getAuditInfo(extra = {}) {
    return {
      loadedUrl: loadedUrl || (loadError ? `FAILED: ${loadError}` : 'loading'),
      modelLoaded,
      modelBBoxSize,
      isFullPole,
      emissiveMeshNames,
      totalLanternCount: entries.length,
      legacyLampsRemoved,
      lanternDrawCalls,
      groundPoolInstancedCount: groundPoolIM ? groundPoolIM.count : 0,
      lightConeInstancedCount: coneIM ? coneIM.count : 0,
      pooledPointLightCount: pointLightPool.length,
      nearestLanternDist: Number.isFinite(nearestLanternDist) ? Number(nearestLanternDist.toFixed(2)) : -1,
      activePointLightsLit,
      currentNightFactor: Number(currentNightFactor.toFixed(3)),
      groundReceivesPointLights: true,
      groundReceivesPointLightsReason: 'src/shaders.js applyStylizedShader injects before #include <opaque_fragment> and preserves native Three.js PointLight directDiffuse accumulation on MeshLambertMaterial/MeshStandardMaterial.',
      shaderCompileErrors: extra.shaderCompileErrors ?? 0,
      fps: Math.round(extra.fps ?? 0),
    };
  }

  function dispose() {
    clearBuiltGroup();
    cachedGltfScene = null;
    if (group.parent) group.parent.remove(group);
    for (const pl of pointLightPool) {
      if (pl.parent) pl.parent.remove(pl);
    }
    for (const d of disposables) d.dispose();
  }

  return {
    group,
    registerLanterns,
    addLegacyRemovedCount,
    load,
    rebuild: () => {
      if (modelLoaded && cachedGltfScene) {
        buildInstancedFromGltf(cachedGltfScene);
        lastLightReassignTime = -999;
      }
    },
    update,
    setConfig,
    getConfig: () => ({ ...config }),
    getAuditInfo,
    isLoaded: () => meshesBuilt,
    dispose,
  };
}
