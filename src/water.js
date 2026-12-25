import * as THREE from 'three';
import { SEA_LEVEL, getTerrainHeight, getRiverInfo } from './terrain.js';
import { CITY_BRIDGE, CITY_EAST_PIER, CITY_CENTER, CITY_ISLAND_RADIUS } from './settlements.js';

const DEPTH_MAP_SPAN = 2160; // Covers [-1080, +1080]
const DEPTH_MAP_RES = 384;

/**
 * Bake a lightweight 256x256 terrain depth texture once per seed (< 8ms).
 * R channel = water depth mapped linearly from [-4m .. +12m] -> [0 .. 255]
 * G channel = river/pond/bridge-pier/island-wall foam mask
 */
function buildDepthDataTexture(seed) {
  const data = new Uint8Array(DEPTH_MAP_RES * DEPTH_MAP_RES * 4);
  const half = DEPTH_MAP_SPAN * 0.5;
  const step = DEPTH_MAP_SPAN / (DEPTH_MAP_RES - 1);

  for (let iz = 0; iz < DEPTH_MAP_RES; iz++) {
    const wz = -half + iz * step;
    for (let ix = 0; ix < DEPTH_MAP_RES; ix++) {
      const wx = -half + ix * step;
      const h = getTerrainHeight(wx, wz, seed);
      const depth = SEA_LEVEL - h; // >0 underwater, <0 dry land
      const rInfo = getRiverInfo(wx, wz, seed);

      const dNorm = Math.max(0, Math.min(1, (depth + 4.0) / 16.0));
      let foamHint = rInfo.frac < 1.35 ? 1.0 - Math.max(0, rInfo.frac - 0.8) / 0.55 : 0;

      // Boost pixel foam hugging the ~320m island citadel wall skirt
      const cityDist = Math.hypot(wx - CITY_CENTER.x, wz - CITY_CENTER.z);
      if (Math.abs(cityDist - CITY_ISLAND_RADIUS) < 12.0 && depth > -0.2) {
        foamHint = Math.max(foamHint, 0.92);
      }
      // Boost pixel foam circling South stone bridge piers in Cider Lake!
      if (Math.abs(wx - CITY_BRIDGE.x) < CITY_BRIDGE.width * 0.85 && depth > 0.0) {
        for (let p = 0; p < CITY_BRIDGE.piersZ.length; p++) {
          const pd = Math.hypot((wx - CITY_BRIDGE.x) * 0.65, wz - CITY_BRIDGE.piersZ[p]);
          if (pd < 8.0) foamHint = Math.max(foamHint, 1.0 - pd / 8.0);
        }
      }
      // Boost pixel foam around East wooden pier piles!
      if (Math.abs(wz - CITY_EAST_PIER.z) < 6.5 && depth > 0.0) {
        for (let p = 0; p < CITY_EAST_PIER.piersX.length; p++) {
          const pd = Math.hypot(wx - CITY_EAST_PIER.piersX[p], (wz - CITY_EAST_PIER.z) * 0.7);
          if (pd < 5.5) foamHint = Math.max(foamHint, 1.0 - pd / 5.5);
        }
      }

      const idx = (iz * DEPTH_MAP_RES + ix) * 4;
      data[idx] = Math.round(dNorm * 255);
      data[idx + 1] = Math.round(Math.max(0, Math.min(1, foamHint)) * 255);
      data[idx + 2] = 0;
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, DEPTH_MAP_RES, DEPTH_MAP_RES, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Create the ultra-lightweight pixel-art Ocean + Rivers + Wetland Pond shader plane.
 * Features:
 * - Turquoise coastal shallows -> deep ocean sapphire based on real terrain depth
 * - Animated white pixel shoreline foam rings hugging beaches, islands, rivers & bridge piers
 * - Stepped pixel wave sparkles + sun specular glint
 * - Seamless horizon FogExp2 fade into sky
 */
export function createWaterSystem(seed = 4207) {
  const depthTex = buildDepthDataTexture(seed);

  // One vast plane spanning 3800x3800m (covers continent, offshore islands & ocean seamlessly to horizon fog)
  const geo = new THREE.PlaneGeometry(3800, 3800, 1, 1);
  geo.rotateX(-Math.PI / 2);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uDepthMap: { value: depthTex },
      uDepthSpan: { value: DEPTH_MAP_SPAN },
      uTime: { value: 0 },
      uWindStrength: { value: 1.0 },
      uSunDir: { value: new THREE.Vector3(0.48, 0.78, 0.38).normalize() },
      uSunColor: { value: new THREE.Color('#fff5db') },
      uShallowColor: { value: new THREE.Color('#47dcd0') },
      uMidColor: { value: new THREE.Color('#289cc9') },
      uDeepColor: { value: new THREE.Color('#1964a2') },
      uFoamColor: { value: new THREE.Color('#eefafc') },
      uFogColor: { value: new THREE.Color('#cde6f0') },
      uFogDensity: { value: 0.00088 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying float vFogDepth;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        vFogDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uDepthMap;
      uniform float uDepthSpan;
      uniform float uTime;
      uniform float uWindStrength;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uShallowColor;
      uniform vec3 uMidColor;
      uniform vec3 uDeepColor;
      uniform vec3 uFoamColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec3 vWorldPos;
      varying float vFogDepth;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      void main() {
        // Snap sampling slightly to a crisp pixel-art world grid (~0.65m water pixels)
        vec2 pGrid = floor(vWorldPos.xz * 1.45) / 1.45;
        vec2 depthUv = (vWorldPos.xz + uDepthSpan * 0.5) / uDepthSpan;
        vec2 edgeSample = texture2D(uDepthMap, clamp(depthUv, 0.0, 1.0)).rg;

        // Decode linear depth in meters (-4..+12m), outside map defaults to deep sea
        float outsideMap = step(0.5, max(step(depthUv.x, 0.0), max(step(1.0, depthUv.x), max(step(depthUv.y, 0.0), step(1.0, depthUv.y)))));
        float depth = mix(edgeSample.r * 16.0 - 4.0, 12.0, outsideMap);

        // Discard pixels safely above dry terrain? Actually GPU depth test clips under land cleanly;
        // subtle shore edge soften keeps sand transitions super smooth
        if (depth < -0.18) discard;

        // Crisp 2-tone Ghibli water gradient: bright turquoise shallows -> vibrant azure -> deep lake blue
        float tShallow = smoothstep(0.35, 3.6, depth);
        float tDeep = smoothstep(2.9, 8.8, depth);
        vec3 waterCol = mix(uShallowColor, uMidColor, tShallow);
        waterCol = mix(waterCol, uDeepColor, tDeep);

        // Gentle Ghibli horizontal pixel wave streaks drifting in the wind
        float speed = 0.65 + uWindStrength * 0.45;
        vec2 pStreak = floor(vWorldPos.xz * vec2(0.75, 2.1)) / vec2(0.75, 2.1);
        float driftA = sin(pStreak.y * 0.92 + sin(pStreak.x * 0.22 + uTime * 0.55) * 1.4 + uTime * 1.25 * speed);
        float driftB = sin(pStreak.y * 1.55 - pStreak.x * 0.14 - uTime * 0.92 * speed + 2.1);
        float cellR = hash21(floor(vWorldPos.xz * vec2(0.32, 1.35) + vec2(uTime * 0.18 * speed, 0.0)));
        float streakHighlight = step(0.68, driftA * 0.6 + driftB * 0.4) * step(0.45, cellR);
        float streakShade = step(driftA * 0.65 + driftB * 0.35, -0.68);
        waterCol += vec3(0.045, 0.085, 0.095) * streakHighlight;
        waterCol -= vec3(0.025, 0.035, 0.045) * streakShade;

        // Crisp slender white pixel shoreline foam hugging beaches, islands & riverbanks
        float wavePush = sin(uTime * 1.9 + pGrid.x * 0.26 + pGrid.y * 0.22) * 0.14;
        float foamEdge = 1.0 - smoothstep(0.0, 0.38, depth + wavePush * 0.5);
        float lapNoise = hash21(floor(vWorldPos.xz * vec2(0.95, 1.15) + vec2(0.0, floor(uTime * 1.4) * 0.15)));
        float outerLap = step(0.64, 1.0 - abs(depth - (0.78 + wavePush)) * 2.8) * step(0.32, lapNoise) * (1.0 - smoothstep(0.0, 1.85, depth));
        float riverBankFoam = step(0.55, edgeSample.g) * (1.0 - smoothstep(0.0, 0.46, depth)) * step(0.35, sin(pGrid.x * 0.75 - pGrid.y * 0.65 + uTime * 2.1) * 0.5 + 0.5);
        float foamMask = clamp(step(0.35, foamEdge) * 0.92 + outerLap * 0.68 + riverBankFoam * 0.5, 0.0, 1.0);
        waterCol = mix(waterCol, uFoamColor, foamMask * 0.84);

        // Delicate pixelated sun-glint flecks
        float cellHash = hash21(floor(vWorldPos.xz * vec2(0.95, 1.6)) + floor(uTime * 2.0) * 0.37);
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 halfVec = normalize(normalize(uSunDir) + viewDir);
        float spec = pow(max(halfVec.y, 0.0), 54.0);
        float glint = step(0.95, cellHash) * step(0.05, spec) * (1.0 - foamMask);
        waterCol = mix(waterCol, uSunColor * 1.18, clamp(spec * 0.32 + glint * 0.72, 0.0, 1.0));

        // Distance-matched FogExp2 so ocean melts infinitely into horizon sky
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        vec3 finalCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(finalCol, 0.92);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: true,
    side: THREE.FrontSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = SEA_LEVEL;
  mesh.name = 'continent_water';
  mesh.renderOrder = 2;

  function syncAtmosphere(preset, windStrength) {
    mat.uniforms.uWindStrength.value = windStrength;
    mat.uniforms.uSunDir.value.copy(preset.sunDir);
    mat.uniforms.uSunColor.value.copy(preset.sunColor);
    mat.uniforms.uFogColor.value.copy(preset.fogColor);
    mat.uniforms.uFogDensity.value = preset.fogDensity;

    if (preset.id === 'night') {
      mat.uniforms.uShallowColor.value.set('#225c70');
      mat.uniforms.uMidColor.value.set('#143c5e');
      mat.uniforms.uDeepColor.value.set('#0b223d');
      mat.uniforms.uFoamColor.value.set('#a8cce0');
    } else if (preset.id === 'golden') {
      mat.uniforms.uShallowColor.value.set('#5ea89b');
      mat.uniforms.uMidColor.value.set('#37728c');
      mat.uniforms.uDeepColor.value.set('#22456e');
      mat.uniforms.uFoamColor.value.set('#fff1db');
    } else if (preset.id === 'morning') {
      mat.uniforms.uShallowColor.value.set('#52e0d4');
      mat.uniforms.uMidColor.value.set('#2da2cc');
      mat.uniforms.uDeepColor.value.set('#1c68a6');
      mat.uniforms.uFoamColor.value.set('#f4fcfd');
    } else {
      mat.uniforms.uShallowColor.value.set('#47dcd0');
      mat.uniforms.uMidColor.value.set('#289cc9');
      mat.uniforms.uDeepColor.value.set('#1964a2');
      mat.uniforms.uFoamColor.value.set('#eefafc');
    }
  }

  function update(elapsedTime, windStrength) {
    mat.uniforms.uTime.value = elapsedTime;
    mat.uniforms.uWindStrength.value = windStrength;
  }

  function dispose() {
    geo.dispose();
    mat.dispose();
    depthTex.dispose();
  }

  return {
    mesh,
    syncAtmosphere,
    update,
    dispose,
  };
}
