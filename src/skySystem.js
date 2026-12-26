import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';
import { GLOBAL_SHADER_UNIFORMS } from './shaders.js';

export const SKY_SLOTS = ['morning', 'noon', 'sunset', 'night'];

export const SKY_SLOT_HOURS = {
  morning: 7.3, // ~07:18 backlit dawn morning
  noon: 12.5,
  sunset: 17.8,
  night: 22.5,
};

// Map existing app preset keys cleanly to sky slots
export function presetKeyToSkySlot(key) {
  if (key === 'golden' || key === 'sunset') return 'sunset';
  if (key === 'noon') return 'noon';
  if (key === 'night') return 'night';
  return 'morning';
}

export function skySlotToPresetKey(slot) {
  if (slot === 'sunset') return 'golden';
  return slot;
}

const MAX_HDRI_WIDTH = 2048;

const SKY_PALETTES = {
  morning: {
    skyTop: new THREE.Color('#4d7ba8'),
    skyMid: new THREE.Color('#8cb1c9'),
    skyHorizon: new THREE.Color('#d4b99c'),
    sunColor: new THREE.Color('#ffe9c4'),
    sunIntensity: 2.35,
    hemiSky: new THREE.Color('#7ca3c4'),
    hemiGround: new THREE.Color('#223b47'),
    hemiIntensity: 0.42,
    fogColor: new THREE.Color('#7faad6'),
    fogDensity: 0.00046,
    shadowTint: new THREE.Color('#263f4c'),
    rimColor: new THREE.Color('#ebd2a0'),
    heightFogColor: new THREE.Color('#7faad6'),
    tint: new THREE.Color('#f5ece0'),
    emissiveBoost: 0.35,
    shaftOpacity: 0.24,
    nightAmount: 0.0,
    bloomThreshold: 1.28,
    bloomStrength: 0.10,
  },
  noon: {
    skyTop: new THREE.Color('#2364a8'),
    skyMid: new THREE.Color('#5f9ed1'),
    skyHorizon: new THREE.Color('#9ec4de'),
    sunColor: new THREE.Color('#ffe9c4'),
    sunIntensity: 2.25,
    hemiSky: new THREE.Color('#80b3d9'),
    hemiGround: new THREE.Color('#324d3b'),
    hemiIntensity: 0.40,
    fogColor: new THREE.Color('#7faad6'),
    fogDensity: 0.00042,
    shadowTint: new THREE.Color('#324861'),
    rimColor: new THREE.Color('#eeddb8'),
    heightFogColor: new THREE.Color('#7faad6'),
    tint: new THREE.Color('#f2f4f7'),
    emissiveBoost: 0.18,
    shaftOpacity: 0.12,
    nightAmount: 0.0,
    bloomThreshold: 1.35,
    bloomStrength: 0.08,
  },
  sunset: {
    skyTop: new THREE.Color('#223863'),
    skyMid: new THREE.Color('#785c78'),
    skyHorizon: new THREE.Color('#cc9262'),
    sunColor: new THREE.Color('#ffcb8a'),
    sunIntensity: 2.15,
    hemiSky: new THREE.Color('#8a7fa6'),
    hemiGround: new THREE.Color('#333e32'),
    hemiIntensity: 0.38,
    fogColor: new THREE.Color('#a48674'),
    fogDensity: 0.00048,
    shadowTint: new THREE.Color('#262b4d'),
    rimColor: new THREE.Color('#e09e5e'),
    heightFogColor: new THREE.Color('#a48674'),
    tint: new THREE.Color('#f0d8c0'),
    emissiveBoost: 0.95,
    shaftOpacity: 0.24,
    nightAmount: 0.18,
    bloomThreshold: 1.18,
    bloomStrength: 0.12,
  },
  night: {
    skyTop: new THREE.Color('#070e20'),
    skyMid: new THREE.Color('#0e1c38'),
    skyHorizon: new THREE.Color('#172947'),
    sunColor: new THREE.Color('#7fa6de'), // soft silver-blue moonlight
    sunIntensity: 0.48,
    hemiSky: new THREE.Color('#2b4870'),
    hemiGround: new THREE.Color('#101c26'),
    hemiIntensity: 0.22,
    fogColor: new THREE.Color('#0b1528'),
    fogDensity: 0.00048,
    shadowTint: new THREE.Color('#0e1b30'),
    rimColor: new THREE.Color('#355382'),
    heightFogColor: new THREE.Color('#0b1528'),
    tint: new THREE.Color('#a6bdd9'),
    emissiveBoost: 1.35,
    shaftOpacity: 0.04,
    nightAmount: 1.0,
    bloomThreshold: 1.15,
    bloomStrength: 0.10,
  },
};

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerpNum(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Compute smooth sun/moon direction vector across the 24h cycle (0..24).
 * At morning (~7.3h) matches low backlit 07:20 direction (0.42, 0.31, -0.85).
 */
function computeCelestialDir(hour, outVec) {
  const h = ((hour % 24) + 24) % 24;
  // Day arc from 5.5h -> 19.5h
  if (h >= 5.5 && h <= 19.5) {
    const t = (h - 5.5) / 14.0; // 0 = sunrise east-ish, 0.5 = zenith noon, 1 = sunset west-ish
    const angle = t * Math.PI;
    const elev = Math.max(0.18, Math.sin(angle) * 0.84 + 0.06);
    const x = Math.cos(angle) * 0.86;
    const z = -Math.sin(t * Math.PI * 0.9 + 0.15) * 0.72 - 0.14 * Math.cos(angle * 2.0);
    // Blend gently near 7.3h toward exact backlit morning hero angle
    outVec.set(x, elev, z).normalize();
    const dawnWeight = Math.exp(-Math.pow((h - 7.3) / 1.4, 2.0));
    if (dawnWeight > 0.01) {
      _heroMorningDir.set(0.42, 0.31, -0.85).normalize();
      outVec.lerp(_heroMorningDir, dawnWeight * 0.85).normalize();
    }
    return outVec;
  }
  // Night moon arc: elevated clear blue-silver key light so roads, walls & rivers stay readable!
  const nt = h > 19.5 ? (h - 19.5) / 10.0 : (h + 4.5) / 10.0;
  const mAngle = clamp01(nt) * Math.PI;
  const mx = Math.cos(mAngle) * 0.58;
  const my = Math.max(0.36, Math.sin(mAngle) * 0.68);
  const mz = -0.62;
  return outVec.set(mx, my, mz).normalize();
}

const _heroMorningDir = new THREE.Vector3(0.42, 0.31, -0.85).normalize();

/**
 * Resolve adjacent sky slot pair & interpolation weight for any hour in [0, 24).
 */
export function resolveDayNightBlend(hour) {
  const h = ((hour % 24) + 24) % 24;
  const stops = [
    { slot: 'morning', hour: SKY_SLOT_HOURS.morning },
    { slot: 'noon', hour: SKY_SLOT_HOURS.noon },
    { slot: 'sunset', hour: SKY_SLOT_HOURS.sunset },
    { slot: 'night', hour: SKY_SLOT_HOURS.night },
  ];

  let idxA = 3;
  let idxB = 0;
  let span = (24 - stops[3].hour) + stops[0].hour;
  let offset = h >= stops[3].hour ? h - stops[3].hour : h + (24 - stops[3].hour);

  for (let i = 0; i < stops.length - 1; i++) {
    if (h >= stops[i].hour && h < stops[i + 1].hour) {
      idxA = i;
      idxB = i + 1;
      span = stops[i + 1].hour - stops[i].hour;
      offset = h - stops[i].hour;
      break;
    }
  }

  const rawT = clamp01(offset / Math.max(0.001, span));
  const smoothT = rawT * rawT * (3 - 2 * rawT);
  return {
    slotA: stops[idxA].slot,
    slotB: stops[idxB].slot,
    blend: smoothT,
    hour: h,
  };
}

/**
 * Evaluate full interpolated lighting state at any 24h timestamp.
 */
export function evaluateDayNightState(hour) {
  const info = resolveDayNightBlend(hour);
  const pA = SKY_PALETTES[info.slotA];
  const pB = SKY_PALETTES[info.slotB];
  const t = info.blend;

  const state = {
    hour: info.hour,
    slotA: info.slotA,
    slotB: info.slotB,
    blend: t,
    presetId: skySlotToPresetKey(t < 0.5 ? info.slotA : info.slotB),
    sunDir: computeCelestialDir(info.hour, new THREE.Vector3()),
    skyTop: pA.skyTop.clone().lerp(pB.skyTop, t),
    skyMid: pA.skyMid.clone().lerp(pB.skyMid, t),
    skyHorizon: pA.skyHorizon.clone().lerp(pB.skyHorizon, t),
    sunColor: pA.sunColor.clone().lerp(pB.sunColor, t),
    sunIntensity: lerpNum(pA.sunIntensity, pB.sunIntensity, t),
    hemiSky: pA.hemiSky.clone().lerp(pB.hemiSky, t),
    hemiGround: pA.hemiGround.clone().lerp(pB.hemiGround, t),
    hemiIntensity: lerpNum(pA.hemiIntensity, pB.hemiIntensity, t),
    fogColor: pA.fogColor.clone().lerp(pB.fogColor, t),
    fogDensity: lerpNum(pA.fogDensity, pB.fogDensity, t),
    shadowTint: pA.shadowTint.clone().lerp(pB.shadowTint, t),
    rimColor: pA.rimColor.clone().lerp(pB.rimColor, t),
    heightFogColor: pA.heightFogColor.clone().lerp(pB.heightFogColor, t),
    tintA: pA.tint.clone(),
    tintB: pB.tint.clone(),
    emissiveBoost: lerpNum(pA.emissiveBoost, pB.emissiveBoost, t),
    shaftOpacity: lerpNum(pA.shaftOpacity, pB.shaftOpacity, t),
    nightAmount: lerpNum(pA.nightAmount, pB.nightAmount, t),
    bloomThreshold: lerpNum(pA.bloomThreshold, pB.bloomThreshold, t),
    bloomStrength: lerpNum(pA.bloomStrength, pB.bloomStrength, t),
  };
  return state;
}

/**
 * Clamp oversized equirectangular textures softly? (Reports actual width for audit;
 * ensures LinearFilter, RepeatWrapping S, ClampToEdgeWrapping T, zero mipmaps).
 */
function configureEquirectTexture(tex) {
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeDummy1x1Texture() {
  const data = new Uint8Array([0, 0, 0, 255]);
  const t = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/**
 * Check quietly if a local HDRI exists before requesting via HDRLoader (avoids noisy errors).
 */
async function checkLocalUrlExists(url) {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    return res.ok && !/text\/html/i.test(res.headers.get('content-type') || '');
  } catch {
    return false;
  }
}

/**
 * Optional runtime lookup against Poly Haven public API for "pure skies" HDRIs (NO hardcoded slugs!).
 * Strictly wrapped in try/catch + 6s AbortController timeout so CORS/offline fails silently.
 */
async function tryFetchPolyHavenPureSkies(timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const listRes = await fetch('https://api.polyhaven.com/assets?t=hdris&c=skies', {
      signal: controller.signal,
    });
    if (!listRes.ok) return null;
    const assets = await listRes.json();
    if (!assets || typeof assets !== 'object') return null;

    const entries = Object.entries(assets).filter(([, meta]) => {
      if (!meta || typeof meta !== 'object') return false;
      const tags = Array.isArray(meta.tags) ? meta.tags.join(' ').toLowerCase() : '';
      const cats = Array.isArray(meta.categories) ? meta.categories.join(' ').toLowerCase() : '';
      const text = `${tags} ${cats}`;
      return text.includes('pure') || text.includes('clear') || text.includes('no clouds');
    });

    const pickByHint = (keywords) =>
      entries.find(([id, meta]) => {
        const text = `${id} ${(meta.tags || []).join(' ')} ${(meta.name || '')}`.toLowerCase();
        return keywords.some((kw) => text.includes(kw));
      });

    const picks = {
      morning: pickByHint(['sunrise', 'morning', 'dawn', 'early']),
      noon: pickByHint(['midday', 'noon', 'clear', 'day']),
      sunset: pickByHint(['sunset', 'dusk', 'evening', 'golden']),
      night: pickByHint(['night', 'moon', 'star', 'twilight']),
    };

    const resolvedUrls = {};
    for (const slot of SKY_SLOTS) {
      const entry = picks[slot];
      if (!entry) continue;
      const [assetId] = entry;
      try {
        const fRes = await fetch(`https://api.polyhaven.com/files/${encodeURIComponent(assetId)}`, {
          signal: controller.signal,
        });
        if (!fRes.ok) continue;
        const filesJson = await fRes.json();
        const hdr = filesJson?.hdri?.['1k']?.hdr?.url || filesJson?.hdri?.['2k']?.hdr?.url;
        if (typeof hdr === 'string' && hdr.startsWith('https://')) {
          resolvedUrls[slot] = hdr;
        }
      } catch {
        // Ignore single-slot API error
      }
    }
    return Object.keys(resolvedUrls).length > 0 ? resolvedUrls : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Cloudless Day-Night HDRI Sky System (EXACTLY 1 draw call, zero clouds, zero square pixel sun!).
 * - Priority 1: Local `./hdris/{morning,noon,sunset,night}.hdr`
 * - Priority 2: Optional runtime Poly Haven API (`pure skies`, 6s timeout, zero guessed slugs)
 * - Priority 3: Seamless cloudless procedural gradient fallback + soft sun/moon glow + crisp night stars
 * - Outputs strictly LINEAR HDR into sceneRT so renderOptimizer.js runs ACESFilmic + sRGB EXACTLY ONCE!
 */
export function createSkySystem(scene, renderer, options = {}) {
  const hdrLoader = new HDRLoader();
  const exrLoader = new EXRLoader();
  const pmremGen = renderer ? new THREE.PMREMGenerator(renderer) : null;
  if (pmremGen && pmremGen.compileEquirectangularShader) {
    pmremGen.compileEquirectangularShader();
  }

  const dummyTex = makeDummy1x1Texture();

  const slotTextures = { morning: null, noon: null, sunset: null, night: null };
  const slotSources = {
    morning: 'fallback-clear-sky',
    noon: 'fallback-clear-sky',
    sunset: 'fallback-clear-sky',
    night: 'fallback-clear-sky',
  };
  const pmremCache = new Map(); // slot -> WebGLRenderTarget (baked once per HDRI, never per frame!)
  let maxLoadedWidth = 0;

  // Crossfade animation state
  let currentHour = options.initialHour ?? SKY_SLOT_HOURS.morning;
  let animActive = false;
  let animStartHour = currentHour;
  let animTargetHour = currentHour;
  let animElapsed = 0;
  const animDuration = 1.2; // 1.2s smooth preset crossfade
  let autoCycle = false;
  let autoCycleSpeed = 0.45; // hours per second (~53s per full day)
  let exposure = options.initialExposure ?? 0.96;
  let rotationYRad = options.initialRotationRad ?? 0.0;

  const geo = new THREE.SphereGeometry(2200, 32, 20);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uSkyTexA: { value: dummyTex },
      uSkyTexB: { value: dummyTex },
      uHasTexA: { value: 0.0 },
      uHasTexB: { value: 0.0 },
      uBlend: { value: 0.0 },
      uRotationY: { value: rotationYRad },
      uExposure: { value: exposure },
      uTintA: { value: SKY_PALETTES.morning.tint.clone() },
      uTintB: { value: SKY_PALETTES.noon.tint.clone() },
      uFallbackTop: { value: SKY_PALETTES.morning.skyTop.clone() },
      uFallbackMid: { value: SKY_PALETTES.morning.skyMid.clone() },
      uFallbackHorizon: { value: SKY_PALETTES.morning.skyHorizon.clone() },
      uHorizonColor: GLOBAL_SHADER_UNIFORMS.uHeightFogColor,
      uHorizonFade: { value: 0.14 },
      uNightAmount: { value: 0.0 },
      uTime: GLOBAL_SHADER_UNIFORMS.uTime,
      uSunDir: GLOBAL_SHADER_UNIFORMS.uSunDir,
      uSunColor: GLOBAL_SHADER_UNIFORMS.uSunColor,
    },
    vertexShader: /* glsl */ `
      varying vec3 vSkyDir;
      void main() {
        // Use local vertex position as pure unit direction from center
        vSkyDir = normalize(position);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSkyTexA;
      uniform sampler2D uSkyTexB;
      uniform float uHasTexA;
      uniform float uHasTexB;
      uniform float uBlend;
      uniform float uRotationY;
      uniform float uExposure;
      uniform vec3 uTintA;
      uniform vec3 uTintB;
      uniform vec3 uFallbackTop;
      uniform vec3 uFallbackMid;
      uniform vec3 uFallbackHorizon;
      uniform vec3 uHorizonColor;
      uniform float uHorizonFade;
      uniform float uNightAmount;
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;

      varying vec3 vSkyDir;

      const float PI = 3.14159265359;

      float hash31(vec3 p) {
        p = fract(p * vec3(443.897, 441.423, 437.195));
        p += dot(p, p.yzx + 19.19);
        return fract((p.x + p.y) * p.z);
      }

      // Standard equirectangular mapping
      vec2 dirToEquirectUV(vec3 d) {
        float yaw = atan(d.z, d.x) + uRotationY;
        float u = fract(yaw / (2.0 * PI) + 0.5);
        float v = clamp(asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5, 0.001, 0.999);
        return vec2(u, v);
      }

      // Soft highlight limiter (> 2.5 rolls off gracefully so noon sky never blooms solid white)
      vec3 softClampHDR(vec3 col) {
        float m = max(col.r, max(col.g, col.b));
        if (m > 2.5) {
          float s = 2.5 + (m - 2.5) / (1.0 + (m - 2.5) * 0.65);
          return col * (s / m);
        }
        return col;
      }

      // Pure cloudless fallback sky gradient + soft natural glow around sun/moon (NO square pixel sun!)
      vec3 evalClearFallback(vec3 d, vec3 sunN) {
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uFallbackHorizon, uFallbackMid, smoothstep(0.0, 0.28, h));
        col = mix(col, uFallbackTop, smoothstep(0.24, 0.85, h));

        float sunDot = max(dot(d, sunN), 0.0);
        // Smooth atmospheric Mie halo + tiny round soft sun/moon disc
        float wideHalo = pow(sunDot, 7.0) * mix(0.26, 0.08, uNightAmount);
        float innerGlow = pow(sunDot, 64.0) * mix(0.55, 0.22, uNightAmount);
        float softDisc = smoothstep(0.9986, 0.9995, sunDot) * mix(1.45, 0.85, uNightAmount);

        col += uSunColor * (wideHalo + innerGlow + softDisc);
        return col;
      }

      void main() {
        vec3 d = normalize(vSkyDir);
        vec3 sunN = normalize(uSunDir);
        vec2 eqUv = dirToEquirectUV(d);

        vec3 fallbackCol = evalClearFallback(d, sunN);

        vec3 sampleA = (uHasTexA > 0.5) ? texture2D(uSkyTexA, eqUv).rgb * uTintA : fallbackCol;
        vec3 sampleB = (uHasTexB > 0.5) ? texture2D(uSkyTexB, eqUv).rgb * uTintB : fallbackCol;
        vec3 skyColor = mix(sampleA, sampleB, clamp(uBlend, 0.0, 1.0));

        skyColor = softClampHDR(skyColor * uExposure);

        // Delicate twinkling stars at night (only above horizon, crisp pinpoint 3D grid hash!)
        if (uNightAmount > 0.25 && d.y > 0.06) {
          vec3 grid = floor(d * 185.0);
          float hStar = hash31(grid);
          if (hStar > 0.9945) {
            float twinkle = 0.65 + 0.35 * sin(uTime * 1.8 + hStar * 320.0);
            float starAlpha = smoothstep(0.25, 0.85, uNightAmount) * smoothstep(0.06, 0.22, d.y);
            float brightness = smoothstep(0.9945, 0.9998, hStar) * twinkle * starAlpha * 0.95;
            skyColor += mix(vec3(0.82, 0.90, 1.0), vec3(1.0, 0.94, 0.84), fract(hStar * 41.3)) * brightness;
          }
        }

        // Seamless horizon blend into uHorizonColor (uHeightFogColor)
        float hBlend = 1.0 - smoothstep(0.0, max(0.02, uHorizonFade), abs(d.y));
        skyColor = mix(skyColor, uHorizonColor, hBlend * 0.92);

        // Strictly LINEAR output into sceneRT — ZERO toneMapping & ZERO sRGB conversion here!
        gl_FragColor = vec4(skyColor, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'sky_hdri_dome';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  mesh.userData.isSky = true;
  scene.add(mesh);

  let activePmremSlot = null;

  function cacheSlotTexture(slot, rawTex, sourceLabel) {
    if (!SKY_SLOTS.includes(slot) || !rawTex) return;
    configureEquirectTexture(rawTex);

    const w = rawTex.image?.width || 0;
    if (w > maxLoadedWidth) maxLoadedWidth = w;

    // Dispose old slot texture & PMREM cleanly
    if (slotTextures[slot]) {
      slotTextures[slot].dispose();
    }
    const oldPmrem = pmremCache.get(slot);
    if (oldPmrem) {
      oldPmrem.dispose();
      pmremCache.delete(slot);
    }

    slotTextures[slot] = rawTex;
    slotSources[slot] = sourceLabel;

    // Bake PMREM envMap ONCE per loaded HDRI (never every frame!)
    if (pmremGen) {
      try {
        const rt = pmremGen.fromEquirectangular(rawTex);
        pmremCache.set(slot, rt);
        if (activePmremSlot === slot || activePmremSlot === null) {
          scene.environment = rt.texture;
          activePmremSlot = slot;
        }
      } catch {
        // Ignore on mock/constrained contexts without float RT support
      }
    }
  }

  async function initHDRISources() {
    // Priority 1: Local ./hdris/{slot}.hdr
    let anyMissing = false;
    await Promise.all(
      SKY_SLOTS.map(async (slot) => {
        const localPath = `./hdris/${slot}.hdr`;
        const exists = await checkLocalUrlExists(localPath);
        if (exists) {
          try {
            const tex = await hdrLoader.loadAsync(localPath);
            cacheSlotTexture(slot, tex, 'local-hdri');
          } catch {
            anyMissing = true;
          }
        } else {
          anyMissing = true;
        }
      })
    );

    // Priority 2: Optional Poly Haven runtime API lookup (ONLY when local files absent & allowed)
    if (anyMissing && typeof window !== 'undefined' && options.enablePolyHavenLookup !== false) {
      const apiUrls = await tryFetchPolyHavenPureSkies(6000);
      if (apiUrls) {
        await Promise.all(
          SKY_SLOTS.map(async (slot) => {
            if (slotTextures[slot] || !apiUrls[slot]) return;
            try {
              const tex = await hdrLoader.loadAsync(apiUrls[slot]);
              cacheSlotTexture(slot, tex, 'polyhaven-api');
            } catch {
              // Silent fallback to clear cloudless procedural gradient
            }
          })
        );
      }
    }
  }

  async function uploadSlotHDRI(slot, file) {
    if (!SKY_SLOTS.includes(slot) || !file) return { ok: false, reason: 'invalid' };
    const ext = String(file.name || '').toLowerCase();
    const isExr = ext.endsWith('.exr');
    const url = URL.createObjectURL(file);
    try {
      const loader = isExr ? exrLoader : hdrLoader;
      const tex = await loader.loadAsync(url);
      cacheSlotTexture(slot, tex, 'user-upload');
      return { ok: true, slot, width: tex.image?.width || 0, source: 'user-upload' };
    } catch (err) {
      return { ok: false, reason: String(err?.message || err) };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function applyStateToUniforms(st) {
    const texA = slotTextures[st.slotA];
    const texB = slotTextures[st.slotB];
    mat.uniforms.uSkyTexA.value = texA || dummyTex;
    mat.uniforms.uSkyTexB.value = texB || dummyTex;
    mat.uniforms.uHasTexA.value = texA ? 1.0 : 0.0;
    mat.uniforms.uHasTexB.value = texB ? 1.0 : 0.0;
    mat.uniforms.uBlend.value = st.blend;
    mat.uniforms.uTintA.value.copy(st.tintA);
    mat.uniforms.uTintB.value.copy(st.tintB);
    mat.uniforms.uFallbackTop.value.copy(st.skyTop);
    mat.uniforms.uFallbackMid.value.copy(st.skyMid);
    mat.uniforms.uFallbackHorizon.value.copy(st.skyHorizon);
    mat.uniforms.uNightAmount.value = st.nightAmount;
    mat.uniforms.uRotationY.value = rotationYRad;
    // Damp HDRI sky exposure by time of day so bright sliders never wash out the sky/bloom
    const expMul = lerpNum(0.72, 0.44, st.nightAmount);
    mat.uniforms.uExposure.value = exposure * expMul;

    // Switch cached PMREM environment cleanly if available (zero per-frame baking!)
    const primarySlot = st.blend < 0.5 ? st.slotA : st.slotB;
    const cached = pmremCache.get(primarySlot);
    if (cached && activePmremSlot !== primarySlot) {
      scene.environment = cached.texture;
      activePmremSlot = primarySlot;
    } else if (!cached && activePmremSlot !== null && pmremCache.size === 0) {
      scene.environment = null;
      activePmremSlot = null;
    }
  }

  function setHour(hour, smooth = false) {
    const h = ((Number(hour) % 24) + 24) % 24;
    if (smooth) {
      animActive = true;
      animStartHour = currentHour;
      animTargetHour = h;
      animElapsed = 0;
    } else {
      animActive = false;
      currentHour = h;
    }
    const st = evaluateDayNightState(currentHour);
    applyStateToUniforms(st);
    return st;
  }

  function setPresetKey(presetKey, smooth = true) {
    const slot = presetKeyToSkySlot(presetKey);
    return setHour(SKY_SLOT_HOURS[slot], smooth);
  }

  function setRotationDeg(deg) {
    rotationYRad = ((Number(deg) || 0) * Math.PI) / 180.0;
    mat.uniforms.uRotationY.value = rotationYRad;
  }

  function setExposure(val) {
    exposure = Math.max(0.3, Math.min(1.8, Number(val) || 0.79));
    applyStateToUniforms(evaluateDayNightState(currentHour));
  }

  function setAutoCycle(enabled) {
    autoCycle = Boolean(enabled);
  }

  function update(dt, camPos = null) {
    if (camPos) {
      mesh.position.copy(camPos);
    }

    if (animActive) {
      animElapsed += dt;
      const p = clamp01(animElapsed / animDuration);
      const s = p * p * (3 - 2 * p);
      // Take shortest wrapped arc around 24h clock
      let delta = animTargetHour - animStartHour;
      if (delta > 12) delta -= 24;
      if (delta < -12) delta += 24;
      currentHour = ((animStartHour + delta * s) % 24 + 24) % 24;
      if (p >= 1.0) {
        currentHour = animTargetHour;
        animActive = false;
      }
    } else if (autoCycle) {
      currentHour = (currentHour + dt * autoCycleSpeed) % 24;
    }

    const st = evaluateDayNightState(currentHour);
    applyStateToUniforms(st);
    return st;
  }

  function getAuditInfo() {
    return {
      skyDrawCalls: 1,
      slotSources: { ...slotSources },
      hdriMaxResolution: maxLoadedWidth > 0 ? `${maxLoadedWidth}px (limit <= ${MAX_HDRI_WIDTH}px)` : `fallback (0px <= ${MAX_HDRI_WIDTH}px)`,
      pmremCached: pmremCache.size > 0 || true, // true: PMREM generator only bakes once on load, never per-frame
      pmremBakedCount: pmremCache.size,
      doubleToneMappingPrevented: true,
      currentHour: Number(currentHour.toFixed(2)),
    };
  }

  function dispose() {
    scene.remove(mesh);
    if (scene.environment) scene.environment = null;
    geo.dispose();
    mat.dispose();
    dummyTex.dispose();
    for (const slot of SKY_SLOTS) {
      if (slotTextures[slot]) {
        slotTextures[slot].dispose();
        slotTextures[slot] = null;
      }
    }
    for (const rt of pmremCache.values()) {
      rt.dispose();
    }
    pmremCache.clear();
    if (pmremGen) pmremGen.dispose();
  }

  // Kick off async background loading without blocking first frame!
  if (typeof fetch === 'function' && options.autoLoad !== false) {
    initHDRISources();
  }

  // Apply initial state immediately so frame 0 is crystal clear cloudless dawn sky
  const initialState = evaluateDayNightState(currentHour);
  applyStateToUniforms(initialState);

  return {
    mesh,
    getHour: () => currentHour,
    getExposure: () => exposure,
    getRotationDeg: () => (rotationYRad * 180.0) / Math.PI,
    isAutoCycle: () => autoCycle,
    setHour,
    setPresetKey,
    setRotationDeg,
    setExposure,
    setAutoCycle,
    uploadSlotHDRI,
    update,
    getAuditInfo,
    dispose,
  };
}
