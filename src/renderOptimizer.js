import * as THREE from 'three';
import { applyStylizedShader, GLOBAL_SHADER_UNIFORMS } from './shaders.js';

/**
 * Lightweight 3-Ring Active-Zone Culling & HD-2D Tilt-Shift / Depth-of-Field Optimizer.
 * - Zero BokehPass / zero UnrealBloomPass / zero heavy multi-pass EffectComposer!
 * - Only 3 minimal GPU passes when blur > 0 or piggyback bloom is active:
 *     Pass A: Main scene -> sceneRT (with DepthTexture, strictly linear)
 *     Pass B: 0.25x resolution 2-pass separable Gaussian blur (blurRT_A <-> blurRT_B)
 *             Alpha channel piggybacks soft bright-pass bloom: max(lum - 0.88, 0.0) * 0.65
 *     Pass C: Fullscreen hybrid Depth-of-Field + Tilt-Shift + soft bloom composite -> screen (single sRGB convert)
 * - Routes ALL standard/lambert/basic GPU cull hooks through `applyStylizedShader` (single onBeforeCompile!).
 */

export const BLUR_PRESETS = {
  off: { id: 'off', label: 'Tắt mờ', blurStrength: 0.0 },
  light: { id: 'light', label: 'HD-2D Nhẹ', blurStrength: 0.42 },
  strong: { id: 'strong', label: 'HD-2D Mạnh', blurStrength: 0.85 },
};

const MACRO_KEEP_REGEX = /terrain|continent_water|water|wall|cathedral|windmill|hq|giant_banyan|banyan_canopy|bridge|sky|cloud|sun|light_shaft|ao_disc|pollen/i;
const SKIP_STYLIZED_REGEX = /sky_dome|sky_hdri_dome|pixel_clouds|floating_pollen|floating_bokeh_orbs|light_shaft|ao_disc|contact_ao|spring|continent_water|near_grass_instanced|near_flower_instanced|river_lamppost_halos|river_lamppost_ground_glows|river_campfire_flames|river_campfire_embers|river_duckweed|river_swimming_fish|river_mossy_rocks|river_camp_tents|river_giant_mushrooms/i;
const GROUND_OR_ROOF_REGEX = /city_ground|ground|plaza|road|cobble|roof|wall|bridge|courtyard|terrace|fort|vineyard|lighthouse|pier|dock|banyan|cliff|rock/i;
const FLAG_WIND_REGEX = /banner|flag|pennant|ribbon|sail|curtain/i;
const NEAR_ONLY_REGEX = /grass|flower|reed|bush|petal|micro|lamp|lantern|crate|barrel|bench|banner|flag|stall|smoke|flame|fire|apple|orange|pear|coconut|banana_bunch|willow_curtain|wisteria_ribbon|bamboo_leaves|group_c/i;
const MID_ONLY_REGEX = /boat|camp|ruin|prop|rock|log|shadow|fern|foliage|canopy|frond|leaves|fruit/i;

function detectLowEndGpu(renderer) {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const str = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
    return /SwiftShader|llvmpipe|softpipe|Intel|UHD|Iris|HD Graphics|Mesa|Apple GPU|Basic Render/i.test(str);
  } catch {
    return true;
  }
}

function getPreferredRenderTargetType(renderer) {
  try {
    const gl = renderer.getContext();
    if (renderer.capabilities?.isWebGL2 && gl.getExtension('EXT_color_buffer_float')) {
      return THREE.HalfFloatType;
    }
    if (gl.getExtension('EXT_color_buffer_half_float')) {
      return THREE.HalfFloatType;
    }
  } catch {
    // Fall back safely to UnsignedByteType on constrained WebGL contexts
  }
  return THREE.UnsignedByteType;
}

export function createRenderOptimizer(renderer, scene, camera, initialOptions = {}) {
  const isIntegrated = detectLowEndGpu(renderer);
  const blurScale = 0.25; // Exact 0.25x viewport -> 16x fewer blur pixels than full-res!

  // Active-zone ring radii (updated dynamically by camera presets or UI sliders)
  const state = {
    nearRadius: initialOptions.nearRadius ?? 260,
    midRadius: initialOptions.midRadius ?? 520,
    farCullRadius: initialOptions.farCullRadius ?? 1200,
    blurStrength: initialOptions.blurStrength ?? 0.30,
    blurPresetId: initialOptions.blurPresetId ?? 'light',
    activeCameraPreset: initialOptions.activeCameraPreset ?? 'city_overview',
    highQuality: Boolean(initialOptions.highQuality),
    mapOpen: false,
    internalScale: 1.0,
    emaFps: 60,
    bloomThreshold: 0.90,
    bloomStrength: 0.24,
    pixelRatioCap: initialOptions.pixelRatioCap ?? 1.25,
  };

  let preMapBlurStrength = state.blurStrength;
  let preMapFarCull = state.farCullRadius;

  // Shared GPU uniform objects referenced by instanced meshes, terrain, and water
  const sharedUniforms = {
    uFocusCenter: { value: new THREE.Vector3(0, 0, 0) },
    uNearCullDist: { value: state.nearRadius },
    uMidCullDist: { value: state.midRadius },
    uFarCullDist: { value: state.farCullRadius },
    uFadeBand: { value: 18.0 },
    uDetailRadius: { value: state.midRadius },
  };

  const viewportW = { val: 1 };
  const viewportH = { val: 1 };
  const rtType = getPreferredRenderTargetType(renderer);

  // --- Post-process RenderTargets (Pass A: sceneRT+DepthTexture, Pass B: blurRT_A/B at 0.30x) ---
  let sceneRT = null;
  let blurRT_A = null;
  let blurRT_B = null;
  let depthTex = null;

  function allocateRenderTargets(w, h) {
    if (sceneRT) sceneRT.dispose();
    if (blurRT_A) blurRT_A.dispose();
    if (blurRT_B) blurRT_B.dispose();
    if (depthTex) depthTex.dispose();

    const fullW = Math.max(64, Math.floor(w * state.internalScale));
    const fullH = Math.max(64, Math.floor(h * state.internalScale));
    const blurW = Math.max(32, Math.floor(fullW * blurScale));
    const blurH = Math.max(32, Math.floor(fullH * blurScale));

    depthTex = new THREE.DepthTexture(fullW, fullH);
    depthTex.type = THREE.UnsignedIntType;
    depthTex.minFilter = THREE.NearestFilter;
    depthTex.magFilter = THREE.NearestFilter;

    sceneRT = new THREE.WebGLRenderTarget(fullW, fullH, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: rtType,
      depthBuffer: true,
      stencilBuffer: false,
      depthTexture: depthTex,
    });

    blurRT_A = new THREE.WebGLRenderTarget(blurW, blurH, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: rtType,
      depthBuffer: false,
      stencilBuffer: false,
    });

    blurRT_B = new THREE.WebGLRenderTarget(blurW, blurH, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: rtType,
      depthBuffer: false,
      stencilBuffer: false,
    });
  }

  // Fullscreen triangle-pair quad scene (reused across blur & composite passes)
  const fsScene = new THREE.Scene();
  const fsCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const fsQuadGeo = new THREE.PlaneGeometry(2, 2);

  // Separable 5-tap Gaussian Blur Shader with piggybacked bright-pass bloom in alpha channel!
  const blurMat = new THREE.ShaderMaterial({
    uniforms: {
      tInput: { value: null },
      uTexelStep: { value: new THREE.Vector2(1 / 256, 0) },
      uExtractBloom: { value: 0.0 },
      uBloomThreshold: { value: 0.90 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tInput;
      uniform vec2 uTexelStep;
      uniform float uExtractBloom;
      uniform float uBloomThreshold;
      varying vec2 vUv;

      vec4 sampleWithBloom(vec2 uv) {
        vec4 s = texture2D(tInput, uv);
        if (uExtractBloom > 0.5) {
          float lum = dot(s.rgb, vec3(0.2126, 0.7152, 0.0722));
          float bloomMask = clamp(max(lum - uBloomThreshold, 0.0) * 0.62, 0.0, 1.0);
          return vec4(s.rgb, bloomMask);
        }
        return s;
      }

      void main() {
        vec4 sum = sampleWithBloom(vUv) * 0.227027;
        sum += sampleWithBloom(vUv + uTexelStep * 1.384615) * 0.316216;
        sum += sampleWithBloom(vUv - uTexelStep * 1.384615) * 0.316216;
        sum += sampleWithBloom(vUv + uTexelStep * 3.230769) * 0.070270;
        sum += sampleWithBloom(vUv - uTexelStep * 3.230769) * 0.070270;
        gl_FragColor = sum;
      }
    `,
    depthTest: false,
    depthWrite: false,
  });

  // Final Hybrid HD-2D Tilt-Shift + Depth-of-Field + Piggyback Soft Bloom Composite Shader
  const compositeMat = new THREE.ShaderMaterial({
    uniforms: {
      tSharp: { value: null },
      tBlur: { value: null },
      tDepth: { value: null },
      uCameraNear: { value: camera.near },
      uCameraFar: { value: camera.far },
      uFocusDepth: { value: 180.0 },
      uFocusHalfBand: { value: 55.0 },
      uBlurFalloff: { value: 140.0 },
      uBlurStrength: { value: state.blurStrength },
      uBloomStrength: { value: 0.26 },
      uHorizonTint: { value: new THREE.Color('#f2dac2') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tSharp;
      uniform sampler2D tBlur;
      uniform sampler2D tDepth;
      uniform float uCameraNear;
      uniform float uCameraFar;
      uniform float uFocusDepth;
      uniform float uFocusHalfBand;
      uniform float uBlurFalloff;
      uniform float uBlurStrength;
      uniform float uBloomStrength;
      uniform vec3 uHorizonTint;
      varying vec2 vUv;

      float linearizeDepth(float d) {
        float zNdc = d * 2.0 - 1.0;
        return (2.0 * uCameraNear * uCameraFar) / max(0.0001, uCameraFar + uCameraNear - zNdc * (uCameraFar - uCameraNear));
      }

      // Fast ACES Filmic tone mapping approximation + subtle HD-2D morning split-tone grading
      vec3 applyFilmicGrade(vec3 c) {
        c = max(c, vec3(0.0));
        // Subtle cool slate shadow lift (~0.015) + warm champagne highlight gain (> 0.65)
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        float shadowW = 1.0 - smoothstep(0.04, 0.34, l);
        float hiW = smoothstep(0.65, 1.25, l);
        c += vec3(0.006, 0.012, 0.018) * shadowW;
        c *= mix(vec3(1.0), vec3(1.05, 1.01, 0.95), hiW * 0.55);

        // ACESFilmic curve (Narkowicz 2015)
        vec3 mapped = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
        mapped = clamp(mapped, 0.0, 1.0);

        // Gentle saturation lift (1.06) to preserve lush morning greens & peach horizon
        float ml = dot(mapped, vec3(0.2126, 0.7152, 0.0722));
        return clamp(mix(vec3(ml), mapped, 1.06), 0.0, 1.0);
      }

      void main() {
        vec4 sharpSample = texture2D(tSharp, vUv);
        vec3 sharpCol = sharpSample.rgb;
        vec4 blurSample = texture2D(tBlur, vUv);
        vec3 blurCol = blurSample.rgb;

        // Soft Ghibli bloom piggybacked in 0.25x blurRT alpha channel (threshold 0.85, mix <= 0.30)
        vec3 bloomAdd = blurCol * min(blurSample.a * 1.45, 1.0) * clamp(uBloomStrength, 0.0, 0.30);

        if (uBlurStrength <= 0.005) {
          gl_FragColor = vec4(applyFilmicGrade(sharpCol + bloomAdd), 1.0);
          #include <colorspace_fragment>
          return;
        }

        float rawD = texture2D(tDepth, vUv).r;
        float linearZ = linearizeDepth(rawD);

        // 1. True Depth-of-Field blur mask around uFocusDepth
        float depthBlur = smoothstep(uFocusHalfBand, uFocusHalfBand + max(18.0, uBlurFalloff), abs(linearZ - uFocusDepth));

        // 2. Vertical Tilt-Shift mask (center band 0.28..0.68 stays razor sharp = 0.0!)
        float nearTilt = smoothstep(0.22, 0.0, vUv.y) * 0.72;
        float farTilt  = smoothstep(0.72, 1.0, vUv.y) * 0.85;
        float tiltMask = max(nearTilt, farTilt);

        // Keep center band crisp unless deeply out of focal plane
        float centerProtect = smoothstep(0.22, 0.28, vUv.y) * (1.0 - smoothstep(0.68, 0.74, vUv.y));
        float combinedMask = max(tiltMask, depthBlur * mix(1.0, 0.55, centerProtect));
        float blurMask = clamp(combinedMask * uBlurStrength, 0.0, 1.0);

        float luma = dot(blurCol, vec3(0.2126, 0.7152, 0.0722));
        // Gentle bokeh lift (+0.04 on bright blurred highlights)
        vec3 bokehCol = blurCol + vec3(0.04) * smoothstep(0.45, 0.95, luma) * blurMask;
        // Soft warm atmospheric veil on far blurred skyline
        float farVeil = smoothstep(uFocusDepth + uFocusHalfBand, uFocusDepth + uFocusHalfBand + uBlurFalloff * 2.2, linearZ);
        bokehCol = mix(bokehCol, uHorizonTint, farVeil * 0.14 * blurMask);

        vec3 outCol = applyFilmicGrade(mix(sharpCol, bokehCol, blurMask) + bloomAdd);
        gl_FragColor = vec4(outCol, 1.0);
        #include <colorspace_fragment>
      }
    `,
    depthTest: false,
    depthWrite: false,
  });

  const fsQuad = new THREE.Mesh(fsQuadGeo, blurMat);
  fsScene.add(fsQuad);

  // Tracked scene registries
  const customShaderCullMaterials = new Set();
  const terrainDetailMaterials = new Set();
  const waterDetailMaterials = new Set();
  const cullableGroups = [];
  const detailGroups = [];
  const gpuClippedMeshes = new Set();
  const tmpSphere = new THREE.Sphere();
  const tmpBox = new THREE.Box3();
  const lastThrottleFocus = new THREE.Vector3(99999, 0, 99999);
  const lastThrottleCam = new THREE.Vector3(99999, 0, 99999);
  let lastThrottleTime = -99;
  let lastScaleAdjustTime = 0;

  let lastDrawCallsActive = 0;
  let lastDrawCallsBeforeCull = 0;
  let lastTrianglesActive = 0;
  let registeredOnce = false;
  let scaleLocked = false;
  let lastSyncNear = -1;
  let lastSyncMid = -1;
  let lastSyncFar = -1;
  const lastSyncFocus = new THREE.Vector3(99999, 0, 99999);

  function syncSharedUniforms(force = false) {
    const focusMovedSq = lastSyncFocus.distanceToSquared(sharedUniforms.uFocusCenter.value);
    const radiiChanged = lastSyncNear !== state.nearRadius || lastSyncMid !== state.midRadius || lastSyncFar !== state.farCullRadius;
    if (!force && !radiiChanged && focusMovedSq < 0.04) return;
    lastSyncFocus.copy(sharedUniforms.uFocusCenter.value);
    lastSyncNear = state.nearRadius;
    lastSyncMid = state.midRadius;
    lastSyncFar = state.farCullRadius;

    sharedUniforms.uNearCullDist.value = state.nearRadius;
    sharedUniforms.uMidCullDist.value = state.midRadius;
    sharedUniforms.uFarCullDist.value = state.farCullRadius;
    sharedUniforms.uDetailRadius.value = state.midRadius;
    sharedUniforms.uFadeBand.value = Math.max(16.0, state.nearRadius * 0.25);

    // Keep centralized shaders.js hub in lockstep (1 update/frame for ALL patched materials!)
    GLOBAL_SHADER_UNIFORMS.uFocusCenter.value.copy(sharedUniforms.uFocusCenter.value);
    GLOBAL_SHADER_UNIFORMS.uNearCullDist.value = state.nearRadius;
    GLOBAL_SHADER_UNIFORMS.uMidRadius.value = state.midRadius;
    GLOBAL_SHADER_UNIFORMS.uFarCullRadius.value = state.farCullRadius;
    GLOBAL_SHADER_UNIFORMS.uFadeBand.value = sharedUniforms.uFadeBand.value;

    for (const item of customShaderCullMaterials) {
      const m = item.mat;
      const dist = item.tier === 'near'
        ? state.nearRadius
        : item.tier === 'mid'
          ? state.midRadius
          : state.farCullRadius;
      if (m.uniforms?.uFocusCenter) m.uniforms.uFocusCenter.value.copy(sharedUniforms.uFocusCenter.value);
      if (m.uniforms?.uCullDist) m.uniforms.uCullDist.value = dist;
      if (m.uniforms?.uFadeBand) m.uniforms.uFadeBand.value = sharedUniforms.uFadeBand.value;
    }

    for (const m of terrainDetailMaterials) {
      const u = m.userData?.optUniforms;
      if (u) {
        u.uFocusCenter.value.copy(sharedUniforms.uFocusCenter.value);
        u.uDetailRadius.value = state.midRadius;
      }
    }

    for (const m of waterDetailMaterials) {
      if (m.uniforms?.uFocusCenter) m.uniforms.uFocusCenter.value.copy(sharedUniforms.uFocusCenter.value);
      if (m.uniforms?.uDetailRadius) m.uniforms.uDetailRadius.value = state.midRadius;
    }
  }

  function scanAndAttachHooks() {
    gpuClippedMeshes.clear();
    customShaderCullMaterials.clear();
    terrainDetailMaterials.clear();
    waterDetailMaterials.clear();
    cullableGroups.length = 0;

    scene.traverse((obj) => {
      if (!obj) return;
      const name = String(obj.name || '');

      // Track terrain & water fast-path uniforms
      if (obj.isMesh && obj.material) {
        if (obj.material.userData?.optUniforms) {
          terrainDetailMaterials.add(obj.material);
        }
        if (obj.material.uniforms?.uDepthMap && obj.material.uniforms?.uDetailRadius) {
          waterDetailMaterials.add(obj.material);
        }
      }

      // 1. Unified single-onBeforeCompile patch for InstancedMesh & regular Mesh (NEVER overwrites uCullDist!)
      if (obj.isMesh && obj.material && !Array.isArray(obj.material)) {
        const mat = obj.material;
        const isTerrain = Boolean(mat.userData?.optUniforms);
        const isSkip = SKIP_STYLIZED_REGEX.test(name);
        const isMacro = MACRO_KEEP_REGEX.test(name);
        const isFlag = FLAG_WIND_REGEX.test(name);
        const isLeaf = /leaf|foliage|canopy|banyan_canopy|frond|bush/i.test(name);
        const isGroundOrRoof = isTerrain || GROUND_OR_ROOF_REGEX.test(name);

        if (isTerrain && !mat.userData?._styInstalled) {
          applyStylizedShader(mat, {
            stylizedLight: true,
            cloudShadow: true,
            heightFog: true,
            cacheTag: 'terrain',
          });
        } else if (obj.isInstancedMesh && !isMacro) {
          const tier = NEAR_ONLY_REGEX.test(name)
            ? 'near'
            : MID_ONLY_REGEX.test(name)
              ? 'mid'
              : 'far';
          if (mat.uniforms && Object.prototype.hasOwnProperty.call(mat.uniforms, 'uCullDist')) {
            customShaderCullMaterials.add({ mat, tier });
            gpuClippedMeshes.add(obj);
          } else if (!mat.isShaderMaterial && !mat.isRawShaderMaterial) {
            applyStylizedShader(mat, {
              cullTier: tier,
              stylizedLight: !isSkip,
              cloudShadow: isGroundOrRoof && !isSkip,
              subsurface: isLeaf && !isSkip,
              heightFog: !isSkip,
              wind: isFlag ? { amp: 0.16, freq: 2.3, worldScale: 0.13, mode: 'flag' } : undefined,
            });
            gpuClippedMeshes.add(obj);
          }
        } else if (!isSkip && !mat.isShaderMaterial && !mat.isRawShaderMaterial && !mat.userData?._styInstalled) {
          applyStylizedShader(mat, {
            stylizedLight: true,
            cloudShadow: isGroundOrRoof,
            subsurface: isLeaf,
            heightFog: true,
            wind: isFlag ? { amp: 0.16, freq: 2.3, worldScale: 0.13, mode: 'flag' } : undefined,
          });
        }
      }

      // 2. Non-instanced loose prop groups/meshes: throttled frustum + distance visibility
      if (obj.isMesh && !obj.isInstancedMesh && obj.geometry) {
        obj.frustumCulled = true;
        if (!obj.geometry.boundingSphere) {
          obj.geometry.computeBoundingSphere();
        }
        if (NEAR_ONLY_REGEX.test(name) && !MACRO_KEEP_REGEX.test(name)) {
          tmpBox.setFromObject(obj);
          if (!tmpBox.isEmpty()) {
            tmpBox.getBoundingSphere(tmpSphere);
            cullableGroups.push({
              obj,
              cx: tmpSphere.center.x,
              cz: tmpSphere.center.z,
              r: tmpSphere.radius,
              tier: 'near',
            });
          }
        }
      }
      if (obj.isGroup && name && /microGroup|micro|prop|camp/i.test(name) && !MACRO_KEEP_REGEX.test(name)) {
        tmpBox.setFromObject(obj);
        if (!tmpBox.isEmpty()) {
          tmpBox.getBoundingSphere(tmpSphere);
          cullableGroups.push({
            obj,
            cx: tmpSphere.center.x,
            cz: tmpSphere.center.z,
            r: tmpSphere.radius,
            tier: 'near',
          });
        }
      }
    });

    registeredOnce = true;
    syncSharedUniforms();
  }

  function registerDetailGroup(group, hideDist = 240) {
    if (!group) return;
    group.updateWorldMatrix(true, true);
    let sph = group.userData?._worldSphere || null;
    if (!sph) {
      tmpBox.setFromObject(group);
      if (!tmpBox.isEmpty()) {
        sph = new THREE.Sphere();
        tmpBox.getBoundingSphere(sph);
      }
    }
    detailGroups.push({
      group,
      cx: sph ? sph.center.x : 0,
      cy: sph ? sph.center.y : 0,
      cz: sph ? sph.center.z : 0,
      r: sph ? sph.radius : 0,
      hideDist: Number(hideDist) || 240,
    });
  }

  function clearDetailGroups() {
    detailGroups.length = 0;
  }

  function updateVisibilityThrottled(focusPos, elapsedTime, camPos = null) {
    const movedFocus = Math.hypot(focusPos.x - lastThrottleFocus.x, focusPos.z - lastThrottleFocus.z);
    const movedCam = camPos ? camPos.distanceTo(lastThrottleCam) : 0;
    if (elapsedTime - lastThrottleTime < 0.18 && movedFocus < 4.0 && movedCam < 4.0) return;

    lastThrottleTime = elapsedTime;
    lastThrottleFocus.copy(focusPos);
    if (camPos) lastThrottleCam.copy(camPos);

    for (let i = 0; i < cullableGroups.length; i++) {
      const g = cullableGroups[i];
      const d = Math.hypot(g.cx - focusPos.x, g.cz - focusPos.z) - g.r;
      const maxD = g.tier === 'near' ? state.nearRadius + 24 : state.midRadius + 30;
      g.obj.visible = d <= maxD;
    }

    // Batched city/exterior detail bucket Far-LOD (hides tiny trim/shutters/props past hideDist!)
    if (camPos && detailGroups.length > 0) {
      for (let i = 0; i < detailGroups.length; i++) {
        const dg = detailGroups[i];
        const dist = Math.hypot(camPos.x - dg.cx, camPos.z - dg.cz);
        dg.group.visible = dist <= dg.hideDist + dg.r * 0.35;
      }
    }
  }

  function updateAdaptiveScale(fpsNow, elapsedTime, baseWidth, baseHeight) {
    state.emaFps = state.emaFps * (29 / 30) + Math.min(120, Math.max(1, fpsNow)) * (1 / 30);
    // Lock render-target allocations during gameplay movement to prevent GPU realloc stalls
    if (scaleLocked || elapsedTime - lastScaleAdjustTime < 4.0) return;

    let targetScale = state.internalScale;
    if (state.emaFps < 38 && targetScale > 0.75) {
      targetScale = targetScale > 0.88 ? 0.85 : 0.75;
    } else if (state.emaFps > 57 && targetScale < 1.0) {
      targetScale = targetScale < 0.84 ? 0.85 : 1.0;
    }

    if (Math.abs(targetScale - state.internalScale) > 0.01) {
      state.internalScale = targetScale;
      lastScaleAdjustTime = elapsedTime;
      allocateRenderTargets(baseWidth, baseHeight);
    }
  }

  function getMaxPixelRatio(retroPixel = false) {
    if (retroPixel) return 0.5;
    const cap = Math.min(1.25, Math.max(0.5, state.pixelRatioCap || 1.25));
    if (state.highQuality) return Math.min(window.devicePixelRatio || 1, cap);
    return isIntegrated ? 1.0 : Math.min(window.devicePixelRatio || 1, cap);
  }

  function onResize(width, height, retroPixel = false) {
    viewportW.val = Math.max(1, width);
    viewportH.val = Math.max(1, height);
    renderer.setPixelRatio(getMaxPixelRatio(retroPixel));
    renderer.setSize(viewportW.val, viewportH.val, false);
    allocateRenderTargets(viewportW.val, viewportH.val);
  }

  function applyConfig(partial = {}) {
    if (partial.nearRadius !== undefined) state.nearRadius = Number(partial.nearRadius);
    if (partial.midRadius !== undefined) state.midRadius = Math.max(state.nearRadius + 40, Number(partial.midRadius));
    if (partial.farCullRadius !== undefined) state.farCullRadius = Math.max(state.midRadius + 40, Number(partial.farCullRadius));
    if (partial.blurStrength !== undefined) state.blurStrength = Math.max(0, Math.min(1, Number(partial.blurStrength)));
    if (partial.blurPresetId !== undefined) state.blurPresetId = String(partial.blurPresetId);
    if (partial.activeCameraPreset !== undefined) state.activeCameraPreset = String(partial.activeCameraPreset);
    if (partial.highQuality !== undefined) state.highQuality = Boolean(partial.highQuality);
    if (partial.pixelRatioCap !== undefined) state.pixelRatioCap = Math.min(1.25, Math.max(0.5, Number(partial.pixelRatioCap)));
    syncSharedUniforms();
  }

  function setMapOpen(open) {
    const next = Boolean(open);
    if (state.mapOpen === next) return;
    state.mapOpen = next;
    if (next) {
      preMapBlurStrength = state.blurStrength;
      preMapFarCull = state.farCullRadius;
      applyConfig({ blurStrength: 0.0, farCullRadius: 1400, activeCameraPreset: 'world_map_open' });
    } else {
      applyConfig({ blurStrength: preMapBlurStrength, farCullRadius: preMapFarCull });
    }
  }

  function setBlurPreset(presetId) {
    const p = BLUR_PRESETS[presetId] || BLUR_PRESETS.light;
    applyConfig({ blurPresetId: p.id, blurStrength: p.blurStrength });
  }

  /**
   * Capture baseline un-culled draw call count once (for honest before vs after audit).
   */
  function captureBaselineBeforeCull() {
    const prevNear = sharedUniforms.uNearCullDist.value;
    const prevMid = sharedUniforms.uMidCullDist.value;
    const prevFar = sharedUniforms.uFarCullDist.value;
    const prevVis = cullableGroups.map((g) => g.obj.visible);

    sharedUniforms.uNearCullDist.value = 99999;
    sharedUniforms.uMidCullDist.value = 99999;
    sharedUniforms.uFarCullDist.value = 99999;
    GLOBAL_SHADER_UNIFORMS.uNearCullDist.value = 99999;
    GLOBAL_SHADER_UNIFORMS.uMidRadius.value = 99999;
    GLOBAL_SHADER_UNIFORMS.uFarCullRadius.value = 99999;
    for (const g of cullableGroups) g.obj.visible = true;

    const prevAuto = renderer.info.autoReset;
    renderer.info.autoReset = false;
    renderer.info.reset();
    renderer.setRenderTarget(sceneRT);
    renderer.render(scene, camera);
    lastDrawCallsBeforeCull = renderer.info.render.calls;
    renderer.setRenderTarget(null);
    renderer.info.autoReset = prevAuto;

    sharedUniforms.uNearCullDist.value = prevNear;
    sharedUniforms.uMidCullDist.value = prevMid;
    sharedUniforms.uFarCullDist.value = prevFar;
    GLOBAL_SHADER_UNIFORMS.uNearCullDist.value = prevNear;
    GLOBAL_SHADER_UNIFORMS.uMidRadius.value = prevMid;
    GLOBAL_SHADER_UNIFORMS.uFarCullRadius.value = prevFar;
    for (let i = 0; i < cullableGroups.length; i++) cullableGroups[i].obj.visible = prevVis[i];
  }

  /**
   * Main render entry: executes 3-ring active culling + 3-pass HD-2D Tilt-Shift/DoF + piggyback 0.25x bloom.
   */
  function renderFrame(focusWorldPos, elapsedTime, fpsNow, fogColor = null) {
    if (!sceneRT || !blurRT_A || !blurRT_B) {
      allocateRenderTargets(viewportW.val, viewportH.val);
    }

    sharedUniforms.uFocusCenter.value.copy(focusWorldPos);
    if (!registeredOnce) {
      scanAndAttachHooks();
    } else {
      syncSharedUniforms();
    }

    updateVisibilityThrottled(focusWorldPos, elapsedTime, camera.position);
    updateAdaptiveScale(fpsNow, elapsedTime, viewportW.val, viewportH.val);

    // Measure main scene pass accurately (reset ONCE right before sceneRT — zero double-counting!)
    const prevAuto = renderer.info.autoReset;
    renderer.info.autoReset = false;
    renderer.info.reset();

    const bloomActive = GLOBAL_SHADER_UNIFORMS.uStylizedEnabled.value > 0.5 && !state.mapOpen;
    if ((state.blurStrength <= 0.005 && !bloomActive) || state.mapOpen) {
      // Zero blur overhead fast-path!
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      lastDrawCallsActive = renderer.info.render.calls;
      lastTrianglesActive = renderer.info.render.triangles;
      renderer.info.autoReset = prevAuto;
      return;
    }

    // Pass A: Render scene into linear sceneRT + DepthTexture
    renderer.setRenderTarget(sceneRT);
    renderer.render(scene, camera);
    lastDrawCallsActive = renderer.info.render.calls;
    lastTrianglesActive = renderer.info.render.triangles;

    // Pass B: 0.25x resolution 2-pass separable Gaussian blur (alpha piggybacks bright-pass bloom!)
    fsQuad.material = blurMat;
    blurMat.uniforms.tInput.value = sceneRT.texture;
    blurMat.uniforms.uExtractBloom.value = 1.0;
    blurMat.uniforms.uBloomThreshold.value = state.bloomThreshold;
    blurMat.uniforms.uTexelStep.value.set(1.0 / blurRT_A.width, 0.0);
    renderer.setRenderTarget(blurRT_A);
    renderer.render(fsScene, fsCamera);

    blurMat.uniforms.tInput.value = blurRT_A.texture;
    blurMat.uniforms.uExtractBloom.value = 0.0;
    blurMat.uniforms.uTexelStep.value.set(0.0, 1.0 / blurRT_B.height);
    renderer.setRenderTarget(blurRT_B);
    renderer.render(fsScene, fsCamera);

    // Pass C: Fullscreen hybrid Depth-of-Field + Tilt-Shift + soft bloom composite -> screen (single sRGB!)
    const focusDepth = Math.max(4.0, camera.position.distanceTo(focusWorldPos));
    fsQuad.material = compositeMat;
    compositeMat.uniforms.tSharp.value = sceneRT.texture;
    compositeMat.uniforms.tBlur.value = blurRT_B.texture;
    compositeMat.uniforms.tDepth.value = depthTex;
    compositeMat.uniforms.uCameraNear.value = camera.near;
    compositeMat.uniforms.uCameraFar.value = camera.far;
    compositeMat.uniforms.uFocusDepth.value = focusDepth;
    compositeMat.uniforms.uFocusHalfBand.value = Math.max(18.0, state.nearRadius * 0.65);
    compositeMat.uniforms.uBlurFalloff.value = Math.max(60.0, state.midRadius * 0.55);
    compositeMat.uniforms.uBlurStrength.value = state.blurStrength;
    compositeMat.uniforms.uBloomStrength.value = bloomActive ? state.bloomStrength : 0.0;
    if (fogColor) compositeMat.uniforms.uHorizonTint.value.copy(fogColor);

    renderer.setRenderTarget(null);
    renderer.render(fsScene, fsCamera);
    renderer.info.autoReset = prevAuto;
  }

  function runRenderAudit() {
    if (!registeredOnce) scanAndAttachHooks();
    if (lastDrawCallsBeforeCull === 0) captureBaselineBeforeCull();
    const audit = {
      drawCallsBeforeCull: lastDrawCallsBeforeCull,
      drawCallsActive: lastDrawCallsActive,
      trianglesActive: lastTrianglesActive,
      gpuClippedInstancedMeshes: gpuClippedMeshes.size,
      blurBufferSize: blurRT_A ? `${blurRT_A.width}x${blurRT_A.height} (${blurScale.toFixed(2)}x)` : '0x0',
      internalRenderScale: Number(state.internalScale.toFixed(2)),
      activeCameraPreset: state.activeCameraPreset,
      blurStrength: Number(state.blurStrength.toFixed(2)),
      nearRadius: state.nearRadius,
      farCullRadius: state.farCullRadius,
    };
    if (typeof window !== 'undefined') {
      window.__renderAudit = audit;
    }
    if (typeof console !== 'undefined' && console.table) {
      console.table([audit]);
    }
    return audit;
  }

  function getStats() {
    return {
      drawCalls: lastDrawCallsActive,
      triangles: lastTrianglesActive,
      internalScale: state.internalScale,
      blurStrength: state.blurStrength,
      nearRadius: state.nearRadius,
      farCullRadius: state.farCullRadius,
      blurPresetId: state.blurPresetId,
      gpuClippedInstancedMeshes: gpuClippedMeshes.size,
    };
  }

  function dispose() {
    if (sceneRT) sceneRT.dispose();
    if (blurRT_A) blurRT_A.dispose();
    if (blurRT_B) blurRT_B.dispose();
    if (depthTex) depthTex.dispose();
    fsQuadGeo.dispose();
    blurMat.dispose();
    compositeMat.dispose();
  }

  function setScaleLocked(locked) {
    scaleLocked = Boolean(locked);
  }

  function setBloomParams(threshold, strength) {
    if (threshold !== undefined) state.bloomThreshold = Math.max(0.55, Math.min(1.6, Number(threshold)));
    if (strength !== undefined) state.bloomStrength = Math.max(0.0, Math.min(0.30, Number(strength)));
  }

  return {
    sharedUniforms,
    state,
    onResize,
    scanAndAttachHooks,
    applyConfig,
    setMapOpen,
    setBlurPreset,
    setBloomParams,
    setScaleLocked,
    registerDetailGroup,
    clearDetailGroups,
    renderFrame,
    runRenderAudit,
    isPiggybackBloomActive: () => GLOBAL_SHADER_UNIFORMS.uStylizedEnabled.value > 0.5 && !state.mapOpen,
    getStats,
    dispose,
  };
}
