import * as THREE from 'three';
import {
  WORLD_SIZE,
  getGrassDensity,
  getGroundColor,
  getTerrainHeight,
} from './terrain.js';
import { createSeededRng } from './layout.js';

/**
 * Create a lightweight 3-plane crossed star grass tuft geometry (2 vertical segments per plane).
 * Total: 3 planes * 4 triangles = 12 triangles per clump — lush from every camera angle.
 */
export function createStarTuftGeometry(width = 0.88, height = 0.82) {
  const positions = [];
  const uvs = [];
  const indices = [];

  const planes = 3;
  let vertOffset = 0;

  for (let p = 0; p < planes; p++) {
    const angle = (p * Math.PI) / planes;
    const dx = Math.cos(angle) * (width * 0.5);
    const dz = Math.sin(angle) * (width * 0.5);
    // Slight perpendicular bow at middle/top so clumps read sculptural & organic
    const nx = -Math.sin(angle);
    const nz = Math.cos(angle);
    const bowMid = 0.06;
    const bowTop = 0.14 * (p % 2 === 0 ? 1 : -1);

    // 3 rows (bottom, mid, top) x 2 cols (left, right)
    const rows = [
      { y: 0.0, v: 0.0, taper: 1.0, bow: 0.0 },
      { y: height * 0.52, v: 0.52, taper: 0.96, bow: bowMid },
      { y: height, v: 1.0, taper: 0.88, bow: bowTop },
    ];

    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      const hw = row.taper;
      positions.push(
        -dx * hw + nx * row.bow, row.y, -dz * hw + nz * row.bow,
        dx * hw + nx * row.bow, row.y, dz * hw + nz * row.bow
      );
      uvs.push(0, row.v, 1, row.v);
    }

    // Two stacked quads -> 4 triangles
    indices.push(
      vertOffset + 0, vertOffset + 1, vertOffset + 2,
      vertOffset + 1, vertOffset + 3, vertOffset + 2,
      vertOffset + 2, vertOffset + 3, vertOffset + 4,
      vertOffset + 3, vertOffset + 5, vertOffset + 4
    );

    vertOffset += 6;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  // Upward fake normal keeps intersecting planes free of harsh dark X-creases
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < normals.length; i += 3) {
    normals[i] = 0;
    normals[i + 1] = 1;
    normals[i + 2] = 0;
  }
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return geo;
}

/**
 * Create shared custom ShaderMaterial for swaying Ghibli grass & wildflowers.
 * Uses Three.js `instanceMatrix` directly and manual directional + hemisphere + FogExp2 lighting
 * calibrated to match MeshLambertMaterial ground shading seamlessly.
 */
export function createGrassMaterial(map, isFlower = false) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uTime: { value: 0 },
      uWindStrength: { value: 1.0 },
      uWindDir: { value: new THREE.Vector2(0.84, 0.54).normalize() },
      uCamPos: { value: new THREE.Vector3(0, 10, 0) },
      uSunDir: { value: new THREE.Vector3(0.55, 0.68, 0.48).normalize() },
      uSunColor: { value: new THREE.Color('#fff2d2') },
      uSunIntensity: { value: 2.1 },
      uHemiSky: { value: new THREE.Color('#a4d4ff') },
      uHemiGround: { value: new THREE.Color('#446e48') },
      uHemiIntensity: { value: 1.15 },
      uFogColor: { value: new THREE.Color('#d7ecd9') },
      uFogDensity: { value: 0.0031 },
      uTipTint: { value: new THREE.Color('#b0db46') },
      uIsFlower: { value: isFlower ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aGroundColor;
      attribute vec3 aSeed; // x: phase, y: heightScale, z: tintShift

      uniform float uTime;
      uniform float uWindStrength;
      uniform vec2 uWindDir;
      uniform vec3 uCamPos;

      varying vec2 vUv;
      varying vec3 vGroundColor;
      varying vec3 vSeed;
      varying vec3 vWorldPos;
      varying float vFogDepth;
      varying float vWindGust;

      void main() {
        vUv = uv;
        vGroundColor = aGroundColor;
        vSeed = aSeed;

        vec4 worldBase = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);

        // Smooth LOD height fade between 95m and 115m around camera (zero hard chunk cutoff!)
        float camDist = length(worldBase.xz - uCamPos.xz);
        float lodScale = 1.0 - smoothstep(95.0, 115.0, camDist);

        vec3 pos = position;
        pos.y *= lodScale;
        pos.xz *= (0.45 + 0.55 * lodScale);

        vec4 worldPos = modelMatrix * instanceMatrix * vec4(pos, 1.0);

        // Two-layer travelling wind waves across the entire meadow
        float waveCoord1 = dot(worldBase.xz, uWindDir) * 0.145 - uTime * 1.45;
        float gust1 = sin(waveCoord1) * 0.5 + 0.5;
        float waveCoord2 = worldBase.x * 0.36 - worldBase.z * 0.28 - uTime * 2.55 + aSeed.x * 6.28318;
        float ripple = sin(waveCoord2);

        // Stronger bend toward blade tips, roots stay 100% locked at uv.y = 0
        float bendFactor = uv.y * uv.y * lodScale;
        float disp = (gust1 * 0.30 + ripple * 0.12) * uWindStrength * bendFactor;
        float sideFlutter = sin(uTime * 3.1 + aSeed.x * 12.5 + worldBase.z * 0.4) * 0.05 * uWindStrength * bendFactor;

        worldPos.x += uWindDir.x * disp + (-uWindDir.y) * sideFlutter;
        worldPos.z += uWindDir.y * disp + uWindDir.x * sideFlutter;
        worldPos.y -= abs(disp) * 0.16;

        vWindGust = gust1;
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
      uniform vec3 uTipTint;
      uniform float uIsFlower;

      varying vec2 vUv;
      varying vec3 vGroundColor;
      varying vec3 vSeed;
      varying vec3 vWorldPos;
      varying float vFogDepth;
      varying float vWindGust;

      const float RECIPROCAL_PI = 0.31830988618;

      void main() {
        vec4 texel = texture2D(uMap, vUv);
        if (texel.a < 0.5) discard;

        // Detect bright non-green wildflower petals (white/yellow/pale sky blue) so we don't tint them green
        float maxCh = max(texel.r, max(texel.g, texel.b));
        float minCh = min(texel.r, min(texel.g, texel.b));
        float isPetal = 0.0;
        if (uIsFlower > 0.5 && vUv.y > 0.42) {
          float greenDom = texel.g - max(texel.r, texel.b);
          float brightNeutral = step(0.45, minCh);
          float warmOrBlue = step(0.05, max(texel.r - texel.g * 0.72, texel.b - texel.g * 0.85));
          isPetal = clamp(max(brightNeutral * step(greenDom, 0.08), warmOrBlue * step(0.18, maxCh)), 0.0, 1.0);
        }

        // Blend base tightly with exact terrain vertex color (scaled by groundDetail mean ~0.86)
        vec3 baseSoilMatch = vGroundColor * 0.88;
        vec3 tipColor = mix(vGroundColor * 1.18, uTipTint * 0.90, 0.34 + vSeed.z * 0.16);
        // Subtle sunlit crest highlight as wind waves sweep past
        tipColor *= (1.0 + vWindGust * 0.08 * vUv.y);

        // Preserve crisp blade shading without blowing out into white-yellow
        float bladeTone = 0.84 + 0.24 * clamp(texel.g, 0.0, 1.0);
        vec3 grassAlbedo = mix(baseSoilMatch, tipColor * bladeTone, smoothstep(0.05, 0.95, vUv.y));
        vec3 albedo = mix(grassAlbedo, texel.rgb * 0.98, isPetal);

        // Upward-facing fake normal (0, 1, 0) eliminates dark X-intersection seams
        vec3 N = vec3(0.0, 1.0, 0.0);
        float nDotL = max(dot(N, normalize(uSunDir)), 0.0);

        // Match MeshLambertMaterial irradiance (directional + hemisphere divided by PI)
        vec3 sunIrrad = uSunColor * (uSunIntensity * RECIPROCAL_PI) * nDotL;
        vec3 hemiIrrad = mix(uHemiGround, uHemiSky, 0.5 + 0.5 * N.y) * (uHemiIntensity * RECIPROCAL_PI);

        // Gentle warm backlit rim on blade tips (kept subtle so distant hills stay rich green)
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float backScatter = pow(max(dot(-viewDir, normalize(uSunDir)), 0.0), 4.0);
        float sunLowFactor = clamp(1.1 - uSunDir.y, 0.2, 0.85);
        float distFade = 1.0 - smoothstep(18.0, 48.0, vFogDepth);
        vec3 translucency = uSunColor * backScatter * 0.16 * sunLowFactor * distFade * pow(vUv.y, 1.8);

        vec3 lit = albedo * (sunIrrad + hemiIrrad) + albedo * translucency;

        // Manual FogExp2 matching scene.fog seamlessly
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
 * Build ~7,800 instanced swaying grass & wildflower clumps covering the 90x90m valley.
 */
export function createGrassSystem(textures, shadeDiscs = [], seed = 4207) {
  const rng = createSeededRng(seed + 991);
  const geometry = createStarTuftGeometry(1.12, 0.96);

  const lists = {
    a: [],
    b: [],
    flower: [],
  };

  // Sample candidates using jittered grid across 86x86m for natural velvety meadow coverage
  const span = WORLD_SIZE - 4;
  const grid = 108; // 11,664 candidate cells -> ~7,800 placed clumps after path/density culling
  const step = span / grid;
  const tmpColor = new THREE.Color();

  for (let gz = 0; gz < grid; gz++) {
    for (let gx = 0; gx < grid; gx++) {
      const x = -span / 2 + (gx + 0.1 + rng() * 0.8) * step;
      const z = -span / 2 + (gz + 0.1 + rng() * 0.8) * step;

      const density = getGrassDensity(x, z, seed);
      if (density <= 0.02) continue;

      // Occasional quiet short-grass pockets
      if (rng() > 0.34 + density * 0.9) continue;

      const y = getTerrainHeight(x, z, seed);
      getGroundColor(x, z, tmpColor, shadeDiscs, seed);

      const isFlower = density > 0.36 && rng() < 0.15;
      const bucket = isFlower ? 'flower' : rng() < 0.5 ? 'a' : 'b';

      const baseScale = isFlower ? 0.94 + rng() * 0.38 : 0.78 + rng() * 0.44;
      const heightBoost = (0.72 + density * 0.46) * (isFlower ? 1.15 : 1.0);

      lists[bucket].push({
        x,
        y: y - 0.04, // Sink roots 4cm into slope so nothing floats on hillsides
        z,
        rotY: rng() * Math.PI * 2,
        scaleXZ: baseScale * (0.9 + rng() * 0.3),
        scaleY: baseScale * heightBoost,
        r: tmpColor.r,
        g: tmpColor.g,
        b: tmpColor.b,
        phase: rng(),
        tintShift: (rng() - 0.5) * 0.65,
      });
    }
  }

  const dummy = new THREE.Object3D();
  const group = new THREE.Group();
  group.name = 'valley_grass';

  const materials = [];
  const geometries = [geometry];
  const meshes = [];

  function buildLayer(name, items, texture, isFlower) {
    if (items.length === 0) return;

    const geo = geometry.clone();
    geometries.push(geo);

    const groundColors = new Float32Array(items.length * 3);
    const seeds = new Float32Array(items.length * 3);

    const mat = createGrassMaterial(texture, isFlower);
    materials.push(mat);

    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    mesh.name = name;
    mesh.frustumCulled = false;

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, it.rotY, 0);
      dummy.scale.set(it.scaleXZ, it.scaleY, it.scaleXZ);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      groundColors[i * 3] = it.r;
      groundColors[i * 3 + 1] = it.g;
      groundColors[i * 3 + 2] = it.b;

      seeds[i * 3] = it.phase;
      seeds[i * 3 + 1] = it.scaleY;
      seeds[i * 3 + 2] = it.tintShift;
    }

    geo.setAttribute('aGroundColor', new THREE.InstancedBufferAttribute(groundColors, 3));
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 3));
    mesh.instanceMatrix.needsUpdate = true;

    meshes.push(mesh);
    group.add(mesh);
  }

  buildLayer('grass_tufts_a', lists.a, textures.grassA, false);
  buildLayer('grass_tufts_b', lists.b, textures.grassB, false);
  buildLayer('grass_wildflowers', lists.flower, textures.grassFlower, true);

  const totalCount = lists.a.length + lists.b.length + lists.flower.length;

  function syncAtmosphere(preset, windStrength) {
    for (const mat of materials) {
      mat.uniforms.uWindStrength.value = windStrength;
      mat.uniforms.uSunDir.value.copy(preset.sunDir);
      mat.uniforms.uSunColor.value.copy(preset.sunColor);
      mat.uniforms.uSunIntensity.value = preset.sunIntensity;
      mat.uniforms.uHemiSky.value.copy(preset.hemiSky);
      mat.uniforms.uHemiGround.value.copy(preset.hemiGround);
      mat.uniforms.uHemiIntensity.value = preset.hemiIntensity;
      mat.uniforms.uFogColor.value.copy(preset.fogColor);
      mat.uniforms.uFogDensity.value = preset.fogDensity;
      mat.uniforms.uTipTint.value.copy(preset.grassTip);
    }
  }

  function update(elapsedTime, windStrength) {
    for (const mat of materials) {
      mat.uniforms.uTime.value = elapsedTime;
      mat.uniforms.uWindStrength.value = windStrength;
    }
  }

  function dispose() {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
  }

  return {
    group,
    count: totalCount,
    flowerCount: lists.flower.length,
    syncAtmosphere,
    update,
    dispose,
  };
}
