import * as THREE from 'three';
import { SEA_LEVEL, getTerrainHeight, getRiverInfo } from './terrain.js';
import { CITY_BRIDGE } from './settlements.js';
import { BRIDGE_LOCAL, getShipIslandSDF, worldToCityLocal } from './cityLayout.js';

const DEPTH_MAP_SPAN = 3200; // Covers [-1600, +1600]
const DEPTH_MAP_RES = 512;

/**
 * Bake a lightweight 512x512 analytical coastal DataTexture once per seed.
 * R = linear water depth mapped from [-4m .. +12m] -> [0 .. 255]
 * G = analytical river/pier/shoreline foam hint [0 .. 1]
 * B = analytical distance from island/land coastline mapped [0 .. 24m] -> [0 .. 255]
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

      // Analytical SDF distance to rotated Mondstadt ship island shore + smooth land distance fallback
      const { lx, lz } = worldToCityLocal(wx, wz);
      const islandSdf = getShipIslandSDF(lx, lz); // <0 land, >0 water

      let distFromCoast = Math.max(0, depth * 3.8);
      if (islandSdf > -6.0 && islandSdf < 26.0) {
        distFromCoast = Math.max(0, islandSdf);
      } else if (depth <= 0.0) {
        distFromCoast = 0.0;
      }

      // Riverbank foam & bridge-pier ripple hints computed analytically
      let foamHint = rInfo.frac < 1.28 && depth > -0.15
        ? Math.max(0, 1.0 - Math.max(0, rInfo.frac - 0.85) / 0.43) * 0.65
        : 0.0;

      // Analytical pier halo foam circling the 7 SE stone bridge piers in Cider Lake
      if (Math.abs(lx - BRIDGE_LOCAL.lx) < BRIDGE_LOCAL.width * 1.15 && depth > 0.0) {
        for (let p = 0; p < CITY_BRIDGE.piersWorld.length; p++) {
          const pw = CITY_BRIDGE.piersWorld[p];
          const pd = Math.hypot(wx - pw.x, wz - pw.z);
          if (pd < 9.5) {
            foamHint = Math.max(foamHint, (1.0 - pd / 9.5) * 0.92);
          }
        }
      }

      // Analytical island shore SDF foam hint (smooth, zero triangle-intersection jitter!)
      if (islandSdf > -1.0 && islandSdf < 10.0) {
        const sBand = Math.exp(-Math.pow((islandSdf - 1.2) / 2.2, 2.0));
        foamHint = Math.max(foamHint, sBand * 0.9);
      }

      const idx = (iz * DEPTH_MAP_RES + ix) * 4;
      data[idx] = Math.round(dNorm * 255);
      data[idx + 1] = Math.round(Math.max(0, Math.min(1, foamHint)) * 255);
      data[idx + 2] = Math.round(Math.max(0, Math.min(1, distFromCoast / 24.0)) * 255);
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
 * Create the Ghibli pixel-art water plane (Ocean, Cider Lake, Rivers & Wetland Pond).
 * Improvements in Master Patch:
 * - Vertex waveHeight fades cleanly to ZERO near coastlines via smoothstep(0.0, 10.0, distFromCoast)
 * - Analytical SDF turquoise shallow ring + slender organic white foam (zero mesh-intersection teeth!)
 * - 3 non-harmonic multi-directional pixel ripple layers eliminating diagonal repetitive stripes!
 * - Smooth transition: bright turquoise shallows -> clear cerulean mid -> deep sapphire water
 */
export function createWaterSystem(seed = 4207) {
  const depthTex = buildDepthDataTexture(seed);

  // Subdivided flat water sheet inside continent so vertex wave damping near shores works cleanly
  const geo = new THREE.PlaneGeometry(5600, 5600, 128, 128);
  geo.rotateX(-Math.PI / 2);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uDepthMap: { value: depthTex },
      uDepthSpan: { value: DEPTH_MAP_SPAN },
      uTime: { value: 0 },
      uWindStrength: { value: 1.0 },
      uSunDir: { value: new THREE.Vector3(0.48, 0.78, 0.38).normalize() },
      uSunColor: { value: new THREE.Color('#fff5db') },
      uShallowColor: { value: new THREE.Color('#47e0d6') },
      uMidColor: { value: new THREE.Color('#239bc8') },
      uDeepColor: { value: new THREE.Color('#145694') },
      uFoamColor: { value: new THREE.Color('#f0fbfd') },
      uFogColor: { value: new THREE.Color('#cde6f0') },
      uFogDensity: { value: 0.00060 },
    },
    vertexShader: /* glsl */ `
      uniform sampler2D uDepthMap;
      uniform float uDepthSpan;
      uniform float uTime;
      uniform float uWindStrength;

      varying vec3 vWorldPos;
      varying float vFogDepth;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec2 depthUv = (wp.xz + uDepthSpan * 0.5) / uDepthSpan;
        float outside = step(0.5, max(step(depthUv.x, 0.0), max(step(1.0, depthUv.x), max(step(depthUv.y, 0.0), step(1.0, depthUv.y)))));
        float distCoast = mix(texture2D(uDepthMap, clamp(depthUv, 0.0, 1.0)).b * 24.0, 24.0, outside);

        // Dampen vertex wave amplitude STRICTLY to zero touching any coast/cliff so water never cuts grass!
        float coastMask = smoothstep(0.0, 10.0, distCoast);
        float waveHeight = (
          sin(wp.x * 0.041 + uTime * 1.15) * 0.065 +
          cos(wp.z * 0.037 - uTime * 0.92 + wp.x * 0.017) * 0.055 +
          sin((wp.x * 0.023 - wp.z * 0.029) + uTime * 0.68) * 0.04
        ) * coastMask * (0.45 + 0.55 * uWindStrength);

        wp.y += waveHeight;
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
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.57);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec2 depthUv = (vWorldPos.xz + uDepthSpan * 0.5) / uDepthSpan;
        vec3 mapData = texture2D(uDepthMap, clamp(depthUv, 0.0, 1.0)).rgb;

        float outsideMap = step(0.5, max(step(depthUv.x, 0.0), max(step(1.0, depthUv.x), max(step(depthUv.y, 0.0), step(1.0, depthUv.y)))));
        float depth = mix(mapData.r * 16.0 - 4.0, 12.0, outsideMap);
        float foamHint = mix(mapData.g, 0.0, outsideMap);
        float distCoast = mix(mapData.b * 24.0, 24.0, outsideMap);

        // Clean margin clip so land edges never fight the water sheet
        if (depth < -0.10) discard;

        // Soft analytical turquoise shallows -> cerulean mid -> sapphire deep water
        float shallowBand = smoothstep(0.4, 3.8, depth + (1.0 - smoothstep(0.0, 14.0, distCoast)) * -1.4);
        float deepBand = smoothstep(3.0, 9.2, depth);
        vec3 waterCol = mix(uShallowColor, uMidColor, shallowBand);
        waterCol = mix(waterCol, uDeepColor, deepBand);

        // 3 Non-harmonic multi-directional pixel ripple layers (ZERO diagonal stripes!)
        float spd = 0.55 + uWindStrength * 0.45;
        vec2 pPix = floor(vWorldPos.xz * 1.15) / 1.15;
        float w1 = vnoise(pPix * vec2(0.11, 0.14) + vec2(uTime * 0.21 * spd, uTime * 0.09 * spd));
        float w2 = vnoise(pPix * vec2(0.19, 0.13) * mat2(0.8, -0.6, 0.6, 0.8) + vec2(-uTime * 0.16 * spd, uTime * 0.13 * spd));
        float w3 = vnoise(pPix * vec2(0.31, 0.27) * mat2(0.54, 0.84, -0.84, 0.54) + vec2(uTime * 0.12 * spd, -uTime * 0.18 * spd));
        float ripple = w1 * 0.46 + w2 * 0.34 + w3 * 0.20;

        // Subtle calm contrast highlights/troughs fading in far distance to kill moiré
        float rippleFade = 1.0 - smoothstep(260.0, 1100.0, vFogDepth);
        float lightCrest = smoothstep(0.64, 0.78, ripple) * rippleFade;
        float softTrough = smoothstep(0.34, 0.22, ripple) * rippleFade;
        waterCol += vec3(0.055, 0.092, 0.105) * lightCrest;
        waterCol -= vec3(0.022, 0.032, 0.044) * softTrough;

        // Analytical SDF slender white shoreline foam with organic low-frequency edge wobble
        float edgeWobble = (vnoise(vWorldPos.xz * 0.16 + vec2(uTime * 0.28, -uTime * 0.22)) - 0.5) * 1.15;
        float breath = sin(uTime * 1.45 + vWorldPos.x * 0.045 + vWorldPos.z * 0.038) * 0.35;
        float sdfBand = distCoast + edgeWobble * 0.65 + breath;

        // Inner slender foam kissing land/island shore
        float innerFoam = (1.0 - smoothstep(0.35, 1.85, sdfBand)) * smoothstep(-0.08, 0.25, depth);
        // Secondary broken outer ripple line along island & beach shallows
        float outerRipple = (1.0 - smoothstep(0.0, 0.9, abs(sdfBand - 4.1))) * smoothstep(0.46, 0.72, w2) * 0.55;
        // Analytical hint foam around bridge piers and riverbanks
        float hintFoam = smoothstep(0.28, 0.76, foamHint * (0.65 + 0.55 * w3)) * smoothstep(0.0, 0.35, depth);

        float foamMask = clamp(max(innerFoam * 0.88, max(outerRipple, hintFoam * 0.78)), 0.0, 1.0);
        // Bright subtle turquoise ring just outside foam
        float shoreGlow = (1.0 - smoothstep(0.0, 6.5, distCoast)) * 0.18;
        waterCol = mix(waterCol, uShallowColor * 1.08, shoreGlow);
        waterCol = mix(waterCol, uFoamColor, foamMask * 0.82);

        // Soft pixel sun-glint flecks (no harsh banding)
        float glintNoise = hash21(floor(vWorldPos.xz * 0.85) + floor(uTime * 2.2) * 0.19);
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 halfVec = normalize(normalize(uSunDir) + viewDir);
        float spec = pow(max(halfVec.y, 0.0), 62.0);
        float glint = step(0.96, glintNoise) * step(0.06, spec) * (1.0 - foamMask) * rippleFade;
        waterCol = mix(waterCol, uSunColor * 1.15, clamp(spec * 0.28 + glint * 0.65, 0.0, 1.0));

        // Seamless distance fog into sky horizon
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        vec3 finalCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

        // Soft shore edge alpha feather so wet sand transition stays seamless
        float alpha = mix(0.68, 0.94, smoothstep(-0.08, 1.25, depth));
        gl_FragColor = vec4(finalCol, alpha);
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
      mat.uniforms.uShallowColor.value.set('#63aea1');
      mat.uniforms.uMidColor.value.set('#37728c');
      mat.uniforms.uDeepColor.value.set('#21446c');
      mat.uniforms.uFoamColor.value.set('#fff1db');
    } else if (preset.id === 'morning') {
      mat.uniforms.uShallowColor.value.set('#55e2d6');
      mat.uniforms.uMidColor.value.set('#2ca1cb');
      mat.uniforms.uDeepColor.value.set('#1a66a4');
      mat.uniforms.uFoamColor.value.set('#f4fcfd');
    } else {
      mat.uniforms.uShallowColor.value.set('#47e0d6');
      mat.uniforms.uMidColor.value.set('#239bc8');
      mat.uniforms.uDeepColor.value.set('#145694');
      mat.uniforms.uFoamColor.value.set('#f0fbfd');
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
