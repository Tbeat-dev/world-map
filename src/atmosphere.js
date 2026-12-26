import * as THREE from 'three';
import { createSeededRng } from './layout.js';

/**
 * Curated Studio Ghibli lighting & sky presets.
 * Fog color matches horizon color closely so distant hills melt naturally into sky.
 */
export const LIGHTING_PRESETS = {
  morning: {
    id: 'morning',
    label: 'Bình Minh',
    skyTop: new THREE.Color('#86a8be'),
    skyMid: new THREE.Color('#c8d7dc'),
    skyHorizon: new THREE.Color('#f2dac2'),
    sunDir: new THREE.Vector3(0.42, 0.31, -0.85).normalize(),
    sunColor: new THREE.Color('#ffe9c4'),
    sunDiscColor: new THREE.Color('#fff9e6'),
    sunIntensity: 2.30,
    hemiSky: new THREE.Color('#7da5c4'),
    hemiGround: new THREE.Color('#254252'),
    hemiIntensity: 0.42,
    fogColor: new THREE.Color('#7faad6'),
    fogDensity: 0.00046,
    grassTip: new THREE.Color('#d2e475'),
    cloudTint: new THREE.Color('#fff2e0'),
    pollenColor: new THREE.Color('#fff8dc'),
    oakShade: new THREE.Color('#18424a'),
    oakMid: new THREE.Color('#3b8447'),
    oakSun: new THREE.Color('#b6de59'),
    landmarkShade: new THREE.Color('#1e4f48'),
    landmarkMid: new THREE.Color('#5ea342'),
    landmarkSun: new THREE.Color('#e6e664'),
    pineShade: new THREE.Color('#11383e'),
    pineMid: new THREE.Color('#236448'),
    pineSun: new THREE.Color('#6db85c'),
    autumnGoldShade: new THREE.Color('#633218'),
    autumnGoldMid: new THREE.Color('#cb8024'),
    autumnGoldSun: new THREE.Color('#f8dc68'),
    autumnRedShade: new THREE.Color('#521c18'),
    autumnRedMid: new THREE.Color('#b63f20'),
    autumnRedSun: new THREE.Color('#f48b44'),
    pineSnowShade: new THREE.Color('#1f4654'),
    pineSnowMid: new THREE.Color('#3c726c'),
    pineSnowSun: new THREE.Color('#eef3f8'),
  },
  noon: {
    id: 'noon',
    label: 'Trưa',
    skyTop: new THREE.Color('#267ad6'),
    skyMid: new THREE.Color('#74c0f4'),
    skyHorizon: new THREE.Color('#d8edf5'),
    sunDir: new THREE.Vector3(0.48, 0.78, 0.38).normalize(),
    sunColor: new THREE.Color('#ffe9c4'),
    sunDiscColor: new THREE.Color('#fffef2'),
    sunIntensity: 2.20,
    hemiSky: new THREE.Color('#8ec2e8'),
    hemiGround: new THREE.Color('#34525e'),
    hemiIntensity: 0.40,
    fogColor: new THREE.Color('#7faad6'),
    fogDensity: 0.00042,
    grassTip: new THREE.Color('#b0db46'),
    cloudTint: new THREE.Color('#ffffff'),
    pollenColor: new THREE.Color('#fffbe8'),
    oakShade: new THREE.Color('#174b41'),
    oakMid: new THREE.Color('#409442'),
    oakSun: new THREE.Color('#aad445'),
    landmarkShade: new THREE.Color('#24603f'),
    landmarkMid: new THREE.Color('#6eb539'),
    landmarkSun: new THREE.Color('#e3e050'),
    pineShade: new THREE.Color('#12413a'),
    pineMid: new THREE.Color('#287447'),
    pineSun: new THREE.Color('#6cb84f'),
    autumnGoldShade: new THREE.Color('#753915'),
    autumnGoldMid: new THREE.Color('#d68922'),
    autumnGoldSun: new THREE.Color('#f8d852'),
    autumnRedShade: new THREE.Color('#591e1a'),
    autumnRedMid: new THREE.Color('#bf4220'),
    autumnRedSun: new THREE.Color('#f28738'),
    pineSnowShade: new THREE.Color('#1f494f'),
    pineSnowMid: new THREE.Color('#3d786b'),
    pineSnowSun: new THREE.Color('#eff6fc'),
  },
  golden: {
    id: 'golden',
    label: 'Chiều vàng',
    skyTop: new THREE.Color('#34589c'),
    skyMid: new THREE.Color('#9a89b5'),
    skyHorizon: new THREE.Color('#ffcb94'),
    sunDir: new THREE.Vector3(-0.76, 0.32, -0.58).normalize(),
    sunColor: new THREE.Color('#ffcb8a'),
    sunDiscColor: new THREE.Color('#ffefc0'),
    sunIntensity: 2.15,
    hemiSky: new THREE.Color('#8aa0c2'),
    hemiGround: new THREE.Color('#3a483a'),
    hemiIntensity: 0.38,
    fogColor: new THREE.Color('#a48674'),
    fogDensity: 0.00048,
    grassTip: new THREE.Color('#e0bd45'),
    cloudTint: new THREE.Color('#ffdcba'),
    pollenColor: new THREE.Color('#ffe59c'),
    oakShade: new THREE.Color('#1c4644'),
    oakMid: new THREE.Color('#538839'),
    oakSun: new THREE.Color('#d9b842'),
    landmarkShade: new THREE.Color('#285440'),
    landmarkMid: new THREE.Color('#88ad32'),
    landmarkSun: new THREE.Color('#ecd256'),
    pineShade: new THREE.Color('#143638'),
    pineMid: new THREE.Color('#316944'),
    pineSun: new THREE.Color('#8cad48'),
    autumnGoldShade: new THREE.Color('#6a2f15'),
    autumnGoldMid: new THREE.Color('#cc721d'),
    autumnGoldSun: new THREE.Color('#ffc44d'),
    autumnRedShade: new THREE.Color('#4d1614'),
    autumnRedMid: new THREE.Color('#ae3519'),
    autumnRedSun: new THREE.Color('#f77e39'),
    pineSnowShade: new THREE.Color('#2c4759'),
    pineSnowMid: new THREE.Color('#4e7473'),
    pineSnowSun: new THREE.Color('#ffecd4'),
  },
  night: {
    id: 'night',
    label: 'Đêm',
    skyTop: new THREE.Color('#0c172e'),
    skyMid: new THREE.Color('#192d52'),
    skyHorizon: new THREE.Color('#2f4c73'),
    sunDir: new THREE.Vector3(0.45, 0.62, -0.64).normalize(),
    sunColor: new THREE.Color('#7fa6de'),
    sunDiscColor: new THREE.Color('#d2e2f7'),
    sunIntensity: 0.46,
    hemiSky: new THREE.Color('#2b4870'),
    hemiGround: new THREE.Color('#101c26'),
    hemiIntensity: 0.22,
    fogColor: new THREE.Color('#0b1528'),
    fogDensity: 0.00048,
    grassTip: new THREE.Color('#4f8059'),
    cloudTint: new THREE.Color('#7c93b5'),
    pollenColor: new THREE.Color('#ffe899'),
    oakShade: new THREE.Color('#0f2629'),
    oakMid: new THREE.Color('#1f4d3b'),
    oakSun: new THREE.Color('#427858'),
    landmarkShade: new THREE.Color('#12302d'),
    landmarkMid: new THREE.Color('#285e47'),
    landmarkSun: new THREE.Color('#5a9465'),
    pineShade: new THREE.Color('#0b1f24'),
    pineMid: new THREE.Color('#163838'),
    pineSun: new THREE.Color('#315e52'),
    autumnGoldShade: new THREE.Color('#2b1812'),
    autumnGoldMid: new THREE.Color('#59331a'),
    autumnGoldSun: new THREE.Color('#8f5e2c'),
    autumnRedShade: new THREE.Color('#240e12'),
    autumnRedMid: new THREE.Color('#4f1c1e'),
    autumnRedSun: new THREE.Color('#7d3228'),
    pineSnowShade: new THREE.Color('#1a3040'),
    pineSnowMid: new THREE.Color('#2f5266'),
    pineSnowSun: new THREE.Color('#a4c4e0'),
  },
};

const REMOVED_CLOUD_OBJECTS_COUNT = 35; // 34 drifting pixel cloud billboards + 1 sky-dome cloud shader layer

/**
 * 64x64 soft radial Gaussian bokeh sprite texture (center #fff8dc fading smoothly to alpha 0).
 * Eliminates harsh square pixel pollen dots in HD-2D backlit morning scenes.
 */
function createRoundBokehTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);

  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
  grad.addColorStop(0.0, 'rgba(255, 248, 220, 1.0)');
  grad.addColorStop(0.22, 'rgba(255, 246, 208, 0.82)');
  grad.addColorStop(0.55, 'rgba(255, 238, 190, 0.28)');
  grad.addColorStop(0.82, 'rgba(255, 232, 175, 0.06)');
  grad.addColorStop(1.0, 'rgba(255, 232, 175, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Dual-layer floating sunlit motes + sparse soft round bokeh orbs (AdditiveBlending, depthWrite: false).
 */
function createPollenParticles(bokehTex) {
  const rng = createSeededRng(9091);

  // Layer 1: Fine golden dust motes (0.15-0.35m perceived size)
  const count = 150;
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rng() - 0.5) * 62;
    positions[i * 3 + 1] = 1.2 + rng() * 11.5;
    positions[i * 3 + 2] = (rng() - 0.5) * 62;

    seeds[i * 3] = rng() * Math.PI * 2;
    seeds[i * 3 + 1] = 0.55 + rng() * 0.85;
    seeds[i * 3 + 2] = positions[i * 3 + 1];
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    map: bokehTex,
    size: 0.30,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    color: new THREE.Color('#fff8dc'),
  });
  const points = new THREE.Points(geo, mat);
  points.name = 'floating_pollen';

  // Layer 2: Sparse soft bokeh orbs (0.6-1.1m, opacity 0.28-0.45)
  const orbCount = 32;
  const orbPositions = new Float32Array(orbCount * 3);
  const orbSeeds = new Float32Array(orbCount * 3);
  for (let i = 0; i < orbCount; i++) {
    orbPositions[i * 3] = (rng() - 0.5) * 58;
    orbPositions[i * 3 + 1] = 1.8 + rng() * 12.0;
    orbPositions[i * 3 + 2] = (rng() - 0.5) * 58;

    orbSeeds[i * 3] = rng() * Math.PI * 2;
    orbSeeds[i * 3 + 1] = 0.35 + rng() * 0.45;
    orbSeeds[i * 3 + 2] = orbPositions[i * 3 + 1];
  }
  const orbGeo = new THREE.BufferGeometry();
  orbGeo.setAttribute('position', new THREE.BufferAttribute(orbPositions, 3));
  const orbMat = new THREE.PointsMaterial({
    map: bokehTex,
    size: 0.92,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    color: new THREE.Color('#fff8dc'),
  });
  const orbPoints = new THREE.Points(orbGeo, orbMat);
  orbPoints.name = 'floating_bokeh_orbs';

  return {
    points,
    positions,
    seeds,
    geo,
    mat,
    count,
    orbPoints,
    orbPositions,
    orbSeeds,
    orbGeo,
    orbMat,
    orbCount,
  };
}

const SHADOW_FRUSTUM_MIN = 165.0;
const SHADOW_FRUSTUM_MAX = 205.0;
const SHADOW_FRUSTUM_DEFAULT = 170.0;
const SHADOW_MAP_SIZE = 1024;
let _currentFrustumHalf = SHADOW_FRUSTUM_DEFAULT;
const _worldUp = new THREE.Vector3(0, 1, 0);
const _lightRight = new THREE.Vector3();
const _lightUp = new THREE.Vector3();
const _snappedTarget = new THREE.Vector3();

/**
 * Create the cloudless atmosphere lighting system: FogExp2, texel-snapped PCF DirectionalLight,
 * HemisphereLight, and dual-layer round soft bokeh particles.
 * Sky rendering is delegated cleanly to `src/skySystem.js` (1 draw call, zero clouds, zero pixel sun).
 */
export function createAtmosphere(scene, textures, initialPresetKey = 'morning') {
  // Dispose legacy cloud texture immediately to reclaim GPU VRAM
  if (textures?.cloud && typeof textures.cloud.dispose === 'function') {
    textures.cloud.dispose();
    textures.cloud = null;
  }

  const fog = new THREE.Fog(
    LIGHTING_PRESETS.morning.fogColor.getHex(),
    200,
    1550
  );
  scene.fog = fog;
  scene.background = LIGHTING_PRESETS.morning.fogColor.clone();

  const sunLight = new THREE.DirectionalLight(0xffe9c4, 2.30);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
  sunLight.shadow.camera.left = -SHADOW_FRUSTUM_DEFAULT;
  sunLight.shadow.camera.right = SHADOW_FRUSTUM_DEFAULT;
  sunLight.shadow.camera.top = SHADOW_FRUSTUM_DEFAULT;
  sunLight.shadow.camera.bottom = -SHADOW_FRUSTUM_DEFAULT;
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 620;
  sunLight.shadow.bias = -0.0007;
  sunLight.shadow.normalBias = 0.06;
  sunLight.shadow.camera.updateProjectionMatrix();
  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight(0x7ca6cc, 0x263f54, 0.42);
  scene.add(hemiLight);

  const roundBokehTex = createRoundBokehTexture();
  const pollen = createPollenParticles(roundBokehTex);
  scene.add(pollen.points);
  scene.add(pollen.orbPoints);

  let currentPreset = LIGHTING_PRESETS[initialPresetKey] || LIGHTING_PRESETS.morning;
  const activeSunDir = currentPreset.sunDir.clone();
  let nearShadowsEnabled = true;

  function updateNearShadow(focusPos, camPos = null, fixedHalfExtent = 0) {
    if (!focusPos) return;
    if (fixedHalfExtent > 0) {
      if (Math.abs(fixedHalfExtent - _currentFrustumHalf) > 0.5) {
        _currentFrustumHalf = fixedHalfExtent;
        sunLight.shadow.camera.left = -fixedHalfExtent;
        sunLight.shadow.camera.right = fixedHalfExtent;
        sunLight.shadow.camera.top = fixedHalfExtent;
        sunLight.shadow.camera.bottom = -fixedHalfExtent;
        sunLight.shadow.camera.updateProjectionMatrix();
      }
    } else if (camPos) {
      const camDist = camPos.distanceTo(focusPos);
      const desiredHalf = Math.max(SHADOW_FRUSTUM_MIN, Math.min(SHADOW_FRUSTUM_MAX, camDist * 0.34));
      if (Math.abs(desiredHalf - _currentFrustumHalf) > 12.0) {
        _currentFrustumHalf = desiredHalf;
        sunLight.shadow.camera.left = -desiredHalf;
        sunLight.shadow.camera.right = desiredHalf;
        sunLight.shadow.camera.top = desiredHalf;
        sunLight.shadow.camera.bottom = -desiredHalf;
        sunLight.shadow.camera.updateProjectionMatrix();
      }
    }
    const texelWorld = (_currentFrustumHalf * 2.0) / SHADOW_MAP_SIZE;
    const sunDir = activeSunDir;
    _lightRight.crossVectors(_worldUp, sunDir);
    if (_lightRight.lengthSq() < 1e-4) {
      _lightRight.set(1, 0, 0);
    } else {
      _lightRight.normalize();
    }
    _lightUp.crossVectors(sunDir, _lightRight).normalize();

    const projR = focusPos.dot(_lightRight);
    const projU = focusPos.dot(_lightUp);
    const projD = focusPos.dot(sunDir);

    const snapR = Math.round(projR / texelWorld) * texelWorld;
    const snapU = Math.round(projU / texelWorld) * texelWorld;

    _snappedTarget
      .set(0, 0, 0)
      .addScaledVector(_lightRight, snapR)
      .addScaledVector(_lightUp, snapU)
      .addScaledVector(sunDir, projD);

    sunLight.target.position.copy(_snappedTarget);
    sunLight.target.updateMatrixWorld();
    const pullBack = fixedHalfExtent > 0 ? Math.max(45, fixedHalfExtent * 2.2) : 220;
    sunLight.position.copy(_snappedTarget).addScaledVector(sunDir, pullBack);
    sunLight.updateMatrixWorld();
  }

  function setNearShadowsEnabled(enabled) {
    nearShadowsEnabled = Boolean(enabled);
    sunLight.castShadow = nearShadowsEnabled;
  }

  function applyDayNightState(st) {
    if (!st) return;
    activeSunDir.copy(st.sunDir);
    fog.color.copy(st.fogColor);
    if (fog.isFogExp2) fog.density = st.fogDensity;
    scene.background.copy(st.fogColor);

    sunLight.color.copy(st.sunColor);
    sunLight.intensity = st.sunIntensity;

    hemiLight.color.copy(st.hemiSky);
    hemiLight.groundColor.copy(st.hemiGround);
    hemiLight.intensity = st.hemiIntensity;

    if (st.presetId && LIGHTING_PRESETS[st.presetId]) {
      currentPreset = LIGHTING_PRESETS[st.presetId];
    }
  }

  function applyPreset(presetKey) {
    const preset = LIGHTING_PRESETS[presetKey] || LIGHTING_PRESETS.morning;
    currentPreset = preset;
    activeSunDir.copy(preset.sunDir);

    fog.color.copy(preset.fogColor);
    if (fog.isFogExp2) fog.density = preset.fogDensity;
    scene.background.copy(preset.fogColor);

    sunLight.position.copy(preset.sunDir).multiplyScalar(105);
    sunLight.color.copy(preset.sunColor);
    sunLight.intensity = preset.sunIntensity;

    hemiLight.color.copy(preset.hemiSky);
    hemiLight.groundColor.copy(preset.hemiGround);
    hemiLight.intensity = preset.hemiIntensity;

    pollen.mat.color.copy(preset.pollenColor);
    pollen.orbMat.color.copy(preset.pollenColor);

    return preset;
  }

  applyPreset(initialPresetKey);

  function wrapParticleLayer(arr, sArr, count, dt, elapsedTime, windMul, fallSpeed, cx, cz, baseY, halfBox, speedScale) {
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const phase = sArr[i3];
      const speed = sArr[i3 + 1] * speedScale;

      arr[i3] += (0.85 * speed * windMul + Math.sin(elapsedTime * 0.9 + phase) * 0.28) * dt;
      arr[i3 + 1] += (fallSpeed + Math.sin(elapsedTime * 1.1 + phase * 1.4) * 0.34) * dt;
      arr[i3 + 2] += (0.42 * speed * windMul + Math.cos(elapsedTime * 0.7 + phase) * 0.22) * dt;

      if (arr[i3] - cx > halfBox) arr[i3] -= halfBox * 2;
      if (arr[i3] - cx < -halfBox) arr[i3] += halfBox * 2;
      if (arr[i3 + 2] - cz > halfBox) arr[i3 + 2] -= halfBox * 2;
      if (arr[i3 + 2] - cz < -halfBox) arr[i3 + 2] += halfBox * 2;

      if (arr[i3 + 1] < baseY - 6) arr[i3 + 1] = baseY + 14;
      if (arr[i3 + 1] > baseY + 16) arr[i3 + 1] = baseY - 4;
    }
  }

  let particlesVisible = true;
  let lastParticleUploadTime = -99;

  function setParticlesVisible(visible) {
    particlesVisible = Boolean(visible);
    pollen.points.visible = particlesVisible;
    pollen.orbPoints.visible = particlesVisible;
  }

  function update(dt, elapsedTime, windStrength, camPos = null, biomeId = 'meadow') {
    if (!particlesVisible) return;
    const windMul = 0.55 + windStrength * 0.75;
    const cx = camPos ? camPos.x : 0;
    const cz = camPos ? camPos.z : 0;
    const baseY = camPos ? camPos.y : 5;

    // Tint bokeh motes subtly for Autumn / Highland biomes
    if (biomeId === 'autumn') {
      pollen.mat.color.lerp(_cAutumnParticle, Math.min(1, dt * 3.0));
      pollen.orbMat.color.lerp(_cAutumnParticle, Math.min(1, dt * 3.0));
      pollen.mat.size = 0.44;
      pollen.orbMat.size = 1.02;
    } else if (biomeId === 'highland') {
      pollen.mat.color.lerp(_cSnowParticle, Math.min(1, dt * 3.0));
      pollen.orbMat.color.lerp(_cSnowParticle, Math.min(1, dt * 3.0));
      pollen.mat.size = 0.32;
      pollen.orbMat.size = 0.85;
    } else {
      pollen.mat.color.lerp(currentPreset.pollenColor, Math.min(1, dt * 3.0));
      pollen.orbMat.color.lerp(currentPreset.pollenColor, Math.min(1, dt * 3.0));
      pollen.mat.size = 0.30;
      pollen.orbMat.size = 0.92;
    }

    const fallSpeed = biomeId === 'autumn' ? -1.35 : biomeId === 'highland' ? -1.75 : 0.0;
    wrapParticleLayer(pollen.positions, pollen.seeds, pollen.count, dt, elapsedTime, windMul, fallSpeed, cx, cz, baseY, 34, 1.0);
    wrapParticleLayer(pollen.orbPositions, pollen.orbSeeds, pollen.orbCount, dt, elapsedTime, windMul, fallSpeed * 0.45, cx, cz, baseY, 30, 0.7);
    if (elapsedTime - lastParticleUploadTime >= 0.033) {
      lastParticleUploadTime = elapsedTime;
      pollen.geo.attributes.position.needsUpdate = true;
      pollen.orbGeo.attributes.position.needsUpdate = true;
    }
  }

  function dispose() {
    pollen.geo.dispose();
    pollen.mat.dispose();
    pollen.orbGeo.dispose();
    pollen.orbMat.dispose();
    roundBokehTex.dispose();
  }

  return {
    sunLight,
    hemiLight,
    getPreset: () => currentPreset,
    applyPreset,
    applyDayNightState,
    update,
    updateNearShadow,
    setParticlesVisible,
    getShadowFrustumSize: () => Math.round(_currentFrustumHalf * 2),
    setNearShadowsEnabled,
    isNearShadowsEnabled: () => nearShadowsEnabled,
    isBokehTextureRound: () => true,
    removedCloudObjectsCount: REMOVED_CLOUD_OBJECTS_COUNT,
    pixelSunRemoved: true,
    dispose,
  };
}

const _cAutumnParticle = new THREE.Color('#f5b35d');
const _cSnowParticle = new THREE.Color('#f0f7ff');
