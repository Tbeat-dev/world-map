import * as THREE from 'three';
import { createSeededRng } from './layout.js';

/**
 * Curated Studio Ghibli lighting & sky presets.
 * Fog color matches horizon color closely so distant hills melt naturally into sky.
 */
export const LIGHTING_PRESETS = {
  morning: {
    id: 'morning',
    label: 'Sáng',
    skyTop: new THREE.Color('#3f89d6'),
    skyMid: new THREE.Color('#95cdf2'),
    skyHorizon: new THREE.Color('#f7edd8'),
    sunDir: new THREE.Vector3(0.68, 0.44, -0.58).normalize(),
    sunColor: new THREE.Color('#ffe8bc'),
    sunDiscColor: new THREE.Color('#fff9e6'),
    sunIntensity: 2.35,
    hemiSky: new THREE.Color('#a4d6ff'),
    hemiGround: new THREE.Color('#4b755c'),
    hemiIntensity: 1.68,
    fogColor: new THREE.Color('#d9ece2'),
    fogDensity: 0.00066,
    grassTip: new THREE.Color('#a8d64c'),
    cloudTint: new THREE.Color('#fff6ec'),
    pollenColor: new THREE.Color('#fff9db'),
    oakShade: new THREE.Color('#184c47'),
    oakMid: new THREE.Color('#3d8f4a'),
    oakSun: new THREE.Color('#a4d14f'),
    landmarkShade: new THREE.Color('#225c47'),
    landmarkMid: new THREE.Color('#64ad3f'),
    landmarkSun: new THREE.Color('#e0e056'),
    pineShade: new THREE.Color('#113f3e'),
    pineMid: new THREE.Color('#256d49'),
    pineSun: new THREE.Color('#63b052'),
    autumnGoldShade: new THREE.Color('#6b3616'),
    autumnGoldMid: new THREE.Color('#cf8622'),
    autumnGoldSun: new THREE.Color('#f7d554'),
    autumnRedShade: new THREE.Color('#571d18'),
    autumnRedMid: new THREE.Color('#ba411f'),
    autumnRedSun: new THREE.Color('#f28538'),
    pineSnowShade: new THREE.Color('#1f494f'),
    pineSnowMid: new THREE.Color('#3c786a'),
    pineSnowSun: new THREE.Color('#ebf4fc'),
  },
  noon: {
    id: 'noon',
    label: 'Trưa',
    skyTop: new THREE.Color('#267ad6'),
    skyMid: new THREE.Color('#74c0f4'),
    skyHorizon: new THREE.Color('#d8edf5'),
    sunDir: new THREE.Vector3(0.48, 0.78, 0.38).normalize(),
    sunColor: new THREE.Color('#fff5db'),
    sunDiscColor: new THREE.Color('#fffef2'),
    sunIntensity: 2.45,
    hemiSky: new THREE.Color('#a8dcff'),
    hemiGround: new THREE.Color('#547d58'),
    hemiIntensity: 1.72,
    fogColor: new THREE.Color('#cde6f0'),
    fogDensity: 0.00060,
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
    sunColor: new THREE.Color('#ffb86c'),
    sunDiscColor: new THREE.Color('#ffefc0'),
    sunIntensity: 2.45,
    hemiSky: new THREE.Color('#c2a9d0'),
    hemiGround: new THREE.Color('#586a4c'),
    hemiIntensity: 1.60,
    fogColor: new THREE.Color('#ebc6a4'),
    fogDensity: 0.00072,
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
    sunColor: new THREE.Color('#9ec4f5'),
    sunDiscColor: new THREE.Color('#edf4ff'),
    sunIntensity: 0.92,
    hemiSky: new THREE.Color('#4b72a8'),
    hemiGround: new THREE.Color('#1f3632'),
    hemiIntensity: 0.90,
    fogColor: new THREE.Color('#223957'),
    fogDensity: 0.00068,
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

/**
 * Gradient sky dome shader with crisp painterly Ghibli horizon glow and soft sun disc.
 */
function createSkyDome() {
  const geo = new THREE.SphereGeometry(3800, 24, 16);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTopColor: { value: LIGHTING_PRESETS.noon.skyTop.clone() },
      uMidColor: { value: LIGHTING_PRESETS.noon.skyMid.clone() },
      uHorizonColor: { value: LIGHTING_PRESETS.noon.skyHorizon.clone() },
      uSunDir: { value: LIGHTING_PRESETS.noon.sunDir.clone() },
      uSunColor: { value: LIGHTING_PRESETS.noon.sunDiscColor.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      varying vec3 vWorldDir;

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);

        vec3 sky = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.34, h));
        sky = mix(sky, uTopColor, smoothstep(0.28, 0.88, h));

        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float halo = pow(sunDot, 10.0) * 0.28;
        float glow = pow(sunDot, 48.0) * 0.42;
        float disc = smoothstep(0.9968, 0.9982, sunDot);
        sky += uSunColor * (halo + glow);
        sky = mix(sky, uSunColor * 1.15, disc * 0.92);

        gl_FragColor = vec4(sky, 1.0);
        #include <colorspace_fragment>
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'sky_dome';
  return { mesh, mat, geo };
}

/**
 * Drifting flat pixel cumulus clouds floating high across the continental sky.
 */
function createPixelClouds(cloudTexture) {
  const rng = createSeededRng(31415);
  const group = new THREE.Group();
  group.name = 'pixel_clouds';

  const geo = new THREE.PlaneGeometry(1, 0.5);
  const mat = new THREE.MeshBasicMaterial({
    map: cloudTexture,
    alphaTest: 0.45,
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
    fog: false,
    color: new THREE.Color('#ffffff'),
  });

  const clouds = [];
  const count = 34;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + (rng() - 0.5) * 0.3;
    const dist = 480 + rng() * 1450;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const y = 310 + rng() * 190;
    const scale = 210 + rng() * 230;

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(scale, scale, 1);
    mesh.lookAt(0, y * 0.4, 0);

    group.add(mesh);
    clouds.push({
      mesh,
      baseY: y,
      speed: 2.8 + rng() * 3.0,
      bobPhase: rng() * Math.PI * 2,
      radius: dist,
    });
  }

  return { group, clouds, geo, mat };
}

/**
 * Floating golden pollen / petal motes drifting gently across the sunlit clearing.
 */
function createPollenParticles(pollenTexture) {
  const rng = createSeededRng(9091);
  const count = 140;
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rng() - 0.5) * 62;
    positions[i * 3 + 1] = 1.2 + rng() * 11.5;
    positions[i * 3 + 2] = (rng() - 0.5) * 62;

    seeds[i * 3] = rng() * Math.PI * 2;
    seeds[i * 3 + 1] = 0.6 + rng() * 0.9;
    seeds[i * 3 + 2] = positions[i * 3 + 1];
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const mat = new THREE.PointsMaterial({
    map: pollenTexture,
    size: 0.34,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    alphaTest: 0.2,
    color: new THREE.Color('#fff9db'),
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'floating_pollen';
  return { points, positions, seeds, geo, mat, count };
}

/**
 * Create the complete atmosphere system: sky dome, FogExp2, DirectionalLight, HemisphereLight,
 * pixel clouds, and drifting pollen particles.
 */
export function createAtmosphere(scene, textures, initialPresetKey = 'noon') {
  const sky = createSkyDome();
  scene.add(sky.mesh);

  const fog = new THREE.FogExp2(LIGHTING_PRESETS.noon.fogColor.getHex(), LIGHTING_PRESETS.noon.fogDensity);
  scene.fog = fog;
  scene.background = LIGHTING_PRESETS.noon.fogColor.clone();

  const sunLight = new THREE.DirectionalLight(0xfff6e0, 2.75);
  sunLight.castShadow = false;
  scene.add(sunLight);

  const hemiLight = new THREE.HemisphereLight(0xa8dcff, 0x547d58, 1.72);
  scene.add(hemiLight);

  const clouds = createPixelClouds(textures.cloud);
  scene.add(clouds.group);

  const pollen = createPollenParticles(textures.pollen);
  scene.add(pollen.points);

  let currentPreset = LIGHTING_PRESETS[initialPresetKey] || LIGHTING_PRESETS.noon;

  function applyPreset(presetKey) {
    const preset = LIGHTING_PRESETS[presetKey] || LIGHTING_PRESETS.noon;
    currentPreset = preset;

    sky.mat.uniforms.uTopColor.value.copy(preset.skyTop);
    sky.mat.uniforms.uMidColor.value.copy(preset.skyMid);
    sky.mat.uniforms.uHorizonColor.value.copy(preset.skyHorizon);
    sky.mat.uniforms.uSunDir.value.copy(preset.sunDir);
    sky.mat.uniforms.uSunColor.value.copy(preset.sunDiscColor);

    fog.color.copy(preset.fogColor);
    fog.density = preset.fogDensity;
    scene.background.copy(preset.fogColor);

    sunLight.position.copy(preset.sunDir).multiplyScalar(90);
    sunLight.color.copy(preset.sunColor);
    sunLight.intensity = preset.sunIntensity;

    hemiLight.color.copy(preset.hemiSky);
    hemiLight.groundColor.copy(preset.hemiGround);
    hemiLight.intensity = preset.hemiIntensity;

    clouds.mat.color.copy(preset.cloudTint);
    pollen.mat.color.copy(preset.pollenColor);

    return preset;
  }

  applyPreset(initialPresetKey);

  function update(dt, elapsedTime, windStrength, camPos = null, biomeId = 'meadow') {
    const windMul = 0.55 + windStrength * 0.75;
    const cx = camPos ? camPos.x : 0;
    const cz = camPos ? camPos.z : 0;

    // Gentle drift of flat pixel cumulus clouds across the continental sky
    for (let i = 0; i < clouds.clouds.length; i++) {
      const c = clouds.clouds[i];
      c.mesh.position.x += c.speed * windMul * dt;
      if (c.mesh.position.x > 1950) c.mesh.position.x = -1950;
      c.mesh.position.y = c.baseY + Math.sin(elapsedTime * 0.16 + c.bobPhase) * 1.2;
      c.mesh.lookAt(cx, c.baseY * 0.45, cz);
    }

    // Shift floating particles subtly to falling amber/crimson leaves in the Autumn Forest!
    if (biomeId === 'autumn') {
      pollen.mat.color.lerp(_cAutumnParticle, Math.min(1, dt * 3.0));
      pollen.mat.size = 0.52;
    } else if (biomeId === 'highland') {
      pollen.mat.color.lerp(_cSnowParticle, Math.min(1, dt * 3.0));
      pollen.mat.size = 0.36;
    } else {
      pollen.mat.color.lerp(currentPreset.pollenColor, Math.min(1, dt * 3.0));
      pollen.mat.size = 0.34;
    }

    // Wrap floating particles in a 68m bubble around the camera so every biome feels alive
    const posAttr = pollen.geo.attributes.position;
    const arr = pollen.positions;
    const sArr = pollen.seeds;
    const halfBox = 34;
    const fallSpeed = biomeId === 'autumn' ? -1.4 : biomeId === 'highland' ? -1.8 : 0.0;

    for (let i = 0; i < pollen.count; i++) {
      const i3 = i * 3;
      const phase = sArr[i3];
      const speed = sArr[i3 + 1];

      arr[i3] += (0.85 * speed * windMul + Math.sin(elapsedTime * 0.9 + phase) * 0.3) * dt;
      arr[i3 + 1] += (fallSpeed + Math.sin(elapsedTime * 1.1 + phase * 1.4) * 0.38) * dt;
      arr[i3 + 2] += (0.42 * speed * windMul + Math.cos(elapsedTime * 0.7 + phase) * 0.24) * dt;

      if (arr[i3] - cx > halfBox) arr[i3] -= halfBox * 2;
      if (arr[i3] - cx < -halfBox) arr[i3] += halfBox * 2;
      if (arr[i3 + 2] - cz > halfBox) arr[i3 + 2] -= halfBox * 2;
      if (arr[i3 + 2] - cz < -halfBox) arr[i3 + 2] += halfBox * 2;

      const baseY = camPos ? camPos.y : 5;
      if (arr[i3 + 1] < baseY - 6) arr[i3 + 1] = baseY + 14;
      if (arr[i3 + 1] > baseY + 16) arr[i3 + 1] = baseY - 4;
    }
    posAttr.needsUpdate = true;
  }

  function dispose() {
    sky.geo.dispose();
    sky.mat.dispose();
    clouds.geo.dispose();
    clouds.mat.dispose();
    pollen.geo.dispose();
    pollen.mat.dispose();
  }

  return {
    getPreset: () => currentPreset,
    applyPreset,
    update,
    dispose,
  };
}

const _cAutumnParticle = new THREE.Color('#f59a3d');
const _cSnowParticle = new THREE.Color('#f0f7ff');
