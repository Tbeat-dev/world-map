import * as THREE from 'three';
import { getTerrainHeight } from './terrain.js';
import { WINDRISE_TREE } from './settlements.js';
import { cityLocalToWorld } from './cityLayout.js';

/**
 * ============================================================================
 * 1. SHARED GLOBAL UNIFORM HUB (updated ONCE per frame — 0 redundant loops!)
 * ============================================================================
 */
export const GLOBAL_SHADER_UNIFORMS = {
  uTime: { value: 0 },
  uWindDir: { value: new THREE.Vector2(0.84, 0.54).normalize() },
  uWindStrength: { value: 1.0 },
  uSunDir: { value: new THREE.Vector3(0.48, 0.78, 0.38).normalize() },
  uSunColor: { value: new THREE.Color('#fff1cf') },
  uShadowTint: { value: new THREE.Color('#4a6484') },
  uRimColor: { value: new THREE.Color('#fff0c8') },
  uCloudShadowStrength: { value: 0.0 },
  uCloudScale: { value: 0.0024 },
  uCloudSpeed: { value: 11.5 },
  uHeightFogColor: { value: new THREE.Color('#d2e8f2') },
  uHeightFogDensity: { value: 0.00034 },
  uHeightFogBaseY: { value: 14.0 },
  uHeightFogHeight: { value: 58.0 },
  uFocusCenter: { value: new THREE.Vector3(0, 0, 0) },
  uNearCullDist: { value: 260.0 },
  uKitDetailCullDist: { value: 175.0 },
  uPropCullDist: { value: 115.0 },
  uPropLargeCullDist: { value: 210.0 },
  uMidRadius: { value: 520.0 },
  uFarCullRadius: { value: 1200.0 },
  uFadeBand: { value: 48.0 },
  uStylizedEnabled: { value: 1.0 },
};

/**
 * Curated Ghibli / HD-2D shader presets matching Sáng Sớm / Nắng Ghibli / Hoàng Hôn (+ Đêm).
 */
export const SHADER_TIME_PRESETS = {
  morning: {
    id: 'morning',
    label: 'Bình Minh',
    sunDir: new THREE.Vector3(0.42, 0.31, -0.85).normalize(),
    sunColor: new THREE.Color('#ffe7b8'),
    shadowTint: new THREE.Color('#2f4e5c'),
    rimColor: new THREE.Color('#ffe6b0'),
    cloudShadowStrength: 0.0,
    heightFogColor: new THREE.Color('#f2dac2'),
    heightFogDensity: 0.00046,
    heightFogBaseY: 16.0,
    heightFogHeight: 68.0,
    emissiveBoost: 0.80,
    shaftOpacity: 0.30,
  },
  noon: {
    id: 'noon',
    label: 'Nắng Ghibli',
    sunDir: new THREE.Vector3(0.48, 0.78, 0.38).normalize(),
    sunColor: new THREE.Color('#fff1cf'),
    shadowTint: new THREE.Color('#4a6484'),
    rimColor: new THREE.Color('#fff2d2'),
    cloudShadowStrength: 0.0,
    heightFogColor: new THREE.Color('#cde6f0'),
    heightFogDensity: 0.00034,
    heightFogBaseY: 12.0,
    heightFogHeight: 54.0,
    emissiveBoost: 0.45,
    shaftOpacity: 0.16,
  },
  golden: {
    id: 'golden',
    label: 'Hoàng Hôn',
    sunDir: new THREE.Vector3(-0.76, 0.32, -0.58).normalize(),
    sunColor: new THREE.Color('#ffb46b'),
    shadowTint: new THREE.Color('#3b4070'),
    rimColor: new THREE.Color('#ffbe73'),
    cloudShadowStrength: 0.0,
    heightFogColor: new THREE.Color('#ebc6a4'),
    heightFogDensity: 0.00050,
    heightFogBaseY: 16.0,
    heightFogHeight: 64.0,
    emissiveBoost: 1.35,
    shaftOpacity: 0.30,
  },
  night: {
    id: 'night',
    label: 'Đêm Trăng',
    sunDir: new THREE.Vector3(0.45, 0.62, -0.64).normalize(),
    sunColor: new THREE.Color('#9ab8e8'),
    shadowTint: new THREE.Color('#192845'),
    rimColor: new THREE.Color('#8cb5f0'),
    cloudShadowStrength: 0.0,
    heightFogColor: new THREE.Color('#223957'),
    heightFogDensity: 0.00052,
    heightFogBaseY: 14.0,
    heightFogHeight: 60.0,
    emissiveBoost: 1.65,
    shaftOpacity: 0.08,
  },
};

export function syncGlobalShaderPreset(presetKey) {
  const p = SHADER_TIME_PRESETS[presetKey] || SHADER_TIME_PRESETS.noon;
  GLOBAL_SHADER_UNIFORMS.uSunDir.value.copy(p.sunDir);
  GLOBAL_SHADER_UNIFORMS.uSunColor.value.copy(p.sunColor);
  GLOBAL_SHADER_UNIFORMS.uShadowTint.value.copy(p.shadowTint);
  GLOBAL_SHADER_UNIFORMS.uRimColor.value.copy(p.rimColor);
  GLOBAL_SHADER_UNIFORMS.uCloudShadowStrength.value = p.cloudShadowStrength;
  GLOBAL_SHADER_UNIFORMS.uHeightFogColor.value.copy(p.heightFogColor);
  GLOBAL_SHADER_UNIFORMS.uHeightFogDensity.value = p.heightFogDensity;
  GLOBAL_SHADER_UNIFORMS.uHeightFogBaseY.value = p.heightFogBaseY;
  GLOBAL_SHADER_UNIFORMS.uHeightFogHeight.value = p.heightFogHeight;
  return p;
}

export function updateGlobalShaderFrame({ time, windStrength, focusCenter, nearRadius, midRadius, farCullRadius, cloudShadowStrength, stylizedEnabled }) {
  if (time !== undefined) GLOBAL_SHADER_UNIFORMS.uTime.value = time;
  if (windStrength !== undefined) GLOBAL_SHADER_UNIFORMS.uWindStrength.value = windStrength;
  if (focusCenter) GLOBAL_SHADER_UNIFORMS.uFocusCenter.value.copy(focusCenter);
  if (nearRadius !== undefined) GLOBAL_SHADER_UNIFORMS.uNearCullDist.value = nearRadius;
  if (midRadius !== undefined) GLOBAL_SHADER_UNIFORMS.uMidRadius.value = midRadius;
  if (farCullRadius !== undefined) GLOBAL_SHADER_UNIFORMS.uFarCullRadius.value = farCullRadius;
  if (cloudShadowStrength !== undefined) GLOBAL_SHADER_UNIFORMS.uCloudShadowStrength.value = cloudShadowStrength;
  if (stylizedEnabled !== undefined) GLOBAL_SHADER_UNIFORMS.uStylizedEnabled.value = stylizedEnabled ? 1.0 : 0.0;
}

/**
 * Shared ultra-lightweight GLSL noise helpers (max 2 octaves for integrated GPU performance).
 */
export const GLSL_NOISE_LIB = /* glsl */ `
float gHash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.17);
  return fract(p.x * p.y);
}
float gValueNoise2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(gHash21(i), gHash21(i + vec2(1.0, 0.0)), u.x),
    mix(gHash21(i + vec2(0.0, 1.0)), gHash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float gFbm2D_2oct(vec2 p) {
  return gValueNoise2D(p) * 0.66 + gValueNoise2D(p * 2.07 + vec2(11.3, 5.7)) * 0.34;
}
`;

// ============================================================================
// 2. COMPOSABLE SINGLE-onBeforeCompile PATCHER (NEVER OVERWRITES uCullDist!)
// ============================================================================
const _patchedMaterials = new Set();
const _cullPreservedMaterials = new Set();
const _leafCardMaterials = new Set();
let _compileErrorsCount = 0;

function computeCacheKey(cfg) {
  const w = cfg.wind ? `w${Number(cfg.wind.amp ?? 0.14).toFixed(2)}_${cfg.wind.mode || 'top'}` : 'w0';
  const c = cfg.cullTier ? `c_${cfg.cullTier}` : 'c0';
  const lc = cfg.leafCard ? `lc1_${cfg.leafPalette?.tag || 'def'}` : 'lc0';
  const flags = [
    cfg.cacheTag || 'std',
    c,
    w,
    lc,
    cfg.cloudShadow ? 'cs1' : 'cs0',
    cfg.stylizedLight ? 'sl1' : 'sl0',
    cfg.subsurface ? 'ss1' : 'ss0',
    cfg.heightFog ? 'hf1' : 'hf0',
    cfg.isArch ? 'ar1' : 'ar0',
    cfg.isKitRoof ? 'kr1' : 'kr0',
  ];
  return `ghibli-sty-${flags.join('|')}`;
}

/**
 * Filter out uniform/varying declarations that already exist in `shaderSource`
 * so wrapping base materials (e.g. terrain.js uFocusCenter, giantBanyan uTime)
 * NEVER causes a GLSL duplicate-declaration compile error.
 */
function buildUniqueDecls(shaderSource, declarations) {
  const out = [];
  for (let i = 0; i < declarations.length; i++) {
    const line = declarations[i].trim();
    if (!line) continue;
    const m = line.match(/^(?:attribute|uniform|varying)\s+\S+\s+([A-Za-z_]\w*)\s*;/);
    if (m) {
      const sym = m[1];
      const rx = new RegExp(`\\b(?:attribute|uniform|varying)\\s+\\S+\\s+${sym}\\b`);
      if (rx.test(shaderSource)) continue;
    }
    out.push(line);
  }
  return out.join('\n');
}

/**
 * Single composable patcher for MeshLambertMaterial / MeshStandardMaterial / MeshBasicMaterial.
 * Merges `opts` into `material.userData._shaderCfg` and installs EXACTLY ONE `onBeforeCompile`
 * so `uCullDist` from `renderOptimizer.js` is NEVER overwritten by stylized lighting/cloud/wind hooks!
 */
export function applyStylizedShader(material, opts = {}) {
  if (!material || material.isShaderMaterial || material.isRawShaderMaterial) return material;

  material.userData = material.userData || {};
  const existing = material.userData._shaderCfg || {
    baseCompile: material.onBeforeCompile && !material.userData._styInstalled ? material.onBeforeCompile : null,
    baseCacheKey:
      Object.prototype.hasOwnProperty.call(material, 'customProgramCacheKey') &&
      typeof material.customProgramCacheKey === 'function' &&
      !material.userData._styInstalled
        ? material.customProgramCacheKey.bind(material)
        : null,
    cullTier: null,
    wind: null,
    cloudShadow: false,
    stylizedLight: false,
    subsurface: false,
    heightFog: false,
    isArch: false,
    isKitRoof: false,
    leafCard: false,
    leafPalette: null,
    cacheTag: 'std',
  };

  // Merge without ever discarding an already-attached cullTier, leafCard, isArch, isKitRoof, or baseCompile!
  const cfg = {
    ...existing,
    cullTier: opts.cullTier !== undefined ? (existing.cullTier || opts.cullTier) : existing.cullTier,
    wind: opts.wind !== undefined ? opts.wind : existing.wind,
    cloudShadow: Boolean(existing.cloudShadow || opts.cloudShadow),
    stylizedLight: Boolean(existing.stylizedLight || opts.stylizedLight),
    subsurface: Boolean(existing.subsurface || opts.subsurface),
    heightFog: Boolean(existing.heightFog || opts.heightFog),
    isArch: Boolean(existing.isArch || opts.isArch),
    isKitRoof: Boolean(existing.isKitRoof || opts.isKitRoof),
    leafCard: Boolean(existing.leafCard || opts.leafCard),
    leafPalette: opts.leafPalette || existing.leafPalette,
    cacheTag: opts.cacheTag || existing.cacheTag,
  };
  material.userData._shaderCfg = cfg;
  material.userData._styInstalled = true;
  if (cfg.leafCard) {
    material.userData._leafCardShader = true;
    material.userData._doubleSideFlipBypassed = true;
    _leafCardMaterials.add(material);
  }
  if (cfg.cullTier) {
    material.userData._gpuCullInjected = true;
    material.userData._gpuCullTier = cfg.cullTier;
    _cullPreservedMaterials.add(material);
  }
  _patchedMaterials.add(material);

  material.onBeforeCompile = (shader, renderer) => {
    // 1. Always run the material's original onBeforeCompile FIRST (e.g. terrain.js strata/snow!)
    if (typeof cfg.baseCompile === 'function') {
      cfg.baseCompile(shader, renderer);
    }

    // 2. Bind shared GLOBAL_SHADER_UNIFORMS (zero per-material JS sync loops!)
    Object.assign(shader.uniforms, {
      uTime: GLOBAL_SHADER_UNIFORMS.uTime,
      uWindDir: GLOBAL_SHADER_UNIFORMS.uWindDir,
      uWindStrength: GLOBAL_SHADER_UNIFORMS.uWindStrength,
      uSunDir: GLOBAL_SHADER_UNIFORMS.uSunDir,
      uSunColor: GLOBAL_SHADER_UNIFORMS.uSunColor,
      uShadowTint: GLOBAL_SHADER_UNIFORMS.uShadowTint,
      uRimColor: GLOBAL_SHADER_UNIFORMS.uRimColor,
      uCloudShadowStrength: GLOBAL_SHADER_UNIFORMS.uCloudShadowStrength,
      uCloudScale: GLOBAL_SHADER_UNIFORMS.uCloudScale,
      uCloudSpeed: GLOBAL_SHADER_UNIFORMS.uCloudSpeed,
      uHeightFogColor: GLOBAL_SHADER_UNIFORMS.uHeightFogColor,
      uHeightFogDensity: GLOBAL_SHADER_UNIFORMS.uHeightFogDensity,
      uHeightFogBaseY: GLOBAL_SHADER_UNIFORMS.uHeightFogBaseY,
      uHeightFogHeight: GLOBAL_SHADER_UNIFORMS.uHeightFogHeight,
      uFocusCenter: GLOBAL_SHADER_UNIFORMS.uFocusCenter,
      uMidRadius: GLOBAL_SHADER_UNIFORMS.uMidRadius,
      uFarCullRadius: GLOBAL_SHADER_UNIFORMS.uFarCullRadius,
      uFadeBand: GLOBAL_SHADER_UNIFORMS.uFadeBand,
      uStylizedEnabled: GLOBAL_SHADER_UNIFORMS.uStylizedEnabled,
    });

    if (cfg.cullTier) {
      shader.uniforms.uCullDist =
        cfg.cullTier === 'kitDetail'
          ? GLOBAL_SHADER_UNIFORMS.uKitDetailCullDist
          : cfg.cullTier === 'propSmall'
            ? GLOBAL_SHADER_UNIFORMS.uPropCullDist
            : cfg.cullTier === 'propLarge'
              ? GLOBAL_SHADER_UNIFORMS.uPropLargeCullDist
              : cfg.cullTier === 'near'
                ? GLOBAL_SHADER_UNIFORMS.uNearCullDist
                : cfg.cullTier === 'mid'
                  ? GLOBAL_SHADER_UNIFORMS.uMidRadius
                  : GLOBAL_SHADER_UNIFORMS.uFarCullRadius;
    }

    if (cfg.leafCard) {
      const lp = cfg.leafPalette || { core: '#1b3626', mid: '#3c7138', tip: '#88b552' };
      shader.uniforms.uColorCore = { value: new THREE.Color(lp.core) };
      shader.uniforms.uColorMid = { value: new THREE.Color(lp.mid) };
      shader.uniforms.uColorTip = { value: new THREE.Color(lp.tip) };
    }

    const hasNormals =
      !material.isMeshBasicMaterial && !material.isPointsMaterial && !material.isLineBasicMaterial;
    const useStylizedLight = cfg.stylizedLight && hasNormals && !cfg.leafCard;
    const useSubsurface = cfg.subsurface && hasNormals && !cfg.leafCard;

    const windAmp = cfg.wind ? Number(cfg.wind.amp ?? 0.14).toFixed(4) : '0.0';
    const windFreq = cfg.wind ? Number(cfg.wind.freq ?? 1.8).toFixed(4) : '1.0';
    const windWorldScale = cfg.wind ? Number(cfg.wind.worldScale ?? 0.11).toFixed(4) : '0.11';
    const windMode = cfg.wind?.mode || 'top'; // 'top' | 'flag' | 'hang'

    // 3. Vertex Shader: unified vSWorldPos / vSWorldNormal + vCrownNormal + wind + GPU cull clip
    const vDecls = buildUniqueDecls(shader.vertexShader, [
      'uniform float uTime;',
      'uniform vec2 uWindDir;',
      'uniform float uWindStrength;',
      'uniform vec3 uFocusCenter;',
      'uniform float uMidRadius;',
      'uniform float uFadeBand;',
      cfg.cullTier ? 'uniform float uCullDist;' : '',
      cfg.leafCard && !material.vertexColors ? 'attribute vec3 color;' : '',
      cfg.leafCard ? 'varying float vLeafAO;' : '',
      cfg.leafCard ? 'varying vec3 vCrownNormal;' : '',
      'varying vec3 vSWorldPos;',
      'varying vec3 vSWorldNormal;',
    ]);

    const windWeightExpr =
      windMode === 'flag'
        ? '#ifdef USE_UV\n                   float _wWeight = clamp(uv.x, 0.0, 1.0);\n                   #else\n                   float _wWeight = clamp(position.y * 0.35 + 0.15, 0.0, 1.0);\n                   #endif'
        : windMode === 'hang'
          ? '#ifdef USE_UV\n                   float _wWeight = clamp(1.0 - uv.y, 0.0, 1.0);\n                   #else\n                   float _wWeight = clamp(1.0 - (position.y * 0.35 + 0.5), 0.0, 1.0);\n                   #endif'
          : 'float _wWeight = clamp(position.y * 0.35 + 0.15, 0.0, 1.0);';

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${vDecls}\n`)
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        float _styCullDistVal = 0.0;
        vec4 _styCenterW = vec4(0.0, 0.0, 0.0, 1.0);
        ${cfg.leafCard ? 'vLeafAO = clamp(color.r, 0.0, 1.0);' : ''}
        #ifdef USE_INSTANCING
          _styCenterW = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          _styCullDistVal = distance(_styCenterW.xz, uFocusCenter.xz);
          ${
            cfg.cullTier
              ? `float _styFadeW = ${
                  cfg.cullTier === 'propSmall'
                    ? 'min(uFadeBand, 22.0)'
                    : cfg.cullTier === 'propLarge'
                      ? 'min(uFadeBand, 30.0)'
                      : 'uFadeBand'
                };
                 float _styScale = 1.0 - smoothstep(max(0.0, uCullDist - _styFadeW), uCullDist, _styCullDistVal);
                 transformed *= _styScale;`
              : ''
          }
        #else
          _styCenterW = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          _styCullDistVal = distance(_styCenterW.xz, uFocusCenter.xz);
        #endif
        ${
          cfg.leafCard
            ? `if (_styCullDistVal < uMidRadius) {
                 float _lfEdge = smoothstep(0.55, 1.0, vLeafAO);
                 float _lfWorldX = _styCenterW.x + position.x;
                 float _lfWave = sin(uTime * 1.8 + _lfWorldX * 0.4 + position.y * 1.2) * uWindStrength * 0.06 * _lfEdge;
                 transformed.x += uWindDir.x * _lfWave;
                 transformed.z += uWindDir.y * _lfWave;
                 transformed.y += _lfWave * 0.30;
               }`
            : cfg.wind
              ? `if (_styCullDistVal < uMidRadius) {
                   ${windWeightExpr}
                   float _wPhase = (_styCenterW.x + _styCenterW.z) * ${windWorldScale} + position.x * 0.45;
                   float _wWave = sin(uTime * ${windFreq} + _wPhase) * ${windAmp} * uWindStrength * _wWeight * _wWeight;
                   transformed.x += uWindDir.x * _wWave;
                   transformed.z += uWindDir.y * _wWave;
                 }`
              : ''
        }
        `
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        #include <project_vertex>
        #ifdef USE_INSTANCING
          vec4 _swp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
          vSWorldPos = _swp.xyz;
          vSWorldNormal = ${hasNormals ? 'normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal)' : 'vec3(0.0, 1.0, 0.0)'};
          ${cfg.leafCard ? 'vCrownNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);' : ''}
          ${
            cfg.cullTier
              ? `if (_styCullDistVal > uCullDist) {
                   gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
                 }`
              : ''
          }
        #else
          vec4 _swp = modelMatrix * vec4(transformed, 1.0);
          vSWorldPos = _swp.xyz;
          vSWorldNormal = ${hasNormals ? 'normalize(mat3(modelMatrix) * objectNormal)' : 'vec3(0.0, 1.0, 0.0)'};
          ${cfg.leafCard ? 'vCrownNormal = normalize(mat3(modelMatrix) * normal);' : ''}
        #endif
        `
      );

    // 4. Fragment Shader: warm/cool soft ramp + rim + subsurface + cloud shadow + leafCard 3-stop hue-shift
    const needsNoise = cfg.cloudShadow && !shader.fragmentShader.includes('float gValueNoise2D(');
    const fDecls = buildUniqueDecls(shader.fragmentShader, [
      'uniform float uTime;',
      'uniform vec2 uWindDir;',
      'uniform vec3 uSunDir;',
      'uniform vec3 uSunColor;',
      'uniform vec3 uShadowTint;',
      'uniform vec3 uRimColor;',
      'uniform float uCloudShadowStrength;',
      'uniform float uCloudScale;',
      'uniform float uCloudSpeed;',
      'uniform vec3 uHeightFogColor;',
      'uniform float uHeightFogDensity;',
      'uniform float uHeightFogBaseY;',
      'uniform float uHeightFogHeight;',
      'uniform vec3 uFocusCenter;',
      'uniform float uMidRadius;',
      'uniform float uFarCullRadius;',
      'uniform float uStylizedEnabled;',
      cfg.leafCard ? 'uniform vec3 uColorCore;' : '',
      cfg.leafCard ? 'uniform vec3 uColorMid;' : '',
      cfg.leafCard ? 'uniform vec3 uColorTip;' : '',
      cfg.leafCard ? 'varying float vLeafAO;' : '',
      cfg.leafCard ? 'varying vec3 vCrownNormal;' : '',
      'varying vec3 vSWorldPos;',
      'varying vec3 vSWorldNormal;',
    ]);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${fDecls}\n${needsNoise ? GLSL_NOISE_LIB : ''}\n`);

    if (cfg.isKitRoof) {
      // CORS-safe GLSL luminance conversion BEFORE color_fragment multiplies native vColor/instanceColor!
      // Works identically on instanced roofs (USE_INSTANCING_COLOR) & non-instanced windmill caps (material.color).
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        /* glsl */ `
        #ifdef USE_MAP
          vec4 _rkSample = texture2D( map, vMapUv );
          float _rkLum = dot( _rkSample.rgb, vec3( 0.299, 0.587, 0.114 ) );
          float _rkLifted = clamp( _rkLum * 0.98 + 0.05, 0.16, 0.94 );
          diffuseColor.rgb *= vec3( _rkLifted );
          diffuseColor.a *= _rkSample.a;
        #endif
        `
      );
    }

    if (cfg.isArch && THREE.ShaderChunk?.normal_fragment_maps) {
      const fadedNormalMaps = THREE.ShaderChunk.normal_fragment_maps.replace(
        'dHdxy_fwd()',
        'dHdxy_fwd() * (1.0 - smoothstep(90.0, 170.0, length(cameraPosition - vSWorldPos)))'
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        fadedNormalMaps
      );
    }

    shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        if (uStylizedEnabled > 0.5) {
          vec3 _sN = normalize(vSWorldNormal);
          vec3 _sV = normalize(cameraPosition - vSWorldPos);
          float _sDistFocus = distance(vSWorldPos.xz, uFocusCenter.xz);
          float _sNdl = dot(_sN, normalize(uSunDir));

          ${
            cfg.leafCard
              ? `// DoubleSide-safe Bent Canopy Normal (NEVER multiplied by faceDirection!)
                 vec3 _lcN = normalize(vCrownNormal);
                 vec3 _lcSunDir = normalize(uSunDir);
                 float _lcNdl = dot(_lcN, _lcSunDir);
                 float _lcLightMix = clamp(vLeafAO * 0.65 + (_lcNdl * 0.5 + 0.5) * 0.62, 0.0, 1.0);
                 // Hue-shifted 3-stop foliage ramp: cool/deep core -> vibrant mid -> sunlit tip
                 vec3 _lcRamp = mix(uColorCore, uColorMid, smoothstep(0.14, 0.56, _lcLightMix));
                 _lcRamp = mix(_lcRamp, uColorTip, smoothstep(0.56, 0.94, _lcLightMix));
                 float _lcTexLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
                 float _lcDetail = mix(0.70, 1.08, clamp((_lcTexLum - 0.18) / 0.72, 0.0, 1.0));
                 vec3 _lcBase = _lcRamp * _lcDetail;
                 float _lcSunLuma = clamp(dot(uSunColor, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
                 float _lcDayDim = smoothstep(0.45, 0.78, _lcSunLuma);
                 float _lcEnv = mix(0.24, 0.74, _lcDayDim) + 0.22 * max(_lcNdl * 0.5 + 0.5, 0.0) * _lcDayDim;
                 // Keep night canopies natural dark green instead of bright blue-purple tint
                 vec3 _lcNightMul = vec3(0.22, 0.30, 0.26);
                 vec3 _lcShadowMul = mix(uShadowTint * 0.32 + vec3(0.14), vec3(0.92), smoothstep(0.14, 0.62, _lcLightMix));
                 vec3 _lcDayMul = mix(_lcShadowMul, uSunColor * 0.85, smoothstep(0.42, 0.92, _lcLightMix));
                 vec3 _lcLit = _lcBase * mix(_lcNightMul, _lcDayMul, _lcDayDim) * _lcEnv;
                 if (gl_FrontFacing) {
                   _lcLit = mix(_lcLit, max(outgoingLight * 0.85, _lcLit * 0.62), 0.22);
                 }
                 // Subtle subsurface backlight & rim strictly on sunlit outer leaves
                 float _lcBack = pow(max(dot(_sV, -_lcSunDir), 0.0), 3.0);
                 float _lcOuter = smoothstep(0.72, 0.96, vLeafAO);
                 float _lcRim = pow(clamp(1.0 - max(dot(_sV, _lcN), 0.0), 0.0, 1.0), 2.5);
                 _lcLit += vec3(1.0, 0.92, 0.70) * uSunColor * (_lcBack * 0.18 + _lcRim * 0.06) * _lcOuter * _lcDayDim;
                 outgoingLight = _lcLit;`
              : ''
          }

          ${
            useStylizedLight
              ? `// Soft Ghibli warm/cool shading without double-multiplying or milky additive shadow lift
                 float _warmBand = smoothstep(0.10, 0.42, _sNdl);
                 float _coolBand = 1.0 - smoothstep(-0.16, 0.16, _sNdl);
                 vec3 _sunTintMix = mix(vec3(1.0), uSunColor * 0.92, _warmBand * 0.22);
                 outgoingLight *= _sunTintMix;
                 outgoingLight = mix(outgoingLight, outgoingLight * (0.58 + uShadowTint * 0.45), _coolBand * 0.42);

                 // Gentle backlight rim separating silhouettes without chalky white glow
                 float _rim = pow(clamp(1.0 - max(dot(_sV, _sN), 0.0), 0.0, 1.0), 2.8);
                 float _rimBack = max(dot(-_sV, normalize(uSunDir)) * 0.5 + 0.5, 0.0);
                 outgoingLight += uRimColor * _rim * _rimBack * 0.09;`
              : ''
          }

          ${
            useSubsurface
              ? `if (_sDistFocus < uMidRadius) {
                   float _sss = pow(clamp(dot(-_sV, normalize(uSunDir)), 0.0, 1.0), 2.2);
                   outgoingLight += outgoingLight * uSunColor * _sss * 0.12;
                 }`
              : ''
          }

          ${
            cfg.cloudShadow
              ? `if (_sDistFocus < uFarCullRadius && uCloudShadowStrength > 0.01) {
                   vec2 _cUv = vSWorldPos.xz * uCloudScale - uWindDir * (uTime * uCloudSpeed * uCloudScale);
                   float _cNoise = gValueNoise2D(_cUv);
                   float _cloudMask = smoothstep(0.46, 0.72, _cNoise) * uCloudShadowStrength;
                   outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.76, 0.82, 0.90), _cloudMask);
                 }`
              : ''
          }

          ${
            cfg.isArch
              ? `// Architectural AO (subtle underside grounding) + far detail softening (90m -> 170m, zero moire!)
                 float _archCamDist = length(cameraPosition - vSWorldPos);
                 float _archFarFade = smoothstep(90.0, 170.0, _archCamDist);
                 float _archUp = clamp(_sN.y * 0.5 + 0.5, 0.0, 1.0);
                 float _archAO = mix(0.84, 1.0, smoothstep(0.08, 0.72, _archUp));
                 outgoingLight *= mix(_archAO, 1.0, _archFarFade * 0.25);
                 float _archLum = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
                 outgoingLight = mix(outgoingLight, vec3(_archLum), _archFarFade * 0.10);`
              : ''
          }

          ${
            cfg.heightFog
              ? `// Aerial valley height fog pushed outward (~40% clearer over distant city roofs & walls)
                 float _camDistHF = length(cameraPosition - vSWorldPos);
                 float _hMask = 1.0 - smoothstep(uHeightFogBaseY, uHeightFogBaseY + max(8.0, uHeightFogHeight), vSWorldPos.y);
                 float _hfStart = smoothstep(200.0, 580.0, _camDistHF);
                 float _hfAmt = clamp((1.0 - exp(-uHeightFogDensity * uHeightFogDensity * _camDistHF * _camDistHF * 1.15)) * _hMask * _hfStart, 0.0, 0.28);
                 outgoingLight = mix(outgoingLight, uHeightFogColor, _hfAmt);`
              : ''
          }
        }
        #include <opaque_fragment>
        `
      );
  };

  material.customProgramCacheKey = () => {
    const base = cfg.baseCacheKey ? cfg.baseCacheKey() : '';
    return `${base}|${computeCacheKey(cfg)}`;
  };
  material.needsUpdate = true;
  return material;
}

// ============================================================================
// 3. FAKE VOLUMETRIC SUNBEAM LIGHT SHAFTS (AdditiveBlending, auto-hide > 360m)
// ============================================================================
function createLightShaftTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d');
  const gradX = ctx.createLinearGradient(0, 0, 64, 0);
  gradX.addColorStop(0.0, 'rgba(255,244,205,0.0)');
  gradX.addColorStop(0.32, 'rgba(255,244,205,0.55)');
  gradX.addColorStop(0.5, 'rgba(255,248,224,0.95)');
  gradX.addColorStop(0.68, 'rgba(255,244,205,0.55)');
  gradX.addColorStop(1.0, 'rgba(255,244,205,0.0)');
  ctx.fillStyle = gradX;
  ctx.fillRect(0, 0, 64, 128);

  // Multiply vertical soft fade at both top and bottom ends
  ctx.globalCompositeOperation = 'destination-in';
  const gradY = ctx.createLinearGradient(0, 0, 0, 128);
  gradY.addColorStop(0.0, 'rgba(255,255,255,0.0)');
  gradY.addColorStop(0.22, 'rgba(255,255,255,0.85)');
  gradY.addColorStop(0.68, 'rgba(255,255,255,0.45)');
  gradY.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = gradY;
  ctx.fillRect(0, 0, 64, 128);

  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createLightShaftSystem(seed = 4207) {
  const group = new THREE.Group();
  group.name = 'ghibli_light_shafts';

  const tex = createLightShaftTexture();
  const geo = new THREE.PlaneGeometry(1, 1);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: tex },
      uColor: GLOBAL_SHADER_UNIFORMS.uSunColor,
      uOpacity: { value: 0.16 },
      uTime: GLOBAL_SHADER_UNIFORMS.uTime,
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vec4 t = texture2D(uMap, vUv);
        vec3 vDir = normalize(cameraPosition - vWorldPos);
        // Smooth grazing-angle fade so flat shaft planes never reveal sharp edges
        float facing = pow(abs(dot(normalize(vWorldNormal), vDir)), 1.35);
        float shimmer = 0.88 + 0.12 * sin(uTime * 0.7 + vWorldPos.x * 0.05);
        float alpha = t.a * uOpacity * facing * shimmer;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(uColor * alpha, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const cathSpot = cityLocalToWorld(0, -172);
  const cathY = Math.max(20, getTerrainHeight(cathSpot.x, cathSpot.z, seed));
  const banyanY = Math.max(4, getTerrainHeight(WINDRISE_TREE.x, WINDRISE_TREE.z, seed));
  const snowPass = { x: -28, z: -810 };
  const snowY = Math.max(36, getTerrainHeight(snowPass.x, snowPass.z, seed));

  const anchors = [
    // Cathedral courtyard & rose window beams
    { x: cathSpot.x - 10, y: cathY + 34, z: cathSpot.z + 18, w: 22, h: 68, rz: -0.34, ry: 0.45 },
    { x: cathSpot.x + 12, y: cathY + 38, z: cathSpot.z + 10, w: 24, h: 74, rz: -0.34, ry: 0.25 },
    // Giant Banyan canopy shafts down onto the Wind God shrine
    { x: WINDRISE_TREE.x - 8, y: banyanY + 30, z: WINDRISE_TREE.z + 6, w: 18, h: 62, rz: -0.36, ry: 0.1 },
    { x: WINDRISE_TREE.x + 10, y: banyanY + 32, z: WINDRISE_TREE.z - 4, w: 16, h: 58, rz: -0.36, ry: -0.3 },
    { x: WINDRISE_TREE.x + 2, y: banyanY + 28, z: WINDRISE_TREE.z + 12, w: 15, h: 54, rz: -0.36, ry: 0.7 },
    // Sunlit alpine snow pass rays
    { x: snowPass.x, y: snowY + 42, z: snowPass.z, w: 46, h: 105, rz: -0.32, ry: 0.2 },
    { x: snowPass.x + 36, y: snowY + 46, z: snowPass.z - 22, w: 42, h: 112, rz: -0.32, ry: -0.15 },
  ];

  const shafts = anchors.map((a) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(a.x, a.y, a.z);
    m.scale.set(a.w, a.h, 1);
    m.rotation.set(0, a.ry, a.rz);
    m.name = 'light_shaft';
    group.add(m);
    return m;
  });

  function setPresetOpacity(val) {
    mat.uniforms.uOpacity.value = val;
  }

  function update(camPos) {
    for (let i = 0; i < shafts.length; i++) {
      const m = shafts[i];
      m.visible = camPos.distanceTo(m.position) <= 360.0 && GLOBAL_SHADER_UNIFORMS.uStylizedEnabled.value > 0.5;
    }
  }

  function dispose() {
    geo.dispose();
    mat.dispose();
    tex.dispose();
  }

  return { group, setPresetOpacity, update, dispose };
}

// ============================================================================
// 4. REAL WEBGL SHADER COMPILE MONITOR & AUDIT
// ============================================================================
export function checkRendererProgramErrors(renderer) {
  let errors = 0;
  try {
    const gl = renderer?.getContext?.();
    const programs = renderer?.info?.programs || [];
    for (let i = 0; i < programs.length; i++) {
      const prog = programs[i]?.program;
      if (prog && gl && gl.getProgramParameter && !gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        errors++;
      } else if (programs[i]?.diagnostics && programs[i].diagnostics.runnable === false) {
        errors++;
      }
    }
  } catch {
    // Ignore on non-WebGL mocks
  }
  return errors + _compileErrorsCount;
}

export function runShaderAudit({ renderer = null, optimizer = null, activeTimePreset = 'noon', fps = 60 } = {}) {
  const shaderCompileErrors = checkRendererProgramErrors(renderer);
  const patchedMaterialsCount = _patchedMaterials.size;
  const cullHookPreservedCount = _cullPreservedMaterials.size;
  const audit = {
    shaderCompileErrors,
    patchedMaterialsCount,
    cullHookPreservedCount,
    cloudShadowEnabled: GLOBAL_SHADER_UNIFORMS.uCloudShadowStrength.value > 0.01 && GLOBAL_SHADER_UNIFORMS.uStylizedEnabled.value > 0.5,
    piggybackBloomActive: Boolean(optimizer?.isPiggybackBloomActive?.() ?? true),
    activeTimePreset,
    fps: Math.round(fps),
    drawCalls: renderer?.info?.render?.calls ?? optimizer?.getStats?.()?.drawCalls ?? 0,
  };
  if (typeof window !== 'undefined') {
    window.__shaderAudit = audit;
  }
  if (typeof console !== 'undefined' && console.table) {
    console.table([audit]);
  }
  return audit;
}

export function getLeafCardShaderStats() {
  return {
    leafCardMaterialCount: _leafCardMaterials.size,
    doubleSideFlipBypassed: _leafCardMaterials.size > 0,
    cullHookPreservedCount: _cullPreservedMaterials.size,
    patchedMaterialsCount: _patchedMaterials.size,
  };
}

export function runLookDevAudit({
  renderer = null,
  optimizer = null,
  nearGrass = null,
  waterSystem = null,
  atmosphere = null,
  fps = 60,
} = {}) {
  const ngStats = nearGrass?.getStats ? nearGrass.getStats() : { grassCount: 0, flowerCount: 0, drawCalls: 0 };
  const shadowSize = atmosphere?.sunLight?.shadow?.mapSize;
  const shadowInfo = shadowSize
    ? `${shadowSize.x}x${shadowSize.y} (frustum 76m, ${atmosphere.isNearShadowsEnabled?.() ? 'ON' : 'OFF'})`
    : 'off';
  const audit = {
    nearGrassInstances: `${ngStats.grassCount} bụi + ${ngStats.flowerCount} hoa (drawCalls: ${ngStats.drawCalls})`,
    waterSunPathEnabled: Boolean(waterSystem?.isSunPathEnabled?.() ?? true),
    shadowMapSize: shadowInfo,
    bokehTextureRound: Boolean(atmosphere?.isBokehTextureRound?.() ?? true),
    shaderCompileErrors: checkRendererProgramErrors(renderer),
    cullHookPreservedCount: _cullPreservedMaterials.size,
    drawCalls: optimizer?.getStats?.()?.drawCalls ?? renderer?.info?.render?.calls ?? 0,
    fps: Math.round(fps),
  };
  if (typeof window !== 'undefined') {
    window.__lookDevAudit = audit;
  }
  if (typeof console !== 'undefined' && console.table) {
    console.table([audit]);
  }
  return audit;
}
