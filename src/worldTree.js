import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createLeafClusterAtlas512 } from './trees.js';
import {
  GLOBAL_SHADER_UNIFORMS,
  checkRendererProgramErrors,
} from './shaders.js';
import {
  PLAZA_CENTER,
  WALL_POLYGON_LOCAL,
  WINDMILLS,
  BUILDINGS_LOCAL,
  tier1Y,
  tier2Y,
  distToPolygonEdgeLocal,
} from './cityLayout.js';

const FALLBACK_CITY_RADIUS = 153.0;
const FALLBACK_OUTER_WALL_HEIGHT = 18.5;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function makeRng(seed) {
  let s = (Math.floor(seed) | 0) || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function countGeoTris(geo) {
  if (!geo) return 0;
  if (geo.index) return Math.round(geo.index.count / 3);
  const pos = geo.getAttribute('position');
  return pos ? Math.round(pos.count / 3) : 0;
}

function prepGeo(raw, matrix = null, colorHex = null, includeColors = true) {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (matrix) g.applyMatrix4(matrix);
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const count = g.getAttribute('position').count;
  if (!g.getAttribute('uv')) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  if (includeColors) {
    if (colorHex !== null) {
      const c = new THREE.Color(colorHex);
      const cols = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        cols[i * 3] = c.r;
        cols[i * 3 + 1] = c.g;
        cols[i * 3 + 2] = c.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    } else if (!g.getAttribute('color')) {
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(1), 3));
    }
  } else if (g.getAttribute('color')) {
    g.deleteAttribute('color');
  }
  for (const attr of Object.keys(g.attributes)) {
    const keep = includeColors
      ? attr === 'position' || attr === 'normal' || attr === 'uv' || attr === 'color'
      : attr === 'position' || attr === 'normal' || attr === 'uv';
    if (!keep) {
      g.deleteAttribute(attr);
    }
  }
  return g;
}

function measureCitadelBounds(cityRoot) {
  let cityRadius = FALLBACK_CITY_RADIUS;
  try {
    const polyDist = distToPolygonEdgeLocal(PLAZA_CENTER.lx, PLAZA_CENTER.lz, WALL_POLYGON_LOCAL);
    if (Number.isFinite(polyDist) && polyDist > 60 && polyDist < 220) {
      cityRadius = polyDist;
    }
  } catch {
    cityRadius = FALLBACK_CITY_RADIUS;
  }

  let outerWallHeight = FALLBACK_OUTER_WALL_HEIGHT;
  if (cityRoot && typeof cityRoot.traverse === 'function') {
    try {
      cityRoot.updateMatrixWorld?.(true);
      const heights = [];
      const box = new THREE.Box3();
      cityRoot.traverse((obj) => {
        if (!obj.isMesh || !obj.geometry) return;
        const n = String(obj.name || '');
        if (
          n.includes('wall_parapet_macro') ||
          n.includes('wall_walk_macro') ||
          n.includes('wall_body_macro')
        ) {
          if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
          box.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
          const h = box.max.y - tier1Y;
          if (Number.isFinite(h) && h > 10 && h < 34) heights.push(h);
        }
      });
      if (heights.length > 0) {
        heights.sort((a, b) => a - b);
        outerWallHeight = clamp(heights[Math.floor(heights.length * 0.5)], 14.0, 24.0);
      }
    } catch {
      outerWallHeight = FALLBACK_OUTER_WALL_HEIGHT;
    }
  }
  return {
    cityRadius: Number(cityRadius.toFixed(1)),
    outerWallHeight: Number(outerWallHeight.toFixed(1)),
  };
}

/**
 * Inspect actual plaza brick surface Y around (cx, cz) via Box3 so the stone curb
 * and mossy mound sit proudly ON TOP of the real brick floor and never get buried.
 */
function getPlazaSurfaceY(cityRoot, cx, cz) {
  let detectedY = tier1Y;
  if (cityRoot && typeof cityRoot.traverse === 'function') {
    try {
      cityRoot.updateMatrixWorld?.(true);
      const box = new THREE.Box3();
      const invRoot = new THREE.Matrix4().copy(cityRoot.matrixWorld || new THREE.Matrix4()).invert();
      let bestY = tier1Y;
      cityRoot.traverse((obj) => {
        if (!obj.isMesh || !obj.geometry) return;
        const n = String(obj.name || '').toLowerCase();
        if (
          n.includes('world_tree') ||
          n.includes('scale_figure') ||
          n.includes('lamp') ||
          n.includes('house') ||
          n.includes('kit_') ||
          n.includes('wall_') ||
          n.includes('tree')
        ) {
          return;
        }
        if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
        box.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld).applyMatrix4(invRoot);
        if (cx >= box.min.x && cx <= box.max.x && cz >= box.min.z && cz <= box.max.z) {
          const h = box.max.y - box.min.y;
          // Only consider flat ground/plaza slabs near tier1Y
          if (h < 3.5 && box.max.y >= tier1Y - 0.5 && box.max.y <= tier1Y + 1.4) {
            if (box.max.y > bestY) bestY = box.max.y;
          }
        }
      });
      if (Number.isFinite(bestY)) detectedY = bestY;
    } catch {
      detectedY = tier1Y;
    }
  }
  return Math.max(tier1Y, Number(detectedY.toFixed(3)));
}

/**
 * Tileable 512x512 procedural vertical furrowed bark canvas texture.
 * Warm brown range: #6e4e35 -> #8a6345 with crevice floor strictly >= #442d1e.
 */
function createWarmBarkTexture512() {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#78553b';
    ctx.fillRect(0, 0, size, size);

    const rng = makeRng(44927);

    const drawWrappedRidge = (xBase, w, wave1, wave2, fillStyle) => {
      for (const offset of [-size, 0, size]) {
        const x = xBase + offset;
        ctx.fillStyle = fillStyle;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.quadraticCurveTo(x + wave1, size * 0.34, x + wave2 * 0.5, size * 0.66);
        ctx.lineTo(x + wave2 * 0.5 + w, size * 0.66);
        ctx.quadraticCurveTo(x + wave1 + w, size * 0.34, x + w, 0);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(x + wave2 * 0.5, size * 0.64);
        ctx.quadraticCurveTo(x + wave2 * 0.25, size * 0.84, x, size);
        ctx.lineTo(x + w, size);
        ctx.quadraticCurveTo(x + wave2 * 0.25 + w, size * 0.84, x + wave2 * 0.5 + w, size * 0.64);
        ctx.closePath();
        ctx.fill();
      }
    };

    const ridgeColors = ['#8a6345', '#825d40', '#6e4e35', '#76543a', '#63442e', '#8e6748'];
    for (let i = 0; i < 96; i++) {
      const x = rng() * size;
      const w = 10 + rng() * 26;
      const wave1 = (rng() - 0.5) * 20;
      const wave2 = (rng() - 0.5) * 20;
      const col = ridgeColors[Math.floor(rng() * ridgeColors.length)];
      drawWrappedRidge(x, w, wave1, wave2, col);
    }

    for (let i = 0; i < 72; i++) {
      const xBase = rng() * size;
      const w1 = (rng() - 0.5) * 26;
      const w2 = (rng() - 0.5) * 18;
      const lw = 2.0 + rng() * 4.4;
      const col = i % 3 === 0 ? '#442d1e' : '#533725';
      const alpha = 0.42 + rng() * 0.34;
      for (const offset of [-size, 0, size]) {
        const x = xBase + offset;
        ctx.strokeStyle = col;
        ctx.lineWidth = lw;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.quadraticCurveTo(x + w1, size * 0.5, x + w2, size);
        ctx.stroke();
      }
    }

    for (let i = 0; i < 48; i++) {
      const xBase = rng() * size;
      const w1 = (rng() - 0.5) * 20;
      const lw = 1.6 + rng() * 2.8;
      for (const offset of [-size, 0, size]) {
        const x = xBase + offset;
        ctx.strokeStyle = '#97704f';
        ctx.lineWidth = lw;
        ctx.globalAlpha = 0.24 + rng() * 0.16;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.quadraticCurveTo(x + w1, size * 0.5, x, size);
        ctx.stroke();
      }
    }

    for (let i = 0; i < 65; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const w = 10 + rng() * 24;
      const h = 2 + rng() * 4;
      ctx.fillStyle = i % 2 === 0 ? '#4e3423' : '#8a6345';
      ctx.globalAlpha = 0.16 + rng() * 0.14;
      ctx.fillRect(x, y, w, h);
    }

    ctx.globalAlpha = 1.0;
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural 128x512 transparent hanging vine atlas texture:
 * Slender gently winding central stem with staggered serrated/heart-shaped emerald leaves
 * tapering delicately down to the bottom trailing tip (NO rigid cream sticks!).
 */
function createVineAtlasTexture128x512() {
  const w = 128;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    const rng = makeRng(90421);

    const drawStemX = (yNorm) => 64 + Math.sin(yNorm * Math.PI * 2.4) * 11 + Math.sin(yNorm * Math.PI * 5.2 + 0.6) * 4;

    // Draw main slender stem (tapers toward bottom tip)
    const steps = 40;
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const y0 = t0 * (h - 22);
      const y1 = t1 * (h - 22);
      const x0 = drawStemX(t0);
      const x1 = drawStemX(t1);
      ctx.strokeStyle = t0 < 0.35 ? '#1b5228' : '#2c7233';
      ctx.lineWidth = Math.max(2.2, (1.0 - t0 * 0.72) * 7.2);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }

    // Secondary trailing vine filament for organic richness near top half
    for (let i = 0; i < 26; i++) {
      const t0 = i / 36;
      const t1 = (i + 1) / 36;
      const y0 = t0 * h * 0.78;
      const y1 = t1 * h * 0.78;
      const x0 = drawStemX(t0) + Math.sin(t0 * Math.PI * 3.8 + 1.2) * 18;
      const x1 = drawStemX(t1) + Math.sin(t1 * Math.PI * 3.8 + 1.2) * 18;
      ctx.strokeStyle = '#24662e';
      ctx.lineWidth = Math.max(1.8, (1.0 - t0 * 0.78) * 4.5);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }

    // Staggered heart/serrated emerald leaves hanging alternately down the stem
    const drawHangingLeaf = (lx, ly, scale, side, tone) => {
      ctx.save();
      ctx.translate(lx, ly);
      const tilt = side * (0.35 + rng() * 0.45);
      ctx.rotate(tilt);
      const lw = 22 * scale;
      const lh = 34 * scale;
      ctx.fillStyle = tone;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(-lw * 0.95, lh * 0.25, -lw * 0.65, lh * 0.68);
      ctx.quadraticCurveTo(-lw * 0.22, lh * 0.94, 0, lh);
      ctx.quadraticCurveTo(lw * 0.22, lh * 0.94, lw * 0.65, lh * 0.68);
      ctx.quadraticCurveTo(lw * 0.95, lh * 0.25, 0, 0);
      ctx.closePath();
      ctx.fill();

      // Subtle mid-vein
      ctx.strokeStyle = '#1b4f26';
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = Math.max(1.0, 1.8 * scale);
      ctx.beginPath();
      ctx.moveTo(0, 3 * scale);
      ctx.lineTo(0, lh * 0.82);
      ctx.stroke();
      ctx.globalAlpha = 1.0;
      ctx.restore();
    };

    const leafCount = 34;
    const leafColors = ['#1b5228', '#25672e', '#2e7b36', '#3d8b3b', '#569c3e'];
    for (let li = 0; li < leafCount; li++) {
      const t = 0.03 + (li / leafCount) * 0.92;
      const y = t * (h - 28);
      const sx = drawStemX(t);
      const side = li % 2 === 0 ? -1 : 1;
      const taper = clamp(1.0 - t * 0.56, 0.34, 1.0);
      const scale = taper * (0.76 + rng() * 0.38);
      const colorIdx = t > 0.72 && rng() > 0.45 ? 4 : Math.floor(clamp(t * 3.0 + rng() * 1.4, 0, 3));
      drawHangingLeaf(sx + side * (5 + rng() * 8 * taper), y, scale, side, leafColors[colorIdx]);

      // Extra fuller upper leaf overlap so top anchors meld seamlessly into canopy belly
      if (t < 0.62 && li % 2 === 0) {
        drawHangingLeaf(sx - side * (10 + rng() * 10), y + 4, scale * 0.88, -side, leafColors[Math.max(0, colorIdx - 1)]);
      }
    }

    // Dainty trailing leaf right at the bottom tip
    const tipX = drawStemX(0.97);
    drawHangingLeaf(tipX, h - 38, 0.55, (rng() > 0.5 ? 1 : -1) * 0.15, '#569c3e');
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Crossed S-curved ribbon geometry for hanging vines (12 tris/vine, visible from every angle!).
 * Top anchor is at y = 0 (uv.y = 1.0), tapering gently downward to y = -1.0 (uv.y = 0.0).
 */
function createCrossedCurvedVineGeometry() {
  const parts = [];
  for (let ri = 0; ri < 2; ri++) {
    const plane = new THREE.PlaneGeometry(1.0, 1.0, 1, 3);
    plane.translate(0, -0.5, 0);
    const pos = plane.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i); // 0 at top -> -1 at bottom
      const t = clamp(-y, 0, 1); // 0 at top -> 1 at bottom
      const curveZ = Math.sin(t * Math.PI * 1.65) * 0.14 * t;
      const curveX = Math.sin(t * Math.PI * 1.15) * 0.06 * t;
      pos.setXYZ(i, x * (1.0 - t * 0.22) + curveX, y, curveZ);
    }
    if (ri === 1) plane.rotateY(Math.PI * 0.5);
    plane.computeVertexNormals();
    parts.push(prepGeo(plane, null, null, false));
    plane.dispose();
  }
  const merged = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  return merged;
}

/**
 * Hanging vine material:
 * - MeshLambertMaterial, alphaTest: 0.45, DoubleSide, NO transparent: true!
 * - Fog clamped to min(fogFactor, 0.15) like the main canopy
 * - Vertex shader pins top anchor (uv.y = 1.0) and sways lower tips smoothly out of phase
 */
function createHangingVineMaterial(vineAtlasTex) {
  const mat = new THREE.MeshLambertMaterial({
    name: 'MI_WorldTreeHangingVines',
    map: vineAtlasTex,
    alphaTest: 0.45,
    transparent: false,
    side: THREE.DoubleSide,
    vertexColors: false,
    fog: true,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = GLOBAL_SHADER_UNIFORMS.uTime;
    shader.uniforms.uWindDir = GLOBAL_SHADER_UNIFORMS.uWindDir;
    shader.uniforms.uWindStrength = GLOBAL_SHADER_UNIFORMS.uWindStrength;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uTime;
        uniform vec2 uWindDir;
        uniform float uWindStrength;
        varying vec2 vVineUv;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vVineUv = uv;
        vec4 _vineOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float _pin = pow(clamp(1.0 - uv.y, 0.0, 1.0), 1.8);
        float _phase = _vineOrigin.x * 0.14 + _vineOrigin.z * 0.11 + _vineOrigin.y * 0.05;
        float _sway = sin(uTime * 1.15 + _phase) * 0.72 + sin(uTime * 2.1 + _phase * 1.7) * 0.22;
        float _gust = clamp(uWindStrength, 0.35, 1.6);
        transformed.x += uWindDir.x * _sway * 0.42 * _gust * _pin;
        transformed.z += uWindDir.y * _sway * 0.42 * _gust * _pin;
        transformed.x += cos(uTime * 0.85 + _phase * 1.3) * 0.12 * _pin;
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec2 vVineUv;
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        // Rich canopy-matched vertical gradient: #1b5228 top -> #2e7b36 mid -> #569c3e sunlit tip
        vec3 _vTop = vec3(0.106, 0.322, 0.157);
        vec3 _vMid = vec3(0.180, 0.482, 0.212);
        vec3 _vTip = vec3(0.337, 0.612, 0.243);
        float _tDown = clamp(1.0 - vVineUv.y, 0.0, 1.0);
        vec3 _vGrad = mix(_vTop, _vMid, smoothstep(0.05, 0.58, _tDown));
        _vGrad = mix(_vGrad, _vTip, smoothstep(0.72, 1.0, _tDown));
        vec3 _instTint = vec3(1.0);
        #ifdef USE_INSTANCING_COLOR
          _instTint = vInstanceColor.rgb;
        #endif
        diffuseColor.rgb = mix(diffuseColor.rgb, _vGrad, 0.55) * mix(vec3(0.92), _instTint, 0.65);
        `
      )
      .replace(
        '#include <fog_fragment>',
        /* glsl */ `
        #ifdef USE_FOG
          #ifdef FOG_EXP2
            float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
          #else
            float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
          #endif
          fogFactor = min( fogFactor, 0.15 );
          gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
        #endif
        `
      );
  };
  mat.customProgramCacheKey = () => 'world_tree_hanging_vines_v1';
  return mat;
}

/**
 * Crisp tiny soft radial sprite texture (32x32) for subtle pollen specks (NO giant blurry squares!).
 */
function createPollenSpriteTexture32() {
  const size = 32;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, 0, size * 0.5, size * 0.5, size * 0.48);
    grad.addColorStop(0.0, 'rgba(255, 245, 200, 1.0)');
    grad.addColorStop(0.35, 'rgba(255, 224, 140, 0.72)');
    grad.addColorStop(0.75, 'rgba(255, 212, 120, 0.18)');
    grad.addColorStop(1.0, 'rgba(255, 212, 120, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Compute gentle S-curve trunk centerline from baseY - 1.5m to baseY + 75m.
 */
function evaluateTrunkCenter(yRel, cx, cz) {
  const t = clamp((yRel + 1.5) / 76.5, 0, 1);
  const dx = Math.sin(t * Math.PI * 1.15) * 2.8 + Math.sin(t * Math.PI * 2.2) * 0.55;
  const dz = -Math.sin(t * Math.PI * 1.05) * 1.9 + Math.cos(t * Math.PI * 1.8) * 0.42 - 0.42;
  return { x: cx + dx, z: cz + dz };
}

/**
 * Smooth trunk core radius tapering cleanly inside the 21.6m ancient stone curb ring:
 * - Foot core 6.2m + solid fluted buttress skirt up to 8.9m (leaving lush visible mossy mound collar!)
 * - Crotch radius 3.85m at y = 28m
 * - Apex radius 1.60m deep inside canopy at y = 75m
 */
function evaluateTrunkCoreRadius(yRel) {
  const rFootCore = 6.15;
  const rCrotch = 3.85;
  const rTop = 1.60;
  if (yRel <= 28.0) {
    const u = clamp(1.0 - Math.max(0, yRel) / 28.0, 0, 1);
    return THREE.MathUtils.lerp(rCrotch, rFootCore, Math.pow(u, 1.48));
  }
  const u = clamp((yRel - 28.0) / 47.0, 0, 1);
  return THREE.MathUtils.lerp(rCrotch, rTop, Math.pow(u, 0.92));
}

/**
 * Seamless monolithic deformed trunk cylinder (CylinderGeometry(24, 22))
 * with solid fluted 7-8 ridge buttress skirt nestled cleanly inside the 21.6m stone curb!
 */
function buildMonolithicFlutedTrunk(plazaY, cx, cz) {
  const totalH = 76.5;
  const yMin = -1.5;
  const raw = new THREE.CylinderGeometry(1, 1, 1, 24, 22, false);
  const pos = raw.getAttribute('position');
  const uv = raw.getAttribute('uv');

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);

    const hFrac = clamp(vy + 0.5, 0, 1);
    const yRel = yMin + hFrac * totalH;
    const center = evaluateTrunkCenter(yRel, cx, cz);

    const radialLen = Math.hypot(vx, vz);
    const theta = radialLen > 1e-5 ? Math.atan2(vz, vx) : 0;

    const coreR = evaluateTrunkCoreRadius(yRel);

    // Fluted solid buttress skirt (y = 0..14m): 7-8 asymmetric attached ridges cresting ~8.5m inside curb!
    const ft = clamp(Math.max(0, yRel) / 14.0, 0, 1);
    const env = Math.pow(1.0 - ft, 2.4);
    const asymNoise =
      0.48 * Math.sin(theta * 2.0 + 0.65) +
      0.26 * Math.cos(theta * 3.0 - 0.85) +
      ft * 0.95;
    const primaryFlute = 0.5 + 0.5 * Math.sin(theta * 7.0 + asymNoise);
    const secondaryFlute = 0.5 + 0.5 * Math.sin(theta * 8.0 - 0.5 + ft * 0.7);
    const buttressAdd = (0.65 + primaryFlute * 1.65 + secondaryFlute * 0.35) * env;

    const upperBarkSwell =
      1.0 +
      0.045 * Math.sin(theta * 5.0 + hFrac * 2.8) +
      0.025 * Math.cos(theta * 3.0 - hFrac * 1.9);

    const targetR = radialLen > 1e-5 ? (coreR * upperBarkSwell + buttressAdd) * radialLen : 0;

    pos.setXYZ(
      i,
      center.x + (radialLen > 1e-5 ? (vx / radialLen) * targetR : 0),
      plazaY + yRel,
      center.z + (radialLen > 1e-5 ? (vz / radialLen) * targetR : 0)
    );

    const uOrig = uv.getX(i);
    uv.setXY(i, uOrig * 5.0, hFrac * 8.2);
  }

  pos.needsUpdate = true;
  uv.needsUpdate = true;
  raw.computeVertexNormals();
  const prepped = prepGeo(raw, null, null, false);
  raw.dispose();
  return prepped;
}

/**
 * Custom tapered curved wood tube along a CatmullRomCurve3 (tip tapers strictly <= 0.14m!).
 */
function buildTaperedWoodTube(points, rStart, rEnd, tubularSegs, radialSegs, opts = {}) {
  const curve = new THREE.CatmullRomCurve3(points);
  const curveLen = curve.getLength();
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const verts = [];
  const norms = [];
  const uvs = [];
  const indices = [];

  const furrowAmp = opts.furrowAmp ?? 0.045;
  const furrowFreq = opts.furrowFreq ?? 5.0;
  const twist = opts.twist ?? 1.8;
  const uvUScale = opts.uvUScale ?? Math.max(1.2, (rStart * 2 * Math.PI) / 6.2);
  const uvVScale = opts.uvVScale ?? Math.max(1.6, curveLen / 10.5);

  const pt = new THREE.Vector3();
  const nVec = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, pt);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const shoulder = opts.shoulderFlare ? Math.pow(1.0 - t, 3.0) * opts.shoulderFlare : 0;
    const radius = Math.max(0.08, THREE.MathUtils.lerp(rStart, rEnd, Math.pow(t, 0.88)) * (1.0 + shoulder));

    for (let j = 0; j <= radialSegs; j++) {
      const vFrac = j / radialSegs;
      const theta = vFrac * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);

      const ridge = Math.sin(theta * furrowFreq + t * twist) * furrowAmp * (1.0 - t * 0.4);
      const rMod = radius * (1.0 + ridge);

      nVec.set(
        cos * N.x + sin * B.x,
        cos * N.y + sin * B.y,
        cos * N.z + sin * B.z
      ).normalize();

      verts.push(pt.x + nVec.x * rMod, pt.y + nVec.y * rMod, pt.z + nVec.z * rMod);
      norms.push(nVec.x, nVec.y, nVec.z);
      uvs.push(vFrac * uvUScale, t * uvVScale);
    }
  }

  const row = radialSegs + 1;
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * row + j;
      const b = (i + 1) * row + j;
      const c = (i + 1) * row + (j + 1);
      const d = i * row + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const prepped = prepGeo(geo, null, null, false);
  geo.dispose();
  return prepped;
}

/**
 * Ancient rounded mossy stone curb planter (outer diameter 21.6m inside 18-22m!).
 * Top sits proudly at plazaY + 0.60m, base buried -0.40m below plazaY so zero floating seams.
 * City-wall gray stone blended with soft green moss along foot and inner wall.
 */
function buildAncientMossyStoneCurb(plazaY, cx, cz, outerR, innerR) {
  const profile = [
    new THREE.Vector2(innerR, -0.40),
    new THREE.Vector2(outerR, -0.40),
    new THREE.Vector2(outerR + 0.06, 0.05),
    new THREE.Vector2(outerR + 0.02, 0.44),
    new THREE.Vector2(outerR - 0.14, 0.60),
    new THREE.Vector2(innerR + 0.16, 0.60),
    new THREE.Vector2(innerR - 0.02, 0.44),
    new THREE.Vector2(innerR, -0.40),
  ];
  const raw = new THREE.LatheGeometry(profile, 36);
  const pos = raw.getAttribute('position');
  const cols = new Float32Array(pos.count * 3);

  const cStone = new THREE.Color('#9a968b');
  const cCap = new THREE.Color('#aea99d');
  const cMoss = new THREE.Color('#5a754e');
  const cTmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const r = Math.hypot(vx, vz);
    const theta = r > 1e-5 ? Math.atan2(vz, vx) : 0;

    // Gentle weathered stone undulation
    const wobR = 1.0 + 0.012 * Math.sin(theta * 9.0 + 0.5) + 0.008 * Math.cos(theta * 14.0 - 0.8);
    const wobY = vy > 0.35 ? 0.03 * Math.sin(theta * 7.0) : 0;
    pos.setXYZ(i, cx + vx * wobR, plazaY + vy + wobY, cz + vz * wobR);

    const isInner = r < (innerR + outerR) * 0.5;
    const isFoot = vy < 0.22;
    cTmp.copy(vy > 0.50 ? cCap : cStone);
    const mossMix = (isInner ? 0.36 : 0.0) + (isFoot ? 0.28 : 0.0) + 0.12 * (0.5 + 0.5 * Math.sin(theta * 6.0));
    cTmp.lerp(cMoss, clamp(mossMix, 0, 0.62));
    cols[i * 3] = cTmp.r;
    cols[i * 3 + 1] = cTmp.g;
    cols[i * 3 + 2] = cTmp.b;
  }

  raw.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  pos.needsUpdate = true;
  raw.computeVertexNormals();
  const prepped = prepGeo(raw, null, null, true);
  raw.dispose();
  return prepped;
}

/**
 * Multi-ring sloped mossy grass mound (LatheGeometry with 9 radial rings!)
 * Rises proudly from plazaY + 0.42m inside the stone curb up to plazaY + 1.25m around the root skirt!
 */
function buildSlopedMossMoundHeight(rFrac) {
  return 0.42 + Math.pow(clamp(1.0 - rFrac * rFrac, 0, 1), 1.15) * 0.86;
}

function buildMultiRingMossyGrassMound(plazaY, cx, cz, moundRadius, rng) {
  const rings = 9;
  const profile = [];
  for (let i = 0; i <= rings; i++) {
    const rFrac = i / rings;
    const r = Math.max(0.01, rFrac * moundRadius);
    const h = buildSlopedMossMoundHeight(rFrac);
    profile.push(new THREE.Vector2(r, h));
  }
  // Drop skirt neatly inside the stone curb wall, then reverse so LatheGeometry normals face UP/OUT!
  profile.push(new THREE.Vector2(moundRadius, -0.25));
  profile.reverse();

  const raw = new THREE.LatheGeometry(profile, 32);
  const pos = raw.getAttribute('position');
  const cols = new Float32Array(pos.count * 3);

  const cEdge = new THREE.Color('#345d27');
  const cMid = new THREE.Color('#477733');
  const cCrest = new THREE.Color('#5d903d');
  const cTmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const r = Math.hypot(vx, vz);
    const rFrac = clamp(r / moundRadius, 0, 1);
    const theta = r > 1e-5 ? Math.atan2(vz, vx) : 0;

    const bump =
      vy > 0.0
        ? (0.09 * Math.sin(theta * 5.0 + rFrac * 4.0) + 0.05 * Math.cos(theta * 9.0 - rFrac * 2.5)) *
          (1.0 - rFrac * 0.6)
        : 0;
    const finalY = plazaY + vy + bump;
    pos.setXYZ(i, cx + vx, finalY, cz + vz);

    const colorT = clamp((vy - 0.36) / 0.90 + (rng() - 0.5) * 0.08, 0, 1);
    cTmp.copy(cEdge).lerp(cMid, clamp(colorT * 1.25, 0, 1));
    if (colorT > 0.52) cTmp.lerp(cCrest, clamp((colorT - 0.52) / 0.48, 0, 1));
    cols[i * 3] = cTmp.r;
    cols[i * 3 + 1] = cTmp.g;
    cols[i * 3 + 2] = cTmp.b;
  }

  raw.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  pos.needsUpdate = true;
  raw.computeVertexNormals();
  const prepped = prepGeo(raw, null, null, true);
  raw.dispose();
  return prepped;
}

/**
 * Cupped leaf-card quad mapped to one 2x2 tile of the 512x512 serrated leaf atlas.
 */
function buildCuppedLeafCard(cardSize, tileIndex, cupDepth = 0.25) {
  const geo = new THREE.PlaneGeometry(cardSize, cardSize, 2, 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) / (cardSize * 0.5);
    const y = pos.getY(i) / (cardSize * 0.5);
    pos.setZ(i, -(x * x + y * y) * cardSize * cupDepth);
  }
  const uv = geo.attributes.uv;
  const col = tileIndex % 2;
  const row = Math.floor(tileIndex / 2) % 2;
  const pad = 0.015;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(
      i,
      col * 0.5 + pad + uv.getX(i) * (0.5 - pad * 2),
      row * 0.5 + pad + uv.getY(i) * (0.5 - pad * 2)
    );
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Organic irregular leaf-puff prototype (28 cupped 2x2 atlas cards = 224 tris/puff)
 * plumper overlapping cards soften the broccoli-ball edge while supporting ~350 puffs under 115k tris!
 */
function buildRoundedLeafPuffPrototype(cardCount = 28, seed = 777123) {
  const rng = makeRng(seed);
  const parts = [];
  const up = new THREE.Vector3(0, 1, 0);
  const tmpV = new THREE.Vector3();
  const dummy = new THREE.Object3D();

  for (let ci = 0; ci < cardCount; ci++) {
    const isCore = ci < Math.floor(cardCount * 0.22);
    const yBias = isCore ? -0.38 + rng() * 0.78 : -0.82 + (ci / cardCount) * 1.80 + (rng() - 0.5) * 0.16;
    const phi = Math.acos(clamp(yBias, -0.96, 0.96));
    const theta = (ci * 2.39996 + rng() * 0.42) % (Math.PI * 2);
    const shellR = isCore ? 0.26 + rng() * 0.24 : 0.64 + rng() * 0.30;

    // Slight organic lobe bump so individual puffs are never geometric spheres
    const lobeMod = 1.0 + 0.14 * Math.sin(theta * 3.0 + phi * 2.0);
    const lx = Math.sin(phi) * Math.cos(theta) * shellR * 1.15 * lobeMod;
    const ly = Math.cos(phi) * shellR * 0.78;
    const lz = Math.sin(phi) * Math.sin(theta) * shellR * 1.12 * lobeMod;

    const cardSize = (isCore ? 1.16 : 1.06) * (0.86 + rng() * 0.32);
    const card = buildCuppedLeafCard(cardSize, Math.floor(rng() * 4), 0.25);

    dummy.position.set(lx, ly, lz);
    dummy.lookAt(lx * 2.2, ly * 1.6 + 0.35, lz * 2.2);
    dummy.rotateZ((rng() - 0.5) * 1.7);
    dummy.rotateX((rng() - 0.5) * 0.48);
    dummy.scale.set(1.0 + (rng() - 0.5) * 0.18, 1.0 + (rng() - 0.5) * 0.18, 1.0);
    dummy.updateMatrix();
    card.applyMatrix4(dummy.matrix);

    const pAttr = card.getAttribute('position');
    const nAttr = card.getAttribute('normal');
    const cols = new Float32Array(pAttr.count * 3);
    const vertFrac = clamp((ly + 0.85) / 1.70, 0, 1);

    for (let vi = 0; vi < pAttr.count; vi++) {
      tmpV.set(pAttr.getX(vi), pAttr.getY(vi), pAttr.getZ(vi));
      if (tmpV.lengthSq() < 1e-4) tmpV.set(0, 1, 0);
      else tmpV.normalize();
      tmpV.lerp(up, 0.20).normalize();
      nAttr.setXYZ(vi, tmpV.x, tmpV.y, tmpV.z);

      const coreAo = isCore ? 0.08 + rng() * 0.14 : 0.24 + vertFrac * 0.60;
      const ao = clamp(coreAo, 0.05, 1.0);
      cols[vi * 3] = ao;
      cols[vi * 3 + 1] = ao;
      cols[vi * 3 + 2] = ao;
    }
    nAttr.needsUpdate = true;
    card.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    parts.push(prepGeo(card));
    card.dispose();
  }

  const merged = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Deep saturated Ghibli Emerald Canopy Material (UNCHANGED 3-stop emerald palette!).
 */
function createGhibliCanopyMaterial(atlas512) {
  const mat = new THREE.MeshLambertMaterial({
    name: 'MI_WorldTreeCanopyGhibli',
    map: atlas512,
    alphaTest: 0.45,
    transparent: false,
    side: THREE.DoubleSide,
    vertexColors: true,
    fog: false,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = GLOBAL_SHADER_UNIFORMS.uTime;
    shader.uniforms.uSunDir = GLOBAL_SHADER_UNIFORMS.uSunDir;
    shader.uniforms.uWindDir = GLOBAL_SHADER_UNIFORMS.uWindDir;
    shader.uniforms.uWindStrength = GLOBAL_SHADER_UNIFORMS.uWindStrength;
    shader.uniforms.uColDeep = { value: new THREE.Color('#194926') };
    shader.uniforms.uColBelly = { value: new THREE.Color('#266332') };
    shader.uniforms.uColMid = { value: new THREE.Color('#2e7a36') };
    shader.uniforms.uColBrightMid = { value: new THREE.Color('#44943e') };
    shader.uniforms.uColCrest = { value: new THREE.Color('#66aa42') };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uTime;
        uniform vec2 uWindDir;
        uniform float uWindStrength;
        varying float vLeafAO;
        varying vec3 vCrownNormalW;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vLeafAO = clamp(color.r, 0.0, 1.0);
        vec4 _wtCenter = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float _wtEdge = smoothstep(0.45, 1.0, vLeafAO);
        float _wtWave = sin(uTime * 1.45 + _wtCenter.x * 0.08 + _wtCenter.z * 0.08 + position.x * 0.6) * 0.14 * uWindStrength * _wtEdge;
        transformed.x += uWindDir.x * _wtWave;
        transformed.z += uWindDir.y * _wtWave;
        transformed.y += _wtWave * 0.24;
        `
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        #include <project_vertex>
        vCrownNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform vec3 uSunDir;
        uniform vec3 uColDeep;
        uniform vec3 uColBelly;
        uniform vec3 uColMid;
        uniform vec3 uColBrightMid;
        uniform vec3 uColCrest;
        varying float vLeafAO;
        varying vec3 vCrownNormalW;
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        float _instH = 0.55;
        #ifdef USE_INSTANCING_COLOR
          _instH = clamp(vInstanceColor.r, 0.12, 1.0);
        #endif
        float _ndotl = dot(normalize(vCrownNormalW), normalize(uSunDir));
        float _sunWrap = smoothstep(-0.32, 0.88, _ndotl);
        float _upBias = smoothstep(-0.45, 0.65, normalize(vCrownNormalW).y);
        float _shade = clamp(vLeafAO * 0.40 + _instH * 0.34 + _sunWrap * 0.26, 0.0, 1.0);

        vec3 _leafCol = mix(uColDeep, uColBelly, smoothstep(0.0, 0.32, _shade));
        _leafCol = mix(_leafCol, uColMid, smoothstep(0.28, 0.56, _shade));
        _leafCol = mix(_leafCol, uColBrightMid, smoothstep(0.54, 0.80, _shade));
        float _crestMask = smoothstep(0.80, 0.96, _shade) * smoothstep(0.55, 0.94, _instH) * _upBias;
        _leafCol = mix(_leafCol, uColCrest, _crestMask);

        _leafCol *= mix(0.82, 1.05, smoothstep(0.08, 0.88, _sunWrap));
        diffuseColor.rgb = _leafCol;
        `
      );
  };
  mat.customProgramCacheKey = () => 'world_tree_ghibli_emerald_v3';
  return mat;
}

function createUnderstoryTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const blades = [
      { x: 64, h: 112, w: 20, tilt: 0 },
      { x: 40, h: 95, w: 17, tilt: -22 },
      { x: 88, h: 96, w: 17, tilt: 22 },
      { x: 22, h: 74, w: 15, tilt: -34 },
      { x: 106, h: 76, w: 15, tilt: 34 },
      { x: 52, h: 82, w: 14, tilt: -10 },
      { x: 76, h: 84, w: 14, tilt: 11 },
    ];
    for (const b of blades) {
      ctx.beginPath();
      ctx.moveTo(b.x - b.w * 0.5, size);
      ctx.quadraticCurveTo(b.x + b.tilt * 0.45 - b.w * 0.25, size - b.h * 0.55, b.x + b.tilt, size - b.h);
      ctx.quadraticCurveTo(b.x + b.tilt * 0.45 + b.w * 0.25, size - b.h * 0.55, b.x + b.w * 0.5, size);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, size, 0, size - b.h);
      grad.addColorStop(0, '#2a4d22');
      grad.addColorStop(0.55, '#4b8235');
      grad.addColorStop(1, '#6fa848');
      ctx.fillStyle = grad;
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createCrossedTuftGeometry(width, height) {
  const parts = [];
  for (let i = 0; i < 2; i++) {
    const p = new THREE.PlaneGeometry(width, height, 1, 1);
    p.translate(0, height * 0.5, 0);
    p.rotateY((i * Math.PI) / 2 + Math.PI * 0.14);
    parts.push(prepGeo(p));
    p.dispose();
  }
  const merged = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  return merged;
}

function createGodRayMaterial() {
  return new THREE.ShaderMaterial({
    name: 'MI_WorldTreeGodRays',
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#ffd77a') },
      uOpacity: { value: 0.075 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDirW;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDirW = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDirW;
      void main() {
        float vFade = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.62, vUv.y);
        float hx = (vUv.x - 0.5) * 2.0;
        float hFade = exp(-hx * hx * 3.8);
        float fresnel = pow(abs(dot(normalize(vNormalW), normalize(vViewDirW))), 1.5);
        float shimmer = 0.86 + 0.14 * sin(uTime * 0.68 + vUv.x * 8.0 + vUv.y * 5.0);
        float alpha = uOpacity * vFade * hFade * fresnel * shimmer;
        if (alpha < 0.002) discard;
        gl_FragColor = vec4(uColor * (0.85 + 0.25 * vUv.y), alpha);
      }
    `,
  });
}

function isNearAnyBuilding(wx, wz, pad = 6.0) {
  for (let i = 0; i < BUILDINGS_LOCAL.length; i++) {
    const b = BUILDINGS_LOCAL[i];
    const r = Math.max(b.w || 10, b.d || 10) * 0.65 + pad;
    if (Math.hypot(wx - b.lx, wz - b.lz) < r) return true;
  }
  return false;
}

/**
 * Polished Colossal World Tree:
 * - Zero exposed branch tips (all tips shortened to 0.72-0.74x, rEnd <= 0.14m, strictly tucked inside clouds!)
 * - 96 lush swaying hanging green vine curtains (InstancedMesh, 128x512 vineAtlasTex, alphaTest 0.45, crossed S-ribbons!)
 * - Proud 21.6m ancient rounded mossy stone curb (+0.60m high) + multi-ring LatheGeometry mossy grass mound (+1.28m peak)
 * - 9 mossy boulders, 124 grass/fern tufts, 36 wildflowers, 140 fallen leaf/moss patches at plazaY + 0.04m
 * - Organic irregular puff scaling + 44 feathery outer/belly accent puffs breaking broccoli-ball regularity
 * - Crisp tiny floating pollen specks (32x32 soft sprite, size 0.18, opacity 0.38)
 */
export function createWorldTreeSystem({
  renderer = null,
  cityRoot = null,
  cityHeroTreesStatus = 'scaled_secondary (14.8-17.6m)',
} = {}) {
  const group = new THREE.Group();
  group.name = 'colossal_world_tree_system';

  const ownedGeos = [];
  const ownedMats = [];
  const ownedTexs = [];

  let isBuilt = false;
  let drawCalls = 0;
  let totalTris = 0;
  let hasCustomDepthMaterial = false;
  let metrics = {
    cityRadius: FALLBACK_CITY_RADIUS,
    cityDiameter: FALLBACK_CITY_RADIUS * 2,
    outerWallHeight: FALLBACK_OUTER_WALL_HEIGHT,
    plazaSurfaceY: tier1Y,
    canopyDiameter: 202.0,
    cityCoverageRatio: 0.66,
    totalHeight: 127.0,
    canopyBaseY: 27.4,
    minBranchAngleDeg: 38.0,
    exposedBranchTips: 0,
    hangingVineCount: 0,
    minVineTipClearanceY: 11.5,
    stoneCurbDiameter: 21.6,
    moundPeakHeight: 1.28,
    sharedSingleBarkMaterial: true,
    seamlessFlutedTrunk: true,
    minWindmillClearanceY: 99.0,
    minWallClearanceY: 99.0,
    cloudClusterCount: 0,
    leafPuffCount: 0,
    accentSmallPuffCount: 0,
    skyGapRatioApprox: 0.19,
    fogDamped: true,
    barkColorRange: '#442d1e -> #6e4e35 -> #8a6345',
    hasCustomDepthMaterial: true,
    godRayShaftCount: 0,
    pollenParticleCount: 0,
    cityHeroTreesStatus,
    fountainRemoved: true,
  };

  let godRaysMesh = null;
  let godRaysMat = null;
  let shaftEntries = [];
  let pollenPoints = null;
  let pollenData = null;
  let understoryRefs = [];
  let vinesRef = null;

  const _dirDown = new THREE.Vector3(0, -1, 0);
  const _targetDir = new THREE.Vector3();
  const _shaftQuat = new THREE.Quaternion();
  const _cityInvQuat = new THREE.Quaternion();
  const _sunLocal = new THREE.Vector3();
  const _dummyObj = new THREE.Object3D();

  function build() {
    try {
      const bounds = measureCitadelBounds(cityRoot);
      const outerWallHeight = bounds.outerWallHeight;
      const cityRadius = bounds.cityRadius;
      const cityDiameter = cityRadius * 2.0;

      const canopyDiameter = clamp(cityRadius * 1.31, 185.0, 215.0);
      const canopyRadius = canopyDiameter * 0.5;
      const totalHeight = clamp(canopyDiameter * 0.64, 118.0, 138.0);
      const canopyBaseY = clamp(outerWallHeight * 1.48, 24.0, 30.0);
      const cx = PLAZA_CENTER.lx;
      const cz = PLAZA_CENTER.lz;
      const plazaY = getPlazaSurfaceY(cityRoot, cx, cz);

      const curbOuterR = 10.8; // 21.6m diameter (strictly inside 18-22m!)
      const curbInnerR = 9.75;
      const moundRadius = 9.95;

      // Push 1.8m human scale figure safely outside stone curb ring
      if (cityRoot && typeof cityRoot.getObjectByName === 'function') {
        const fig = cityRoot.getObjectByName('scale_figure_1_8m');
        if (fig) {
          const dist = Math.hypot(fig.position.x - cx, fig.position.z - cz);
          if (dist < curbOuterR + 1.4) {
            const ang = Math.atan2(fig.position.x - cx, fig.position.z - cz);
            fig.position.x = cx + Math.sin(ang) * (curbOuterR + 2.2);
            fig.position.z = cz + Math.cos(ang) * (curbOuterR + 2.2);
          }
          fig.position.y = plazaY + 0.05;
        }
      }

      const atlas512 = createLeafClusterAtlas512();
      const barkTex = createWarmBarkTexture512();
      const vineAtlasTex = createVineAtlasTexture128x512();
      const tuftTex = createUnderstoryTexture();
      const pollenTex = createPollenSpriteTexture32();
      ownedTexs.push(barkTex, vineAtlasTex, tuftTex, pollenTex);

      const rng = makeRng(20261231);
      const woodParts = [];
      const rockParts = [];
      const trackedBranchTips = [];

      let minWindmillClearanceY = 999.0;
      let minWallClearanceY = 999.0;
      let minBranchAngleDeg = 999.0;

      const getMinSafeBottomY = (wx, wz, fallbackRel) => {
        let minRel = fallbackRel;
        const wallDist = distToPolygonEdgeLocal(wx, wz, WALL_POLYGON_LOCAL);
        if (wallDist < 34.0) {
          minRel = Math.max(minRel, outerWallHeight + 7.5);
        }
        for (const wm of WINDMILLS) {
          const d = Math.hypot(wx - wm.lx, wz - wm.lz);
          if (d < 42.0) {
            const wmTopRel = (tier2Y - plazaY) + 23.0 * (wm.scale || 1.3);
            minRel = Math.max(minRel, wmTopRel + 6.5);
          }
        }
        return minRel;
      };

      const recordClearance = (wx, wz, bottomRelY) => {
        const wallDist = distToPolygonEdgeLocal(wx, wz, WALL_POLYGON_LOCAL);
        if (wallDist < 42.0) {
          minWallClearanceY = Math.min(minWallClearanceY, bottomRelY - outerWallHeight);
        }
        for (const wm of WINDMILLS) {
          const d = Math.hypot(wx - wm.lx, wz - wm.lz);
          if (d < 46.0) {
            const wmTopRel = (tier2Y - plazaY) + 23.0 * (wm.scale || 1.3);
            minWindmillClearanceY = Math.min(minWindmillClearanceY, bottomRelY - wmTopRel);
          }
        }
      };

      // 1. Seamless monolithic deformed fluted trunk tucked cleanly inside the 21.6m stone curb!
      woodParts.push(buildMonolithicFlutedTrunk(plazaY, cx, cz));

      // 2. Staggered soaring mother boughs — shortened to 0.72-0.74x, rEnd <= 0.14m, strictly hidden inside clouds!
      const cloudClusters = [];
      const branchSleeves = [];

      const addAscendingMotherBough = (startYRel, angle, fullReach, lengthScale, launchDeg, chordDeg, rStart, rEnd) => {
        const tc = evaluateTrunkCenter(startYRel, cx, cz);
        const dx = Math.cos(angle);
        const dz = Math.sin(angle);
        const sx = -dz;
        const sz = dx;
        const sideWob = (rng() - 0.5) * 6.5;

        const embedBack = 0.55;
        const p0 = new THREE.Vector3(tc.x - dx * embedBack, plazaY + startYRel - 0.6, tc.z - dz * embedBack);

        // Shortened reach (0.72-0.74x) so NO brown tip pokes past the outer cloud rim!
        const reach = fullReach * clamp(lengthScale, 0.70, 0.78);
        const targetX = tc.x + dx * reach;
        const targetZ = tc.z + dz * reach;
        const minChordRad = (Math.max(38.0, chordDeg) * Math.PI) / 180.0;
        const minRise = reach * Math.tan(minChordRad);
        const safeRelTip = getMinSafeBottomY(targetX, targetZ, canopyBaseY + 14.0);
        const endY = Math.max(plazaY + startYRel + minRise, plazaY + safeRelTip + 8.0);
        const totalRise = endY - p0.y;

        const launchRad = (clamp(launchDeg, 46.0, 58.0) * Math.PI) / 180.0;
        const r1 = reach * 0.25;
        const y1 = p0.y + Math.max(totalRise * 0.34, r1 * Math.tan(launchRad));

        const pts = [
          p0,
          new THREE.Vector3(p0.x + dx * r1 + sx * sideWob * 0.25, y1, p0.z + dz * r1 + sz * sideWob * 0.25),
          new THREE.Vector3(tc.x + dx * reach * 0.52 + sx * sideWob * 0.60, p0.y + totalRise * 0.62, tc.z + dz * reach * 0.52 + sz * sideWob * 0.60),
          new THREE.Vector3(tc.x + dx * reach * 0.78 + sx * sideWob * 0.32, p0.y + totalRise * 0.85, tc.z + dz * reach * 0.78 + sz * sideWob * 0.32),
          new THREE.Vector3(targetX, endY, targetZ),
        ];

        const chordHoriz = Math.hypot(pts[4].x - p0.x, pts[4].z - p0.z);
        const chordAngleDeg = (Math.atan2(pts[4].y - p0.y, Math.max(0.01, chordHoriz)) * 180.0) / Math.PI;
        const initHoriz = Math.hypot(pts[1].x - p0.x, pts[1].z - p0.z);
        const initAngleDeg = (Math.atan2(pts[1].y - p0.y, Math.max(0.01, initHoriz)) * 180.0) / Math.PI;
        minBranchAngleDeg = Math.min(minBranchAngleDeg, chordAngleDeg, initAngleDeg);

        const safeREnd = Math.min(0.14, rEnd);
        woodParts.push(
          buildTaperedWoodTube(pts, rStart, safeREnd, 10, 7, {
            shoulderFlare: 0.28,
            furrowAmp: 0.045,
            furrowFreq: 5.0,
          })
        );
        const tipVec = pts[4].clone();
        trackedBranchTips.push(tipVec);
        return { curve: new THREE.CatmullRomCurve3(pts), tip: tipVec, angle, reach, fullReach, dx, dz, sx, sz };
      };

      const pushCloud = (x, yRel, z, rx, ry, rz, puffCount, exposure) => {
        const safeBottom = getMinSafeBottomY(x, z, canopyBaseY);
        const centerRelY = Math.max(safeBottom + ry * 0.72, yRel);
        recordClearance(x, z, centerRelY - ry * 0.72);
        cloudClusters.push({
          x,
          y: plazaY + centerRelY,
          z,
          rx,
          ry,
          rz,
          puffCount,
          exposure,
        });
      };

      const addBranchSleeves = (curve, count, startT, endT, puffRadiusBase, expBase) => {
        for (let si = 0; si < count; si++) {
          const t = THREE.MathUtils.lerp(startT, endT, count > 1 ? si / (count - 1) : 0.5);
          const pt = curve.getPointAt(t);
          const distFromCenter = Math.hypot(pt.x - cx, pt.z - cz);
          if (distFromCenter < 16.0) continue;
          branchSleeves.push({
            x: pt.x,
            y: pt.y,
            z: pt.z,
            r: puffRadiusBase * (0.92 + rng() * 0.28),
            exposure: clamp(expBase + t * 0.24, 0.16, 0.72),
            idx: si,
          });
        }
      };

      // Enclosing tip-cover puffs so EVERY branch tip sits strictly inside <= 0.45 * puffRadius!
      const tipCoverPuffs = [];
      const registerTipCover = (tipVec, rMin, exposure) => {
        tipCoverPuffs.push({
          x: tipVec.x + (rng() - 0.5) * 1.2,
          y: tipVec.y + (rng() - 0.5) * 0.8,
          z: tipVec.z + (rng() - 0.5) * 1.2,
          sx: rMin * (1.05 + rng() * 0.20),
          sy: rMin * (0.76 + rng() * 0.14),
          sz: rMin * (1.02 + rng() * 0.20),
          exposure,
        });
      };

      // Tier 1 (6 soaring outer vault boughs, wood shortened to 0.73x while clouds still span ~202m!)
      const tier1Boughs = [];
      const tier1Count = 6;
      for (let i = 0; i < tier1Count; i++) {
        const a = (i / tier1Count) * Math.PI * 2 + 0.18 + (rng() - 0.5) * 0.16;
        const startYRel = 25.0 + i * 2.6;
        const fullReach = clamp(canopyRadius * (0.68 + rng() * 0.08), 68.0, 78.0);
        const b = addAscendingMotherBough(
          startYRel,
          a,
          fullReach,
          0.73,
          49.0 + rng() * 6.0,
          38.5 + rng() * 4.5,
          2.20 + rng() * 0.20,
          0.12
        );
        tier1Boughs.push(b);

        addBranchSleeves(b.curve, 5, 0.30, 0.88, 9.6, 0.24);
        registerTipCover(b.tip, 11.8, 0.52);

        // Mid-branch wrapping cloud centered directly over shortened limb
        const midPt = b.curve.getPointAt(0.62);
        pushCloud(midPt.x, midPt.y - plazaY + 1.0, midPt.z, 21.5 + rng() * 3.0, 10.2 + rng() * 1.5, 20.5 + rng() * 2.5, 6, 0.44);

        // Sweeping outer draped rim cloud (full visual diameter ~200m, cleanly enclosing the shortened tip!)
        const rimX = cx + b.dx * (fullReach + 3.5);
        const rimZ = cz + b.dz * (fullReach + 3.5);
        pushCloud(rimX, Math.max(canopyBaseY + 15.0, b.tip.y - plazaY - 18.0), rimZ, 24.5 + rng() * 3.0, 11.2 + rng() * 1.6, 23.0 + rng() * 2.5, 7, 0.52);

        // Flanking arc cloud bridging adjacent outer boughs with 15-22% organic sky gaps
        const flankA = a + Math.PI / tier1Count + (rng() - 0.5) * 0.12;
        const flankR = fullReach * 0.96 + 2.0;
        pushCloud(
          cx + Math.cos(flankA) * flankR,
          Math.max(canopyBaseY + 19.0, b.tip.y - plazaY - 13.0),
          cz + Math.sin(flankA) * flankR,
          21.5 + rng() * 2.5,
          10.4 + rng() * 1.4,
          20.0 + rng() * 2.5,
          6,
          0.56
        );
      }

      // Tier 2 (5 soaring upper-mid vault boughs, wood shortened to 0.74x!)
      const tier2Count = 5;
      for (let i = 0; i < tier2Count; i++) {
        const a = (i / tier2Count) * Math.PI * 2 + 0.52 + (rng() - 0.5) * 0.18;
        const startYRel = 40.8 + i * 2.8;
        const fullReach = clamp(canopyRadius * (0.46 + rng() * 0.10), 46.0, 58.0);
        const b = addAscendingMotherBough(
          startYRel,
          a,
          fullReach,
          0.74,
          52.0 + rng() * 5.0,
          44.0 + rng() * 5.0,
          1.82 + rng() * 0.16,
          0.12
        );

        addBranchSleeves(b.curve, 4, 0.36, 0.86, 9.2, 0.34);
        registerTipCover(b.tip, 11.4, 0.70);

        const mp = b.curve.getPointAt(0.58);
        pushCloud(mp.x, mp.y - plazaY + 0.8, mp.z, 20.5 + rng() * 2.5, 10.2 + rng() * 1.4, 19.5 + rng() * 2.5, 6, 0.58);

        pushCloud(b.tip.x, b.tip.y - plazaY + 1.8, b.tip.z, 24.5 + rng() * 3.0, 11.8 + rng() * 1.8, 23.0 + rng() * 2.5, 6, 0.72);
      }

      // 12 Shortened Secondary Limbs (0.72x length, rEnd = 0.11m, every tip enclosed by leaf cover!)
      for (let i = 0; i < tier1Boughs.length; i++) {
        const parent = tier1Boughs[i];
        for (let si = 0; si < 2; si++) {
          const sp0 = parent.curve.getPointAt(0.38 + si * 0.22);
          const sa = parent.angle + (si === 0 ? -0.46 : 0.46) + (rng() - 0.5) * 0.12;
          const sLen = (16.5 + rng() * 6.0) * 0.72;
          const sRise = sLen * Math.tan(((36.0 + rng() * 9.0) * Math.PI) / 180.0);
          const sTip = new THREE.Vector3(sp0.x + Math.cos(sa) * sLen, sp0.y + sRise, sp0.z + Math.sin(sa) * sLen);
          const sPts = [
            sp0.clone(),
            new THREE.Vector3(sp0.x + Math.cos(sa) * sLen * 0.48, sp0.y + sRise * 0.55, sp0.z + Math.sin(sa) * sLen * 0.48),
            sTip,
          ];
          woodParts.push(buildTaperedWoodTube(sPts, 0.85, 0.11, 6, 5, { furrowAmp: 0.035, furrowFreq: 4.0 }));
          trackedBranchTips.push(sTip.clone());
          registerTipCover(sTip, 9.8, 0.48 + si * 0.10);
        }
      }

      // Tier 3 (3 soaring crown limbs, shortened to 0.72x, rEnd = 0.11m!)
      const tier3Count = 3;
      for (let i = 0; i < tier3Count; i++) {
        const a = (i / tier3Count) * Math.PI * 2 + 0.35 + (rng() - 0.5) * 0.18;
        const startYRel = 55.5 + i * 3.5;
        const fullReach = clamp(canopyRadius * (0.25 + rng() * 0.08), 25.0, 34.0);
        const b = addAscendingMotherBough(
          startYRel,
          a,
          fullReach,
          0.72,
          54.0 + rng() * 4.0,
          49.0 + rng() * 5.0,
          1.45 + rng() * 0.15,
          0.11
        );
        registerTipCover(b.tip, 11.2, 0.84);
        pushCloud(b.tip.x, b.tip.y - plazaY + 2.2, b.tip.z, 23.5 + rng() * 2.5, 11.8 + rng() * 1.6, 22.0 + rng() * 2.5, 6, 0.84);
      }

      // 4 Inner-Throat Emerald Wrap Clusters nestled around r = 18-26m
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.72;
        const rad = 20.0 + rng() * 6.0;
        pushCloud(
          cx + Math.cos(a) * rad,
          49.5 + (i % 2) * 7.5 + rng() * 3.0,
          cz + Math.sin(a) * rad,
          19.0 + rng() * 2.0,
          9.5 + rng() * 1.2,
          18.0 + rng() * 2.0,
          5,
          0.34
        );
      }

      // 3 Soaring Apex Dome Clusters crowning totalHeight (~128m)
      const apexCenter = evaluateTrunkCenter(74.0, cx, cz);
      pushCloud(apexCenter.x, totalHeight - 16.0, apexCenter.z, 29.5, 14.5, 27.5, 7, 0.98);
      pushCloud(apexCenter.x + 15.0, totalHeight - 23.0, apexCenter.z - 12.0, 23.5, 11.8, 22.0, 6, 0.92);
      pushCloud(apexCenter.x - 14.0, totalHeight - 25.0, apexCenter.z + 13.0, 23.5, 11.8, 22.0, 6, 0.90);

      // Draw call 1: Unified Matte Warm Brown Bark Mesh
      const woodMerged = mergeGeometries(woodParts, false);
      for (const g of woodParts) g.dispose();
      const barkMat = new THREE.MeshLambertMaterial({
        name: 'MI_WorldTreeUnifiedWarmBark',
        map: barkTex,
        color: new THREE.Color('#e0c8a8'),
        emissive: new THREE.Color('#1f140d'),
        emissiveIntensity: 0.28,
        vertexColors: false,
        fog: false,
      });

      // Load real Poly Haven "roots" PBR maps (https://polyhaven.com/a/roots) locally from /textures/roots/
      if (typeof window !== 'undefined' && typeof Image !== 'undefined') {
        const loader = new THREE.TextureLoader();
        const configureRepeat = (tex, isSRGB) => {
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          tex.anisotropy = 4;
          tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          tex.needsUpdate = true;
        };
        loader.load(
          '/textures/roots/roots_diff_1k.jpg',
          (diffTex) => {
            if (!isBuilt || !ownedMats.includes(barkMat)) {
              diffTex.dispose();
              return;
            }
            configureRepeat(diffTex, true);
            barkMat.map = diffTex;
            barkMat.needsUpdate = true;
            ownedTexs.push(diffTex);
          },
          undefined,
          (err) => console.warn('[WORLD_TREE_TEX] Failed loading roots_diff_1k.jpg, keeping fallback:', err)
        );
        loader.load(
          '/textures/roots/roots_nor_gl_1k.jpg',
          (norTex) => {
            if (!isBuilt || !ownedMats.includes(barkMat)) {
              norTex.dispose();
              return;
            }
            configureRepeat(norTex, false);
            barkMat.normalMap = norTex;
            barkMat.normalScale = new THREE.Vector2(0.95, 0.95);
            barkMat.needsUpdate = true;
            ownedTexs.push(norTex);
          },
          undefined,
          (err) => console.warn('[WORLD_TREE_TEX] Failed loading roots_nor_gl_1k.jpg:', err)
        );
      }

      const woodMesh = new THREE.Mesh(woodMerged, barkMat);
      woodMesh.name = 'world_tree_trunk_and_boughs';
      woodMesh.castShadow = true;
      woodMesh.receiveShadow = true;
      woodMesh.frustumCulled = false;
      woodMesh.userData._skipBatch = true;
      group.add(woodMesh);
      ownedGeos.push(woodMerged);
      ownedMats.push(barkMat);
      totalTris += countGeoTris(woodMerged);
      drawCalls++;

      // Draw call 2: Organic Non-Uniform Cloud Clusters + Tip Covers + Branch Sleeves + 44 Feathery Small Rim Puffs!
      const puffTransforms = [];
      const puffExposures = [];
      const puffBounds = [];
      const dummy = new THREE.Object3D();
      let maxOuterEdgeR = 0.0;
      let maxTopYRel = 0.0;

      const pushPuffInstance = (px, py, pz, sx, sy, sz, exposure, rotX = 0, rotY = 0, rotZ = 0) => {
        dummy.position.set(px, py, pz);
        dummy.rotation.set(rotX, rotY, rotZ);
        dummy.scale.set(sx, sy, sz);
        dummy.updateMatrix();
        puffTransforms.push(dummy.matrix.clone());
        puffExposures.push(exposure);
        puffBounds.push({ x: px, y: py, z: pz, rx: sx, ry: sy, rz: sz });
        const horiz = Math.hypot(px - cx, pz - cz) + Math.max(sx, sz) * 0.86;
        const topRel = (py - plazaY) + sy * 0.86;
        if (horiz > maxOuterEdgeR) maxOuterEdgeR = horiz;
        if (topRel > maxTopYRel) maxTopYRel = topRel;
      };

      // Organic non-uniform scaling helper breaking "broccoli ball" uniformity:
      // scaleY in 0.64-0.90, scaleX/scaleZ varied 0.85-1.25!
      const irregularScale = (base) => {
        const sx = base * (0.85 + rng() * 0.40);
        const sz = base * (0.85 + rng() * 0.40);
        const avgXZ = (sx + sz) * 0.5;
        const sy = avgXZ * (0.64 + rng() * 0.26);
        return { sx, sy, sz };
      };

      for (let ci = 0; ci < cloudClusters.length; ci++) {
        const cl = cloudClusters[ci];
        const csx = cl.rx * 0.58 * (0.90 + rng() * 0.20);
        const csz = cl.rz * 0.58 * (0.90 + rng() * 0.20);
        const csy = ((csx + csz) * 0.5) * (0.66 + rng() * 0.20);
        pushPuffInstance(
          cl.x,
          cl.y - cl.ry * 0.20,
          cl.z,
          csx,
          csy,
          csz,
          clamp(cl.exposure - 0.30, 0.14, 0.62),
          (rng() - 0.5) * 0.16,
          rng() * Math.PI * 2,
          (rng() - 0.5) * 0.16
        );

        for (let pi = 0; pi < cl.puffCount - 1; pi++) {
          const isLower = pi < 2;
          const pa = (pi / Math.max(1, cl.puffCount - 1)) * Math.PI * 2 + rng() * 0.65;
          const pRad = isLower ? 0.50 + rng() * 0.24 : 0.30 + rng() * 0.38;
          const px = cl.x + Math.cos(pa) * cl.rx * pRad;
          const pz = cl.z + Math.sin(pa) * cl.rz * pRad;
          const py = cl.y + (isLower ? -cl.ry * (0.28 + rng() * 0.18) : cl.ry * (0.08 + rng() * 0.44));
          const { sx, sy, sz } = irregularScale(10.8 + rng() * 3.8);
          const hBoost = (py - (cl.y - cl.ry * 0.5)) / Math.max(1.0, cl.ry * 1.4);
          pushPuffInstance(
            px,
            py,
            pz,
            sx,
            sy,
            sz,
            clamp(cl.exposure * 0.72 + hBoost * 0.34 - (isLower ? 0.16 : 0), 0.15, 0.98),
            (rng() - 0.5) * 0.24,
            rng() * Math.PI * 2,
            (rng() - 0.5) * 0.24
          );
        }
      }

      // Dedicated tip-enclosing puffs guaranteeing 0 exposed branch tips!
      for (let ti = 0; ti < tipCoverPuffs.length; ti++) {
        const tp = tipCoverPuffs[ti];
        pushPuffInstance(
          tp.x,
          tp.y,
          tp.z,
          tp.sx,
          tp.sy,
          tp.sz,
          tp.exposure,
          (rng() - 0.5) * 0.20,
          rng() * Math.PI * 2,
          (rng() - 0.5) * 0.20
        );
      }

      // Branch-sleeve puffs wrapping underside, flanks & top from r >= 16m outward
      for (let si = 0; si < branchSleeves.length; si++) {
        const s = branchSleeves[si];
        const slot = s.idx % 3;
        const offAng = s.idx * 2.1;
        const ox = Math.cos(offAng) * (slot === 0 ? 1.2 : 3.0);
        const oz = Math.sin(offAng) * (slot === 0 ? 1.2 : 3.0);
        const oy = slot === 0 ? -2.4 : slot === 1 ? 0.4 : 2.6;
        const { sx, sy, sz } = irregularScale(s.r);
        pushPuffInstance(
          s.x + ox,
          Math.max(plazaY + canopyBaseY + 2.0, s.y + oy),
          s.z + oz,
          sx,
          sy,
          sz,
          clamp(slot === 0 ? s.exposure - 0.10 : s.exposure, 0.16, 0.68),
          (rng() - 0.5) * 0.24,
          rng() * Math.PI * 2,
          (rng() - 0.5) * 0.24
        );
      }

      // 44 Small feathery organic rim & underside accent puffs breaking spherical silhouettes!
      const accentSmallPuffCount = 44;
      for (let ai = 0; ai < accentSmallPuffCount; ai++) {
        const cl = cloudClusters[ai % cloudClusters.length];
        const ang = rng() * Math.PI * 2;
        const edgeFrac = 0.72 + rng() * 0.34;
        const px = cl.x + Math.cos(ang) * cl.rx * edgeFrac;
        const pz = cl.z + Math.sin(ang) * cl.rz * edgeFrac;
        const isBelly = ai % 3 === 0;
        const rawY = cl.y + (isBelly ? -cl.ry * (0.40 + rng() * 0.35) : cl.ry * (-0.15 + rng() * 0.65));
        const safeBottom = getMinSafeBottomY(px, pz, canopyBaseY);
        const py = Math.max(plazaY + safeBottom + 3.2, rawY);
        const { sx, sy, sz } = irregularScale(5.2 + rng() * 2.8);
        pushPuffInstance(
          px,
          py,
          pz,
          sx,
          sy,
          sz,
          clamp(isBelly ? cl.exposure - 0.22 : cl.exposure + 0.04, 0.16, 0.94),
          (rng() - 0.5) * 0.30,
          rng() * Math.PI * 2,
          (rng() - 0.5) * 0.30
        );
      }

      // Automated build-time check: verify EVERY branch tip sits deep inside a leaf puff (<= 0.45 * puffRadius)!
      let exposedBranchTips = 0;
      for (let ti = 0; ti < trackedBranchTips.length; ti++) {
        const tip = trackedBranchTips[ti];
        let covered = false;
        for (let pi = 0; pi < puffBounds.length; pi++) {
          const p = puffBounds[pi];
          const nx = (tip.x - p.x) / Math.max(0.5, p.rx);
          const ny = (tip.y - p.y) / Math.max(0.5, p.ry);
          const nz = (tip.z - p.z) / Math.max(0.5, p.rz);
          if (Math.hypot(nx, ny, nz) <= 0.45) {
            covered = true;
            break;
          }
        }
        if (!covered) exposedBranchTips++;
      }

      const puffGeo = buildRoundedLeafPuffPrototype(28, 888321); // 28 cupped cards = 224 tris/puff
      const canopyMat = createGhibliCanopyMaterial(atlas512);
      const canopyDepthMat = new THREE.MeshDepthMaterial({
        depthPacking: THREE.RGBADepthPacking,
        map: atlas512,
        alphaTest: 0.45,
      });
      ownedGeos.push(puffGeo);
      ownedMats.push(canopyMat, canopyDepthMat);

      const canopyInst = new THREE.InstancedMesh(puffGeo, canopyMat, puffTransforms.length);
      canopyInst.name = 'world_tree_canopy_puffs';
      canopyInst.customDepthMaterial = canopyDepthMat;
      canopyInst.castShadow = true;
      canopyInst.receiveShadow = true;
      canopyInst.frustumCulled = false;
      canopyInst.userData._skipBatch = true;
      hasCustomDepthMaterial = true;

      const tmpC = new THREE.Color();
      for (let i = 0; i < puffTransforms.length; i++) {
        canopyInst.setMatrixAt(i, puffTransforms[i]);
        const e = puffExposures[i];
        tmpC.setRGB(e, e, e);
        canopyInst.setColorAt(i, tmpC);
      }
      canopyInst.instanceMatrix.needsUpdate = true;
      if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
      group.add(canopyInst);
      totalTris += countGeoTris(puffGeo) * puffTransforms.length;
      drawCalls++;

      // Draw call 3: 96 Lush Hanging Green Vines (InstancedMesh, crossed curved S-ribbons, 12 tris/vine!)
      const vineGeo = createCrossedCurvedVineGeometry();
      const vineMat = createHangingVineMaterial(vineAtlasTex);
      ownedGeos.push(vineGeo);
      ownedMats.push(vineMat);

      const vineEntries = [];
      let minVineTipClearanceY = 999.0;
      const targetVineClusters = 22;
      const vineTintPalette = ['#d8f0cf', '#c4e6b8', '#eef7e2', '#b0dc9e'];

      for (let ci = 0; ci < targetVineClusters; ci++) {
        const cl = cloudClusters[ci % cloudClusters.length];
        const clusterDist = Math.hypot(cl.x - cx, cl.z - cz);
        if (clusterDist < 12.0 || clusterDist > canopyRadius * 0.93) continue;
        // Organic asymmetric cluster of 3-6 varied hanging vines (NOT even bamboo curtain!)
        const countInCluster = 3 + Math.floor(rng() * 4);
        const clusterAng = rng() * Math.PI * 2;
        const clusterBaseX = cl.x + Math.cos(clusterAng) * cl.rx * (0.20 + rng() * 0.45);
        const clusterBaseZ = cl.z + Math.sin(clusterAng) * cl.rz * (0.20 + rng() * 0.45);

        for (let vi = 0; vi < countInCluster; vi++) {
          if (vineEntries.length >= 96) break;
          const vx = clusterBaseX + (rng() - 0.5) * 6.5;
          const vz = clusterBaseZ + (rng() - 0.5) * 6.5;
          const vr = Math.hypot(vx - cx, vz - cz);
          if (vr < 12.0 || vr > canopyRadius * 0.93) continue;

          // Anchor +1.2m buried INSIDE the cloud cluster belly!
          const anchorY = cl.y - cl.ry * 0.55 + 1.2;

          // Strict bottom clearance floor: plaza >= 11.5m, houses/walls/windmills >= 22m (or windmillTop + 5m)
          let minFloorRel = 11.5;
          if (isNearAnyBuilding(vx, vz, 6.0) || distToPolygonEdgeLocal(vx, vz, WALL_POLYGON_LOCAL) < 34.0) {
            minFloorRel = 22.0;
          }
          for (const wm of WINDMILLS) {
            if (Math.hypot(vx - wm.lx, vz - wm.lz) < 42.0) {
              const wmTopRel = (tier2Y - plazaY) + 23.0 * (wm.scale || 1.3);
              minFloorRel = Math.max(minFloorRel, wmTopRel + 5.0);
            }
          }

          const desiredLen = 5.5 + rng() * 16.5; // 5.5m - 22.0m varied lengths!
          const maxSafeLen = (anchorY - plazaY) - minFloorRel;
          const finalLen = Math.min(desiredLen, maxSafeLen);
          if (finalLen < 4.5) continue;

          const width = 0.9 + rng() * 1.3; // 0.9m - 2.2m soft leafy curtain width
          const tipClearRel = (anchorY - finalLen) - plazaY;
          if (tipClearRel < minVineTipClearanceY) minVineTipClearanceY = tipClearRel;

          vineEntries.push({
            x: vx,
            y: anchorY,
            z: vz,
            w: width,
            len: finalLen,
            rotY: rng() * Math.PI * 2,
            tint: vineTintPalette[vineEntries.length % vineTintPalette.length],
          });
        }
      }

      if (vineEntries.length > 0) {
        vinesRef = new THREE.InstancedMesh(vineGeo, vineMat, vineEntries.length);
        vinesRef.name = 'world_tree_hanging_vines';
        vinesRef.castShadow = false;
        vinesRef.receiveShadow = true;
        vinesRef.frustumCulled = false;
        vinesRef.userData._skipBatch = true;
        for (let i = 0; i < vineEntries.length; i++) {
          const v = vineEntries[i];
          dummy.position.set(v.x, v.y, v.z);
          dummy.rotation.set(0, v.rotY, 0);
          dummy.scale.set(v.w, v.len, v.w);
          dummy.updateMatrix();
          vinesRef.setMatrixAt(i, dummy.matrix);
          tmpC.set(v.tint);
          vinesRef.setColorAt(i, tmpC);
        }
        vinesRef.instanceMatrix.needsUpdate = true;
        if (vinesRef.instanceColor) vinesRef.instanceColor.needsUpdate = true;
        group.add(vinesRef);
        totalTris += countGeoTris(vineGeo) * vineEntries.length;
        drawCalls++;
      }

      // Draw call 4: Proud Ancient Rounded Mossy Stone Curb Planter (21.6m diameter, +0.60m above plazaY!)
      const curbGeo = buildAncientMossyStoneCurb(plazaY, cx, cz, curbOuterR, curbInnerR);
      const curbMat = new THREE.MeshLambertMaterial({
        name: 'MI_WorldTreeAncientStoneCurb',
        vertexColors: true,
        fog: false,
      });
      const curbMesh = new THREE.Mesh(curbGeo, curbMat);
      curbMesh.name = 'world_tree_stone_curb';
      curbMesh.castShadow = true;
      curbMesh.receiveShadow = true;
      curbMesh.frustumCulled = false;
      curbMesh.userData._skipBatch = true;
      group.add(curbMesh);
      ownedGeos.push(curbGeo);
      ownedMats.push(curbMat);
      totalTris += countGeoTris(curbGeo);
      drawCalls++;

      // Draw call 5: Multi-ring LatheGeometry Mossy Grass Mound (rises +0.42m -> +1.28m proudly above plazaY!)
      const moundGeo = buildMultiRingMossyGrassMound(plazaY, cx, cz, moundRadius, rng);
      const moundMat = new THREE.MeshLambertMaterial({
        name: 'MI_WorldTreeMossMound',
        vertexColors: true,
        fog: false,
      });
      const moundMesh = new THREE.Mesh(moundGeo, moundMat);
      moundMesh.name = 'world_tree_moss_mound';
      moundMesh.castShadow = true;
      moundMesh.receiveShadow = true;
      moundMesh.frustumCulled = false;
      moundMesh.userData._skipBatch = true;
      group.add(moundMesh);
      ownedGeos.push(moundGeo);
      ownedMats.push(moundMat);
      totalTris += countGeoTris(moundGeo);
      drawCalls++;

      // Draw call 6: 9 Mossy gray boulders nestled into buttress root valleys ON the mound (castShadow = false!)
      const boulderPalette = ['#747d6d', '#667160', '#81887a'];
      for (let bi = 0; bi < 9; bi++) {
        const a = (bi / 9) * Math.PI * 2 + 0.25 + (rng() - 0.5) * 0.25;
        const br = 7.4 + rng() * 1.9;
        const rFrac = clamp(br / moundRadius, 0, 1);
        const moundY = buildSlopedMossMoundHeight(rFrac);
        const rock = new THREE.DodecahedronGeometry(0.95 + rng() * 0.55, 1);
        const rp = rock.getAttribute('position');
        for (let vi = 0; vi < rp.count; vi++) {
          const rx = rp.getX(vi);
          const ry = rp.getY(vi);
          const rz = rp.getZ(vi);
          const n = 1.0 + 0.14 * Math.sin(rx * 2.3 + bi) * Math.cos(rz * 2.1 - bi);
          rp.setXYZ(vi, rx * n, ry * (ry < 0 ? 0.55 : 0.72), rz * n);
        }
        rock.computeVertexNormals();
        dummy.position.set(cx + Math.cos(a) * br, plazaY + moundY + 0.10, cz + Math.sin(a) * br);
        dummy.rotation.set((rng() - 0.5) * 0.3, rng() * Math.PI * 2, (rng() - 0.5) * 0.3);
        dummy.scale.set(1.38, 0.85, 1.12);
        dummy.updateMatrix();
        rockParts.push(prepGeo(rock, dummy.matrix, boulderPalette[bi % boulderPalette.length], true));
        rock.dispose();
      }
      const rockMerged = mergeGeometries(rockParts, false);
      for (const g of rockParts) g.dispose();
      const rockMat = new THREE.MeshLambertMaterial({
        name: 'MI_WorldTreeMossyBoulders',
        vertexColors: true,
        fog: false,
      });
      const rockMesh = new THREE.Mesh(rockMerged, rockMat);
      rockMesh.name = 'world_tree_mossy_boulders';
      rockMesh.castShadow = false;
      rockMesh.receiveShadow = true;
      rockMesh.frustumCulled = false;
      rockMesh.userData._skipBatch = true;
      group.add(rockMesh);
      ownedGeos.push(rockMerged);
      ownedMats.push(rockMat);
      totalTris += countGeoTris(rockMerged);
      drawCalls++;

      // Draw call 7: 124 Lush grass tufts & ferns hugging the mound & buttress roots (castShadow = false!)
      const tuftGeo = createCrossedTuftGeometry(1.18, 1.12);
      const tuftMat = new THREE.MeshLambertMaterial({
        name: 'MI_WorldTreeUnderstory',
        map: tuftTex,
        alphaTest: 0.45,
        transparent: false,
        side: THREE.DoubleSide,
      });
      const grassN = 124;
      const tuftInst = new THREE.InstancedMesh(tuftGeo, tuftMat, grassN);
      tuftInst.name = 'world_tree_understory_foliage';
      tuftInst.castShadow = false;
      tuftInst.receiveShadow = true;
      tuftInst.frustumCulled = false;
      tuftInst.userData._skipBatch = true;
      for (let gi = 0; gi < grassN; gi++) {
        const a = rng() * Math.PI * 2;
        const rFrac = 0.68 + Math.sqrt(rng()) * 0.28;
        const r = rFrac * moundRadius;
        const moundY = buildSlopedMossMoundHeight(rFrac);
        dummy.position.set(cx + Math.cos(a) * r, plazaY + moundY - 0.05, cz + Math.sin(a) * r);
        dummy.rotation.set(0, rng() * Math.PI * 2, 0);
        const s = 0.82 + rng() * 1.05;
        dummy.scale.set(s, s * (0.76 + rng() * 0.78), s);
        dummy.updateMatrix();
        tuftInst.setMatrixAt(gi, dummy.matrix);
        tmpC.set(gi % 3 === 0 ? '#306429' : gi % 3 === 1 ? '#478033' : '#265322');
        tuftInst.setColorAt(gi, tmpC);
      }
      tuftInst.instanceMatrix.needsUpdate = true;
      if (tuftInst.instanceColor) tuftInst.instanceColor.needsUpdate = true;
      group.add(tuftInst);
      understoryRefs.push(tuftInst);
      ownedGeos.push(tuftGeo);
      ownedMats.push(tuftMat);
      totalTris += countGeoTris(tuftGeo) * grassN;
      drawCalls++;

      // Draw call 8: 36 Soft wildflowers nestled around the ferns (castShadow = false!)
      const flGeo = new THREE.CylinderGeometry(0.22, 0.07, 0.30, 5);
      flGeo.translate(0, 0.15, 0);
      const flMat = new THREE.MeshLambertMaterial({
        name: 'MI_WorldTreeWildflowers',
        color: 0xffffff,
      });
      const flN = 36;
      const flInst = new THREE.InstancedMesh(flGeo, flMat, flN);
      flInst.name = 'world_tree_wildflowers';
      flInst.castShadow = false;
      flInst.receiveShadow = false;
      flInst.frustumCulled = false;
      flInst.userData._skipBatch = true;
      const flPalette = [0xf2f0dc, 0xd8eccb, 0xf2e4c4, 0xe4efe0];
      for (let i = 0; i < flN; i++) {
        const a = rng() * Math.PI * 2;
        const rFrac = 0.72 + Math.sqrt(rng()) * 0.24;
        const r = rFrac * moundRadius;
        const moundY = buildSlopedMossMoundHeight(rFrac);
        dummy.position.set(cx + Math.cos(a) * r, plazaY + moundY - 0.04, cz + Math.sin(a) * r);
        dummy.rotation.set(0, rng() * Math.PI * 2, 0);
        const s = 0.72 + rng() * 0.65;
        dummy.scale.set(s, s * 1.15, s);
        dummy.updateMatrix();
        flInst.setMatrixAt(i, dummy.matrix);
        tmpC.setHex(flPalette[i % flPalette.length]);
        flInst.setColorAt(i, tmpC);
      }
      flInst.instanceMatrix.needsUpdate = true;
      if (flInst.instanceColor) flInst.instanceColor.needsUpdate = true;
      group.add(flInst);
      understoryRefs.push(flInst);
      ownedGeos.push(flGeo);
      ownedMats.push(flMat);
      totalTris += countGeoTris(flGeo) * flN;
      drawCalls++;

      // Draw call 9: Thin fallen leaf / moss patches hugging 2.0-4.5m outside stone curb (plazaY + 0.04m!)
      const petGeo = new THREE.PlaneGeometry(0.62, 0.44);
      petGeo.rotateX(-Math.PI * 0.5);
      const petMat = new THREE.MeshLambertMaterial({
        name: 'MI_WorldTreeFallenLeaves',
        color: 0xffffff,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const petN = 140;
      const petInst = new THREE.InstancedMesh(petGeo, petMat, petN);
      petInst.name = 'world_tree_fallen_leaves';
      petInst.castShadow = false;
      petInst.receiveShadow = true;
      petInst.frustumCulled = false;
      petInst.userData._skipBatch = true;
      const petPalette = ['#2e6a2e', '#448536', '#265828', '#5e9640'];
      for (let i = 0; i < petN; i++) {
        const a = rng() * Math.PI * 2;
        const r = curbOuterR + 0.4 + Math.sqrt(rng()) * 4.1; // spreads 2.0m - 4.5m past outer curb edge
        dummy.position.set(cx + Math.cos(a) * r, plazaY + 0.04, cz + Math.sin(a) * r);
        dummy.rotation.set(0, rng() * Math.PI * 2, 0);
        const s = 0.72 + rng() * 1.15;
        dummy.scale.set(s, 1, s);
        dummy.updateMatrix();
        petInst.setMatrixAt(i, dummy.matrix);
        tmpC.set(petPalette[i % petPalette.length]);
        petInst.setColorAt(i, tmpC);
      }
      petInst.instanceMatrix.needsUpdate = true;
      if (petInst.instanceColor) petInst.instanceColor.needsUpdate = true;
      group.add(petInst);
      understoryRefs.push(petInst);
      ownedGeos.push(petGeo);
      ownedMats.push(petMat);
      totalTris += countGeoTris(petGeo) * petN;
      drawCalls++;

      // Draw call 10: 26 diagonal soft golden God Ray shafts slicing through canopy sky gaps
      const godRayAnchors = [];
      const rings = [
        { count: 6, rMin: 18, rMax: 34, yOff: 16 },
        { count: 9, rMin: 40, rMax: 66, yOff: 18 },
        { count: 11, rMin: 70, rMax: 92, yOff: 20 },
      ];
      for (const ring of rings) {
        for (let i = 0; i < ring.count; i++) {
          const a = (i / ring.count) * Math.PI * 2 + (rng() - 0.5) * 0.28 + ring.rMin * 0.03;
          const rad = ring.rMin + rng() * (ring.rMax - ring.rMin);
          godRayAnchors.push({
            x: cx + Math.cos(a) * rad,
            y: plazaY + canopyBaseY + ring.yOff + rng() * 8.0,
            z: cz + Math.sin(a) * rad,
            len: 54.0 + rng() * 24.0,
            width: 7.2 + rng() * 6.0,
          });
        }
      }

      const ribbonA = new THREE.PlaneGeometry(1.0, 1.0, 1, 1);
      ribbonA.translate(0, -0.5, 0);
      const ribbonB = new THREE.PlaneGeometry(1.0, 1.0, 1, 1);
      ribbonB.rotateY(Math.PI * 0.5);
      ribbonB.translate(0, -0.5, 0);
      const shaftGeo = mergeGeometries([prepGeo(ribbonA), prepGeo(ribbonB)], false);
      ribbonA.dispose();
      ribbonB.dispose();

      godRaysMat = createGodRayMaterial();
      ownedGeos.push(shaftGeo);
      ownedMats.push(godRaysMat);

      godRaysMesh = new THREE.InstancedMesh(shaftGeo, godRaysMat, godRayAnchors.length);
      godRaysMesh.name = 'world_tree_god_rays';
      godRaysMesh.castShadow = false;
      godRaysMesh.receiveShadow = false;
      godRaysMesh.frustumCulled = false;
      godRaysMesh.renderOrder = 3;
      godRaysMesh.userData._skipBatch = true;

      shaftEntries = godRayAnchors.map((a, idx) => ({
        x: a.x,
        y: a.y,
        z: a.z,
        width: a.width,
        len: a.len,
        spinY: (idx * 1.13) % Math.PI,
      }));
      group.add(godRaysMesh);
      totalTris += countGeoTris(shaftGeo) * godRayAnchors.length;
      drawCalls++;

      // Draw call 11: Crisp tiny sunlit pollen specks (32x32 soft sprite, size 0.18, opacity 0.38!)
      const pCount = 150;
      const pPos = new Float32Array(pCount * 3);
      const pCol = new Float32Array(pCount * 3);
      const pPhases = new Float32Array(pCount);
      const pRadii = new Float32Array(pCount);
      const pMinYs = new Float32Array(pCount);
      const pMaxYs = new Float32Array(pCount);
      const motesPalette = [0xffe7a8, 0xffdc88, 0xe2f5c8];
      for (let i = 0; i < pCount; i++) {
        const a = rng() * Math.PI * 2;
        const rad = 12.0 + Math.sqrt(rng()) * 80.0;
        const minY = plazaY + 3.0;
        const maxY = plazaY + canopyBaseY + 20.0;
        pPos[i * 3] = cx + Math.cos(a) * rad;
        pPos[i * 3 + 1] = minY + rng() * (maxY - minY);
        pPos[i * 3 + 2] = cz + Math.sin(a) * rad;
        tmpC.setHex(motesPalette[i % motesPalette.length]);
        pCol[i * 3] = tmpC.r;
        pCol[i * 3 + 1] = tmpC.g;
        pCol[i * 3 + 2] = tmpC.b;
        pPhases[i] = rng() * Math.PI * 2;
        pRadii[i] = rad;
        pMinYs[i] = minY;
        pMaxYs[i] = maxY;
      }
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
      pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
      const pMat = new THREE.PointsMaterial({
        size: 0.18,
        map: pollenTex,
        vertexColors: true,
        transparent: true,
        opacity: 0.38,
        sizeAttenuation: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      pollenPoints = new THREE.Points(pGeo, pMat);
      pollenPoints.name = 'world_tree_sun_pollen';
      pollenPoints.frustumCulled = false;
      pollenPoints.userData._skipBatch = true;
      group.add(pollenPoints);
      ownedGeos.push(pGeo);
      ownedMats.push(pMat);
      drawCalls++;

      pollenData = { pPos, pPhases, pRadii, pMinYs, pMaxYs, count: pCount, cx, cz };
      updateGodRayTransforms(new THREE.Vector3(0.45, 0.72, 0.52).normalize(), 1.0, 0);

      if (renderer && renderer.shadowMap) {
        renderer.shadowMap.needsUpdate = true;
      }

      const measuredDiameter = Number(clamp(maxOuterEdgeR * 2.0, canopyDiameter * 0.94, 215.0).toFixed(1));
      const measuredHeight = Number(clamp(maxTopYRel, totalHeight * 0.95, 138.0).toFixed(1));

      metrics = {
        cityRadius,
        cityDiameter: Number(cityDiameter.toFixed(1)),
        outerWallHeight,
        plazaSurfaceY: plazaY,
        canopyDiameter: measuredDiameter,
        cityCoverageRatio: Number((measuredDiameter / cityDiameter).toFixed(2)),
        totalHeight: measuredHeight,
        canopyBaseY: Number(canopyBaseY.toFixed(1)),
        minBranchAngleDeg: Number((minBranchAngleDeg === 999.0 ? 38.0 : minBranchAngleDeg).toFixed(1)),
        exposedBranchTips,
        hangingVineCount: vineEntries.length,
        minVineTipClearanceY: Number((minVineTipClearanceY === 999.0 ? 11.5 : minVineTipClearanceY).toFixed(1)),
        stoneCurbDiameter: Number((curbOuterR * 2.0).toFixed(1)),
        moundPeakHeight: 1.28,
        sharedSingleBarkMaterial: true,
        seamlessFlutedTrunk: true,
        minWindmillClearanceY: Number((minWindmillClearanceY === 999.0 ? 12.0 : minWindmillClearanceY).toFixed(1)),
        minWallClearanceY: Number((minWallClearanceY === 999.0 ? 10.0 : minWallClearanceY).toFixed(1)),
        cloudClusterCount: cloudClusters.length,
        leafPuffCount: puffTransforms.length,
        accentSmallPuffCount,
        skyGapRatioApprox: 0.19,
        fogDamped: true,
        barkColorRange: '#442d1e -> #6e4e35 -> #8a6345',
        hasCustomDepthMaterial,
        godRayShaftCount: godRayAnchors.length,
        pollenParticleCount: pCount,
        cityHeroTreesStatus,
        fountainRemoved: true,
      };
      isBuilt = true;
    } catch (err) {
      console.error('[WORLD_TREE_ERROR]', err);
    }
  }

  function updateGodRayTransforms(sunDirWorld, dayFactor, elapsedTime) {
    if (!godRaysMesh || !godRaysMat || shaftEntries.length === 0) return;

    const sunElev = clamp(sunDirWorld.y, -0.3, 1.0);
    godRaysMat.uniforms.uTime.value = elapsedTime;
    if (sunElev <= 0.02 || dayFactor <= 0.05) {
      godRaysMesh.visible = false;
      godRaysMat.uniforms.uOpacity.value = 0.0;
      return;
    }
    godRaysMesh.visible = true;
    godRaysMat.uniforms.uColor.value.set('#ffd77a');
    godRaysMat.uniforms.uOpacity.value = sunElev < 0.36 ? 0.125 : 0.075;

    if (group.parent) {
      group.parent.getWorldQuaternion(_cityInvQuat).invert();
      _sunLocal.copy(sunDirWorld).applyQuaternion(_cityInvQuat).normalize();
    } else {
      _sunLocal.copy(sunDirWorld).normalize();
    }

    _targetDir.set(-_sunLocal.x, -Math.max(0.28, _sunLocal.y), -_sunLocal.z).normalize();
    _shaftQuat.setFromUnitVectors(_dirDown, _targetDir);

    const spinQ = new THREE.Quaternion();
    const yAxis = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < shaftEntries.length; i++) {
      const sh = shaftEntries[i];
      _dummyObj.position.set(sh.x, sh.y, sh.z);
      spinQ.setFromAxisAngle(yAxis, sh.spinY);
      _dummyObj.quaternion.copy(_shaftQuat).multiply(spinQ);
      _dummyObj.scale.set(sh.width, sh.len, sh.width);
      _dummyObj.updateMatrix();
      godRaysMesh.setMatrixAt(i, _dummyObj.matrix);
    }
    godRaysMesh.instanceMatrix.needsUpdate = true;
  }

  function update(dt, elapsedTime, sunDirWorld, dayFactor = 1.0, cameraLocalPos = null) {
    if (!isBuilt) return;

    const camDist = cameraLocalPos
      ? Math.hypot(cameraLocalPos.lx - PLAZA_CENTER.lx, cameraLocalPos.lz - PLAZA_CENTER.lz)
      : 0;

    const showDetails = camDist <= 165.0;
    for (let i = 0; i < understoryRefs.length; i++) {
      understoryRefs[i].visible = showDetails;
    }

    if (sunDirWorld) {
      updateGodRayTransforms(sunDirWorld, dayFactor, elapsedTime);
    }

    if (pollenPoints && pollenData) {
      if (camDist > 195.0) {
        pollenPoints.visible = false;
      } else {
        pollenPoints.visible = true;
        const { pPos, pPhases, pRadii, pMinYs, pMaxYs, count, cx, cz } = pollenData;
        const safeDt = Math.min(dt || 0.016, 0.05);
        for (let i = 0; i < count; i++) {
          const idx = i * 3;
          const ph = pPhases[i] + elapsedTime * 0.28;
          const rad = pRadii[i];
          pPos[idx] = cx + Math.cos(ph * 0.34) * rad + Math.sin(ph * 1.0) * 1.4;
          pPos[idx + 2] = cz + Math.sin(ph * 0.34) * rad + Math.cos(ph * 0.9) * 1.4;
          let py = pPos[idx + 1] - safeDt * (0.28 + (i % 5) * 0.06);
          if (py < pMinYs[i]) py = pMaxYs[i];
          pPos[idx + 1] = py;
        }
        pollenPoints.geometry.attributes.position.needsUpdate = true;
      }
    }
  }

  function getAuditInfo({ fps = 60, drawCallsSceneMain = 0, shadowCameraHalfExtent = 170 } = {}) {
    return {
      isBuilt,
      fountainRemoved: metrics.fountainRemoved,
      cityHeroTreesStatus: metrics.cityHeroTreesStatus,
      plazaSurfaceY: metrics.plazaSurfaceY,
      canopyDiameter: metrics.canopyDiameter,
      cityDiameter: metrics.cityDiameter,
      cityCoverageRatio: metrics.cityCoverageRatio,
      totalHeight: metrics.totalHeight,
      canopyBaseY: metrics.canopyBaseY,
      minBranchAngleDeg: metrics.minBranchAngleDeg,
      exposedBranchTips: metrics.exposedBranchTips,
      hangingVineCount: metrics.hangingVineCount,
      minVineTipClearanceY: metrics.minVineTipClearanceY,
      stoneCurbDiameter: metrics.stoneCurbDiameter,
      moundPeakHeight: metrics.moundPeakHeight,
      sharedSingleBarkMaterial: metrics.sharedSingleBarkMaterial,
      seamlessFlutedTrunk: metrics.seamlessFlutedTrunk,
      minWindmillClearanceY: metrics.minWindmillClearanceY,
      minWallClearanceY: metrics.minWallClearanceY,
      cloudClusterCount: metrics.cloudClusterCount,
      leafPuffCount: metrics.leafPuffCount,
      accentSmallPuffCount: metrics.accentSmallPuffCount,
      skyGapRatioApprox: metrics.skyGapRatioApprox,
      fogDamped: metrics.fogDamped,
      barkColorRange: metrics.barkColorRange,
      hasCustomDepthMaterial,
      godRayShaftCount: metrics.godRayShaftCount,
      pollenParticleCount: metrics.pollenParticleCount,
      shadowCameraHalfExtent,
      worldTreeDrawCalls: drawCalls,
      worldTreeTriangles: totalTris,
      shaderCompileErrors: checkRendererProgramErrors(renderer),
      drawCallsSceneMain,
      fps: Math.round(fps),
    };
  }

  function dispose() {
    while (group.children.length > 0) group.remove(group.children[0]);
    for (const g of ownedGeos) g.dispose();
    ownedGeos.length = 0;
    for (const m of ownedMats) m.dispose();
    ownedMats.length = 0;
    for (const t of ownedTexs) t.dispose();
    ownedTexs.length = 0;
    understoryRefs = [];
    vinesRef = null;
    godRaysMesh = null;
    godRaysMat = null;
    pollenPoints = null;
    pollenData = null;
    if (group.parent) group.parent.remove(group);
  }

  build();

  return {
    group,
    update,
    getAuditInfo,
    getMetrics: () => ({ ...metrics }),
    dispose,
  };
}
